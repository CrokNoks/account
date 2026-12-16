import { Logger } from '@nestjs/common';
import { GetPeriodProjectionUseCase } from './get-period-projection.use-case';
import { AccountRepository } from '../../accounts/domain/account.repository.interface';
import { PeriodRepository } from '../../periods/domain/period.repository.interface';
import { TransactionRepository } from '../../transactions/domain/transaction.repository.interface';
import { RecurringTransactionRepository } from '../../recurring/domain/recurring-transaction.repository.interface';
import { RecurringTransaction } from '../../recurring/domain/recurring-transaction.entity';
import { CategoryRepository } from '../../categories/domain/category.repository.interface';
import { Account } from '../../accounts/domain/account.entity';
import { Period } from '../../periods/domain/period.entity';
import { Transaction } from '../../transactions/domain/transaction.entity';
import { NotFoundError } from '../../shared/domain/errors';

const period = (
  id: string,
  start: string,
  end: string | null,
  isActive = false,
  accountId = 'acc-1',
) =>
  Period.create({
    id,
    accountId,
    startDate: new Date(start),
    endDate: end ? new Date(end) : null,
    isActive,
  });
const tx = (
  amount: number,
  categoryId: string | null,
  date: string,
  extra: { pending?: boolean; metadata?: Record<string, unknown> } = {},
) =>
  Transaction.create({
    accountId: 'acc-1',
    categoryId,
    date: new Date(date),
    description: 'secret libellé',
    amount: BigInt(amount),
    reconciled: false,
    pending: extra.pending ?? false,
    metadata: extra.metadata,
  });

describe('GetPeriodProjectionUseCase', () => {
  let nov: Period;
  let oct: Period;
  let sep: Period;
  const today = new Date('2026-11-05');

  let list: Period[];
  let txByStart: Record<string, Transaction[]>;
  let accounts: { findById: jest.Mock };
  let periods: { findById: jest.Mock; findAllByAccount: jest.Mock };
  let transactions: {
    sumAmountsBeforeDateByBalance: jest.Mock;
    findAllByAccountUnpaginated: jest.Mock;
  };
  let categories: { findAllByAccount: jest.Mock };
  let recurrings: { findAllByAccount: jest.Mock };
  let useCase: GetPeriodProjectionUseCase;
  let logSpy: jest.SpyInstance;

  beforeEach(() => {
    nov = period('nov', '2026-11-01', '2026-11-30', true);
    oct = period('oct', '2026-10-01', '2026-10-31');
    sep = period('sep', '2026-09-01', '2026-09-30');
    list = [nov, oct, sep];
    txByStart = {
      '2026-11-01': [
        tx(-2000, 'A', '2026-11-03'),
        tx(-3000, 'B', '2026-11-05'),
      ],
      '2026-10-01': [
        tx(200000, 'Rev', '2026-10-01'),
        tx(-1000, 'A', '2026-10-05'),
        tx(-4000, 'B', '2026-10-07'),
        tx(-7000, 'A', '2026-10-11'),
        // hors fenêtre de la précédente (après sa fin) : doit être ignorée
        tx(-999, 'A', '2026-11-02'),
      ],
    };
    accounts = {
      findById: jest.fn().mockResolvedValue(
        new Account({
          id: 'acc-1',
          name: 'Courant',
          ownerId: 'u-1',
          initialBalance: BigInt(50000),
        }),
      ),
    };
    periods = {
      findById: jest.fn((id: string) =>
        Promise.resolve(list.find((p) => p.id === id)),
      ),
      findAllByAccount: jest.fn(() => Promise.resolve(list)),
    };
    transactions = {
      sumAmountsBeforeDateByBalance: jest.fn((_acc: string, date: Date) =>
        Promise.resolve({
          all: BigInt(0),
          reconciled: BigInt(0),
          // 50000 de solde initial + 50000 (nov) ou 30000 (oct) de départ
          nonPending: date.toISOString().startsWith('2026-11')
            ? BigInt(50000)
            : BigInt(30000),
        }),
      ),
      findAllByAccountUnpaginated: jest.fn(
        (_acc: string, o: { startDate: Date }) =>
          Promise.resolve(
            txByStart[o.startDate.toISOString().slice(0, 10)] ?? [],
          ),
      ),
    };
    categories = { findAllByAccount: jest.fn().mockResolvedValue([]) };
    recurrings = { findAllByAccount: jest.fn().mockResolvedValue([]) };
    useCase = new GetPeriodProjectionUseCase(
      accounts as unknown as AccountRepository,
      periods as unknown as PeriodRepository,
      transactions as unknown as TransactionRepository,
      categories as unknown as CategoryRepository,
      recurrings as unknown as RecurringTransactionRepository,
    );
    logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation();
  });
  afterEach(() => logSpy.mockRestore());

  it('ok : départs avec solde initial, précédente fermée la plus proche, montants en chaînes', async () => {
    const r = await useCase.execute('acc-1', 'nov', today);
    if (r.status !== 'ok') throw new Error('attendu ok');

    expect(r.previousPeriodId).toBe('oct');
    // réel : 100000 - 2000 - 3000 ; rejeu : -7000 (j10), k6 -4000 (j6) ; k4 déjà dans le réel
    expect(r.upcomingToday).toBe('95000');
    expect(r.todayDay).toBe(4);
    expect(r.lastDay).toBe(29);
    expect(r.finalBalance).toBe('84000');
    expect(r.byCategory).toEqual([
      { categoryId: 'A', amount: '-7000' },
      { categoryId: 'B', amount: '-4000' },
    ]);
    // courbe précédente : 80000 de départ + 200000 à j0
    expect(r.points[0].previous).toBe('280000');
    // transaction datée après la fin de la précédente : ignorée
    expect(r.points[30].previous).toBe('268000');
  });

  it('catégorie à récurrente avec saisie manuelle pending : pas de rejeu de la catégorie', async () => {
    recurrings.findAllByAccount.mockResolvedValue([
      RecurringTransaction.create({
        accountId: 'acc-1',
        categoryId: 'A',
        description: 'Prêt',
        amount: BigInt(-9000),
        dayOfMonth: 12,
      }),
    ]);
    txByStart['2026-11-01'].push(
      tx(-9000, 'A', '2026-11-12', { pending: true }),
    );
    const r = await useCase.execute('acc-1', 'nov', today);
    if (r.status !== 'ok') throw new Error('attendu ok');
    // A : saisie seule (-9000), rejeu -7000 retiré ; B : rejeu -4000
    expect(r.finalBalance).toBe('82000');
    expect(r.byCategory).toEqual([
      { categoryId: 'A', amount: '-9000' },
      { categoryId: 'B', amount: '-4000' },
    ]);
  });

  it('récurrente jamais générée ni saisie : comptée à sa date, une seule fois avec une saisie équivalente', async () => {
    recurrings.findAllByAccount.mockResolvedValue([
      RecurringTransaction.create({
        accountId: 'acc-1',
        categoryId: 'C',
        description: 'Abonnement',
        amount: BigInt(-1500),
        dayOfMonth: 20,
      }),
    ]);
    const r = await useCase.execute('acc-1', 'nov', today);
    if (r.status !== 'ok') throw new Error('attendu ok');
    expect(r.finalBalance).toBe('82500');
    expect(r.byCategory).toContainEqual({ categoryId: 'C', amount: '-1500' });

    txByStart['2026-11-01'].push(
      tx(-1500, 'C', '2026-11-22', { pending: true }),
    );
    const again = await useCase.execute('acc-1', 'nov', today);
    if (again.status !== 'ok') throw new Error('attendu ok');
    expect(again.finalBalance).toBe('82500');
  });

  it('catégorie sans récurrente : rejeu et saisie cumulés', async () => {
    txByStart['2026-11-01'].push(
      tx(-9000, 'A', '2026-11-12', { pending: true }),
    );
    const r = await useCase.execute('acc-1', 'nov', today);
    if (r.status !== 'ok') throw new Error('attendu ok');
    expect(r.finalBalance).toBe('75000');
  });

  it('charge la précédente jusqu’à sa fin, son départ avant son début', async () => {
    await useCase.execute('acc-1', 'nov', today);
    const calls = transactions.findAllByAccountUnpaginated.mock
      .calls as unknown[][];
    expect(calls).toContainEqual([
      'acc-1',
      { startDate: oct.startDate, endDate: oct.endDate },
    ]);
    expect(transactions.sumAmountsBeforeDateByBalance).toHaveBeenCalledWith(
      'acc-1',
      oct.startDate,
    );
  });

  it('choisit la période fermée la plus proche, jamais une active', async () => {
    const act = period('act', '2026-10-15', '2026-10-31', true);
    list = [nov, act, oct, sep];
    const r = await useCase.execute('acc-1', 'nov', today);
    expect(r.previousPeriodId).toBe('oct');
  });

  it('no_previous : aucune période fermée avant', async () => {
    list = [nov];
    const r = await useCase.execute('acc-1', 'nov', today);
    expect(r).toEqual({ status: 'no_previous', previousPeriodId: null });
  });

  it('no_end_date : période ouverte sans fin', async () => {
    list = [period('nov', '2026-11-01', null, true), oct];
    const r = await useCase.execute('acc-1', 'nov', today);
    expect(r).toEqual({ status: 'no_end_date', previousPeriodId: 'oct' });
  });

  it('no_end_date : précédente fermée sans fin', async () => {
    list = [nov, period('oct', '2026-10-01', null)];
    const r = await useCase.execute('acc-1', 'nov', today);
    expect(r).toEqual({ status: 'no_end_date', previousPeriodId: 'oct' });
  });

  it('période d’un autre compte : introuvable', async () => {
    list = [period('nov', '2026-11-01', '2026-11-30', true, 'autre'), oct];
    await expect(useCase.execute('acc-1', 'nov', today)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it('journalise period_projection_built sans montant ni libellé', async () => {
    await useCase.execute('acc-1', 'nov', today);
    expect(logSpy).toHaveBeenCalledWith({
      event: 'period_projection_built',
      accountId: 'acc-1',
      periodId: 'nov',
      status: 'ok',
      hasPrevious: true,
      todayDay: 4,
      lastDay: 29,
    });
    expect(JSON.stringify(logSpy.mock.calls)).not.toContain('secret');
  });
});
