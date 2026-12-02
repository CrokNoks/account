# Nettoyage clarté (audit O2, C2, C4, C5)

## Le problème
Quatre irrégularités relevées à l'audit du code (base Notion « Audit code account-v2 — suivi ») rendent le code plus dur à lire : dates écrites de deux façons, transformation CSV dupliquée, journaux `console.*` hors du Logger Nest, jeton d'injection en chaîne dans un seul module. Aucun changement de comportement n'est attendu.

## Critères d'acceptation
Chaque critère : comportement strictement identique, preuve ci-dessous.
- [ ] O2 — Les 11 dates ISO « jour seul » de `functions/src` passent par `toDateOnly` (`shared/domain/date-only`). Preuve : `grep "toISOString().split"` dans `functions/src` ne renvoie rien ; tests existants verts sans changement d'attente.
- [ ] C2 — Les paramètres CSV `tagIds` et `ids` de `FindTransactionsQueryDto` utilisent un seul décorateur partagé `@CsvArray()`. Preuve : plus aucun `@Transform` CSV → tableau dans ce DTO ; tests existants verts sans changement d'attente ; Swagger (document OpenAPI généré) identique avant/après.
- [ ] C4 — Les 8 journaux (get-anomalies 2, reporting.controller 2, supabase.strategy 2, supabase-transaction.repository `readBack` 1, supabase-budget.repository 1) passent par le `Logger` Nest, avec le même message et le même niveau (`log` / `warn`). Preuve : `grep "console\."` dans `functions/src` ne renvoie rien hors `main.ts` et fichiers de tests ; tests existants verts sans changement d'attente.
- [ ] C5 — Le jeton `'SmartRuleRepository'` (chaîne) est remplacé par une classe abstraite, comme dans les autres modules, dans le module, le use case, le contrôleur et `functions/test/e2e-app.ts`. Preuve : `grep "'SmartRuleRepository'"` dans `functions/` ne renvoie rien ; suites e2e et SQL vertes.
- [ ] Vérification complète au vert : `tsc`, build, jest, `test:e2e` (dans `functions/`), `test:sql` (racine).

## Règle critique
Comportement strictement identique : `toDateOnly(d)` donne le même texte que `d.toISOString().split('T')[0]` ; le décorateur CSV donne les mêmes tableaux ; les journaux gardent leur texte ; l'injection des règles intelligentes résout le même dépôt. Test avant le code : les tests existants du périmètre (dont `date-only.spec.ts`) restent verts sans modifier leurs attentes ; pour C2, un test du décorateur `@CsvArray()` reprenant les cas actuels de `tagIds`/`ids`.

## Mesure d'impact
- Indicateur qui doit bouger : clarté du code, mesurée par quatre comptes à zéro (`toISOString().split`, doublon `@Transform` CSV, `console.*` hors `main.ts`, jeton chaîne `'SmartRuleRepository'`).
- Équipe qui en profite : Performance (lecture et maintenance plus rapides).
- Comment on le mesure : les quatre `grep` ci-dessus, relancés après le cycle.

## Exploitation
- À voir en prod : les 8 mêmes lignes de journal, désormais au format Logger Nest (rien en prod ne les lit, confirmé par Lucas).
- Retour arrière : revert des commits du cycle.
- Feature flag : non.

## Parties sensibles
Aucune.

## Ce qui change dans l'existant
Aucune règle de `docs/` modifiée ni contredite.

## Fichiers concernés
- À modifier (O2) : `functions/src/periods/infrastructure/supabase-period.repository.ts` (5), `functions/src/transactions/infrastructure/supabase-transaction.repository.ts` (5, plus le journal `readBack` de C4), `functions/src/transactions/infrastructure/transaction-payload.ts` (1).
- À modifier (C2) : `functions/src/transactions/infrastructure/dto/find-transactions-query.dto.ts`.
- À créer (C2) : `functions/src/shared/infrastructure/csv-array.decorator.ts` (à côté de `is-cents.decorator.ts`, même convention) et son `.spec.ts`.
- À modifier (C4) : `functions/src/reporting/application/get-anomalies.use-case.ts`, `functions/src/reporting/infrastructure/reporting.controller.ts`, `functions/src/auth/supabase.strategy.ts`, `functions/src/budgets/infrastructure/supabase-budget.repository.ts`.
- À modifier (C5) : `functions/src/smart-rules/domain/smart-rule.repository.interface.ts` (interface → `abstract class`, comme `budget.repository.interface.ts`), `functions/src/smart-rules/smart-rules.module.ts`, `functions/src/smart-rules/application/match-smart-rules.use-case.ts`, `functions/src/smart-rules/infrastructure/smart-rules.controller.ts` (les imports `import type` deviennent des imports de valeur), `functions/src/smart-rules/infrastructure/supabase-smart-rule.repository.ts` (déjà `implements`, à vérifier).
- À modifier par l'orchestrateur, pas par le développeur (accès interdit à ce fichier, demande directe de Lucas) : `functions/test/e2e-app.ts` ligne 76, `smartRules: 'SmartRuleRepository'` → la classe abstraite.
- Tests existants à garder verts : `functions/src/shared/domain/date-only.spec.ts`, `functions/src/auth/supabase.strategy.spec.ts`, `functions/src/reporting/application/get-anomalies.use-case.spec.ts`, `functions/src/transactions/infrastructure/supabase-transaction.repository.spec.ts`, `functions/src/budgets/infrastructure/supabase-budget.repository.spec.ts`, `functions/src/smart-rules/**/*.spec.ts`.

## Hors périmètre
- `console.*` de `main.ts` (amorçage, avant le Logger Nest) et du test `description-words.spec.ts`.
- Suppression ou reformulation de journaux (les 2 de l'Évolution dans `reporting.controller` sont conservés).
- Tout autre `@Transform` du DTO (booléens, lignes 68 et 77).

## Hypothèses
- Le décorateur CSV reprend à l'identique la logique des deux `@Transform` actuels (à relire avant extraction ; s'ils diffèrent, la différence est conservée via un paramètre ou signalée).
- Le Logger Nest conserve le niveau d'origine : `console.log` → `log`, `console.warn` → `warn`.
- Le contexte du Logger est le nom de la classe ; les messages gardent leur préfixe actuel.
- Un Swagger « identique » se vérifie en comparant le JSON OpenAPI généré avant et après.

## Points ouverts
Aucun.
