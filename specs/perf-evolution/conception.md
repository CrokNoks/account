# Conception — Calcul des soldes de l'Évolution

## Ce que ça calcule ou décide
Entrées : solde initial, périodes, catégories, toutes les transactions du compte. Sortie : par période, `forecastBalance`, `realBankBalance`, `realIncome`, `realExpenses`, `categories`, identiques au centime à l'ancien calcul, sans repasser sur tout l'historique pour chaque période.

## L'algorithme
Une fois par appel :
1. `sorted` = copie des transactions triée par `date.getTime()` (la liste du dépôt n'est pas mutée). `times[]` = leurs dates en nombres.
2. Sommes préfixes en bigint : `prefAll[i]` = somme des montants de `sorted[0..i)`, `prefRec[i]` = idem pour les `reconciled` seulement (`prefAll[0] = prefRec[0] = 0n`).
3. Les périodes sont filtrées (`onlyClosed`) puis triées par début, comme aujourd'hui.

Pour chaque période (`wp = toWindowPeriod(period, categories)`) :
4. `lo` = `lowerBound(times, début)` = nombre de transactions de date strictement avant le début.
   - Départ prévu = `initialBalance + prefAll[lo]` ; départ banque = `initialBalance + prefRec[lo]`.
5. `hi` : période fermée avec fin → `upperBound(times, fin)` (date <= fin, borne incluse) ; fermée sans fin ou active → `n` (pas de borne haute).
6. Fenêtre = `sorted[lo..hi)` (vide si `hi <= lo`), puis **test final par `isInPeriodWindow(t, wp)`** sur ces seules transactions : il écarte la prochaine paie de la période active, et reste l'unique source de la règle. La tranche n'est qu'une présélection : tout ce qu'elle exclut est hors fenêtre dans la règle (date avant début, ou après fin d'une fermée).
7. Sur la fenêtre retenue, une seule boucle accumule : somme par catégorie (`categoryId` non nul), somme totale, somme des pointées.
8. Le reste est inchangé : boucle sur `categories` dans l'ordre d'origine (`realIncome` pour INCOME/TRANSFER, `realExpenses` sinon, `categories[cat.id]`), `forecast = départ prévu + total`, `bank = départ banque + pointées`, mêmes champs, mêmes `toISOString()`, `endDate` vide si null.

## Données et structure
Fonction privée du cas d'usage `get-evolution.use-case.ts` (helpers purs `lowerBound`/`upperBound`/`buildPrefixSums` dans le même fichier, pas de nouveau module). Lit uniquement ce que le cas d'usage lit déjà ; n'écrit rien. `period-window.ts` n'est pas modifié ; le cas d'usage importe `isInPeriodWindow` (et non `filterPeriodWindow`) pour appliquer le test à la tranche.

## Arrondis, limites et cas particuliers
- Montants en centimes, `bigint` partout, aucun flottant. L'addition étant commutative, l'ordre de sommation n'a aucun effet sur le résultat.
- Départ = date **strictement** avant le début ; une transaction datée du début est dans la fenêtre, jamais dans le départ (comme aujourd'hui, une seule fois comptée).
- Plusieurs transactions le même jour : `lowerBound`/`upperBound` traitent les doublons de date ; toutes sont comptées.
- Transactions avant la 1re période : dans le départ de toutes les périodes. Après la dernière fermée : dans aucune fenêtre fermée, et dans le départ d'aucune période antérieure (CA2).
- Période active : tranche `[lo, n)` (dates après sa fin incluses), prochaine paie écartée par `isInPeriodWindow`. Le départ d'une période ne compte que `date < son début` : ces transactions tardives n'entrent donc dans le départ d'aucune période antérieure.
- `onlyClosed` : les périodes sont filtrées avant, mais départs et sommes viennent de la liste complète des transactions, indépendante des périodes : écarter l'active ne change aucune valeur des fermées.
- Fermée avec fin < début : `hi <= lo`, fenêtre vide, comme la règle.
- **La justesse ne dépend pas de la disjonction** (le test final applique la règle complète). La disjonction (garantie en base) ne sert qu'à la perf : la somme des tranches des fermées est <= N, plus une tranche active <= N. Si un jour des périodes se chevauchent, le résultat reste juste, seulement plus lent.
- Aucun parcours dépendant de P sur l'historique : coût `O(N log N + P log N + N + P·C)` contre `O(P·N)` aujourd'hui (C = catégories, `toWindowPeriod` fait un `find` par période, négligeable).

## Exploitation
Journal `Logger` NestJS, une ligne JSON `evolution_built` : `accountId`, `durationMs`, `periods`, `transactions`, écrite quand l'évolution est construite. Pas de journal d'erreur dédié (décision de Lucas) : les erreurs remontent telles quelles. Jamais de libellé ni de montant. Retour arrière : revert du commit, aucune donnée touchée, pas de feature flag (résultat prouvé identique par le test de référence).

## Alternative écartée
**Option simple : sommes préfixes pour les départs seulement, en gardant `filterPeriodWindow(allTransactions, ...)` par période.** Supprime les deux filtres + deux `reduce` du départ, mais garde un passage complet sur l'historique par période : le coût reste P×N, CA6 n'est pas tenu. Gain réel mais pas structurel. À retenir seulement si Lucas juge l'option recommandée trop lourde (la différence est la présélection par tranche, ~10 lignes). **Recommandation : l'algorithme ci-dessus**, qui reste simple parce qu'il garde `isInPeriodWindow` comme juge final.

## Cas de test qui prouvent que c'est juste
Le test de référence contient l'ancien calcul copié tel quel (boucle P×N) ; chaque cas compare ancien et nouveau (`toEqual` sur toute la réponse, ordre inclus).

| Entrées | Résultat attendu | Pourquoi ce cas |
| --- | --- | --- |
| Jeu varié : 3 fermées + active, `pending`, pointées/non pointées, sans catégorie, prochaine paie, transactions avant la 1re et après la dernière fermée | nouveau = ancien | CA1, règle critique |
| Transactions datées après la fin de l'active (hors prochaine paie) | comptées dans l'active (forecast, banque, réel), absentes des départs antérieurs ; prochaine paie exclue | CA2 |
| Transactions exactement au début et à la fin de chaque période ; fin = veille puis fin = jour du début suivant | nouveau = ancien | CA3, bornes incluses |
| Deux transactions le même jour dans une période (dont une à la date de début) | toutes deux comptées, une fois | doublons de date |
| `onlyClosed = true` avec jeu varié | seules les fermées, valeurs égales à celles de l'appel sans filtre pour les mêmes périodes et à l'ancien calcul filtré | CA4, active filtrée ne change pas les départs |
| Aucune période / aucune transaction / aucune catégorie | `[]` / soldes = solde initial / `categories` vide, soldes inchangés | CA5 |
| Fermée avec fin avant début ; fermée sans fin | fenêtre vide ; tout depuis le début | cas limites de la règle |
| Transactions fournies en désordre ; liste du dépôt non mutée après appel | résultat identique ; ordre d'origine conservé | tri sur copie |
| 120 périodes, 20 000 transactions | nouveau = ancien ; nombre d'appels à `isInPeriodWindow` (spy sur le module) <= 2N, contre P×N ; durée < borne large (ex. 2 s, jamais un benchmark) | CA6 : le compteur est déterministe, la durée n'est qu'un garde-fou |
| Appel nominal avec `Logger` espionné | un `evolution_built` avec exactement `accountId`, `durationMs` (nombre >= 0), `periods`, `transactions` ; aucune chaîne de libellé ni de montant | CA7 |
| Compte absent | erreur `Account not found` relancée, aucun `evolution_built` | pas de journal sans résultat |

## Fichiers touchés
- `functions/src/reporting/application/get-evolution.use-case.ts` (calcul + journal)
- `functions/src/reporting/application/get-evolution.use-case.spec.ts` (référence, cas ci-dessus)
- Lecture seule : `functions/src/reporting/domain/period-window.ts`
