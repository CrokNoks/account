import { Account } from '../domain/account.entity';
import { AccountRepository } from '../domain/account.repository.interface';
import { AccountShareRepository } from '../domain/account-share.repository.interface';

export type AccountPermission = 'owner' | 'write' | 'read';

export interface AccountWithPermission {
  account: Account;
  permission: AccountPermission;
}

export class GetAccountsUseCase {
  constructor(
    private readonly accountRepository: AccountRepository,
    private readonly accountShareRepository: AccountShareRepository,
  ) {}

  async execute(userId: string): Promise<AccountWithPermission[]> {
    const accounts = await this.accountRepository.findAllForUser();
    return Promise.all(
      accounts.map(async (account) => ({
        account,
        permission: await this.permissionOf(account, userId),
      })),
    );
  }

  /** Droit de l'appelant sur le compte : propriétaire, sinon son partage ; `read` par prudence. */
  private async permissionOf(
    account: Account,
    userId: string,
  ): Promise<AccountPermission> {
    if (account.ownerId === userId) return 'owner';
    const shares = await this.accountShareRepository.findAllByAccount(
      account.id,
    );
    return shares.find((s) => s.userId === userId)?.permission === 'write'
      ? 'write'
      : 'read';
  }
}
