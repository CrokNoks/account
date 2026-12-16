import {
  NotFoundError,
  PeriodAfterActiveError,
  PeriodBeforeExistingError,
  PeriodNotLatestError,
} from '../../shared/domain/errors';
import { Period } from '../domain/period.entity';
import { PeriodRepository } from '../domain/period.repository.interface';
import { UpdatePeriodUseCase } from './update-period.use-case';

const ACC = 'acc-1';
const day = (d: string) => new Date(`${d}T00:00:00.000Z`);
const old = day('2026-01-01');

const period = (
  id: string,
  start: string,
  end: string | null,
  isActive: boolean,
  accountId = ACC,
) =>
  new Period({
    id,
    accountId,
    startDate: day(start),
    endDate: end ? day(end) : null,
    estimatedEndDate: day('2026-04-15'),
    isActive,
    createdAt: old,
    updatedAt: old,
  });

describe('UpdatePeriodUseCase', () => {
  let repo: {
    findById: jest.Mock;
    findAllByAccount: jest.Mock;
    save: jest.Mock;
  };
  let useCase: UpdatePeriodUseCase;

  // p1 (ancienne, fermée) < p2 (dernière, fermée) < p3 (active, la plus récente)
  let p1: Period;
  let p2: Period;
  let p3: Period;

  beforeEach(() => {
    p1 = period('p1', '2026-01-01', '2026-01-31', false);
    p2 = period('p2', '2026-02-01', '2026-02-28', false);
    p3 = period('p3', '2026-03-01', null, true);
    repo = {
      findById: jest.fn().mockResolvedValue(p3),
      findAllByAccount: jest.fn().mockResolvedValue([p3, p2, p1]),
      save: jest.fn().mockResolvedValue(undefined),
    };
    useCase = new UpdatePeriodUseCase(repo as unknown as PeriodRepository);
  });

  it('keeps absent fields, copies estimatedEndDate and renews updatedAt', async () => {
    const result = await useCase.execute({
      accountId: ACC,
      periodId: 'p3',
      changes: { endDate: day('2026-03-31') },
    });

    expect(result.startDate).toEqual(p3.startDate);
    expect(result.endDate).toEqual(day('2026-03-31'));
    expect(result.isActive).toBe(true);
    expect(result.estimatedEndDate).toEqual(p3.estimatedEndDate);
    expect(result.createdAt).toEqual(p3.createdAt);
    expect(result.updatedAt.getTime()).toBeGreaterThan(old.getTime());
    expect(repo.save).toHaveBeenCalledWith(result);
  });

  it('does not read the other periods when neither activating nor moving the start', async () => {
    await useCase.execute({
      accountId: ACC,
      periodId: 'p3',
      changes: { endDate: day('2026-03-31'), isActive: false },
    });
    // clôture + fin seule : permis sans relire les périodes
    expect(repo.findAllByAccount).not.toHaveBeenCalled();
    expect(repo.save).toHaveBeenCalledTimes(1);
  });

  it('an identical start date is not a move', async () => {
    await useCase.execute({
      accountId: ACC,
      periodId: 'p3',
      changes: { startDate: day('2026-03-01') },
    });
    expect(repo.findAllByAccount).not.toHaveBeenCalled();
    expect(repo.save).toHaveBeenCalledTimes(1);
  });

  it('answers 404 for an unknown period before reading the others', async () => {
    repo.findById.mockResolvedValue(null);
    await expect(
      useCase.execute({
        accountId: ACC,
        periodId: 'nope',
        changes: { isActive: true },
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(repo.findAllByAccount).not.toHaveBeenCalled();
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('answers the same 404 for a period of another account', async () => {
    repo.findById.mockResolvedValue(
      period('px', '2026-01-01', null, true, 'other'),
    );
    await expect(
      useCase.execute({
        accountId: ACC,
        periodId: 'px',
        changes: { isActive: false },
      }),
    ).rejects.toThrow('Period not found');
    expect(repo.findAllByAccount).not.toHaveBeenCalled();
    expect(repo.save).not.toHaveBeenCalled();
  });

  describe('reactivation', () => {
    it('reactivates the latest period', async () => {
      repo.findById.mockResolvedValue(p3.deactivate());
      repo.findAllByAccount.mockResolvedValue([p3.deactivate(), p2, p1]);
      const result = await useCase.execute({
        accountId: ACC,
        periodId: 'p3',
        changes: { isActive: true },
      });
      expect(result.isActive).toBe(true);
      expect(repo.save).toHaveBeenCalledTimes(1);
    });

    it('refuses an older period (PERIOD_NOT_LATEST), nothing written', async () => {
      repo.findById.mockResolvedValue(p2);
      await expect(
        useCase.execute({
          accountId: ACC,
          periodId: 'p2',
          changes: { isActive: true },
        }),
      ).rejects.toBeInstanceOf(PeriodNotLatestError);
      expect(repo.findAllByAccount).toHaveBeenCalledWith(ACC);
      expect(repo.save).not.toHaveBeenCalled();
    });

    it('checks the activation with the resulting dates, not the stored ones', async () => {
      // p2 seule serait refusée (p3 est plus récente), mais son début résultant
      // (10 mars) la rend la dernière : le contrôle porte sur les dates résultantes.
      repo.findById.mockResolvedValue(p2);
      const result = await useCase.execute({
        accountId: ACC,
        periodId: 'p2',
        changes: {
          isActive: true,
          startDate: day('2026-03-10'),
          endDate: day('2026-03-20'),
        },
      });
      expect(result.isActive).toBe(true);
      expect(repo.save).toHaveBeenCalledTimes(1);
    });
  });

  describe('start moves', () => {
    it('refuses an active period starting before another (PERIOD_BEFORE_EXISTING)', async () => {
      await expect(
        useCase.execute({
          accountId: ACC,
          periodId: 'p3',
          changes: { startDate: day('2026-01-15') },
        }),
      ).rejects.toBeInstanceOf(PeriodBeforeExistingError);
      expect(repo.save).not.toHaveBeenCalled();
    });

    it('refuses a closed period starting after the active one (PERIOD_AFTER_ACTIVE)', async () => {
      repo.findById.mockResolvedValue(p2);
      await expect(
        useCase.execute({
          accountId: ACC,
          periodId: 'p2',
          changes: { startDate: day('2026-03-10'), endDate: day('2026-03-20') },
        }),
      ).rejects.toBeInstanceOf(PeriodAfterActiveError);
      expect(repo.save).not.toHaveBeenCalled();
    });

    it('allows moving the start of a closed period before the active one', async () => {
      repo.findById.mockResolvedValue(p2);
      const result = await useCase.execute({
        accountId: ACC,
        periodId: 'p2',
        changes: { startDate: day('2026-02-05') },
      });
      expect(result.startDate).toEqual(day('2026-02-05'));
      expect(repo.save).toHaveBeenCalledTimes(1);
    });

    it('allows closing the active period while moving its start', async () => {
      const result = await useCase.execute({
        accountId: ACC,
        periodId: 'p3',
        changes: { startDate: day('2026-01-15'), isActive: false },
      });
      expect(result.isActive).toBe(false);
      expect(repo.save).toHaveBeenCalledTimes(1);
    });
  });
});
