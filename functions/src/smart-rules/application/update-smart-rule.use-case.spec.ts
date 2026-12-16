import { AccountReferencesService } from '../../account-references/application/account-references.service';
import {
  DomainValidationError,
  NotFoundError,
} from '../../shared/domain/errors';
import { SmartRule } from '../domain/smart-rule.entity';
import { SmartRuleRepository } from '../domain/smart-rule.repository.interface';
import { UpdateSmartRuleUseCase } from './update-smart-rule.use-case';

describe('UpdateSmartRuleUseCase', () => {
  const makeRule = (accountId = 'acc-1') =>
    new SmartRule({
      id: 'rule-1',
      accountId,
      pattern: 'carrefour',
      categoryId: 'cat-1',
      tagIds: ['tag-1'],
      priority: 3,
      createdAt: new Date('2026-01-01'),
      updatedAt: new Date('2026-01-01'),
    });
  let repo: { findById: jest.Mock; save: jest.Mock };
  let refs: { ensureReferences: jest.Mock };
  let useCase: UpdateSmartRuleUseCase;

  beforeEach(() => {
    repo = {
      findById: jest.fn().mockResolvedValue(makeRule()),
      save: jest.fn().mockResolvedValue(undefined),
    };
    refs = { ensureReferences: jest.fn().mockResolvedValue(undefined) };
    useCase = new UpdateSmartRuleUseCase(
      repo as unknown as SmartRuleRepository,
      refs as unknown as AccountReferencesService,
    );
  });

  it('changes only the fields that are sent', async () => {
    const rule = await useCase.execute({
      accountId: 'acc-1',
      ruleId: 'rule-1',
      changes: { priority: 9 },
    });
    expect(rule).toMatchObject({
      pattern: 'carrefour',
      categoryId: 'cat-1',
      tagIds: ['tag-1'],
      priority: 9,
    });
    expect(repo.save).toHaveBeenCalledWith(rule);
  });

  it('changes pattern, category and tags when sent', async () => {
    const rule = await useCase.execute({
      accountId: 'acc-1',
      ruleId: 'rule-1',
      changes: { pattern: 'lidl', categoryId: 'cat-2', tagIds: [] },
    });
    expect(rule).toMatchObject({
      pattern: 'lidl',
      categoryId: 'cat-2',
      tagIds: [],
      priority: 3,
    });
    expect(refs.ensureReferences).toHaveBeenCalledWith('acc-1', {
      categoryId: 'cat-2',
      tagIds: [],
    });
  });

  it('categoryId null clears the category, an absent one leaves it', async () => {
    const cleared = await useCase.execute({
      accountId: 'acc-1',
      ruleId: 'rule-1',
      changes: { categoryId: null },
    });
    expect(cleared.categoryId).toBeNull();

    repo.findById.mockResolvedValue(makeRule());
    const untouched = await useCase.execute({
      accountId: 'acc-1',
      ruleId: 'rule-1',
      changes: {},
    });
    expect(untouched.categoryId).toBe('cat-1');
  });

  it.each([
    ['unknown', () => null],
    ['of another account', () => makeRule('acc-2')],
  ])(
    'answers 404 for a rule %s before checking references, nothing written',
    async (_l, found) => {
      repo.findById.mockResolvedValue(found());
      refs.ensureReferences.mockRejectedValue(
        new DomainValidationError('refused'),
      );
      await expect(
        useCase.execute({
          accountId: 'acc-1',
          ruleId: 'rule-1',
          changes: { categoryId: 'cat-foreign' },
        }),
      ).rejects.toBeInstanceOf(NotFoundError);
      expect(refs.ensureReferences).not.toHaveBeenCalled();
      expect(repo.save).not.toHaveBeenCalled();
    },
  );

  it('writes nothing when a reference is refused', async () => {
    refs.ensureReferences.mockRejectedValue(
      new DomainValidationError('Category does not belong to this account'),
    );
    await expect(
      useCase.execute({
        accountId: 'acc-1',
        ruleId: 'rule-1',
        changes: { categoryId: 'cat-foreign' },
      }),
    ).rejects.toBeInstanceOf(DomainValidationError);
    expect(repo.save).not.toHaveBeenCalled();
  });
});
