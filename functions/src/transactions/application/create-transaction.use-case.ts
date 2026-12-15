import { Injectable, Logger } from '@nestjs/common';
import { TransactionRepository } from '../domain/transaction.repository.interface';
import { Transaction } from '../domain/transaction.entity';
import { AccountReferencesService } from '../../account-references/application/account-references.service';
import { TransferWriteAccessService } from './transfer-write-access.service';
import { RecurringAttachmentService } from './recurring-attachment.service';
import {
  ApplyPeriodSwitchService,
  PeriodSwitchInfo,
} from '../../periods/application/apply-period-switch.service';

export interface CreateTransactionCommand {
  /** Utilisateur qui crée la transaction (droit d'écriture sur le compte). */
  userId: string;
  accountId: string;
  categoryId: string | null;
  date: Date;
  description: string;
  amount: bigint;
  reconciled?: boolean;
  pending?: boolean;
  notes?: string | null;
  metadata?: Record<string, any>;
  tagIds?: string[];
  /** Récurrente dont la transaction règle l'occurrence la plus proche de sa date (absent ou null : aucune). */
  recurringId?: string | null;
}

export interface CreateTransactionResult {
  transaction: Transaction;
  /** Bascule de période déclenchée par cette transaction (null : aucune). */
  periodSwitch: PeriodSwitchInfo | null;
}

@Injectable()
export class CreateTransactionUseCase {
  private readonly logger = new Logger(CreateTransactionUseCase.name);

  constructor(
    private readonly transactionRepository: TransactionRepository,
    private readonly references: AccountReferencesService,
    private readonly periodSwitch: ApplyPeriodSwitchService,
    private readonly writeAccess: TransferWriteAccessService,
    private readonly attachment: RecurringAttachmentService,
  ) {}

  async execute(
    command: CreateTransactionCommand,
  ): Promise<CreateTransactionResult> {
    // Droit d'écriture vérifié ici, avant toute écriture : la RLS seule ne suffit
    // pas à garantir un refus explicite (403) pour un compte en lecture seule.
    try {
      await this.writeAccess.ensureCanWriteTo(
        command.accountId,
        command.userId,
        {
          notFound: 'Account not found',
          forbidden: 'Write access to the account is required',
        },
      );
    } catch (error) {
      this.logVoiceEntry(command, 'refusal', 'account_not_writable');
      throw error;
    }
    await this.references.ensureReferences(command.accountId, command);

    // Rattachement : lien + échéance d'origine fusionnés dans `metadata`, et pending de la même
    // occurrence à supprimer dans la même écriture que la transaction.
    let metadata = command.metadata || {};
    let removePendingIds: string[] = [];
    if (command.recurringId) {
      const attached = await this.attachment.attach({
        accountId: command.accountId,
        recurringId: command.recurringId,
        categoryId: command.categoryId,
        date: command.date,
        metadata,
      });
      metadata = attached.metadata;
      removePendingIds = attached.removePendingIds;
    }

    const transaction = Transaction.create({
      accountId: command.accountId,
      categoryId: command.categoryId,
      date: command.date,
      description: command.description,
      amount: command.amount,
      notes: command.notes,
      metadata,
      reconciled: command.reconciled ?? false,
      pending: command.pending ?? false,
      tagIds: command.tagIds || [],
    });

    // Une transaction de la catégorie déclencheuse peut clore la période active
    // et en ouvrir une autre : écriture atomique faite par le service.
    const switched = await this.periodSwitch.process({
      accountId: command.accountId,
      mode: 'create',
      transactions: [transaction],
      removePendingIds,
    });
    if (switched.written) {
      this.logVoiceEntry(command, 'success');
      return {
        transaction: switched.transactions[0],
        periodSwitch: switched.periodSwitch,
      };
    }
    const saved =
      removePendingIds.length > 0
        ? await this.transactionRepository.saveRemovingPending(
            transaction,
            removePendingIds,
          )
        : await this.transactionRepository.save(transaction);
    this.logVoiceEntry(command, 'success');
    return { transaction: saved, periodSwitch: null };
  }

  /** Mesure de la saisie vocale : ni montant, ni libellé, ni nom de compte. */
  private logVoiceEntry(
    command: CreateTransactionCommand,
    result: 'success' | 'refusal',
    reason?: string,
  ): void {
    if (command.metadata?.source !== 'voice') return;
    this.logger.log({
      event: 'voice_entry',
      phase: 'creation',
      result,
      reason,
    });
  }
}
