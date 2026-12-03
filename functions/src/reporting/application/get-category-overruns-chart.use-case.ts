import { Injectable, Logger } from '@nestjs/common';
import { CategoryRepository } from '../../categories/domain/category.repository.interface';
import { CategoryType } from '../../categories/domain/category.entity';
import { TransactionRepository } from '../../transactions/domain/transaction.repository.interface';
import { BudgetRepository } from '../../budgets/domain/budget.repository.interface';
import { PeriodRepository } from '../../periods/domain/period.repository.interface';
import { ensureBelongsToAccount } from '../../shared/domain/account-ownership';
import {
  DomainValidationError,
  NotFoundError,
} from '../../shared/domain/errors';
import { closedPeriods, loadOverrunsByPeriod } from './period-overruns';

export interface CategoryOverrunChartPoint {
  periodId: string;
  startDate: string;
  endDate: string;
  budget: string;
  /** Réel signé en centimes (dépense négative), `pending` exclues. */
  real: string;
  overrun: string;
}

export interface CategoryOverrunsChartResponse {
  categoryId: string;
  points: CategoryOverrunChartPoint[];
}

@Injectable()
export class GetCategoryOverrunsChartUseCase {
  private readonly logger = new Logger(GetCategoryOverrunsChartUseCase.name);

  constructor(
    private readonly categoryRepository: CategoryRepository,
    private readonly transactionRepository: TransactionRepository,
    private readonly budgetRepository: BudgetRepository,
    private readonly periodRepository: PeriodRepository,
  ) {}

  async execute(
    accountId: string,
    categoryId: string,
    startPeriodId: string,
    endPeriodId: string,
  ): Promise<CategoryOverrunsChartResponse> {
    // Lectures de tête indépendantes lancées ensemble, contrôles ensuite dans l'ordre historique.
    const [foundFirst, foundLast, categories, allPeriods] = await Promise.all([
      this.periodRepository.findById(startPeriodId),
      this.periodRepository.findById(endPeriodId),
      this.categoryRepository.findAllByAccount(accountId),
      this.periodRepository.findAllByAccount(accountId),
    ]);
    const first = ensureBelongsToAccount(foundFirst, accountId, 'Period');
    const last = ensureBelongsToAccount(foundLast, accountId, 'Period');
    if (first.isActive || last.isActive) {
      throw new DomainValidationError('Periods must be closed');
    }
    if (first.startDate.getTime() > last.startDate.getTime()) {
      throw new DomainValidationError(
        'Start period must not be after end period',
      );
    }

    const category = categories.find((c) => c.id === categoryId);
    if (!category) throw new NotFoundError('Category not found');
    if (
      category.type !== CategoryType.EXPENSE &&
      category.type !== CategoryType.SAVINGS
    ) {
      throw new DomainValidationError(
        'Category must be an expense or savings category',
      );
    }

    const periods = closedPeriods(allPeriods)
      .filter(
        (p) =>
          p.startDate.getTime() >= first.startDate.getTime() &&
          p.startDate.getTime() <= last.startDate.getTime(),
      )
      .sort((a, b) => a.startDate.getTime() - b.startDate.getTime());

    const points: CategoryOverrunChartPoint[] = [];
    const byPeriod = await loadOverrunsByPeriod(
      this.transactionRepository,
      this.budgetRepository,
      accountId,
      periods,
      categories,
    );
    for (const period of periods) {
      const entries = byPeriod.get(period.id) ?? [];
      const entry = entries.find((e) => e.categoryId === categoryId);
      points.push({
        periodId: period.id,
        startDate: period.startDate.toISOString(),
        endDate: (period.endDate ?? period.startDate).toISOString(),
        budget: (entry?.budget ?? 0n).toString(),
        real: (entry?.real ?? 0n).toString(),
        overrun: (entry?.overrun ?? 0n).toString(),
      });
    }

    this.logger.log({
      event: 'overruns_chart_built',
      accountId,
      categoryId,
      startPeriodId,
      endPeriodId,
      periodCount: points.length,
    });
    return { categoryId, points };
  }
}
