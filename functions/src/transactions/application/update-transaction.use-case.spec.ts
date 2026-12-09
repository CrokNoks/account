import { Test } from '@nestjs/testing';
import { UpdateTransactionUseCase } from './update-transaction.use-case';
import { UpdateTransferUseCase } from './update-transfer.use-case';
import { TransactionRepository } from '../domain/transaction.repository.interface';
import { Transaction } from '../domain/transaction.entity';
import { ApplyPeriodSwitchService } from '../../periods/application/apply-period-switch.service';
import { AccountReferencesService } from '../../shared/application/account-references.service';
import {
  DomainValidationError,
  NotFoundError,
} from '../../shared/domain/errors';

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
  let repository: { findById: jest.Mock; save: jest.Mock };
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
    };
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
});
