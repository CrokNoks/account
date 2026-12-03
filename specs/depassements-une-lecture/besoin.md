# Besoin — depassements-une-lecture

P12 (audit, base Notion « Audit code account-v2 — suivi ») : les dépassements (get-overruns-by-period, get-category-overruns-chart, period-overruns) lisent les transactions une fois par période fermée (N+1). Charger une seule fois les transactions de la plage des périodes concernées puis répartir en mémoire, résultat strictement identique.

## Constats du cadrage

- `period-overruns.ts` (`loadPeriodOverruns`) lit, pour CHAQUE période, ses budgets (`findAllByPeriod`) et ses transactions (dates de la période, bornes incluses). Les deux use cases l'appellent dans une boucle séquentielle (`get-overruns-by-period.use-case.ts:50`, `get-category-overruns-chart.use-case.ts:84`) : 2 lectures par période.
- Règle existante : `docs/reporting.md` (dépassements : période fermée bornée à sa fin, `pending` exclues, budget propre à la période, catégorie sans budget = 0).

## Réponses de Lucas (cadrage)

- Mode : complet, partie sensible (calcul de dépassement) : conception validée par Lucas avant le code.
- Périmètre : budgets groupés aussi (une lecture pour toutes les périodes) — de 2N lectures à 2. Validé.
- Impact : temps de réponse réel de la liste des dépassements et du graphique, avant/après, compte à 12 périodes fermées, médiane ; pas de nouveau journal. Validé.
- Comportement : résultat strictement identique (test de référence ancien/nouveau).
