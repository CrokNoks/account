import { Inject, Injectable } from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import { IgnoredAnomalyRepository } from '../domain/ignored-anomaly.repository.interface';
import { toDomainError } from '../../shared/infrastructure/supabase-error';

@Injectable()
export class SupabaseIgnoredAnomalyRepository extends IgnoredAnomalyRepository {
  constructor(
    @Inject('SUPABASE_CLIENT')
    private readonly supabase: SupabaseClient,
  ) {
    super();
  }

  async findKeysByAccount(accountId: string): Promise<Set<string>> {
    const { data, error } = await this.supabase
      .from('ignored_anomaly_keys')
      .select('key')
      .eq('account_id', accountId)
      .returns<{ key: string }[]>();

    if (error) throw toDomainError(error);
    return new Set((data ?? []).map((row) => row.key));
  }

  async addKeys(accountId: string, keys: string[]): Promise<void> {
    if (keys.length === 0) return;
    // Un seul upsert = un seul ordre SQL : toutes les clés ou aucune ; idempotent.
    const { error } = await this.supabase.from('ignored_anomaly_keys').upsert(
      keys.map((key) => ({ account_id: accountId, key })),
      { onConflict: 'account_id,key', ignoreDuplicates: true },
    );
    if (error) throw toDomainError(error);
  }
}
