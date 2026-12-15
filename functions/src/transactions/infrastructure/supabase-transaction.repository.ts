import { Injectable, Inject, Logger } from '@nestjs/common';
import { toDateOnly } from '../../shared/domain/date-only';
import { SupabaseClient } from '@supabase/supabase-js';
import { Transaction } from '../domain/transaction.entity';
import { toTransactionPayload } from '../../shared/infrastructure/transaction-payload';
import {
  TransactionRepository,
  FindAllTransactionsOptions,
  BalanceStarts,
  PaginatedResult,
} from '../domain/transaction.repository.interface';
import { WindowPeriod } from '../../shared/domain/period-window';
import { buildSearchFilter } from './search-filter';
import { chunk, IDS_CHUNK_SIZE } from '../../shared/infrastructure/chunk';
import { toDomainError } from '../../shared/infrastructure/supabase-error';

interface TransactionTagRow {
  tag_id: string;
}

interface DateFilterable<Q> {
  gte(column: string, value: string): Q;
  lte(column: string, value: string): Q;
  or(filters: string): Q;
}

interface ListFilterable<Q> extends DateFilterable<Q> {
  eq(column: string, value: string | boolean): Q;
  in(column: string, values: string[]): Q;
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

@Injectable()
export class SupabaseTransactionRepository implements TransactionRepository {
  private readonly logger = new Logger(SupabaseTransactionRepository.name);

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

    query = this.applyFilters(query, options);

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
   * Filtres communs aux deux lectures par compte (paginée et non paginée) : un seul
   * endroit, pour qu'elles ne divergent plus. `ids` passe dans l'URL : l'appelant le
   * découpe par paquets de `IDS_CHUNK_SIZE`.
   */
  private applyFilters<Q extends ListFilterable<Q>>(
    query: Q,
    options?: FindAllTransactionsOptions,
  ): Q {
    let q = query;
    if (options?.startDate) {
      q = q.gte('date', toDateOnly(options.startDate));
    }
    if (options?.endDate) {
      q = q.lte('date', toDateOnly(options.endDate));
    }
    if (options?.periodWindow) {
      q = this.applyPeriodWindow(q, options.periodWindow);
    }
    if (options?.search) {
      q = q.or(buildSearchFilter(options.search));
    }
    if (options?.categoryId) {
      q = q.eq('category_id', options.categoryId);
    }
    if (options?.tagIds && options.tagIds.length > 0) {
      q = q.in('transaction_tags.tag_id', options.tagIds);
    }
    if (options?.ids && options.ids.length > 0) {
      q = q.in('id', options.ids);
    }
    if (options?.minAmount !== undefined) {
      q = q.gte('amount', options.minAmount.toString());
    }
    if (options?.maxAmount !== undefined) {
      q = q.lte('amount', options.maxAmount.toString());
    }
    if (options?.reconciled !== undefined) {
      q = q.eq('reconciled', options.reconciled);
    }
    if (options?.pending !== undefined) {
      q = q.eq('pending', options.pending);
    }
    return q;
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
    const day = (d: Date) => toDateOnly(d);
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
      for (const ids of chunk(options.ids)) {
        found.push(
          ...(await this.findAllByAccountUnpaginated(accountId, {
            ...options,
            ids,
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

      query = this.applyFilters(query, options);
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
      p_date: toDateOnly(date),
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
        p_date: toDateOnly(date),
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

    // PGRST116 : `.single()` n'a trouvé aucune ligne (absente ou masquée par RLS).
    if (error?.code === 'PGRST116') return null;
    if (error) throw toDomainError(error);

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

  async saveRemovingPending(
    transaction: Transaction,
    removePendingIds: string[],
  ): Promise<Transaction> {
    // Fonction SQL save_transaction_removing_pending : écriture + suppression des pending de la
    // même occurrence dans une seule transaction base (42501 : lecture seule, rien n'est écrit).
    const { error } = await this.supabase.rpc(
      'save_transaction_removing_pending',
      {
        p_transaction: toTransactionPayload(transaction),
        p_remove_ids: removePendingIds,
      },
    );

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

    // Fonction SQL delete_transactions : une seule transaction base, tout ou rien.
    // Les ids sont dans le corps de la requête (pas dans l'URL). Si la RLS refuse
    // une ligne, la fonction lève 42501 (403) et aucune ligne n'est supprimée.
    const { error } = await this.supabase.rpc('delete_transactions', {
      p_ids: ids,
    });

    if (error) throw toDomainError(error);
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

    // `.in('id', …)` passe dans l'URL : un gros lot est relu par paquets. Un paquet
    // illisible n'empêche pas les autres : ses lignes restent celles écrites.
    const byId = new Map<string, TransactionRow>();
    for (const ids of chunk(written.map((t) => t.id))) {
      const { data, error } = await this.supabase
        .from('transactions')
        .select('*, transaction_tags(tag_id)')
        .in('id', ids)
        .returns<TransactionRow[]>();

      if (error) {
        this.logger.warn(
          'Read-back after write failed, returning written rows',
          error,
        );
        continue;
      }
      for (const row of data || []) byId.set(row.id, row);
    }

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
