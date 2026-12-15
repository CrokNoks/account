import { AccountRepository } from '../../accounts/domain/account.repository.interface';
import { PeriodRepository } from '../../periods/domain/period.repository.interface';
import { TransactionRepository } from '../../transactions/domain/transaction.repository.interface';
import { CategoryRepository } from '../../categories/domain/category.repository.interface';
import { Category } from '../../categories/domain/category.entity';
import { Transaction } from '../../transactions/domain/transaction.entity';
import { NotFoundError } from '../../shared/domain/errors';
import {
  filterPeriodWindow,
  periodLoadEndDate,
  toWindowPeriod,
} from '../../shared/domain/period-window';

export interface PeriodForecastSources {
  accountRepository: AccountRepository;
  periodRepository: PeriodRepository;
  transactionRepository: TransactionRepository;
  categoryRepository: CategoryRepository;
}

export interface LoadedPeriodForecastInput {
  categories: Category[];
  /** Départ complet (tout ce qui est daté avant le début) : celui du prévu. */
  startBalance: bigint;
  /** Solde initial + pointées avant le début : départ de « En banque ». */
  startReconciled: bigint;
  /** Solde initial + non `pending` avant le début : départ de « À venir ». */
  startNonPending: bigint;
  /** Départ complet - départ pointé : CB non pointées et factures `pending` avant le début (signé). */
  reportsTotal: bigint;
  periodTransactions: Transaction[];
  /** Réel par catégorie (tous types, pending comprises). */
  realByCategory: Map<string, bigint>;
  /** Somme des transactions sans catégorie (pas de budget possible). */
  uncategorized: bigint;
}

/**
 * Charge ce qui sert au prévu d'une période, partagé par les stats et la simulation
 * pour que le réel ne soit calculé qu'à un seul endroit. Les budgets ne sont pas lus ici.
 * Lève `NotFoundError` si le compte ou la période n'existe pas pour l'appelant.
 */
export async function loadPeriodForecastInput(
  sources: PeriodForecastSources,
  accountId: string,
  periodId: string,
): Promise<LoadedPeriodForecastInput> {
  // Lectures indépendantes lancées ensemble ; les contrôles viennent après l'attente.
  const [account, period, categories] = await Promise.all([
    sources.accountRepository.findById(accountId),
    sources.periodRepository.findById(periodId),
    sources.categoryRepository.findAllByAccount(accountId),
  ]);
  if (!account || !period || period.accountId !== accountId)
    throw new NotFoundError('Account or Period not found');

  // Trois départs en un appel (calculés en base) : tout (prévu), pointées (En banque),
  // non pending (À venir). Une panne remonte, jamais un départ à 0.
  // Fenêtre unique (shared/domain/period-window) : période active = pas de borne haute
  // au chargement, la prochaine paie est écartée par le filtre.
  // Les deux lectures ne dépendent que de la période : lancées ensemble.
  const window = toWindowPeriod(period, categories);
  const [starts, loaded] = await Promise.all([
    sources.transactionRepository.sumAmountsBeforeDateByBalance(
      accountId,
      period.startDate,
    ),
    sources.transactionRepository.findAllByAccountUnpaginated(accountId, {
      startDate: period.startDate,
      endDate: periodLoadEndDate(period),
    }),
  ]);
  const startBalance = account.initialBalance + starts.all;
  const startReconciled = account.initialBalance + starts.reconciled;
  const startNonPending = account.initialBalance + starts.nonPending;
  const reportsTotal = starts.all - starts.reconciled;

  const periodTransactions = filterPeriodWindow(loaded, window);

  const realByCategory = new Map<string, bigint>();
  let uncategorized = BigInt(0);
  for (const t of periodTransactions) {
    if (t.categoryId) {
      const current = realByCategory.get(t.categoryId) || BigInt(0);
      realByCategory.set(t.categoryId, current + t.amount);
    } else {
      uncategorized += t.amount;
    }
  }

  return {
    categories,
    startBalance,
    startReconciled,
    startNonPending,
    reportsTotal,
    periodTransactions,
    realByCategory,
    uncategorized,
  };
}
