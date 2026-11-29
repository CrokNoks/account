import { Transaction } from '../domain/transaction.entity';
import type { PeriodSwitchInfo } from '../../periods/application/apply-period-switch.service';
import type { PaginatedResult } from '../domain/transaction.repository.interface';
import {
  TransactionResponseDto,
  PaginatedTransactionsResponseDto,
} from './dto/transaction-response.dto';

export function toTransactionResponse(
  t: Transaction,
  periodSwitch: PeriodSwitchInfo | null = null,
): TransactionResponseDto {
  return {
    id: t.id,
    accountId: t.accountId,
    categoryId: t.categoryId || null,
    date: t.date.toISOString(),
    description: t.description,
    amount: t.amount.toString(),
    reconciled: t.reconciled,
    pending: t.pending,
    notes: t.notes || null,
    metadata: t.metadata || {},
    tagIds: t.tagIds || [],
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
    ...(periodSwitch ? { periodSwitch } : {}),
  };
}

export function toPaginatedResponse(
  result: PaginatedResult<Transaction>,
): PaginatedTransactionsResponseDto {
  return {
    data: result.data.map((t) => toTransactionResponse(t)),
    meta: result.meta,
  };
}
