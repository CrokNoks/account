import { Injectable, Inject } from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import { Category, CategoryType } from '../domain/category.entity';
import { CategoryRepository } from '../domain/category.repository.interface';
import { chunk } from '../../shared/infrastructure/chunk';
import { toDomainError } from '../../shared/infrastructure/supabase-error';

interface CategoryRow {
  id: string;
  name: string;
  description: string | null;
  color: string;
  type: string;
  account_id: string;
  /** Absente tant que la migration 20261125100000 n'est pas appliquée. */
  is_period_trigger?: boolean;
  user_id: string;
  created_at: string;
  updated_at: string;
}

@Injectable()
export class SupabaseCategoryRepository implements CategoryRepository {
  constructor(
    @Inject('SUPABASE_CLIENT')
    private readonly supabase: SupabaseClient,
  ) {}

  async findAllByAccount(accountId: string): Promise<Category[]> {
    const { data, error } = await this.supabase
      .from('categories')
      .select('*')
      .eq('account_id', accountId)
      .returns<CategoryRow[]>();

    if (error) throw new Error(error.message);

    return (data || []).map((row) => this.mapToDomain(row));
  }

  async findById(id: string): Promise<Category | null> {
    const { data, error } = await this.supabase
      .from('categories')
      .select('*')
      .eq('id', id)
      .returns<CategoryRow>()
      .single();

    // PGRST116 : `.single()` n'a trouvé aucune ligne (absente ou masquée par RLS).
    if (error?.code === 'PGRST116') return null;
    if (error) throw toDomainError(error);

    return this.mapToDomain(data);
  }

  async findByIds(ids: string[]): Promise<Category[]> {
    const found: Category[] = [];
    // `.in('id', …)` passe dans l'URL : lecture par paquets.
    for (const batch of chunk([...new Set(ids)])) {
      const { data, error } = await this.supabase
        .from('categories')
        .select('*')
        .in('id', batch)
        .returns<CategoryRow[]>();

      if (error) throw new Error(error.message);
      found.push(...(data || []).map((row) => this.mapToDomain(row)));
    }
    return found;
  }

  async save(category: Category): Promise<void> {
    const { error } = await this.supabase.from('categories').upsert({
      id: category.id,
      name: category.name,
      description: category.description,
      color: category.color,
      type: category.type,
      account_id: category.accountId,
      created_at: category.createdAt.toISOString(),
      updated_at: category.updatedAt.toISOString(),
    });

    if (error) throw toDomainError(error);
  }

  async setPeriodTrigger(id: string, value: boolean): Promise<void> {
    // Fonction SQL set_period_trigger_category : retire l'ancienne marque et pose
    // la nouvelle dans une seule transaction (index unique par compte).
    const { error } = await this.supabase.rpc('set_period_trigger_category', {
      p_category_id: id,
      p_value: value,
    });

    if (error) throw toDomainError(error, { notFound: 'Category not found' });
  }

  async delete(id: string): Promise<void> {
    const { error } = await this.supabase
      .from('categories')
      .delete()
      .eq('id', id);

    if (error) throw toDomainError(error);
  }

  private mapToDomain(row: CategoryRow): Category {
    return new Category({
      id: row.id,
      name: row.name,
      description: row.description,
      color: row.color,
      type: row.type as CategoryType,
      accountId: row.account_id,
      isPeriodTrigger: row.is_period_trigger ?? false,
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at),
    });
  }
}
