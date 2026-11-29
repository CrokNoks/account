import { MatchSmartRulesUseCase } from './match-smart-rules.use-case';
import { SmartRule } from '../domain/smart-rule.entity';
import type { SmartRuleRepository } from '../domain/smart-rule.repository.interface';

describe('MatchSmartRulesUseCase', () => {
  let repository: jest.Mocked<SmartRuleRepository>;
  let useCase: MatchSmartRulesUseCase;

  const rule = (
    pattern: string,
    priority: number,
    categoryId: string,
    tagIds: string[] = [],
  ) =>
    SmartRule.create({
      accountId: 'acc-1',
      pattern,
      priority,
      categoryId,
      tagIds,
    });

  beforeEach(() => {
    repository = {
      findAllByAccount: jest.fn(),
      findById: jest.fn(),
      save: jest.fn(),
      delete: jest.fn(),
    };
    useCase = new MatchSmartRulesUseCase(repository);
  });

  it('returns the category and tags of the matching rule', async () => {
    repository.findAllByAccount.mockResolvedValue([
      rule('netflix', 0, 'cat-loisirs', ['tag-abo']),
    ]);

    const result = await useCase.execute('acc-1', 'PRLV NETFLIX.COM');

    expect(repository.findAllByAccount).toHaveBeenCalledWith('acc-1');
    expect(result).toEqual({ categoryId: 'cat-loisirs', tagIds: ['tag-abo'] });
  });

  it('applies the highest priority rule when several match', async () => {
    repository.findAllByAccount.mockResolvedValue([
      rule('carrefour', 1, 'cat-courses'),
      rule('carrefour essence', 10, 'cat-carburant'),
    ]);

    const result = await useCase.execute('acc-1', 'CB CARREFOUR ESSENCE');

    expect(result.categoryId).toBe('cat-carburant');
  });

  it('returns an empty match when no rule matches', async () => {
    repository.findAllByAccount.mockResolvedValue([
      rule('netflix', 0, 'cat-1'),
    ]);

    const result = await useCase.execute('acc-1', 'BOULANGERIE');

    expect(result).toEqual({ categoryId: null, tagIds: [] });
  });

  it('returns an empty match when the account has no rules', async () => {
    repository.findAllByAccount.mockResolvedValue([]);

    expect(await useCase.execute('acc-1', 'anything')).toEqual({
      categoryId: null,
      tagIds: [],
    });
  });

  describe('executeMany', () => {
    it('CA1 — reads the account rules once for N descriptions, same result per line', async () => {
      repository.findAllByAccount.mockResolvedValue([
        rule('carrefour', 1, 'cat-courses'),
        rule('carrefour essence', 10, 'cat-carburant', ['tag-auto']),
      ]);

      const result = await useCase.executeMany('acc-1', [
        'CB CARREFOUR ESSENCE',
        'CB CARREFOUR',
        'SNCF',
      ]);

      expect(repository.findAllByAccount).toHaveBeenCalledTimes(1);
      expect(result).toEqual([
        { categoryId: 'cat-carburant', tagIds: ['tag-auto'] },
        { categoryId: 'cat-courses', tagIds: [] },
        { categoryId: null, tagIds: [] },
      ]);
    });

    it('does not read the rules for an empty list', async () => {
      expect(await useCase.executeMany('acc-1', [])).toEqual([]);
      expect(repository.findAllByAccount).not.toHaveBeenCalled();
    });

    it('returns no match for every line of an account without rules', async () => {
      repository.findAllByAccount.mockResolvedValue([]);

      expect(await useCase.executeMany('acc-1', ['a b c', 'd e f'])).toEqual([
        { categoryId: null, tagIds: [] },
        { categoryId: null, tagIds: [] },
      ]);
      expect(repository.findAllByAccount).toHaveBeenCalledTimes(1);
    });
  });
});
