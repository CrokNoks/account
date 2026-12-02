# Besoin — nettoyage-clarte

Nettoyage clarté (audit O2, C2, C4, C5, base Notion « Audit code account-v2 — suivi »), comportement strictement identique :
- O2 : remplacer les `toISOString().split('T')[0]` par `toDateOnly` (shared/domain/date-only) dans functions/src (11 occurrences hors tests ; `toDateOnly` = `toISOString().slice(0, 10)`, même résultat).
- C2 : décorateur `@CsvArray()` partagé pour les deux `@Transform` CSV → tableau (`tagIds`, `ids`) de `FindTransactionsQueryDto`.
- C4 : remplacer les `console.log`/`console.warn` de debug par le `Logger` Nest : get-anomalies (2), reporting.controller (2), supabase.strategy (2), supabase-transaction.repository readBack (1), supabase-budget.repository (1). Hors périmètre : `main.ts` (amorçage, avant le Logger Nest).
- C5 : aligner le jeton d'injection `'SmartRuleRepository'` (chaîne) sur une classe abstraite comme les autres modules (module, use case, contrôleur, et `functions/test/e2e-app.ts`).

## Réponses de Lucas (cadrage)

- Mode : complet (4 critères), pas de partie sensible.
- C4 : les 8 journaux sont convertis tels quels au Logger Nest (y compris les deux de l'Évolution dans reporting.controller : pas de suppression). Rien en prod ne lit ces lignes. Validé.
- C5 : la ligne du jeton dans `functions/test/e2e-app.ts` sera modifiée par l'orchestrateur sur demande directe de Lucas (le développeur n'a pas le droit de modifier ce fichier). Validé.
- Impact : clarté (aucun `toISOString().split`, un seul décorateur CSV, aucun `console.*` hors main.ts, aucun jeton chaîne).
