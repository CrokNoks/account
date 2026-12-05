import { Injectable, Logger } from '@nestjs/common';
import { TransactionRepository } from '../../transactions/domain/transaction.repository.interface';
import { ensureBelongsToAccount } from '../../shared/domain/account-ownership';
import { IgnoredAnomalyRepository } from '../domain/ignored-anomaly.repository.interface';
import { anomalyKey, AnomalyType } from '../domain/anomaly-keys';

@Injectable()
export class IgnoreAnomalyUseCase {
  private readonly logger = new Logger(IgnoreAnomalyUseCase.name);

  constructor(
    private readonly transactionRepository: TransactionRepository,
    private readonly ignoredAnomalyRepository: IgnoredAnomalyRepository,
  ) {}

  async execute(
    accountId: string,
    transactionIds: string[],
    type: AnomalyType,
  ): Promise<void> {
    const ids = [...new Set(transactionIds.map((id) => id.toLowerCase()))];

    // Tout est vérifié avant la première écriture : 404 identique pour une
    // transaction inconnue et pour celle d'un autre compte.
    for (const id of ids) {
      ensureBelongsToAccount(
        await this.transactionRepository.findById(id),
        accountId,
        'Transaction',
      );
    }

    // Une seule écriture atomique : toutes les clés, ou aucune.
    await this.ignoredAnomalyRepository.addKeys(
      accountId,
      ids.map((id) => anomalyKey(type, id)),
    );

    this.logger.log(
      JSON.stringify({
        event: 'anomaly_ignored',
        type,
        accountId,
        count: ids.length,
      }),
    );
  }
}
