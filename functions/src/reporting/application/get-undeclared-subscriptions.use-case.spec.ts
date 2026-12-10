import { GetUndeclaredSubscriptionsUseCase } from './get-undeclared-subscriptions.use-case';
import { TransactionRepository } from '../../transactions/domain/transaction.repository.interface';
import { RecurringTransactionRepository } from '../../recurring/domain/recurring-transaction.repository.interface';
import { Transaction } from '../../transactions/domain/transaction.entity';
import { RecurringTransaction } from '../../recurring/domain/recurring-transaction.entity';
import { subscriptionKey } from '../domain/anomaly-keys';

const tx = (date: string, description = 'PRLV 4521 NETFLIX', amount = -1399) =>
  Transaction.create({
    accountId: 'acc-1',
    categoryId: 'cat-1',
    date: new Date(`${date}T00:00:00Z`),
    description,
    amount: BigInt(amount),
    reconciled: false,
    pending: false,
  });

describe('GetUndeclaredSubscriptionsUseCase', () => {
  const transactions = { findAllByAccountUnpaginated: jest.fn() };
  const recurrings = { findAllByAccount: jest.fn() };
  const ignored = { findKeysByAccount: jest.fn(), addKeys: jest.fn() };
  let useCase: GetUndeclaredSubscriptionsUseCase;

  beforeEach(() => {
    jest.resetAllMocks();
    jest.useFakeTimers().setSystemTime(new Date('2026-12-15T10:00:00Z'));
    useCase = new GetUndeclaredSubscriptionsUseCase(
      transactions as unknown as TransactionRepository,
      recurrings as unknown as RecurringTransactionRepository,
      ignored,
    );
    transactions.findAllByAccountUnpaginated.mockResolvedValue([
      tx('2026-09-05'),
      tx('2026-10-06'),
      tx('2026-11-05'),
    ]);
    recurrings.findAllByAccount.mockResolvedValue([]);
    ignored.findKeysByAccount.mockResolvedValue(new Set());
  });

  afterEach(() => jest.useRealTimers());

  it('reads 6 months before the current month up to today and returns the proposals with the amount as text', async () => {
    const result = await useCase.execute('acc-1');

    expect(transactions.findAllByAccountUnpaginated).toHaveBeenCalledWith(
      'acc-1',
      {
        startDate: new Date('2026-06-01T00:00:00Z'),
        endDate: new Date('2026-12-15T00:00:00Z'),
      },
    );
    expect(result).toEqual([
      {
        normalizedLabel: 'prlv netflix',
        label: 'PRLV 4521 NETFLIX',
        amount: '-1399',
        categoryId: 'cat-1',
        dayOfMonth: 5,
        occurrences: 3,
      },
    ]);
  });

  it('proposes nothing for a series already declared', async () => {
    recurrings.findAllByAccount.mockResolvedValue([
      RecurringTransaction.create({
        accountId: 'acc-1',
        categoryId: null,
        description: 'Netflix',
        amount: BigInt(-1399),
        dayOfMonth: 5,
      }),
    ]);
    expect(await useCase.execute('acc-1')).toEqual([]);
  });

  it('proposes nothing for an ignored series', async () => {
    ignored.findKeysByAccount.mockResolvedValue(
      new Set([subscriptionKey('prlv netflix', 1399n)]),
    );
    expect(await useCase.execute('acc-1')).toEqual([]);
  });

  it('propagates a read error of the ignored keys (no fallback)', async () => {
    ignored.findKeysByAccount.mockRejectedValue(new Error('db'));
    await expect(useCase.execute('acc-1')).rejects.toThrow('db');
  });
});
