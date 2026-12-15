# Fiche projet — account-v2

Tout ce qui est propre à ce projet (stack, commandes, environnement, déploiement). Le workflow (`.claude/`) est générique et renvoie ici. Importée par `CLAUDE.md`.

## Stack

- **Back** (`functions/`) : NestJS 11 + TypeScript, déployé en Firebase Functions (`europe-west1`). Pas d'ORM.
  - Un module par domaine (`functions/src/{domaine}/`) : `domain/` (règles pures), `application/` (cas d'usage `*.use-case.ts`), `infrastructure/` (controller, DTO `class-validator`, dépôt `supabase-*.repository.ts`). Tests `*.spec.ts` à côté.
  - **Carte des contextes** (règles vérifiées par `npm run deps:check`, config `functions/.dependency-cruiser.cjs`, specs comprises) :
    - Modules métier : accounts, account-references (validation catégories/étiquettes d'un compte, utilisée par plusieurs modules), budgets, categories, notifications, periods, recurring, reporting, smart-rules, tags, transactions. Couches : `domain/` → `application/` → `infrastructure/`.
    - `domain/` n'importe que des `domain/` (le sien, `shared/domain/`, celui d'un autre module : noyau partagé accepté). Jamais application, infrastructure ni composition.
    - `application/` n'importe jamais `infrastructure/` ; l'`application/` d'un autre module reste permise.
    - Un module n'importe pas l'`infrastructure/` d'un autre module.
    - `shared/` : noyau commun (domain, infrastructure transverses), n'importe aucun module métier. `auth/` et `supabase/` : infrastructure transverse, importables par tous.
    - Composition (`*.module.ts`, `app.module.ts`, `main.ts`, `app.controller.ts`) : peut tout importer.
    - Aucune exception : toute violation fait échouer la commande. Ce qui sert à plusieurs modules (fenêtre de période, DTO `BudgetInitDto`, payloads SQL, décorateurs) vit dans `shared/`.
  - Accès aux données par supabase-js (PostgREST) dans les dépôts. Une valeur utilisateur n'est jamais concaténée dans un filtre PostgREST (`.or()`, `imatch`) sans échappement (`transactions/infrastructure/search-filter.ts`).
  - Plusieurs écritures liées = une fonction SQL appelée par `.rpc()` (une seule transaction base), dans une migration.
  - Colonnes en snake_case en base (`account_id`), camelCase dans l'API (`accountId`) ; le mapping est dans le dépôt. Montants en centimes (`BIGINT`), renvoyés en texte par l'API.
  - Routes sans préfixe global : `POST /{accountId}/transactions`, `GET /accounts`…
- **Front** (`frontend/`) : Next.js 16 App Router, déployé sur Firebase Hosting.
  - Composants client (`'use client'`) + React Query ; pas de Server Action ni de lecture côté serveur. La logique métier reste dans l'API.
  - Routes : `src/app/[locale]/(dashboard)/{écran}/page.tsx` ; i18n `next-intl`, textes dans `messages/fr.json` et `messages/en.json`.
  - Par domaine, `src/features/{domaine}/` : `api/` (hooks `use-*.ts` via `@/shared/api/api-client`), `model/` (fonctions pures), `ui/` (composants). Composants génériques dans `src/components/ui/`.
  - Erreurs des mutations : toast global, sauf `meta: { skipGlobalErrorToast: true }`.
  - Pensé mobile d'abord (Lucas saisit surtout sur son téléphone).
- **Base** : Supabase (PostgreSQL + auth). Migrations dans `supabase/migrations/`, tests SQL dans `supabase/tests/*_test.sql`.

## Commandes

- **Vérification rapide** (à chaque commit) :
  - back : `cd functions && npx tsc --noEmit && npm run deps:check && npx jest <fichiers>`
  - front : `cd frontend && npx tsc --noEmit && npx vitest run <fichiers>`
- **Vérification complète** (une fois avant le garde-fou), toutes au vert :
  - back : `npx tsc --noEmit`, `npm run deps:check`, `npm run build`, `npx jest`, `npm run test:e2e` (dans `functions/`, Supabase local démarré)
  - front : `npx tsc --noEmit`, `npm run build`, `npm test` (dans `frontend/`). `import/page.test.tsx` est instable en suite complète (dépassement de délai) : le relancer seul avant de conclure.
  - base : `npm run test:sql` (à la racine ; il faut `psql`).
- **Tests e2e du back** : l'application de test est montée par `functions/test/e2e-app.ts` avec des faux dépôts. Une nouvelle méthode de dépôt doit y avoir son faux, sinon les e2e cassent sans bruit.

## Lancer en local

- Base : `supabase start` (API `http://127.0.0.1:54321`, Postgres `127.0.0.1:54322`). `supabase status` donne la clé anon.
- API : `cd functions && npm run start` (port `PORT` de `functions/.env`, 8080 par défaut ; un autre port libre via `PORT=…`).
- Front : `cd frontend && npx next dev -p 3000` (il vise l'API `http://localhost:8080`, voir `frontend/.env.local`).
- Utilisateur jetable : inscription sur l'auth locale (`POST http://127.0.0.1:54321/auth/v1/signup`, en-tête `apikey`), sans confirmation d'e-mail. Jamais de vrai compte.

## Vérification réelle

- **API** : fichier httpYac `http/{slug}.http`, committé avec la fonctionnalité. Lancement : `npx httpyac send --all http/{slug}.http --var port=<PORT> --var anon=<clé anon>`. Acteurs à couvrir : l'appelant légitime, un autre utilisateur connecté, un anonyme (des comptes partagés en lecture seule existent).
- **Écrans** : Playwright (Chromium installé), script jetable dans le scratchpad, lancé avec `NODE_PATH=frontend/node_modules`, sur le front et l'API lancés en local. Il n'y a plus de recette ni de cible `npm run e2e`.

## Déploiement

Autorisé sans demander après vérification complète au vert ; prévenir Lucas après coup.

- `git push` sur `main` (règle « PR obligatoire » contournée, accepté ; jamais de push forcé).
- `npm run release:minor` (fonctionnalité) ou `npm run release:patch` (correctif), à la racine : le tag lance les workflows GitHub « Deploy to Firebase Hosting » et « Deploy Functions to Firebase ». `release:major` seulement sur ordre de Lucas.
- Chaque workflow ne teste et ne déploie son app que si elle a changé depuis le tag `v*` précédent (back : `tsc`, `jest`, `test:e2e` ; front : `tsc`, `npm test -- --retry=1`) ; un test rouge bloque le déploiement. Sinon, les étapes après la détection sont sautées et rien n'est déployé. Après un échec, relancer à la main (`gh workflow run <workflow> --ref main`, qui teste et déploie tout) : le tag suivant ne voit que ses propres changements.
- Suivi : `gh run list`, `gh run watch <id> --exit-status`. On ne dit « en prod » qu'une fois les deux workflows finis au vert.
- Migration : `supabase db push --linked` une fois le back déployé, puis vérifier avec `supabase migration list`.
