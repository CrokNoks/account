# Découpage du contrôleur reporting (cycle 5 du plan DDD)

## Le problème
`functions/src/reporting/infrastructure/reporting.controller.ts` fait 773 lignes : 18 routes de 4 sujets et une trentaine de DTO dans un seul fichier. Pour toucher une route « Et si » ou une anomalie, il faut relire tout le fichier. On le découpe par sujet, sans changer aucune route ni aucune réponse.

## Décisions (Lucas a délégué, tranché d'après le code)
- **4 controllers**, tous `@Controller(':accountId')` + `@UseGuards(SupabaseAuthGuard)` + `@ApiTags('reporting')` + `@ApiBearerAuth()` (même préfixe qu'aujourd'hui, la garde est reposée sur chacun, jamais héritée). Noms de classe en `Reporting…Controller`, fichiers dans `functions/src/reporting/infrastructure/` :

| Fichier / classe | Routes (méthode, chemin sous `/:accountId`) |
| --- | --- |
| `forecast.controller.ts` — `ReportingForecastController` (prévisionnel, 3) | `GET periods/:periodId/reporting/stats` · `GET periods/:periodId/reporting/projection` · `GET reporting/cashflow` |
| `what-if.controller.ts` — `ReportingWhatIfController` (« Et si », 3) | `POST periods/:periodId/reporting/forecast-simulation` · `POST periods/:periodId/reporting/what-if-curve` · `POST periods/:periodId/reporting/what-if-next` (les trois en `@HttpCode(200)`) |
| `alerts.controller.ts` — `ReportingAlertsController` (à traiter : anomalies, abonnements, dépassements, 6) | `GET reporting/anomalies` · `POST reporting/anomalies/ignore` (201) · `GET reporting/subscriptions` · `POST reporting/subscriptions/ignore` (201) · `GET reporting/overruns` · `GET reporting/overruns-chart` |
| `charts.controller.ts` — `ReportingChartsController` (graphiques et détails, 6) | `GET periods/:periodId/reporting/budget-breakdown` · `GET periods/:periodId/reporting/spending-pace` · `GET periods/:periodId/reporting/comparison` · `GET reporting/evolution` · `GET reporting/tags/:tagId` · `GET reporting/calendar` |

  Total 3 + 3 + 6 + 6 = 18, chaque route une seule fois (vérifié contre les 18 `@Get`/`@Post` du fichier actuel).
- **DTO et helpers suivent leur route, dans le fichier du controller** :
  - forecast : `PeriodStatsResponseDto`, `BudgetRemainingDetailLineDto`, `PeriodProjection*Dto`, `CashflowQueryDto`.
  - what-if : `SimulateForecastDto`, `WhatIfCurveDto`, `WhatIfNextBudgetDto`, `WhatIfNextDto`, `WhatIfCurve*Dto`, `WhatIfNext*Dto`, `PeriodForecastSimulationResponseDto`. Le `toBudgets` local de `what-if-next` reste dans la route.
  - alerts : `IgnoreAnomalyDto`, `IgnoreSubscriptionDto`, `UndeclaredSubscriptionDto`, `AnomalyDto`, `OverrunsChartQueryDto`.
  - charts : `CalendarQueryDto`, `CompareWithQueryDto`, `CalendarEventDto`, `Tag*Dto`, `BudgetBreakdown*Dto`, `SpendingPace*Dto`, `EvolutionDataPointDto`.
  - **Partagé** : `PeriodQueryDto` (`?periodId`, utilisé par `reporting/tags/:tagId` dans charts et `reporting/anomalies` dans alerts) → `functions/src/reporting/infrastructure/period-query.dto.ts`. Seul helper partagé ; `BudgetInitDto` reste dans `shared/infrastructure/dto/`.
  - Noms de classe DTO inchangés (le schéma Swagger n'en dépend pas du fichier). Aucun autre fichier n'importe `reporting.controller.ts` hormis `reporting.module.ts` (grep) ; les DTO exportés n'ont aucun importeur externe.
  - Si `charts.controller.ts` dépasse ~300 lignes (estimé ~260), le développeur sort les `Tag*Dto` dans `tag-details.dto.ts` ; sinon non.
- **Module** : `controllers: [ReportingForecastController, ReportingWhatIfController, ReportingAlertsController, ReportingChartsController]`, `ReportingController` supprimé, aucun cas d'usage ni fournisseur modifié.
- **Collisions de routes (analysées)** : aucune. Les 18 couples (méthode, chemin) sont distincts, donc l'ordre des controllers dans le module n'a aucun effet. Seule route à segment variable qui pourrait capturer une route fixe de même forme : `GET reporting/tags/:tagId`, et il n'existe aucune route fixe `reporting/tags/<mot>` (ni ailleurs). `periods/:periodId/reporting/*` (5 segments) ne croise pas `:accountId/periods/:id[/budgets|/deletion-preview]` (au plus 4 segments, `periods.controller.ts:122-243`). `POST reporting/anomalies/ignore` et `POST reporting/subscriptions/ignore` n'ont pas de sœur paramétrée ; `GET reporting/anomalies` vs `POST reporting/anomalies/ignore` : méthode et longueur différentes. Les autres controllers sont sous `:accountId/<mot>` (categories, tags, recurring, smart-rules, transactions, budget-templates, periods) : le deuxième segment fixe diffère de `reporting` et de `periods/…/reporting`. Preuve : critères CA2 et CA4.
- **Logique restée dans les controllers (notée, non déplacée)** : conversion DTO → centimes (`parseCents`) dans les 3 routes « Et si » (conversion permise) ; **`getEvolution` écrit deux lignes de journal** (nombre de points, clés de catégories) : logique de diagnostic, conservée telle quelle dans `charts.controller.ts` (texte `[ReportingController] …` inchangé, seul le contexte du `Logger` prend le nouveau nom de classe ; aucun test ne lit ces lignes, grep). Les use cases ne sont pas refaits.

## Critères d'acceptation
- [ ] CA1 — Étant donné l'API après découpage, quand on liste les routes enregistrées par Nest, alors on retrouve exactement les 18 (méthode, chemin) d'avant, sans doublon ni manque, et `reporting.controller.ts` n'existe plus.
- [ ] CA2 — Étant donné chacune des 18 routes, quand un anonyme l'appelle, alors 401 ; quand le propriétaire du compte l'appelle, alors mêmes statuts (200, 201 ou 404/400 attendus selon la route) et mêmes corps qu'avant, relevés avant le premier commit puis comparés après le dernier.
- [ ] CA3 — Étant donné un autre utilisateur connecté, quand il appelle un échantillon (`stats`, `forecast-simulation`, `anomalies/ignore`, `subscriptions/ignore`, `tags/:tagId`, `evolution`), alors la réponse est celle d'avant (compte introuvable ou refus de la base), et un compte partagé en lecture seule garde ses droits d'avant (lecture et simulations permises, écritures `ignore` refusées).
- [ ] CA4 — Étant donné les routes à plusieurs controllers sous `:accountId`, quand on appelle `reporting/tags/<uuid>`, `reporting/anomalies` et `periods/<uuid>/reporting/stats`, alors chaque requête atteint son cas d'usage (aucune n'est captée par une autre route).
- [ ] CA5 — Étant donné les codes de réponse, quand on appelle les 3 routes « Et si » et les 2 `ignore`, alors 200 pour les premières et 201 pour les secondes, comme avant.
- [ ] CA6 — Étant donné le document Swagger généré avant et après, quand on les compare, alors même ensemble de routes, de schémas et de noms de DTO ; seuls les `operationId` (préfixés du nom de classe du controller par défaut) ont le droit de changer.
- [ ] CA7 — Étant donné la suite complète, quand on la lance, alors `tsc`, `build`, `jest`, `test:e2e` (existants **non modifiés**) et `npm run deps:check` sont verts.
- [ ] CA8 — Étant donné les 4 nouveaux fichiers, quand on compte les lignes, alors aucun controller ne dépasse ~300 lignes.

## Règle critique
**Les 18 routes restent derrière `SupabaseAuthGuard` et gardent la même méthode, le même chemin et le même code HTTP.** Perdre la garde sur un des 4 controllers exposerait ses routes à un anonyme ; perdre `@HttpCode(200)` ou une route passerait inaperçu en refactor. Testée avant le code : nouveau fichier `functions/test/reporting-routes.e2e-spec.ts` qui, pour les 18 routes en dur (`it.each`), exige 401 sans jeton (sur le modèle de `auth.e2e-spec.ts:25-44`, qui n'en couvre que 2) et que la route existe (jamais 404 « route introuvable » avec jeton). Vert avant, vert après.

## Retour arrière
`git revert` des commits du cycle, puis nouvelle livraison ; aucune migration ni donnée.

## Parties sensibles
Aucune (déplacement de code, aucun calcul, algorithme ni concurrence ; pas de nouvelle brique d'architecture, simple découpage de fichier). La garde d'accès et les droits sont couverts par CA2, CA3 et la règle critique, ce ne sont pas des parties sensibles au sens du skill.

## Ce qui change dans l'existant
Aucune règle de `docs/reporting.md`. Seules les références `reporting.controller.ts:NNN` de la doc seront à recaler par le documentaliste (nombreuses lignes de la table des règles et du tableau des points d'entrée) ; pas de changement de comportement, de message d'erreur ni de route.

Chemins exposant les routes : les 18 routes sont toutes listées ci-dessus, chacune couverte par CA2 ; aucune n'est hors périmètre (exports, favoris et fil n'existent pas pour ce module).

## Fichiers concernés
- Supprimer : `functions/src/reporting/infrastructure/reporting.controller.ts` — remplacé par les 4 controllers.
- Créer : `functions/src/reporting/infrastructure/forecast.controller.ts`, `what-if.controller.ts`, `alerts.controller.ts`, `charts.controller.ts` (Glob : absents).
- Créer : `functions/src/reporting/infrastructure/period-query.dto.ts` — `PeriodQueryDto` partagé.
- Modifier : `functions/src/reporting/reporting.module.ts` — 4 controllers à la place d'un (importeur unique, grep).
- Créer (tests) : `functions/test/reporting-routes.e2e-spec.ts` — 18 routes : 401 sans jeton, route présente (Glob : absent ; `e2e-app.ts` monte déjà `ReportingModule`, aucun faux dépôt à ajouter car aucune nouvelle méthode de dépôt).
- Créer (réel) : `http/decoupage-reporting-controller.http` — les 18 routes : propriétaire, anonyme, autre utilisateur (échantillon CA3), lecteur ; modèle : `http/reporting-lectures-paralleles.http`. Lancé **avant** le refactor (relevé de référence) puis après.
- Filet inchangé (ne pas modifier) : `functions/test/auth.e2e-spec.ts`, `front-contract.e2e-spec.ts`, `validation.e2e-spec.ts`, `account-ownership.e2e-spec.ts`, `cross-account-references.e2e-spec.ts`, `route-ids.e2e-spec.ts`.
- Non migré : aucun fichier de migration (le schéma n'est pas touché).

## Hors périmètre
- Refaire les cas d'usage, déplacer la logique de journal de l'évolution, factoriser le mapping DTO → centimes des routes « Et si ».
- Changer une route, un code, un message d'erreur ; renommer un DTO.
- Mise à jour de `docs/reporting.md` (documentaliste, après).

## Hypothèses
- Garde et décorateurs Swagger sont répétés sur chaque controller (pas de classe mère ni de décorateur composé) : le plus simple et le plus lisible.
- Le `operationId` Swagger par défaut contient le nom du controller ; son changement est accepté (aucun client généré dans le projet, à confirmer par grep `operationId` / `api-json` par le développeur).
- Les noms de fichiers et de classes ci-dessus sont ceux que le développeur applique ; le découpage 3 + 3 + 6 + 6 est un choix d'équilibre de taille, pas une règle métier.
- La comparaison « avant / après » (CA2, CA3, CA6) se fait en relevant les statuts et corps via le `.http` et le JSON de `SwaggerModule.createDocument` avant le premier commit, le projet n'ayant pas de script dédié.

## Points ouverts
Aucun.
