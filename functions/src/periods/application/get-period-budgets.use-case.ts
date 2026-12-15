import { Injectable } from '@nestjs/common';
import { ensureBelongsToAccount } from '../../shared/domain/account-ownership';
import { BudgetInstance } from '../../budgets/domain/budget-instance.entity';
import { BudgetRepository } from '../../budgets/domain/budget.repository.interface';
import { PeriodRepository } from '../domain/period.repository.interface';

export interface GetPeriodBudgetsCommand {
  accountId: string;
  periodId: string;
}

@Injectable()
export class GetPeriodBudgetsUseCase {
  constructor(
    private readonly periodRepository: PeriodRepository,
    private readonly budgetRepository: BudgetRepository,
  ) {}

  async execute(command: GetPeriodBudgetsCommand): Promise<BudgetInstance[]> {
    ensureBelongsToAccount(
      await this.periodRepository.findById(command.periodId),
      command.accountId,
      'Period',
    );
    return this.budgetRepository.findAllByPeriod(command.periodId);
  }
}
