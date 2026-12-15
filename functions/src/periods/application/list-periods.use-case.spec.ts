import { Period } from '../domain/period.entity';
import { PeriodRepository } from '../domain/period.repository.interface';
import { ListPeriodsUseCase } from './list-periods.use-case';

describe('ListPeriodsUseCase', () => {
  it('returns the periods of the account as the repository gives them', async () => {
    const periods = [
      Period.create({
        id: 'p1',
        accountId: 'acc-1',
        startDate: new Date('2026-01-01'),
        endDate: null,
        isActive: true,
      }),
    ];
    const repo = { findAllByAccount: jest.fn().mockResolvedValue(periods) };
    const useCase = new ListPeriodsUseCase(repo as unknown as PeriodRepository);

    await expect(useCase.execute({ accountId: 'acc-1' })).resolves.toBe(
      periods,
    );
    expect(repo.findAllByAccount).toHaveBeenCalledWith('acc-1');
  });
});
