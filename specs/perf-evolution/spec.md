# Évolution : calcul en un seul parcours de l'historique

## Le problème
L'onglet Évolution refait, pour chaque période, un tri de tout l'historique du compte (départs, fenêtre, sommes) : le coût croit avec périodes × transactions. Un compte ancien rend l'onglet lent. La réponse doit rester identique au centime.

## Critères d'acceptation
- [ ] CA1 — Étant donné un jeu varié (plusieurs périodes dont l'active et des fermées, `pending`, pointées et non pointées, sans catégorie, prochaine paie, transactions avant la première période et après la dernière), quand on lance l'ancien calcul (copié dans le test comme référence) et le nouveau, alors les deux réponses sont identiques : mêmes champs (`realIncome`, `realExpenses`, `forecastBalance`, `realBankBalance`, `categories`, dates, `isActive`), mêmes valeurs, même ordre chronologique.
- [ ] CA2 — Étant donné une période active avec des transactions datées après sa fin, quand on calcule, alors elles comptent dans `forecastBalance`, `realBankBalance` et les montants réels de cette période (sauf la prochaine paie), et ne figurent dans le départ d'aucune période antérieure.
- [ ] CA3 — Étant donné des transactions datées exactement au début ou à la fin d'une période (périodes voisines, fin d'une période = veille ou jour du début de la suivante selon les données), quand on calcule, alors le résultat reste celui de l'ancien calcul (bornes incluses comme `isInPeriodWindow`).
- [ ] CA4 — Étant donné `onlyClosed = true`, quand on calcule, alors seules les périodes fermées sont renvoyées, avec les mêmes valeurs qu'aujourd'hui.
- [ ] CA5 — Étant donné un compte sans période, sans transaction ou sans catégorie, quand on calcule, alors la réponse est celle d'aujourd'hui (liste vide ou soldes égaux au solde initial).
- [ ] CA6 — Étant donné un grand jeu (ex. 120 périodes, 20 000 transactions), quand on calcule, alors le temps ne croît plus avec périodes × transactions : le nombre de passages sur l'historique ne dépend pas du nombre de périodes (visible dans le journal `durationMs` et par un test de borne large).
- [ ] CA7 — Quand l'évolution est construite, alors un journal `evolution_built` est écrit avec `accountId`, `durationMs`, le nombre de périodes et le nombre de transactions, sans libellé ni montant.

## Règle critique
Pour chaque période, `forecastBalance` et `realBankBalance` égalent exactement ceux de l'ancien calcul (départ = solde initial + transactions datées avant le début ; banque = pointées seulement ; fenêtre = `isInPeriodWindow`, période active sans borne haute sauf prochaine paie). Test de référence ancien contre nouveau, écrit avant le code.

## Mesure d'impact
- Indicateur qui doit bouger : temps de construction de l'onglet Évolution (`durationMs`), à résultat inchangé.
- Équipe qui en profite : Performance.
- Comment on le mesure : journal `evolution_built` (`durationMs`, périodes, transactions), comparé avant/après sur le compte de Lucas.

## Exploitation
- Voir en prod : `evolution_built` à chaque appel de `GET reporting/evolution`.
- Retour arrière : revert du commit (aucune donnée ni schéma touchés).
- Feature flag : non (résultat identique, vérifié par le test de référence).

## Parties sensibles
- Calcul des soldes de l'Évolution (`forecastBalance`, `realBankBalance`, `realIncome`, `realExpenses`, `categories`) : calcul qui touche l'argent et algorithme réécrit. Conception validée par Lucas avant le code, code validé avant le commit.

## Ce qui change dans l'existant
Aucune règle. `docs/reporting.md` l.47 reste vraie telle quelle ; seules les références de lignes de code (`get-evolution.use-case.ts:52-125`) et le nouveau journal seront à mettre à jour par le documentaliste.

Chemins d'exposition de l'Évolution (grep) : un seul, `GET reporting/evolution` (`reporting.controller.ts:431`, appelle `execute(accountId)` sans `onlyClosed`). Couvert par CA1 à CA5. `onlyClosed` n'est appelé que par les tests : conservé (CA4).

## Fichiers concernés
- À modifier : `functions/src/reporting/application/get-evolution.use-case.ts` — calcul en un parcours, journal `evolution_built` (même style de `Logger` que `get-cashflow-forecast.use-case.ts:150`)
- Tests : `functions/src/reporting/application/get-evolution.use-case.spec.ts` — ajout du test de référence ancien/nouveau, du journal, de la borne de temps
- Lecture seule : `functions/src/reporting/domain/period-window.ts` (règle de fenêtre à respecter, non modifiée), `functions/test/front-contract.e2e-spec.ts` (contrat de la réponse)
- Pas de migration, pas de SQL : calcul en mémoire.

## Hors périmètre
- Lecture SQL ou pagination de l'historique (le dépôt charge toujours tout via `findAllByAccountUnpaginated`).
- Les autres cas d'usage du module `reporting` (stats, trésorerie…).
- Toute modification de la règle de fenêtre ou des formules de solde.

## Hypothèses
- Garanties de la base (vérifiées dans les migrations, pas dans le code TS) : pas de chevauchement de périodes par compte (`supabase/migrations/20261031100100_periods_no_overlap.sql`, `EXCLUDE USING gist` sur `daterange(start_date, end_date, '[]')`) et une seule période active par compte (`supabase/migrations/20261031100200_periods_one_active.sql`, index unique partiel `WHERE is_active`). Le nouveau calcul peut donc s'appuyer sur des périodes disjointes et une seule active. Le code TS ne l'impose pas : le test de référence n'inclut pas de jeu avec chevauchement (décision du cadreur : impossible en base, le tester ajouterait de la complexité inutile).
- Rappel : la fenêtre de la période active n'a pas de borne haute ; elle recouvre des dates postérieures à sa fin (prochaine paie exclue). Ces dates ne sont pas « disjointes » de la fenêtre d'une éventuelle période ultérieure, donc le nouveau calcul ne doit pas supposer que les fenêtres sont disjointes, seulement les périodes (CA2).
- Une période fermée dont la fin précède le début a une fenêtre vide, comme aujourd'hui.
- Le test de performance (CA6) est une borne large, pas un benchmark exact, pour ne pas être instable.
- Le journal utilise `Logger` de NestJS comme les autres cas d'usage du module.

## Points ouverts
Aucun.
