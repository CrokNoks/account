# Conception — dépassements : une lecture groupée

Partie sensible : répartition des transactions et des budgets par période (calcul de dépassement).
`domain/category-overrun.ts` (`computeOverrunsForPeriod`, `computeOverrun`) n'est PAS modifié : il reçoit pour chaque période les mêmes transactions et le même `Map` de budgets qu'avant.

## Option retenue (la plus simple)

Garder `computeOverrunsForPeriod` tel quel et ne changer que le chargement : deux lectures groupées, puis filtre en mémoire par période avec la règle d'aujourd'hui. Pas de pré-tri ni d'index par date : un simple `filter` par période suffit (voir complexité).

## Nouveau `period-overruns.ts`

```
loadOverrunsByPeriod(transactionRepository, budgetRepository, accountId, periods, categories)
  : Promise<Map<periodId, CategoryOverrun[]>>
```
- `periods.length === 0` : retourne une Map vide, 0 lecture.
- Plage transactions : `startDate = min(p.startDate)` ; `endDate = undefined` si UNE période a `endDate` nul (CA5), sinon `max(p.endDate)`. Un seul appel `findAllByAccountUnpaginated(accountId, { startDate, endDate })`, en parallèle avec `budgetRepository.findAllByPeriods(ids)` (`Promise.all`, une erreur remontée comme avant).
- Appartenance d'une transaction à une période : fonction pure exportée `isInPeriod(date, period)` qui reprend exactement la sémantique du filtre du dépôt (`applyFilters`, à relire avant le code pour copier la comparaison : date seule, bornes incluses, `endDate` absent = pas de borne haute). `transactions.filter(t => isInPeriod(t.date, period))` par période.
- Budgets : regroupés dans un `Map<periodId, Map<categoryId, bigint>>`. Doublon (même période + même catégorie) : impossible en base (UNIQUE `period_id, category_id`) ; par sécurité, le dernier écrase, comme le `new Map(budgets.map(...))` actuel qui garde la dernière valeur. Même résultat qu'avant.
- Pour chaque période : `computeOverrunsForPeriod(categories, budgetsDeLaPériode ?? new Map(), transactionsFiltrées)`.
- `loadPeriodOverruns` (une période) est supprimée (plus d'appelant) ; `closedPeriods` reste.

Cas limites
- Période sans fin placée avant d'autres : la plage n'a pas de borne haute, la période sans fin reçoit toutes les transactions depuis son début (comme avant) ; les autres sont filtrées par leurs propres bornes, donc inchangées.
- Transaction entre deux périodes : filtrée par toutes, comptée nulle part (CA4). Jour de borne commun : compté dans les deux.
- Période sans budget : `Map` vide, budget 0 par catégorie (comme avant : `findAllByPeriod` renvoyait `[]`).
- Transactions `pending` ou sans catégorie : gérées par `computeOverrunsForPeriod`, inchangé.
- Lecture plus large qu'avant (la plage couvre les trous entre périodes) : les transactions du trou sont lues puis écartées. Surcoût acceptable, résultat identique.

Complexité : 2 lectures (hors pagination et paquets internes du dépôt). En mémoire : P périodes × T transactions de la plage = O(P·T) comparaisons. Pour 40 périodes et quelques milliers de transactions, c'est quelques dizaines de milliers de comparaisons : négligeable. Un tri avec recherche dichotomique ajouterait du code sans gain mesurable : écarté.

## Dépôt des budgets

`BudgetRepository.findAllByPeriods(periodIds: string[]): Promise<BudgetInstance[]>` (`abstract` dans l'interface, implémentée dans `supabase-budget.repository.ts`).
- `[]` en entrée : `[]` sans appel base.
- Ids par paquets de `IDS_CHUNK_SIZE` (100) avec `chunk` de `shared/infrastructure/chunk.ts` (même raison que les transactions : `.in()` passe dans l'URL).
- Dans chaque paquet : pagination par pages de 1000 (`.range`), tri stable `order('id')`, arrêt quand une page a moins de 1000 lignes (même schéma que `findAllByAccountUnpaginated`) : CA6.
- Erreur base : `throw new Error(error.message)` comme `findAllByPeriod`.
- `findAllByPeriod` reste (autres usages).

## Use cases

- Liste (`get-overruns-by-period`) : après le tri et les mêmes lectures de tête, un appel `loadOverrunsByPeriod(periods)` avant la boucle ; la boucle ne fait plus que lire la Map (`entries = byPeriod.get(period.id)`). Sortie, journal `overruns_report_built` et ordre inchangés.
- Graphique (`get-category-overruns-chart`) : tous les contrôles restent AVANT l'appel groupé (CA7, ordre intact : période inconnue/autre compte, active, début après fin, catégorie inconnue, type non suivi) ; puis `loadOverrunsByPeriod(periods filtrées)` ; points construits comme avant.

## Tests (écrits avant le code, dans l'ordre)

| Test | Fichier | Couvre |
| --- | --- | --- |
| Référence : ancien `loadPeriodOverruns` copié dans le spec ; mêmes dépôts en mémoire (filtre par dates, bornes incluses) ; compare toute la réponse liste ET tous les points du graphique sur un jeu : contiguës, jour de borne partagé, trou avec transaction, une sans fin placée avant d'autres, `pending`, catégories sans budget, transaction sans catégorie | `overruns.use-cases.spec.ts` | CA1, CA2, CA4, CA5 |
| Compte des lectures : 1, 12, 40 périodes = 1 appel `findAllByPeriods` + 1 appel transactions ; 0 période = 0 appel | idem | CA3 |
| Plage transactions : `startDate` = min des débuts, `endDate` = max des fins ; sans borne haute si une période n'a pas de fin | idem | CA3, CA5 |
| Ordre des erreurs : chaque erreur de contrôle sort comme avant, 0 lecture budgets/transactions | idem | CA7 |
| `findAllByPeriods` : `[]` sans appel ; 250 ids = 3 paquets ; une page pleine de 1000 lignes déclenche la page suivante ; erreur base remontée | `supabase-budget.repository.spec.ts` | CA6 |
| Test e2e existant : 400/404 inchangés | `front-contract.e2e-spec.ts` | non-régression |

Le test de référence doit d'abord échouer (ou être rouge faute de `loadOverrunsByPeriod`), puis passer sans toucher à la copie de l'ancien calcul.

## Fichiers touchés

`reporting/application/period-overruns.ts`, `get-overruns-by-period.use-case.ts`, `get-category-overruns-chart.use-case.ts`, `budgets/domain/budget.repository.interface.ts`, `budgets/infrastructure/supabase-budget.repository.ts`, les deux specs ci-dessus. Aucun autre fichier. Si une classe de test implémente `BudgetRepository` à la main (fake), elle devra ajouter la méthode : à vérifier par `tsc`.

## Mock e2e (`functions/test/e2e-app.ts`)

Le mock est un Proxy qui crée chaque méthode à la demande : `findAllByPeriods` existera comme `jest.fn()` sans modification du fichier. Les e2e actuels (`front-contract.e2e-spec.ts:220-255`) ne couvrent que 400/404 : ils échouent avant la lecture de budgets, donc aucune valeur par défaut à ajouter. Si un test e2e lit des périodes fermées, il devra configurer `budgetRepo.findAllByPeriods.mockResolvedValue([])` dans son propre test (pas de modification de `e2e-app.ts`). Conclusion : pas de modification de `e2e-app.ts` prévue ; à confirmer par `test:e2e`.
