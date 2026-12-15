import { Injectable } from '@nestjs/common';
import { AccountRepository } from '../domain/account.repository.interface';
import { AccountShareRepository } from '../domain/account-share.repository.interface';
import { loadOwnedAccount } from './load-owned-account';

@Injectable()
export class RemoveAccountShareUseCase {
  constructor(
    private readonly accountRepository: AccountRepository,
    private readonly accountShareRepository: AccountShareRepository,
  ) {}

  async execute(input: {
    accountId: string;
    userId: string;
    shareUserId: string;
  }): Promise<void> {
    await loadOwnedAccount(
      this.accountRepository,
      input.accountId,
      input.userId,
      'Only owner can remove shares',
    );
    await this.accountShareRepository.delete(
      input.accountId,
      input.shareUserId,
    );
  }
}
