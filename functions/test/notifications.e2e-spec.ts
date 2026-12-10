import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { auth, createE2EApp, Mocks } from './e2e-app';

const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/abc';
const BODY = { endpoint: ENDPOINT, keys: { p256dh: 'pk', auth: 'ak' } };

describe('Notifications routes (e2e)', () => {
  let app: INestApplication<App>;
  let mocks: Mocks;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    ({ app, mocks } = await createE2EApp());
  });
  afterAll(() => app.close());
  beforeEach(() => jest.clearAllMocks());

  it('refuse un anonyme', async () => {
    await http().post('/notifications/subscription').send(BODY).expect(401);
    await http()
      .delete('/notifications/subscription')
      .send({ endpoint: ENDPOINT })
      .expect(401);
    await http().get('/notifications/public-key').expect(401);
    expect(mocks.pushSubscriptions.subscribe).not.toHaveBeenCalled();
  });

  it('enregistre l’abonnement de l’appareil (204)', async () => {
    await http()
      .post('/notifications/subscription')
      .set(auth())
      .send(BODY)
      .expect(204);
    expect(mocks.pushSubscriptions.subscribe).toHaveBeenCalledWith({
      endpoint: ENDPOINT,
      p256dh: 'pk',
      auth: 'ak',
    });
  });

  it.each([
    ['sans clés', { endpoint: ENDPOINT }],
    ['clés vides', { endpoint: ENDPOINT, keys: { p256dh: '', auth: 'a' } }],
    ['endpoint non https', { ...BODY, endpoint: 'http://x.example.com' }],
    [
      'hôte hors services push',
      { ...BODY, endpoint: 'https://push.example.com/x' },
    ],
    ['endpoint absent', { keys: BODY.keys }],
  ])('rejette un abonnement invalide (%s)', async (_label, body) => {
    await http()
      .post('/notifications/subscription')
      .set(auth())
      .send(body)
      .expect(400);
    expect(mocks.pushSubscriptions.subscribe).not.toHaveBeenCalled();
  });

  it('supprime l’abonnement de l’appareil (204)', async () => {
    await http()
      .delete('/notifications/subscription')
      .set(auth())
      .send({ endpoint: ENDPOINT })
      .expect(204);
    expect(mocks.pushSubscriptions.unsubscribe).toHaveBeenCalledWith(ENDPOINT);
  });

  it('rejette une suppression sans endpoint', async () => {
    await http()
      .delete('/notifications/subscription')
      .set(auth())
      .send({})
      .expect(400);
  });

  it('renvoie la clé publique VAPID', async () => {
    process.env.VAPID_PUBLIC_KEY = 'pub-key';
    const res = await http()
      .get('/notifications/public-key')
      .set(auth())
      .expect(200);
    expect(res.body).toEqual({ publicKey: 'pub-key' });
  });
});
