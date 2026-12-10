import { Injectable } from '@nestjs/common';
import { TransactionRepository } from '../domain/transaction.repository.interface';
import { RecurringTransactionRepository } from '../../recurring/domain/recurring-transaction.repository.interface';
import { RecurringTransaction } from '../../recurring/domain/recurring-transaction.entity';
import { PeriodRepository } from '../../periods/domain/period.repository.interface';
import { CategoryRepository } from '../../categories/domain/category.repository.interface';
import { DomainValidationError } from '../../shared/domain/errors';
import { dueDateMetadata } from '../../shared/domain/recurring-due-date';
import { toWindowPeriod } from '../../reporting/domain/period-window';
import {
  nearestOccurrence,
  pendingIdsOfOccurrence,
} from '../domain/recurring-attachment';

export interface AttachResult {
  /** Metadata fusionnée : l'existant, plus le lien et l'échéance d'origine. */
  metadata: Record<string, any>;
  /** Factures `pending` de la même occurrence, à supprimer avec l'écriture (même transaction base). */
  removePendingIds: string[];
}

/**
 * Rattachement d'une transaction à une récurrente, écrit UNE fois pour la
 * création et la modification : contrôle de la récurrente (compte, catégorie),
 * échéance d'origine (occurrence la plus proche de la date), recherche de la
 * `pending` de la même occurrence. N'écrit rien : l'appelant écrit la
 * transaction et la suppression ensemble (`saveRemovingPending` ou la bascule).
 */
@Injectable()
export class RecurringAttachmentService {
  constructor(
    private readonly recurrings: RecurringTransactionRepository,
    private readonly periods: PeriodRepository,
    private readonly categories: CategoryRepository,
    private readonly transactions: TransactionRepository,
  ) {}

  /**
   * La récurrente doit être du compte et de la même catégorie que la
   * transaction (égalité stricte, absence = absence) : 400 sinon.
   */
  async ensureAttachable(
    accountId: string,
    recurringId: string,
    categoryId: string | null,
  ): Promise<RecurringTransaction> {
    const recurring = await this.recurrings.findById(recurringId);
    if (!recurring || recurring.accountId !== accountId) {
      throw new DomainValidationError(
        'Recurring transaction does not belong to this account',
      );
    }
    if (recurring.categoryId !== categoryId) {
      throw new DomainValidationError(
        'Recurring transaction category must match the transaction category',
      );
    }
    return recurring;
  }

  /** CA6 : la catégorie d'une transaction rattachée ne peut changer que si elle est détachée. */
  async ensureCategoryStillMatches(
    accountId: string,
    recurringId: string,
    categoryId: string | null,
  ): Promise<void> {
    const recurring = await this.recurrings.findById(recurringId);
    // Récurrente supprimée depuis : le lien est orphelin, rien à protéger.
    if (!recurring || recurring.accountId !== accountId) return;
    if (recurring.categoryId !== categoryId) {
      throw new DomainValidationError(
        'Recurring transaction category must match the transaction category',
      );
    }
  }

  async attach(input: {
    accountId: string;
    recurringId: string;
    categoryId: string | null;
    date: Date;
    /** Absent à la création. */
    transactionId?: string;
    metadata: Record<string, any>;
  }): Promise<AttachResult> {
    const recurring = await this.ensureAttachable(
      input.accountId,
      input.recurringId,
      input.categoryId,
    );
    const dueDate = nearestOccurrence(recurring.dayOfMonth, input.date);
    const metadata = {
      ...input.metadata,
      recurringId: recurring.id,
      ...dueDateMetadata(dueDate),
    };

    const active = (await this.periods.findAllByAccount(input.accountId)).find(
      (p) => p.isActive,
    );
    if (!active) return { metadata, removePendingIds: [] };

    const categories = await this.categories.findAllByAccount(input.accountId);
    const candidates = await this.transactions.findAllByAccountUnpaginated(
      input.accountId,
      { pending: true, startDate: active.startDate },
    );
    const removePendingIds = pendingIdsOfOccurrence(
      candidates.map((t) => ({
        id: t.id,
        date: t.date,
        pending: t.pending,
        reconciled: t.reconciled,
        categoryId: t.categoryId,
        metadata: t.metadata,
      })),
      {
        recurringId: recurring.id,
        dueDate,
        txId: input.transactionId ?? '',
      },
      toWindowPeriod(active, categories),
    );
    return { metadata, removePendingIds };
  }

  /** Détache : retire le lien et l'échéance, garde le reste de `metadata`. */
  detach(metadata: Record<string, any>): Record<string, any> {
    return Object.fromEntries(
      Object.entries(metadata).filter(
        ([key]) => key !== 'recurringId' && key !== 'dueDate',
      ),
    );
  }
}
