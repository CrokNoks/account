# Contrôleur des transactions allégé (C1)

## Le problème
`transactions.controller.ts` fait 775 lignes : 15 DTO, la logique de modification (`update()`, ~80 lignes) et la construction de la fenêtre de période de `findAll`. Pour toucher une règle de modification, il faut lire tout le fichier, et la logique n'est testable qu'en e2e. La création, elle, a déjà son cas d'usage (`CreateTransactionUseCase`).

## Critères d'acceptation
- [ ] CA1 — Étant donné une modification `PATCH /:accountId/transactions/:id`, quand elle est traitée, alors `update()` du contrôleur ne fait que : refuser les `null`, convertir date et montant, appeler `UpdateTransactionUseCase` (`application/`), mettre en forme la réponse. Toute la logique (lecture + appartenance, références, `resolvePending`, fusion des champs fournis, virement, sortie du pending + bascule, enregistrement) est dans le cas d'usage.
- [ ] CA2 — Étant donné les mêmes requêtes qu'avant, quand on modifie une transaction, alors réponses et erreurs sont identiques et dans le même ordre : `null` sur un champ non nullable → 400 ; transaction inconnue ou d'un autre compte → 404 ; catégorie/tag hors compte → 400 ; côté de virement → `UpdateTransferUseCase` sans bascule ; sortie du pending d'une paie → date du jour + `periodSwitch` dans la réponse ; sinon `save`.
- [ ] CA3 — Étant donné `GET /:accountId/transactions?periodId=…`, quand la liste est demandée, alors la fenêtre de période (lecture de la période, appartenance au compte, catégories, `toWindowPeriod`) n'est plus construite dans le contrôleur ; mêmes résultats, période inconnue ou d'un autre compte → 404, dates saisies toujours en ET avec la fenêtre.
- [ ] CA4 — Étant donné les DTO, quand on ouvre `functions/src/transactions/infrastructure/dto/`, alors toutes les classes DTO (corps, query, réponses) y sont, avec les mêmes noms de classe ; `MAX_TRANSACTION_DESCRIPTION` et `MAX_PREDICTIONS_PER_REQUEST` y vivent aussi.
- [ ] CA5 — Étant donné le document Swagger (`/api-json`) généré avant et après le refactor, quand on les compare, alors ils sont identiques (routes, schémas, noms).
- [ ] CA6 — Étant donné la suite e2e (`npm run test:e2e`) et les tests unitaires, quand on les lance, alors ils passent sans modification des e2e existants ; `transactions.controller.ts` fait moins de 250 lignes.

## Règle critique
**L'ordre des contrôles de la modification ne change pas** : `null` refusé (400) avant toute lecture, puis 404, puis références (400), puis virement, puis bascule/enregistrement. Testée avant le code : un test du cas d'usage (spec unitaire, dépôts simulés) qui fixe cet ordre (rien n'est lu ni écrit après le premier refus) et la sortie du pending d'une paie ; `validation.e2e-spec.ts` et `transactions.e2e-spec.ts` servent de filet inchangé.

## Mesure d'impact
- Indicateur qui doit bouger : taille de `transactions.controller.ts` (775 → < 250 lignes) ; `update()` réduit à un appel au cas d'usage.
- Équipe qui en profite : Performance (changer une règle de modification sans relire 775 lignes).
- Comment on le mesure : `wc -l` du contrôleur avant/après ; diff du document Swagger vide ; e2e verts.

## Exploitation
- Rien de nouveau à voir en prod : aucune nouvelle ligne de journal, comportement identique.
- Retour arrière : `git revert` des commits du cycle (aucune donnée ni migration touchée).
- Feature flag : non (refactor sans changement de comportement, filet e2e + diff Swagger).

## Parties sensibles
Aucune (confirmé par Lucas dans `besoin.md` : « aucun calcul ni algorithme modifié »). Seule une nouvelle brique applicative est ajoutée (`UpdateTransactionUseCase`), sur le modèle de `CreateTransactionUseCase`.

## Ce qui change dans l'existant
Aucune règle de `docs/transactions.md` ni de `docs/periods.md` n'est modifiée. Seules les références de fichier/ligne de la doc (`transactions.controller.ts:…`, DTO) seront à recaler par le documentaliste.

Chemins qui exposent la règle déplacée (modification d'une transaction) : seul `PATCH /:id` est concerné ; la modification en lot (`PATCH /bulk`, `BulkUpdateTransactionsUseCase`) a sa propre logique, hors périmètre. Chemins de lecture avec fenêtre de période : seul `GET /` du contrôleur la construit (grep `toWindowPeriod` dans le contrôleur) ; `GetTransactionsByAccountUseCase` est exporté par le module, ses autres appelants ne passent pas de `periodId` (à vérifier par le développeur).

## Fichiers concernés
- À modifier : `functions/src/transactions/infrastructure/transactions.controller.ts` — `update()` délègue, `findAll` délègue la fenêtre, DTO retirés
- À modifier : `functions/src/transactions/transactions.module.ts` — déclarer `UpdateTransactionUseCase` (seul importeur du contrôleur, vérifié par grep)
- À modifier : `functions/src/transactions/application/get-transactions-by-account.use-case.ts` — accepte `periodId` et construit la fenêtre (injecte `PeriodRepository`, `CategoryRepository`) ; alternative : un service dédié, au choix du développeur
- À modifier (tests) : `functions/src/transactions/application/get-transactions-by-account.use-case.spec.ts` — on y ajoute les cas de fenêtre et 404
- À créer : `functions/src/transactions/application/update-transaction.use-case.ts` — logique de `update()` (commande : `accountId`, `id`, `userId`, champs fournis avec `date: Date` et `amount: bigint` ; résultat : `{transaction, periodSwitch}`)
- À créer (tests) : `functions/src/transactions/application/update-transaction.use-case.spec.ts` — ordre des contrôles, virement, sortie du pending (Glob : absent)
- À créer : `functions/src/transactions/infrastructure/dto/*.dto.ts` — DTO regroupés par sujet (dossier `dto/` absent aujourd'hui dans transactions ; aucun autre module n'a de dossier `dto/`)
- À créer si besoin pour passer sous 250 lignes : `functions/src/transactions/infrastructure/transaction-response.mapper.ts` — `mapToResponse` hors contrôleur
- Filet inchangé : `functions/test/transactions.e2e-spec.ts`, `functions/test/validation.e2e-spec.ts`, `functions/test/route-ids.e2e-spec.ts`, `functions/test/cross-account-references.e2e-spec.ts`, `functions/test/front-contract.e2e-spec.ts`
- Non migré : aucun fichier de migration (aucune donnée ni schéma touchés).

## Hors périmètre
- `PATCH /bulk`, suppression, création, virement, prédiction : leur logique ne bouge pas (leurs DTO seulement sont déplacés).
- Tout changement de comportement, de message d'erreur ou de route.
- Les autres contrôleurs de l'audit.
- Mise à jour de `docs/transactions.md` (documentaliste, après).

## Hypothèses
- `rejectNullFields` reste dans le contrôleur (couche HTTP : il lit le DTO tel que reçu, `null` vs absent, et lève 400), appelé en premier, avant toute lecture, comme aujourd'hui. Le cas d'usage reçoit une commande déjà typée et ne connaît ni DTO ni `null` interdit. Le fichier `shared/infrastructure/reject-null-fields.ts` ne bouge pas.
- La conversion `parseDateOnly` / `parseCents` passe dans le contrôleur (comme pour la création) : elle ne peut pas échouer puisque `@IsCalendarDate` / `@IsCents` ont déjà validé le corps, donc l'ordre des erreurs reste identique.
- La comparaison Swagger se fait sur le document JSON de `SwaggerModule.createDocument` généré avant le premier commit puis après le dernier (diff vide), le projet n'ayant pas de script dédié ; le plugin CLI Swagger n'est pas utilisé (grep `nest-cli.json` / `package.json`), donc déplacer les fichiers ne change pas les schémas tant que les noms de classe restent les mêmes.
- Tenir sous 250 lignes sans mapper est probable mais pas sûr (estimation : ~250-270) ; d'où l'extraction possible de `mapToResponse`.
- Modifier un fichier de test existant par ajout (spec du cas d'usage de liste) n'enfreint pas « e2e sans modification », qui ne vise que `functions/test/`.

## Points ouverts
Aucun.
