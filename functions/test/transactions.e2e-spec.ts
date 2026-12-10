import { INestApplication, Logger } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { auth, createE2EApp, Mocks } from './e2e-app';
import { Transaction } from '../src/transactions/domain/transaction.entity';
import { Account } from '../src/accounts/domain/account.entity';
import { AccountShare } from '../src/accounts/domain/account-share.entity';
import { Period } from '../src/periods/domain/period.entity';
import { RecurringTransaction } from '../src/recurring/domain/recurring-transaction.entity';
import { ConflictError, ForbiddenError } from '../src/shared/domain/errors';
import {
  addDaysDateOnly,
  parseDateOnly,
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

      it('answers 403 and writes nothing for an account not shared with the user', async () => {
        mocks.accounts.findById.mockResolvedValue(sharedAccount());
        mocks.shares.findAllByAccount.mockResolvedValue([]);

        await http()
          .post(`/${ACCOUNT}/transactions`)
          .set(auth())
          .send(body)
          .expect(403);

        expect(mocks.transactions.save).not.toHaveBeenCalled();
      });

      it('creates on an account shared in write and keeps metadata.source', async () => {
        mocks.accounts.findById.mockResolvedValue(sharedAccount());
        mocks.shares.findAllByAccount.mockResolvedValue(share('write'));

        const res = await http()
          .post(`/${ACCOUNT}/transactions`)
          .set(auth())
          .send({ ...body, metadata: { source: 'voice' } })
          .expect(201);

        expect((res.body as { metadata: unknown }).metadata).toEqual({
          source: 'voice',
        });
        expect(res.body).toMatchObject({ reconciled: false, pending: false });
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

      it('answers 400 without saving for a blank description (entity rule)', async () => {
        await http()
          .post('/00000000-0000-4000-8000-000000000101/transactions')
          .set(auth())
          .send({ ...body, description: '   ' })
          .expect(400, {
            statusCode: 400,
            message: ['Description is required'],
            error: 'Bad Request',
          });
        expect(mocks.transactions.save).not.toHaveBeenCalled();
      });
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

    it('answers 400 without saving for a non integer amount', async () => {
      await http()
        .post('/00000000-0000-4000-8000-000000000101/transactions/transfer')
        .set(auth())
        .send({
          destinationAccountId: '00000000-0000-4000-8000-000000000014',
          date: '2026-03-01',
          description: 'Épargne',
          amount: '150.5',
        })
        .expect(400);
      expect(mocks.transactions.saveTransfer).not.toHaveBeenCalled();
    });

    it('answers 400 for a transfer to the same account', () =>
      http()
        .post('/00000000-0000-4000-8000-000000000101/transactions/transfer')
        .set(auth())
        .send({
          destinationAccountId: '00000000-0000-4000-8000-000000000101',
          date: '2026-03-01',
          description: 'x',
          amount: '100',
        })
        .expect(400));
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

    it('answers 400 without saving when a line has a non integer amount', async () => {
      await http()
        .post('/00000000-0000-4000-8000-000000000101/transactions/bulk')
        .set(auth())
        .send({
          transactions: [
            { date: '2026-03-01', description: 'A', amount: '-100' },
            { date: '2026-03-02', description: 'B', amount: '-20.5' },
          ],
        })
        .expect(400);
      expect(mocks.transactions.saveMany).not.toHaveBeenCalled();
    });

    describe('import counts (measure)', () => {
      const url = '/00000000-0000-4000-8000-000000000101/transactions/bulk';
      const lines = [
        { date: '2026-03-01', description: 'LIBELLE SECRET', amount: '-100' },
      ];

      it('logs the counts at info level without label nor amount, and writes as usual', async () => {
        const log = jest.spyOn(Logger.prototype, 'log').mockImplementation();
        await http()
          .post(url)
          .set(auth())
          .send({
            transactions: lines,
            importStats: {
              excluded: 4,
              rechecked: 1,
              closeFlagged: 2,
              voiceMatched: 3,
            },
          })
          .expect(201);
        const out = log.mock.calls.map((c) => String(c[0])).join('\n');
        expect(out).toContain('excluded=4');
        expect(out).toContain('rechecked=1');
        expect(out).toContain('closeFlagged=2');
        expect(out).toContain('voice=3');
        expect(out).toContain('sent=1');
        expect(out).not.toContain('LIBELLE SECRET');
        expect(out).not.toContain('-100');
        expect(mocks.transactions.saveMany).toHaveBeenCalledTimes(1);
        log.mockRestore();
      });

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

    it('validates each line', () =>
      http()
        .post('/00000000-0000-4000-8000-000000000101/transactions/bulk')
        .set(auth())
        .send({ transactions: [{ date: 'x', description: 'A', amount: '1' }] })
        .expect(400));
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

    it('bulk refuses a description above 1000 characters and saves nothing', async () => {
      await http()
        .post(`/${acc}/transactions/bulk`)
        .set(auth())
        .send({
          transactions: [
            { date: '2026-03-01', description: label(1001), amount: '-100' },
          ],
        })
        .expect(400);
      expect(mocks.transactions.saveMany).not.toHaveBeenCalled();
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

    it('answers 200 with a refusal when the phrase has no single amount', async () => {
      const res = await analyze('12 pain 3 croissants').expect(200);
      expect(res.body).toEqual({
        status: 'refused',
        reason: 'multiple_amounts',
      });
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

    it('answers 401 without a token', async () => {
      await http()
        .post(`/${acc}/transactions/analyze-spoken`)
        .send({ phrase: '23 pain' })
        .expect(401);
    });
  });

  describe('PATCH /:accountId/transactions/:id', () => {
    it('updates the transaction and clears pending when reconciling', async () => {
      mocks.transactions.findById.mockResolvedValue(
        tx('00000000-0000-4000-8000-000000000016', { pending: true }),
      );

      const res = await http()
        .patch(
          '/00000000-0000-4000-8000-000000000101/transactions/00000000-0000-4000-8000-000000000111',
        )
        .set(auth())
        .send({ reconciled: true })
        .expect(200);

      expect(res.body).toMatchObject({ reconciled: true, pending: false });
    });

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

    it('answers 404 for an unknown transaction', async () => {
      mocks.transactions.findById.mockResolvedValue(null);

      await http()
        .patch(
          '/00000000-0000-4000-8000-000000000101/transactions/00000000-0000-4000-8000-000000000199',
        )
        .set(auth())
        .send({ notes: 'x' })
        .expect(404);
    });

    it('refuses unknown fields and an accountId in the body, without saving', async () => {
      mocks.transactions.findById.mockResolvedValue(
        tx('00000000-0000-4000-8000-000000000016'),
      );

      await http()
        .patch(
          '/00000000-0000-4000-8000-000000000101/transactions/00000000-0000-4000-8000-000000000111',
        )
        .set(auth())
        .send({ accountId: '00000000-0000-4000-8000-000000000103' })
        .expect(400);
      await http()
        .patch(
          '/00000000-0000-4000-8000-000000000101/transactions/00000000-0000-4000-8000-000000000111',
        )
        .set(auth())
        .send({ foo: 'bar' })
        .expect(400);
      expect(mocks.transactions.save).not.toHaveBeenCalled();
    });

    it('refuses an invalid amount or date', async () => {
      mocks.transactions.findById.mockResolvedValue(
        tx('00000000-0000-4000-8000-000000000016'),
      );

      await http()
        .patch(
          '/00000000-0000-4000-8000-000000000101/transactions/00000000-0000-4000-8000-000000000111',
        )
        .set(auth())
        .send({ amount: 'abc' })
        .expect(400);
      await http()
        .patch(
          '/00000000-0000-4000-8000-000000000101/transactions/00000000-0000-4000-8000-000000000111',
        )
        .set(auth())
        .send({ amount: '12.5' })
        .expect(400);
      await http()
        .patch(
          '/00000000-0000-4000-8000-000000000101/transactions/00000000-0000-4000-8000-000000000111',
        )
        .set(auth())
        .send({ amount: '99999999999999999999999' })
        .expect(400);
      await http()
        .patch(
          '/00000000-0000-4000-8000-000000000101/transactions/00000000-0000-4000-8000-000000000111',
        )
        .set(auth())
        .send({ date: 'hier' })
        .expect(400);
      expect(mocks.transactions.save).not.toHaveBeenCalled();
    });

    it('only changes the provided fields', async () => {
      const existing = tx('00000000-0000-4000-8000-000000000016');
      mocks.transactions.findById.mockResolvedValue(existing);

      await http()
        .patch(
          '/00000000-0000-4000-8000-000000000101/transactions/00000000-0000-4000-8000-000000000111',
        )
        .set(auth())
        .send({ notes: 'x' })
        .expect(200);

      const [[saved]] = mocks.transactions.save.mock.calls as [Transaction][];
      expect(saved.notes).toBe('x');
      expect(saved.description).toBe(existing.description);
      expect(saved.amount).toBe(existing.amount);
      expect(saved.date).toEqual(existing.date);
      expect(saved.accountId).toBe(existing.accountId);
    });

    // Le détail de toutes les routes `:id` est dans account-ownership.e2e-spec.ts.
    it('answers 404 without saving for a transaction of another account', async () => {
      mocks.transactions.findById.mockResolvedValue(
        tx('00000000-0000-4000-8000-000000000018', {
          accountId: '00000000-0000-4000-8000-000000000102',
        }),
      );

      await http()
        .patch(
          '/00000000-0000-4000-8000-000000000101/transactions/00000000-0000-4000-8000-000000000119',
        )
        .set(auth())
        .send({ notes: 'x' })
        .expect(404);
      expect(mocks.transactions.save).not.toHaveBeenCalled();
    });
  });

  describe('reconciled and pending never together (CA9)', () => {
    const ACC = '00000000-0000-4000-8000-000000000101';
    const ID = '00000000-0000-4000-8000-000000000016';
    const ID2 = '00000000-0000-4000-8000-000000000017';
    const line = { date: '2026-03-01', description: 'A', amount: '-100' };

    it('P1 POST answers 400 without any write when reconciled and pending are both true', async () => {
      await http()
        .post(`/${ACC}/transactions`)
        .set(auth())
        .send({ ...line, reconciled: true, pending: true })
        .expect(400);

      expect(mocks.transactions.save).not.toHaveBeenCalled();
    });

    it('P2 POST still creates a pending transaction that is not reconciled', async () => {
      const res = await http()
        .post(`/${ACC}/transactions`)
        .set(auth())
        .send({ ...line, pending: true })
        .expect(201);

      expect(res.body).toMatchObject({ pending: true, reconciled: false });
    });

    it('P7 POST /bulk (import) answers 400 and writes nothing when one line is both', async () => {
      await http()
        .post(`/${ACC}/transactions/bulk`)
        .set(auth())
        .send({
          transactions: [
            line,
            { ...line, reconciled: true, pending: true },
            line,
          ],
        })
        .expect(400);

      expect(mocks.transactions.saveMany).not.toHaveBeenCalled();
      expect(mocks.transactions.save).not.toHaveBeenCalled();
    });

    it('P5 PATCH answers 400 when the body sets both to true', async () => {
      await http()
        .patch(`/${ACC}/transactions/${ID}`)
        .set(auth())
        .send({ reconciled: true, pending: true })
        .expect(400);

      expect(mocks.transactions.save).not.toHaveBeenCalled();
    });

    it('P3 PATCH answers 400 for pending: true on a reconciled transaction', async () => {
      mocks.transactions.findById.mockResolvedValue(
        tx(ID, { reconciled: true }),
      );

      await http()
        .patch(`/${ACC}/transactions/${ID}`)
        .set(auth())
        .send({ pending: true })
        .expect(400);

      expect(mocks.transactions.save).not.toHaveBeenCalled();
    });

    it('P6 PATCH un-reconciling and setting pending in the same body is accepted', async () => {
      mocks.transactions.findById.mockResolvedValue(
        tx(ID, { reconciled: true }),
      );

      const res = await http()
        .patch(`/${ACC}/transactions/${ID}`)
        .set(auth())
        .send({ reconciled: false, pending: true })
        .expect(200);

      expect(res.body).toMatchObject({ reconciled: false, pending: true });
    });

    it('P7 PATCH /bulk answers 400 and writes nothing when one target is reconciled', async () => {
      mocks.transactions.findAllByAccountUnpaginated.mockResolvedValue([
        tx(ID),
        tx(ID2, { reconciled: true }),
      ]);

      await http()
        .patch(`/${ACC}/transactions/bulk`)
        .set(auth())
        .send({ ids: [ID, ID2], data: { pending: true } })
        .expect(400);

      expect(mocks.transactions.updateMany).not.toHaveBeenCalled();
    });

    it('P5 PATCH /bulk answers 400 when data sets both to true', async () => {
      await http()
        .patch(`/${ACC}/transactions/bulk`)
        .set(auth())
        .send({ ids: [ID], data: { reconciled: true, pending: true } })
        .expect(400);

      expect(mocks.transactions.updateMany).not.toHaveBeenCalled();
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

    it('DELETE /bulk answers 404 without deleting anything when an id is unknown or foreign', async () => {
      await http()
        .delete('/00000000-0000-4000-8000-000000000101/transactions/bulk')
        .set(auth())
        .send({
          ids: [
            '00000000-0000-4000-8000-000000000016',
            '00000000-0000-4000-8000-000000000099',
          ],
        })
        .expect(404);

      expect(mocks.transactions.deleteMany).not.toHaveBeenCalled();
    });

    it('PATCH /bulk answers 404 without saving anything when an id is unknown or foreign', async () => {
      await http()
        .patch('/00000000-0000-4000-8000-000000000101/transactions/bulk')
        .set(auth())
        .send({
          ids: [
            '00000000-0000-4000-8000-000000000016',
            '00000000-0000-4000-8000-000000000099',
          ],
          data: { pending: true },
        })
        .expect(404);

      expect(mocks.transactions.updateMany).not.toHaveBeenCalled();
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

    it('PATCH date gives the same date to the other side', async () => {
      await http()
        .patch(`/${A}/transactions/${OUT}`)
        .set(auth())
        .send({ date: '2026-11-22' })
        .expect(200);

      const [[lines]] = mocks.transactions.updateMany.mock.calls as [
        Transaction[],
      ][];
      expect(lines.map((l) => l.date.toISOString().slice(0, 10))).toEqual([
        '2026-11-22',
        '2026-11-22',
      ]);
      expect(mocks.periods.findByAccount).not.toHaveBeenCalled();
    });

    it('PATCH with a wrong sign answers 400 and writes nothing', async () => {
      await http()
        .patch(`/${A}/transactions/${OUT}`)
        .set(auth())
        .send({ amount: '8000' })
        .expect(400);
      await http()
        .patch(`/${B}/transactions/${IN}`)
        .set(auth())
        .send({ amount: '0' })
        .expect(400);

      expect(mocks.transactions.updateMany).not.toHaveBeenCalled();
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

    it('PATCH answers 404 (not 403) when the other account is invisible', async () => {
      mocks.accounts.findById.mockResolvedValue(null);

      await http()
        .patch(`/${A}/transactions/${OUT}`)
        .set(auth())
        .send({ amount: '-8000' })
        .expect(404);

      expect(mocks.transactions.updateMany).not.toHaveBeenCalled();
      expect(mocks.transactions.save).not.toHaveBeenCalled();
    });

    it('PATCH of own fields touches only this side, even with a read-only other account', async () => {
      mocks.accounts.findById.mockResolvedValue(accountOf('someone-else'));
      mocks.shares.findAllByAccount.mockResolvedValue([readShare]);

      await http()
        .patch(`/${A}/transactions/${OUT}`)
        .set(auth())
        .send({
          description: 'Nouveau libellé',
          notes: 'note',
          reconciled: true,
          amount: '-5000',
          date: '2026-11-20',
        })
        .expect(200);

      expect(mocks.transactions.save).toHaveBeenCalledTimes(1);
      expect(mocks.transactions.updateMany).not.toHaveBeenCalled();
      expect(mocks.transactions.findTransferSides).not.toHaveBeenCalled();
    });

    it('PATCH and DELETE answer 409 on a line with a transferId but no relatedAccountId', async () => {
      const broken = out({
        metadata: { transferId: 'tr-1', type: 'transfer_out' },
      });
      mocks.transactions.findById.mockResolvedValue(broken);

      await http()
        .patch(`/${A}/transactions/${OUT}`)
        .set(auth())
        .send({ amount: '-8000' })
        .expect(409);
      await http().delete(`/${A}/transactions/${OUT}`).set(auth()).expect(409);

      expect(mocks.accounts.findById).not.toHaveBeenCalled();
      expect(mocks.transactions.updateMany).not.toHaveBeenCalled();
      expect(mocks.transactions.deleteMany).not.toHaveBeenCalled();
    });

    it('PATCH metadata that breaks the link answers 400', async () => {
      await http()
        .patch(`/${A}/transactions/${OUT}`)
        .set(auth())
        .send({ metadata: { type: 'transfer_out' } })
        .expect(400);

      expect(mocks.transactions.save).not.toHaveBeenCalled();
    });

    it('PATCH answers 409 on an ambiguous link', async () => {
      mocks.transactions.findTransferSides.mockResolvedValue([into(), into()]);

      await http()
        .patch(`/${A}/transactions/${OUT}`)
        .set(auth())
        .send({ amount: '-8000' })
        .expect(409);

      expect(mocks.transactions.updateMany).not.toHaveBeenCalled();
    });

    it('PATCH propagates a refusal of the atomic write (nothing modified on either side)', async () => {
      mocks.transactions.updateMany.mockRejectedValue(
        new ForbiddenError('denied'),
      );

      await http()
        .patch(`/${A}/transactions/${OUT}`)
        .set(auth())
        .send({ amount: '-8000' })
        .expect(403);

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

    it('DELETE /:id answers 403 and deletes nothing when the other account is read-only', async () => {
      mocks.accounts.findById.mockResolvedValue(accountOf('someone-else'));
      mocks.shares.findAllByAccount.mockResolvedValue([readShare]);

      await http().delete(`/${A}/transactions/${OUT}`).set(auth()).expect(403);

      expect(mocks.transactions.deleteMany).not.toHaveBeenCalled();
    });

    it('DELETE /:id answers 404 and deletes nothing when the other account is invisible', async () => {
      mocks.accounts.findById.mockResolvedValue(null);

      await http().delete(`/${A}/transactions/${OUT}`).set(auth()).expect(404);

      expect(mocks.transactions.deleteMany).not.toHaveBeenCalled();
    });

    const ORDINARY = [
      '00000000-0000-4000-8000-000000000016',
      '00000000-0000-4000-8000-000000000017',
    ];

    it('DELETE /bulk adds the other side of a transfer to the ordinary lines', async () => {
      mocks.transactions.findAllByAccountUnpaginated.mockResolvedValue([
        tx(ORDINARY[0], { accountId: A }),
        out(),
        tx(ORDINARY[1], { accountId: A }),
      ]);

      await http()
        .delete(`/${A}/transactions/bulk`)
        .set(auth())
        .send({ ids: [ORDINARY[0], OUT, ORDINARY[1]] })
        .expect(204);

      const [[ids]] = mocks.transactions.deleteMany.mock.calls as [string[]][];
      expect([...ids].sort()).toEqual([IN, OUT, ...ORDINARY].sort());
    });

    it('DELETE /bulk answers 403 and deletes none of the 3 lines when one transfer goes to a read-only account', async () => {
      mocks.accounts.findById.mockResolvedValue(accountOf('someone-else'));
      mocks.shares.findAllByAccount.mockResolvedValue([readShare]);
      mocks.transactions.findAllByAccountUnpaginated.mockResolvedValue([
        tx(ORDINARY[0], { accountId: A }),
        out(),
        tx(ORDINARY[1], { accountId: A }),
      ]);

      await http()
        .delete(`/${A}/transactions/bulk`)
        .set(auth())
        .send({ ids: [ORDINARY[0], OUT, ORDINARY[1]] })
        .expect(403);

      expect(mocks.transactions.deleteMany).not.toHaveBeenCalled();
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
    const today = () => toDateOnly(todayDateOnly());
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

    it('POST a salary under 15 days after the start of the active period: saved as before, no periodSwitch', async () => {
      mocks.periods.findAllByAccount.mockResolvedValue([period(-14)]);

      const res = await http()
        .post(`/${ACCOUNT}/transactions`)
        .set(auth())
        .send(salaryBody(today()))
        .expect(201);

      expect(body(res).periodSwitch).toBeUndefined();
      expect(mocks.transactions.save).toHaveBeenCalledTimes(1);
      expect(mocks.periods.applyPeriodSwitches).not.toHaveBeenCalled();
    });

    it('POST a pending salary or a salary dated tomorrow never switches', async () => {
      await http()
        .post(`/${ACCOUNT}/transactions`)
        .set(auth())
        .send(salaryBody(day(-1), { pending: true }))
        .expect(201);
      await http()
        .post(`/${ACCOUNT}/transactions`)
        .set(auth())
        .send(salaryBody(day(1)))
        .expect(201);

      expect(mocks.periods.applyPeriodSwitches).not.toHaveBeenCalled();
      expect(mocks.transactions.save).toHaveBeenCalledTimes(2);
    });

    it('POST nothing changes while no category is marked (default setting)', async () => {
      mocks.categories.findAllByAccount.mockResolvedValue([
        category(SALARY, false),
      ]);

      const res = await http()
        .post(`/${ACCOUNT}/transactions`)
        .set(auth())
        .send(salaryBody(day(-1)))
        .expect(201);

      expect(body(res).periodSwitch).toBeUndefined();
      expect(mocks.periods.findAllByAccount).not.toHaveBeenCalled();
      expect(mocks.periods.applyPeriodSwitches).not.toHaveBeenCalled();
    });

    it('PATCH taking a salary planned in the future out of pending gives it today as date and switches', async () => {
      const id = '00000000-0000-4000-8000-000000000501';
      mocks.transactions.findById.mockResolvedValue(
        tx(id, {
          categoryId: SALARY,
          amount: BigInt(200000),
          pending: true,
          date: addDaysDateOnly(todayDateOnly(), 12),
        }),
      );

      const res = await http()
        .patch(`/${ACCOUNT}/transactions/${id}`)
        .set(auth())
        // la date envoyée dans la même modification est ignorée
        .send({ pending: false, date: day(-30) })
        .expect(200);

      expect(body(res).date.slice(0, 10)).toBe(today());
      expect(body(res).pending).toBe(false);
      expect(body(res).periodSwitch).toMatchObject({
        opened: { startDate: today() },
        dateChanged: true,
      });
      expect(mocks.transactions.save).not.toHaveBeenCalled();
    });

    it('PATCH pointing (reconciled) a salary leaves pending too', async () => {
      const id = '00000000-0000-4000-8000-000000000501';
      mocks.transactions.findById.mockResolvedValue(
        tx(id, {
          categoryId: SALARY,
          amount: BigInt(200000),
          pending: true,
          date: new Date('2026-01-05'),
        }),
      );

      const res = await http()
        .patch(`/${ACCOUNT}/transactions/${id}`)
        .set(auth())
        .send({ reconciled: true })
        .expect(200);

      expect(body(res).date.slice(0, 10)).toBe(today());
      expect(body(res).periodSwitch).toBeDefined();
    });

    it('PATCH taking a bill out of pending keeps its date and never switches', async () => {
      const id = '00000000-0000-4000-8000-000000000501';
      mocks.transactions.findById.mockResolvedValue(
        tx(id, {
          categoryId: BILLS,
          pending: true,
          date: new Date('2026-12-28T00:00:00.000Z'),
        }),
      );

      const res = await http()
        .patch(`/${ACCOUNT}/transactions/${id}`)
        .set(auth())
        .send({ pending: false })
        .expect(200);

      expect(body(res).date.slice(0, 10)).toBe('2026-12-28');
      expect(body(res).periodSwitch).toBeUndefined();
      expect(mocks.periods.applyPeriodSwitches).not.toHaveBeenCalled();
    });

    it('PATCH changing only the category or the description of a salary never switches', async () => {
      const id = '00000000-0000-4000-8000-000000000501';
      mocks.transactions.findById.mockResolvedValue(
        tx(id, {
          categoryId: BILLS,
          pending: false,
          date: new Date('2026-01-05'),
        }),
      );

      await http()
        .patch(`/${ACCOUNT}/transactions/${id}`)
        .set(auth())
        .send({ categoryId: SALARY })
        .expect(200);

      expect(mocks.periods.applyPeriodSwitches).not.toHaveBeenCalled();
      expect(mocks.transactions.save).toHaveBeenCalledTimes(1);
    });

    it('PATCH /bulk taking two salaries out of pending: one switch, both dated today', async () => {
      const a = '00000000-0000-4000-8000-000000000511';
      const b = '00000000-0000-4000-8000-000000000512';
      const pendingSalaries = [
        tx(a, {
          categoryId: SALARY,
          amount: BigInt(200000),
          pending: true,
          date: new Date('2026-12-28'),
        }),
        tx(b, {
          categoryId: SALARY,
          amount: BigInt(200000),
          pending: true,
          date: new Date('2026-11-28'),
        }),
      ];
      // Lecture par ids : avant l'écriture, les deux paies pending ; après, ce qui a été écrit.
      mocks.transactions.findAllByAccountUnpaginated.mockImplementation(
        (_account: string, options?: { ids?: string[] }) =>
          Promise.resolve(
            options?.ids
              ? (switchWrites()[0]?.[3] ?? pendingSalaries)
              : pendingSalaries,
          ),
      );

      const res = await http()
        .patch(`/${ACCOUNT}/transactions/bulk`)
        .set(auth())
        .send({ ids: [a, b], data: { pending: false } })
        .expect(200);

      expect(body(res).periodSwitch).toMatchObject({
        count: 1,
        dateChanged: true,
      });
      const written = switchWrites()[0][3].filter((t) => [a, b].includes(t.id));
      expect(written.map((t) => toDateOnly(t.date))).toEqual([
        today(),
        today(),
      ]);
      expect(switchWrites()[0][2]).toHaveLength(1);
      expect(mocks.transactions.updateMany).not.toHaveBeenCalled();
    });

    it('POST /bulk (import) of three past salaries chains three switches, one atomic call', async () => {
      mocks.periods.findAllByAccount.mockResolvedValue([period(-120)]);

      const res = await http()
        .post(`/${ACCOUNT}/transactions/bulk`)
        .set(auth())
        .send({
          transactions: [
            salaryBody(day(-20)),
            salaryBody(day(-80)),
            salaryBody(day(-50)),
          ],
        })
        .expect(201);

      expect(mocks.periods.applyPeriodSwitches).toHaveBeenCalledTimes(1);
      expect(
        switchWrites()[0][2].map((s) => toDateOnly(s.opened.startDate)),
      ).toEqual([day(-80), day(-50), day(-20)]);
      expect(res.body as TxBody[]).toHaveLength(3);
      expect((res.body as TxBody[])[0].periodSwitch?.count).toBe(3);
      expect(mocks.transactions.saveMany).not.toHaveBeenCalled();
    });

    it('POST /bulk (import) removes the equivalent recurring pending and reports it; a simple POST does not', async () => {
      const PENDING = '11111111-1111-4111-8111-111111111111';
      mocks.periods.findAllByAccount.mockResolvedValue([period(-60)]);
      mocks.periods.applyPeriodSwitches.mockResolvedValue({
        switched: true,
        removed: 1,
      });
      const stored = Transaction.create({
        id: PENDING,
        accountId: ACCOUNT,
        categoryId: BILLS,
        description: 'Loyer',
        amount: -70000n,
        date: parseDateOnly(day(-30)),
        reconciled: false,
        pending: true,
        metadata: { source: 'recurring', recurringId: 'rec-1' },
      });
      mocks.transactions.findAllByAccountUnpaginated.mockImplementation(
        (_account: string, options?: { ids?: string[] }) =>
          Promise.resolve(
            options?.ids
              ? (switchWrites()[0]?.[3] ?? []).filter((t) =>
                  options.ids?.includes(t.id),
                )
              : [stored],
          ),
      );

      const res = await http()
        .post(`/${ACCOUNT}/transactions/bulk`)
        .set(auth())
        .send({
          transactions: [
            salaryBody(day(-20)),
            {
              categoryId: BILLS,
              date: day(-29),
              description: 'Loyer',
              amount: '-70000',
            },
          ],
        })
        .expect(201);

      expect(
        (mocks.periods.applyPeriodSwitches.mock.calls[0] as unknown[])[5],
      ).toEqual([PENDING]);
      expect((res.body as TxBody[])[0].periodSwitch).toMatchObject({
        removedPending: 1,
        remainingPending: 0,
      });

      mocks.periods.applyPeriodSwitches.mockClear();
      const single = await http()
        .post(`/${ACCOUNT}/transactions`)
        .set(auth())
        .send(salaryBody(day(-1)))
        .expect(201);
      expect(
        (mocks.periods.applyPeriodSwitches.mock.calls[0] as unknown[])[5],
      ).toEqual([]);
      expect(body(single).periodSwitch).not.toHaveProperty('removedPending');
    });

    it('answers 403 and writes nothing else for a read-only member (the atomic write refuses)', async () => {
      mocks.periods.applyPeriodSwitches.mockRejectedValue(
        new ForbiddenError(
          'You do not have permission to modify this resource',
        ),
      );

      await http()
        .post(`/${ACCOUNT}/transactions`)
        .set(auth())
        .send(salaryBody(day(-1)))
        .expect(403);

      expect(mocks.transactions.save).not.toHaveBeenCalled();
    });

    it('answers 409 when the new period would overlap another one, without separate writes', async () => {
      mocks.periods.applyPeriodSwitches.mockRejectedValue(
        new ConflictError('Period overlaps an existing period'),
      );

      await http()
        .post(`/${ACCOUNT}/transactions`)
        .set(auth())
        .send(salaryBody(day(-1)))
        .expect(409);

      expect(mocks.transactions.save).not.toHaveBeenCalled();
    });

    it('a lost concurrent switch answers 201 without periodSwitch (saved without switch)', async () => {
      mocks.periods.applyPeriodSwitches.mockResolvedValue({ switched: false });

      const res = await http()
        .post(`/${ACCOUNT}/transactions`)
        .set(auth())
        .send(salaryBody(day(-1)))
        .expect(201);

      expect(body(res).periodSwitch).toBeUndefined();
    });
  });

  describe('rattachement à une récurrente', () => {
    const ACCOUNT = '00000000-0000-4000-8000-000000000101';
    const CATEGORY = '00000000-0000-4000-8000-000000000012';
    const RECURRING = '00000000-0000-4000-8000-0000000000a1';
    const TX = '00000000-0000-4000-8000-0000000000b1';
    const PENDING = '00000000-0000-4000-8000-0000000000b2';
    const OTHER_OWNER = '00000000-0000-4000-8000-000000000999';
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

    it('POST : récurrente d’une autre catégorie : 400 sans écriture', async () => {
      mocks.recurring.findById.mockResolvedValue(rent({ categoryId: null }));
      await post().expect(400);
      expect(mocks.transactions.save).not.toHaveBeenCalled();
      expect(mocks.transactions.saveRemovingPending).not.toHaveBeenCalled();
    });

    it('POST : récurrente d’un autre compte ou inconnue : 400 sans écriture', async () => {
      mocks.recurring.findById.mockResolvedValueOnce(
        rent({ accountId: '00000000-0000-4000-8000-000000000777' }),
      );
      await post().expect(400);
      mocks.recurring.findById.mockResolvedValueOnce(null);
      await post().expect(400);
      expect(mocks.transactions.saveRemovingPending).not.toHaveBeenCalled();
    });

    it('POST : compte en lecture seule : 403 sans écriture', async () => {
      mocks.accounts.findById.mockResolvedValue(
        new Account({ id: ACCOUNT, name: 'Joint', ownerId: OTHER_OWNER }),
      );
      mocks.shares.findAllByAccount.mockResolvedValue([
        new AccountShare({
          accountId: ACCOUNT,
          userId: '00000000-0000-4000-8000-000000000106',
          permission: 'read',
        }),
      ]);
      await post().expect(403);
      expect(mocks.transactions.save).not.toHaveBeenCalled();
      expect(mocks.transactions.saveRemovingPending).not.toHaveBeenCalled();
    });

    describe('PATCH', () => {
      const patch = (body: Record<string, unknown>) =>
        http().patch(`/${ACCOUNT}/transactions/${TX}`).set(auth()).send(body);

      beforeEach(() => {
        mocks.transactions.findById.mockResolvedValue(
          tx(TX, {
            date: new Date('2026-12-04'),
            metadata: { source: 'manual' },
          }),
        );
      });

      it('rattache : lien fusionné et pending supprimée en une écriture', async () => {
        const res = await patch({ recurringId: RECURRING }).expect(200);

        expect(mocks.transactions.save).not.toHaveBeenCalled();
        expect(mocks.transactions.saveRemovingPending).toHaveBeenCalledTimes(1);
        expect((res.body as { metadata: unknown }).metadata).toEqual({
          source: 'manual',
          recurringId: RECURRING,
          dueDate: '2026-12-05',
        });
      });

      it('détache avec null : lien et échéance retirés, rien supprimé', async () => {
        mocks.transactions.findById.mockResolvedValue(
          tx(TX, {
            metadata: {
              source: 'manual',
              recurringId: RECURRING,
              dueDate: '2026-12-05',
            },
          }),
        );
        const res = await patch({ recurringId: null }).expect(200);

        expect((res.body as { metadata: unknown }).metadata).toEqual({
          source: 'manual',
        });
        expect(mocks.transactions.saveRemovingPending).not.toHaveBeenCalled();
      });

      it('absent : le lien existant ne bouge pas', async () => {
        const linked = {
          source: 'manual',
          recurringId: RECURRING,
          dueDate: '2026-12-05',
        };
        mocks.transactions.findById.mockResolvedValue(
          tx(TX, { metadata: linked }),
        );
        const res = await patch({ description: 'Autre' }).expect(200);

        expect((res.body as { metadata: unknown }).metadata).toEqual(linked);
        expect(mocks.transactions.saveRemovingPending).not.toHaveBeenCalled();
      });

      it('catégorie changée sur une transaction rattachée sans détacher : 400 sans écriture', async () => {
        mocks.transactions.findById.mockResolvedValue(
          tx(TX, {
            metadata: { recurringId: RECURRING, dueDate: '2026-12-05' },
          }),
        );
        mocks.categories.findById.mockResolvedValue({
          id: '00000000-0000-4000-8000-000000000013',
          accountId: ACCOUNT,
        });
        await patch({
          categoryId: '00000000-0000-4000-8000-000000000013',
        }).expect(400);
        expect(mocks.transactions.save).not.toHaveBeenCalled();
        expect(mocks.transactions.saveRemovingPending).not.toHaveBeenCalled();
      });

      it('compte en lecture seule : 403 sans écriture', async () => {
        mocks.accounts.findById.mockResolvedValue(
          new Account({ id: ACCOUNT, name: 'Joint', ownerId: OTHER_OWNER }),
        );
        mocks.shares.findAllByAccount.mockResolvedValue([
          new AccountShare({
            accountId: ACCOUNT,
            userId: '00000000-0000-4000-8000-000000000106',
            permission: 'read',
          }),
        ]);
        await patch({ recurringId: RECURRING }).expect(403);
        expect(mocks.transactions.save).not.toHaveBeenCalled();
        expect(mocks.transactions.saveRemovingPending).not.toHaveBeenCalled();
      });
    });
  });
});
