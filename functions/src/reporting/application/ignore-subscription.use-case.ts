import { Injectable, Logger } from '@nestjs/common';
import { DomainValidationError } from '../../shared/domain/errors';
import { IgnoredAnomalyRepository } from '../domain/ignored-anomaly.repository.interface';
import { subscriptionKey } from '../domain/anomaly-keys';
import { normalizeLabel } from '../domain/undeclared-subscriptions';

@Injectable()
export class IgnoreSubscriptionUseCase {
  private readonly logger = new Logger(IgnoreSubscriptionUseCase.name);

  constructor(
    private readonly ignoredAnomalyRepository: IgnoredAnomalyRepository,
  ) {}

  /** `amount` : centimes, signe indifférent (la clé porte sur la valeur absolue). */
  async execute(
    accountId: string,
    label: string,
    amount: bigint,
  ): Promise<void> {
    const normalized = normalizeLabel(label);
    if (!normalized) throw new DomainValidationError('Label is required');
    const absolute = amount < 0n ? -amount : amount;

    await this.ignoredAnomalyRepository.addKeys(accountId, [
      subscriptionKey(normalized, absolute),
    ]);

    this.logger.log(
      JSON.stringify({ event: 'subscription_ignored', accountId }),
    );
  }
}
