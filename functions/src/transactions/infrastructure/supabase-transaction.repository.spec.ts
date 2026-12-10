import { Logger } from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import { ForbiddenError, NotFoundError } from '../../shared/domain/errors';
import { Transaction } from '../domain/transaction.entity';
import { SupabaseTransactionRepository } from './supabase-transaction.repository';
import {
  isInPeriodWindow,
  WindowPeriod,
} from '../../reporting/domain/period-window';
import { buildSearchFilter } from './search-filter';

const tx = (
  overrides: Partial<Parameters<typeof Transaction.create>[0]> = {},
) =>
  Transaction.create({
    accountId: 'acc-1',
    categoryId: null,
    date: new Date('2026-03-01'),
    description: 'Virement',
    amount: BigInt(-15000),
    reconciled: false,
    pending: false,
    ...overrides,
  });

const deleteRpc = (error: { code?: string; message: string } | null) => {
  const rpc = jest.fn().mockResolvedValue({ data: null, error });
  const from = jest.fn();
  const repository = new SupabaseTransactionRepository({
    rpc,
    from,
  } as unknown as SupabaseClient);
  return { repository, rpc, from };
};

const rowOf = (t: Transaction) => ({
  id: t.id,
  account_id: t.accountId,
  category_id: null,
  date: '2026-03-01',
  description: t.description,
  amount: t.amount.toString(),
  reconciled: false,
  pending: false,
  notes: null,
  metadata: {},
  created_at: '2026-03-01T00:00:00Z',
  updated_at: '2026-03-01T00:00:00Z',
  transaction_tags: [],
});

// Relecture après écriture : select(...).in('id', ids) renvoie les lignes données.
const readBack = (result: { data: unknown; error: unknown }) => {
  const returns = jest.fn().mockResolvedValue(result);
  const inFn = jest.fn().mockReturnValue({ returns });
  const select = jest.fn().mockReturnValue({ in: inFn });
  const from = jest.fn().mockReturnValue({ select });
  return { from, select, inFn };
};

const repoWith = (error: { code?: string; message: string } | null) => {
  const rpc = jest
    .fn<Promise<unknown>, [string, Record<string, Record<string, unknown>>]>()
    .mockResolvedValue({ data: null, error });
  const from = jest.fn().mockReturnValue({
    select: () => ({
      in: () => ({ returns: () => Promise.resolve({ data: [], error: null }) }),
    }),
  });
  const repository = new SupabaseTransactionRepository({
    rpc,
    from,
  } as unknown as SupabaseClient);
  return { repository, rpc };
};

describe('SupabaseTransactionRepository sumAmountByAccountBeforeDate', () => {
  it('throws when the rpc fails instead of returning a wrong 0 balance', async () => {
    const { repository } = repoWith({ message: 'rpc down' });

    await expect(
      repository.sumAmountByAccountBeforeDate('acc-1', new Date('2026-03-01')),
    ).rejects.toThrow('rpc down');
  });

  it('returns the sum as a bigint', async () => {
    const rpc = jest.fn().mockResolvedValue({ data: '12345', error: null });
    const repository = new SupabaseTransactionRepository({
      rpc,
    } as unknown as SupabaseClient);

    await expect(
      repository.sumAmountByAccountBeforeDate('acc-1', new Date('2026-03-01')),
    ).resolves.toBe(BigInt(12345));
    expect(rpc).toHaveBeenCalledWith('sum_transactions_before_date', {
      p_account_id: 'acc-1',
      p_date: '2026-03-01',
    });
  });
});

describe('SupabaseTransactionRepository sumAmountsBeforeDateByBalance', () => {
  const row = {
    all_total: '105000',
    reconciled_total: 120000,
    non_pending_total: '114000',
  };

  it('returns the three sums as bigint from the one row of the rpc', async () => {
    const rpc = jest.fn().mockResolvedValue({ data: [row], error: null });
    const repository = new SupabaseTransactionRepository({
      rpc,
    } as unknown as SupabaseClient);

    await expect(
      repository.sumAmountsBeforeDateByBalance('acc-1', new Date('2026-03-01')),
    ).resolves.toEqual({
      all: BigInt(105000),
      reconciled: BigInt(120000),
      nonPending: BigInt(114000),
    });
    expect(rpc).toHaveBeenCalledWith(
      'sum_transactions_before_date_by_balance',
      {
        p_account_id: 'acc-1',
        p_date: '2026-03-01',
      },
    );
  });

  it('throws when the rpc fails instead of returning a wrong 0 start', async () => {
    const { repository } = repoWith({ message: 'rpc down' });

    await expect(
      repository.sumAmountsBeforeDateByBalance('acc-1', new Date('2026-03-01')),
    ).rejects.toThrow('rpc down');
  });

  it.each([[null], [[]]])('throws on an empty answer (%j)', async (data) => {
    const rpc = jest.fn().mockResolvedValue({ data, error: null });
    const repository = new SupabaseTransactionRepository({
      rpc,
    } as unknown as SupabaseClient);

    await expect(
      repository.sumAmountsBeforeDateByBalance('acc-1', new Date('2026-03-01')),
    ).rejects.toThrow();
  });
});

describe('SupabaseTransactionRepository atomic writes', () => {
  describe('saveTransfer', () => {
    it('calls create_transfer once with both sides and writes nothing else', async () => {
      const { repository, rpc } = repoWith(null);
      const debit = tx({ amount: BigInt(-15000) });
      const credit = tx({ accountId: 'acc-2', amount: BigInt(15000) });

      await repository.saveTransfer(debit, credit);

      expect(rpc).toHaveBeenCalledTimes(1);
      expect(rpc.mock.calls[0][0]).toBe('create_transfer');
      expect(rpc.mock.calls[0][1]).toEqual({
        p_debit: expect.objectContaining({ id: debit.id }) as unknown,
        p_credit: expect.objectContaining({ id: credit.id }) as unknown,
      });
      const params = rpc.mock.calls[0][1];
      expect(params.p_debit).toMatchObject({
        account_id: 'acc-1',
        amount: '-15000',
        date: '2026-03-01',
        tag_ids: [],
      });
      expect(params.p_credit).toMatchObject({
        account_id: 'acc-2',
        amount: '15000',
      });
    });

    it('throws the database error', async () => {
      const { repository } = repoWith({ message: 'row-level security' });

      await expect(repository.saveTransfer(tx(), tx())).rejects.toThrow(
        'row-level security',
      );
    });
  });

  describe('saveMany', () => {
    it('calls create_transactions once with every line and its tags', async () => {
      const { repository, rpc } = repoWith(null);
      const a = tx({ description: 'A', tagIds: ['tag-1', 'tag-2'] });
      const b = tx({ description: 'B', amount: BigInt(-200) });

      await repository.saveMany([a, b]);

      expect(rpc).toHaveBeenCalledTimes(1);
      expect(rpc.mock.calls[0][0]).toBe('create_transactions');
      const lines = rpc.mock.calls[0][1].p_transactions as unknown as Array<
        Record<string, unknown>
      >;
      expect(lines).toHaveLength(2);
      expect(lines[0]).toMatchObject({
        id: a.id,
        description: 'A',
        tag_ids: ['tag-1', 'tag-2'],
      });
      expect(lines[1]).toMatchObject({
        id: b.id,
        amount: '-200',
        tag_ids: [],
      });
    });

    it('throws the database error', async () => {
      const { repository } = repoWith({ message: 'row-level security' });

      await expect(repository.saveMany([tx()])).rejects.toThrow(
        'row-level security',
      );
    });
  });

  describe('save', () => {
    it('turns an RLS refusal (42501) of the rpc into a ForbiddenError', async () => {
      const { repository } = repoWith({
        code: '42501',
        message: 'new row violates row-level security policy for table "x"',
      });

      const result = repository.save(tx());
      await expect(result).rejects.toBeInstanceOf(ForbiddenError);
      await expect(result).rejects.not.toThrow(/row-level security/);
    });

    it('calls save_transaction once with the transaction and its tags', async () => {
      const { repository, rpc } = repoWith(null);
      const t = tx({ tagIds: ['tag-1'] });

      await repository.save(t);

      expect(rpc).toHaveBeenCalledTimes(1);
      expect(rpc.mock.calls[0][0]).toBe('save_transaction');
      expect(rpc.mock.calls[0][1].p_transaction).toMatchObject({
        id: t.id,
        account_id: 'acc-1',
        amount: '-15000',
        tag_ids: ['tag-1'],
      });
    });

    it('throws the database error', async () => {
      const { repository } = repoWith({ message: 'row-level security' });

      await expect(repository.save(tx())).rejects.toThrow('row-level security');
    });
  });

  describe('saveRemovingPending', () => {
    it('calls save_transaction_removing_pending once with the transaction and the ids to remove', async () => {
      const { repository, rpc } = repoWith(null);
      const t = tx({ tagIds: ['tag-1'] });

      await repository.saveRemovingPending(t, ['p-1']);

      expect(rpc).toHaveBeenCalledTimes(1);
      expect(rpc.mock.calls[0][0]).toBe('save_transaction_removing_pending');
      expect(rpc.mock.calls[0][1]).toMatchObject({
        p_transaction: { id: t.id, tag_ids: ['tag-1'] },
        p_remove_ids: ['p-1'],
      });
    });

    it('turns an RLS refusal (42501) into a ForbiddenError', async () => {
      const { repository } = repoWith({ code: '42501', message: 'rls' });

      await expect(
        repository.saveRemovingPending(tx(), ['p-1']),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });
  });

  describe('updateMany', () => {
    it('calls update_transactions once with every transaction and its tags', async () => {
      const { repository, rpc } = repoWith(null);
      const a = tx({ tagIds: ['tag-1'] });
      const b = tx({ description: 'B' });

      await repository.updateMany([a, b]);

      expect(rpc).toHaveBeenCalledTimes(1);
      expect(rpc.mock.calls[0][0]).toBe('update_transactions');
      const lines = rpc.mock.calls[0][1].p_transactions as unknown as Array<
        Record<string, unknown>
      >;
      expect(lines.map((l) => l.id)).toEqual([a.id, b.id]);
      expect(lines[0].tag_ids).toEqual(['tag-1']);
    });

    it('turns P0002 (transaction not found) into a NotFoundError', async () => {
      const { repository } = repoWith({
        code: 'P0002',
        message: 'transaction not found',
      });

      await expect(repository.updateMany([tx()])).rejects.toBeInstanceOf(
        NotFoundError,
      );
    });

    it('throws any other database error as is', async () => {
      const { repository } = repoWith({ code: 'XX000', message: 'rls' });

      const result = repository.updateMany([tx()]);
      await expect(result).rejects.not.toBeInstanceOf(NotFoundError);
      await expect(result).rejects.toThrow('rls');
    });
  });

  describe('deleteMany', () => {
    it('deletes every id with one delete_transactions call, ids in the body (not in the URL)', async () => {
      const { repository, rpc, from } = deleteRpc(null);
      const many = Array.from({ length: 450 }, (_, i) => `t${i}`);

      await repository.deleteMany(many);

      expect(rpc).toHaveBeenCalledTimes(1);
      expect(rpc).toHaveBeenCalledWith('delete_transactions', {
        p_ids: many,
      });
      expect(from).not.toHaveBeenCalled();
    });

    it('sends nothing for an empty list', async () => {
      const { repository, rpc } = deleteRpc(null);

      await repository.deleteMany([]);

      expect(rpc).not.toHaveBeenCalled();
    });

    it('turns the all-or-nothing refusal (42501) into a 403 ForbiddenError', async () => {
      const { repository } = deleteRpc({
        code: '42501',
        message: 'You do not have permission to modify this resource',
      });

      const result = repository.deleteMany(['t1', 't2']);

      await expect(result).rejects.toBeInstanceOf(ForbiddenError);
      await expect(result).rejects.toThrow(
        'You do not have permission to modify this resource',
      );
    });

    it('throws the database error', async () => {
      const { repository } = deleteRpc({ message: 'boom' });

      await expect(repository.deleteMany(['t1'])).rejects.toThrow('boom');
    });
  });
});

describe('SupabaseTransactionRepository findTransferSides', () => {
  it('reads the lines of the account carrying the transferId, with their tags', async () => {
    const other = tx({ accountId: 'acc-2', amount: BigInt(15000) });
    const returns = jest.fn().mockResolvedValue({
      data: [{ ...rowOf(other), transaction_tags: [{ tag_id: 't1' }] }],
      error: null,
    });
    const eqTransfer = jest.fn().mockReturnValue({ returns });
    const eqAccount = jest.fn().mockReturnValue({ eq: eqTransfer });
    const select = jest.fn().mockReturnValue({ eq: eqAccount });
    const from = jest.fn().mockReturnValue({ select });
    const repository = new SupabaseTransactionRepository({
      from,
    } as unknown as SupabaseClient);

    const result = await repository.findTransferSides('tr-1', 'acc-2');

    expect(from).toHaveBeenCalledWith('transactions');
    expect(eqAccount).toHaveBeenCalledWith('account_id', 'acc-2');
    expect(eqTransfer).toHaveBeenCalledWith('metadata->>transferId', 'tr-1');
    expect(result.map((t) => t.id)).toEqual([other.id]);
    expect(result[0].tagIds).toEqual(['t1']);
    expect(result[0].amount).toBe(BigInt(15000));
  });

  it('throws when the database fails (never an empty list taken for an orphan)', async () => {
    const returns = jest
      .fn()
      .mockResolvedValue({ data: null, error: { message: 'boom' } });
    const eqTransfer = jest.fn().mockReturnValue({ returns });
    const eqAccount = jest.fn().mockReturnValue({ eq: eqTransfer });
    const from = jest
      .fn()
      .mockReturnValue({ select: () => ({ eq: eqAccount }) });
    const repository = new SupabaseTransactionRepository({
      from,
    } as unknown as SupabaseClient);

    await expect(repository.findTransferSides('tr-1', 'acc-2')).rejects.toThrow(
      'boom',
    );
  });
});

describe('SupabaseTransactionRepository findById', () => {
  const repoReading = (result: { data: unknown; error: unknown }) => {
    const single = jest.fn().mockResolvedValue(result);
    const chain = {
      select: () => chain,
      eq: () => chain,
      returns: () => chain,
      single,
    };
    return new SupabaseTransactionRepository({
      from: () => chain,
    } as unknown as SupabaseClient);
  };

  it('returns null when no row matches (PGRST116, also what RLS gives)', async () => {
    const repository = repoReading({
      data: null,
      error: { code: 'PGRST116', message: 'no rows' },
    });

    await expect(repository.findById('tx-1')).resolves.toBeNull();
  });

  it('throws when the database fails (never a 404 for an outage)', async () => {
    const repository = repoReading({
      data: null,
      error: { code: '08006', message: 'connection failure' },
    });

    await expect(repository.findById('tx-1')).rejects.toThrow(
      'connection failure',
    );
  });
});

describe('SupabaseTransactionRepository returns the rows as stored', () => {
  const build = (read: { data: unknown; error: unknown }) => {
    const rpc = jest.fn().mockResolvedValue({ data: null, error: null });
    const back = readBack(read);
    const repository = new SupabaseTransactionRepository({
      rpc,
      from: back.from,
    } as unknown as SupabaseClient);
    return { repository, back };
  };

  it('save returns the line as stored', async () => {
    const t = tx();
    const { repository, back } = build({
      data: [rowOf(t)],
      error: null,
    });

    const saved = await repository.save(t);

    expect(back.from).toHaveBeenCalledWith('transactions');
    expect(back.inFn).toHaveBeenCalledWith('id', [t.id]);
    expect(saved.id).toBe(t.id);
  });

  it('saveTransfer returns both sides, in order', async () => {
    const debit = tx();
    const credit = tx({ accountId: 'acc-2', amount: BigInt(15000) });
    const { repository } = build({
      data: [rowOf(credit), rowOf(debit)],
      error: null,
    });

    const [d, c] = await repository.saveTransfer(debit, credit);

    expect(d.id).toBe(debit.id);
    expect(c.id).toBe(credit.id);
  });

  it('saveMany returns every line, in order', async () => {
    const a = tx({ description: 'A' });
    const b = tx({ description: 'B' });
    const { repository } = build({
      data: [rowOf(b), rowOf(a)],
      error: null,
    });

    const saved = await repository.saveMany([a, b]);

    expect(saved.map((t) => t.id)).toEqual([a.id, b.id]);
  });

  it('falls back to the written entity when the read-back fails (the write is committed)', async () => {
    const t = tx();
    const { repository } = build({ data: null, error: { message: 'down' } });
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    await expect(repository.save(t)).resolves.toBe(t);
  });
});

describe('SupabaseTransactionRepository read-back of a large write', () => {
  const setup = (failOnCall?: number) => {
    const inCalls: string[][] = [];
    const from = jest.fn().mockReturnValue({
      select: () => ({
        in: (_col: string, ids: string[]) => {
          inCalls.push(ids);
          const fail = failOnCall === inCalls.length;
          return {
            returns: () =>
              Promise.resolve(
                fail
                  ? { data: null, error: { message: 'boom' } }
                  : {
                      // lignes relues dans le désordre, avec le libellé de la base
                      data: [...ids].reverse().map((id) => ({
                        ...rowOf(tx({ id })),
                        id,
                        description: 'relue',
                      })),
                      error: null,
                    },
              ),
          };
        },
      }),
    });
    const rpc = jest.fn().mockResolvedValue({ data: null, error: null });
    const repository = new SupabaseTransactionRepository({
      rpc,
      from,
    } as unknown as SupabaseClient);
    return { repository, inCalls };
  };
  const many = (n: number) =>
    Array.from({ length: n }, (_, i) => tx({ description: `ligne ${i}` }));

  it('reads back 450 written ids in chunks of 100 and returns every row in input order', async () => {
    const { repository, inCalls } = setup();
    const written = many(450);

    const stored = await repository.saveMany(written);

    expect(inCalls.map((c) => c.length)).toEqual([100, 100, 100, 100, 50]);
    expect(stored.map((t) => t.id)).toEqual(written.map((t) => t.id));
    expect(stored.every((t) => t.description === 'relue')).toBe(true);
  });

  it('falls back to the written rows when a chunk cannot be read back', async () => {
    const { repository } = setup(2);
    const written = many(450);
    const warn = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => {});

    const stored = await repository.saveMany(written);

    expect(stored).toHaveLength(450);
    expect(stored.map((t) => t.id)).toEqual(written.map((t) => t.id));
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('SupabaseTransactionRepository ids filter', () => {
  // Chaîne de requête enregistrant les filtres appliqués, puis résolue.
  const listChain = () => {
    const calls: Array<[string, ...unknown[]]> = [];
    const result = { data: [], count: 0, error: null };
    const chain: Record<string, unknown> = {};
    for (const name of ['select', 'eq', 'in', 'order', 'range']) {
      chain[name] = (...args: unknown[]) => {
        calls.push([name, ...args]);
        return chain;
      };
    }
    chain.returns = () => Promise.resolve(result);
    const repository = new SupabaseTransactionRepository({
      from: () => chain,
    } as unknown as SupabaseClient);
    return { repository, calls };
  };

  const ids = ['id-1', 'id-2'];

  it('restricts the paginated list to the ids, always within the account', async () => {
    const { repository, calls } = listChain();

    await repository.findAllByAccount('acc-1', { ids });

    expect(calls).toContainEqual(['eq', 'account_id', 'acc-1']);
    expect(calls).toContainEqual(['in', 'id', ids]);
  });

  it('restricts the unpaginated list to the ids, always within the account', async () => {
    const { repository, calls } = listChain();

    await repository.findAllByAccountUnpaginated('acc-1', { ids });

    expect(calls).toContainEqual(['eq', 'account_id', 'acc-1']);
    expect(calls).toContainEqual(['in', 'id', ids]);
  });

  it('reads a large id list in chunks of 100, all within the account', async () => {
    const { repository, calls } = listChain();
    const many = Array.from({ length: 450 }, (_, i) => `id-${i}`);

    await repository.findAllByAccountUnpaginated('acc-1', { ids: many });

    const inCalls = calls.filter(([n, col]) => n === 'in' && col === 'id');
    expect(inCalls.map(([, , chunk]) => (chunk as string[]).length)).toEqual([
      100, 100, 100, 100, 50,
    ]);
    expect(calls.filter(([n]) => n === 'eq')).toHaveLength(5);
  });

  it('adds no id filter without ids', async () => {
    const { repository, calls } = listChain();

    await repository.findAllByAccount('acc-1', {});

    expect(calls.some(([n, col]) => n === 'in' && col === 'id')).toBe(false);
  });
});

describe('SupabaseTransactionRepository same filters on both account lists', () => {
  const recordingChain = () => {
    const calls: Array<[string, ...unknown[]]> = [];
    const chain: Record<string, unknown> = {};
    for (const name of [
      'select',
      'eq',
      'in',
      'gte',
      'lte',
      'or',
      'order',
      'range',
    ]) {
      chain[name] = (...args: unknown[]) => {
        calls.push([name, ...args]);
        return chain;
      };
    }
    chain.returns = () => Promise.resolve({ data: [], count: 0, error: null });
    const repository = new SupabaseTransactionRepository({
      from: () => chain,
    } as unknown as SupabaseClient);
    return { repository, calls };
  };
  const FILTERS = ['eq', 'in', 'gte', 'lte', 'or'];

  it('applies the same filters, periodWindow included, in the same order', async () => {
    const options = {
      startDate: new Date('2026-01-01'),
      endDate: new Date('2026-12-31'),
      periodWindow: {
        startDate: new Date('2026-03-01'),
        endDate: new Date('2026-03-31'),
        isActive: false,
        triggerCategoryId: null,
      } as WindowPeriod,
      search: 'loyer',
      categoryId: 'cat-1',
      tagIds: ['tag-1'],
      ids: ['id-1'],
      minAmount: BigInt(-500),
      maxAmount: BigInt(500),
      reconciled: true,
      pending: false,
    };
    const paginated = recordingChain();
    await paginated.repository.findAllByAccount('acc-1', options);
    const unpaginated = recordingChain();
    await unpaginated.repository.findAllByAccountUnpaginated('acc-1', options);

    const filtersOf = (calls: Array<[string, ...unknown[]]>) =>
      calls.filter(([n]) => FILTERS.includes(n));
    expect(filtersOf(unpaginated.calls)).toEqual(filtersOf(paginated.calls));
    expect(filtersOf(unpaginated.calls)).toContainEqual([
      'gte',
      'date',
      '2026-03-01',
    ]);
  });
});

describe('SupabaseTransactionRepository pending filter', () => {
  const listChain = () => {
    const calls: Array<[string, ...unknown[]]> = [];
    const result = { data: [], count: 0, error: null };
    const chain: Record<string, unknown> = {};
    for (const name of ['select', 'eq', 'in', 'order', 'range']) {
      chain[name] = (...args: unknown[]) => {
        calls.push([name, ...args]);
        return chain;
      };
    }
    chain.returns = () => Promise.resolve(result);
    const repository = new SupabaseTransactionRepository({
      from: () => chain,
    } as unknown as SupabaseClient);
    return { repository, calls };
  };

  // Même table de 4 lignes que operation-state.test.ts (front) : le front choisit
  // les paramètres, le back applique deux `eq` indépendants.
  const cases: Array<
    [
      string,
      { reconciled?: boolean; pending?: boolean },
      Array<[string, unknown]>,
    ]
  > = [
    [
      'a_pointer: reconciled=false&pending=false',
      { reconciled: false, pending: false },
      [
        ['reconciled', false],
        ['pending', false],
      ],
    ],
    [
      'a_venir: reconciled=false&pending=true',
      { reconciled: false, pending: true },
      [
        ['reconciled', false],
        ['pending', true],
      ],
    ],
    [
      'pointee: reconciled=true (pending not sent)',
      { reconciled: true },
      [['reconciled', true]],
    ],
    [
      'pending=true alone (pending reconciled included)',
      { pending: true },
      [['pending', true]],
    ],
    ['all: no filter', {}, []],
  ];

  it.each(cases)(
    '%s, paginated and unpaginated alike',
    async (_name, options, expected) => {
      const paginated = listChain();
      await paginated.repository.findAllByAccount('acc-1', options);
      const unpaginated = listChain();
      await unpaginated.repository.findAllByAccountUnpaginated(
        'acc-1',
        options,
      );

      for (const { calls } of [paginated, unpaginated]) {
        const flags = calls.filter(
          ([n, col]) =>
            n === 'eq' && (col === 'reconciled' || col === 'pending'),
        );
        expect(flags.map(([, col, val]) => [col, val])).toEqual(expected);
      }
    },
  );
});

describe('SupabaseTransactionRepository unpaginated list beyond the 1000-row server cap', () => {
  // Le serveur plafonne chaque réponse à 1000 lignes, quelle que soit la plage demandée.
  const SERVER_CAP = 1000;
  const chainOver = (total: number) => {
    const rows = Array.from({ length: total }, (_, i) => ({
      ...rowOf(tx()),
      id: `tx-${i}`,
    }));
    let from = 0;
    let to = Number.MAX_SAFE_INTEGER;
    const chain: Record<string, unknown> = {};
    for (const name of ['select', 'eq', 'order']) chain[name] = () => chain;
    chain.range = (f: number, t: number) => {
      from = f;
      to = t;
      return chain;
    };
    chain.returns = () =>
      Promise.resolve({
        data: rows.slice(from, Math.min(to + 1, from + SERVER_CAP)),
        error: null,
      });
    return new SupabaseTransactionRepository({
      from: () => chain,
    } as unknown as SupabaseClient);
  };

  it('returns every transaction of the account, not only the first 1000', async () => {
    const result = await chainOver(2500).findAllByAccountUnpaginated('acc-1');

    expect(result).toHaveLength(2500);
    expect(new Set(result.map((t) => t.id)).size).toBe(2500);
  });
});

// Base de données simulée : applique réellement les filtres posés par le dépôt
// (eq, gte, lte, in, or) à un jeu de lignes, puis le tri et la page. Les `.or()`
// sont lus comme PostgREST : chaque appel est un paramètre `or=` ; ils se combinent en ET.
describe('SupabaseTransactionRepository period window (paginated list)', () => {
  type Row = {
    id: string;
    account_id: string;
    date: string;
    amount: string;
    description: string;
    notes: string | null;
    reconciled: boolean;
    pending: boolean | null;
    category_id: string | null;
    metadata: Record<string, any> | null;
  };

  const row = (
    id: string,
    date: string,
    amount: number,
    extra: Partial<Row> = {},
  ): Row => ({
    id,
    account_id: 'acc-1',
    date,
    amount: String(amount),
    description: 'Opération',
    notes: null,
    reconciled: false,
    pending: false,
    category_id: null,
    metadata: null,
    ...extra,
  });

  const atom = (r: Row, cond: string): boolean => {
    const [col, op, ...rest] = cond.split('.');
    const raw = rest.join('.');
    if (op === 'is' && raw === 'null') {
      const v: unknown =
        col === 'metadata->>recurringId'
          ? ((r.metadata?.recurringId as unknown) ?? null)
          : (r as unknown as Record<string, unknown>)[col];
      return v === null || v === undefined;
    }
    if (op === 'eq' || op === 'neq') {
      // PostgREST : `neq` sur NULL est faux (d'où le `is.null` explicite côté dépôt)
      const v = (r as unknown as Record<string, string | boolean | null>)[col];
      if (v === null) return false;
      return op === 'eq' ? String(v) === raw : String(v) !== raw;
    }
    if (col === 'description' || col === 'notes') {
      const v = raw.replace(/^"|"$/g, '').replace(/\\(.)/g, '$1');
      const target = (col === 'description' ? r.description : r.notes) ?? '';
      return op === 'imatch' && new RegExp(v, 'i').test(target);
    }
    const a = col === 'amount' ? Number(r.amount) : r.date;
    const b = col === 'amount' ? Number(raw) : raw;
    if (op === 'lt') return a < b;
    if (op === 'lte') return a <= b;
    if (op === 'gte') return a >= b;
    throw new Error(`op ${op}`);
  };

  const fakeDb = (rows: Row[]) => {
    const preds: Array<(r: Row) => boolean> = [];
    let ordering: Array<[keyof Row, boolean]> = [];
    let from = 0;
    let to = Infinity;
    const chain: Record<string, unknown> = {};
    const add = (name: string, make: (...a: any[]) => (r: Row) => boolean) => {
      chain[name] = (...args: unknown[]) => {
        preds.push(make(...args));
        return chain;
      };
    };
    chain.select = () => chain;
    add('eq', (c: keyof Row, v) => (r) => r[c] === v);
    add(
      'gte',
      (c: keyof Row, v) => (r) =>
        c === 'amount' ? Number(r.amount) >= Number(v) : r[c]! >= v,
    );
    add(
      'lte',
      (c: keyof Row, v) => (r) =>
        c === 'amount' ? Number(r.amount) <= Number(v) : r[c]! <= v,
    );
    add('in', (c: keyof Row, vs: unknown[]) => (r) => vs.includes(r[c]));
    add(
      'or',
      (f: string) => (r) => splitTopLevel(f).some((cond) => atom(r, cond)),
    );
    chain.order = (c: keyof Row, o: { ascending: boolean }) => {
      ordering.push([c, o.ascending]);
      return chain;
    };
    chain.range = (f: number, t: number) => {
      from = f;
      to = t;
      return chain;
    };
    chain.returns = () => {
      const kept = rows.filter((r) => preds.every((p) => p(r)));
      const sorted = [...kept].sort((x, y) => {
        for (const [c, asc] of ordering) {
          if (x[c]! === y[c]!) continue;
          return (x[c]! < y[c]! ? -1 : 1) * (asc ? 1 : -1);
        }
        return 0;
      });
      return Promise.resolve({
        data: sorted.slice(from, to + 1),
        count: kept.length,
        error: null,
      });
    };
    ordering = [];
    return new SupabaseTransactionRepository({
      from: () => chain,
    } as unknown as SupabaseClient);
  };

  // Découpe "a,b" en conditions, en respectant les guillemets (la recherche en contient).
  function splitTopLevel(f: string): string[] {
    const out: string[] = [];
    let cur = '';
    let inQ = false;
    for (let i = 0; i < f.length; i++) {
      const ch = f[i];
      if (ch === '\\' && inQ) {
        cur += ch + f[++i];
        continue;
      }
      if (ch === '"') inQ = !inQ;
      if (ch === ',' && !inQ) {
        out.push(cur);
        cur = '';
      } else cur += ch;
    }
    out.push(cur);
    return out;
  }

  const active: WindowPeriod = {
    startDate: new Date('2026-11-01'),
    endDate: new Date('2026-11-30'),
    isActive: true,
    triggerCategoryId: 'paie',
  };
  const closed: WindowPeriod = { ...active, isActive: false };
  const open: WindowPeriod = { ...active, endDate: null };

  const dataset = [
    row('01', '2026-12-05', -12000, { pending: true }),
    row('02', '2026-12-05', -12000),
    row('03', '2026-12-05', -12000, { reconciled: true }),
    row('04', '2026-11-30', -12000),
    row('05', '2026-11-15', -12000),
    row('06', '2026-10-31', -12000),
    row('07', '2026-12-05', 12000),
    row('08', '2026-12-05', 12000, { description: 'Remboursement' }),
    row('09', '2026-12-05', 0),
    row('10', '2026-11-01', 5000),
    // prochaine paie et ses presque-sosies
    row('11', '2026-12-01', 250000, {
      pending: true,
      category_id: 'paie',
      metadata: { recurringId: 'rec-1' },
    }),
    row('12', '2026-11-30', 250000, {
      pending: true,
      category_id: 'paie',
      metadata: { recurringId: 'rec-1' },
    }),
    row('13', '2026-12-01', 250000, { category_id: 'paie' }), // pointée ou non pending
    row('14', '2026-12-01', 250000, { pending: true, category_id: 'paie' }), // sans recurringId
    row('15', '2026-12-01', 5000, {
      pending: true,
      category_id: 'loyer',
      metadata: { recurringId: 'rec-1' },
    }),
    row('16', '2026-12-01', 5000, {
      pending: true,
      category_id: null,
      metadata: { recurringId: 'rec-1' },
    }),
  ];
  const asWindowTx = (r: Row) => ({
    date: new Date(r.date),
    pending: r.pending ?? false,
    categoryId: r.category_id,
    metadata: r.metadata ?? undefined,
  });

  it.each([
    ['active', active],
    ['closed', closed],
    ['without end', open],
    ['active without trigger category', { ...active, triggerCategoryId: null }],
  ])(
    'lists exactly what isInPeriodWindow keeps (%s period)',
    async (_name, period) => {
      const repository = fakeDb(dataset);
      const expected = dataset
        .filter((r) => isInPeriodWindow(asWindowTx(r), period))
        .map((r) => r.id)
        .sort();

      const result = await repository.findAllByAccount('acc-1', {
        periodWindow: period,
        limit: 100,
      });

      expect(result.data.map((t) => t.id).sort()).toEqual(expected);
      expect(result.meta.total).toBe(expected.length);
    },
  );

  it('keeps rows whose pending is NULL, like isInPeriodWindow does', async () => {
    const rows = [
      row('n1', '2026-12-01', 250000, {
        pending: null,
        category_id: 'paie',
        metadata: { recurringId: 'rec-1' },
      }),
    ];
    expect(isInPeriodWindow(asWindowTx(rows[0]), active)).toBe(true);

    const result = await fakeDb(rows).findAllByAccount('acc-1', {
      periodWindow: active,
    });

    expect(result.data.map((t) => t.id)).toEqual(['n1']);
  });

  it('excludes only the next paie from an active period (CA3)', async () => {
    const result = await fakeDb(dataset).findAllByAccount('acc-1', {
      periodWindow: active,
      limit: 100,
    });
    const ids = result.data.map((t) => t.id);
    expect(ids).not.toContain('11');
    expect(ids).toEqual(expect.arrayContaining(['12', '13', '14', '15', '16']));
  });

  it('counts the same cards as the forecast for the "À pointer" list', async () => {
    const repository = fakeDb(dataset);
    const expected = dataset.filter(
      (r) =>
        isInPeriodWindow(asWindowTx(r), active) && !r.reconciled && !r.pending,
    ).length;

    const result = await repository.findAllByAccount('acc-1', {
      periodWindow: active,
      reconciled: false,
      pending: false,
    });

    expect(result.meta.total).toBe(expected);
    expect(expected).toBeGreaterThan(0);
  });

  it('keeps the window when searching, in both directions, special characters included', async () => {
    const rows = [
      row('a', '2026-12-05', -12000, { description: 'Loyer (déc.)' }),
      row('b', '2026-12-05', -12000, { description: 'Cinéma' }),
      row('c', '2026-12-05', 12000, { description: 'Loyer (déc.)' }),
      row('d', '2026-10-01', -12000, { description: 'Loyer (déc.)' }),
      row('e', '2026-11-10', -500, { description: 'Loyer (déc.)' }),
    ];
    const repository = fakeDb(rows);
    expect(buildSearchFilter('Loyer (déc.)')).toContain('imatch');

    const result = await repository.findAllByAccount('acc-1', {
      periodWindow: active,
      search: 'Loyer (déc.)',
    });

    // 'c' : revenu daté après la fin d'une période active, dans la fenêtre (CA2)
    expect(result.data.map((t) => t.id).sort()).toEqual(['a', 'c', 'e']);
  });

  it('narrows the window with startDate and endDate, never widens it', async () => {
    const rows = [
      row('a', '2026-12-05', -12000), // réservée, après la fin de la période
      row('b', '2026-11-20', -12000),
      row('c', '2026-11-05', -12000),
      row('d', '2026-10-31', -12000), // hors fenêtre de la période
      row('e', '2026-11-30', -12000),
    ];
    const ids = async (o: object) =>
      (
        await fakeDb(rows).findAllByAccount('acc-1', {
          periodWindow: active,
          ...o,
        })
      ).data
        .map((t) => t.id)
        .sort();

    // sans date saisie : toute la fenêtre
    expect(await ids({})).toEqual(['a', 'b', 'c', 'e']);
    // cas 13 : endDate 30/11 retire la dépense réservée du 05/12
    expect(await ids({ endDate: new Date('2026-11-30') })).toEqual([
      'b',
      'c',
      'e',
    ]);
    // cas 14 : startDate 10/11 retire le 05/11 ; le 31/10 reste exclu
    expect(await ids({ startDate: new Date('2026-11-10') })).toEqual([
      'a',
      'b',
      'e',
    ]);
    // startDate avant le début de la période : n'élargit pas (31/10 exclu)
    expect(await ids({ startDate: new Date('2026-10-01') })).toEqual([
      'a',
      'b',
      'c',
      'e',
    ]);
    // endDate après la fin : n'ajoute rien, la réservée reste
    expect(await ids({ endDate: new Date('2027-01-31') })).toEqual([
      'a',
      'b',
      'c',
      'e',
    ]);
    // début après la fin : liste vide, pas d'erreur
    const empty = await fakeDb(rows).findAllByAccount('acc-1', {
      periodWindow: active,
      startDate: new Date('2026-11-20'),
      endDate: new Date('2026-11-10'),
    });
    expect(empty.data).toEqual([]);
    expect(empty.meta.total).toBe(0);
  });

  it('ignores an id of another account and keeps the window', async () => {
    const rows = [
      row('a', '2026-12-05', -12000),
      row('x', '2026-12-05', -12000, { account_id: 'acc-2' }),
      row('c', '2026-12-05', 12000),
    ];
    const result = await fakeDb(rows).findAllByAccount('acc-1', {
      periodWindow: active,
      ids: ['a', 'x', 'c'],
    });

    expect(result.data.map((t) => t.id)).toEqual(['a', 'c']);
  });

  it('pages without repeats or gaps when many rows share the same date', async () => {
    // Insérées dans le désordre : seul .order('id') donne un ordre stable.
    const rows = [3, 0, 6, 2, 5, 1, 4].map((i) =>
      row(`id-${i}`, '2026-12-05', -100),
    );
    const repository = fakeDb(rows);
    const seen: string[] = [];
    for (const page of [1, 2, 3, 4]) {
      const r = await repository.findAllByAccount('acc-1', {
        periodWindow: active,
        page,
        limit: 2,
      });
      expect(r.meta.totalPages).toBe(4);
      seen.push(...r.data.map((t) => t.id));
    }

    expect(seen).toEqual(rows.map((r) => r.id).sort());
  });
});
