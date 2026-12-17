import { ConfigService } from '@nestjs/config';
import { UnauthorizedException } from '@nestjs/common';
import { passportJwtSecret } from 'jwks-rsa';
import { SupabaseStrategy } from './supabase.strategy';
import { SupabaseAuthGuard } from './supabase-auth.guard';

jest.mock('jwks-rsa', () => ({
  passportJwtSecret: jest.fn(() => 'jwks-provider'),
}));

type KeyProvider = (
  req: unknown,
  token: string,
  done: (err: unknown, key?: unknown) => void,
) => unknown;

const build = (config: Record<string, string | undefined>) =>
  new SupabaseStrategy({
    get: (key: string) => config[key],
  } as unknown as ConfigService) as unknown as {
    _secretOrKeyProvider: KeyProvider | string;
  } & SupabaseStrategy;

const keyOf = (strategy: { _secretOrKeyProvider: KeyProvider | string }) =>
  new Promise((resolve) => {
    (strategy._secretOrKeyProvider as KeyProvider)({}, 'token', (_e, key) =>
      resolve(key),
    );
  });

describe('SupabaseStrategy : choix du mode de vérification', () => {
  beforeEach(() => jest.mocked(passportJwtSecret).mockClear());

  it('URL distante et secret fourni : HS256 avec le secret, sans JWKS', async () => {
    const strategy = build({
      SUPABASE_URL: 'https://prod.supabase.co',
      SUPABASE_JWT_SECRET: 'secret',
    });

    expect(await keyOf(strategy)).toBe('secret');
    expect(passportJwtSecret).not.toHaveBeenCalled();
  });

  it.each([
    'http://localhost:54321',
    'http://127.0.0.1:54321',
    'http://0.0.0.0:54321',
  ])('URL locale %s : JWKS même si un secret est fourni', (url) => {
    const strategy = build({
      SUPABASE_URL: url,
      SUPABASE_JWT_SECRET: 'secret',
    });

    expect(passportJwtSecret).toHaveBeenCalledWith(
      expect.objectContaining({
        cache: true,
        rateLimit: true,
        jwksUri: `${url}/auth/v1/.well-known/jwks.json`,
      }),
    );
    expect(strategy._secretOrKeyProvider).toBe('jwks-provider');
  });

  it('sans URL : JWKS', () => {
    build({ SUPABASE_JWT_SECRET: 'secret' });

    expect(passportJwtSecret).toHaveBeenCalledTimes(1);
  });

  it('URL distante sans secret : JWKS sur l’URL', () => {
    build({ SUPABASE_URL: 'https://prod.supabase.co' });

    expect(passportJwtSecret).toHaveBeenCalledWith(
      expect.objectContaining({
        jwksUri: 'https://prod.supabase.co/auth/v1/.well-known/jwks.json',
      }),
    );
  });

  it('validate : expose id et email du jeton, refuse un jeton sans sub', () => {
    const strategy = build({ SUPABASE_URL: 'https://prod.supabase.co' });

    expect(strategy.validate({ sub: 'u1', email: 'a@b.c' })).toEqual({
      id: 'u1',
      email: 'a@b.c',
    });
    expect(strategy.validate({ sub: '', email: 'a@b.c' })).toBeNull();
    expect(
      strategy.validate(undefined as unknown as { sub: string; email: string }),
    ).toBeNull();
  });
});

describe('SupabaseAuthGuard.handleRequest', () => {
  const guard = new SupabaseAuthGuard();

  it('renvoie l’utilisateur quand tout va bien', () => {
    expect(guard.handleRequest(null, { id: 'u1' })).toEqual({ id: 'u1' });
  });

  it('sans utilisateur : 401', () => {
    expect(() => guard.handleRequest(null, false)).toThrow(
      UnauthorizedException,
    );
  });

  it('erreur d’authentification : elle est relancée, même avec un utilisateur', () => {
    const error = new Error('boom');
    expect(() => guard.handleRequest(error, { id: 'u1' })).toThrow(error);
  });

  it('erreur non-Error avec utilisateur : 401', () => {
    expect(() => guard.handleRequest('boom', { id: 'u1' })).toThrow(
      UnauthorizedException,
    );
  });
});
