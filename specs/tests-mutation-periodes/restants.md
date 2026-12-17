# Mutants restants (Stryker, mesure du 2026-12-17 après ajout des tests)

Scores : `period-switch.ts` 74,4 % -> 93,9 % (21 restants) ; `period-projection.ts` 79,2 % -> 93,4 % (14 restants).
Aucun fichier de production n'a été modifié. Aucun mutant restant ne révèle un défaut de calcul sur l'argent ; deux points sont à décider par Lucas (marqués BUG SUSPECTÉ).

Catégories : équivalent (le comportement observable est identique), code mort (jamais atteint), bug suspecté.

## src/periods/domain/period-switch.ts

| Ligne | Mutant | Catégorie | Raison |
| --- | --- | --- | --- |
| 158 | `n <= 0n` dans `abs` | équivalent | `-0n` vaut `0n`. |
| 171 | `c.id ?? ''` -> chaîne | code mort | `pickBest` n'est appelé qu'avec des candidats qui ont un id ; le repli n'est jamais lu. |
| 177 | `key[2] <= bestKey[2]` | équivalent | Ne diffère que pour deux candidats de même id ; les ids sont uniques. |
| 196 | `if (trigger.recurringId)` -> `true` | équivalent | Sans `recurringId`, `salaries.find(s => s.id === undefined)` ne trouve rien : même chemin. |
| 212 | `salary.id <= best.salary.id` | équivalent | Ne diffère que pour deux paies de même id ; les ids sont uniques. |
| 242 | `n--` dans le générateur d'ids | équivalent | Les ids sont rangés sous des clés négatives au lieu de positives ; ils restent distincts et stables d'une simulation à l'autre. |
| 250 (x2) | `alreadyImported: () => false` -> `undefined` / `true` | code mort | Jamais appelée à la première passe : l'appelant teste `pass.lastIndex !== null` (nul à cette passe). |
| 262 | `a.id <= b.id` (tri des lignes) | équivalent | Ne diffère que pour deux lignes de même id. |
| 269 | `e.categoryId != null` -> `true` | équivalent | `isEquivalent` écarte déjà toute catégorie nulle. |
| 280 | `stillUnmatched = ["Stryker was here"]` | équivalent | La chaîne n'a pas de catégorie : jamais équivalente à une occurrence. |
| 353 | `gap !== null` -> `true` | code mort | `gap` est nul seulement sans période simulée, cas déjà traité juste avant par `!simulated` (`no_active`). |
| 361 | `reason ?? 'no_active'` -> `""` | code mort | Quand `reason` est nul, `simulated` est défini : la branche `!simulated` n'est atteinte qu'avec une raison. Le repli ne sert qu'au typage. |
| 397 | `mayInject ? recurring : []` -> `["Stryker"]` | équivalent | Un élément sans `dayOfMonth` ne produit aucune occurrence. |
| 406 (x2) | `< SWITCH_THRESHOLD_DAYS` -> `<= ` ou `true` | équivalent | Une occurrence de la paie déclenchante à 15 jours ou plus est la prochaine paie : la période finit la veille, elle est donc hors de la fenêtre d'injection. Toute occurrence de paie réellement dans la fenêtre est à moins de 15 jours : la condition y est toujours vraie. Le seuil de 15 jours est bien couvert par les bornes 14 / 15 (début de période, prochaine paie, ligne 443). |
| 415 | `pass.lastIndex !== null` -> `true` | équivalent | À la première passe, `alreadyImported` renvoie toujours `false`. |
| 459 | `previous.opened.id === simulated.id` -> `true` | équivalent | La période simulée est toujours celle ouverte par la bascule précédente : la condition est toujours vraie dès qu'il y a une bascule précédente. |
| 494 | id `planned:...` -> chaîne vide | équivalent | L'id d'une occurrence planifiée ne sert qu'à l'exclure de la déclencheuse ; aucun id réel ne vaut `""`. |
| 498 | `pending: true` -> `false` (occurrence planifiée) | code mort | `pending` n'est lu que pour la récurrente de la prochaine paie ; une occurrence planifiée d'un lot ne peut pas être datée 15 jours après le début de la bascule suivante, ni portée par la même récurrente. |

Code mort à signaler (pas corrigé) : le repli `reason ?? 'no_active'` (ligne 361), la garde `gap !== null` (ligne 353) la première branche `() => false` de `alreadyImported` (ligne 250) ne sont jamais atteints. La garde « jamais une paie à moins de 15 jours » de la ligne 406 est elle aussi redondante (code mort en pratique) : `newEnd` (veille de la première paie à 15 jours ou plus) exclut déjà toute paie à 15 jours ou plus de la fenêtre ; la règle des 15 jours est tenue par `farEnough` et la ligne 443, testées.

## src/reporting/domain/period-projection.ts

| Ligne | Mutant | Catégorie | Raison |
| --- | --- | --- | --- |
| 119 | `x.date > today` -> `false` | équivalent | Les flux datés après aujourd'hui tombent à un jour > n, et le cumul du réel s'arrête à n. |
| 133 | `if (prid)` -> `true` | équivalent | `undefined` ajouté à l'ensemble n'est jamais interrogé (les lectures testent d'abord un id présent). |
| 176 | `description ?? ''` -> chaîne | équivalent | Le libellé ne sert qu'à tester `includes(libellé de la récurrente)` ; une chaîne différente de `''` ne change rien sauf libellé de récurrente vide. |
| 207 | `x.categoryId !== null` -> `true` | équivalent | `noReplay` ne contient jamais `null`. |
| 237 | `day <= n` -> `false`, `day < n` | BUG SUSPECTÉ | Quand la période commence après aujourd'hui (n = 0), une occurrence datée du premier jour (jour 0) est écartée par `day <= n` alors que `o.date <= today` est faux. Les autres retenues du même cas sont décalées à n+1 et comptées, pas celle-ci : une récurrente tombant le jour de début d'une période future n'est pas projetée. À arbitrer par Lucas (cycle `/quickfix` séparé) ; je n'ai pas figé ce comportement dans un test. |
| 237 | `o.date <= today` -> `false`, `o.date < today` | équivalent / redondant | Toute occurrence datée au plus aujourd'hui a un jour <= n : la troisième condition est redondante avec la première. |
| 241 | `o.categoryId !== null` -> `true` | équivalent | Même raison que la ligne 207. |
| 243 | `pending: true` -> `false` | équivalent | `project` n'utilise que le jour, le montant et la catégorie. |
| 251 (x2) | `j > n` -> `true` / `j >= n` | équivalent | Aucun flux projeté n'est placé au jour n (ils vont de n+1 à lastDay) : ajouter ceux du jour n ajoute zéro. |
| 274 | `b.categoryId ?? ''` -> chaîne | équivalent (dépend du moteur) | Ne se voit que si le tri appelle le comparateur avec `b` nul face à une catégorie qui se range avant « Stryker was here! » ; le test couvre `a` nul, pas l'ordre d'appel du moteur. |
| 275 | `a.amount <= b.amount` | équivalent | Les montants égaux sont traités par la branche précédente. |


> Mise à jour 2026-12-17 : le bug suspecté de la ligne 237 de `period-projection.ts` est confirmé et corrigé sur `main` (`c209792`, v4.24.6) ; la garde devient `day < 0` et l'occurrence est projetée à `max(day, n+1)`. Les numéros de ligne ci-dessus datent d'avant ce correctif.
