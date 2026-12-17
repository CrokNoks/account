import { Logger } from '@nestjs/common';
import { NotFoundError } from '../../shared/domain/errors';
import { Period } from '../domain/period.entity';
import { PeriodRepository } from '../domain/period.repository.interface';
import { DeletePeriodUseCase } from './delete-period.use-case';

describe('DeletePeriodUseCase', () => {
  const ACC = 'acc-1';
  const result = {
    removedPending: 4,
    keptTransactions: 5,
    reopenedPeriodId: 'p-old',
    origin: 'trigger' as const,
  };

  let period: Period;
  let repo: {
    findById: jest.Mock;
    delete: jest.Mock;
    previewDelete: jest.Mock;
  };
  let useCase: DeletePeriodUseCase;
  let log: jest.SpyInstance;

  beforeEach(() => {
    period = Period.create({
      id: 'p-new',
      accountId: ACC,
      startDate: new Date('2026-11-25'),
      endDate: new Date('2026-12-24'),
      isActive: true,
    });
    repo = {
      findById: jest.fn().mockResolvedValue(period),
      delete: jest.fn().mockResolvedValue(result),
      previewDelete: jest.fn(),
    };
    useCase = new DeletePeriodUseCase(repo as unknown as PeriodRepository);
    log = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
  });
  afterEach(() => log.mockRestore());

  it('deletes through the repository', async () => {
    await useCase.execute({ accountId: ACC, periodId: 'p-new' });

    expect(repo.delete).toHaveBeenCalledWith('p-new');
  });

  it.each([
    ['of another account', 'acc-2', true],
    ['unknown', ACC, false],
  ])(
    'refuses a period %s (404) and deletes nothing',
    async (_label, accountId, exists) => {
      if (!exists) repo.findById.mockResolvedValue(null);
      await expect(
        useCase.execute({ accountId, periodId: 'p-new' }),
      ).rejects.toBeInstanceOf(NotFoundError);
      expect(repo.delete).not.toHaveBeenCalled();
    },
  );

  it('previews through the repository after the ownership check, without writing', async () => {
    const plan = {
      removedPending: 4,
      keptTransactions: 5,
      reopen: {
        periodId: 'p-old',
        startDate: '2026-10-25',
        endDate: '2026-11-30',
      },
      origin: 'trigger' as const,
    };
    repo.previewDelete.mockResolvedValue(plan);

    expect(await useCase.preview({ accountId: ACC, periodId: 'p-new' })).toBe(
      plan,
    );
    expect(repo.delete).not.toHaveBeenCalled();

    await expect(
      useCase.preview({ accountId: 'acc-2', periodId: 'p-new' }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});
