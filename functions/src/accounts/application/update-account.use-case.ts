import { Injectable } from '@nestjs/common';
import { Account } from '../domain/account.entity';
import { AccountRepository } from '../domain/account.repository.interface';
import { loadOwnedAccount } from './load-owned-account';

export interface UpdateAccountInput {
  accountId: string;
  userId: string;
  name?: string;
  /** Centimes ; `0n` est une valeur à appliquer, absent = inchangé. */
  initialBalance?: bigint;
}

@Injectable()
export class UpdateAccountUseCase {
  constructor(private readonly accountRepository: AccountRepository) {}

  async execute(input: UpdateAccountInput): Promise<Account> {
    const existing = await loadOwnedAccount(
      this.accountRepository,
      input.accountId,
      input.userId,
      'Only owner can update the account',
    );

    const updated = new Account({
      id: existing.id,
      ownerId: existing.ownerId,
      name: input.name ?? existing.name,
      initialBalance: input.initialBalance ?? existing.initialBalance,
      createdAt: existing.createdAt,
      updatedAt: new Date(),
    });

    await this.accountRepository.save(updated);
    return updated;
  }
}
