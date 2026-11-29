import { Injectable, Inject } from '@nestjs/common';
import type { SmartRuleRepository } from '../domain/smart-rule.repository.interface';

export type RuleMatch = { categoryId: string | null; tagIds: string[] };

@Injectable()
export class MatchSmartRulesUseCase {
  constructor(
    @Inject('SmartRuleRepository')
    private readonly ruleRepository: SmartRuleRepository,
  ) {}

  async execute(accountId: string, description: string): Promise<RuleMatch> {
    const [match] = await this.executeMany(accountId, [description]);
    return match;
  }

  /**
   * Un résultat par description, dans l'ordre. Les règles du compte sont lues
   * une seule fois (et pas du tout pour une liste vide) ; priorité la plus haute d'abord.
   */
  async executeMany(
    accountId: string,
    descriptions: string[],
  ): Promise<RuleMatch[]> {
    if (descriptions.length === 0) return [];

    const rules = await this.ruleRepository.findAllByAccount(accountId);
    const sortedRules = [...rules].sort((a, b) => b.priority - a.priority);

    return descriptions.map((description) => {
      const rule = sortedRules.find((r) => r.matches(description));
      return rule
        ? { categoryId: rule.categoryId, tagIds: rule.tagIds }
        : { categoryId: null, tagIds: [] };
    });
  }
}
