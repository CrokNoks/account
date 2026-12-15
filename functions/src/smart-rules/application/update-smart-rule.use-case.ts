import { Injectable } from '@nestjs/common';
import { AccountReferencesService } from '../../account-references/application/account-references.service';
import { ensureBelongsToAccount } from '../../shared/domain/account-ownership';
import { SmartRule } from '../domain/smart-rule.entity';
import { SmartRuleRepository } from '../domain/smart-rule.repository.interface';

export interface UpdateSmartRuleCommand {
  /** Paramètres de route : jamais lus dans le corps de la requête. */
  accountId: string;
  ruleId: string;
  /**
   * Champs du corps. `undefined` = inchangé ; `categoryId: null` = efface la catégorie.
   */
  changes: {
    pattern?: string;
    categoryId?: string | null;
    tagIds?: string[];
    priority?: number;
  };
}

@Injectable()
export class UpdateSmartRuleUseCase {
  constructor(
    private readonly repository: SmartRuleRepository,
    private readonly references: AccountReferencesService,
  ) {}

  async execute(command: UpdateSmartRuleCommand): Promise<SmartRule> {
    const { accountId, changes } = command;
    const rule = ensureBelongsToAccount(
      await this.repository.findById(command.ruleId),
      accountId,
      'Smart rule',
    );

    await this.references.ensureReferences(accountId, {
      categoryId: changes.categoryId,
      tagIds: changes.tagIds,
    });

    if (changes.pattern !== undefined) rule.updatePattern(changes.pattern);
    if (changes.categoryId !== undefined)
      rule.updateCategory(changes.categoryId);
    if (changes.tagIds !== undefined) rule.updateTags(changes.tagIds);
    if (changes.priority !== undefined) rule.updatePriority(changes.priority);

    await this.repository.save(rule);
    return rule;
  }
}
