# README à jour, badges dynamiques et CI sur push main

## Le problème
Le README (dépôt public) affiche une version figée (2.6.0 au lieu de 4.24.5), Next.js 15 (projet en 16), « Node 20+ » (le back impose Node 24), des variables d'environnement fausses et un déploiement qui n'est plus celui utilisé (release par tag). Aucun workflow ne teste le code sur un push `main` : un test rouge n'est vu qu'au moment de la release.

## Critères d'acceptation
- [ ] CA1 — Étant donné le README sur GitHub, quand on le lit, alors les badges version, Next.js, NestJS, Tailwind, Node et Supabase sont calculés (tag git `v*`, `package.json`, `engines`) et affichent les valeurs réelles (4.24.5 au moment de l'écriture, Next.js 16, NestJS 11, Node 24). Plus aucun numéro écrit à la main dans une URL de badge.
- [ ] CA2 — Étant donné un push sur `main`, quand le workflow CI se déclenche, alors il exécute pour le back : `tsc --noEmit`, `deps:check`, `jest`, `test:e2e`, et pour le front : `tsc --noEmit`, `npm test -- --retry=1`, et finit au vert.
- [ ] CA3 — Étant donné un test back ou front en échec, quand le workflow CI tourne, alors il finit au rouge et le badge CI du README passe au rouge.
- [ ] CA4 — Étant donné le workflow CI, quand on le lit, alors il ne contient ni secret, ni authentification Firebase/Google, ni `firebase deploy` ; il ne se déclenche pas sur un tag ; les deux workflows de déploiement existants sont inchangés.
- [ ] CA5 — Étant donné le README, quand on suit « Getting Started », alors les prérequis indiquent Node 24, les variables back sont celles de `functions/.env.example` (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_JWT_SECRET`, `PORT`), les variables front sont `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, et `SUPABASE_SERVICE_ROLE_KEY` n'apparaît plus.
- [ ] CA6 — Étant donné la section « Vérification complète », quand on la compare à `PROJET.md`, alors les commandes sont les mêmes (back : tsc, deps:check, build, jest, test:e2e ; front : tsc, build, npm test ; base : `npm run test:sql`).
- [ ] CA7 — Étant donné la section « Déploiement », quand on la lit, alors elle décrit la release par tag (`npm run release:minor` / `release:patch`, workflows GitHub Hosting + Functions, `supabase db push --linked` pour les migrations) et ne présente plus `npm run deploy:all` comme voie normale.
- [ ] CA8 — Étant donné la liste des fonctionnalités et l'arborescence, quand on les compare au code, alors la « catégorisation par IA » est décrite comme règles intelligentes + prédiction (`docs/smart-rules.md`), les raccourcis clavier sont ceux de `nav-config.ts`, et l'arborescence cite `docs/`, `specs/`, `http/`, `.github/`.

## Règle critique
Le workflow CI ne déploie jamais et n'utilise aucun secret (dépôt public : un push ou une PR externe ne doit rien pouvoir publier ni lire). Vérifié par lecture du fichier avant le premier push (CA4).

## Retour arrière
Revert du commit (README et `ci.yml`) puis nouveau push ; aucune migration, aucune donnée.

## Parties sensibles
Aucune.

## Ce qui change dans l'existant
Aucune règle de `docs/`. Le `.env.example` racine (`VITE_SUPABASE_*`) est obsolète (le front lit `NEXT_PUBLIC_*`) : voir Points ouverts.

## Fichiers concernés
- À modifier : `README.md` — badges, prérequis, env, vérification, déploiement, fonctionnalités, arborescence
- À créer : `.github/workflows/ci.yml` — tests back + front sur push `main` (Node 24, `npm ci`, `--legacy-peer-deps` côté front comme `firebase-deploy.yml`), sans déploiement
- Référence (ne pas modifier) : `.github/workflows/deploy-functions.yml`, `.github/workflows/firebase-deploy.yml`, `PROJET.md`, `functions/.env.example`, `frontend/src/shared/ui/layout/nav-config.ts`, `docs/smart-rules.md`
- Tests : aucun test unitaire ; vérification = run GitHub du workflow au vert (`gh run watch <id> --exit-status`) et rendu des badges sur la page du dépôt

## Hors périmètre
- Déploiement depuis la CI sur push `main`.
- `test:sql` en CI (demande Supabase local et `psql`).
- Badge de couverture de tests.
- Traduction du README en français.

## Hypothèses
- Badges : shields.io (dynamiques : `github/v/tag`, `github/package-json/dependency-version` ou équivalent, `github/actions/workflow/status`). Non confirmé par Lucas.
- `npm run test:e2e` du back tourne en CI sans Supabase (faux dépôts, `functions/test/e2e-app.ts`), comme dans `deploy-functions.yml`.
- Badge « tests » = état du workflow CI (pas un décompte de tests).
- Le README reste en anglais.
- Le badge de licence MIT est conservé ; aucun fichier `LICENSE` racine n'a été confirmé (recherche polluée par `node_modules`).
- Le badge « version » lit le dernier tag `v*` ; `package.json` racine (4.24.5) est mis à jour par la release.

## Décisions de Lucas
- `.env.example` racine (`VITE_*`, obsolète) supprimé ; `frontend/.env.example` créé avec `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
- CI sur push `main` uniquement (pas sur les pull requests).
- `LICENSE` existe à la racine : badge MIT conservé.
