import { Injectable, Logger } from '@nestjs/common';
import { AccountRepository } from '../../accounts/domain/account.repository.interface';
import { PeriodRepository } from '../../periods/domain/period.repository.interface';
import { TransactionRepository } from '../../transactions/domain/transaction.repository.interface';
import { BudgetRepository } from '../../budgets/domain/budget.repository.interface';
import { CategoryRepository } from '../../categories/domain/category.repository.interface';
import { Period } from '../../periods/domain/period.entity';
import { AccountReferencesService } from '../../shared/application/account-references.service';
import {
  DomainValidationError,
  NotFoundError,
} from '../../shared/domain/errors';
import {
  addDaysDateOnly,
  todayDateOnly,
  toDateOnly,
} from '../../shared/domain/date-only';
import { computePeriodForecast } from '../domain/period-forecast';
import { filterPeriodWindow, toWindowPeriod } from '../domain/period-window';
import {
  buildWhatIfCurve,
  type WhatIfCurveInput,
} from '../domain/what-if-curve';
import { loadPeriodForecastInput } from './load-period-forecast-input';

export interface SimulateWhatIfCurveCommand {
  accountId: string;
  periodId: string;
  /** Liste complète des budgets simulés ; `null` = seule la courbe enregistrée est demandée. */
  budgets: Array<{ categoryId: string; amount: bigint }> | null;
}

export interface WhatIfCurveLineResponse {
  points: Array<{ date: string; balance: string }>;
  lowest: { date: string; balance: string };
}

/** Sans `ok`, aucune courbe (le front affiche un message). */
export interface WhatIfCurveResponse {
  status: 'ok' | 'no_end_date' | 'no_previous';
  saved?: WhatIfCurveLineResponse;
  simulated?: WhatIfCurveLineResponse | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const ZERO = BigInt(0);
const dayIndex = (from: Date, to: Date): number =>
  Math.round((to.getTime() - from.getTime()) / DAY_MS);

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
    if (referencesError) throw referencesError;

    const period = allPeriods.find((p) => p.id === periodId);
    if (!period) throw new NotFoundError('Account or Period not found');
    const previous = this.findPrevious(period, allPeriods);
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

    const netByCategory = await this.previousNetByCategory(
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
      const buckets: WhatIfCurveInput['buckets'] = [
        ...forecast.remainingByCategory.map((c) => ({
          amount: c.remaining,
          sign: -1 as const,
          weights: pastWeights(netByCategory.get(c.categoryId), -1),
        })),
        ...forecast.expectedByCategory.map((c) => ({
          amount: c.expected,
          sign: 1 as const,
          weights: pastWeights(netByCategory.get(c.categoryId), 1),
        })),
      ];
      const curve = buildWhatIfCurve({
        todayIndex: n,
        endIndex,
        todayBalance: actual[n],
        targetBalance: forecast.forecastBalance,
        known,
        buckets,
      });
      // Jours passés : réel ; aujourd'hui et la suite : la courbe (en retard, aujourd'hui = prévu).
      const points = [
        ...actual.slice(0, n).map((balance, day) => ({ day, balance })),
        ...curve.points,
      ].map((p) => ({
        date: toDateOnly(addDaysDateOnly(start, p.day)),
        balance: p.balance.toString(),
      }));
      return {
        response: {
          points,
          lowest: {
            date: toDateOnly(addDaysDateOnly(start, curve.lowest.day)),
            balance: curve.lowest.balance.toString(),
          },
        },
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

  /** Flux net de la précédente par catégorie et par jour depuis son début (pending comprises). */
  private async previousNetByCategory(
    accountId: string,
    previous: Period,
    categories: Array<{ id: string; isPeriodTrigger: boolean }>,
  ): Promise<Map<string, Map<number, bigint>>> {
    const loaded = await this.transactionRepository.findAllByAccountUnpaginated(
      accountId,
      { startDate: previous.startDate, endDate: previous.endDate ?? undefined },
    );
    const window = toWindowPeriod(previous, categories);
    const out = new Map<string, Map<number, bigint>>();
    for (const t of filterPeriodWindow(loaded, window)) {
      if (!t.categoryId) continue;
      const days = out.get(t.categoryId) ?? new Map<number, bigint>();
      const d = dayIndex(previous.startDate, t.date);
      days.set(d, (days.get(d) ?? ZERO) + t.amount);
      out.set(t.categoryId, days);
    }
    return out;
  }

  /** Période fermée dont le début est le plus proche avant celui de la période (comme la Projection). */
  private findPrevious(period: Period, all: Period[]): Period | null {
    let best: Period | null = null;
    for (const p of all) {
      if (p.isActive || p.startDate >= period.startDate) continue;
      if (!best || p.startDate > best.startDate) best = p;
    }
    return best;
  }
}

/** Poids du jour = ce que la précédente a sorti (-1) ou reçu (+1) dans la catégorie ce jour-là. */
function pastWeights(
  net: Map<number, bigint> | undefined,
  sign: 1 | -1,
): Map<number, bigint> {
  const out = new Map<number, bigint>();
  if (!net) return out;
  for (const [day, value] of net) {
    const w = sign === 1 ? value : -value;
    if (w > ZERO) out.set(day, w);
  }
  return out;
}
