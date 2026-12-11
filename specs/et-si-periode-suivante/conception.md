# Conception — chaînage active → période suivante simulée

## Ce que ça calcule ou décide
Entrées : l'active (saisies éventuelles), les montants par défaut, la dernière fermée avant l'active, les saisies éventuelles de la suivante. Sortie : dates de la suivante, départ, prévu, courbe jour par jour et point bas, avec la même chose pour la référence « sans modification ». Aucune écriture, aucune dépendance à « aujourd'hui ».

## Signature
```ts
// functions/src/reporting/application/simulate-what-if-next-period.use-case.ts
execute(cmd: {
  accountId: string; periodId: string;               // periodId = l'active
  activeBudgets: Budget[] | null;                    // null = enregistrés ; [] = aucun budget
  nextBudgets:   Budget[] | null;                    // null = défauts ; [] = aucun budget
}): Promise<WhatIfNextResponse>                      // Budget = { categoryId, amount: bigint }
```
Les calculs restent dans l'existant : `computePeriodForecast` (départ et prévu) et `buildWhatIfCurve` (inchangée). Le cas d'usage ne fait que les enchaîner. Aucune règle du prévu n'est réécrite.

## L'algorithme
1. Charger l'active (`loadPeriodForecastInput`), toutes les périodes, les budgets enregistrés de l'active, les défauts (`findTemplatesByAccount`). Valider `activeBudgets` et `nextBudgets` (doublon → erreur de validation, catégorie inconnue → `ensureCategories`). Une saisie invalide **lève l'erreur** : jamais de repli sur l'enregistré, donc jamais de départ faux.
2. `periodId` doit être l'active (`isActive`), sinon `NotFoundError`. Sans fin → `{status:'no_end_date'}`. `previous` = fermée de début le plus proche avant l'active (même `findPrevious` que le cycle 3, extrait) ; absente → `no_previous` ; sans fin → `no_end_date`.
3. Dates : `durée = fin − début + 1` (jours de l'active) ; `début_suiv = fin_active + 1` ; `fin_suiv = début_suiv + durée − 1`. `endIndex = durée − 1`.
4. Départ simulé : `D_sim = computePeriodForecast({départ, réels de l'active, budgets: activeBudgets ?? enregistrés}).forecastBalance`. Départ de référence : `D_ref` = pareil avec les enregistrés.
5. Défauts : pour chaque catégorie **existante** du compte, `proposedAmountForPeriod(template)` (signé, 0 si absent). Template d'une catégorie supprimée : ignoré (on part de la liste des catégories, pas des templates).
6. Prévu de la suivante, une fois par ligne (référence puis simulée) : `computePeriodForecast({ startBalance: D, realByCategory: ∅, uncategorized: 0, budgets: nextBudgets ?? défauts })`. Le réel est nul, donc prévu = D + Σ revenus et virements entrants − Σ dépenses, épargne et virements sortants. Le sens d'un virement vient du signe du budget (`transferDirection(montant, 0)` dans la fonction du prévu) ; on ne le recalcule pas.
7. Buckets : tels que dans `simulate-what-if-curve` (`remainingByCategory` → sign −1, `expectedByCategory` → sign +1), poids `pastWeights(net de previous par catégorie)` : même code, extrait dans un fichier partagé (`what-if-rhythm.ts`). Un jour au-delà de la durée de `previous` n'a pas de poids ; une catégorie sans dépense passée → égalité ; reliquat au dernier jour (déjà dans `spread`).
8. Courbe : `buildWhatIfCurve({ todayIndex: −1, endIndex, todayBalance: D, targetBalance: forecast.forecastBalance, known: [], buckets })`. Avec `n = −1`, les jours restants sont `0…endIndex`, le premier point est le jour −1 (= `fin_active`) à `D`. `anchorGap` vaut 0 (log d'alerte sinon). Point bas = `lowest` (le départ compte, à égalité le plus tôt).
9. Réponse : `saved` = (`D_ref`, défauts) ; `simulated` = (`D_sim`, `nextBudgets ?? défauts`), ou `null` si `activeBudgets` et `nextBudgets` sont tous deux `null`.

## Données et structure
- Cas d'usage < 150 lignes, lecture seule. La fonction pure `what-if-curve.ts` ne change pas (seulement ses tests).
- Extrait de `simulate-what-if-curve.use-case.ts` : `findPrevious`, `previousNetByCategory`, `pastWeights`, `dayIndex`, mise en forme d'une ligne. Son comportement et ses tests actuels sont inchangés.

## Arrondis, limites et cas particuliers
- Centimes entiers (bigint). Division entière dans `spread`, reliquat au dernier jour : Σ répartie par catégorie = budget (règle (b)).
- Active en retard : rien ne dépend d'aujourd'hui ; départ et point du jour −1 sont identiques par construction.
- Précédente plus courte : jours au-delà sans poids, si tout son poids tombe hors période suivante → égalité. Plus longue : les poids au-delà de `endIndex` sont ignorés, la part du budget est répartie sur les jours restants au prorata.
- Les `pending` ou transactions d'après la fin de l'active sont ignorés pour la suivante (réel nul) ; ceux de l'active comptent dans `D` (règle du prévu).
- Les récurrentes et la paie ne sont pas ajoutées (les budgets les couvrent).

## Retour arrière
Revert du commit et nouvelle livraison. Aucune migration, aucune donnée.

## Alternative écartée
Refaire à la main le prévu de l'active dans le cas d'usage (sommes des budgets) : plus court, mais un second calcul qui divergerait du prévu des stats dès qu'il y a du réel. On appelle `computePeriodForecast`.

## Exemple calculé à la main (centimes)
Active 01/12 → 10/12 (10 jours), départ enregistré 250 000. Catégories : Salaire (revenu), Loyer, Courses, Livret (virement). Budgets enregistrés de l'active : Salaire 200 000, Loyer 80 000, Courses 50 000. Réel : Loyer −80 000, Courses −20 000, Salaire 0.
- Prévu enregistré de l'active : 250 000 + 200 000 − (80 000 + 50 000) = **320 000** = `D_ref`.
- Saisie : Courses de l'active à 70 000 → prévu simulé = 250 000 + 200 000 − (80 000 + 70 000) = **300 000** = `D_sim` (≠ enregistré).
- Suivante : 11/12 → 20/12 (10 jours, `endIndex` 9). Défauts : Salaire +200 000, Loyer 80 000, Courses 50 000, Livret −30 000 (sortant).
- Prévu suivante = 300 000 + 200 000 − 80 000 − 50 000 − 30 000 = **340 000**. Référence : 320 000 + 200 000 − 160 000 = 360 000. Écart −20 000.
- Poids de la dernière fermée : Loyer jour 0 ; Salaire jour 4 ; Courses jour 1 = 20 000 et jour 4 = 10 000 ; Livret aucun (égalité, 3 000 par jour).
- Répartition : Loyer 80 000 jour 0. Courses : 50 000 × 20 000 / 30 000 = 33 333, 50 000 × 10 000 / 30 000 = 16 666, reliquat 1 au jour 9 (somme 50 000). Salaire +200 000 jour 4.

| Jour | Date | Flux | Solde |
| --- | --- | --- | --- |
| −1 | 10/12 | départ | **300 000** |
| 0 | 11/12 | −80 000 − 3 000 | 217 000 |
| 1 | 12/12 | −33 333 − 3 000 | 180 667 |
| 2 | 13/12 | −3 000 | 177 667 |
| 3 | 14/12 | −3 000 | 174 667 |
| 4 | 15/12 | +200 000 − 16 666 − 3 000 | 355 001 |
| 5–8 | 16–19/12 | −3 000 chacun | 352 001, 349 001, 346 001, 343 001 |
| 9 | 20/12 | −3 000 − 1 | **340 000** |

Premier point = 300 000 = `D_sim` ; dernier point = 340 000 = prévu de la suivante. Point bas : 174 667 le 14/12 ; référence (tout décalé de +20 000) : 194 667 le 14/12.

## Cas de test qui prouvent que c'est juste
Back (cas d'usage avec faux dépôts construits comme la couche de données les renvoie) sauf mention.

| Entrées | Résultat attendu | Pourquoi ce cas |
| --- | --- | --- |
| Exemple ci-dessus | départ 300 000 = premier point ; dernier point = prévu 340 000 ; point bas 174 667 au 14/12 ; référence 360 000 / 194 667 | Règle (a) et (c) au centime, avec reliquat |
| `activeBudgets: null` | `D` = prévu enregistré de l'active (320 000) ; `simulated` null si `nextBudgets` aussi null | « Absent » |
| `activeBudgets: []` | `D` = prévu sans aucun budget (250 000 + max(0, réel) selon la règle), différent de null | « Liste vide » ≠ « absent » |
| `nextBudgets: []` | prévu = `D`, courbe plate = `D` | Suivante sans aucun budget |
| Aucun défaut configuré, `nextBudgets: null` | prévu = `D`, courbe plate | CA1 : 0 si non configuré |
| Défaut Livret négatif / positif | −30 000 : sortie, bucket −1, prévu baisse ; +30 000 : bucket +1, prévu monte | Sens des virements |
| Budget non divisible par les poids | Σ des parts = budget, reliquat au jour 9 | Règle (b) |
| Active dont la fin est passée de plusieurs mois | mêmes chiffres qu'à date égale, premier point = `D`, dates inchangées | Pas de dépendance à « aujourd'hui » |
| Précédente plus courte (8 j) | poids 0 après le jour 7, reliquat au dernier jour, dernier point = prévu | Poids hors période |
| Précédente plus longue (14 j) | poids des jours 10–13 ignorés, Σ = budget | Idem |
| Précédente sans dépense dans la catégorie | égalité sur les 10 jours | Repli sans poids |
| Template d'une catégorie supprimée ; `nextBudgets` ou `activeBudgets` sur catégorie supprimée | template ignoré sans erreur ; saisie de catégorie inconnue : erreur, pas de départ | Défaut/catégorie supprimés |
| `activeBudgets` avec doublon ou catégorie d'un autre compte | `DomainValidationError` / `NotFoundError`, pas de réponse chiffrée | Pas de départ faux |
| Active sans fin ; sans fermée avant ; précédente sans fin | `no_end_date` / `no_previous` / `no_end_date`, sans courbe | CA8 |
| `periodId` d'une période non active | `NotFoundError` | Garde |
| `what-if-curve.spec.ts` : `todayIndex −1`, sans `known` | premier point jour −1 = départ ; jours `0…endIndex` ; `anchorGap` 0 ; point bas peut être le jour −1 | La fonction pure reçoit le jour d'ancrage −1 |
| Non-régression `simulate-what-if-curve.use-case.spec.ts` | tous verts après extraction | Extraction sans changement |
| Front (écran) : seule l'active modifiée | « Appliquer aux défauts » grisé en vue suivante ; actif dès qu'un budget de la suivante change ; écrit uniquement les budgets de la suivante | CA7 |

## Contrat de la route
`POST /periods/:periodId/reporting/what-if-next` (`:periodId` = l'active), `SupabaseAuthGuard`, accès par la RLS (lecteur peut simuler, autre utilisateur ou anonyme : rien).

Corps : `{ "activeBudgets"?: [{categoryId, amount}], "nextBudgets"?: [{categoryId, amount}] }`. Clé absente ou `null` = enregistrés (active) / défauts (suivante) ; `[]` = aucun budget. Montants en centimes (`IsCents`), signe conservé pour les virements.

Réponse :
```json
{
  "status": "ok | no_end_date | no_previous",
  "startDate": "2026-12-11", "endDate": "2026-12-20",
  "defaults": [{ "categoryId": "…", "amount": "-30000" }],
  "saved":     { "startBalance": "320000", "forecastBalance": "360000", "points": [{ "date": "2026-12-10", "balance": "320000" }], "lowest": { "date": "…", "balance": "…" } },
  "simulated": { "startBalance": "300000", "forecastBalance": "340000", "points": […], "lowest": {…} } | null
}
```
Sans `ok`, seuls `status` (et rien d'autre) sont présents. Erreurs : 400 (doublon, montant invalide), 404 (période non active, catégorie inconnue).

## Fichiers sensibles (le mode standard n'y touche pas)
- `functions/src/reporting/application/simulate-what-if-next-period.use-case.ts` et `.spec.ts`
- `functions/src/reporting/application/what-if-rhythm.ts` (extrait partagé) et `simulate-what-if-curve.use-case.ts` (extraction)
- `functions/src/reporting/domain/what-if-curve.spec.ts` (tests du jour −1 ; `what-if-curve.ts` inchangé)

Laissés au mode standard une fois le cas d'usage figé : contrôleur et DTO, module, `.http`, tout le front (dont le grisé de « Appliquer »). Le contrôleur dépend du type de réponse : il attend le mode `implementation`.

## Décision de Lucas (2026-12-11) — go
Conception validée telle quelle. À corriger en implémentation côté front (commit 192e3ad) : liste des catégories de la vue suivante tirée des montants par défaut (pas du détail de l'active) ; légende de la référence « active enregistrée + défauts ».
