import { Category } from '../../categories/domain/category.entity';
import { Period } from '../../periods/domain/period.entity';
import { BudgetRepository } from '../../budgets/domain/budget.repository.interface';
import { TransactionRepository } from '../../transactions/domain/transaction.repository.interface';
import { toDateOnly } from '../../shared/domain/date-only';
import {
  CategoryOverrun,
  computeOverrunsForPeriod,
} from '../domain/category-overrun';

/**
 * Une transaction appartient à une période si sa date (jour seul) est dans
 * [début, fin], bornes incluses ; sans fin, pas de borne haute. Jamais par period_id.
 * Même règle que le filtre de dates du dépôt de transactions.
 */
export function isInPeriod(date: Date, period: Period): boolean {
  const day = toDateOnly(date);
  if (day < toDateOnly(period.startDate)) return false;
  return !period.endDate || day <= toDateOnly(period.endDate);
}

/**
 * Chargement partagé par la liste et le graphique : 2 lectures pour toutes les
 * périodes (budgets de toutes les périodes, transactions de la plage qui les couvre),
 * puis répartition en mémoire et fonction pure de calcul par période.
 */
export async function loadOverrunsByPeriod(
  transactionRepository: TransactionRepository,
  budgetRepository: BudgetRepository,
  accountId: string,
  periods: Period[],
  categories: Category[],
): Promise<Map<string, CategoryOverrun[]>> {
  const result = new Map<string, CategoryOverrun[]>();
  if (periods.length === 0) return result;

  const startDate = periods.reduce(
    (min, p) => (p.startDate < min ? p.startDate : min),
    periods[0].startDate,
  );
  // Une période sans fin : pas de borne haute pour la plage.
  const endDate = periods.some((p) => !p.endDate)
    ? undefined
    : periods.reduce(
        (max, p) => (p.endDate && p.endDate > max ? p.endDate : max),
        periods[0].endDate as Date,
      );

  const [budgets, transactions] = await Promise.all([
    budgetRepository.findAllByPeriods(periods.map((p) => p.id)),
    transactionRepository.findAllByAccountUnpaginated(accountId, {
      startDate,
      endDate,
    }),
  ]);

  const budgetsByPeriod = new Map<string, Map<string, bigint>>();
  for (const b of budgets) {
    const byCategory =
      budgetsByPeriod.get(b.periodId) ?? new Map<string, bigint>();
    byCategory.set(b.categoryId, b.amountAllocated);
    budgetsByPeriod.set(b.periodId, byCategory);
  }

  for (const period of periods) {
    result.set(
      period.id,
      computeOverrunsForPeriod(
        categories,
        budgetsByPeriod.get(period.id) ?? new Map<string, bigint>(),
        transactions.filter((t) => isInPeriod(t.date, period)),
      ),
    );
  }
  return result;
}

export const closedPeriods = (periods: Period[]): Period[] =>
  periods.filter((p) => !p.isActive);
