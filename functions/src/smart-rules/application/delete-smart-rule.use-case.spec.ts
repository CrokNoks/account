import { NotFoundError } from '../../shared/domain/errors';
import { SmartRule } from '../domain/smart-rule.entity';
import { SmartRuleRepository } from '../domain/smart-rule.repository.interface';
import { DeleteSmartRuleUseCase } from './delete-smart-rule.use-case';

describe('DeleteSmartRuleUseCase', () => {
  let rule: SmartRule;
  let repo: { findById: jest.Mock; delete: jest.Mock };
  let useCase: DeleteSmartRuleUseCase;

  beforeEach(() => {
    rule = SmartRule.create({
      id: 'rule-1',
      accountId: 'acc-1',
      pattern: 'carrefour',
      categoryId: null,
      tagIds: [],
      priority: 0,
    });
    repo = {
      findById: jest.fn().mockResolvedValue(rule),
      delete: jest.fn().mockResolvedValue(undefined),
    };
    useCase = new DeleteSmartRuleUseCase(
      repo as unknown as SmartRuleRepository,
    );
  });

  it('deletes a rule of the account', async () => {
    await useCase.execute({ accountId: 'acc-1', ruleId: 'rule-1' });
    expect(repo.delete).toHaveBeenCalledWith('rule-1');
  });

  it('answers 404 without deleting for an unknown rule', async () => {
    repo.findById.mockResolvedValue(null);
    await expect(
      useCase.execute({ accountId: 'acc-1', ruleId: 'rule-1' }),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(repo.delete).not.toHaveBeenCalled();
  });

  it('answers 404 without deleting for a rule of another account', async () => {
    await expect(
      useCase.execute({ accountId: 'acc-2', ruleId: 'rule-1' }),
    ).rejects.toThrow('Smart rule not found');
    expect(repo.delete).not.toHaveBeenCalled();
  });
});
