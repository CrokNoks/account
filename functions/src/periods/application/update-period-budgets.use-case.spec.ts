import { UpdatePeriodBudgetsUseCase } from './update-period-budgets.use-case';
import { PeriodRepository } from '../domain/period.repository.interface';
import { Period } from '../domain/period.entity';
import { BudgetRepository } from '../../budgets/domain/budget.repository.interface';
import { BudgetInstance } from '../../budgets/domain/budget-instance.entity';
import { AccountReferencesService } from '../../account-references/application/account-references.service';
import {
  DomainValidationError,
  NotFoundError,
} from '../../shared/domain/errors';

describe('UpdatePeriodBudgetsUseCase', () => {
  let repository: {
    replaceForPeriod: jest.Mock;
  };
  let useCase: UpdatePeriodBudgetsUseCase;
  let refs: { ensureCategories: jest.Mock };
  let periods: { findById: jest.Mock };

  beforeEach(() => {
    repository = {
      replaceForPeriod: jest.fn().mockResolvedValue(undefined),
    };
    refs = { ensureCategories: jest.fn().mockResolvedValue(undefined) };
    periods = {
      findById: jest.fn().mockResolvedValue(
        Period.create({
          id: 'per-1',
          accountId: 'acc-1',
          startDate: new Date('2026-01-01'),
          endDate: null,
        }),
      ),
    };
    useCase = new UpdatePeriodBudgetsUseCase(
      periods as unknown as PeriodRepository,
      repository as unknown as BudgetRepository,
      refs as unknown as AccountReferencesService,
    );
  });

  it('replaces the budgets of the period in one atomic call', async () => {
    const result = await useCase.execute({
      accountId: 'acc-1',
      periodId: 'per-1',
      budgets: [
        { categoryId: 'cat-courses', amountAllocated: BigInt(-40000) },
        { categoryId: 'cat-salaire', amountAllocated: BigInt(250000) },
      ],
    });

    expect(repository.replaceForPeriod).toHaveBeenCalledTimes(1);
    expect(repository.replaceForPeriod).toHaveBeenCalledWith('per-1', result);
    expect(result).toHaveLength(2);
    expect(result.every((b) => b instanceof BudgetInstance)).toBe(true);
    expect(result.every((b) => b.periodId === 'per-1')).toBe(true);
  });

  it.each([
    ['unknown', () => null],
    [
      'of another account',
      () =>
        Period.create({
          id: 'per-1',
          accountId: 'acc-2',
          startDate: new Date('2026-01-01'),
          endDate: null,
        }),
    ],
  ])(
    'answers 404 for a period %s, before reading categories and without writing',
    async (_label, found) => {
      periods.findById.mockResolvedValue(found());

      await expect(
        useCase.execute({
          accountId: 'acc-1',
          periodId: 'per-1',
          budgets: [{ categoryId: 'cat-foreign', amountAllocated: BigInt(-1) }],
        }),
      ).rejects.toBeInstanceOf(NotFoundError);
      expect(refs.ensureCategories).not.toHaveBeenCalled();
      expect(repository.replaceForPeriod).not.toHaveBeenCalled();
    },
  );

  it.each([
    [
      'some',
      [
        { categoryId: 'cat-a', amountAllocated: BigInt(0) },
        { categoryId: 'cat-b', amountAllocated: BigInt(-100) },
      ],
      ['cat-b'],
    ],
    ['all', [{ categoryId: 'cat-a', amountAllocated: BigInt(0) }], []],
  ])(
    'drops budgets allocated to 0 (%s of them)',
    async (
      _label: string,
      budgets: Array<{ categoryId: string; amountAllocated: bigint }>,
      kept: string[],
    ) => {
      const result = await useCase.execute({
        accountId: 'acc-1',
        periodId: 'per-1',
        budgets,
      });

      expect(result.map((b) => b.categoryId)).toEqual(kept);
      expect(repository.replaceForPeriod).toHaveBeenCalledWith('per-1', result);
    },
  );

  it('refuses a category of another account before deleting anything', async () => {
    refs.ensureCategories.mockRejectedValue(
      new DomainValidationError('Category does not belong to this account'),
    );

    await expect(
      useCase.execute({
        accountId: 'acc-1',
        periodId: 'per-1',
        budgets: [{ categoryId: 'cat-foreign', amountAllocated: BigInt(-100) }],
      }),
    ).rejects.toBeInstanceOf(DomainValidationError);
    expect(refs.ensureCategories).toHaveBeenCalledWith('acc-1', [
      'cat-foreign',
    ]);
    expect(repository.replaceForPeriod).not.toHaveBeenCalled();
  });

  describe('expectedBudgets (concurrent change)', () => {
    it('forwards the expected budgets without the ones at 0', async () => {
      await useCase.execute({
        accountId: 'acc-1',
        periodId: 'per-1',
        budgets: [{ categoryId: 'cat-a', amountAllocated: BigInt(-100) }],
        expectedBudgets: [
          { categoryId: 'cat-a', amountAllocated: BigInt(-90) },
          { categoryId: 'cat-b', amountAllocated: BigInt(0) },
        ],
      });

      expect(repository.replaceForPeriod).toHaveBeenCalledWith(
        'per-1',
        expect.any(Array),
        [{ categoryId: 'cat-a', amountAllocated: BigInt(-90) }],
      );
    });

    it('an empty expected list is a value: it is forwarded', async () => {
      await useCase.execute({
        accountId: 'acc-1',
        periodId: 'per-1',
        budgets: [],
        expectedBudgets: [],
      });

      expect(repository.replaceForPeriod).toHaveBeenCalledWith('per-1', [], []);
    });
  });
});
