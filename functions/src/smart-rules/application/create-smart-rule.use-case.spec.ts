import { AccountReferencesService } from '../../account-references/application/account-references.service';
import { DomainValidationError } from '../../shared/domain/errors';
import { SmartRuleRepository } from '../domain/smart-rule.repository.interface';
import { CreateSmartRuleUseCase } from './create-smart-rule.use-case';

describe('CreateSmartRuleUseCase', () => {
  let repo: { save: jest.Mock };
  let refs: { ensureReferences: jest.Mock };
  let useCase: CreateSmartRuleUseCase;

  beforeEach(() => {
    repo = { save: jest.fn().mockResolvedValue(undefined) };
    refs = { ensureReferences: jest.fn().mockResolvedValue(undefined) };
    useCase = new CreateSmartRuleUseCase(
      repo as unknown as SmartRuleRepository,
      refs as unknown as AccountReferencesService,
    );
  });

  it('creates and saves a rule of the account', async () => {
    const rule = await useCase.execute({
      accountId: 'acc-1',
      pattern: 'carrefour',
      categoryId: 'cat-1',
      tagIds: ['tag-1'],
      priority: 5,
    });

    expect(rule).toMatchObject({
      accountId: 'acc-1',
      pattern: 'carrefour',
      categoryId: 'cat-1',
      tagIds: ['tag-1'],
      priority: 5,
    });
    expect(refs.ensureReferences).toHaveBeenCalledWith('acc-1', {
      categoryId: 'cat-1',
      tagIds: ['tag-1'],
    });
    expect(repo.save).toHaveBeenCalledWith(rule);
  });

  it('defaults an empty category to null, empty tags to [] and priority to 0', async () => {
    const rule = await useCase.execute({
      accountId: 'acc-1',
      pattern: 'leclerc',
    });
    expect(rule.categoryId).toBeNull();
    expect(rule.tagIds).toEqual([]);
    expect(rule.priority).toBe(0);

    const explicit = await useCase.execute({
      accountId: 'acc-1',
      pattern: 'leclerc',
      categoryId: null,
    });
    expect(explicit.categoryId).toBeNull();
  });

  it('writes nothing when a reference is refused', async () => {
    refs.ensureReferences.mockRejectedValue(
      new DomainValidationError('Category does not belong to this account'),
    );
    await expect(
      useCase.execute({
        accountId: 'acc-1',
        pattern: 'x',
        categoryId: 'cat-foreign',
      }),
    ).rejects.toBeInstanceOf(DomainValidationError);
    expect(repo.save).not.toHaveBeenCalled();
  });
});
