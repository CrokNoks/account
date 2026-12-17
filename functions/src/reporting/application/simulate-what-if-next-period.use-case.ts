import { Injectable, Logger } from '@nestjs/common';
import { AccountRepository } from '../../accounts/domain/account.repository.interface';
import { PeriodRepository } from '../../periods/domain/period.repository.interface';
import { TransactionRepository } from '../../transactions/domain/transaction.repository.interface';
import { BudgetRepository } from '../../budgets/domain/budget.repository.interface';
import { proposedAmountForPeriod } from '../../budgets/domain/proposed-amount';
import { CategoryRepository } from '../../categories/domain/category.repository.interface';
import { AccountReferencesService } from '../../account-references/application/account-references.service';
import {
  DomainValidationError,
  NotFoundError,
} from '../../shared/domain/errors';
import { addDaysDateOnly, toDateOnly } from '../../shared/domain/date-only';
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

export interface Budget {
  categoryId: string;
  amount: bigint;
}

export interface SimulateWhatIfNextPeriodCommand {
  accountId: string;
  /** L'active. */
  periodId: string;
  /** `null` = budgets enregistrés ; `[]` = aucun budget. */
  activeBudgets: Budget[] | null;
  /** `null` = montants par défaut ; `[]` = aucun budget. */
  nextBudgets: Budget[] | null;
}

export interface WhatIfNextLineResponse extends WhatIfCurveLineResponse {
  /** Prévu de fin de l'active (enregistré ou simulé) = solde de départ de la suivante. */
  startBalance: string;
  forecastBalance: string;
}

/** Sans `ok`, seul `status` est présent. */
export interface WhatIfNextResponse {
  status: 'ok' | 'no_end_date' | 'no_previous';
  startDate?: string;
  endDate?: string;
  defaults?: Array<{ categoryId: string; amount: string }>;
  /** Active enregistrée + montants par défaut. */
  saved?: WhatIfNextLineResponse;
  /** `null` si ni l'active ni la suivante ne sont saisies. */
  simulated?: WhatIfNextLineResponse | null;
}

/**
 * Période suivante simulée (spec et-si-periode-suivante), lecture seule : départ = prévu de fin de
 * l'active (`computePeriodForecast`, budgets simulés ou enregistrés), prévu de la suivante sans
 * réel, courbe `buildWhatIfCurve` ancrée sur le jour -1 (la veille du début) au rythme de la
 * dernière période fermée avant l'active. Aucune dépendance à « aujourd'hui ».
 */
@Injectable()
export class SimulateWhatIfNextPeriodUseCase {
  private readonly logger = new Logger(SimulateWhatIfNextPeriodUseCase.name);

  constructor(
    private readonly accountRepository: AccountRepository,
    private readonly periodRepository: PeriodRepository,
    private readonly transactionRepository: TransactionRepository,
    private readonly budgetRepository: BudgetRepository,
    private readonly categoryRepository: CategoryRepository,
    private readonly references: AccountReferencesService,
  ) {}

  async execute(
    command: SimulateWhatIfNextPeriodCommand,
  ): Promise<WhatIfNextResponse> {
    const { accountId, periodId, activeBudgets, nextBudgets } = command;
    const ids = [
      ...(activeBudgets ?? []).map((b) => b.categoryId),
      ...(nextBudgets ?? []).map((b) => b.categoryId),
    ];
    const hasDuplicates = [activeBudgets, nextBudgets].some(
      (list) =>
        list !== null &&
        new Set(list.map((b) => b.categoryId)).size !== list.length,
    );

    const [input, allPeriods, savedRows, templates, referencesError] =
      await Promise.all([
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
        this.budgetRepository.findTemplatesByAccount(accountId),
        hasDuplicates || ids.length === 0
          ? Promise.resolve(null)
          : this.references.ensureCategories(accountId, ids).then(
              () => null,
              (error: unknown) => error,
            ),
      ]);
    // Une saisie invalide lève : jamais de repli sur l'enregistré, donc jamais de départ faux.
    if (hasDuplicates)
      throw new DomainValidationError('Duplicated category in budgets');
    if (referencesError) throw referencesError as Error;

    const active = allPeriods.find((p) => p.id === periodId);
    if (!active || !active.isActive)
      throw new NotFoundError('Account or Period not found');
    const previous = findPrevious(active, allPeriods);
    if (!active.endDate || (previous && !previous.endDate))
      return { status: 'no_end_date' };
    if (!previous || !previous.endDate) return { status: 'no_previous' };

    const durationDays = dayIndex(active.startDate, active.endDate) + 1;
    const nextStart = addDaysDateOnly(active.endDate, 1);
    const nextEnd = addDaysDateOnly(nextStart, durationDays - 1);
    const endIndex = durationDays - 1;

    // Défauts : une ligne par catégorie existante (le défaut d'une catégorie supprimée est ignoré).
    const configured = new Map(templates.map((t) => [t.categoryId, t.amount]));
    const defaults: Budget[] = input.categories.map((c) => ({
      categoryId: c.id,
      amount: proposedAmountForPeriod(configured.get(c.id)),
    }));

    const savedActive = savedRows.map((b) => ({
      categoryId: b.categoryId,
      amount: b.amountAllocated,
    }));
    const forecastOfActive = (budgets: Budget[]) =>
      computePeriodForecast({
        startBalance: input.startBalance,
        categories: input.categories,
        realByCategory: input.realByCategory,
        uncategorized: input.uncategorized,
        budgets,
      }).forecastBalance;

    const netByCategory = await previousNetByCategory(
      this.transactionRepository,
      accountId,
      previous,
      input.categories,
    );

    const line = (
      startBalance: bigint,
      budgets: Budget[],
    ): { response: WhatIfNextLineResponse; anchorGap: bigint } => {
      // La suivante n'a aucun réel : prévu = départ + budgets (règle du prévu, une seule fois).
      const forecast = computePeriodForecast({
        startBalance,
        categories: input.categories,
        realByCategory: new Map(),
        uncategorized: BigInt(0),
        budgets,
      });
      const curve = buildWhatIfCurve({
        todayIndex: -1,
        endIndex,
        todayBalance: startBalance,
        targetBalance: forecast.forecastBalance,
        known: [],
        buckets: bucketsFromForecast(forecast, netByCategory),
      });
      return {
        response: {
          startBalance: startBalance.toString(),
          forecastBalance: forecast.forecastBalance.toString(),
          ...toLineResponse(nextStart, curve),
        },
        anchorGap: curve.anchorGap,
      };
    };

    const saved = line(forecastOfActive(savedActive), defaults);
    const simulated =
      activeBudgets === null && nextBudgets === null
        ? null
        : line(
            forecastOfActive(activeBudgets ?? savedActive),
            nextBudgets ?? defaults,
          );

    this.logger.log({
      event: 'what_if_next_period_built',
      accountId,
      periodId,
      simulated: simulated !== null,
      lastDay: endIndex,
      savedAnchorGap: saved.anchorGap.toString(),
      simulatedAnchorGap: simulated?.anchorGap.toString() ?? null,
    });
    return {
      status: 'ok',
      startDate: toDateOnly(nextStart),
      endDate: toDateOnly(nextEnd),
      defaults: defaults.map((d) => ({
        categoryId: d.categoryId,
        amount: d.amount.toString(),
      })),
      saved: saved.response,
      simulated: simulated?.response ?? null,
    };
  }
}
