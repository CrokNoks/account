import { Inject, Injectable } from '@nestjs/common';
import { CategoryRepository } from '../../categories/domain/category.repository.interface';
import { TagRepository } from '../../tags/domain/tag.repository.interface';
import { DomainValidationError } from '../../shared/domain/errors';

export interface AccountReferences {
  categoryId?: string | null;
  tagIds?: string[] | null;
}

/**
 * Règle unique : une catégorie ou une étiquette
 * référencée par un élément d'un compte doit appartenir à CE compte (400 sinon,
 * avant toute écriture). Une catégorie globale (sans compte) est refusée : la
 * base ne l'expose à personne (RLS `has_account_access(account_id)`), le front
 * ne charge que les catégories d'un compte.
 */
@Injectable()
export class AccountReferencesService {
  constructor(
    @Inject(CategoryRepository)
    private readonly categories: CategoryRepository,
    @Inject(TagRepository)
    private readonly tags: TagRepository,
  ) {}

  async ensureCategories(
    accountId: string,
    categoryIds: Array<string | null | undefined>,
  ): Promise<void> {
    const ids = [...new Set(categoryIds)].filter((id): id is string => !!id);
    if (ids.length === 0) return;

    // Une lecture groupée : tout id absent de la réponse est inconnu (ou invisible).
    const found = new Map(
      (await this.categories.findByIds(ids)).map((c) => [c.id, c]),
    );
    for (const id of ids) {
      if (found.get(id)?.accountId !== accountId) {
        throw new DomainValidationError(
          'Category does not belong to this account',
        );
      }
    }
  }

  async ensureTags(
    accountId: string,
    tagIds: string[] | null | undefined,
  ): Promise<void> {
    const ids = [...new Set(tagIds ?? [])];
    if (ids.length === 0) return;

    const found = new Map(
      (await this.tags.findByIds(ids)).map((t) => [t.id, t]),
    );
    for (const id of ids) {
      if (found.get(id)?.accountId !== accountId) {
        throw new DomainValidationError('Tag does not belong to this account');
      }
    }
  }

  async ensureReferences(
    accountId: string,
    refs: AccountReferences,
  ): Promise<void> {
    await this.ensureAll(accountId, [refs]);
  }

  /**
   * Plusieurs éléments à la fois (import) : une lecture pour toutes les
   * catégories, une pour toutes les étiquettes ; catégories d'abord. Un seul
   * élément hors compte fait échouer le tout.
   */
  async ensureAll(accountId: string, refs: AccountReferences[]): Promise<void> {
    await this.ensureCategories(
      accountId,
      refs.map((r) => r.categoryId),
    );
    await this.ensureTags(
      accountId,
      refs.flatMap((r) => r.tagIds ?? []),
    );
  }
}
