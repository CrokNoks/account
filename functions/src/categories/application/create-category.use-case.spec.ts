import { CreateCategoryUseCase } from './create-category.use-case';
import { CategoryRepository } from '../domain/category.repository.interface';
import { CategoryType } from '../domain/category.entity';

describe('CreateCategoryUseCase', () => {
  it('crée la catégorie du compte avec les champs fournis et l’enregistre', async () => {
    const save = jest.fn().mockResolvedValue(undefined);
    const useCase = new CreateCategoryUseCase({
      save,
    } as unknown as CategoryRepository);

    const result = await useCase.execute({
      name: 'Internet',
      description: 'Box',
      color: '#3498db',
      type: CategoryType.EXPENSE,
      accountId: 'acc-1',
    });

    expect(result).toMatchObject({
      name: 'Internet',
      description: 'Box',
      color: '#3498db',
      type: CategoryType.EXPENSE,
      accountId: 'acc-1',
    });
    expect(save).toHaveBeenCalledWith(result);
  });
});
