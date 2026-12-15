import { Injectable } from '@nestjs/common';
import { AccountReferencesService } from '../../account-references/application/account-references.service';
import { SmartRule } from '../domain/smart-rule.entity';
import { SmartRuleRepository } from '../domain/smart-rule.repository.interface';

export interface CreateSmartRuleCommand {
  /** Paramètre de route : jamais lu dans le corps de la requête. */
  accountId: string;
  pattern: string;
  categoryId?: string | null;
  tagIds?: string[];
  priority?: number;
}

@Injectable()
export class CreateSmartRuleUseCase {
  constructor(
    private readonly repository: SmartRuleRepository,
    private readonly references: AccountReferencesService,
  ) {}

  async execute(command: CreateSmartRuleCommand): Promise<SmartRule> {
    await this.references.ensureReferences(command.accountId, {
      categoryId: command.categoryId,
      tagIds: command.tagIds,
    });

    const rule = SmartRule.create({
      accountId: command.accountId,
      pattern: command.pattern,
      categoryId: command.categoryId || null,
      tagIds: command.tagIds || [],
      priority: command.priority || 0,
    });

    await this.repository.save(rule);
    return rule;
  }
}
