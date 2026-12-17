import { Transaction } from './transaction.entity';

describe('Transaction Entity', () => {
  it('should throw error if description is empty', () => {
    expect(() => {
      Transaction.create({
        accountId: 'acc-123',
        categoryId: 'cat-456',
        date: new Date(),
        description: '',
        amount: BigInt(-1000),
        reconciled: false,
        pending: false,
        metadata: {},
      });
    }).toThrow('Description is required');
  });

  it('should throw error if accountId is missing', () => {
    expect(() => {
      Transaction.create({
        accountId: '',
        categoryId: 'cat-456',
        date: new Date(),
        description: 'Test',
        amount: BigInt(-1000),
        reconciled: false,
        pending: false,
        metadata: {},
      });
    }).toThrow('Account ID is required');
  });
});
