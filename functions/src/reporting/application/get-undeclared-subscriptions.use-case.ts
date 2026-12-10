import { Injectable } from '@nestjs/common';
import { TransactionRepository } from '../../transactions/domain/transaction.repository.interface';
import { RecurringTransactionRepository } from '../../recurring/domain/recurring-transaction.repository.interface';
import { IgnoredAnomalyRepository } from '../domain/ignored-anomaly.repository.interface';
import {
  addMonthsDateOnly,
  startOfMonthDateOnly,
  todayDateOnly,
} from '../../shared/domain/date-only';
import { findUndeclaredSubscriptions } from '../domain/undeclared-subscriptions';

export interface UndeclaredSubscription {
  normalizedLabel: string;
  label: string;
  /** Centimes, texte, signe de la dernière occurrence. */
  amount: string;
  categoryId: string | null;
  dayOfMonth: number;
  occurrences: number;
}

@Injectable()
export class GetUndeclaredSubscriptionsUseCase {
  constructor(
    private readonly transactionRepository: TransactionRepository,
    private readonly recurringRepository: RecurringTransactionRepository,
    private readonly ignoredAnomalyRepository: IgnoredAnomalyRepository,
  ) {}

  async execute(accountId: string): Promise<UndeclaredSubscription[]> {
    const today = todayDateOnly();
    // Fenêtre de lecture : 6 mois avant le mois en cours (comme les anomalies).
    // Une erreur de lecture remonte : pas de repli qui ferait réapparaître les séries ignorées.
    const [transactions, recurrings, ignoredKeys] = await Promise.all([
      this.transactionRepository.findAllByAccountUnpaginated(accountId, {
        startDate: addMonthsDateOnly(startOfMonthDateOnly(today), -6),
        endDate: today,
      }),
      this.recurringRepository.findAllByAccount(accountId),
      this.ignoredAnomalyRepository.findKeysByAccount(accountId),
    ]);

    return findUndeclaredSubscriptions({
      transactions,
      recurrings,
      ignoredKeys,
      today,
    }).map((p) => ({
      normalizedLabel: p.normalizedLabel,
      label: p.label,
      amount: p.amount.toString(),
      categoryId: p.categoryId,
      dayOfMonth: p.dayOfMonth,
      occurrences: p.occurrences,
    }));
  }
}
