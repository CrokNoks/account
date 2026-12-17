import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { auth, createE2EApp, Mocks } from './e2e-app';

/**
 * Règle : on ne peut pas réactiver une ancienne période, seule la dernière
 * (start_date la plus récente du compte) peut l'être.
 */
const ACCOUNT = '00000000-0000-4000-8000-000000000101';
const OLD = '00000000-0000-4000-8000-000000000201';
const LAST = '00000000-0000-4000-8000-000000000202';
const day = (d: string) => new Date(`${d}T00:00:00.000Z`);
const now = day('2026-01-01');

const period = (
  id: string,
  startDate: string,
  endDate: string | null,
  isActive: boolean,
  accountId = ACCOUNT,
) => ({
  id,
  accountId,
  startDate: day(startDate),
  endDate: endDate ? day(endDate) : null,
  estimatedEndDate: null,
  isActive,
  createdAt: now,
  updatedAt: now,
});

describe('PATCH /:accountId/periods/:id reactivation (e2e)', () => {
  let app: INestApplication<App>;
  let mocks: Mocks;
  const patch = (id: string, body: Record<string, unknown>) =>
    request(app.getHttpServer())
      .patch(`/${ACCOUNT}/periods/${id}`)
      .set(auth())
      .send(body);

  const old = period(OLD, '2026-01-01', '2026-01-31', false);
  const last = period(LAST, '2026-02-01', '2026-02-28', false);
  const all = () => [last, old];

  beforeAll(async () => {
    ({ app, mocks } = await createE2EApp());
  });
  afterAll(() => app.close());

  beforeEach(() => {
    jest.clearAllMocks();
    mocks.periods.save.mockResolvedValue(undefined);
    mocks.periods.findAllByAccount.mockResolvedValue(all());
    mocks.periods.findById.mockImplementation((id: string) =>
      Promise.resolve([old, last].find((p) => p.id === id) ?? null),
    );
  });

  it('refuses 409 PERIOD_NOT_LATEST to reactivate a period when a more recent one exists', async () => {
    const res = await patch(OLD, { isActive: true }).expect(409);
    expect(res.body).toMatchObject({
      statusCode: 409,
      code: 'PERIOD_NOT_LATEST',
    });
    expect(mocks.periods.save).not.toHaveBeenCalled();
  });

  it('allows to reactivate the most recent period', async () => {
    await patch(LAST, { isActive: true }).expect(200);
    expect(mocks.periods.save).toHaveBeenCalledTimes(1);
  });
});
