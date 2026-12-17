import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { auth, createE2EApp, Mocks, USER } from './e2e-app';
import { Account } from '../src/accounts/domain/account.entity';
import { AccountShare } from '../src/accounts/domain/account-share.entity';

const ENTITY_KEYS = [
  'createdAt',
  'id',
  'initialBalance',
  'name',
  'ownerId',
  'updatedAt',
];

describe('Accounts and sharing routes (e2e)', () => {
  let app: INestApplication<App>;
  let mocks: Mocks;
  const http = () => request(app.getHttpServer());

  const account = (ownerId = USER.id) =>
    new Account({
      id: '00000000-0000-4000-8000-000000000101',
      name: 'Courant',
      ownerId,
      initialBalance: BigInt(150000),
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    });

  beforeAll(async () => {
    ({ app, mocks } = await createE2EApp());
  });

  afterAll(() => app.close());

  beforeEach(() => {
    jest.clearAllMocks();
    mocks.accounts.findById.mockResolvedValue(account());
    mocks.accounts.save.mockResolvedValue(undefined);
    mocks.shares.save.mockResolvedValue(undefined);
    mocks.shares.delete.mockResolvedValue(undefined);
    mocks.users.findByEmail.mockResolvedValue({
      id: '00000000-0000-4000-8000-000000000105',
      email: 'guest@example.com',
    });
  });

  it('GET /accounts lists the accessible accounts with string balances', async () => {
    mocks.accounts.findAllForUser.mockResolvedValue([account()]);

    const res = await http().get('/accounts').set(auth()).expect(200);

    expect(res.body).toEqual([
      expect.objectContaining({
        id: '00000000-0000-4000-8000-000000000101',
        ownerId: USER.id,
        initialBalance: '150000',
        createdAt: '2026-01-01T00:00:00.000Z',
      }),
    ]);
  });

  it('GET /accounts tells the caller permission on each account (owner, write, read)', async () => {
    const other = '00000000-0000-4000-8000-000000000104';
    const shared = (id: string) =>
      new Account({ id, name: id, ownerId: other });
    mocks.accounts.findAllForUser.mockResolvedValue([
      account(),
      shared('00000000-0000-4000-8000-000000000201'),
      shared('00000000-0000-4000-8000-000000000202'),
      shared('00000000-0000-4000-8000-000000000203'),
    ]);
    mocks.shares.findAllByAccount.mockImplementation((id: string) =>
      Promise.resolve(
        id.endsWith('201')
          ? [{ userId: USER.id, permission: 'write' }]
          : id.endsWith('202')
            ? [
                { userId: other, permission: 'write' },
                { userId: USER.id, permission: 'read' },
              ]
            : [],
      ),
    );

    const res = await http().get('/accounts').set(auth()).expect(200);

    expect(
      (res.body as Array<{ permission: string }>).map((a) => a.permission),
    ).toEqual(['owner', 'write', 'read', 'read']);
  });

  describe('legacy `description` sent by a cached front', () => {
    it('POST /accounts succeeds and neither stores nor returns description', async () => {
      const res = await http()
        .post('/accounts')
        .set(auth())
        .send({ name: 'Courant', description: 'Perso', initialBalance: '0' })
        .expect(201);

      expect(res.body).not.toHaveProperty('description');
      const [[saved]] = mocks.accounts.save.mock.calls as [Account][];
      expect(Object.keys(saved).sort()).toEqual(ENTITY_KEYS);
      expect(saved.name).toBe('Courant');
    });

    it('PATCH /accounts/:id updates the other fields and ignores description', async () => {
      const res = await http()
        .patch('/accounts/00000000-0000-4000-8000-000000000101')
        .set(auth())
        .send({ name: 'Renommé', description: 'Perso' })
        .expect(200);

      expect(res.body).toMatchObject({ name: 'Renommé' });
      expect(res.body).not.toHaveProperty('description');
      const [[saved]] = mocks.accounts.save.mock.calls as [Account][];
      expect(Object.keys(saved).sort()).toEqual(ENTITY_KEYS);
      expect(saved.name).toBe('Renommé');
    });

    it('GET /accounts never returns description', async () => {
      mocks.accounts.findAllForUser.mockResolvedValue([account()]);
      const res = await http().get('/accounts').set(auth()).expect(200);
      expect((res.body as unknown[])[0]).not.toHaveProperty('description');
    });

    it('PATCH /accounts/:id still rejects other unknown fields (400)', async () => {
      await http()
        .patch('/accounts/00000000-0000-4000-8000-000000000101')
        .set(auth())
        .send({ name: 'X', type: 'checking' })
        .expect(400);
      expect(mocks.accounts.save).not.toHaveBeenCalled();
    });

    it('PATCH /accounts/:id answers 404 to a user with no access at all (RLS hides the account), nothing written', async () => {
      mocks.accounts.findById.mockResolvedValue(null);
      await http()
        .patch('/accounts/00000000-0000-4000-8000-000000000101')
        .set(auth())
        .send({ name: 'X', description: 'Perso' })
        .expect(404);
      expect(mocks.accounts.save).not.toHaveBeenCalled();
    });
  });

  describe('POST /accounts/:id/shares', () => {
    it('shares the account on behalf of the authenticated user', async () => {
      await http()
        .post('/accounts/00000000-0000-4000-8000-000000000101/shares')
        .set(auth())
        .send({ email: 'guest@example.com', permission: 'write' })
        .expect(201, { success: true });

      const [[share]] = mocks.shares.save.mock.calls as [AccountShare][];
      expect(share).toMatchObject({
        accountId: '00000000-0000-4000-8000-000000000101',
        userId: '00000000-0000-4000-8000-000000000105',
        permission: 'write',
      });
    });
  });

  describe('DELETE /accounts/:id/shares/:userId', () => {
    it('removes the share when the authenticated user is the owner', async () => {
      await http()
        .delete(
          '/accounts/00000000-0000-4000-8000-000000000101/shares/00000000-0000-4000-8000-000000000105',
        )
        .set(auth())
        .expect(204);

      expect(mocks.shares.delete).toHaveBeenCalledWith(
        '00000000-0000-4000-8000-000000000101',
        '00000000-0000-4000-8000-000000000105',
      );
    });
  });

  describe('GET /accounts/:id/shares', () => {
    it('lists the shares for the owner', async () => {
      mocks.shares.findAllByAccount.mockResolvedValue([]);

      await http()
        .get('/accounts/00000000-0000-4000-8000-000000000101/shares')
        .set(auth())
        .expect(200, []);
    });
  });
});
