import { Injectable } from '@nestjs/common';
import { TransactionRepository } from '../domain/transaction.repository.interface';
import { Transaction } from '../domain/transaction.entity';
import { isLeavingPending, resolvePending } from '../domain/pending-rule';
import { ensureBelongsToAccount } from '../../shared/domain/account-ownership';
import { AccountReferencesService } from '../../shared/application/account-references.service';
import {
  ApplyPeriodSwitchService,
  PeriodSwitchInfo,
} from '../../periods/application/apply-period-switch.service';
import { UpdateTransferUseCase } from './update-transfer.use-case';

export interface UpdateTransactionCommand {
  accountId: string;
  id: string;
  userId: string;
  // Champs fournis seulement : `undefined` = inchangé, `null` = effacé (là où permis).
  categoryId?: string | null;
  date?: Date;
  description?: string;
  amount?: bigint;
  reconciled?: boolean;
  pending?: boolean;
  notes?: string | null;
  metadata?: Record<string, any>;
  tagIds?: string[];
}

export interface UpdateTransactionResult {
  transaction: Transaction;
  /** Bascule de période déclenchée par cette modification (null : aucune). */
  periodSwitch: PeriodSwitchInfo | null;
}

/**
 * Modification simple d'une transaction. Ordre des contrôles (à ne pas changer) :
 * lecture + appartenance au compte (404), références (400), règle du pending
 * (400), puis virement, puis bascule/enregistrement. Le refus des `null`
 * interdits (400) a lieu avant, dans le contrôleur, qui lit le corps tel que reçu.
 */
@Injectable()
export class UpdateTransactionUseCase {
  constructor(
    private readonly transactionRepository: TransactionRepository,
    private readonly references: AccountReferencesService,
    private readonly periodSwitch: ApplyPeriodSwitchService,
    private readonly updateTransferUseCase: UpdateTransferUseCase,
  ) {}

  async execute(
    command: UpdateTransactionCommand,
  ): Promise<UpdateTransactionResult> {
    const { accountId, id, userId, date, amount, ...fields } = command;

    const existing = ensureBelongsToAccount(
      await this.transactionRepository.findById(id),
      accountId,
      'Transaction',
    );

    // Seules les références réellement fournies sont vérifiées.
    await this.references.ensureReferences(accountId, {
      categoryId: fields.categoryId,
      tagIds: fields.tagIds,
    });

    // Pointer sort de l'attente (règle partagée avec la modification en lot)
    const pending = resolvePending(
      fields.reconciled,
      fields.pending,
      existing.pending,
      existing.reconciled,
    );

    // On ne garde que les champs réellement fournis.
    const provided = Object.fromEntries(
      Object.entries(fields).filter(([, value]) => value !== undefined),
    );

    const updated = new Transaction({
      ...existing,
      ...provided,
      pending,
      date: date ?? existing.date,
      amount: amount ?? existing.amount,
      updatedAt: new Date(),
    });

    // Un côté de virement : montant et date suivent l'autre côté (règle dans
    // UpdateTransferUseCase), jamais de bascule de période.
    if (existing.metadata?.transferId) {
      const stored = await this.updateTransferUseCase.execute({
        userId,
        existing,
        updated,
      });
      return { transaction: stored, periodSwitch: null };
    }

    // Sortir du pending une paie : date du jour et bascule de période éventuelle
    // (écriture atomique) ; sinon enregistrement comme avant.
    const leaving = isLeavingPending(existing.pending, updated.pending);
    const switched = await this.periodSwitch.process({
      accountId,
      mode: 'update',
      transactions: [updated],
      leavingPendingIds: new Set(leaving ? [updated.id] : []),
    });
    if (switched.written) {
      return {
        transaction: switched.transactions[0],
        periodSwitch: switched.periodSwitch,
      };
    }
    return {
      transaction: await this.transactionRepository.save(
        switched.transactions[0],
      ),
      periodSwitch: null,
    };
  }
}
