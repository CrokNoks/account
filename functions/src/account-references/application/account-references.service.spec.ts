import { AccountReferencesService } from './account-references.service';
import { CategoryRepository } from '../../categories/domain/category.repository.interface';
import { TagRepository } from '../../tags/domain/tag.repository.interface';
import { DomainValidationError } from '../../shared/domain/errors';

describe('AccountReferencesService', () => {
  let categories: { findByIds: jest.Mock; findById: jest.Mock };
  let tags: { findByIds: jest.Mock; findById: jest.Mock };
  let service: AccountReferencesService;

  const owned = (id: string, accountId = 'acc-1') => ({ id, accountId });

  beforeEach(() => {
    categories = {
      findByIds: jest.fn((ids: string[]) =>
        Promise.resolve(
          ids
            .filter((id) => id !== 'cat-unknown')
            .map((id) =>
              id === 'cat-foreign' ? owned(id, 'acc-2') : owned(id),
            ),
        ),
      ),
      findById: jest.fn(),
    };
    tags = {
      findByIds: jest.fn((ids: string[]) =>
        Promise.resolve(
          ids
            .filter((id) => id !== 'tag-unknown')
            .map((id) =>
              id === 'tag-foreign' ? owned(id, 'acc-2') : owned(id),
            ),
        ),
      ),
      findById: jest.fn(),
    };
    service = new AccountReferencesService(
      categories as unknown as CategoryRepository,
      tags as unknown as TagRepository,
    );
  });

  it('CA4 — one read for M categories and one for P tags, duplicates read once', async () => {
    await service.ensureAll('acc-1', [
      { categoryId: 'c1', tagIds: ['t1', 't2'] },
      { categoryId: 'c2', tagIds: ['t2', 't3'] },
      { categoryId: 'c1', tagIds: null },
      { categoryId: null },
    ]);

    expect(categories.findByIds).toHaveBeenCalledTimes(1);
    expect(categories.findByIds).toHaveBeenCalledWith(['c1', 'c2']);
    expect(tags.findByIds).toHaveBeenCalledTimes(1);
    expect(tags.findByIds).toHaveBeenCalledWith(['t1', 't2', 't3']);
    expect(categories.findById).not.toHaveBeenCalled();
    expect(tags.findById).not.toHaveBeenCalled();
  });

  it('reads nothing when there is nothing to check', async () => {
    await service.ensureAll('acc-1', [
      { categoryId: null },
      { tagIds: [] },
      {},
    ]);
    await service.ensureCategories('acc-1', [undefined, null]);

    expect(categories.findByIds).not.toHaveBeenCalled();
    expect(tags.findByIds).not.toHaveBeenCalled();
  });

  it.each(['cat-unknown', 'cat-foreign'])(
    'refuses the whole request when category %s is unknown or in another account',
    async (id) => {
      await expect(
        service.ensureAll('acc-1', [{ categoryId: 'c1' }, { categoryId: id }]),
      ).rejects.toThrow(
        new DomainValidationError('Category does not belong to this account'),
      );
    },
  );

  it.each(['tag-unknown', 'tag-foreign'])(
    'refuses the whole request when tag %s is unknown or in another account',
    async (id) => {
      await expect(
        service.ensureAll('acc-1', [
          { tagIds: ['t1'] },
          { tagIds: ['t2', id] },
        ]),
      ).rejects.toThrow(
        new DomainValidationError('Tag does not belong to this account'),
      );
    },
  );

  it('refuses a global category (no account)', async () => {
    categories.findByIds.mockResolvedValue([
      { id: 'cat-global', accountId: null },
    ]);

    await expect(
      service.ensureCategories('acc-1', ['cat-global']),
    ).rejects.toBeInstanceOf(DomainValidationError);
  });

  it('CA5 — checks categories before tags: a bad category wins over a bad tag', async () => {
    await expect(
      service.ensureReferences('acc-1', {
        categoryId: 'cat-foreign',
        tagIds: ['tag-foreign'],
      }),
    ).rejects.toThrow('Category does not belong to this account');
    expect(tags.findByIds).not.toHaveBeenCalled();
  });
});
