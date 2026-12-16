import { Logger } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import {
  CreateTransactionUseCase,
  CreateTransactionCommand,
} from './create-transaction.use-case';
import { TransactionRepository } from '../domain/transaction.repository.interface';
import { ApplyPeriodSwitchService } from '../../periods/application/apply-period-switch.service';
import { AccountReferencesService } from '../../account-references/application/account-references.service';
import {
  DomainValidationError,
  ForbiddenError,
} from '../../shared/domain/errors';
import { TransferWriteAccessService } from './transfer-write-access.service';
import { RecurringAttachmentService } from './recurring-attachment.service';
import { RecurringTransactionRepository } from '../../recurring/domain/recurring-transaction.repository.interface';
import { RecurringTransaction } from '../../recurring/domain/recurring-transaction.entity';
import { PeriodRepository } from '../../periods/domain/period.repository.interface';
import { Period } from '../../periods/domain/period.entity';
import { CategoryRepository } from '../../categories/domain/category.repository.interface';
import { Transaction } from '../domain/transaction.entity';

describe('CreateTransactionUseCase', () => {
  let useCase: CreateTransactionUseCase;
  let repository: jest.Mocked<TransactionRepository>;
  let refs: { ensureReferences: jest.Mock };
  let periodSwitch: { process: jest.Mock };
  let writeAccess: { ensureCanWriteTo: jest.Mock };
  let recurrings: { findById: jest.Mock };
  let periods: { findAllByAccount: jest.Mock };
  let stored: Transaction[];

  beforeEach(async () => {
    periodSwitch = {
      process: jest.fn((request: { transactions: unknown[] }) =>
        Promise.resolve({
          transactions: request.transactions,
          written: false,
          periodSwitch: null,
        }),
      ),
    };
    writeAccess = { ensureCanWriteTo: jest.fn().mockResolvedValue(undefined) };
    refs = { ensureReferences: jest.fn().mockResolvedValue(undefined) };
    recurrings = { findById: jest.fn().mockResolvedValue(null) };
    periods = { findAllByAccount: jest.fn().mockResolvedValue([]) };
    stored = [];
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CreateTransactionUseCase,
        RecurringAttachmentService,
        { provide: RecurringTransactionRepository, useValue: recurrings },
        { provide: PeriodRepository, useValue: periods },
        {
          provide: CategoryRepository,
          useValue: { findAllByAccount: jest.fn().mockResolvedValue([]) },
        },
        { provide: AccountReferencesService, useValue: refs },
        { provide: ApplyPeriodSwitchService, useValue: periodSwitch },
        { provide: TransferWriteAccessService, useValue: writeAccess },
        {
          provide: TransactionRepository,
          useValue: {
            save: jest.fn((t: unknown) => Promise.resolve(t)),
            saveRemovingPending: jest.fn((t: unknown) => Promise.resolve(t)),
            findAllByAccountUnpaginated: jest.fn(() => Promise.resolve(stored)),
          },
        },
      ],
    }).compile();

    useCase = module.get<CreateTransactionUseCase>(CreateTransactionUseCase);
    repository = module.get<TransactionRepository>(
      TransactionRepository,
    ) as jest.Mocked<TransactionRepository>;
  });

  it('should create and save a new transaction', async () => {
    const command: CreateTransactionCommand = {
      userId: 'user-1',
      accountId: 'acc-1',
      categoryId: 'cat-1',
      date: new Date(),
      description: 'Coffee',
      amount: BigInt(-350),
    };

    const { transaction: result, periodSwitch: info } =
      await useCase.execute(command);

    expect(result.id).toBeDefined();
    expect(result.description).toBe('Coffee');
    expect(info).toBeNull();
    expect(repository.save).toHaveBeenCalled();
  });

  it('CA6 : refuses without writing when the user cannot write to the account', async () => {
    writeAccess.ensureCanWriteTo.mockRejectedValue(
      new ForbiddenError('Write access to the account is required'),
    );

    await expect(
      useCase.execute({
        userId: 'user-1',
        accountId: 'acc-shared-read',
        categoryId: null,
        date: new Date(),
        description: 'Carrefour',
        amount: BigInt(-2340),
        metadata: { source: 'voice' },
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(writeAccess.ensureCanWriteTo).toHaveBeenCalledWith(
      'acc-shared-read',
      'user-1',
      expect.any(Object),
    );
    expect(refs.ensureReferences).not.toHaveBeenCalled();
    expect(periodSwitch.process).not.toHaveBeenCalled();
    expect(repository.save).not.toHaveBeenCalled();
  });

  it('keeps metadata.source = voice on the created transaction', async () => {
    const { transaction } = await useCase.execute({
      userId: 'user-1',
      accountId: 'acc-1',
      categoryId: null,
      date: new Date(),
      description: 'Carrefour',
      amount: BigInt(-2340),
      metadata: { source: 'voice' },
    });

    expect(transaction.metadata).toEqual({ source: 'voice' });
    expect(transaction).toMatchObject({ reconciled: false, pending: false });
  });

  it('logs voice_entry on creation without amount nor label, and only for voice entries', async () => {
    const log = jest
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => {});
    const base = {
      userId: 'user-1',
      accountId: 'acc-1',
      categoryId: null,
      date: new Date(),
      description: 'Carrefour',
      amount: BigInt(-2340),
    };

    await useCase.execute({ ...base, metadata: { source: 'voice' } });
    await useCase.execute(base);

    const voiceLogs = log.mock.calls
      .map(([entry]) => entry as Record<string, unknown>)
      .filter((entry) => entry.event === 'voice_entry');
    expect(voiceLogs).toEqual([
      {
        event: 'voice_entry',
        phase: 'creation',
        result: 'success',
        reason: undefined,
      },
    ]);
    expect(JSON.stringify(voiceLogs)).not.toMatch(/Carrefour|2340/);
    log.mockRestore();
  });

  it('P1 : refuses a transaction both reconciled and pending, writes nothing', async () => {
    await expect(
      useCase.execute({
        userId: 'user-1',
        accountId: 'acc-1',
        categoryId: null,
        date: new Date(),
        description: 'Facture',
        amount: BigInt(-9000),
        reconciled: true,
        pending: true,
      }),
    ).rejects.toBeInstanceOf(DomainValidationError);
    expect(repository.save).not.toHaveBeenCalled();
    expect(periodSwitch.process).not.toHaveBeenCalled();
  });

  it('P2 : accepts a pending transaction that is not reconciled (facture, récurrente)', async () => {
    const { transaction } = await useCase.execute({
      userId: 'user-1',
      accountId: 'acc-1',
      categoryId: null,
      date: new Date(),
      description: 'Facture',
      amount: BigInt(-9000),
      pending: true,
    });

    expect(transaction).toMatchObject({ pending: true, reconciled: false });
  });

  it('refuses references of another account without saving', async () => {
    refs.ensureReferences.mockRejectedValue(
      new DomainValidationError('Category does not belong to this account'),
    );

    await expect(
      useCase.execute({
        userId: 'user-1',
        accountId: 'acc-1',
        categoryId: 'cat-foreign',
        tagIds: ['tag-foreign'],
        date: new Date(),
        description: 'Coffee',
        amount: BigInt(-350),
      }),
    ).rejects.toBeInstanceOf(DomainValidationError);
    expect(refs.ensureReferences).toHaveBeenCalledWith(
      'acc-1',
      expect.objectContaining({
        categoryId: 'cat-foreign',
        tagIds: ['tag-foreign'],
      }),
    );
    expect(repository.save).not.toHaveBeenCalled();
  });

  it('lets the period switch service write the transaction atomically and does not save it a second time', async () => {
    const info = {
      closed: { id: 'p1', startDate: '2026-10-01', endDate: '2026-11-27' },
      opened: { id: 'p2', startDate: '2026-11-28', endDate: '2026-12-27' },
      count: 1,
      dateChanged: false,
    };
    periodSwitch.process.mockImplementation(
      (request: { transactions: unknown[] }) =>
        Promise.resolve({
          transactions: request.transactions,
          written: true,
          periodSwitch: info,
        }),
    );

    const result = await useCase.execute({
      userId: 'user-1',
      accountId: 'acc-1',
      categoryId: 'cat-salary',
      date: new Date('2026-11-28'),
      description: 'Paie',
      amount: BigInt(200000),
    });

    expect(periodSwitch.process).toHaveBeenCalledWith(
      expect.objectContaining({ accountId: 'acc-1', mode: 'create' }),
    );
    expect(repository.save).not.toHaveBeenCalled();
    expect(result.periodSwitch).toBe(info);
  });

  it('does not save separately when the atomic switch fails', async () => {
    periodSwitch.process.mockRejectedValue(new Error('overlap'));

    await expect(
      useCase.execute({
        userId: 'user-1',
        accountId: 'acc-1',
        categoryId: 'cat-salary',
        date: new Date('2026-11-28'),
        description: 'Paie',
        amount: BigInt(200000),
      }),
    ).rejects.toThrow('overlap');
    expect(repository.save).not.toHaveBeenCalled();
  });

  describe('rattachement à une récurrente', () => {
    const ACC = 'acc-1';
    let RENT: RecurringTransaction;
    let active: Period;
    const pendingRent = (over: Record<string, unknown> = {}) =>
      new Transaction({
        ...Transaction.create({
          accountId: ACC,
          categoryId: 'cat-1',
          date: new Date('2026-12-05'),
          description: 'Loyer',
          amount: BigInt(-80000),
          reconciled: false,
          pending: true,
          metadata: {
            source: 'recurring',
            recurringId: 'rec-1',
            dueDate: '2026-12-05',
          },
        }),
        ...over,
      });
    const command = (over: Partial<CreateTransactionCommand> = {}) => ({
      userId: 'user-1',
      accountId: ACC,
      categoryId: 'cat-1',
      date: new Date('2026-12-04'),
      description: 'Loyer décembre',
      amount: BigInt(-80000),
      metadata: { source: 'manual' },
      recurringId: 'rec-1',
      ...over,
    });
    const spies = () => ({
      save: repository.save as unknown as jest.Mock,
      saveRemovingPending:
        repository.saveRemovingPending as unknown as jest.Mock,
    });

    beforeEach(() => {
      RENT = new RecurringTransaction({
        id: 'rec-1',
        accountId: ACC,
        categoryId: 'cat-1',
        description: 'Loyer',
        amount: BigInt(-80000),
        dayOfMonth: 5,
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-01'),
      });
      active = Period.create({
        accountId: ACC,
        startDate: new Date('2026-11-25'),
        endDate: new Date('2026-12-24'),
        isActive: true,
      });
      recurrings.findById.mockResolvedValue(RENT);
      periods.findAllByAccount.mockResolvedValue([active]);
    });

    it('CA1/CA2 : pose le lien (fusionné) et supprime la pending de la même occurrence dans la même écriture', async () => {
      const pending = pendingRent();
      stored = [pending];

      const { transaction } = await useCase.execute(command());

      const { save, saveRemovingPending } = spies();
      expect(save).not.toHaveBeenCalled();
      expect(saveRemovingPending).toHaveBeenCalledTimes(1);
      expect(saveRemovingPending).toHaveBeenCalledWith(transaction, [
        pending.id,
      ]);
      expect(transaction.metadata).toEqual({
        source: 'manual',
        recurringId: 'rec-1',
        dueDate: '2026-12-05',
      });
    });

    it('CA2 : avec une bascule de période, la pending passe par la liste de la bascule (une seule écriture)', async () => {
      const pending = pendingRent();
      stored = [pending];
      periodSwitch.process.mockImplementationOnce(
        (request: { transactions: Transaction[] }) =>
          Promise.resolve({
            transactions: request.transactions,
            written: true,
            periodSwitch: null,
          }),
      );

      await useCase.execute(command());

      expect(periodSwitch.process).toHaveBeenCalledWith(
        expect.objectContaining({ removePendingIds: [pending.id] }),
      );
      const { save, saveRemovingPending } = spies();
      expect(save).not.toHaveBeenCalled();
      expect(saveRemovingPending).not.toHaveBeenCalled();
    });

    it.each([
      ['pointée', { reconciled: true, pending: false }],
      ['hors fenêtre (avant la période)', { date: new Date('2026-10-05') }],
      [
        'd’une autre échéance',
        { metadata: { recurringId: 'rec-1', dueDate: '2027-01-05' } },
      ],
    ])(
      'CA3 : une facture %s n’est pas supprimée, le lien est posé',
      async (_l, over) => {
        stored = [pendingRent(over)];

        const { transaction } = await useCase.execute(command());

        const { save, saveRemovingPending } = spies();
        expect(saveRemovingPending).not.toHaveBeenCalled();
        expect(save).toHaveBeenCalledTimes(1);
        expect(transaction.metadata).toMatchObject({
          recurringId: 'rec-1',
          dueDate: '2026-12-05',
        });
      },
    );

    it('CA3 : sans période active, rien n’est supprimé, le lien est posé', async () => {
      periods.findAllByAccount.mockResolvedValue([]);
      stored = [pendingRent()];

      const { transaction } = await useCase.execute(command());

      expect(spies().saveRemovingPending).not.toHaveBeenCalled();
      expect(transaction.metadata).toMatchObject({ recurringId: 'rec-1' });
    });

    it('CA5 : catégorie différente de celle de la récurrente : 400, aucune écriture', async () => {
      await expect(
        useCase.execute(command({ categoryId: 'cat-2' })),
      ).rejects.toBeInstanceOf(DomainValidationError);
      await expect(
        useCase.execute(command({ categoryId: null })),
      ).rejects.toBeInstanceOf(DomainValidationError);
      expect(spies().save).not.toHaveBeenCalled();
      expect(spies().saveRemovingPending).not.toHaveBeenCalled();
      expect(periodSwitch.process).not.toHaveBeenCalled();
    });

    it('CA5 : récurrente sans catégorie et transaction avec catégorie : 400', async () => {
      recurrings.findById.mockResolvedValue(
        new RecurringTransaction({ ...RENT, categoryId: null }),
      );
      await expect(useCase.execute(command())).rejects.toBeInstanceOf(
        DomainValidationError,
      );
      expect(spies().save).not.toHaveBeenCalled();
    });

    it('CA5 : récurrente inconnue ou d’un autre compte : 400, aucune écriture', async () => {
      recurrings.findById.mockResolvedValueOnce(null);
      await expect(useCase.execute(command())).rejects.toBeInstanceOf(
        DomainValidationError,
      );
      recurrings.findById.mockResolvedValueOnce(
        new RecurringTransaction({ ...RENT, accountId: 'autre-compte' }),
      );
      await expect(useCase.execute(command())).rejects.toBeInstanceOf(
        DomainValidationError,
      );
      expect(spies().save).not.toHaveBeenCalled();
      expect(spies().saveRemovingPending).not.toHaveBeenCalled();
    });

    it('CA5 : compte en lecture seule : 403 avant toute lecture de récurrente, aucune écriture', async () => {
      writeAccess.ensureCanWriteTo.mockRejectedValue(
        new ForbiddenError('Write access to the account is required'),
      );
      await expect(useCase.execute(command())).rejects.toBeInstanceOf(
        ForbiddenError,
      );
      expect(recurrings.findById).not.toHaveBeenCalled();
      expect(spies().save).not.toHaveBeenCalled();
      expect(spies().saveRemovingPending).not.toHaveBeenCalled();
    });

    it('recurringId null ou absent : aucun rattachement, metadata inchangée', async () => {
      const { transaction } = await useCase.execute(
        command({ recurringId: null }),
      );
      expect(transaction.metadata).toEqual({ source: 'manual' });
      expect(recurrings.findById).not.toHaveBeenCalled();
    });

    it('CA4 : écriture refusée par la base : l’erreur remonte', async () => {
      stored = [pendingRent()];
      spies().saveRemovingPending.mockRejectedValueOnce(
        new ForbiddenError('You do not have permission'),
      );
      await expect(useCase.execute(command())).rejects.toBeInstanceOf(
        ForbiddenError,
      );
    });
  });
});
