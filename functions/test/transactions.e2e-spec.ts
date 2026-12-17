import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { auth, createE2EApp, Mocks } from './e2e-app';
import { Transaction } from '../src/transactions/domain/transaction.entity';
import { Account } from '../src/accounts/domain/account.entity';
import { AccountShare } from '../src/accounts/domain/account-share.entity';
import { Period } from '../src/periods/domain/period.entity';
import { RecurringTransaction } from '../src/recurring/domain/recurring-transaction.entity';
import {
  addDaysDateOnly,
  todayDateOnly,
  toDateOnly,
} from '../src/shared/domain/date-only';

const tx = (id: string, overrides: Partial<Transaction> = {}) =>
  Transaction.create({
    id,
    accountId: '00000000-0000-4000-8000-000000000101',
    categoryId: '00000000-0000-4000-8000-000000000012',
    date: new Date('2026-03-01T00:00:00.000Z'),
    description: `tx ${id}`,
    amount: BigInt(-4250),
    reconciled: false,
    pending: false,
    ...overrides,
  });

describe('Transactions routes (e2e)', () => {
  let app: INestApplication<App>;
  let mocks: Mocks;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    ({ app, mocks } = await createE2EApp());
  });

  afterAll(() => app.close());

  beforeEach(() => {
    jest.clearAllMocks();
    // Les écritures renvoient les lignes enregistrées : ici, celles reçues.
    mocks.transactions.save.mockImplementation((t: unknown) =>
      Promise.resolve(t),
    );
    mocks.transactions.saveMany.mockImplementation((l: unknown) =>
      Promise.resolve(l),
    );
    mocks.transactions.saveTransfer.mockImplementation(
      (d: unknown, c: unknown) => Promise.resolve([d, c]),
    );
    mocks.transactions.delete.mockResolvedValue(undefined);
    mocks.transactions.findById.mockResolvedValue(
      tx('00000000-0000-4000-8000-000000000016'),
    );
    mocks.transactions.findAllByAccountUnpaginated.mockResolvedValue([
      tx('00000000-0000-4000-8000-000000000016'),
      tx('00000000-0000-4000-8000-000000000017'),
    ]);
    mocks.smartRules.findAllByAccount.mockResolvedValue([]);
    mocks.categories.findById.mockResolvedValue({
      id: '00000000-0000-4000-8000-000000000013',
      accountId: '00000000-0000-4000-8000-000000000101',
    });
    mocks.accounts.findById.mockResolvedValue(
      new Account({
        id: '00000000-0000-4000-8000-000000000014',
        name: 'Épargne',
        ownerId: '00000000-0000-4000-8000-000000000106',
      }),
    );
  });

  describe('POST /:accountId/transactions', () => {
    const body = {
      date: '2026-03-01',
      description: 'CB CARREFOUR',
      amount: '-4250',
    };

    it('creates the transaction on the account of the URL and returns amounts as strings', async () => {
      const res = await http()
        .post('/00000000-0000-4000-8000-000000000101/transactions')
        .set(auth())
        .send(body)
        .expect(201);

      expect(res.body).toMatchObject({
        accountId: '00000000-0000-4000-8000-000000000101',
        description: 'CB CARREFOUR',
        amount: '-4250',
        reconciled: false,
        pending: false,
        tagIds: [],
      });
      expect(mocks.transactions.save).toHaveBeenCalledTimes(1);
    });

    describe('write access to the account (CA6)', () => {
      const ACCOUNT = '00000000-0000-4000-8000-000000000101';
      const OTHER_OWNER = '00000000-0000-4000-8000-000000000999';
      const sharedAccount = () =>
        new Account({ id: ACCOUNT, name: 'Joint', ownerId: OTHER_OWNER });
      const share = (permission: 'read' | 'write') => [
        new AccountShare({
          accountId: ACCOUNT,
          userId: '00000000-0000-4000-8000-000000000106',
          permission,
        }),
      ];

      it('answers 403 and writes nothing for an account shared read-only', async () => {
        mocks.accounts.findById.mockResolvedValue(sharedAccount());
        mocks.shares.findAllByAccount.mockResolvedValue(share('read'));

        await http()
          .post(`/${ACCOUNT}/transactions`)
          .set(auth())
          .send({ ...body, metadata: { source: 'voice' } })
          .expect(403);

        expect(mocks.transactions.save).not.toHaveBeenCalled();
      });
    });

    describe('body validation', () => {
      it.each([
        ['an unknown field', { ...body, foo: 'bar' }],
        [
          'an accountId in the body',
          { ...body, accountId: '00000000-0000-4000-8000-000000000103' },
        ],
        ['non string tag ids', { ...body, tagIds: [1, 2] }],
        ['an amount sent as number', { ...body, amount: -4250 }],
        ['a non numeric amount', { ...body, amount: '12 €' }],
        ['a missing date', { ...body, date: undefined }],
        ['an invalid date', { ...body, date: 'hier' }],
        ['a missing description', { ...body, description: undefined }],
      ])('answers 400 without saving for %s', async (_, payload) => {
        await http()
          .post('/00000000-0000-4000-8000-000000000101/transactions')
          .set(auth())
          .send(payload)
          .expect(400);
        expect(mocks.transactions.save).not.toHaveBeenCalled();
      });

      it.each([
        ['a decimal amount', '12.5'],
        ['an exponent notation', '1e3'],
        ['an explicit plus sign', '+5'],
        ['an amount above 2^53 - 1', '9007199254740992'],
        ['an amount below -(2^53 - 1)', '-9007199254740992'],
        ['the largest signed 64-bit amount', '9223372036854775807'],
        ['a huge amount', '99999999999999999999999'],
      ])('answers 400 without saving for %s', async (_, amount) => {
        await http()
          .post('/00000000-0000-4000-8000-000000000101/transactions')
          .set(auth())
          .send({ ...body, amount })
          .expect(400);
        expect(mocks.transactions.save).not.toHaveBeenCalled();
      });

      it.each([
        ['the largest accepted amount (2^53 - 1)', '9007199254740991'],
        ['the smallest accepted amount', '-9007199254740991'],
        ['a negative zero', '-0'],
      ])(
        'keeps %s exactly, without going through a float',
        async (_, amount) => {
          const res = await http()
            .post('/00000000-0000-4000-8000-000000000101/transactions')
            .set(auth())
            .send({ ...body, amount })
            .expect(201);

          expect((res.body as Record<string, unknown>).amount).toBe(
            amount === '-0' ? '0' : amount,
          );
        },
      );

      it('accepts the payload sent by the front (null category, no period)', () =>
        http()
          .post('/00000000-0000-4000-8000-000000000101/transactions')
          .set(auth())
          .send({ ...body, categoryId: null, pending: false, tagIds: [] })
          .expect(201));
    });
  });

  describe('GET /:accountId/transactions', () => {
    it('passes filters and pagination to the repository', async () => {
      mocks.transactions.findAllByAccount.mockResolvedValue({
        data: [tx('00000000-0000-4000-8000-000000000016')],
        meta: { total: 1, page: 2, limit: 10, totalPages: 1 },
      });

      const res = await http()
        .get('/00000000-0000-4000-8000-000000000101/transactions')
        .query({
          search: 'carrefour',
          minAmount: '-5000',
          page: '2',
          limit: '10',
        })
        .set(auth())
        .expect(200);

      expect((res.body as Record<string, unknown>).data).toHaveLength(1);
      expect((res.body as Record<string, unknown>).meta).toEqual({
        total: 1,
        page: 2,
        limit: 10,
        totalPages: 1,
      });
      expect(mocks.transactions.findAllByAccount).toHaveBeenCalledWith(
        '00000000-0000-4000-8000-000000000101',
        expect.objectContaining({
          search: 'carrefour',
          minAmount: BigInt(-5000),
          page: 2,
          limit: 10,
        }),
      );
    });

    it('passes the ids filter to the repository', async () => {
      mocks.transactions.findAllByAccount.mockResolvedValue({
        data: [],
        meta: { total: 0, page: 1, limit: 1000, totalPages: 0 },
      });
      const ids = [
        '00000000-0000-4000-8000-000000000016',
        '00000000-0000-4000-8000-000000000017',
      ];

      await http()
        .get('/00000000-0000-4000-8000-000000000101/transactions')
        .query({ ids: ids.join(',') })
        .set(auth())
        .expect(200);

      expect(mocks.transactions.findAllByAccount).toHaveBeenCalledWith(
        '00000000-0000-4000-8000-000000000101',
        expect.objectContaining({ ids }),
      );
    });

    it('answers 400 without querying for an invalid uuid in ids', async () => {
      await http()
        .get('/00000000-0000-4000-8000-000000000101/transactions')
        .query({ ids: '00000000-0000-4000-8000-000000000016,pas-un-uuid' })
        .set(auth())
        .expect(400);

      expect(mocks.transactions.findAllByAccount).not.toHaveBeenCalled();
    });

    it.each([
      ['reconciled=false&pending=false', { reconciled: false, pending: false }],
      ['reconciled=false&pending=true', { reconciled: false, pending: true }],
      ['pending=true', { pending: true }],
    ])('passes %s to the repository as booleans', async (_n, flags) => {
      mocks.transactions.findAllByAccount.mockResolvedValue({
        data: [],
        meta: { total: 0, page: 1, limit: 1000, totalPages: 0 },
      });

      await http()
        .get('/00000000-0000-4000-8000-000000000101/transactions')
        .query(flags)
        .set(auth())
        .expect(200);

      expect(mocks.transactions.findAllByAccount).toHaveBeenCalledWith(
        '00000000-0000-4000-8000-000000000101',
        expect.objectContaining(flags),
      );
    });

    it('answers 400 without querying for pending=maybe', async () => {
      await http()
        .get('/00000000-0000-4000-8000-000000000101/transactions')
        .query({ pending: 'maybe' })
        .set(auth())
        .expect(400);

      expect(mocks.transactions.findAllByAccount).not.toHaveBeenCalled();
    });

    it('passes the window of the period together with startDate and endDate, which narrow it', async () => {
      mocks.transactions.findAllByAccount.mockResolvedValue({
        data: [],
        meta: { total: 0, page: 1, limit: 1000, totalPages: 0 },
      });
      mocks.periods.findById.mockResolvedValue({
        id: '00000000-0000-4000-8000-000000000021',
        accountId: '00000000-0000-4000-8000-000000000101',
        startDate: new Date('2026-11-01'),
        endDate: new Date('2026-11-30'),
        isActive: true,
      });
      mocks.categories.findAllByAccount.mockResolvedValue([
        { id: 'cat-paie', isPeriodTrigger: true },
        { id: 'cat-autre', isPeriodTrigger: false },
      ]);

      await http()
        .get('/00000000-0000-4000-8000-000000000101/transactions')
        .query({
          periodId: '00000000-0000-4000-8000-000000000021',
          startDate: '2026-11-10',
          endDate: '2026-11-20',
        })
        .set(auth())
        .expect(200);

      expect(mocks.transactions.findAllByAccount).toHaveBeenCalledWith(
        '00000000-0000-4000-8000-000000000101',
        expect.objectContaining({
          startDate: new Date('2026-11-10'),
          endDate: new Date('2026-11-20'),
          periodWindow: {
            startDate: new Date('2026-11-01'),
            endDate: new Date('2026-11-30'),
            isActive: true,
            triggerCategoryId: 'cat-paie',
          },
        }),
      );
    });

    it('answers 404 for an unknown period', async () => {
      mocks.periods.findById.mockResolvedValue(null);

      await http()
        .get('/00000000-0000-4000-8000-000000000101/transactions')
        .query({ periodId: '00000000-0000-4000-8000-000000000021' })
        .set(auth())
        .expect(404);
    });
  });

  describe('POST /:accountId/transactions/transfer', () => {
    it('creates both sides of the transfer', async () => {
      const res = await http()
        .post('/00000000-0000-4000-8000-000000000101/transactions/transfer')
        .set(auth())
        .send({
          destinationAccountId: '00000000-0000-4000-8000-000000000014',
          date: '2026-03-01',
          description: 'Épargne',
          amount: '15000',
        })
        .expect(201);

      expect(
        (res.body as { accountId: string; amount: string }[]).map((t) => [
          t.accountId,
          t.amount,
        ]),
      ).toEqual([
        ['00000000-0000-4000-8000-000000000101', '-15000'],
        ['00000000-0000-4000-8000-000000000014', '15000'],
      ]);
    });
  });

  describe('POST /:accountId/transactions/bulk', () => {
    it('creates every line', async () => {
      const res = await http()
        .post('/00000000-0000-4000-8000-000000000101/transactions/bulk')
        .set(auth())
        .send({
          transactions: [
            { date: '2026-03-01', description: 'A', amount: '-100' },
            { date: '2026-03-02', description: 'B', amount: '-200' },
          ],
        })
        .expect(201);

      expect(res.body).toHaveLength(2);
      expect(mocks.transactions.saveMany).toHaveBeenCalledTimes(1);
      expect(mocks.transactions.save).not.toHaveBeenCalled();
    });

    describe('import counts (measure)', () => {
      const url = '/00000000-0000-4000-8000-000000000101/transactions/bulk';
      const lines = [
        { date: '2026-03-01', description: 'LIBELLE SECRET', amount: '-100' },
      ];

      it('stays optional', () =>
        http().post(url).set(auth()).send({ transactions: lines }).expect(201));

      it.each([
        [{ excluded: -1, rechecked: 0, closeFlagged: 0 }],
        [{ excluded: 'a', rechecked: 0, closeFlagged: 0 }],
        [{ excluded: 1.5, rechecked: 0, closeFlagged: 0 }],
        [{ excluded: 0, rechecked: 0, closeFlagged: 0, voiceMatched: -1 }],
        [{ excluded: 0, rechecked: 0, closeFlagged: 0, voiceMatched: 'x' }],
        [{ excluded: 1, rechecked: 0 }],
      ])('answers 400 on invalid counts %j', async (importStats) => {
        await http()
          .post(url)
          .set(auth())
          .send({ transactions: lines, importStats })
          .expect(400);
        expect(mocks.transactions.saveMany).not.toHaveBeenCalled();
      });
    });
  });

  describe('long bank labels (limit 1000 characters)', () => {
    const acc = '00000000-0000-4000-8000-000000000101';
    const cat = '00000000-0000-4000-8000-000000000012';
    // A 334-character label like the multi-line Crédit Agricole ones.
    const label = (n: number) =>
      (
        'Prélèvement ORANGE abonnement mobile ' + 'REF0123456789 '.repeat(80)
      ).slice(0, n);

    it('bulk accepts a 334-character description', async () => {
      await http()
        .post(`/${acc}/transactions/bulk`)
        .set(auth())
        .send({
          transactions: [
            { date: '2026-03-01', description: label(334), amount: '-100' },
          ],
        })
        .expect(201);
      expect(mocks.transactions.saveMany).toHaveBeenCalledTimes(1);
    });

    it('create and update accept 1000 characters and refuse 1001', async () => {
      mocks.transactions.findById.mockResolvedValue(
        tx('00000000-0000-4000-8000-000000000111'),
      );
      const url = `/${acc}/transactions`;
      const one = (description: string) => ({
        date: '2026-03-01',
        description,
        amount: '-100',
      });
      await http()
        .post(url)
        .set(auth())
        .send(one(label(1000)))
        .expect(201);
      await http()
        .post(url)
        .set(auth())
        .send(one(label(1001)))
        .expect(400);
      const upd = `${url}/00000000-0000-4000-8000-000000000111`;
      await http()
        .patch(upd)
        .set(auth())
        .send({ description: label(1000) })
        .expect(200);
      await http()
        .patch(upd)
        .set(auth())
        .send({ description: label(1001) })
        .expect(400);
    });

    it('predict-categories predicts the category of a 334-character label and refuses above 1000', async () => {
      mocks.smartRules.findAllByAccount.mockResolvedValue([]);
      mocks.transactions.findAllByAccountUnpaginated.mockResolvedValue([
        tx('00000000-0000-4000-8000-000000000016', {
          description: 'Prélèvement ORANGE abonnement mobile',
          categoryId: cat,
        }),
      ]);
      const predict = (descriptions: string[]) =>
        http()
          .post(`/${acc}/transactions/predict-categories`)
          .set(auth())
          .send({ descriptions });

      const ok = await predict([label(334)]).expect(200);
      expect((ok.body as { predictions: unknown }).predictions).toEqual([
        { categoryId: cat },
      ]);
      await predict([label(1001)]).expect(400);
    });
  });

  describe('POST /:accountId/transactions/analyze-spoken', () => {
    const acc = '00000000-0000-4000-8000-000000000101';
    const accLivret = '00000000-0000-4000-8000-000000000102';
    const cat = '00000000-0000-4000-8000-000000000012';
    const analyze = (phrase: unknown, id = acc) =>
      http()
        .post(`/${id}/transactions/analyze-spoken`)
        .set(auth())
        .send({ phrase });

    beforeEach(() => {
      mocks.accounts.findById.mockResolvedValue(
        new Account({ id: acc, name: 'Courant', ownerId: 'u' }),
      );
      mocks.accounts.findAllForUser.mockResolvedValue([
        new Account({ id: acc, name: 'Courant', ownerId: 'u' }),
        new Account({ id: accLivret, name: 'Livret A', ownerId: 'u' }),
      ]);
      mocks.transactions.findAllByAccountUnpaginated.mockResolvedValue([
        tx('00000000-0000-4000-8000-000000000016', {
          description: 'Carrefour Market',
          categoryId: cat,
        }),
      ]);
    });

    it('returns the amount in cents, the label, the cited account and a category (nothing written)', async () => {
      const res = await analyze('23,40 Carrefour sur Livret A').expect(200);

      expect(res.body).toEqual({
        status: 'ok',
        amountCents: 2340,
        label: 'Carrefour',
        accountId: accLivret,
        accountCandidates: [],
        categoryId: cat,
      });
      expect(mocks.transactions.save).not.toHaveBeenCalled();
      expect(mocks.transactions.saveMany).not.toHaveBeenCalled();
    });

    it('is not shadowed by :id', async () => {
      await analyze('23 pain').expect(200);
    });

    it('answers 404 for an account the user cannot see', async () => {
      mocks.accounts.findById.mockResolvedValue(null);
      await analyze('23 pain').expect(404);
    });

    it('answers 400 when the phrase is missing, not a string or too long', async () => {
      await http()
        .post(`/${acc}/transactions/analyze-spoken`)
        .set(auth())
        .send({})
        .expect(400);
      await analyze(12).expect(400);
      await analyze('x'.repeat(301)).expect(400);
    });
  });

  describe('PATCH /:accountId/transactions/:id', () => {
    it('keeps the due date of a recurring transaction when only its date changes', async () => {
      mocks.transactions.findById.mockResolvedValue(
        tx('00000000-0000-4000-8000-000000000016', {
          metadata: { source: 'recurring', dueDate: '2026-11-30' },
        }),
      );

      await http()
        .patch(
          '/00000000-0000-4000-8000-000000000101/transactions/00000000-0000-4000-8000-000000000111',
        )
        .set(auth())
        .send({ date: '2026-12-01', notes: 'payé en retard' })
        .expect(200);

      const [[saved]] = mocks.transactions.save.mock.calls as [Transaction][];
      expect(saved.metadata).toEqual({
        source: 'recurring',
        dueDate: '2026-11-30',
      });
      expect(saved.date).toEqual(new Date('2026-12-01'));
    });
  });

  describe('reconciled and pending never together (CA9)', () => {
    const ACC = '00000000-0000-4000-8000-000000000101';
    const line = { date: '2026-03-01', description: 'A', amount: '-100' };

    it('P1 POST answers 400 without any write when reconciled and pending are both true', async () => {
      await http()
        .post(`/${ACC}/transactions`)
        .set(auth())
        .send({ ...line, reconciled: true, pending: true })
        .expect(400);

      expect(mocks.transactions.save).not.toHaveBeenCalled();
    });
  });

  describe('bulk routes', () => {
    it('PATCH /bulk updates the requested transactions of the account', async () => {
      await http()
        .patch('/00000000-0000-4000-8000-000000000101/transactions/bulk')
        .set(auth())
        .send({
          ids: ['00000000-0000-4000-8000-000000000016'],
          data: {
            categoryId: '00000000-0000-4000-8000-000000000013',
            pending: true,
          },
        })
        .expect(200);

      const [[[saved]]] = mocks.transactions.updateMany.mock.calls as [
        Transaction[],
      ][];
      expect(mocks.transactions.updateMany).toHaveBeenCalledTimes(1);
      expect(saved.id).toBe('00000000-0000-4000-8000-000000000016');
      expect(saved.categoryId).toBe('00000000-0000-4000-8000-000000000013');
      expect(saved.pending).toBe(true);
    });

    it.each([
      ['an unknown field in data', { foo: 'bar' }],
      ['a non boolean reconciled', { reconciled: 'yes' }],
      ['a non boolean pending', { pending: 1 }],
      ['non string tag ids', { tagIds: [1] }],
      ['a non string categoryId', { categoryId: 42 }],
    ])('PATCH /bulk answers 400 without saving for %s', async (_, data) => {
      await http()
        .patch('/00000000-0000-4000-8000-000000000101/transactions/bulk')
        .set(auth())
        .send({ ids: ['00000000-0000-4000-8000-000000000016'], data })
        .expect(400);

      expect(mocks.transactions.updateMany).not.toHaveBeenCalled();
    });

    it('PATCH /bulk accepts a null categoryId', async () => {
      await http()
        .patch('/00000000-0000-4000-8000-000000000101/transactions/bulk')
        .set(auth())
        .send({
          ids: ['00000000-0000-4000-8000-000000000016'],
          data: { categoryId: null },
        })
        .expect(200);

      const [[[saved]]] = mocks.transactions.updateMany.mock.calls as [
        Transaction[],
      ][];
      expect(saved.categoryId).toBeNull();
    });

    it('DELETE /bulk deletes the requested ids of the account and not the id "bulk"', async () => {
      await http()
        .delete('/00000000-0000-4000-8000-000000000101/transactions/bulk')
        .set(auth())
        .send({
          ids: [
            '00000000-0000-4000-8000-000000000016',
            '00000000-0000-4000-8000-000000000017',
          ],
        })
        .expect(204);

      expect(mocks.transactions.deleteMany.mock.calls).toEqual([
        [
          [
            '00000000-0000-4000-8000-000000000016',
            '00000000-0000-4000-8000-000000000017',
          ],
        ],
      ]);
      expect(mocks.transactions.delete).not.toHaveBeenCalled();
    });

    it('DELETE /bulk answers 400 without deleting when ids is missing', async () => {
      await http()
        .delete('/00000000-0000-4000-8000-000000000101/transactions/bulk')
        .set(auth())
        .send({})
        .expect(400);

      expect(mocks.transactions.deleteMany).not.toHaveBeenCalled();
    });
  });

  it('DELETE /:accountId/transactions/:id answers 204', async () => {
    mocks.transactions.findById.mockResolvedValue(
      tx('00000000-0000-4000-8000-000000000111'),
    );

    await http()
      .delete(
        '/00000000-0000-4000-8000-000000000101/transactions/00000000-0000-4000-8000-000000000111',
      )
      .set(auth())
      .expect(204);

    expect(mocks.transactions.deleteMany.mock.calls).toEqual([
      [['00000000-0000-4000-8000-000000000111']],
    ]);
  });

  describe('transfers: the other side follows', () => {
    const A = '00000000-0000-4000-8000-000000000101';
    const B = '00000000-0000-4000-8000-000000000102';
    const OUT = '00000000-0000-4000-8000-0000000000a1';
    const IN = '00000000-0000-4000-8000-0000000000b1';
    const ME = '00000000-0000-4000-8000-000000000106';

    const side = (
      id: string,
      accountId: string,
      type: 'transfer_out' | 'transfer_in',
      amount: number,
      overrides: Partial<Transaction> = {},
    ) =>
      tx(id, {
        accountId,
        categoryId: null,
        date: new Date('2026-11-20T00:00:00.000Z'),
        amount: BigInt(amount),
        metadata: {
          transferId: 'tr-1',
          type,
          relatedAccountId: accountId === A ? B : A,
        },
        ...overrides,
      });
    const out = (o: Partial<Transaction> = {}) =>
      side(OUT, A, 'transfer_out', -5000, o);
    const into = (o: Partial<Transaction> = {}) =>
      side(IN, B, 'transfer_in', 5000, o);

    const accountOf = (ownerId: string) =>
      new Account({ id: B, name: 'B', ownerId });
    const readShare = { userId: ME, permission: 'read' };

    beforeEach(() => {
      mocks.transactions.findById.mockImplementation((id: string) =>
        Promise.resolve(id === OUT ? out() : id === IN ? into() : null),
      );
      mocks.transactions.findTransferSides.mockImplementation(
        (_t: string, accountId: string) =>
          Promise.resolve(accountId === B ? [into()] : [out()]),
      );
      mocks.transactions.updateMany.mockResolvedValue(undefined);
      mocks.transactions.deleteMany.mockResolvedValue(undefined);
      mocks.accounts.findById.mockResolvedValue(accountOf(ME));
      mocks.shares.findAllByAccount.mockResolvedValue([]);
    });

    it('PATCH amount -5000 -> -8000 writes -8000/+8000 in one updateMany', async () => {
      await http()
        .patch(`/${A}/transactions/${OUT}`)
        .set(auth())
        .send({ amount: '-8000' })
        .expect(200);

      const [[lines]] = mocks.transactions.updateMany.mock.calls as [
        Transaction[],
      ][];
      expect(lines.map((l) => [l.id, l.amount])).toEqual([
        [OUT, BigInt(-8000)],
        [IN, BigInt(8000)],
      ]);
      expect(mocks.transactions.save).not.toHaveBeenCalled();
    });

    it('PATCH answers 403 and writes nothing when the other account is read-only', async () => {
      mocks.accounts.findById.mockResolvedValue(accountOf('someone-else'));
      mocks.shares.findAllByAccount.mockResolvedValue([readShare]);

      await http()
        .patch(`/${A}/transactions/${OUT}`)
        .set(auth())
        .send({ amount: '-8000' })
        .expect(403);

      expect(mocks.transactions.updateMany).not.toHaveBeenCalled();
      expect(mocks.transactions.save).not.toHaveBeenCalled();
    });

    it('PATCH keeps a reconciled/pending combination of the other side', async () => {
      mocks.transactions.findTransferSides.mockResolvedValue([
        into({ pending: true }),
      ]);

      await http()
        .patch(`/${A}/transactions/${OUT}`)
        .set(auth())
        .send({ amount: '-8000', reconciled: true })
        .expect(200);

      const [[lines]] = mocks.transactions.updateMany.mock.calls as [
        Transaction[],
      ][];
      expect(lines[0].reconciled).toBe(true);
      expect(lines[0].pending).toBe(false);
      expect(lines[1].reconciled).toBe(false);
      expect(lines[1].pending).toBe(true);
    });

    it('DELETE /:id deletes both sides in one request', async () => {
      await http().delete(`/${A}/transactions/${OUT}`).set(auth()).expect(204);

      expect(mocks.transactions.deleteMany.mock.calls).toEqual([[[OUT, IN]]]);
    });

    it('PATCH /bulk (category, tags, reconciled, pending) leaves the other side alone', async () => {
      mocks.transactions.findAllByAccountUnpaginated.mockResolvedValue([out()]);

      await http()
        .patch(`/${A}/transactions/bulk`)
        .set(auth())
        .send({ ids: [OUT], data: { pending: true } })
        .expect(200);

      const [[lines]] = mocks.transactions.updateMany.mock.calls as [
        Transaction[],
      ][];
      expect(lines.map((l) => l.id)).toEqual([OUT]);
      expect(lines[0].amount).toBe(BigInt(-5000));
      expect(mocks.transactions.findTransferSides).not.toHaveBeenCalled();
    });
  });

  describe('period trigger (salary category)', () => {
    const ACCOUNT = '00000000-0000-4000-8000-000000000101';
    interface TxBody {
      date: string;
      pending: boolean;
      periodId: string | null;
      periodSwitch?: { count: number };
    }
    const body = (res: { body: unknown }) => res.body as TxBody;
    const SALARY = '00000000-0000-4000-8000-000000000301';
    const BILLS = '00000000-0000-4000-8000-000000000302';
    const ACTIVE = '00000000-0000-4000-8000-000000000401';
    const day = (offset: number) =>
      toDateOnly(addDaysDateOnly(todayDateOnly(), offset));
    const category = (id: string, isPeriodTrigger: boolean) => ({
      id,
      accountId: ACCOUNT,
      isPeriodTrigger,
    });
    const period = (startOffset: number) =>
      new Period({
        id: ACTIVE,
        accountId: ACCOUNT,
        startDate: addDaysDateOnly(todayDateOnly(), startOffset),
        endDate: null,
        isActive: true,
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-01'),
      });
    const salaryBody = (date: string, extra: object = {}) => ({
      categoryId: SALARY,
      date,
      description: 'Paie',
      amount: '200000',
      ...extra,
    });
    const switchWrites = () =>
      mocks.periods.applyPeriodSwitches.mock.calls as Array<
        [
          string,
          string,
          Array<{ closeEnd: Date; opened: Period }>,
          Transaction[],
        ]
      >;

    beforeEach(() => {
      mocks.categories.findAllByAccount.mockResolvedValue([
        category(SALARY, true),
        category(BILLS, false),
      ]);
      mocks.categories.findById.mockImplementation((id: string) =>
        Promise.resolve(category(id, id === SALARY)),
      );
      mocks.periods.findAllByAccount.mockResolvedValue([period(-60)]);
      mocks.recurring.findAllByAccount.mockResolvedValue([]);
      mocks.budgets.findTemplatesByAccount.mockResolvedValue([]);
      mocks.periods.applyPeriodSwitches.mockResolvedValue({ switched: true });
      // Relecture après l'écriture atomique : ce qui a été écrit.
      mocks.transactions.findAllByAccountUnpaginated.mockImplementation(
        (_account: string, options?: { ids?: string[] }) =>
          Promise.resolve(
            options?.ids
              ? (switchWrites()[0]?.[3] ?? []).filter((t) =>
                  options.ids?.includes(t.id),
                )
              : [],
          ),
      );
    });

    it('POST a salary dated yesterday closes the active period the day before and opens the next one, in one atomic call', async () => {
      const res = await http()
        .post(`/${ACCOUNT}/transactions`)
        .set(auth())
        .send(salaryBody(day(-1)))
        .expect(201);

      expect(mocks.periods.applyPeriodSwitches).toHaveBeenCalledTimes(1);
      expect(mocks.transactions.save).not.toHaveBeenCalled();
      const [accountId, expectedActive, switches] = switchWrites()[0];
      expect(accountId).toBe(ACCOUNT);
      expect(expectedActive).toBe(ACTIVE);
      expect(toDateOnly(switches[0].closeEnd)).toBe(day(-2));
      expect(toDateOnly(switches[0].opened.startDate)).toBe(day(-1));
      expect(body(res).periodSwitch).toMatchObject({
        closed: { id: ACTIVE, endDate: day(-2) },
        opened: { startDate: day(-1) },
        count: 1,
        dateChanged: false,
      });
      expect(body(res)).not.toHaveProperty('periodId');
    });
  });

  describe('rattachement à une récurrente', () => {
    const ACCOUNT = '00000000-0000-4000-8000-000000000101';
    const CATEGORY = '00000000-0000-4000-8000-000000000012';
    const RECURRING = '00000000-0000-4000-8000-0000000000a1';
    const TX = '00000000-0000-4000-8000-0000000000b1';
    const PENDING = '00000000-0000-4000-8000-0000000000b2';
    const rent = (over: Record<string, unknown> = {}) =>
      new RecurringTransaction({
        id: RECURRING,
        accountId: ACCOUNT,
        categoryId: CATEGORY,
        description: 'Loyer',
        amount: BigInt(-80000),
        dayOfMonth: 5,
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-01'),
        ...over,
      });
    const post = (extra: Record<string, unknown> = {}) =>
      http()
        .post(`/${ACCOUNT}/transactions`)
        .set(auth())
        .send({
          date: '2026-12-04',
          description: 'Loyer décembre',
          amount: '-80000',
          categoryId: CATEGORY,
          recurringId: RECURRING,
          ...extra,
        });

    beforeEach(() => {
      mocks.transactions.saveRemovingPending.mockImplementation((t: unknown) =>
        Promise.resolve(t),
      );
      mocks.recurring.findById.mockResolvedValue(rent());
      mocks.categories.findById.mockResolvedValue({
        id: CATEGORY,
        accountId: ACCOUNT,
      });
      mocks.periods.findAllByAccount.mockResolvedValue([
        Period.create({
          accountId: ACCOUNT,
          startDate: new Date('2026-11-25'),
          endDate: new Date('2026-12-24'),
          isActive: true,
        }),
      ]);
      mocks.transactions.findAllByAccountUnpaginated.mockResolvedValue([
        tx(PENDING, {
          date: new Date('2026-12-05'),
          pending: true,
          metadata: {
            source: 'recurring',
            recurringId: RECURRING,
            dueDate: '2026-12-05',
          },
        }),
      ]);
    });

    it('POST : pose le lien et l’échéance, supprime la pending dans la même écriture', async () => {
      const res = await post().expect(201);

      expect(mocks.transactions.save).not.toHaveBeenCalled();
      expect(mocks.transactions.saveRemovingPending).toHaveBeenCalledTimes(1);
      expect(
        (
          mocks.transactions.saveRemovingPending.mock.calls as unknown[][]
        )[0][1],
      ).toEqual([PENDING]);
      expect(res.body).toMatchObject({
        metadata: { recurringId: RECURRING, dueDate: '2026-12-05' },
      });
    });

    it('POST : recurringId qui n’est pas un uuid : 400 sans écriture', async () => {
      await post({ recurringId: 'pas-un-uuid' }).expect(400);
      expect(mocks.transactions.save).not.toHaveBeenCalled();
      expect(mocks.transactions.saveRemovingPending).not.toHaveBeenCalled();
    });

    it('PATCH : accepte recurringId null (détacher) et renvoie la transaction sans lien', async () => {
      mocks.transactions.findById.mockResolvedValue(
        tx(TX, {
          categoryId: CATEGORY,
          metadata: {
            source: 'recurring',
            recurringId: RECURRING,
            dueDate: '2026-12-05',
          },
        }),
      );

      const res = await http()
        .patch(`/${ACCOUNT}/transactions/${TX}`)
        .set(auth())
        .send({ recurringId: null })
        .expect(200);

      expect(
        (res.body as { metadata: Record<string, unknown> }).metadata,
      ).not.toHaveProperty('recurringId');
    });
  });
});
