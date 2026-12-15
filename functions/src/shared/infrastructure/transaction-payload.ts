import { toDateOnly } from '../domain/date-only';

/**
 * Forme JSON d'une transaction attendue par la fonction SQL `insert_transactions`
 * (supabase/migrations/20261030100000_atomic_create_transfer.sql). Les tags
 * (table de liaison `transaction_tags`) voyagent dans `tag_ids`.
 */
export function toTransactionPayload(transaction: {
  id: string;
  accountId: string;
  categoryId: string | null;
  date: Date;
  description: string;
  amount: bigint;
  reconciled: boolean;
  pending: boolean;
  notes?: string | null;
  metadata?: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
  tagIds?: string[];
}) {
  return {
    id: transaction.id,
    account_id: transaction.accountId,
    category_id: transaction.categoryId,
    date: toDateOnly(transaction.date),
    description: transaction.description,
    amount: transaction.amount.toString(),
    reconciled: transaction.reconciled,
    pending: transaction.pending,
    notes: transaction.notes,
    metadata: transaction.metadata || {},
    created_at: transaction.createdAt.toISOString(),
    updated_at: transaction.updatedAt.toISOString(),
    tag_ids: transaction.tagIds || [],
  };
}
