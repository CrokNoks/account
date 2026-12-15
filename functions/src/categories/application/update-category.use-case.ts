import { Injectable } from '@nestjs/common';
import { ensureBelongsToAccount } from '../../shared/domain/account-ownership';
import { CategoryRepository } from '../domain/category.repository.interface';
import { Category, CategoryType } from '../domain/category.entity';

export interface UpdateCategoryCommand {
  accountId: string;
  id: string;
  name?: string;
  /** `null` retire la valeur, absent la laisse inchangée. */
  description?: string | null;
  color?: string;
  type?: CategoryType;
  isPeriodTrigger?: boolean;
}

@Injectable()
export class UpdateCategoryUseCase {
  constructor(private readonly categoryRepository: CategoryRepository) {}

  async execute(command: UpdateCategoryCommand): Promise<Category> {
    // Une catégorie globale (accountId null) n'appartient à aucun compte :
    // elle n'est pas modifiable depuis un compte (404).
    const existing = ensureBelongsToAccount(
      await this.categoryRepository.findById(command.id),
      command.accountId,
      'Category',
    );

    // Le réglage d'abord (le plus susceptible d'être refusé), seul, atomique
    // côté base : retire la marque de l'ancienne catégorie du compte.
    // Appelé seulement si la valeur change : renommer ne dépend pas de la migration.
    if (
      command.isPeriodTrigger !== undefined &&
      command.isPeriodTrigger !== existing.isPeriodTrigger
    ) {
      await this.categoryRepository.setPeriodTrigger(
        command.id,
        command.isPeriodTrigger,
      );
    }

    const updated = new Category({
      id: existing.id,
      name: command.name ?? existing.name,
      description:
        command.description === undefined
          ? existing.description
          : command.description,
      color: command.color ?? existing.color,
      type: command.type ?? existing.type,
      accountId: existing.accountId,
      isPeriodTrigger: command.isPeriodTrigger ?? existing.isPeriodTrigger,
      createdAt: existing.createdAt,
      updatedAt: new Date(),
    });

    await this.categoryRepository.save(updated);
    return updated;
  }
}
