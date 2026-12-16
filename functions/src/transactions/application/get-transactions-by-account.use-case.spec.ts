import { Test, TestingModule } from '@nestjs/testing';
import { GetTransactionsByAccountUseCase } from './get-transactions-by-account.use-case';
import { TransactionRepository } from '../domain/transaction.repository.interface';
import { Transaction } from '../domain/transaction.entity';
import { PeriodRepository } from '../../periods/domain/period.repository.interface';
import { CategoryRepository } from '../../categories/domain/category.repository.interface';
import { NotFoundError } from '../../shared/domain/errors';

describe('GetTransactionsByAccountUseCase', () => {
  let useCase: GetTransactionsByAccountUseCase;
  let repository: jest.Mocked<TransactionRepository>;
  let periods: { findById: jest.Mock };
  let categories: { findAllByAccount: jest.Mock };

  let mockTransactions: Transaction[];
  let mockPaginatedResult: {
    data: Transaction[];
    meta: { total: number; page: number; limit: number; totalPages: number };
  };

  beforeEach(async () => {
    mockTransactions = [
      Transaction.create({
        accountId: 'acc-1',
        categoryId: 'cat-1',
        date: new Date(),
        description: 'T1',
        amount: BigInt(-1000),
        reconciled: false,
        pending: false,
        metadata: {},
      }),
    ];

    mockPaginatedResult = {
      data: mockTransactions,
      meta: {
        total: 1,
        page: 1,
        limit: 1000,
        totalPages: 1,
      },
    };
    periods = { findById: jest.fn() };
    categories = { findAllByAccount: jest.fn().mockResolvedValue([]) };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        GetTransactionsByAccountUseCase,
        { provide: PeriodRepository, useValue: periods },
        { provide: CategoryRepository, useValue: categories },
        {
          provide: TransactionRepository,
          useValue: {
            findAllByAccount: jest.fn().mockResolvedValue(mockPaginatedResult),
          },
        },
      ],
    }).compile();

    useCase = module.get<GetTransactionsByAccountUseCase>(
      GetTransactionsByAccountUseCase,
    );
    repository = module.get<TransactionRepository>(
      TransactionRepository,
    ) as jest.Mocked<TransactionRepository>;
  });

  it('should return transactions for an account', async () => {
    const result = await useCase.execute('acc-1');
    expect(result).toEqual(mockPaginatedResult);
    expect(repository.findAllByAccount).toHaveBeenCalledWith(
      'acc-1',
      undefined,
    );
  });

  it('should pass options to repository', async () => {
    const options = { search: 'test' };
    await useCase.execute('acc-1', options);
    expect(repository.findAllByAccount).toHaveBeenCalledWith('acc-1', options);
  });

  describe('periodId : fenêtre de la période', () => {
    const period = {
      id: 'per-1',
      accountId: 'acc-1',
      startDate: new Date('2026-10-01T00:00:00.000Z'),
      endDate: new Date('2026-10-31T00:00:00.000Z'),
      isActive: true,
    };

    it('construit la fenêtre (catégorie déclencheuse comprise) et garde les autres filtres, dates saisies comprises', async () => {
      periods.findById.mockResolvedValue(period);
      categories.findAllByAccount.mockResolvedValue([
        { id: 'cat-1', isPeriodTrigger: false },
        { id: 'cat-paie', isPeriodTrigger: true },
      ]);
      const startDate = new Date('2026-10-05T00:00:00.000Z');
      await useCase.execute('acc-1', {
        periodId: 'per-1',
        startDate,
        search: 'x',
      });
      expect(periods.findById).toHaveBeenCalledWith('per-1');
      expect(categories.findAllByAccount).toHaveBeenCalledWith('acc-1');
      expect(repository.findAllByAccount).toHaveBeenCalledWith('acc-1', {
        startDate,
        search: 'x',
        periodWindow: {
          startDate: period.startDate,
          endDate: period.endDate,
          isActive: true,
          triggerCategoryId: 'cat-paie',
        },
      });
    });

    it("période d'un autre compte : 404, la liste n'est pas lue", async () => {
      periods.findById.mockResolvedValue({ ...period, accountId: 'acc-2' });
      await expect(
        useCase.execute('acc-1', { periodId: 'per-1' }),
      ).rejects.toBeInstanceOf(NotFoundError);
      expect(repository.findAllByAccount).not.toHaveBeenCalled();
    });

    it('période inconnue : 404', async () => {
      periods.findById.mockResolvedValue(null);
      await expect(
        useCase.execute('acc-1', { periodId: 'per-x' }),
      ).rejects.toBeInstanceOf(NotFoundError);
      expect(repository.findAllByAccount).not.toHaveBeenCalled();
    });

    it('sans periodId : ni période ni catégories lues', async () => {
      await useCase.execute('acc-1', { search: 'x' });
      expect(periods.findById).not.toHaveBeenCalled();
      expect(categories.findAllByAccount).not.toHaveBeenCalled();
    });
  });
});
