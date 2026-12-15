import { SmartRule } from '../domain/smart-rule.entity';
import { SmartRuleRepository } from '../domain/smart-rule.repository.interface';
import { ListSmartRulesUseCase } from './list-smart-rules.use-case';

describe('ListSmartRulesUseCase', () => {
  it('returns the rules of the account as the repository gives them', async () => {
    const rules = [
      SmartRule.create({
        accountId: 'acc-1',
        pattern: 'carrefour',
        categoryId: null,
        tagIds: [],
        priority: 1,
      }),
    ];
    const repo = { findAllByAccount: jest.fn().mockResolvedValue(rules) };
    const useCase = new ListSmartRulesUseCase(
      repo as unknown as SmartRuleRepository,
    );

    await expect(useCase.execute({ accountId: 'acc-1' })).resolves.toBe(rules);
    expect(repo.findAllByAccount).toHaveBeenCalledWith('acc-1');
  });
});
