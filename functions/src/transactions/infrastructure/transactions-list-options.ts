import { parseDateOnly } from '../../shared/domain/date-only';
import { parseCents } from '../../shared/domain/cents';
import type { GetTransactionsOptions } from '../application/get-transactions-by-account.use-case';
import { FindTransactionsQueryDto } from './dto/find-transactions-query.dto';

/** Query HTTP (chaînes) -> options du cas d'usage (dates et montants typés). */
export function toListOptions(
  query: FindTransactionsQueryDto,
): GetTransactionsOptions {
  return {
    startDate: query.startDate ? parseDateOnly(query.startDate) : undefined,
    endDate: query.endDate ? parseDateOnly(query.endDate) : undefined,
    periodId: query.periodId,
    search: query.search,
    categoryId: query.categoryId,
    tagIds: query.tagIds,
    ids: query.ids,
    minAmount: query.minAmount ? parseCents(query.minAmount) : undefined,
    maxAmount: query.maxAmount ? parseCents(query.maxAmount) : undefined,
    reconciled: query.reconciled,
    pending: query.pending,
    page: query.page,
    limit: query.limit,
  };
}
