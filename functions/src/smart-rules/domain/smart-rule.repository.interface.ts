import { SmartRule } from './smart-rule.entity';

export abstract class SmartRuleRepository {
  abstract findAllByAccount(accountId: string): Promise<SmartRule[]>;
  abstract findById(id: string): Promise<SmartRule | null>;
  abstract save(rule: SmartRule): Promise<void>;
  abstract delete(id: string): Promise<void>;
}
