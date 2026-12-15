import { ForbiddenError, NotFoundError } from '../../shared/domain/errors';
import { RemoveAccountShareUseCase } from './remove-account-share.use-case';
import { AccountRepository } from '../domain/account.repository.interface';
import { AccountShareRepository } from '../domain/account-share.repository.interface';
import { Account } from '../domain/account.entity';

describe('RemoveAccountShareUseCase', () => {
  let accounts: { findById: jest.Mock };
  let shares: { delete: jest.Mock };
  let useCase: RemoveAccountShareUseCase;
  const input = { accountId: 'acc-1', shareUserId: 'guest-1' };

  beforeEach(() => {
    accounts = {
      findById: jest
        .fn()
        .mockResolvedValue(
          new Account({ id: 'acc-1', name: 'Courant', ownerId: 'owner-1' }),
        ),
    };
    shares = { delete: jest.fn().mockResolvedValue(undefined) };
    useCase = new RemoveAccountShareUseCase(
      accounts as unknown as AccountRepository,
      shares as unknown as AccountShareRepository,
    );
  });

  it('removes the share for the owner', async () => {
    await useCase.execute({ ...input, userId: 'owner-1' });
    expect(shares.delete).toHaveBeenCalledWith('acc-1', 'guest-1');
  });

  it('refuses a non-owner (403) without deleting', async () => {
    await expect(
      useCase.execute({ ...input, userId: 'other' }),
    ).rejects.toThrow(new ForbiddenError('Only owner can remove shares'));
    expect(shares.delete).not.toHaveBeenCalled();
  });

  it('answers 404 for an unknown account without deleting', async () => {
    accounts.findById.mockResolvedValue(null);
    await expect(
      useCase.execute({ ...input, userId: 'owner-1' }),
    ).rejects.toThrow(NotFoundError);
    expect(shares.delete).not.toHaveBeenCalled();
  });
});
