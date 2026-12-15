import { ForbiddenError, NotFoundError } from '../../shared/domain/errors';
import { UpdateAccountUseCase } from './update-account.use-case';
import { AccountRepository } from '../domain/account.repository.interface';
import { Account } from '../domain/account.entity';

describe('UpdateAccountUseCase', () => {
  let accounts: { findById: jest.Mock; save: jest.Mock };
  let useCase: UpdateAccountUseCase;
  const createdAt = new Date('2026-01-01T00:00:00Z');

  beforeEach(() => {
    accounts = {
      findById: jest.fn().mockResolvedValue(
        new Account({
          id: 'acc-1',
          name: 'Courant',
          ownerId: 'owner-1',
          initialBalance: 5000n,
          createdAt,
          updatedAt: createdAt,
        }),
      ),
      save: jest.fn().mockResolvedValue(undefined),
    };
    useCase = new UpdateAccountUseCase(
      accounts as unknown as AccountRepository,
    );
  });

  it('merges the given fields, keeps the others and refreshes updatedAt', async () => {
    const result = await useCase.execute({
      accountId: 'acc-1',
      userId: 'owner-1',
      name: 'Épargne',
    });

    expect(result.name).toBe('Épargne');
    expect(result.initialBalance).toBe(5000n);
    expect(result.ownerId).toBe('owner-1');
    expect(result.createdAt).toBe(createdAt);
    expect(result.updatedAt.getTime()).toBeGreaterThan(createdAt.getTime());
    expect(accounts.save).toHaveBeenCalledWith(result);
  });

  it('leaves name and balance unchanged when absent', async () => {
    const result = await useCase.execute({
      accountId: 'acc-1',
      userId: 'owner-1',
    });
    expect(result.name).toBe('Courant');
    expect(result.initialBalance).toBe(5000n);
  });

  it('applies an initialBalance of 0', async () => {
    const result = await useCase.execute({
      accountId: 'acc-1',
      userId: 'owner-1',
      initialBalance: 0n,
    });
    expect(result.initialBalance).toBe(0n);
  });

  it('refuses a non-owner (403) without saving', async () => {
    await expect(
      useCase.execute({ accountId: 'acc-1', userId: 'other', name: 'X' }),
    ).rejects.toThrow(new ForbiddenError('Only owner can update the account'));
    expect(accounts.save).not.toHaveBeenCalled();
  });

  it('answers 404 for an unknown account without saving', async () => {
    accounts.findById.mockResolvedValue(null);
    await expect(
      useCase.execute({ accountId: 'nope', userId: 'owner-1', name: 'X' }),
    ).rejects.toThrow(NotFoundError);
    expect(accounts.save).not.toHaveBeenCalled();
  });
});
