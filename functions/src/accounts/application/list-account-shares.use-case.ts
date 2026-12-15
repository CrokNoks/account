import { Injectable } from '@nestjs/common';
import { AccountRepository } from '../domain/account.repository.interface';
import { AccountShareRepository } from '../domain/account-share.repository.interface';
import { AccountShare } from '../domain/account-share.entity';
import { loadOwnedAccount } from './load-owned-account';

@Injectable()
export class ListAccountSharesUseCase {
  constructor(
    private readonly accountRepository: AccountRepository,
    private readonly accountShareRepository: AccountShareRepository,
  ) {}

  async execute(input: {
    accountId: string;
    userId: string;
  }): Promise<AccountShare[]> {
    await loadOwnedAccount(
      this.accountRepository,
      input.accountId,
      input.userId,
      'Only owner can list shares',
    );
    return this.accountShareRepository.findAllByAccount(input.accountId);
  }
}
