import { Injectable, Inject } from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import { Transaction } from '../domain/transaction.entity';
import { toTransactionPayload } from './transaction-payload';
import {
  TransactionRepository,
  FindAllTransactionsOptions,
  BalanceStarts,
  PaginatedResult,
} from '../domain/transaction.repository.interface';
import { WindowPeriod } from '../../reporting/domain/period-window';
import { buildSearchFilter } from './search-filter';
import { ForbiddenError } from '../../shared/domain/errors';
import { toDomainError } from '../../shared/infrastructure/supabase-error';

interface TransactionTagRow {
  tag_id: string;
}

interface DateFilterable<Q> {
  gte(column: string, value: string): Q;
  lte(column: string, value: string): Q;
  or(filters: string): Q;
}

interface TransactionRow {
  id: string;
  account_id: string;
  category_id: string | null;
  date: string;
  description: string;
  amount: string;
  reconciled: boolean;
  pending: boolean;
  notes: string | null;
  metadata: Record<string, any> | null;
  created_at: string;
  updated_at: string;
  transaction_tags?: TransactionTagRow[];
}

/** Nombre maximal d'ids par requête (longueur d'URL PostgREST). */
const IDS_CHUNK_SIZE = 200;

@Injectable()
export class SupabaseTransactionRepository implements TransactionRepository {
  constructor(
    @Inject('SUPABASE_CLIENT')
    private readonly supabase: SupabaseClient,
  ) {}

  async findAllByAccount(
    accountId: string,
    options?: FindAllTransactionsOptions,
  ): Promise<PaginatedResult<Transaction>> {
    const select =
      options?.tagIds && options.tagIds.length > 0
        ? '*, transaction_tags!inner(tag_id)'
        : '*, transaction_tags(tag_id)';

    let query = this.supabase
      .from('transactions')
      .select(select, { count: 'exact' })
      .eq('account_id', accountId);

    if (options?.startDate) {
      query = query.gte('date', options.startDate.toISOString().split('T')[0]);
    }
    if (options?.endDate) {
      query = query.lte('date', options.endDate.toISOString().split('T')[0]);
    }
    if (options?.periodWindow) {
      query = this.applyPeriodWindow(query, options.periodWindow);
    }
    if (options?.search) {
      query = query.or(buildSearchFilter(options.search));
    }
    if (options?.categoryId) {
      query = query.eq('category_id', options.categoryId);
    }
    if (options?.tagIds && options.tagIds.length > 0) {
      query = query.in('transaction_tags.tag_id', options.tagIds);
    }
    if (options?.ids && options.ids.length > 0) {
      query = query.in('id', options.ids);
    }
    if (options?.minAmount !== undefined) {
      query = query.gte('amount', options.minAmount.toString());
    }
    if (options?.maxAmount !== undefined) {
      query = query.lte('amount', options.maxAmount.toString());
    }
    if (options?.reconciled !== undefined) {
      query = query.eq('reconciled', options.reconciled);
    }
    if (options?.pending !== undefined) {
      query = query.eq('pending', options.pending);
    }

    const page = options?.page && options.page > 0 ? options.page : 1;
    const limit = options?.limit && options.limit > 0 ? options.limit : 1000;
    const from = (page - 1) * limit;
    const to = from + limit - 1;

    const { data, count, error } = await query
      .order('date', { ascending: false })
      .order('id', { ascending: true })
      .range(from, to)
      .returns<TransactionRow[]>();

    if (error) throw new Error(error.message);

    const total = count || 0;
    const totalPages = Math.ceil(total / limit);

    return {
      data: (data || []).map((row) => this.mapToDomain(row)),
      meta: {
        total,
        page,
        limit,
        totalPages,
      },
    };
  }

  /**
   * Fenêtre d'une période, équivalent SQL de `isInPeriodWindow` : date >= début, puis
   *  - fermée : date <= fin (sans fin : aucune borne) ;
   *  - active : tout, sauf la prochaine paie (`isNextPaie` : pending, catégorie
   *    déclencheuse, recurringId, date > fin), soit NON(...) développé en OU. Le
   *    `is.null` est nécessaire : `neq` sur NULL est faux en SQL.
   * Ce `.or()` est un paramètre `or=` distinct de celui de la recherche : PostgREST
   * les combine en ET.
   */
  private applyPeriodWindow<Q extends DateFilterable<Q>>(
    query: Q,
    window: WindowPeriod,
  ): Q {
    const day = (d: Date) => d.toISOString().split('T')[0];
    const q = query.gte('date', day(window.startDate));
    if (!window.isActive) {
      return window.endDate ? q.lte('date', day(window.endDate)) : q;
    }
    if (!window.endDate || !window.triggerCategoryId) return q;
    return q.or(
      [
        `date.lte.${day(window.endDate)}`,
        'pending.eq.false',
        'pending.is.null',
        'category_id.is.null',
        `category_id.neq.${window.triggerCategoryId}`,
        'metadata->>recurringId.is.null',
      ].join(','),
    );
  }

  async findAllByAccountUnpaginated(
    accountId: string,
    options?: FindAllTransactionsOptions,
  ): Promise<Transaction[]> {
    // `.in('id', …)` passe dans l'URL : un gros lot est lu par paquets.
    if (options?.ids && options.ids.length > IDS_CHUNK_SIZE) {
      const found: Transaction[] = [];
      for (let i = 0; i < options.ids.length; i += IDS_CHUNK_SIZE) {
        found.push(
          ...(await this.findAllByAccountUnpaginated(accountId, {
            ...options,
            ids: options.ids.slice(i, i + IDS_CHUNK_SIZE),
          })),
        );
      }
      return found;
    }

    const select =
      options?.tagIds && options.tagIds.length > 0
        ? '*, transaction_tags!inner(tag_id)'
        : '*, transaction_tags(tag_id)';

    const buildQuery = () => {
      let query = this.supabase
        .from('transactions')
        .select(select)
        .eq('account_id', accountId);

      if (options?.startDate) {
        query = query.gte(
          'date',
          options.startDate.toISOString().split('T')[0],
        );
      }
      if (options?.endDate) {
        query = query.lte('date', options.endDate.toISOString().split('T')[0]);
      }
      if (options?.search) {
        query = query.or(buildSearchFilter(options.search));
      }
      if (options?.categoryId) {
        query = query.eq('category_id', options.categoryId);
      }
      if (options?.tagIds && options.tagIds.length > 0) {
        query = query.in('transaction_tags.tag_id', options.tagIds);
      }
      if (options?.ids && options.ids.length > 0) {
        query = query.in('id', options.ids);
      }
      if (options?.minAmount !== undefined) {
        query = query.gte('amount', options.minAmount.toString());
      }
      if (options?.maxAmount !== undefined) {
        query = query.lte('amount', options.maxAmount.toString());
      }
      if (options?.reconciled !== undefined) {
        query = query.eq('reconciled', options.reconciled);
      }
      if (options?.pending !== undefined) {
        query = query.eq('pending', options.pending);
      }
      return query;
    };

    // Le serveur plafonne chaque réponse à 1000 lignes : on lit page par page jusqu'à épuisement.
    // Tri complet (date puis id) pour que les pages ne se chevauchent pas.
    const PAGE_SIZE = 1000;
    const rows: TransactionRow[] = [];
    for (let from = 0; ; from += PAGE_SIZE) {
      const { data, error } = await buildQuery()
        .order('date', { ascending: false })
        .order('id', { ascending: true })
        .range(from, from + PAGE_SIZE - 1)
        .returns<TransactionRow[]>();

      if (error) throw new Error(error.message);
      rows.push(...(data || []));
      if (!data || data.length < PAGE_SIZE) break;
    }

    return rows.map((row) => this.mapToDomain(row));
  }

  async sumAmountByAccountBeforeDate(
    accountId: string,
    date: Date,
  ): Promise<bigint> {
    const response = await this.supabase.rpc('sum_transactions_before_date', {
      p_account_id: accountId,
      p_date: date.toISOString().split('T')[0],
    });

    if (response.error) throw new Error(response.error.message);

    const dataValue = response.data as string | number | null;
    return BigInt(dataValue || 0);
  }

  async sumAmountsBeforeDateByBalance(
    accountId: string,
    date: Date,
  ): Promise<BalanceStarts> {
    const response = await this.supabase.rpc(
      'sum_transactions_before_date_by_balance',
      {
        p_account_id: accountId,
        p_date: date.toISOString().split('T')[0],
      },
    );

    if (response.error) throw new Error(response.error.message);

    const rows = response.data as Array<{
      all_total: string | number;
      reconciled_total: string | number;
      non_pending_total: string | number;
    }> | null;
    // Une ligne attendue (COALESCE côté SQL) : une réponse vide est une panne, pas un départ à 0.
    if (!Array.isArray(rows) || rows.length !== 1)
      throw new Error('sum_transactions_before_date_by_balance: empty answer');
    const [row] = rows;
    return {
      all: BigInt(row.all_total),
      reconciled: BigInt(row.reconciled_total),
      nonPending: BigInt(row.non_pending_total),
    };
  }

  async findById(id: string): Promise<Transaction | null> {
    const { data, error } = await this.supabase
      .from('transactions')
      .select('*, transaction_tags(tag_id)')
      .eq('id', id)
      .returns<TransactionRow>()
      .single();

    if (error) return null;

    return this.mapToDomain(data);
  }

  async findTransferSides(
    transferId: string,
    accountId: string,
  ): Promise<Transaction[]> {
    const { data, error } = await this.supabase
      .from('transactions')
      .select('*, transaction_tags(tag_id)')
      .eq('account_id', accountId)
      .eq('metadata->>transferId', transferId)
      .returns<TransactionRow[]>();

    if (error) throw new Error(error.message);

    return (data || []).map((row) => this.mapToDomain(row));
  }

  async save(transaction: Transaction): Promise<Transaction> {
    // Fonction SQL save_transaction : upsert + remplacement des tags dans une
    // seule transaction base de données, toutes les erreurs sont remontées.
    const { error } = await this.supabase.rpc('save_transaction', {
      p_transaction: toTransactionPayload(transaction),
    });

    if (error) throw toDomainError(error);

    const [stored] = await this.readBack([transaction]);
    return stored;
  }

  async saveTransfer(
    debit: Transaction,
    credit: Transaction,
  ): Promise<[Transaction, Transaction]> {
    // Fonction SQL create_transfer : une seule transaction base de données.
    const { error } = await this.supabase.rpc('create_transfer', {
      p_debit: toTransactionPayload(debit),
      p_credit: toTransactionPayload(credit),
    });

    if (error) throw toDomainError(error);

    const [storedDebit, storedCredit] = await this.readBack([debit, credit]);
    return [storedDebit, storedCredit];
  }

  async saveMany(transactions: Transaction[]): Promise<Transaction[]> {
    // Fonction SQL create_transactions : une seule transaction base de données.
    const { error } = await this.supabase.rpc('create_transactions', {
      p_transactions: transactions.map(toTransactionPayload),
    });

    if (error) throw toDomainError(error);

    return this.readBack(transactions);
  }

  async updateMany(transactions: Transaction[]): Promise<void> {
    // Fonction SQL update_transactions : une seule transaction base de données.
    const { error } = await this.supabase.rpc('update_transactions', {
      p_transactions: transactions.map(toTransactionPayload),
    });

    // P0002 : update_transactions n'a pas trouvé l'une des transactions
    // (supprimée entre le contrôle et l'écriture) et a tout annulé.
    if (error)
      throw toDomainError(error, { notFound: 'Transaction not found' });
  }

  async delete(id: string): Promise<void> {
    const { error } = await this.supabase
      .from('transactions')
      .delete()
      .eq('id', id);

    if (error) throw toDomainError(error);
  }

  async deleteMany(ids: string[]): Promise<void> {
    if (ids.length === 0) return;

    // Un seul DELETE ... WHERE id IN (...) : une instruction SQL est atomique.
    const { data, error } = await this.supabase
      .from('transactions')
      .delete()
      .in('id', ids)
      .select('id');

    if (error) throw toDomainError(error);

    // La RLS ignore en silence les lignes qu'on ne peut pas supprimer (0 ligne,
    // pas d'erreur) : moins de lignes supprimées que demandées = refus.
    if ((data ?? []).length < ids.length) {
      throw new ForbiddenError(
        'You do not have permission to modify this resource',
      );
    }
  }

  /**
   * Relit les lignes qui viennent d'être écrites : les triggers de la base
   * (updated_at...) peuvent compléter des champs que
   * l'entité d'avant écriture n'a pas (ex. updated_at). Même ordre que l'entrée.
   * L'écriture est déjà validée : si la relecture échoue, on renvoie l'entité
   * écrite plutôt qu'une erreur qui ferait croire que rien n'a été enregistré.
   */
  private async readBack(written: Transaction[]): Promise<Transaction[]> {
    if (written.length === 0) return [];

    const { data, error } = await this.supabase
      .from('transactions')
      .select('*, transaction_tags(tag_id)')
      .in(
        'id',
        written.map((t) => t.id),
      )
      .returns<TransactionRow[]>();

    if (error) {
      console.warn(
        'Read-back after write failed, returning written rows',
        error,
      );
      return written;
    }

    const byId = new Map((data || []).map((row) => [row.id, row]));
    return written.map((t) => {
      const row = byId.get(t.id);
      return row ? this.mapToDomain(row) : t;
    });
  }

  private mapToDomain(row: TransactionRow): Transaction {
    const tagIds = row.transaction_tags
      ? row.transaction_tags.map((tt) => tt.tag_id)
      : [];

    return new Transaction({
      id: row.id,
      accountId: row.account_id,
      categoryId: row.category_id,
      date: new Date(row.date),
      description: row.description,
      amount: BigInt(row.amount),
      reconciled: row.reconciled,
      pending: row.pending,
      notes: row.notes,
      metadata: row.metadata || {},
      tagIds: tagIds,
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at),
    });
  }
}
