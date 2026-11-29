# Reporting : lectures indépendantes en parallèle

## Le problème
Les use cases du reporting enchaînent 2 à 5 lectures en base alors que la plupart ne dépendent pas les unes des autres. Les routes stats et prévu attendent la somme des temps au lieu du plus long.

## Critères d'acceptation
- [ ] CA1 — Étant donné un use case de `functions/src/reporting/application/` qui lit plusieurs données indépendantes (compte, période, catégories, budgets, départs, transactions, récurrentes), quand il est appelé, alors ces lectures sont lancées ensemble, on attend toutes les réponses, puis on contrôle dans le même ordre qu'aujourd'hui : mêmes réponses, mêmes erreurs (404 comprises). Les lectures qui dépendent d'une autre (ex. transactions bornées par les dates de la période, départ calculé à partir de la période) restent lancées après.

## Mesure d'impact
Temps de réponse réel des routes stats et prévu, mesuré avant/après sur un même compte, sans nouveau journal. Équipe : Performance.

## Exploitation
Retour arrière : revert du commit. Pas de feature flag (aucun calcul modifié).

## Fichiers concernés
Tous dans `functions/src/reporting/application/` (vérifié par Grep des `await`) :
- À modifier, lectures indépendantes enchaînées :
  - `load-period-forecast-input.ts` (compte + période, puis catégories, départs, transactions ; partagé par stats et simulation)
  - `get-period-stats.use-case.ts` (budgets lus après `loadPeriodForecastInput`)
  - `simulate-period-forecast.use-case.ts` (idem + `ensureCategories`)
  - `get-evolution.use-case.ts`
  - `get-anomalies.use-case.ts`
  - `get-budget-breakdown.use-case.ts`
  - `get-calendar-data.use-case.ts`
  - `get-cashflow-forecast.use-case.ts`
  - `get-category-overruns-chart.use-case.ts`
  - `get-overruns-by-period.use-case.ts`
  - `get-spending-pace.use-case.ts` (compte et période encore séquentiels, le reste déjà en `Promise.all`)
  - `get-tag-details.use-case.ts`
  - `period-overruns.ts` (budgets + transactions)
  - `get-period-comparison.use-case.ts` (deux appels indépendants à `GetBudgetBreakdown`)
- Ne pas toucher : `ignore-anomaly.use-case.ts` (écriture, une lecture par id).
- Tests : les `*.spec.ts` voisins existent déjà pour chaque use case (ex. `get-period-stats.use-case.spec.ts`, `get-evolution.use-case.spec.ts`, `overruns.use-cases.spec.ts`) ; on les relance, ils fixent les réponses et erreurs actuelles. Aucun fichier à créer.

## Parties sensibles
Aucune (aucun calcul modifié).

## Ce qui change dans l'existant
Aucune règle de `docs/reporting.md` (404 « Account or Period not found » de `load-period-forecast-input.ts:38-39` conservé).

## Hors périmètre
Changer un calcul ou un message d'erreur ; nouveau journal ou métrique.

## Hypothèses
- Le besoin annonce 13 fichiers ; le Grep en trouve 14 à modifier (avec `get-period-comparison`, dont les deux appels sont indépendants).
- `get-category-overruns-chart` et `get-overruns-by-period` bouclent sur les périodes avec `await` à chaque tour : paralléliser la boucle est inclus seulement si l'ordre des résultats reste identique ; sinon on se limite aux lectures de tête.
- Une lecture en échec rejette plus tôt avec `Promise.all` : l'erreur remontée doit rester celle du premier contrôle d'aujourd'hui (d'où « on attend tout, puis on contrôle »).

## Points ouverts
Aucun.

## Décision de Lucas (validation de la spec)

Les boucles « une lecture par période » de `get-category-overruns-chart` et `get-overruns-by-period` restent séquentielles (pas de rafale de N requêtes) ; leur vrai correctif (une seule lecture pour toutes les périodes) est hors périmètre, noté P12 dans Notion. Confirmé par Lucas.
