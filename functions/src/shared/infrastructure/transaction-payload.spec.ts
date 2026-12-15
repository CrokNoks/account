import { toTransactionPayload } from './transaction-payload';

describe('toTransactionPayload', () => {
  it('does not send any savings_goal_id key to the SQL function', () => {
    const payload = toTransactionPayload({
      id: 'tx-1',
      accountId: 'acc-1',
      categoryId: null,
      date: new Date('2026-03-01'),
      description: 'Coffee',
      amount: BigInt(-350),
      reconciled: false,
      pending: false,
      createdAt: new Date('2026-03-01'),
      updatedAt: new Date('2026-03-01'),
    });

    expect(payload).not.toHaveProperty('savings_goal_id');
    expect(payload.amount).toBe('-350');
  });
});
