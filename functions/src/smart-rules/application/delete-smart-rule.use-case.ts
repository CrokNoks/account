import { Injectable } from '@nestjs/common';
import { ensureBelongsToAccount } from '../../shared/domain/account-ownership';
import { SmartRuleRepository } from '../domain/smart-rule.repository.interface';

export interface DeleteSmartRuleCommand {
  accountId: string;
  ruleId: string;
}

@Injectable()
export class DeleteSmartRuleUseCase {
  constructor(private readonly repository: SmartRuleRepository) {}

  async execute(command: DeleteSmartRuleCommand): Promise<void> {
    ensureBelongsToAccount(
      await this.repository.findById(command.ruleId),
      command.accountId,
      'Smart rule',
    );
    await this.repository.delete(command.ruleId);
  }
}
