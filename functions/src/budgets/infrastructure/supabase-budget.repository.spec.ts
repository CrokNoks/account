import { SupabaseClient } from '@supabase/supabase-js';
import {
  BudgetsChangedError,
  ConflictError,
  ForbiddenError,
} from '../../shared/domain/errors';
import { BudgetInstance } from '../domain/budget-instance.entity';
import { SupabaseBudgetRepository } from './supabase-budget.repository';

const makeInstance = () =>
  BudgetInstance.create({
    periodId: 'per-1',
    categoryId: 'cat-1',
    amountAllocated: BigInt(100),
  });
const duplicate = {
  code: '23505',
  message:
    'duplicate key value violates unique constraint "budget_instances_period_id_category_id_key"',
};

const repoWith = (error: { code?: string; message: string } | null) => {
  const op = jest.fn().mockResolvedValue({ error });
  const supabase = {
    from: jest.fn().mockReturnValue({ upsert: op, insert: op }),
  };
  return new SupabaseBudgetRepository(supabase as unknown as SupabaseClient);
};

describe('SupabaseBudgetRepository unique violation', () => {
  it('save turns 23505 into a ConflictError', async () => {
    await expect(
      repoWith(duplicate).save(makeInstance()),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it('keeps any other database error as is', async () => {
    const result = repoWith({ code: '42P01', message: 'boom' }).save(
      makeInstance(),
    );
    await expect(result).rejects.not.toBeInstanceOf(ConflictError);
    await expect(result).rejects.toThrow('boom');
  });
});

describe('SupabaseBudgetRepository.replaceForPeriod', () => {
  const rpcRepo = (error: { code?: string; message: string } | null) => {
    const rpc = jest
      .fn<Promise<unknown>, [string, Record<string, unknown>]>()
      .mockResolvedValue({ data: null, error });
    const from = jest.fn();
    const repository = new SupabaseBudgetRepository({
      rpc,
      from,
    } as unknown as SupabaseClient);
    return { repository, rpc, from };
  };

  it('calls replace_period_budgets once with the period and the new budgets', async () => {
    const { repository, rpc, from } = rpcRepo(null);

    const instance = makeInstance();
    await repository.replaceForPeriod('per-1', [instance]);

    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc.mock.calls[0][0]).toBe('replace_period_budgets');
    expect(rpc.mock.calls[0][1]).toEqual({
      p_period_id: 'per-1',
      p_budgets: [
        expect.objectContaining({
          id: instance.id,
          period_id: 'per-1',
          category_id: 'cat-1',
          amount_allocated: '100',
        }) as unknown,
      ],
    });
    expect(from).not.toHaveBeenCalled();
  });

  it('sends an empty list to just remove the budgets', async () => {
    const { repository, rpc } = rpcRepo(null);

    await repository.replaceForPeriod('per-1', []);

    expect(rpc.mock.calls[0][1]).toEqual({
      p_period_id: 'per-1',
      p_budgets: [],
    });
  });

  it('does not send p_expected when no expectation is given (old database)', async () => {
    const { repository, rpc } = rpcRepo(null);

    await repository.replaceForPeriod('per-1', []);

    expect(Object.keys(rpc.mock.calls[0][1])).not.toContain('p_expected');
  });

  it('sends the expected budgets as p_expected', async () => {
    const { repository, rpc } = rpcRepo(null);

    await repository.replaceForPeriod(
      'per-1',
      [],
      [{ categoryId: 'cat-1', amountAllocated: BigInt(-40000) }],
    );

    expect(rpc.mock.calls[0][1]).toEqual({
      p_period_id: 'per-1',
      p_budgets: [],
      p_expected: [{ category_id: 'cat-1', amount_allocated: '-40000' }],
    });
  });

  it('turns P0409 into BudgetsChangedError', async () => {
    const { repository } = rpcRepo({
      code: 'P0409',
      message: 'budgets changed',
    });

    const result = repository.replaceForPeriod('per-1', [], []);

    await expect(result).rejects.toBeInstanceOf(BudgetsChangedError);
    await expect(result).rejects.toBeInstanceOf(ConflictError);
  });

  it('a duplicated category stays a ConflictError without code', async () => {
    const { repository } = rpcRepo(duplicate);
    const instance = makeInstance();

    const error = await repository
      .replaceForPeriod('per-1', [instance, instance], [])
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ConflictError);
    expect(error).not.toBeInstanceOf(BudgetsChangedError);
    expect(error).not.toHaveProperty('code');
  });

  it('turns 23505 into a ConflictError', async () => {
    const { repository } = rpcRepo(duplicate);
    const instance = makeInstance();

    await expect(
      repository.replaceForPeriod('per-1', [instance, instance]),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it('keeps any other database error as is', async () => {
    const { repository } = rpcRepo({ code: 'XX000', message: 'rls' });

    await expect(repository.replaceForPeriod('per-1', [])).rejects.toThrow(
      'rls',
    );
  });
});

describe('SupabaseBudgetRepository budget templates', () => {
  it('reads the configured amounts of the account as bigint', async () => {
    const returns = jest.fn().mockResolvedValue({
      data: [
        { category_id: 'cat-1', amount_base: 50000 },
        { category_id: 'cat-2', amount_base: '-8000' },
      ],
      error: null,
    });
    const eq = jest.fn().mockReturnValue({ returns });
    const select = jest.fn().mockReturnValue({ eq });
    const from = jest.fn().mockReturnValue({ select });
    const repository = new SupabaseBudgetRepository({
      from,
    } as unknown as SupabaseClient);

    const result = await repository.findTemplatesByAccount('acc-1');

    expect(from).toHaveBeenCalledWith('budget_templates');
    expect(eq).toHaveBeenCalledWith('account_id', 'acc-1');
    expect(result).toEqual([
      { categoryId: 'cat-1', amount: BigInt(50000) },
      { categoryId: 'cat-2', amount: BigInt(-8000) },
    ]);
  });

  it('saves all lines in one single upsert on (account, category)', async () => {
    const upsert = jest.fn().mockResolvedValue({ error: null });
    const from = jest.fn().mockReturnValue({ upsert });
    const repository = new SupabaseBudgetRepository({
      from,
    } as unknown as SupabaseClient);

    await repository.saveTemplates('acc-1', [
      { categoryId: 'cat-1', amount: BigInt(100) },
      { categoryId: 'cat-2', amount: BigInt(0) },
    ]);

    expect(upsert).toHaveBeenCalledTimes(1);
    expect(upsert).toHaveBeenCalledWith(
      [
        { account_id: 'acc-1', category_id: 'cat-1', amount_base: '100' },
        { account_id: 'acc-1', category_id: 'cat-2', amount_base: '0' },
      ],
      { onConflict: 'account_id,category_id' },
    );
  });

  it('does not call the database for an empty list', async () => {
    const from = jest.fn();
    const repository = new SupabaseBudgetRepository({
      from,
    } as unknown as SupabaseClient);

    await repository.saveTemplates('acc-1', []);

    expect(from).not.toHaveBeenCalled();
  });

  it('turns a permission error into a ForbiddenError', async () => {
    const upsert = jest
      .fn()
      .mockResolvedValue({ error: { code: '42501', message: 'rls' } });
    const repository = new SupabaseBudgetRepository({
      from: jest.fn().mockReturnValue({ upsert }),
    } as unknown as SupabaseClient);

    await expect(
      repository.saveTemplates('acc-1', [
        { categoryId: 'cat-1', amount: BigInt(1) },
      ]),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('SupabaseBudgetRepository.findAllByPeriods', () => {
  const row = (n: number) => ({
    id: `b-${n}`,
    period_id: 'per-1',
    category_id: 'cat-1',
    amount_allocated: '-100',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  });
  const rows = (count: number, start = 0) =>
    Array.from({ length: count }, (_, i) => row(start + i));

  const repoPaging = (pages: Array<{ data: unknown; error: unknown }>) => {
    const range = jest
      .fn<Promise<unknown>, [number, number]>()
      .mockImplementation(() =>
        Promise.resolve(pages.shift() ?? { data: [], error: null }),
      );
    interface Chain {
      select: jest.Mock<Chain, []>;
      in: jest.Mock<Chain, [string, string[]]>;
      order: jest.Mock<Chain, [string, { ascending: boolean }]>;
      range: (from: number, to: number) => { returns: () => Promise<unknown> };
    }
    const chain: Chain = {
      select: jest.fn<Chain, []>(() => chain),
      in: jest.fn<Chain, [string, string[]]>(() => chain),
      order: jest.fn<Chain, [string, { ascending: boolean }]>(() => chain),
      range: (from: number, to: number) => ({
        returns: () => range(from, to),
      }),
    };
    const from = jest.fn(() => chain);
    const repository = new SupabaseBudgetRepository({
      from,
    } as unknown as SupabaseClient);
    return { repository, from, chain, range };
  };

  it('does not call the database for an empty list', async () => {
    const { repository, from } = repoPaging([]);

    await expect(repository.findAllByPeriods([])).resolves.toEqual([]);
    expect(from).not.toHaveBeenCalled();
  });

  it('splits 250 ids into 3 packets', async () => {
    const { repository, chain } = repoPaging([
      { data: [], error: null },
      { data: [], error: null },
      { data: [], error: null },
    ]);
    const ids = Array.from({ length: 250 }, (_, i) => `per-${i}`);

    await repository.findAllByPeriods(ids);

    expect(chain.in.mock.calls.map((c) => c[1].length)).toEqual([100, 100, 50]);
    expect(chain.in.mock.calls.every((c) => c[0] === 'period_id')).toBe(true);
    expect(chain.order).toHaveBeenCalledWith('id', { ascending: true });
  });

  it('reads the next page after a full page of 1000', async () => {
    const { repository, range } = repoPaging([
      { data: rows(1000), error: null },
      { data: rows(5, 1000), error: null },
    ]);

    const result = await repository.findAllByPeriods(['per-1']);

    expect(result).toHaveLength(1005);
    expect(range.mock.calls).toEqual([
      [0, 999],
      [1000, 1999],
    ]);
    expect(result[0].amountAllocated).toBe(BigInt(-100));
  });

  it('throws when the database fails', async () => {
    const { repository } = repoPaging([
      { data: null, error: { code: '08006', message: 'connection failure' } },
    ]);

    await expect(repository.findAllByPeriods(['per-1'])).rejects.toThrow(
      'connection failure',
    );
  });
});

describe('SupabaseBudgetRepository findById', () => {
  const repoReading = (result: { data: unknown; error: unknown }) => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      returns: () => chain,
      single: () => Promise.resolve(result),
    };
    return new SupabaseBudgetRepository({
      from: () => chain,
    } as unknown as SupabaseClient);
  };

  it('returns null when no row matches (PGRST116, also what RLS gives)', async () => {
    const repository = repoReading({
      data: null,
      error: { code: 'PGRST116', message: 'no rows' },
    });

    await expect(repository.findById('id-1')).resolves.toBeNull();
  });

  it('throws when the database fails (never a 404 for an outage)', async () => {
    const repository = repoReading({
      data: null,
      error: { code: '08006', message: 'connection failure' },
    });

    await expect(repository.findById('id-1')).rejects.toThrow(
      'connection failure',
    );
  });
});
