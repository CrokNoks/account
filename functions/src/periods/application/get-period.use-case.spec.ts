import { NotFoundError } from '../../shared/domain/errors';
import { Period } from '../domain/period.entity';
import { PeriodRepository } from '../domain/period.repository.interface';
import { GetPeriodUseCase } from './get-period.use-case';

describe('GetPeriodUseCase', () => {
  let period: Period;
  let repo: { findById: jest.Mock };
  let useCase: GetPeriodUseCase;

  beforeEach(() => {
    period = Period.create({
      id: 'p1',
      accountId: 'acc-1',
      startDate: new Date('2026-01-01'),
      endDate: null,
      isActive: true,
    });
    repo = { findById: jest.fn().mockResolvedValue(period) };
    useCase = new GetPeriodUseCase(repo as unknown as PeriodRepository);
  });

  it('returns the period of the account', async () => {
    await expect(
      useCase.execute({ accountId: 'acc-1', periodId: 'p1' }),
    ).resolves.toBe(period);
  });

  it('answers 404 for an unknown period', async () => {
    repo.findById.mockResolvedValue(null);
    await expect(
      useCase.execute({ accountId: 'acc-1', periodId: 'p1' }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('answers the same 404 for a period of another account', async () => {
    await expect(
      useCase.execute({ accountId: 'acc-2', periodId: 'p1' }),
    ).rejects.toThrow('Period not found');
  });
});
