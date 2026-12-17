import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as jwt from 'jsonwebtoken';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { AccountRepository } from '../src/accounts/domain/account.repository.interface';
import { AccountShareRepository } from '../src/accounts/domain/account-share.repository.interface';
import { UserRepository } from '../src/accounts/domain/user.repository.interface';
import { BudgetRepository } from '../src/budgets/domain/budget.repository.interface';
import { CategoryRepository } from '../src/categories/domain/category.repository.interface';
import { PeriodRepository } from '../src/periods/domain/period.repository.interface';
import { RecurringTransactionRepository } from '../src/recurring/domain/recurring-transaction.repository.interface';
import { TagRepository } from '../src/tags/domain/tag.repository.interface';
import { TransactionRepository } from '../src/transactions/domain/transaction.repository.interface';
import { SmartRuleRepository } from '../src/smart-rules/domain/smart-rule.repository.interface';
import { IgnoredAnomalyRepository } from '../src/reporting/domain/ignored-anomaly.repository.interface';
import { PushSubscriptionRepository } from '../src/notifications/domain/push-subscription.repository.interface';
import { globalPipes } from '../src/shared/infrastructure/route-id.pipe';
import { globalFilters } from '../src/shared/infrastructure/validation-log.filter';

// Doit correspondre à test/e2e-env.ts
const JWT_SECRET = 'e2e-secret';

export const USER = {
  id: '00000000-0000-4000-8000-000000000106',
  email: 'user@example.com',
};

export function token(
  payload: Record<string, unknown> = { sub: USER.id, email: USER.email },
  options: jwt.SignOptions = { expiresIn: '1h' },
  secret = JWT_SECRET,
): string {
  return jwt.sign(payload, secret, { algorithm: 'HS256', ...options });
}

export const auth = () => ({ Authorization: `Bearer ${token()}` });

/** Mock dont chaque méthode appelée est un jest.fn créé à la demande. */
export type Mocked = Record<string, jest.Mock>;

function mock(groupedReads = false): Mocked {
  const fns: Mocked = {};
  return new Proxy(fns, {
    get(target, prop) {
      // Nest teste ces propriétés (promesse, hooks de cycle de vie) : ne pas les simuler.
      if (typeof prop !== 'string' || prop === 'then' || prop.startsWith('on'))
        return undefined;
      target[prop] ??= jest.fn();
      // Lecture groupée (AccountReferencesService) : sans configuration du test, même
      // réponse que findById id par id (résultats non nuls). Réinstallé à chaque accès
      // car jest.resetAllMocks() des tests efface l'implémentation par défaut.
      if (
        groupedReads &&
        prop === 'findByIds' &&
        !target[prop].getMockImplementation()
      ) {
        target[prop].mockImplementation(async (ids: string[]) =>
          (
            await Promise.all(
              ids.map((id) => target.findById(id) as Promise<unknown>),
            )
          ).filter(Boolean),
        );
      }
      return target[prop];
    },
  });
}

export const REPOSITORIES = {
  accounts: AccountRepository,
  shares: AccountShareRepository,
  users: UserRepository,
  budgets: BudgetRepository,
  categories: CategoryRepository,
  periods: PeriodRepository,
  recurring: RecurringTransactionRepository,
  tags: TagRepository,
  transactions: TransactionRepository,
  smartRules: SmartRuleRepository,
  ignoredAnomalies: IgnoredAnomalyRepository,
  pushSubscriptions: PushSubscriptionRepository,
} as const;

export type Mocks = Record<keyof typeof REPOSITORIES, Mocked>;

export async function createE2EApp(): Promise<{
  app: INestApplication<App>;
  mocks: Mocks;
}> {
  const mocks = Object.fromEntries(
    Object.keys(REPOSITORIES).map((k) => [
      k,
      mock(k === 'categories' || k === 'tags'),
    ]),
  ) as Mocks;

  // Sans catégorie déclencheuse (réglage vide par défaut) la bascule de période ne fait rien.
  mocks.categories.findAllByAccount.mockResolvedValue([]);

  let builder = Test.createTestingModule({ imports: [AppModule] });
  for (const [key, provider] of Object.entries(REPOSITORIES)) {
    builder = builder
      .overrideProvider(provider)
      .useValue(mocks[key as keyof Mocks]);
  }

  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<INestApplication<App>>({
    logger: false,
  });
  // Même configuration que createNestServer (src/main.ts)
  app.useGlobalPipes(...globalPipes());
  app.useGlobalFilters(...globalFilters());
  // Écoute une seule fois sur un port éphémère : sans cela, supertest ouvre puis
  // ferme un serveur par requête (app.listen(0) / server.close()) et une requête
  // sur quelques milliers échoue en « socket hang up » sous charge.
  await app.listen(0, '127.0.0.1');
  return { app, mocks };
}
