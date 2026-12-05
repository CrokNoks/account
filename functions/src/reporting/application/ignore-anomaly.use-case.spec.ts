import { IgnoreAnomalyUseCase } from './ignore-anomaly.use-case';
import { TransactionRepository } from '../../transactions/domain/transaction.repository.interface';
import { NotFoundError } from '../../shared/domain/errors';
import { Transaction } from '../../transactions/domain/transaction.entity';

const tx = (id: string, accountId = 'acc-1') =>
  Transaction.create({
    id,
    accountId,
    categoryId: 'cat-1',
    date: new Date(),
    description: 'Desc',
    amount: BigInt(-1000),
    reconciled: false,
    pending: false,
  });

describe('IgnoreAnomalyUseCase', () => {
  let useCase: IgnoreAnomalyUseCase;
  const transactions = { findById: jest.fn(), updateMany: jest.fn() };
  const ignored = { addKeys: jest.fn(), findKeysByAccount: jest.fn() };

  beforeEach(() => {
    jest.resetAllMocks();
    useCase = new IgnoreAnomalyUseCase(
      transactions as unknown as TransactionRepository,
      ignored,
    );
    transactions.findById.mockImplementation((id: string) =>
      Promise.resolve(tx(id)),
    );
  });

  it('records one key per transaction in a single write, without touching transactions', async () => {
    await useCase.execute('acc-1', ['A', 'B'], 'duplicate');

    expect(ignored.addKeys).toHaveBeenCalledTimes(1);
    expect(ignored.addKeys).toHaveBeenCalledWith('acc-1', [
      'DUP-TRS-a',
      'DUP-TRS-b',
    ]);
    expect(transactions.updateMany).not.toHaveBeenCalled();
  });

  it('uses the outlier code for an outlier', async () => {
    await useCase.execute('acc-1', ['A'], 'outlier');
    expect(ignored.addKeys).toHaveBeenCalledWith('acc-1', ['OUT-TRS-a']);
  });

  it('writes one key per unique id', async () => {
    await useCase.execute('acc-1', ['A', 'A', 'B'], 'duplicate');
    expect(ignored.addKeys).toHaveBeenCalledWith('acc-1', [
      'DUP-TRS-a',
      'DUP-TRS-b',
    ]);
  });

  it('writes one key when the same uuid is given in two cases', async () => {
    await useCase.execute(
      'acc-1',
      ['ABCDEF01-2345-6789-ABCD-EF0123456789', 'abcdef01-2345-6789-abcd-ef0123456789'],
      'duplicate',
    );
    expect(ignored.addKeys).toHaveBeenCalledWith('acc-1', [
      'DUP-TRS-abcdef01-2345-6789-abcd-ef0123456789',
    ]);
  });

  it('refuses (404) the whole request when one transaction is of another account, without any write', async () => {
    transactions.findById.mockImplementation((id: string) =>
      Promise.resolve(tx(id, id === 'b' ? 'other-acc' : 'acc-1')),
    );
    await expect(
      useCase.execute('acc-1', ['A', 'B'], 'duplicate'),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(ignored.addKeys).not.toHaveBeenCalled();
  });

  it('refuses (404) an unknown id, same answer, without any write', async () => {
    transactions.findById.mockImplementation((id: string) =>
      Promise.resolve(id === 'A' ? tx('A') : null),
    );
    await expect(
      useCase.execute('acc-1', ['A', 'ghost'], 'outlier'),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(ignored.addKeys).not.toHaveBeenCalled();
  });

  it('propagates a write error', async () => {
    ignored.addKeys.mockRejectedValue(new Error('db down'));
    await expect(
      useCase.execute('acc-1', ['A', 'B'], 'duplicate'),
    ).rejects.toThrow('db down');
    expect(transactions.updateMany).not.toHaveBeenCalled();
  });
});
