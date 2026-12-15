# Règles de dépendances du back (dependency-cruiser)

## Le problème
Rien n'empêche aujourd'hui une couche du back d'importer ce qu'elle ne devrait pas (le domaine qui appelle l'infra, un module qui fouille l'infra d'un autre). Les écarts s'accumulent sans bruit et bloquent le découpage en contextes. On pose des règles vérifiées par un outil, sans changer le comportement de l'API.

## Critères d'acceptation
- [ ] CA1 — Étant donné le code actuel, quand on lance la commande de vérification des dépendances (`npm run deps:check` dans `functions/`), alors elle réussit et affiche 0 violation.
- [ ] CA2 — Étant donné un import fautif temporaire (ex. un fichier de `*/domain/` qui importe un fichier de `*/infrastructure/`), quand on lance la commande, alors elle échoue en nommant le fichier et la règle violée. Même démonstration pour les 4 règles (domain, application → infra, infra d'un autre module, shared → module métier).
- [ ] CA3 — Étant donné la vérification rapide du back dans `PROJET.md`, quand on la lance, alors elle inclut la commande de dépendances et échoue si elle échoue.
- [ ] CA4 — Étant donné le workflow `.github/workflows/deploy-functions.yml`, quand une violation existe, alors le job échoue avant « Deploy to Firebase » et rien n'est déployé.
- [ ] CA5 — Étant donné la configuration, quand on la lit, alors chaque écart connu y figure nommément (fichier source → fichier cible) comme exception temporaire, avec un commentaire « à supprimer au cycle 2 » ; aucune exception générique (pas de dossier entier).
- [ ] CA6 — Étant donné `PROJET.md`, quand on le lit, alors il contient la carte des contextes (modules, couches, sens autorisé des dépendances, rôle de `shared/`, `auth/`, `supabase/`, couche de composition).
- [ ] CA7 — Étant donné le back, quand on lance la vérification complète (`tsc`, `build`, `jest`, `test:e2e`), alors tout est vert : aucun comportement ni code d'exécution modifié (seuls config, script, workflow et doc changent).

## Règle critique
Une violation nouvelle (hors exceptions listées) fait échouer la commande, et une exception listée ne la fait pas échouer. Une règle qui laisse passer silencieusement ne vaut rien : chaque règle est testée par un import fautif avant de fixer la configuration (CA2).

## Retour arrière
Revert du commit et nouvelle livraison ; aucune migration ni donnée.

## Parties sensibles
Aucune (outillage hors code d'exécution ; Lucas a délégué et demandé aucun point de contrôle).

## Ce qui change dans l'existant
Aucune règle de `docs/` modifiée. Pas de doc `docs/{module}.md` à créer : la carte va dans `PROJET.md` (`CLAUDE.md` interdit toute autre doc).

## Fichiers concernés
Schéma : pas de migration, aucun fichier SQL. Chemins vérifiés (Glob/Grep) ; dependency-cruiser n'est pas encore installé (aucun résultat dans le dépôt hors `besoin.md`).
- À créer : `functions/.dependency-cruiser.cjs` — règles + exceptions nommées
- À modifier : `functions/package.json` — devDependency `dependency-cruiser`, script `deps:check`
- À modifier : `functions/package-lock.json` — lockfile (`npm ci` en CI)
- À modifier : `.github/workflows/deploy-functions.yml` — étape « Dependency rules » après « Type check »
- À modifier : `PROJET.md` — commande dans la vérification rapide et complète du back, carte des contextes (rubrique Stack)

## Règles à implémenter (périmètre : `functions/src`, specs comprises)
1. `*/domain/` n'importe que : son propre `domain/` (y compris les specs), `shared/domain/`, le `domain/` d'un autre module (voir décision), les paquets externes. Jamais `application/`, `infrastructure/`, ni la composition.
2. `*/application/` n'importe jamais `infrastructure/` (du même module ou d'un autre).
3. Un fichier d'un module n'importe pas l'`infrastructure/` d'un autre module (`shared/infrastructure/`, `auth/` et `supabase/` sont autorisés : infra transverse).
4. `shared/` n'importe aucun module métier (accounts, budgets, categories, notifications, periods, recurring, reporting, smart-rules, tags, transactions).
- Composition : `*.module.ts`, `app.module.ts`, `main.ts`, `app.controller.ts` peuvent tout importer (donc `shared/account-references.module.ts` → modules `categories`, `tags`, `periods` est autorisé).
- `application` → `application` d'un autre module (ex. transactions → periods/smart-rules) et `infrastructure` → `application`/`domain` d'un autre module restent autorisés : le besoin ne les interdit pas.

## Exceptions temporaires (à supprimer au cycle 2)
Écarts connus donnés par Lucas :
1. `transactions/domain/recurring-attachment.ts`, `recurring-attachment.spec.ts`, `transaction.repository.interface.ts` → `reporting/domain/period-window` : couvert par la décision domain→domain (voir ci-dessous) ; pas une exception, mais à traiter au cycle 2 (le noyau `period-window` devrait remonter dans `shared/domain`).
2. `reporting/infrastructure/reporting.controller.ts` → `periods/infrastructure/periods.controller` (`BudgetInitDto`).
3. `periods/infrastructure/supabase-period.repository.ts` → `budgets/infrastructure/budget-payload` et `transactions/infrastructure/transaction-payload`.
4. `shared/application/account-references.service.ts` (et son `.spec.ts`) → `tags/domain/tag.repository.interface` et `categories/domain/category.repository.interface`.
5. `transactions/infrastructure/transaction-response.mapper.ts` → `periods/application/apply-period-switch.service` : application d'un autre module, **autorisé** par les règles ci-dessus (pas une exception ; idem `transaction-response.dto.ts`, `bulk-transactions.dto.ts`).

Écarts trouvés dans le code en plus (ajoutés, nommés) :
6. `transactions/infrastructure/dto/transaction.dto.ts` → `accounts/infrastructure/ignored-legacy-field.decorator` (règle 3).
7. `reporting/domain/period-window.spec.ts` → `reporting/application/get-period-stats.use-case` (règle 1, test de domaine qui importe l'application).

Le développeur lance l'outil sur le code actuel : toute violation réelle non listée ici est ajoutée nommément, jamais par un motif large, et signalée dans le compte rendu.

## Décisions (déléguées par Lucas)
- **domain → domain d'un autre module : accepté.** 18 imports en `domain/` ou `domain/*.spec.ts` (grep) : `reporting/domain` → categories, accounts, periods, budgets, transactions ; `periods/domain` → budgets, transactions ; `transactions/domain` → reporting. C'est le noyau partagé ; les interdire ferait de la liste d'exceptions presque tout le domaine. La règle devient : « domain → domain (propre ou d'un autre module) + `shared/domain`, jamais application/infra ». Cela précise la règle du besoin (« seulement domain du module + shared/domain »), qui est assouplie sur ce point.
- Les specs suivent les mêmes règles que le code ; seule exception de spec : le n°7.
- `test/` (e2e, hors `src/`) n'est pas analysé : il monte tous les modules avec de faux dépôts.
- `auth/` et `supabase/` : infrastructure transverse, importables par tous.

## Hors périmètre
Corriger les écarts (cycle 2), déplacer `period-window` vers `shared/domain`, règles côté front, règles sur les cycles d'imports entre modules.

## Hypothèses
- Outil : `dependency-cruiser` en devDependency, lancé sur `src` avec `tsconfig.json` ; compatible Node 24.
- Le comptage domain→domain (18) vient d'un grep sur `../../{module}/domain` ; le développeur le revérifie avec l'outil.
- Le front n'est pas touché ; `firebase-deploy.yml` (front) non modifié.
- Pas de nouveau test jest : la vérification est la commande elle-même, démontrée par imports fautifs (CA2), non committés.

## Points ouverts
Aucun.
