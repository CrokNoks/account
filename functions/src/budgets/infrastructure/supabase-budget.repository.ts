import { Injectable, Inject, Logger } from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import {
  BudgetRepository,
  BudgetTemplate,
  CategoryStats,
  ExpectedBudget,
} from '../domain/budget.repository.interface';
import { BudgetInstance } from '../domain/budget-instance.entity';
import { toBudgetPayload } from '../../shared/infrastructure/budget-payload';
import { toDomainError } from '../../shared/infrastructure/supabase-error';
import { chunk } from '../../shared/infrastructure/chunk';

interface BudgetInstanceRow {
  id: string;
  period_id: string;
  category_id: string;
  amount_allocated: string;
  created_at: string;
  updated_at: string;
}

interface CategoryStatsRow {
  category_id: string;
  min_real: string;
  max_real: string;
  avg_real: number;
}

interface BudgetTemplateRow {
  category_id: string;
  amount_base: string | number;
}

/** Code Postgres d'une violation de contrainte d'unicité. */

const DUPLICATE_BUDGET =
  'A budget already exists for this category in this period';

@Injectable()
export class SupabaseBudgetRepository implements BudgetRepository {
  private readonly logger = new Logger(SupabaseBudgetRepository.name);

  constructor(
    @Inject('SUPABASE_CLIENT')
    private readonly supabase: SupabaseClient,
  ) {}

  async findAllByPeriod(periodId: string): Promise<BudgetInstance[]> {
    const { data, error } = await this.supabase
      .from('budget_instances')
      .select('*')
      .eq('period_id', periodId)
      .returns<BudgetInstanceRow[]>();

    if (error) throw new Error(error.message);

    return (data || []).map((row) => this.mapToDomain(row));
  }

  async findAllByPeriods(periodIds: string[]): Promise<BudgetInstance[]> {
    // Le serveur plafonne chaque réponse à 1000 lignes : pages triées par id (sans chevauchement).
    const PAGE_SIZE = 1000;
    const rows: BudgetInstanceRow[] = [];
    for (const ids of chunk(periodIds)) {
      for (let from = 0; ; from += PAGE_SIZE) {
        const { data, error } = await this.supabase
          .from('budget_instances')
          .select('*')
          .in('period_id', ids)
          .order('id', { ascending: true })
          .range(from, from + PAGE_SIZE - 1)
          .returns<BudgetInstanceRow[]>();

        if (error) throw new Error(error.message);
        rows.push(...(data || []));
        if (!data || data.length < PAGE_SIZE) break;
      }
    }

    return rows.map((row) => this.mapToDomain(row));
  }

  async findById(id: string): Promise<BudgetInstance | null> {
    const { data, error } = await this.supabase
      .from('budget_instances')
      .select('*')
      .eq('id', id)
      .returns<BudgetInstanceRow>()
      .single();

    // PGRST116 : `.single()` n'a trouvé aucune ligne (absente ou masquée par RLS).
    if (error?.code === 'PGRST116') return null;
    if (error) throw toDomainError(error);

    return this.mapToDomain(data);
  }

  async save(instance: BudgetInstance): Promise<void> {
    const { error } = await this.supabase.from('budget_instances').upsert({
      id: instance.id,
      period_id: instance.periodId,
      category_id: instance.categoryId,
      amount_allocated: instance.amountAllocated.toString(),
      created_at: instance.createdAt.toISOString(),
      updated_at: instance.updatedAt.toISOString(),
    });

    // UNIQUE(period_id, category_id) : budget_instances_period_id_category_id_key
    if (error) throw toDomainError(error, { conflict: DUPLICATE_BUDGET });
  }

  async delete(id: string): Promise<void> {
    const { error } = await this.supabase
      .from('budget_instances')
      .delete()
      .eq('id', id);

    if (error) throw toDomainError(error);
  }

  async replaceForPeriod(
    periodId: string,
    instances: BudgetInstance[],
    expected?: ExpectedBudget[],
  ): Promise<void> {
    // Fonction SQL replace_period_budgets : suppression + insertion dans une seule transaction.
    // p_expected n'est envoyé que s'il est fourni (base sans la migration : ancien appel).
    const { error } = await this.supabase.rpc('replace_period_budgets', {
      p_period_id: periodId,
      p_budgets: instances.map(toBudgetPayload),
      ...(expected
        ? {
            p_expected: expected.map((e) => ({
              category_id: e.categoryId,
              amount_allocated: e.amountAllocated.toString(),
            })),
          }
        : {}),
    });

    if (error) throw toDomainError(error, { conflict: DUPLICATE_BUDGET });
  }

  async getHistoricalStatsByAccount(
    accountId: string,
  ): Promise<CategoryStats[]> {
    /**
     * PostgreSQL specific query:
     * Calculates stats based on past transaction history grouped by period.
     */
    const { data, error } = await this.supabase
      .rpc('get_category_historical_stats', { p_account_id: accountId })
      .returns<CategoryStatsRow[]>();

    if (error) {
      this.logger.warn(
        'RPC get_category_historical_stats failed, falling back to empty stats',
        error,
      );
      return [];
    }

    const statsData = data as CategoryStatsRow[] | null;

    return (statsData || []).map((row) => ({
      categoryId: row.category_id,
      minReal: BigInt(row.min_real),
      maxReal: BigInt(row.max_real),
      avgReal: BigInt(Math.round(row.avg_real)),
    }));
  }

  async findTemplatesByAccount(accountId: string): Promise<BudgetTemplate[]> {
    const { data, error } = await this.supabase
      .from('budget_templates')
      .select('category_id, amount_base')
      .eq('account_id', accountId)
      .returns<BudgetTemplateRow[]>();

    if (error) throw new Error(error.message);

    return (data || []).map((row) => ({
      categoryId: row.category_id,
      amount: BigInt(row.amount_base),
    }));
  }

  async saveTemplates(
    accountId: string,
    items: BudgetTemplate[],
  ): Promise<void> {
    if (items.length === 0) return;
    // Un seul upsert = un seul ordre SQL : tout ou rien.
    const { error } = await this.supabase.from('budget_templates').upsert(
      items.map((item) => ({
        account_id: accountId,
        category_id: item.categoryId,
        amount_base: item.amount.toString(),
      })),
      { onConflict: 'account_id,category_id' },
    );

    if (error) throw toDomainError(error);
  }

  private mapToDomain(row: BudgetInstanceRow): BudgetInstance {
    return new BudgetInstance({
      id: row.id,
      periodId: row.period_id,
      categoryId: row.category_id,
      amountAllocated: BigInt(row.amount_allocated),
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at),
    });
  }
}
