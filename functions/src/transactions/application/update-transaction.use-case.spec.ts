import { Test } from '@nestjs/testing';
import { UpdateTransactionUseCase } from './update-transaction.use-case';
import { UpdateTransferUseCase } from './update-transfer.use-case';
import { TransactionRepository } from '../domain/transaction.repository.interface';
import { Transaction } from '../domain/transaction.entity';
import { ApplyPeriodSwitchService } from '../../periods/application/apply-period-switch.service';
import { AccountReferencesService } from '../../account-references/application/account-references.service';
import {
  DomainValidationError,
  ForbiddenError,
  NotFoundError,
} from '../../shared/domain/errors';
import { TransferWriteAccessService } from './transfer-write-access.service';
import { RecurringAttachmentService } from './recurring-attachment.service';
import { RecurringTransactionRepository } from '../../recurring/domain/recurring-transaction.repository.interface';
import { RecurringTransaction } from '../../recurring/domain/recurring-transaction.entity';
import { PeriodRepository } from '../../periods/domain/period.repository.interface';
import { Period } from '../../periods/domain/period.entity';
import { CategoryRepository } from '../../categories/domain/category.repository.interface';

// Premier argument du premier appel d'un mock (jest.Mock type ses appels en any).
function firstArg(mock: jest.Mock): unknown {
  const calls = mock.mock.calls as unknown[][];
  return calls[0][0];
}

const ACCOUNT = 'acc-1';
const USER = 'user-1';

function makeTransaction(
  overrides: Partial<ConstructorParameters<typeof Transaction>[0]> = {},
): Transaction {
  return new Transaction({
    ...Transaction.create({
      accountId: ACCOUNT,
      categoryId: 'cat-1',
      date: new Date('2026-10-10T00:00:00.000Z'),
      description: 'Paie',
      amount: BigInt(250000),
      reconciled: false,
      pending: true,
      metadata: {},
      tagIds: ['tag-1'],
    }),
    ...overrides,
  });
}

describe('UpdateTransactionUseCase', () => {
  let useCase: UpdateTransactionUseCase;
  let calls: string[];
  let repository: {
    findById: jest.Mock;
    save: jest.Mock;
    saveRemovingPending: jest.Mock;
    findAllByAccountUnpaginated: jest.Mock;
  };
  let recurrings: { findById: jest.Mock };
  let periods: { findAllByAccount: jest.Mock };
  let writeAccess: { ensureCanWriteTo: jest.Mock };
  let stored: Transaction[];
  let refs: { ensureReferences: jest.Mock };
  let periodSwitch: { process: jest.Mock };
  let transfer: { execute: jest.Mock };
  let existing: Transaction;

  beforeEach(async () => {
    calls = [];
    existing = makeTransaction();
    repository = {
      findById: jest.fn(() => {
        calls.push('findById');
        return Promise.resolve(existing);
      }),
      save: jest.fn((t: Transaction) => {
        calls.push('save');
        return Promise.resolve(t);
      }),
      saveRemovingPending: jest.fn((t: Transaction) => {
        calls.push('saveRemovingPending');
        return Promise.resolve(t);
      }),
      findAllByAccountUnpaginated: jest.fn(() => Promise.resolve(stored)),
    };
    stored = [];
    recurrings = { findById: jest.fn().mockResolvedValue(null) };
    periods = { findAllByAccount: jest.fn().mockResolvedValue([]) };
    writeAccess = { ensureCanWriteTo: jest.fn().mockResolvedValue(undefined) };
    refs = {
      ensureReferences: jest.fn(() => {
        calls.push('ensureReferences');
        return Promise.resolve();
      }),
    };
    periodSwitch = {
      process: jest.fn((request: { transactions: Transaction[] }) => {
        calls.push('process');
        return Promise.resolve({
          transactions: request.transactions,
          written: false,
          periodSwitch: null,
        });
      }),
    };
    transfer = {
      execute: jest.fn(({ updated }: { updated: Transaction }) => {
        calls.push('transfer');
        return Promise.resolve(updated);
      }),
    };
    const module = await Test.createTestingModule({
      providers: [
        UpdateTransactionUseCase,
        { provide: TransactionRepository, useValue: repository },
        { provide: AccountReferencesService, useValue: refs },
        { provide: ApplyPeriodSwitchService, useValue: periodSwitch },
        { provide: UpdateTransferUseCase, useValue: transfer },
        { provide: TransferWriteAccessService, useValue: writeAccess },
        RecurringAttachmentService,
        { provide: RecurringTransactionRepository, useValue: recurrings },
        { provide: PeriodRepository, useValue: periods },
        {
          provide: CategoryRepository,
          useValue: { findAllByAccount: jest.fn().mockResolvedValue([]) },
        },
      ],
    }).compile();
    useCase = module.get(UpdateTransactionUseCase);
  });

  const run = (fields: Record<string, unknown> = {}, accountId = ACCOUNT) =>
    useCase.execute({
      accountId,
      id: existing.id,
      userId: USER,
      ...fields,
    });

  describe('ordre des contrôles', () => {
    it("transaction inconnue : 404, rien d'autre n'est lu ni écrit", async () => {
      repository.findById.mockResolvedValueOnce(null);
      await expect(run({ categoryId: 'cat-x' })).rejects.toBeInstanceOf(
        NotFoundError,
      );
      expect(refs.ensureReferences).not.toHaveBeenCalled();
      expect(periodSwitch.process).not.toHaveBeenCalled();
      expect(transfer.execute).not.toHaveBeenCalled();
      expect(repository.save).not.toHaveBeenCalled();
    });

    it("transaction d'un autre compte : 404 avant les références", async () => {
      await expect(run({}, 'acc-autre')).rejects.toBeInstanceOf(NotFoundError);
      expect(refs.ensureReferences).not.toHaveBeenCalled();
      expect(repository.save).not.toHaveBeenCalled();
    });

    it("références refusées : l'erreur passe avant la règle du pending, rien n'est écrit", async () => {
      refs.ensureReferences.mockRejectedValueOnce(
        new DomainValidationError('Category not found'),
      );
      // corps aussi invalide côté pending : la référence est refusée en premier
      await expect(
        run({ categoryId: 'cat-x', reconciled: true, pending: true }),
      ).rejects.toThrow('Category not found');
      expect(periodSwitch.process).not.toHaveBeenCalled();
      expect(repository.save).not.toHaveBeenCalled();
    });

    it('seules les références fournies sont vérifiées', async () => {
      await run({ categoryId: 'cat-2', tagIds: ['t-2'] });
      expect(refs.ensureReferences).toHaveBeenCalledWith(ACCOUNT, {
        categoryId: 'cat-2',
        tagIds: ['t-2'],
      });
    });

    it('reconciled et pending ensemble : refusé avant tout virement, bascule ou écriture', async () => {
      existing = makeTransaction({ metadata: { transferId: 'tr-1' } });
      await expect(
        run({ reconciled: true, pending: true }),
      ).rejects.toBeInstanceOf(DomainValidationError);
      expect(transfer.execute).not.toHaveBeenCalled();
      expect(periodSwitch.process).not.toHaveBeenCalled();
      expect(repository.save).not.toHaveBeenCalled();
    });

    it('chemin normal : lecture, références, bascule, enregistrement (dans cet ordre)', async () => {
      await run({ description: 'Autre' });
      expect(calls).toEqual([
        'findById',
        'ensureReferences',
        'process',
        'save',
      ]);
    });

    it('virement : aiguillé après les références, avant toute bascule', async () => {
      existing = makeTransaction({ metadata: { transferId: 'tr-1' } });
      await run({ description: 'Autre' });
      expect(calls).toEqual(['findById', 'ensureReferences', 'transfer']);
    });
  });

  describe('virement', () => {
    beforeEach(() => {
      existing = makeTransaction({
        metadata: { transferId: 'tr-1', relatedAccountId: 'acc-2' },
      });
    });

    it('sortir du pending un côté de virement : pas de bascule, pas de date du jour', async () => {
      const result = await run({ pending: false });
      expect(periodSwitch.process).not.toHaveBeenCalled();
      expect(repository.save).not.toHaveBeenCalled();
      expect(transfer.execute).toHaveBeenCalledTimes(1);
      const arg = firstArg(transfer.execute) as {
        userId: string;
        existing: Transaction;
        updated: Transaction;
      };
      expect(arg.userId).toBe(USER);
      expect(arg.existing).toBe(existing);
      expect(arg.updated.pending).toBe(false);
      expect(arg.updated.date).toEqual(existing.date);
      expect(result.periodSwitch).toBeNull();
      expect(result.transaction.pending).toBe(false);
    });
  });

  describe('sortie du pending et bascule', () => {
    it('demande la bascule en mode update avec la transaction qui sort du pending', async () => {
      await run({ pending: false });
      expect(periodSwitch.process).toHaveBeenCalledTimes(1);
      const request = firstArg(periodSwitch.process) as {
        accountId: string;
        mode: string;
        transactions: Transaction[];
        leavingPendingIds: Set<string>;
      };
      expect(request.accountId).toBe(ACCOUNT);
      expect(request.mode).toBe('update');
      expect(request.transactions[0].pending).toBe(false);
      expect([...request.leavingPendingIds]).toEqual([existing.id]);
    });

    it('pointer sort aussi du pending', async () => {
      await run({ reconciled: true });
      const request = firstArg(periodSwitch.process) as {
        leavingPendingIds: Set<string>;
      };
      expect([...request.leavingPendingIds]).toEqual([existing.id]);
    });

    it('sans sortie du pending : ensemble vide', async () => {
      await run({ description: 'Autre' });
      const request = firstArg(periodSwitch.process) as {
        leavingPendingIds: Set<string>;
      };
      expect(request.leavingPendingIds.size).toBe(0);
    });

    it('bascule écrite : renvoie la transaction du service et periodSwitch, sans save', async () => {
      const info = {
        closed: { id: 'p1', startDate: '2026-09-25', endDate: '2026-10-24' },
        opened: { id: 'p2', startDate: '2026-10-25', endDate: '2026-11-24' },
        count: 1,
        dateChanged: true,
      };
      const rewritten = makeTransaction({
        id: existing.id,
        date: new Date('2026-11-29T00:00:00.000Z'),
        pending: false,
      });
      periodSwitch.process.mockResolvedValueOnce({
        transactions: [rewritten],
        written: true,
        periodSwitch: info,
      });
      const result = await run({ pending: false });
      expect(result.transaction).toBe(rewritten);
      expect(result.periodSwitch).toBe(info);
      expect(repository.save).not.toHaveBeenCalled();
    });

    it('pas de bascule : enregistre la transaction renvoyée par le service', async () => {
      const result = await run({ pending: false });
      expect(repository.save).toHaveBeenCalledTimes(1);
      expect(result.periodSwitch).toBeNull();
      expect(result.transaction.pending).toBe(false);
    });
  });

  describe('fusion des champs fournis', () => {
    it('ne change que ce qui est fourni ; undefined est ignoré ; null est appliqué', async () => {
      const result = await run({
        description: 'Nouveau',
        categoryId: null,
        notes: undefined,
      });
      const t = result.transaction;
      expect(t.description).toBe('Nouveau');
      expect(t.categoryId).toBeNull();
      expect(t.amount).toBe(existing.amount);
      expect(t.date).toEqual(existing.date);
      expect(t.tagIds).toEqual(['tag-1']);
      expect(t.pending).toBe(true);
      expect(t.id).toBe(existing.id);
    });

    it("commentaire : absent ou undefined le conserve, null ou vide l'efface, un texte le remplace", async () => {
      const withNotes = new Transaction({ ...existing, notes: 'ponctuel' });
      repository.findById.mockResolvedValue(withNotes);

      expect((await run({ description: 'Autre' })).transaction.notes).toBe(
        'ponctuel',
      );
      expect((await run({ notes: undefined })).transaction.notes).toBe(
        'ponctuel',
      );
      expect((await run({ notes: null })).transaction.notes).toBeNull();
      expect((await run({ notes: "c'est bon" })).transaction.notes).toBe(
        "c'est bon",
      );
    });

    it('date et montant fournis remplacent les existants', async () => {
      const date = new Date('2026-12-01T00:00:00.000Z');
      const result = await run({ date, amount: BigInt(-1234) });
      expect(result.transaction.date).toEqual(date);
      expect(result.transaction.amount).toBe(BigInt(-1234));
    });

    it('updatedAt est renouvelé', async () => {
      const result = await run({ description: 'Autre' });
      expect(result.transaction.updatedAt.getTime()).toBeGreaterThanOrEqual(
        existing.updatedAt.getTime(),
      );
    });
  });

  describe('rattachement à une récurrente', () => {
    const rent = (over: Record<string, unknown> = {}) =>
      new RecurringTransaction({
        id: 'rec-1',
        accountId: ACCOUNT,
        categoryId: 'cat-1',
        description: 'Loyer',
        amount: BigInt(-80000),
        dayOfMonth: 5,
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-01'),
        ...over,
      });
    let active: Period;
    const pendingOf = (recurringId: string, dueDate: string) =>
      makeTransaction({
        id: `pending-${recurringId}-${dueDate}`,
        date: new Date(dueDate),
        description: 'Loyer',
        pending: true,
        metadata: { source: 'recurring', recurringId, dueDate },
      });
    const lastSaved = (mock: jest.Mock) =>
      (mock.mock.calls as unknown[][])[0][0] as Transaction;

    beforeEach(() => {
      active = Period.create({
        accountId: ACCOUNT,
        startDate: new Date('2026-11-25'),
        endDate: new Date('2026-12-24'),
        isActive: true,
      });
      existing = makeTransaction({
        id: 'tx-1',
        pending: false,
        date: new Date('2026-12-04T00:00:00.000Z'),
        metadata: { source: 'manual' },
      });
      recurrings.findById.mockResolvedValue(rent());
      periods.findAllByAccount.mockResolvedValue([active]);
    });

    it('CA1/CA2 : rattache (lien fusionné, échéance la plus proche) et supprime la pending dans la même écriture', async () => {
      const pending = pendingOf('rec-1', '2026-12-05');
      stored = [pending];

      const { transaction } = await run({ recurringId: 'rec-1' });

      expect(repository.save).not.toHaveBeenCalled();
      expect(repository.saveRemovingPending).toHaveBeenCalledWith(transaction, [
        pending.id,
      ]);
      expect(transaction.metadata).toEqual({
        source: 'manual',
        recurringId: 'rec-1',
        dueDate: '2026-12-05',
      });
    });

    it('règle critique : la transaction modifiée n’est jamais supprimée, même si elle est la pending de l’occurrence', async () => {
      existing = makeTransaction({
        id: 'tx-1',
        pending: true,
        date: new Date('2026-12-05T00:00:00.000Z'),
        metadata: {
          source: 'recurring',
          recurringId: 'rec-1',
          dueDate: '2026-12-05',
        },
      });
      // rattacher à une autre récurrente dont l'occurrence a sa pending (et celle de tx-1)
      recurrings.findById.mockResolvedValue(rent({ id: 'rec-2' }));
      stored = [existing, pendingOf('rec-2', '2026-12-05')];

      await run({ recurringId: 'rec-2' });

      const ids = (
        repository.saveRemovingPending.mock.calls[0] as unknown[]
      )[1];
      expect(ids).toEqual(['pending-rec-2-2026-12-05']);
      expect(ids).not.toContain('tx-1');
    });

    it('CA2 : avec une bascule, la pending passe par la liste de la bascule', async () => {
      const pending = pendingOf('rec-1', '2026-12-05');
      stored = [pending];

      await run({ recurringId: 'rec-1' });

      expect(periodSwitch.process).toHaveBeenCalledWith(
        expect.objectContaining({ removePendingIds: [pending.id] }),
      );
    });

    it('CA3 : pending pointée ou d’une autre échéance : lien posé, rien supprimé', async () => {
      stored = [
        makeTransaction({
          id: 'reglee',
          pending: false,
          reconciled: true,
          metadata: { recurringId: 'rec-1', dueDate: '2026-12-05' },
          date: new Date('2026-12-05'),
        }),
        pendingOf('rec-1', '2027-01-05'),
      ];

      const { transaction } = await run({ recurringId: 'rec-1' });

      expect(repository.saveRemovingPending).not.toHaveBeenCalled();
      expect(repository.save).toHaveBeenCalledTimes(1);
      expect(transaction.metadata).toMatchObject({ recurringId: 'rec-1' });
    });

    it('CA5 : récurrente d’une autre catégorie ou d’un autre compte, ou inconnue : 400, aucune écriture', async () => {
      recurrings.findById.mockResolvedValueOnce(rent({ categoryId: 'cat-9' }));
      await expect(run({ recurringId: 'rec-1' })).rejects.toBeInstanceOf(
        DomainValidationError,
      );
      recurrings.findById.mockResolvedValueOnce(rent({ accountId: 'autre' }));
      await expect(run({ recurringId: 'rec-1' })).rejects.toBeInstanceOf(
        DomainValidationError,
      );
      recurrings.findById.mockResolvedValueOnce(null);
      await expect(run({ recurringId: 'rec-1' })).rejects.toBeInstanceOf(
        DomainValidationError,
      );
      expect(repository.save).not.toHaveBeenCalled();
      expect(repository.saveRemovingPending).not.toHaveBeenCalled();
      expect(periodSwitch.process).not.toHaveBeenCalled();
    });

    it('CA5 : compte en lecture seule : 403, aucune écriture', async () => {
      writeAccess.ensureCanWriteTo.mockRejectedValue(
        new ForbiddenError('Write access to the account is required'),
      );
      await expect(run({ recurringId: 'rec-1' })).rejects.toBeInstanceOf(
        ForbiddenError,
      );
      await expect(run({ recurringId: null })).rejects.toBeInstanceOf(
        ForbiddenError,
      );
      expect(repository.save).not.toHaveBeenCalled();
      expect(repository.saveRemovingPending).not.toHaveBeenCalled();
    });

    it('CA5 : un côté de virement ne se rattache pas (400)', async () => {
      existing = makeTransaction({ metadata: { transferId: 'tr-1' } });
      await expect(run({ recurringId: 'rec-1' })).rejects.toBeInstanceOf(
        DomainValidationError,
      );
      expect(transfer.execute).not.toHaveBeenCalled();
    });

    describe('transaction déjà rattachée', () => {
      beforeEach(() => {
        existing = makeTransaction({
          id: 'tx-1',
          pending: false,
          date: new Date('2026-12-04T00:00:00.000Z'),
          metadata: {
            source: 'manual',
            recurringId: 'rec-1',
            dueDate: '2026-12-05',
          },
        });
      });

      it('CA6 : changer de catégorie sans détacher : 400, aucune écriture', async () => {
        await expect(run({ categoryId: 'cat-2' })).rejects.toBeInstanceOf(
          DomainValidationError,
        );
        await expect(run({ categoryId: null })).rejects.toBeInstanceOf(
          DomainValidationError,
        );
        expect(repository.save).not.toHaveBeenCalled();
        expect(periodSwitch.process).not.toHaveBeenCalled();
      });

      it('CA6 : changer de catégorie en détachant dans la même modification : accepté', async () => {
        const { transaction } = await run({
          categoryId: 'cat-2',
          recurringId: null,
        });
        expect(transaction.categoryId).toBe('cat-2');
        expect(transaction.metadata).toEqual({ source: 'manual' });
      });

      it('CA7 : détacher retire le lien et l’échéance, garde le reste, ne recrée ni ne supprime rien', async () => {
        const { transaction } = await run({ recurringId: null });
        expect(transaction.metadata).toEqual({ source: 'manual' });
        expect(repository.saveRemovingPending).not.toHaveBeenCalled();
        expect(repository.findAllByAccountUnpaginated).not.toHaveBeenCalled();
      });

      it('CA7 : changer de récurrente : nouvelle échéance, pending de la nouvelle occurrence supprimée', async () => {
        recurrings.findById.mockResolvedValue(
          rent({ id: 'rec-2', dayOfMonth: 10 }),
        );
        const pending = pendingOf('rec-2', '2026-12-10');
        stored = [pending, pendingOf('rec-1', '2026-12-05')];

        const { transaction } = await run({ recurringId: 'rec-2' });

        expect(transaction.metadata).toEqual({
          source: 'manual',
          recurringId: 'rec-2',
          dueDate: '2026-12-10',
        });
        expect(repository.saveRemovingPending).toHaveBeenCalledWith(
          transaction,
          [pending.id],
        );
      });

      it('CA8 : modifier autre chose sans toucher au choix : lien et échéance inchangés, rien supprimé, récurrente non lue', async () => {
        stored = [pendingOf('rec-1', '2026-12-05')];
        const { transaction } = await run({
          date: new Date('2026-12-10T00:00:00.000Z'),
          description: 'Loyer (virement tardif)',
          amount: BigInt(-81000),
        });
        expect(transaction.metadata).toEqual(existing.metadata);
        expect(repository.saveRemovingPending).not.toHaveBeenCalled();
        expect(recurrings.findById).not.toHaveBeenCalled();
        expect(writeAccess.ensureCanWriteTo).not.toHaveBeenCalled();
      });

      it('CA8 : renvoyer le même choix : échéance conservée, rien supprimé', async () => {
        stored = [pendingOf('rec-1', '2026-12-05')];
        const { transaction } = await run({
          recurringId: 'rec-1',
          date: new Date('2026-12-28T00:00:00.000Z'),
        });
        expect(transaction.metadata).toEqual(existing.metadata);
        expect(repository.saveRemovingPending).not.toHaveBeenCalled();
      });

      it('metadata fournie par le client : fusionnée avec le lien posé, jamais écrasée', async () => {
        recurrings.findById.mockResolvedValue(rent({ id: 'rec-2' }));
        const { transaction } = await run({
          recurringId: 'rec-2',
          metadata: { source: 'manual', note: 'x' },
        });
        expect(transaction.metadata).toEqual({
          source: 'manual',
          note: 'x',
          recurringId: 'rec-2',
          dueDate: '2026-12-05',
        });
      });
    });

    it('sans recurringId sur une transaction non rattachée : comportement inchangé', async () => {
      const { transaction } = await run({ description: 'Autre' });
      expect(transaction.metadata).toEqual({ source: 'manual' });
      expect(recurrings.findById).not.toHaveBeenCalled();
      expect(lastSaved(repository.save)).toBeDefined();
    });
  });
});
