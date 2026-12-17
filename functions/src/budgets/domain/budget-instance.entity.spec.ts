import { BudgetInstance } from './budget-instance.entity';

describe('BudgetInstance Entity', () => {
  it('generates an id when none is given and keeps the one provided', () => {
    const base = {
      periodId: 'per-1',
      categoryId: 'cat-1',
      amountAllocated: BigInt(-1000),
    };

    expect(BudgetInstance.create(base).id).toEqual(expect.any(String));
    expect(BudgetInstance.create({ ...base, id: 'bud-1' }).id).toBe('bud-1');
  });

  it('should throw if periodId is missing', () => {
    expect(() => {
      BudgetInstance.create({
        periodId: '',
        categoryId: 'cat-456',
        amountAllocated: BigInt(-1000),
      });
    }).toThrow('Period ID is required');
  });

  it('should throw if categoryId is missing', () => {
    expect(() => {
      BudgetInstance.create({
        periodId: 'per-123',
        categoryId: '',
        amountAllocated: BigInt(-1000),
      });
    }).toThrow('Category ID is required');
  });
});
