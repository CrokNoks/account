import { GetPeriodComparisonUseCase } from './get-period-comparison.use-case';
import {
  BudgetBreakdownResponse,
  BudgetCategoryBreakdown,
  GetBudgetBreakdownUseCase,
} from './get-budget-breakdown.use-case';

const item = (
  categoryId: string,
  real: number,
  name = `Nom ${categoryId}`,
): BudgetCategoryBreakdown => ({
  categoryId,
  name,
  real: String(real),
  budget: '0',
  remaining: '0',
  percentage: 0,
});

const breakdown = (
  partial: Partial<BudgetBreakdownResponse>,
): BudgetBreakdownResponse => ({
  income: [],
  expenses: [],
  savings: [],
  transfers: [],
  ...partial,
});

describe('GetPeriodComparisonUseCase', () => {
  let getBreakdown: { execute: jest.Mock };
  let useCase: GetPeriodComparisonUseCase;

  beforeEach(() => {
    getBreakdown = {
      execute: jest.fn((_: string, periodId: string) =>
        Promise.resolve(
          periodId === 'p1'
            ? breakdown({
                income: [item('salaire', 250000)],
                expenses: [item('courses', -45000), item('loisirs', -10000)],
              })
            : breakdown({
                income: [item('salaire', 260000)],
                expenses: [item('courses', -30000), item('voyage', -80000)],
              }),
        ),
      ),
    };
    useCase = new GetPeriodComparisonUseCase(
      getBreakdown as unknown as GetBudgetBreakdownUseCase,
    );
  });

  it('reports the error of the first period when both fail (parallel reads)', async () => {
    getBreakdown.execute.mockImplementation((_: string, periodId: string) =>
      periodId === 'p1'
        ? new Promise((_res, rej) => setTimeout(() => rej(new Error('e1')), 20))
        : Promise.reject(new Error('e2')),
    );

    await expect(useCase.execute('acc-1', 'p1', 'p2')).rejects.toThrow('e1');
  });

  it('loads the breakdown of both periods', async () => {
    await useCase.execute('acc-1', 'p1', 'p2');

    expect(getBreakdown.execute).toHaveBeenCalledWith('acc-1', 'p1');
    expect(getBreakdown.execute).toHaveBeenCalledWith('acc-1', 'p2');
  });

  it('computes the difference period2 - period1 and the change of the amount in % of |period1|', async () => {
    const { expenses, income } = await useCase.execute('acc-1', 'p1', 'p2');

    expect(expenses.find((c) => c.categoryId === 'courses')).toEqual({
      categoryId: 'courses',
      name: 'Nom courses',
      period1Real: '-45000',
      period2Real: '-30000',
      diff: '15000',
      percentageDiff: -33.33, // 300 € spent instead of 450 €: 33.33 % less
    });
    expect(income[0]).toMatchObject({ diff: '10000', percentageDiff: 4 });
  });

  it('includes categories present in only one of the periods', async () => {
    const { expenses } = await useCase.execute('acc-1', 'p1', 'p2');

    expect(expenses.map((c) => c.categoryId)).toEqual([
      'courses',
      'loisirs',
      'voyage',
    ]);
    expect(expenses.find((c) => c.categoryId === 'loisirs')).toMatchObject({
      period2Real: '0',
      diff: '10000',
      percentageDiff: -100,
    });
  });

  it('returns 0 % when the category was empty in period 1', async () => {
    const { expenses } = await useCase.execute('acc-1', 'p1', 'p2');

    expect(expenses.find((c) => c.categoryId === 'voyage')).toMatchObject({
      period1Real: '0',
      diff: '-80000',
      percentageDiff: 0,
    });
  });

  it('gives a positive % when an expense grows, a negative one when an income falls', async () => {
    getBreakdown.execute.mockImplementation((_: string, periodId: string) =>
      Promise.resolve(
        periodId === 'p1'
          ? breakdown({
              income: [item('salaire', 250000)],
              expenses: [item('dechets', -3683)],
            })
          : breakdown({
              income: [item('salaire', 200000)],
              expenses: [item('dechets', -3685)],
            }),
      ),
    );

    const { expenses, income } = await useCase.execute('acc-1', 'p1', 'p2');

    expect(expenses[0]).toMatchObject({ diff: '-2', percentageDiff: 0.05 });
    expect(income[0]).toMatchObject({ diff: '-50000', percentageDiff: -20 });
  });

  it('returns empty groups when both periods are empty', async () => {
    getBreakdown.execute.mockResolvedValue(breakdown({}));

    expect(await useCase.execute('acc-1', 'p1', 'p2')).toEqual(breakdown({}));
  });
});
