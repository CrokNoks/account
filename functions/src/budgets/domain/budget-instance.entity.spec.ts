import { BudgetInstance } from './budget-instance.entity';

describe('BudgetInstance Entity', () => {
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
