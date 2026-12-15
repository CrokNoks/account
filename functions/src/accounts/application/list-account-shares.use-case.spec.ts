import { ForbiddenError, NotFoundError } from '../../shared/domain/errors';
import { ListAccountSharesUseCase } from './list-account-shares.use-case';
import { AccountRepository } from '../domain/account.repository.interface';
import { AccountShareRepository } from '../domain/account-share.repository.interface';
import { Account } from '../domain/account.entity';
import { AccountShare } from '../domain/account-share.entity';

describe('ListAccountSharesUseCase', () => {
  let accounts: { findById: jest.Mock };
  let shares: { findAllByAccount: jest.Mock };
  let useCase: ListAccountSharesUseCase;

  beforeEach(() => {
    accounts = {
      findById: jest
        .fn()
        .mockResolvedValue(
          new Account({ id: 'acc-1', name: 'Courant', ownerId: 'owner-1' }),
        ),
    };
    shares = { findAllByAccount: jest.fn().mockResolvedValue([]) };
    useCase = new ListAccountSharesUseCase(
      accounts as unknown as AccountRepository,
      shares as unknown as AccountShareRepository,
    );
  });

  it('returns the shares for the owner', async () => {
    const list = [
      new AccountShare({
        accountId: 'acc-1',
        userId: 'guest-1',
        permission: 'read',
      }),
    ];
    shares.findAllByAccount.mockResolvedValue(list);

    await expect(
      useCase.execute({ accountId: 'acc-1', userId: 'owner-1' }),
    ).resolves.toBe(list);
    expect(shares.findAllByAccount).toHaveBeenCalledWith('acc-1');
  });

  it('refuses a non-owner (403) without reading the shares', async () => {
    await expect(
      useCase.execute({ accountId: 'acc-1', userId: 'other' }),
    ).rejects.toThrow(new ForbiddenError('Only owner can list shares'));
    expect(shares.findAllByAccount).not.toHaveBeenCalled();
  });

  it('answers 404 for an unknown account, before any ownership check', async () => {
    accounts.findById.mockResolvedValue(null);

    await expect(
      useCase.execute({ accountId: 'nope', userId: 'owner-1' }),
    ).rejects.toThrow(NotFoundError);
    expect(shares.findAllByAccount).not.toHaveBeenCalled();
  });
});
