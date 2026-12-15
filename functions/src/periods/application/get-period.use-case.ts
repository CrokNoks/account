import { Injectable } from '@nestjs/common';
import { ensureBelongsToAccount } from '../../shared/domain/account-ownership';
import { Period } from '../domain/period.entity';
import { PeriodRepository } from '../domain/period.repository.interface';

export interface GetPeriodCommand {
  accountId: string;
  periodId: string;
}

@Injectable()
export class GetPeriodUseCase {
  constructor(private readonly periodRepository: PeriodRepository) {}

  /** Période du compte, sinon 404 (inconnue ou d'un autre compte : même erreur). */
  async execute(command: GetPeriodCommand): Promise<Period> {
    return ensureBelongsToAccount(
      await this.periodRepository.findById(command.periodId),
      command.accountId,
      'Period',
    );
  }
}
