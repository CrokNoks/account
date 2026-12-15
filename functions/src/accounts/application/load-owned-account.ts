import { ForbiddenError, NotFoundError } from '../../shared/domain/errors';
import { Account } from '../domain/account.entity';
import { AccountRepository } from '../domain/account.repository.interface';

/**
 * Règle d'accès commune aux actions réservées au propriétaire : compte
 * introuvable → 404 (testé d'abord), propriétaire différent → 403 avec le
 * message propre à l'action. Rien n'est écrit dans les deux cas.
 */
export async function loadOwnedAccount(
  repository: AccountRepository,
  accountId: string,
  userId: string,
  forbiddenMessage: string,
): Promise<Account> {
  const account = await repository.findById(accountId);
  if (!account) throw new NotFoundError('Account not found');
  if (account.ownerId !== userId) throw new ForbiddenError(forbiddenMessage);
  return account;
}
