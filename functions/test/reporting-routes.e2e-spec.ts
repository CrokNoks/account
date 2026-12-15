import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { auth, createE2EApp } from './e2e-app';

const ACCOUNT = '00000000-0000-4000-8000-000000000101';
const PERIOD = '00000000-0000-4000-8000-000000000107';
const TAG = '00000000-0000-4000-8000-000000000108';
const OTHER = '00000000-0000-4000-8000-000000000109';

type Method = 'get' | 'post';

// Les 18 routes du reporting, en dur : une route perdue ou une garde oubliée
// lors d'un découpage de controller fait échouer ce test.
const routes: ReadonlyArray<readonly [Method, string]> = [
  ['get', `/${ACCOUNT}/periods/${PERIOD}/reporting/stats`],
  ['get', `/${ACCOUNT}/periods/${PERIOD}/reporting/projection`],
  ['get', `/${ACCOUNT}/reporting/cashflow`],
  ['post', `/${ACCOUNT}/periods/${PERIOD}/reporting/forecast-simulation`],
  ['post', `/${ACCOUNT}/periods/${PERIOD}/reporting/what-if-curve`],
  ['post', `/${ACCOUNT}/periods/${PERIOD}/reporting/what-if-next`],
  ['get', `/${ACCOUNT}/reporting/anomalies`],
  ['post', `/${ACCOUNT}/reporting/anomalies/ignore`],
  ['get', `/${ACCOUNT}/reporting/subscriptions`],
  ['post', `/${ACCOUNT}/reporting/subscriptions/ignore`],
  ['get', `/${ACCOUNT}/reporting/overruns`],
  ['get', `/${ACCOUNT}/reporting/overruns-chart`],
  ['get', `/${ACCOUNT}/periods/${PERIOD}/reporting/budget-breakdown`],
  ['get', `/${ACCOUNT}/periods/${PERIOD}/reporting/spending-pace`],
  ['get', `/${ACCOUNT}/periods/${PERIOD}/reporting/comparison`],
  ['get', `/${ACCOUNT}/reporting/evolution`],
  ['get', `/${ACCOUNT}/reporting/tags/${TAG}`],
  ['get', `/${ACCOUNT}/reporting/calendar`],
];

describe('Reporting routes (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    ({ app } = await createE2EApp());
  });

  afterAll(() => app.close());

  it('covers 18 distinct routes', () => {
    expect(new Set(routes.map(([m, u]) => `${m} ${u}`)).size).toBe(18);
  });

  it.each(routes)('%s %s rejects a request without token', (method, url) =>
    request(app.getHttpServer())[method](url).expect(401),
  );

  it.each(routes)(
    '%s %s exists (not an unknown route)',
    async (method, url) => {
      const res = await request(app.getHttpServer())
        [method](url)
        .set(auth())
        .send(method === 'post' ? {} : undefined);

      // Route inconnue : Nest répond 404 « Cannot GET /… ».
      expect(String(res.body?.message ?? '')).not.toMatch(
        /^Cannot (GET|POST) /,
      );
    },
  );

  it('does not capture fixed routes with a variable segment', async () => {
    const res = await request(app.getHttpServer())
      .get(`/${ACCOUNT}/reporting/tags/${OTHER}`)
      .set(auth());

    expect(String(res.body?.message ?? '')).not.toMatch(/^Cannot /);
  });
});
