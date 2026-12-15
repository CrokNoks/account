import { Injectable } from '@nestjs/common';
import { ensureBelongsToAccount } from '../../shared/domain/account-ownership';
import {
  Period,
  ensureCanBeActivated,
  ensureStartCanMove,
} from '../domain/period.entity';
import { PeriodRepository } from '../domain/period.repository.interface';

export interface UpdatePeriodCommand {
  /** Paramètres de route : jamais lus dans le corps de la requête. */
  accountId: string;
  periodId: string;
  /** Champs du corps ; absent (undefined) = valeur existante conservée. */
  changes: {
    startDate?: Date;
    endDate?: Date;
    isActive?: boolean;
  };
}

@Injectable()
export class UpdatePeriodUseCase {
  constructor(private readonly periodRepository: PeriodRepository) {}

  /**
   * Ordre voulu : 404 (période absente ou d'un autre compte) avant toute lecture des
   * autres périodes ; contrôles de dates seulement si on active ou si le début bouge,
   * sur les dates résultantes ; écriture après les deux contrôles.
   */
  async execute(command: UpdatePeriodCommand): Promise<Period> {
    const { accountId, periodId, changes } = command;
    const existing = ensureBelongsToAccount(
      await this.periodRepository.findById(periodId),
      accountId,
      'Period',
    );

    const updated = new Period({
      id: existing.id,
      accountId: existing.accountId,
      startDate: changes.startDate ?? existing.startDate,
      endDate: changes.endDate ?? existing.endDate,
      estimatedEndDate: existing.estimatedEndDate,
      isActive: changes.isActive ?? existing.isActive,
      createdAt: existing.createdAt,
      updatedAt: new Date(),
    });

    const startMoved =
      updated.startDate.getTime() !== existing.startDate.getTime();
    const activating = updated.isActive && !existing.isActive;
    if (activating || startMoved) {
      const accountPeriods =
        await this.periodRepository.findAllByAccount(accountId);
      ensureCanBeActivated(existing, updated, accountPeriods);
      ensureStartCanMove(existing, updated, accountPeriods);
    }

    await this.periodRepository.save(updated);
    return updated;
  }
}
