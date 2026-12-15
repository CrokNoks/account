import {
  CategoriesController,
  UpdateCategoryDto,
} from './categories.controller';
import { UpdateCategoryUseCase } from '../application/update-category.use-case';
import { GetCategoriesUseCase } from '../application/get-categories.use-case';
import { CreateCategoryUseCase } from '../application/create-category.use-case';
import { Category, CategoryType } from '../domain/category.entity';

describe('CategoriesController.update', () => {
  it('takes accountId and id from the route, never from the body', async () => {
    const category = Category.create({
      name: 'X',
      color: '#112233',
      type: CategoryType.EXPENSE,
      accountId: 'route-account',
    });
    const execute = jest.fn().mockResolvedValue(category);
    const controller = new CategoriesController(
      {} as GetCategoriesUseCase,
      {} as CreateCategoryUseCase,
      { execute } as unknown as UpdateCategoryUseCase,
    );
    const dto = {
      name: 'X',
      accountId: 'body-account',
      id: 'body-id',
    } as unknown as UpdateCategoryDto;

    await controller.update('route-account', 'route-id', dto);

    expect(execute).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId: 'route-account',
        id: 'route-id',
        name: 'X',
      }),
    );
  });
});
