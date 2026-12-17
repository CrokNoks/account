import { Injectable, Logger } from '@nestjs/common';
import { AccountRepository } from '../../accounts/domain/account.repository.interface';
import { PeriodRepository } from '../../periods/domain/period.repository.interface';
import { TransactionRepository } from '../../transactions/domain/transaction.repository.interface';
import { BudgetRepository } from '../../budgets/domain/budget.repository.interface';
import { CategoryRepository } from '../../categories/domain/category.repository.interface';
import { AccountReferencesService } from '../../account-references/application/account-references.service';
import {
  DomainValidationError,
  NotFoundError,
} from '../../shared/domain/errors';
import { todayDateOnly } from '../../shared/domain/date-only';
import { computePeriodForecast } from '../domain/period-forecast';
import { buildWhatIfCurve } from '../domain/what-if-curve';
import { loadPeriodForecastInput } from './load-period-forecast-input';
import {
  bucketsFromForecast,
  dayIndex,
  findPrevious,
  previousNetByCategory,
  toLineResponse,
  type WhatIfCurveLineResponse,
} from './what-if-rhythm';

export interface SimulateWhatIfCurveCommand {
  accountId: string;
  periodId: string;
  /** Liste complète des budgets simulés ; `null` = seule la courbe enregistrée est demandée. */
  budgets: Array<{ categoryId: string; amount: bigint }> | null;
}

export type { WhatIfCurveLineResponse };

/** Sans `ok`, aucune courbe (le front affiche un message). */
export interface WhatIfCurveResponse {
  status: 'ok' | 'no_end_date' | 'no_previous';
  saved?: WhatIfCurveLineResponse;
  simulated?: WhatIfCurveLineResponse | null;
}

const ZERO = BigInt(0);

/**
 * Courbe du solde À venir jour par jour (spec et-si-courbe) : le réel jusqu'à aujourd'hui (celui
 * de la Projection), puis la suite ancrée sur le prévu (`buildWhatIfCurve`), avec les budgets
 * enregistrés et, si fournis, les budgets simulés. Lecture seule.
 */
@Injectable()
export class SimulateWhatIfCurveUseCase {
  private readonly logger = new Logger(SimulateWhatIfCurveUseCase.name);

  constructor(
    private readonly accountRepository: AccountRepository,
    private readonly periodRepository: PeriodRepository,
    private readonly transactionRepository: TransactionRepository,
    private readonly budgetRepository: BudgetRepository,
    private readonly categoryRepository: CategoryRepository,
    private readonly references: AccountReferencesService,
  ) {}

  async execute(
    command: SimulateWhatIfCurveCommand,
    today: Date = todayDateOnly(),
  ): Promise<WhatIfCurveResponse> {
    const { accountId, periodId, budgets } = command;
    const ids = (budgets ?? []).map((b) => b.categoryId);
    const hasDuplicates = new Set(ids).size !== ids.length;

    const [input, allPeriods, savedRows, referencesError] = await Promise.all([
      loadPeriodForecastInput(
        {
          accountRepository: this.accountRepository,
          periodRepository: this.periodRepository,
          transactionRepository: this.transactionRepository,
          categoryRepository: this.categoryRepository,
        },
        accountId,
        periodId,
      ),
      this.periodRepository.findAllByAccount(accountId),
      this.budgetRepository.findAllByPeriod(periodId),
      hasDuplicates || ids.length === 0
        ? Promise.resolve(null)
        : this.references.ensureCategories(accountId, ids).then(
            () => null,
            (error: unknown) => error,
          ),
    ]);
    if (hasDuplicates)
      throw new DomainValidationError('Duplicated category in budgets');
    if (referencesError) throw referencesError as Error;

    const period = allPeriods.find((p) => p.id === periodId);
    if (!period) throw new NotFoundError('Account or Period not found');
    const previous = findPrevious(period, allPeriods);
    if (!period.endDate || (previous && !previous.endDate))
      return { status: 'no_end_date' };
    if (!previous || !previous.endDate) return { status: 'no_previous' };

    const start = period.startDate;
    const n = Math.max(0, dayIndex(start, today));
    const endIndex = dayIndex(start, period.endDate);

    // Réel À venir jour par jour jusqu'à aujourd'hui : même calcul que `actual` de la Projection.
    const actualFlows = new Map<number, bigint>();
    for (const t of input.periodTransactions) {
      if (t.pending || t.date > today) continue;
      const d = dayIndex(start, t.date);
      actualFlows.set(d, (actualFlows.get(d) ?? ZERO) + t.amount);
    }
    const actual: bigint[] = [];
    let running = input.startNonPending;
    for (let d = 0; d <= n; d++) {
      running += actualFlows.get(d) ?? ZERO;
      actual.push(running);
    }

    // Transactions connues non comptées dans À venir. Une catégorie disparue est ignorée, comme le prévu.
    const known = input.periodTransactions
      .filter(
        (t) =>
          (t.pending || t.date > today) &&
          (!t.categoryId ||
            input.categories.some((c) => c.id === t.categoryId)),
      )
      .map((t) => ({ day: dayIndex(start, t.date), amount: t.amount }));

    const netByCategory = await previousNetByCategory(
      this.transactionRepository,
      accountId,
      previous,
      input.categories,
    );

    const base = {
      startBalance: input.startBalance,
      categories: input.categories,
      realByCategory: input.realByCategory,
      uncategorized: input.uncategorized,
    };
    const line = (
      budgetList: Array<{ categoryId: string; amount: bigint }>,
    ): { response: WhatIfCurveLineResponse; anchorGap: bigint } => {
      const forecast = computePeriodForecast({ ...base, budgets: budgetList });
      const buckets = bucketsFromForecast(forecast, netByCategory);
      const curve = buildWhatIfCurve({
        todayIndex: n,
        endIndex,
        todayBalance: actual[n],
        targetBalance: forecast.forecastBalance,
        known,
        buckets,
      });
      // Jours passés : réel ; aujourd'hui et la suite : la courbe (en retard, aujourd'hui = prévu).
      const leading = actual
        .slice(0, n)
        .map((balance, day) => ({ day, balance }));
      return {
        response: toLineResponse(start, curve, leading),
        anchorGap: curve.anchorGap,
      };
    };

    const saved = line(
      savedRows.map((b) => ({
        categoryId: b.categoryId,
        amount: b.amountAllocated,
      })),
    );
    const simulated = budgets ? line(budgets) : null;

    this.logger.log({
      event: 'what_if_curve_built',
      accountId,
      periodId,
      simulated: simulated !== null,
      todayDay: n,
      lastDay: endIndex,
      savedAnchorGap: saved.anchorGap.toString(),
      simulatedAnchorGap: simulated?.anchorGap.toString() ?? null,
    });
    return {
      status: 'ok',
      saved: saved.response,
      simulated: simulated?.response ?? null,
    };
  }
}
