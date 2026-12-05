import { SupabaseClient } from '@supabase/supabase-js';
import { ForbiddenError } from '../../shared/domain/errors';
import { SupabaseIgnoredAnomalyRepository } from './supabase-ignored-anomaly.repository';

describe('SupabaseIgnoredAnomalyRepository', () => {
  it('reads the keys of one account as a set', async () => {
    const returns = jest.fn().mockResolvedValue({
      data: [{ key: 'DUP-TRS-a' }, { key: 'OUT-TRS-a' }],
      error: null,
    });
    const eq = jest.fn().mockReturnValue({ returns });
    const select = jest.fn().mockReturnValue({ eq });
    const supabase = { from: jest.fn().mockReturnValue({ select }) };
    const repository = new SupabaseIgnoredAnomalyRepository(
      supabase as unknown as SupabaseClient,
    );

    const keys = await repository.findKeysByAccount('acc-1');

    expect(supabase.from).toHaveBeenCalledWith('ignored_anomaly_keys');
    expect(eq).toHaveBeenCalledWith('account_id', 'acc-1');
    expect(keys).toEqual(new Set(['DUP-TRS-a', 'OUT-TRS-a']));
  });

  it('propagates a read error (no silent fallback)', async () => {
    const returns = jest
      .fn()
      .mockResolvedValue({ data: null, error: { message: 'boom' } });
    const eq = jest.fn().mockReturnValue({ returns });
    const supabase = {
      from: jest.fn().mockReturnValue({ select: () => ({ eq }) }),
    };
    const repository = new SupabaseIgnoredAnomalyRepository(
      supabase as unknown as SupabaseClient,
    );
    await expect(repository.findKeysByAccount('acc-1')).rejects.toThrow('boom');
  });

  it('writes all keys in one idempotent upsert', async () => {
    const upsert = jest.fn().mockResolvedValue({ error: null });
    const supabase = { from: jest.fn().mockReturnValue({ upsert }) };
    const repository = new SupabaseIgnoredAnomalyRepository(
      supabase as unknown as SupabaseClient,
    );

    await repository.addKeys('acc-1', ['DUP-TRS-a', 'DUP-TRS-b']);

    expect(upsert).toHaveBeenCalledTimes(1);
    expect(upsert).toHaveBeenCalledWith(
      [
        { account_id: 'acc-1', key: 'DUP-TRS-a' },
        { account_id: 'acc-1', key: 'DUP-TRS-b' },
      ],
      { onConflict: 'account_id,key', ignoreDuplicates: true },
    );
  });

  it('does not call the database without keys', async () => {
    const supabase = { from: jest.fn() };
    const repository = new SupabaseIgnoredAnomalyRepository(
      supabase as unknown as SupabaseClient,
    );
    await repository.addKeys('acc-1', []);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('turns an RLS refusal (42501) into a ForbiddenError', async () => {
    const upsert = jest.fn().mockResolvedValue({
      error: { code: '42501', message: 'row-level security' },
    });
    const supabase = { from: jest.fn().mockReturnValue({ upsert }) };
    const repository = new SupabaseIgnoredAnomalyRepository(
      supabase as unknown as SupabaseClient,
    );
    await expect(
      repository.addKeys('acc-1', ['DUP-TRS-a']),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});
