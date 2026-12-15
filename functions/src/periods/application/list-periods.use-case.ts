import { Injectable } from '@nestjs/common';
import { Period } from '../domain/period.entity';
import { PeriodRepository } from '../domain/period.repository.interface';

export interface ListPeriodsCommand {
  accountId: string;
}

@Injectable()
export class ListPeriodsUseCase {
  constructor(private readonly periodRepository: PeriodRepository) {}

  async execute(command: ListPeriodsCommand): Promise<Period[]> {
    return this.periodRepository.findAllByAccount(command.accountId);
  }
}
