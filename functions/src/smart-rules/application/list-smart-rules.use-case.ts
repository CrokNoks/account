import { Injectable } from '@nestjs/common';
import { SmartRule } from '../domain/smart-rule.entity';
import { SmartRuleRepository } from '../domain/smart-rule.repository.interface';

export interface ListSmartRulesCommand {
  accountId: string;
}

@Injectable()
export class ListSmartRulesUseCase {
  constructor(private readonly repository: SmartRuleRepository) {}

  async execute(command: ListSmartRulesCommand): Promise<SmartRule[]> {
    return this.repository.findAllByAccount(command.accountId);
  }
}
