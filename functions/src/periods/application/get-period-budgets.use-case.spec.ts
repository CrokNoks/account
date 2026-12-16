import { NotFoundError } from '../../shared/domain/errors';
import { BudgetInstance } from '../../budgets/domain/budget-instance.entity';
import { BudgetRepository } from '../../budgets/domain/budget.repository.interface';
import { Period } from '../domain/period.entity';
import { PeriodRepository } from '../domain/period.repository.interface';
import { GetPeriodBudgetsUseCase } from './get-period-budgets.use-case';

describe('GetPeriodBudgetsUseCase', () => {
  let period: Period;
  let budgets: BudgetInstance[];
  let periods: { findById: jest.Mock };
  let repo: { findAllByPeriod: jest.Mock };
  let useCase: GetPeriodBudgetsUseCase;

  beforeEach(() => {
    period = Period.create({
      id: 'p1',
      accountId: 'acc-1',
      startDate: new Date('2026-01-01'),
      endDate: null,
      isActive: true,
    });
    budgets = [
      BudgetInstance.create({
        periodId: 'p1',
        categoryId: 'cat-1',
        amountAllocated: BigInt(-100),
      }),
    ];
    periods = { findById: jest.fn().mockResolvedValue(period) };
    repo = { findAllByPeriod: jest.fn().mockResolvedValue(budgets) };
    useCase = new GetPeriodBudgetsUseCase(
      periods as unknown as PeriodRepository,
      repo as unknown as BudgetRepository,
    );
  });

  it('returns the budgets of a period of the account', async () => {
    await expect(
      useCase.execute({ accountId: 'acc-1', periodId: 'p1' }),
    ).resolves.toBe(budgets);
    expect(repo.findAllByPeriod).toHaveBeenCalledWith('p1');
  });

  it('answers 404 without reading budgets for an unknown period', async () => {
    periods.findById.mockResolvedValue(null);
    await expect(
      useCase.execute({ accountId: 'acc-1', periodId: 'p1' }),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(repo.findAllByPeriod).not.toHaveBeenCalled();
  });

  it('answers 404 without reading budgets for a period of another account', async () => {
    await expect(
      useCase.execute({ accountId: 'acc-2', periodId: 'p1' }),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(repo.findAllByPeriod).not.toHaveBeenCalled();
  });
});
