import { Inject, Injectable } from '@nestjs/common';
import {
  TransactionRepository,
  FindAllTransactionsOptions,
  PaginatedResult,
} from '../domain/transaction.repository.interface';
import { Transaction } from '../domain/transaction.entity';
import { PeriodRepository } from '../../periods/domain/period.repository.interface';
import { CategoryRepository } from '../../categories/domain/category.repository.interface';
import { ensureBelongsToAccount } from '../../shared/domain/account-ownership';
import { toWindowPeriod } from '../../reporting/domain/period-window';

export interface GetTransactionsOptions extends FindAllTransactionsOptions {
  /** Restreint la liste à la fenêtre de cette période (404 si inconnue ou d'un autre compte). */
  periodId?: string;
}

@Injectable()
export class GetTransactionsByAccountUseCase {
  constructor(
    private readonly transactionRepository: TransactionRepository,
    @Inject(PeriodRepository)
    private readonly periodRepository: PeriodRepository,
    @Inject(CategoryRepository)
    private readonly categoryRepository: CategoryRepository,
  ) {}

  async execute(
    accountId: string,
    options?: GetTransactionsOptions,
  ): Promise<PaginatedResult<Transaction>> {
    if (!options?.periodId) {
      return this.transactionRepository.findAllByAccount(accountId, options);
    }
    const { periodId, ...filters } = options;
    const period = ensureBelongsToAccount(
      await this.periodRepository.findById(periodId),
      accountId,
      'Period',
    );
    // startDate/endDate saisis restreignent la fenêtre de la période (ET,
    // jamais un élargissement) ; sa fenêtre (la même que le prévu, prochaine
    // paie exclue) est appliquée par le dépôt, pas une borne de fin.
    const periodWindow = toWindowPeriod(
      period,
      await this.categoryRepository.findAllByAccount(accountId),
    );
    return this.transactionRepository.findAllByAccount(accountId, {
      ...filters,
      periodWindow,
    });
  }
}
