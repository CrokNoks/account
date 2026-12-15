import { GetAccountsUseCase } from './get-accounts.use-case';
import { AccountRepository } from '../domain/account.repository.interface';
import { AccountShareRepository } from '../domain/account-share.repository.interface';
import { Account } from '../domain/account.entity';
import { AccountShare } from '../domain/account-share.entity';

describe('GetAccountsUseCase', () => {
  let repository: jest.Mocked<AccountRepository>;
  let shares: { findAllByAccount: jest.Mock };
  let useCase: GetAccountsUseCase;

  beforeEach(() => {
    repository = {
      save: jest.fn(),
      findAllForUser: jest.fn(),
      findById: jest.fn(),
    };
    shares = { findAllByAccount: jest.fn().mockResolvedValue([]) };
    useCase = new GetAccountsUseCase(
      repository,
      shares as unknown as AccountShareRepository,
    );
  });

  it('returns the accounts of the repository in order', async () => {
    repository.findAllForUser.mockResolvedValue([
      new Account({ id: 'acc-1', name: 'Main', ownerId: 'me' }),
      new Account({ id: 'acc-2', name: 'Savings', ownerId: 'me' }),
    ]);

    const result = await useCase.execute('me');

    expect(result.map((r) => r.account.id)).toEqual(['acc-1', 'acc-2']);
    expect(repository.findAllForUser).toHaveBeenCalled();
  });

  it('gives owner on own accounts without reading shares', async () => {
    repository.findAllForUser.mockResolvedValue([
      new Account({ id: 'acc-1', name: 'Main', ownerId: 'me' }),
    ]);

    const result = await useCase.execute('me');

    expect(result[0].permission).toBe('owner');
    expect(shares.findAllByAccount).not.toHaveBeenCalled();
  });

  it('gives the share permission on a shared account (one read per account)', async () => {
    repository.findAllForUser.mockResolvedValue([
      new Account({ id: 'acc-w', name: 'W', ownerId: 'other' }),
      new Account({ id: 'acc-r', name: 'R', ownerId: 'other' }),
    ]);
    shares.findAllByAccount.mockImplementation((id: string) =>
      Promise.resolve([
        new AccountShare({
          accountId: id,
          userId: 'someone-else',
          permission: 'write',
        }),
        new AccountShare({
          accountId: id,
          userId: 'me',
          permission: id === 'acc-w' ? 'write' : 'read',
        }),
      ]),
    );

    const result = await useCase.execute('me');

    expect(result.map((r) => r.permission)).toEqual(['write', 'read']);
    expect(shares.findAllByAccount).toHaveBeenCalledTimes(2);
  });

  it('defaults to read when no share is found for the caller', async () => {
    repository.findAllForUser.mockResolvedValue([
      new Account({ id: 'acc-1', name: 'X', ownerId: 'other' }),
    ]);

    const result = await useCase.execute('me');

    expect(result[0].permission).toBe('read');
    expect(shares.findAllByAccount).toHaveBeenCalledTimes(1);
  });
});
