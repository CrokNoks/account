import { Injectable } from '@nestjs/common';
import { TransactionRepository } from '../domain/transaction.repository.interface';
import { Transaction } from '../domain/transaction.entity';
import { isLeavingPending, resolvePending } from '../domain/pending-rule';
import { ensureBelongsToAccount } from '../../shared/domain/account-ownership';
import { AccountReferencesService } from '../../account-references/application/account-references.service';
import {
  ApplyPeriodSwitchService,
  PeriodSwitchInfo,
} from '../../periods/application/apply-period-switch.service';
import { UpdateTransferUseCase } from './update-transfer.use-case';
import { TransferWriteAccessService } from './transfer-write-access.service';
import { RecurringAttachmentService } from './recurring-attachment.service';
import { DomainValidationError } from '../../shared/domain/errors';
import { readRecurringId } from '../../shared/domain/recurring-due-date';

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
  /**
   * Trois intentions : `undefined` = ne pas toucher au rattachement, `null` = détacher,
   * identifiant = rattacher à cette récurrente (même identifiant que l'actuel : inchangé).
   */
  recurringId?: string | null;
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
    private readonly writeAccess: TransferWriteAccessService,
    private readonly attachment: RecurringAttachmentService,
  ) {}

  async execute(
    command: UpdateTransactionCommand,
  ): Promise<UpdateTransactionResult> {
    const {
      accountId,
      id,
      userId,
      date,
      amount,
      recurringId: attachIntent,
      ...fields
    } = command;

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

    const finalDate = date ?? existing.date;
    const { metadata, removePendingIds } = await this.resolveAttachment({
      accountId,
      userId,
      existing,
      intent: attachIntent,
      categoryId:
        fields.categoryId !== undefined
          ? fields.categoryId
          : existing.categoryId,
      categoryChanged: fields.categoryId !== undefined,
      date: finalDate,
      metadata: fields.metadata ?? existing.metadata ?? {},
    });

    const updated = new Transaction({
      ...existing,
      ...provided,
      ...(metadata ? { metadata } : {}),
      pending,
      date: finalDate,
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
      removePendingIds,
    });
    if (switched.written) {
      return {
        transaction: switched.transactions[0],
        periodSwitch: switched.periodSwitch,
      };
    }
    const toSave = switched.transactions[0];
    return {
      transaction:
        removePendingIds.length > 0
          ? await this.transactionRepository.saveRemovingPending(
              toSave,
              removePendingIds,
            )
          : await this.transactionRepository.save(toSave),
      periodSwitch: null,
    };
  }

  /**
   * Rattachement à une récurrente (CA1, CA5-CA8). `metadata` renvoyé seulement si le
   * rattachement change (sinon `undefined` : les champs fournis s'appliquent comme avant).
   */
  private async resolveAttachment(input: {
    accountId: string;
    userId: string;
    existing: Transaction;
    intent: string | null | undefined;
    categoryId: string | null;
    categoryChanged: boolean;
    date: Date;
    metadata: Record<string, any>;
  }): Promise<{
    metadata?: Record<string, any>;
    removePendingIds: string[];
  }> {
    const { accountId, existing, intent } = input;
    const current = readRecurringId(existing.metadata);

    // Rien demandé : lien et échéance ne bougent pas ; seule la catégorie est protégée (CA6).
    if (intent === undefined) {
      if (current && input.categoryChanged) {
        await this.attachment.ensureCategoryStillMatches(
          accountId,
          current,
          input.categoryId,
        );
      }
      return { removePendingIds: [] };
    }

    // Le choix du rattachement est une écriture : droit d'écriture explicite (403, 404).
    await this.writeAccess.ensureCanWriteTo(accountId, input.userId, {
      notFound: 'Account not found',
      forbidden: 'Write access to the account is required',
    });

    if (intent === null) {
      return current
        ? {
            metadata: this.attachment.detach(input.metadata),
            removePendingIds: [],
          }
        : { removePendingIds: [] };
    }

    if (existing.metadata?.transferId) {
      throw new DomainValidationError(
        'A transfer side cannot be attached to a recurring transaction',
      );
    }
    // Même récurrente que l'actuelle : échéance conservée, aucune facture supprimée (CA8).
    if (intent === current) {
      await this.attachment.ensureAttachable(
        accountId,
        intent,
        input.categoryId,
      );
      return { removePendingIds: [] };
    }
    return this.attachment.attach({
      accountId,
      recurringId: intent,
      categoryId: input.categoryId,
      date: input.date,
      transactionId: existing.id,
      metadata: input.metadata,
    });
  }
}
