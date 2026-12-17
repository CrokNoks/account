import { Category, CategoryType } from './category.entity';

describe('Category Entity', () => {
  it('should throw error if name is empty', () => {
    expect(() => {
      Category.create({
        name: '',
        color: '#2ecc71',
        type: CategoryType.EXPENSE,
      });
    }).toThrow('Category name is required');
  });

  it('should throw error if name is only whitespace', () => {
    expect(() =>
      Category.create({
        name: '   ',
        color: '#2ecc71',
        type: CategoryType.EXPENSE,
      }),
    ).toThrow('Category name is required');
  });

  it('should throw error if type is unknown', () => {
    expect(() =>
      Category.create({
        name: 'Food',
        color: '#2ecc71',
        type: 'other' as CategoryType,
      }),
    ).toThrow('Invalid category type');
  });

  it.each(['x#2ecc71', '#2ecc71x', '#2ecc7'])(
    'should throw error if color %s is not exactly #rrggbb',
    (color) => {
      expect(() =>
        Category.create({
          name: 'Food',
          color,
          type: CategoryType.EXPENSE,
        }),
      ).toThrow('Invalid color format (hex required)');
    },
  );

  it('should throw error if color is invalid hex', () => {
    expect(() => {
      Category.create({
        name: 'Food',
        color: 'invalid',
        type: CategoryType.EXPENSE,
      });
    }).toThrow('Invalid color format (hex required)');
  });

  it('is not a period trigger by default, and keeps the mark when given', () => {
    const plain = Category.create({
      name: 'Salary',
      color: '#2ecc71',
      type: CategoryType.INCOME,
    });
    const marked = Category.create({
      name: 'Salary',
      color: '#2ecc71',
      type: CategoryType.INCOME,
      isPeriodTrigger: true,
    });

    expect(plain.isPeriodTrigger).toBe(false);
    expect(marked.isPeriodTrigger).toBe(true);
  });
});
