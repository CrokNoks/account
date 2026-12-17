import { Injectable, Logger } from '@nestjs/common';
import { AccountRepository } from '../../accounts/domain/account.repository.interface';
import { PeriodRepository } from '../../periods/domain/period.repository.interface';
import { TransactionRepository } from '../../transactions/domain/transaction.repository.interface';
import { CategoryRepository } from '../../categories/domain/category.repository.interface';
import { CategoryType } from '../../categories/domain/category.entity';
import { NotFoundError } from '../../shared/domain/errors';
import {
  isInPeriodWindow,
  toWindowPeriod,
} from '../../shared/domain/period-window';
import { Transaction } from '../../transactions/domain/transaction.entity';

export interface EvolutionDataPoint {
  periodId: string;
  startDate: string;
  endDate: string;
  isActive: boolean;
  realIncome: string;
  realExpenses: string;
  forecastBalance: string;
  realBankBalance: string;
  categories: Record<string, string>;
}

interface History {
  /** Transactions triées par date (copie : la liste du dépôt n'est pas touchée). */
  sorted: Transaction[];
  times: number[];
  /** sumAll[i] : somme des montants de sorted[0..i) ; sumReconciled : les pointées seules. */
  sumAll: bigint[];
  sumReconciled: bigint[];
}

function buildHistory(transactions: Transaction[]): History {
  const sorted = [...transactions].sort(
    (a, b) => a.date.getTime() - b.date.getTime(),
  );
  const times = sorted.map((t) => t.date.getTime());
  const sumAll: bigint[] = [BigInt(0)];
  const sumReconciled: bigint[] = [BigInt(0)];
  for (const t of sorted) {
    sumAll.push(sumAll[sumAll.length - 1] + t.amount);
    sumReconciled.push(
      sumReconciled[sumReconciled.length - 1] +
        (t.reconciled ? t.amount : BigInt(0)),
    );
  }
  return { sorted, times, sumAll, sumReconciled };
}

/** Nombre d'éléments de `times` (trié) strictement inférieurs à `value`. */
function lowerBound(times: number[], value: number): number {
  let lo = 0;
  let hi = times.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (times[mid] < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Nombre d'éléments de `times` (trié) inférieurs ou égaux à `value`. */
function upperBound(times: number[], value: number): number {
  let lo = 0;
  let hi = times.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (times[mid] <= value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Tranche [from, to[ de l'historique trié qui peut tomber dans la fenêtre de la
 * période : dès le début ; jusqu'à la fin pour une fermée avec fin, sans borne
 * haute sinon (active, ou fermée sans fin). Simple présélection : la règle
 * `isInPeriodWindow` tranche ensuite, donc le résultat ne dépend pas de la
 * disjonction des périodes (elle ne sert qu'à la rapidité).
 */
function windowSlice(
  times: number[],
  period: { startDate: Date; endDate: Date | null; isActive: boolean },
): [number, number] {
  const from = lowerBound(times, period.startDate.getTime());
  const to =
    !period.isActive && period.endDate
      ? upperBound(times, period.endDate.getTime())
      : times.length;
  return [from, to];
}

@Injectable()
export class GetEvolutionUseCase {
  private readonly logger = new Logger(GetEvolutionUseCase.name);

  constructor(
    private readonly accountRepository: AccountRepository,
    private readonly periodRepository: PeriodRepository,
    private readonly transactionRepository: TransactionRepository,
    private readonly categoryRepository: CategoryRepository,
  ) {}

  async execute(
    accountId: string,
    onlyClosed: boolean = false,
  ): Promise<EvolutionDataPoint[]> {
    const startedAt = Date.now();
    const [account, allPeriods, categories, allTransactions] =
      await Promise.all([
        this.accountRepository.findById(accountId),
        this.periodRepository.findAllByAccount(accountId),
        this.categoryRepository.findAllByAccount(accountId),
        this.transactionRepository.findAllByAccountUnpaginated(accountId),
      ]);
    if (!account) throw new NotFoundError('Account not found');

    let periods = allPeriods;

    if (onlyClosed) {
      periods = periods.filter((p) => !p.isActive);
    }

    // Sort periods chronologically
    periods.sort((a, b) => a.startDate.getTime() - b.startDate.getTime());

    const result: EvolutionDataPoint[] = [];

    // Un seul tri et des sommes préfixes : le départ de chaque période se lit,
    // sa fenêtre est une tranche de l'historique trié (voir `windowSlice`).
    const history = buildHistory(allTransactions);

    for (const period of periods) {
      // 1. Départ : solde initial + transactions datées strictement avant le début.
      // « En banque » ne part que des pointées (CB non pointées et factures `pending`
      // anciennes sont dues, pas encore passées) ; le prévu garde le départ complet.
      const before = lowerBound(history.times, period.startDate.getTime());
      const startBalance = account.initialBalance + history.sumAll[before];
      const startReconciled =
        account.initialBalance + history.sumReconciled[before];

      // 2. Fenêtre : tranche présélectionnée, puis règle partagée (shared/domain/period-window)
      // en juge final. Le départ ne prend que les dates avant le début : une dépense
      // n'est comptée qu'une fois (dans sa fenêtre, ou dans le départ de la suivante).
      const windowPeriod = toWindowPeriod(period, categories);
      const realByCategory = new Map<string, bigint>();
      let allInPeriod = BigInt(0);
      let reconciledInPeriod = BigInt(0);
      const [from, to] = windowSlice(history.times, period);
      for (let i = from; i < to; i++) {
        const t = history.sorted[i];
        if (!isInPeriodWindow(t, windowPeriod)) continue;
        allInPeriod += t.amount;
        if (t.reconciled) reconciledInPeriod += t.amount;
        if (t.categoryId) {
          realByCategory.set(
            t.categoryId,
            (realByCategory.get(t.categoryId) || BigInt(0)) + t.amount,
          );
        }
      }

      let realIncome = BigInt(0);
      let realExpenses = BigInt(0);
      const categoriesJson: Record<string, string> = {};

      for (const cat of categories) {
        const catReal = realByCategory.get(cat.id) || BigInt(0);
        const isIncome =
          cat.type === CategoryType.INCOME ||
          cat.type === CategoryType.TRANSFER;

        if (isIncome) {
          realIncome += catReal;
        } else {
          realExpenses += catReal;
        }

        categoriesJson[cat.id] = catReal.toString();
      }

      // 3. Balances
      const realBankBalance = startReconciled + reconciledInPeriod;
      const forecastBalance = startBalance + allInPeriod;

      result.push({
        periodId: period.id,
        startDate: period.startDate.toISOString(),
        endDate: period.endDate ? period.endDate.toISOString() : '',
        isActive: period.isActive,
        realIncome: realIncome.toString(),
        realExpenses: realExpenses.toString(),
        forecastBalance: forecastBalance.toString(),
        realBankBalance: realBankBalance.toString(),
        categories: categoriesJson,
      });
    }

    this.logger.log({
      event: 'evolution_built',
      accountId,
      durationMs: Date.now() - startedAt,
      periods: periods.length,
      transactions: allTransactions.length,
    });

    return result;
  }
}
