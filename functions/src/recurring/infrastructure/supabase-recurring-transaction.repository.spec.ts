import { SupabaseClient } from '@supabase/supabase-js';
import { SupabaseRecurringTransactionRepository } from './supabase-recurring-transaction.repository';

describe('SupabaseRecurringTransactionRepository findById', () => {
  const repoReading = (result: { data: unknown; error: unknown }) => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      returns: () => chain,
      single: () => Promise.resolve(result),
    };
    return new SupabaseRecurringTransactionRepository({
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
