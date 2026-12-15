import { NotFoundError } from '../../shared/domain/errors';
import { UpdateCategoryUseCase } from './update-category.use-case';
import { CategoryRepository } from '../domain/category.repository.interface';
import { Category, CategoryType } from '../domain/category.entity';

describe('UpdateCategoryUseCase', () => {
  let repo: {
    findById: jest.Mock;
    save: jest.Mock;
    setPeriodTrigger: jest.Mock;
  };
  let calls: string[];
  let useCase: UpdateCategoryUseCase;
  const createdAt = new Date('2026-01-01T00:00:00Z');

  const existing = (
    over: Partial<ConstructorParameters<typeof Category>[0]> = {},
  ) =>
    new Category({
      id: 'cat-1',
      name: 'Food',
      description: 'Courses',
      color: '#e74c3c',
      type: CategoryType.EXPENSE,
      accountId: 'acc-1',
      isPeriodTrigger: false,
      createdAt,
      updatedAt: createdAt,
      ...over,
    });

  beforeEach(() => {
    calls = [];
    repo = {
      findById: jest.fn().mockResolvedValue(existing()),
      save: jest.fn().mockImplementation(() => {
        calls.push('save');
        return Promise.resolve();
      }),
      setPeriodTrigger: jest.fn().mockImplementation(() => {
        calls.push('setPeriodTrigger');
        return Promise.resolve();
      }),
    };
    useCase = new UpdateCategoryUseCase(repo as unknown as CategoryRepository);
  });

  const run = (changes: Record<string, unknown> = {}) =>
    useCase.execute({ accountId: 'acc-1', id: 'cat-1', ...changes });

  it('merges the given fields and keeps the others', async () => {
    const result = await run({ name: 'Courses', color: '#000000' });

    expect(result.name).toBe('Courses');
    expect(result.color).toBe('#000000');
    expect(result.type).toBe(CategoryType.EXPENSE);
    expect(result.description).toBe('Courses');
    expect(result.accountId).toBe('acc-1');
    expect(result.createdAt).toBe(createdAt);
    expect(result.updatedAt.getTime()).toBeGreaterThan(createdAt.getTime());
    expect(repo.save).toHaveBeenCalledWith(result);
  });

  it('removes the description with null, keeps it when absent', async () => {
    expect((await run({ description: null })).description).toBeNull();
    expect((await run({})).description).toBe('Courses');
  });

  it('sets the period trigger before saving, only when the value changes', async () => {
    const result = await run({ isPeriodTrigger: true });

    expect(repo.setPeriodTrigger).toHaveBeenCalledWith('cat-1', true);
    expect(calls).toEqual(['setPeriodTrigger', 'save']);
    expect(result.isPeriodTrigger).toBe(true);
  });

  it('does not call setPeriodTrigger when the value is unchanged or absent', async () => {
    await run({ isPeriodTrigger: false, name: 'X' });
    await run({ name: 'Y' });

    expect(repo.setPeriodTrigger).not.toHaveBeenCalled();
    expect(repo.save).toHaveBeenCalledTimes(2);
  });

  it('answers 404 for a category of another account, without writing', async () => {
    repo.findById.mockResolvedValue(existing({ accountId: 'acc-2' }));

    await expect(run({ name: 'X' })).rejects.toThrow(NotFoundError);
    expect(repo.setPeriodTrigger).not.toHaveBeenCalled();
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('answers 404 for a global category and for an unknown one', async () => {
    repo.findById.mockResolvedValue(existing({ accountId: null }));
    await expect(run({ isPeriodTrigger: true })).rejects.toThrow(NotFoundError);

    repo.findById.mockResolvedValue(null);
    await expect(run({})).rejects.toThrow(NotFoundError);
    expect(repo.setPeriodTrigger).not.toHaveBeenCalled();
    expect(repo.save).not.toHaveBeenCalled();
  });
});
