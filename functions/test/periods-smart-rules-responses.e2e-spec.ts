import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { auth, createE2EApp, Mocks } from './e2e-app';
import { SmartRule } from '../src/smart-rules/domain/smart-rule.entity';
import { BudgetInstance } from '../src/budgets/domain/budget-instance.entity';

/**
 * Corps de réponse des routes périodes / règles intelligentes, et corps de requête
 * qui n'écrase jamais un paramètre de route.
 */
const ACCOUNT = '00000000-0000-4000-8000-000000000101';
const OTHER_ACCOUNT = '00000000-0000-4000-8000-000000000102';
const PERIOD = '00000000-0000-4000-8000-000000000201';
const RULE = '00000000-0000-4000-8000-000000000301';
const CAT = '00000000-0000-4000-8000-000000000040';
const day = (d: string) => new Date(`${d}T00:00:00.000Z`);
const now = day('2026-01-01');

const period = (accountId = ACCOUNT) => ({
  id: PERIOD,
  accountId,
  startDate: day('2026-02-01'),
  endDate: day('2026-02-28'),
  estimatedEndDate: null,
  isActive: false,
  createdAt: now,
  updatedAt: now,
});

const rule = () =>
  new SmartRule({
    id: RULE,
    accountId: ACCOUNT,
    pattern: 'carrefour',
    categoryId: CAT,
    tagIds: [],
    priority: 3,
    createdAt: now,
    updatedAt: now,
  });

describe('periods and smart-rules responses (e2e)', () => {
  let app: INestApplication<App>;
  let mocks: Mocks;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    ({ app, mocks } = await createE2EApp());
  });
  afterAll(() => app.close());

  beforeEach(() => {
    jest.resetAllMocks();
    for (const fn of ['save', 'delete']) {
      mocks.smartRules[fn].mockResolvedValue(undefined);
      mocks.periods[fn].mockResolvedValue(undefined);
    }
    mocks.categories.findById.mockImplementation((id: string) =>
      Promise.resolve({ id, accountId: ACCOUNT }),
    );
  });

  describe('periods', () => {
    it('GET /:accountId/periods answers 200 with the list of the repository', async () => {
      mocks.periods.findAllByAccount.mockResolvedValue([period()]);
      const res = await http()
        .get(`/${ACCOUNT}/periods`)
        .set(auth())
        .expect(200);
      expect(mocks.periods.findAllByAccount).toHaveBeenCalledWith(ACCOUNT);
      const body = res.body as Array<Record<string, unknown>>;
      expect(body).toHaveLength(1);
      expect(body[0]).toMatchObject({
        id: PERIOD,
        accountId: ACCOUNT,
        isActive: false,
      });
    });

    it('GET /:accountId/periods/:id/budgets answers amounts as text', async () => {
      mocks.periods.findById.mockResolvedValue(period());
      mocks.budgets.findAllByPeriod.mockResolvedValue([
        BudgetInstance.create({
          id: '00000000-0000-4000-8000-000000000401',
          periodId: PERIOD,
          categoryId: CAT,
          amountAllocated: BigInt(-40000),
        }),
      ]);
      const res = await http()
        .get(`/${ACCOUNT}/periods/${PERIOD}/budgets`)
        .set(auth())
        .expect(200);
      expect(res.body).toEqual([
        {
          id: '00000000-0000-4000-8000-000000000401',
          categoryId: CAT,
          amountAllocated: '-40000',
        },
      ]);
    });

    it('PATCH /:accountId/periods/:id refuses an accountId or id in the body and writes nothing', async () => {
      mocks.periods.findById.mockResolvedValue(period());
      for (const extra of [
        { accountId: OTHER_ACCOUNT },
        { id: '00000000-0000-4000-8000-000000000999' },
      ]) {
        await http()
          .patch(`/${ACCOUNT}/periods/${PERIOD}`)
          .set(auth())
          .send({ isActive: false, ...extra })
          .expect(400);
      }
      expect(mocks.periods.save).not.toHaveBeenCalled();
    });

    it('PATCH /:accountId/periods/:id answers id, dates and isActive', async () => {
      mocks.periods.findById.mockResolvedValue(period());
      const res = await http()
        .patch(`/${ACCOUNT}/periods/${PERIOD}`)
        .set(auth())
        .send({ endDate: '2026-03-05' })
        .expect(200);
      expect(res.body).toEqual({
        id: PERIOD,
        startDate: '2026-02-01T00:00:00.000Z',
        endDate: '2026-03-05T00:00:00.000Z',
        isActive: false,
      });
    });
  });

  describe('smart rules', () => {
    it('GET /:accountId/smart-rules answers 200 with the mapped list', async () => {
      mocks.smartRules.findAllByAccount.mockResolvedValue([rule()]);
      const res = await http()
        .get(`/${ACCOUNT}/smart-rules`)
        .set(auth())
        .expect(200);
      expect(res.body).toEqual([
        {
          id: RULE,
          accountId: ACCOUNT,
          pattern: 'carrefour',
          categoryId: CAT,
          tagIds: [],
          priority: 3,
          createdAt: now.toISOString(),
          updatedAt: now.toISOString(),
        },
      ]);
    });

    it('POST /:accountId/smart-rules with a minimal body defaults category, tags and priority', async () => {
      const res = await http()
        .post(`/${ACCOUNT}/smart-rules`)
        .set(auth())
        .send({ pattern: 'leclerc' })
        .expect(201);
      expect(res.body).toMatchObject({
        accountId: ACCOUNT,
        pattern: 'leclerc',
        categoryId: null,
        tagIds: [],
        priority: 0,
      });
      expect(mocks.smartRules.save).toHaveBeenCalledTimes(1);
    });

    it('POST /:accountId/smart-rules refuses an accountId in the body', async () => {
      await http()
        .post(`/${ACCOUNT}/smart-rules`)
        .set(auth())
        .send({ pattern: 'x', accountId: OTHER_ACCOUNT })
        .expect(400);
      expect(mocks.smartRules.save).not.toHaveBeenCalled();
    });

    it('PATCH /:accountId/smart-rules/:id changes only the sent fields', async () => {
      mocks.smartRules.findById.mockResolvedValue(rule());
      const res = await http()
        .patch(`/${ACCOUNT}/smart-rules/${RULE}`)
        .set(auth())
        .send({ priority: 9 })
        .expect(200);
      expect(res.body).toMatchObject({
        pattern: 'carrefour',
        categoryId: CAT,
        priority: 9,
      });
    });

    it('PATCH /:accountId/smart-rules/:id clears the category with null', async () => {
      mocks.smartRules.findById.mockResolvedValue(rule());
      const res = await http()
        .patch(`/${ACCOUNT}/smart-rules/${RULE}`)
        .set(auth())
        .send({ categoryId: null })
        .expect(200);
      expect(res.body).toMatchObject({
        categoryId: null,
        pattern: 'carrefour',
        priority: 3,
      });
    });

    it('PATCH /:accountId/smart-rules/:id refuses an accountId or id in the body and writes nothing', async () => {
      mocks.smartRules.findById.mockResolvedValue(rule());
      for (const extra of [{ accountId: OTHER_ACCOUNT }, { id: RULE }]) {
        await http()
          .patch(`/${ACCOUNT}/smart-rules/${RULE}`)
          .set(auth())
          .send({ priority: 1, ...extra })
          .expect(400);
      }
      expect(mocks.smartRules.save).not.toHaveBeenCalled();
    });
  });
});
