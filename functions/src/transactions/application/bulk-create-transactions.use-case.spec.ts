import { BulkCreateTransactionsUseCase } from './bulk-create-transactions.use-case';
import { TransactionRepository } from '../domain/transaction.repository.interface';
import { MatchSmartRulesUseCase } from '../../smart-rules/application/match-smart-rules.use-case';
import { ApplyPeriodSwitchService } from '../../periods/application/apply-period-switch.service';
import { AccountReferencesService } from '../../account-references/application/account-references.service';
import { Logger } from '@nestjs/common';
import { DomainValidationError } from '../../shared/domain/errors';

describe('BulkCreateTransactionsUseCase', () => {
  let periodSwitch: { process: jest.Mock };
  let repository: { saveMany: jest.Mock; save: jest.Mock };
  let matchRules: { execute: jest.Mock; executeMany: jest.Mock };
  let useCase: BulkCreateTransactionsUseCase;
  let refs: jest.Mocked<AccountReferencesService>;

  const line = (overrides: Record<string, unknown> = {}) => ({
    categoryId: null as string | null,
    date: new Date('2026-03-01'),
    description: 'CB CARREFOUR',
    amount: BigInt(-4250),
    ...overrides,
  });

  beforeEach(() => {
    periodSwitch = {
      process: jest.fn((request: { transactions: unknown[] }) =>
        Promise.resolve({
          transactions: request.transactions,
          written: false,
          periodSwitch: null,
        }),
      ),
    };
    repository = {
      saveMany: jest.fn((list: unknown) => Promise.resolve(list)),
      save: jest.fn(),
    };
    matchRules = {
      execute: jest.fn().mockResolvedValue({ categoryId: null, tagIds: [] }),
      executeMany: jest.fn((accountId: string, descriptions: string[]) =>
        Promise.all(
          descriptions.map(
            (d) => matchRules.execute(accountId, d) as Promise<unknown>,
          ),
        ),
      ),
    };
    refs = {
      ensureAll: jest.fn().mockResolvedValue(undefined),
    } as unknown as jest.Mocked<AccountReferencesService>;
    useCase = new BulkCreateTransactionsUseCase(
      repository as unknown as TransactionRepository,
      matchRules as unknown as MatchSmartRulesUseCase,
      refs,
      periodSwitch as unknown as ApplyPeriodSwitchService,
    );
  });

  it('creates one transaction per line on the given account and saves them in one atomic call', async () => {
    const { transactions: result } = await useCase.execute({
      accountId: 'acc-1',
      transactions: [line(), line({ description: 'SNCF' })],
    });

    expect(result).toHaveLength(2);
    expect(result.every((t) => t.accountId === 'acc-1')).toBe(true);
    expect(repository.saveMany).toHaveBeenCalledTimes(1);
    expect(repository.saveMany).toHaveBeenCalledWith(result);
    expect(repository.save).not.toHaveBeenCalled();
  });

  it('refuses the whole import, before any write, when a later line references another account', async () => {
    refs.ensureAll.mockRejectedValue(
      new DomainValidationError('Category does not belong to this account'),
    );

    await expect(
      useCase.execute({
        accountId: 'acc-1',
        transactions: [line(), line({ categoryId: 'cat-foreign' })],
      }),
    ).rejects.toBeInstanceOf(DomainValidationError);
    expect(refs.ensureAll).toHaveBeenCalledTimes(1);
    expect(refs.ensureAll).toHaveBeenCalledWith('acc-1', [
      expect.objectContaining({}),
      expect.objectContaining({ categoryId: 'cat-foreign' }),
    ]);
    expect(matchRules.executeMany).not.toHaveBeenCalled();
    expect(periodSwitch.process).not.toHaveBeenCalled();
    expect(repository.saveMany).not.toHaveBeenCalled();
    expect(repository.save).not.toHaveBeenCalled();
  });

  it('applies smart rules to lines without category', async () => {
    matchRules.execute.mockResolvedValue({
      categoryId: 'cat-courses',
      tagIds: ['tag-rule'],
    });

    const {
      transactions: [tx],
    } = await useCase.execute({
      accountId: 'acc-1',
      transactions: [line({ tagIds: ['tag-user'] })],
    });

    expect(matchRules.execute).toHaveBeenCalledWith('acc-1', 'CB CARREFOUR');
    expect(tx.categoryId).toBe('cat-courses');
    expect(tx.tagIds).toEqual(['tag-user', 'tag-rule']);
  });

  it('CA1 — asks the rules once for all lines without category', async () => {
    await useCase.execute({
      accountId: 'acc-1',
      transactions: [
        line(),
        line({ categoryId: 'cat-manual' }),
        line({ description: 'SNCF' }),
      ],
    });

    expect(matchRules.executeMany).toHaveBeenCalledTimes(1);
    expect(matchRules.executeMany).toHaveBeenCalledWith('acc-1', [
      'CB CARREFOUR',
      'SNCF',
    ]);
  });

  it('does not call smart rules when a category is provided', async () => {
    const {
      transactions: [tx],
    } = await useCase.execute({
      accountId: 'acc-1',
      transactions: [line({ categoryId: 'cat-manual' })],
    });

    expect(matchRules.execute).not.toHaveBeenCalled();
    expect(tx.categoryId).toBe('cat-manual');
  });

  it('P7 : refuses the whole import, before any write, when one line is both reconciled and pending', async () => {
    await expect(
      useCase.execute({
        accountId: 'acc-1',
        transactions: [
          line(),
          line({ reconciled: true, pending: true }),
          line({ description: 'SNCF' }),
        ],
      }),
    ).rejects.toBeInstanceOf(DomainValidationError);
    expect(repository.saveMany).not.toHaveBeenCalled();
    expect(periodSwitch.process).not.toHaveBeenCalled();
  });

  it('defaults reconciled and pending to false', async () => {
    const {
      transactions: [tx],
    } = await useCase.execute({
      accountId: 'acc-1',
      transactions: [line()],
    });

    expect(tx.reconciled).toBe(false);
    expect(tx.pending).toBe(false);
  });

  it('converts the amount to bigint and the date to a Date', async () => {
    const {
      transactions: [tx],
    } = await useCase.execute({
      accountId: 'acc-1',
      transactions: [
        line({ amount: -1234 as unknown as bigint, date: '2026-04-02' }),
      ],
    });

    expect(tx.amount).toBe(BigInt(-1234));
    expect(tx.date).toEqual(new Date('2026-04-02'));
  });

  it('returns an empty list for an empty import', async () => {
    expect(
      await useCase.execute({ accountId: 'acc-1', transactions: [] }),
    ).toEqual({ transactions: [], periodSwitch: null });
    expect(repository.saveMany).not.toHaveBeenCalled();
    expect(repository.save).not.toHaveBeenCalled();
  });

  it('writes nothing when a later line is invalid', async () => {
    await expect(
      useCase.execute({
        accountId: 'acc-1',
        transactions: [line(), line({ description: '' })],
      }),
    ).rejects.toThrow('Description is required');
    expect(repository.saveMany).not.toHaveBeenCalled();
    expect(repository.save).not.toHaveBeenCalled();
  });

  it('propagates the error of the atomic call; no line is written separately', async () => {
    repository.saveMany.mockRejectedValue(new Error('db down'));

    await expect(
      useCase.execute({
        accountId: 'acc-1',
        transactions: [line(), line({ description: 'SNCF' })],
      }),
    ).rejects.toThrow('db down');
    expect(repository.saveMany).toHaveBeenCalledTimes(1);
    expect(repository.save).not.toHaveBeenCalled();
  });

  it('passes the tags (user and rule) of each line to the atomic call', async () => {
    matchRules.execute.mockResolvedValue({
      categoryId: null,
      tagIds: ['tag-rule'],
    });

    await useCase.execute({
      accountId: 'acc-1',
      transactions: [line({ tagIds: ['tag-user'] }), line()],
    });

    const [saved] = repository.saveMany.mock.calls[0] as [
      Array<{ tagIds: string[] }>,
    ];
    expect(saved.map((t) => t.tagIds)).toEqual([
      ['tag-user', 'tag-rule'],
      ['tag-rule'],
    ]);
  });

  it('hands the lines to the period switch service and saves them as before when nothing switched', async () => {
    const result = await useCase.execute({
      accountId: 'acc-1',
      transactions: [line()],
    });

    expect(periodSwitch.process).toHaveBeenCalledWith({
      accountId: 'acc-1',
      mode: 'create',
      cleanup: true,
      transactions: result.transactions,
    });
    expect(repository.saveMany).toHaveBeenCalledTimes(1);
    expect(result.periodSwitch).toBeNull();
  });

  it('does not save the lines a second time when the switch already wrote them atomically', async () => {
    const info = {
      closed: { id: 'p1', startDate: '2026-10-01', endDate: '2026-11-27' },
      opened: { id: 'p2', startDate: '2026-11-28', endDate: '2026-12-27' },
      count: 1,
      dateChanged: false,
    };
    periodSwitch.process.mockImplementation(
      (request: { transactions: unknown[] }) =>
        Promise.resolve({
          transactions: request.transactions,
          written: true,
          periodSwitch: info,
        }),
    );

    const result = await useCase.execute({
      accountId: 'acc-1',
      transactions: [line()],
    });

    expect(repository.saveMany).not.toHaveBeenCalled();
    expect(result.transactions).toHaveLength(1);
    expect(result.periodSwitch).toBe(info);
  });

  it('propagates a failed switch: nothing is saved separately', async () => {
    periodSwitch.process.mockRejectedValue(new Error('overlap'));

    await expect(
      useCase.execute({ accountId: 'acc-1', transactions: [line()] }),
    ).rejects.toThrow('overlap');
    expect(repository.saveMany).not.toHaveBeenCalled();
  });

  it('logs the import counts (numbers only) and writes the same lines', async () => {
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    const { transactions: result } = await useCase.execute({
      accountId: 'acc-1',
      transactions: [line({ description: 'SECRET' })],
      importStats: {
        excluded: 3,
        rechecked: 1,
        closeFlagged: 2,
        voiceMatched: 2,
      },
    });
    expect(result).toHaveLength(1);
    const out = log.mock.calls
      .map(([m]) => m as unknown)
      .filter((m): m is string => typeof m === 'string')
      .join('\n');
    expect(out).toContain(
      'sent=1 excluded=3 rechecked=1 closeFlagged=2 voice=2',
    );
    expect(out).not.toContain('SECRET');
    log.mockRestore();
  });

  it('logs no import review without counts', async () => {
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    await useCase.execute({ accountId: 'acc-1', transactions: [line()] });
    expect(
      log.mock.calls.some(
        ([m]) => typeof m === 'string' && m.startsWith('Import review'),
      ),
    ).toBe(false);
    log.mockRestore();
  });

  it('CA6 — logs durationMs and the row count, without any label or amount', async () => {
    const log = jest
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);

    await useCase.execute({
      accountId: 'acc-1',
      transactions: [line(), line({ description: 'SNCF' })],
    });

    const entry = log.mock.calls
      .map(([m]) => m as Record<string, unknown>)
      .find((m) => m.event === 'bulk_create');
    expect(entry).toEqual({
      event: 'bulk_create',
      rows: 2,
      durationMs: expect.any(Number),
    });
    log.mockRestore();
  });
});
