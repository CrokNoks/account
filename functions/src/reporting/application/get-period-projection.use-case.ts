import { Injectable, Logger } from '@nestjs/common';
import { AccountRepository } from '../../accounts/domain/account.repository.interface';
import { PeriodRepository } from '../../periods/domain/period.repository.interface';
import { TransactionRepository } from '../../transactions/domain/transaction.repository.interface';
import { RecurringTransactionRepository } from '../../recurring/domain/recurring-transaction.repository.interface';
import { CategoryRepository } from '../../categories/domain/category.repository.interface';
import { Period } from '../../periods/domain/period.entity';
import { NotFoundError } from '../../shared/domain/errors';
import { todayDateOnly } from '../../shared/domain/date-only';
import {
  filterPeriodWindow,
  toWindowPeriod,
} from '../../shared/domain/period-window';
import { buildPeriodProjection } from '../domain/period-projection';
import { loadPeriodForecastInput } from './load-period-forecast-input';

export interface PeriodProjectionPoint {
  day: number;
  date: string;
  actual: string | null;
  projected: string | null;
  previous: string | null;
}

/** Sans `ok`, aucune courbe ni montant (le front affiche un message). */
export type PeriodProjectionResponse =
  | { status: 'no_previous'; previousPeriodId: string | null }
  | { status: 'no_end_date'; previousPeriodId: string | null }
  | {
      status: 'ok';
      previousPeriodId: string;
      points: PeriodProjectionPoint[];
      todayDay: number;
      lastDay: number;
      upcomingToday: string;
      finalBalance: string;
      byCategory: Array<{ categoryId: string | null; amount: string }>;
    };

@Injectable()
export class GetPeriodProjectionUseCase {
  private readonly logger = new Logger(GetPeriodProjectionUseCase.name);

  constructor(
    private readonly accountRepository: AccountRepository,
    private readonly periodRepository: PeriodRepository,
    private readonly transactionRepository: TransactionRepository,
    private readonly categoryRepository: CategoryRepository,
    private readonly recurringRepository: RecurringTransactionRepository,
  ) {}

  async execute(
    accountId: string,
    periodId: string,
    today: Date = todayDateOnly(),
  ): Promise<PeriodProjectionResponse> {
    const [input, allPeriods] = await Promise.all([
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
    ]);
    const period = allPeriods.find((p) => p.id === periodId);
    if (!period) throw new NotFoundError('Account or Period not found');

    const previousPeriod = this.findPrevious(period, allPeriods);
    const response = await this.build(
      accountId,
      period,
      previousPeriod,
      input,
      today,
    );

    this.logger.log({
      event: 'period_projection_built',
      accountId,
      periodId,
      status: response.status,
      hasPrevious: previousPeriod !== null,
      todayDay: response.status === 'ok' ? response.todayDay : null,
      lastDay: response.status === 'ok' ? response.lastDay : null,
    });
    return response;
  }

  private async build(
    accountId: string,
    period: Period,
    previousPeriod: Period | null,
    input: Awaited<ReturnType<typeof loadPeriodForecastInput>>,
    today: Date,
  ): Promise<PeriodProjectionResponse> {
    const previousPeriodId = previousPeriod?.id ?? null;
    if (!period.endDate) return { status: 'no_end_date', previousPeriodId };
    if (!previousPeriod) return { status: 'no_previous', previousPeriodId };
    if (!previousPeriod.endDate)
      return { status: 'no_end_date', previousPeriodId };

    // Départ et fenêtre de la précédente (fermée) : chargement borné à sa fin.
    const [account, starts, loaded, recurrings] = await Promise.all([
      this.accountRepository.findById(accountId),
      this.transactionRepository.sumAmountsBeforeDateByBalance(
        accountId,
        previousPeriod.startDate,
      ),
      this.transactionRepository.findAllByAccountUnpaginated(accountId, {
        startDate: previousPeriod.startDate,
        endDate: previousPeriod.endDate,
      }),
      this.recurringRepository.findAllByAccount(accountId),
    ]);
    if (!account) throw new NotFoundError('Account or Period not found');
    const previousWindow = toWindowPeriod(previousPeriod, input.categories);

    const projection = buildPeriodProjection({
      start: period.startDate,
      end: period.endDate,
      today,
      startNonPending: input.startNonPending,
      transactions: input.periodTransactions,
      recurringCategoryIds: new Set(
        recurrings.flatMap((r) => (r.categoryId ? [r.categoryId] : [])),
      ),
      recurrings: recurrings.map((r) => ({
        id: r.id,
        categoryId: r.categoryId,
        description: r.description,
        amount: r.amount,
        dayOfMonth: r.dayOfMonth,
      })),
      previous: {
        start: previousPeriod.startDate,
        end: previousPeriod.endDate,
        startNonPending: account.initialBalance + starts.nonPending,
        transactions: filterPeriodWindow(loaded, previousWindow),
      },
    });

    return {
      status: 'ok',
      previousPeriodId: previousPeriod.id,
      points: projection.points.map((p) => ({
        day: p.day,
        date: p.date,
        actual: p.actual?.toString() ?? null,
        projected: p.projected?.toString() ?? null,
        previous: p.previous?.toString() ?? null,
      })),
      todayDay: projection.todayDay,
      lastDay: projection.lastDay,
      upcomingToday: projection.upcomingToday.toString(),
      finalBalance: projection.finalBalance.toString(),
      byCategory: projection.byCategory.map((c) => ({
        categoryId: c.categoryId,
        amount: c.amount.toString(),
      })),
    };
  }

  /** Période fermée dont le début est le plus proche avant celui de la période. */
  private findPrevious(period: Period, all: Period[]): Period | null {
    let best: Period | null = null;
    for (const p of all) {
      if (p.isActive || p.startDate >= period.startDate) continue;
      if (!best || p.startDate > best.startDate) best = p;
    }
    return best;
  }
}
