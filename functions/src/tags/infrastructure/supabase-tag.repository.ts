import { Injectable, Inject } from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import { Tag } from '../domain/tag.entity';
import { TagRepository } from '../domain/tag.repository.interface';
import { chunk } from '../../shared/infrastructure/chunk';
import { toDomainError } from '../../shared/infrastructure/supabase-error';

interface TagRow {
  id: string;
  account_id: string;
  name: string;
  color: string;
  created_at: string;
  updated_at: string;
}

/** Code Postgres d'une violation de contrainte d'unicité. */

@Injectable()
export class SupabaseTagRepository implements TagRepository {
  constructor(
    @Inject('SUPABASE_CLIENT')
    private readonly supabase: SupabaseClient,
  ) {}

  async findAllByAccount(accountId: string): Promise<Tag[]> {
    const { data, error } = await this.supabase
      .from('tags')
      .select('*')
      .eq('account_id', accountId)
      .returns<TagRow[]>();

    if (error) throw new Error(error.message);

    return (data || []).map((row) => this.mapToDomain(row));
  }

  async findById(id: string): Promise<Tag | null> {
    const { data, error } = await this.supabase
      .from('tags')
      .select('*')
      .eq('id', id)
      .returns<TagRow>()
      .single();

    // PGRST116 : `.single()` n'a trouvé aucune ligne (absente ou masquée par RLS).
    if (error?.code === 'PGRST116') return null;
    if (error) throw toDomainError(error);

    return this.mapToDomain(data);
  }

  async findByIds(ids: string[]): Promise<Tag[]> {
    const found: Tag[] = [];
    // `.in('id', …)` passe dans l'URL : lecture par paquets.
    for (const batch of chunk([...new Set(ids)])) {
      const { data, error } = await this.supabase
        .from('tags')
        .select('*')
        .in('id', batch)
        .returns<TagRow[]>();

      if (error) throw new Error(error.message);
      found.push(...(data || []).map((row) => this.mapToDomain(row)));
    }
    return found;
  }

  async save(tag: Tag): Promise<void> {
    const { error } = await this.supabase.from('tags').upsert({
      id: tag.id,
      account_id: tag.accountId,
      name: tag.name,
      color: tag.color,
      created_at: tag.createdAt.toISOString(),
      updated_at: tag.updatedAt.toISOString(),
    });

    // UNIQUE(account_id, name) : tags_account_id_name_key
    if (error)
      throw toDomainError(error, {
        conflict: 'A tag with this name already exists',
      });
  }

  async delete(id: string): Promise<void> {
    const { error } = await this.supabase.from('tags').delete().eq('id', id);

    if (error) throw toDomainError(error);
  }

  private mapToDomain(row: TagRow): Tag {
    return new Tag({
      id: row.id,
      accountId: row.account_id,
      name: row.name,
      color: row.color,
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at),
    });
  }
}
