# Conception — Courbe « Et si » : répartition au rythme passé et ancrage sur le prévu

## Ce que ça calcule ou décide
À partir du solde À venir d'aujourd'hui, des transactions futures déjà saisies, du budget restant et du revenu attendu par catégorie, et du rythme de la période précédente : le solde de fin de journée de chaque jour restant, dont le dernier = le prévu au centime, et le point bas. Lecture seule.

## Identité qui fait tomber juste
D'après `computePeriodForecast`, par catégorie `retenu = réel + reste` (dépense : `-reste`, revenu : `+attendu`). Donc :
`prévu = départ + Σ réel (toutes transactions de la fenêtre) + Σ attendu − Σ reste`.
La courbe part du réel À venir `A` (celui de la Projection) et pose : (i) les transactions connues non encore comptées, à leur date ; (ii) `−reste` et `+attendu` répartis. Ce qui sépare encore `A + (i) + (ii)` du prévu (`ecart`) devrait valoir 0 ; s'il ne vaut pas 0 (pending d'avant le début de période, transaction passée d'une catégorie disparue), il est posé sur le **premier jour restant** : le dernier point = prévu **par construction**, sans ajustement final. Les tests exigent `ecart = 0` dans les cas nominaux.

## Signature (fonction pure, `what-if-curve.ts`, bigint)
```ts
interface WhatIfCurveInput {
  todayIndex: number;      // n : jour d'aujourd'hui depuis le début (0 = 1er jour)
  endIndex: number;        // dernier jour de la période
  todayBalance: bigint;    // A : réel À venir, jour n inclus
  targetBalance: bigint;   // prévu (enregistré ou simulé)
  known: Array<{ day: number; amount: bigint }>;  // pending + datées après aujourd'hui, montant signé
  buckets: Array<{         // une par catégorie à reste > 0 (sortie) ou attendu > 0 (entrée)
    amount: bigint;        // > 0 : à répartir (valeur absolue)
    sign: 1n | -1n;        // +1 revenu / virement entrant, -1 dépense / épargne / virement sortant
    weights: Map<number, bigint>; // poids par jour de période (rythme passé), jours > n seulement utiles
  }>;
}
buildWhatIfCurve(input): {
  points: Array<{ day: number; balance: bigint }>; // du jour n au dernier jour restant
  lowest: { day: number; balance: bigint };
  anchorGap: bigint;                               // `ecart`, 0 en nominal
}
```
`computePeriodForecast` expose en plus `expectedByCategory` (Σ = `expectedIncome`) ; le cas d'usage construit `buckets` (reste → sign −1, attendu → sign +1) et les poids (précédente `findPrevious`, jour k = numéro de jour depuis son début, `net` de la catégorie ce jour-là, pending comprises, `max(0, ±net)` : dépenses lues en sortie, revenus en entrée ; jours au-delà de la durée de la précédente = 0).

## Algorithme
1. `last = max(endIndex, n)` ; jours restants `R = [n+1 … last]`. Si `n ≥ endIndex` (période en retard) : `R = [n]`, tout est posé sur aujourd'hui.
2. Pour chaque bucket : `W = Σ poids sur R`. Si `W = 0` : poids 1 sur chaque jour de R (égalité). Part du jour j = `amount × poids(j) ÷ W` (division entière bigint, positif). `reliquat = amount − Σ parts` ajouté au **dernier jour** de R, même si son poids est 0. Σ des parts = `amount` exactement.
3. `flux(j)` = Σ `sign × part` des buckets + Σ `known` ramenés dans `[n+1, last]` (clamp comme `period-projection.ts:210` ; en retard : sur n).
4. `ecart = target − (A + Σ flux)`. Il est ajouté à `flux(premier jour de R)`.
5. Soldes : `solde(n) = A` (+ flux(n) si période en retard, R = [n]) ; puis `solde(j) = solde(j−1) + flux(j)` sur R.
6. Point bas : minimum des soldes de n à `last` (n compris) ; à égalité, le jour le plus tôt.
Bigint partout, jamais de flottant ; déterministe (pas d'ordre de Map qui compte : les sommes sont commutatives).

## Cas particuliers
- Rien à répartir (catégorie dépassée, reste 0) : pas de bucket. Budget d'un virement ignoré : pas de bucket (porté par `computePeriodForecast`).
- Catégorie absente de la précédente ou sans dépense sur les jours restants : égalité (hyp. 3).
- Transactions futures d'une catégorie disparue : non passées en `known` (comme le prévu) ; si elles pèsent dans `A`, `ecart` ≠ 0 les absorbe au jour 1 (risque connu, hyp. 12).
- Un seul jour restant : `part = amount` (reliquat inclus).
- Montants négatifs d'`amount` interdits en entrée (valeurs absolues faites par le cas d'usage).
- Libellé : le point bas de la courbe dit « avec vos budgets », distinct de la trésorerie prévue (récurrentes seules).

## Données et structure
Fonction pure `functions/src/reporting/domain/what-if-curve.ts` (< 150 lignes), appelée deux fois (budgets enregistrés, budgets simulés) avec le même `todayBalance`, `known`, poids ; seuls `targetBalance` et `buckets` changent. Rien n'est écrit.

## Retour arrière
Revert du commit ; aucune migration, aucune donnée.

## Alternative écartée
Poser le prévu comme dernier point et lisser l'écart sur la courbe (« ajustement final ») : plus simple, mais cache les erreurs de répartition. Ici le reliquat va au dernier jour, `ecart` est exposé et testé à 0.

## Exemple à la main (centimes)
Période de 5 jours (0 à 4), aujourd'hui = jour 1, `A = 200000` (2 000,00 €), `R = {2,3,4}`.
- Courses (dépense), reste 10001 (100,01 €), poids de la précédente j2/j3/j4 = 3000 / 0 / 1000, `W = 4000` : j2 = ⌊10001×3000/4000⌋ = 7500 ; j3 = 0 ; j4 = ⌊10001×1000/4000⌋ = 2500 ; Σ = 10000, reliquat 1 → j4 = 2501. Total 10001 ✓.
- Salaire (revenu), attendu 150000, poids 0 / 0 / 1 : j4 = 150000.
- Connue : facture pending −4500 le jour 3 (catégorie dont le budget est entièrement consommé : reste 0).
- Prévu = `A − 4500 − 10001 + 150000` = **335499**, `ecart = 0`.

| Jour | Flux | Solde |
| --- | --- | --- |
| 1 (aujourd'hui) | | 200000 |
| 2 | −7500 | 192500 |
| 3 | −4500 | 188000 |
| 4 | −2501 + 150000 | **335499 = prévu** |

Point bas : 188000 au jour 3.

## Cas de test (`what-if-curve.spec.ts`)
| Entrées | Résultat attendu | Pourquoi |
| --- | --- | --- |
| Exemple ci-dessus | points 200000/192500/188000/335499 ; bas 188000 j3 ; ecart 0 | calcul à la main, dernier point = prévu |
| Même entrées deux fois | courbes égales | (c) déterminisme |
| Aucun budget modifié : mêmes buckets que l'enregistré | courbes identiques, dernier = `forecastBalance` | CA3 |
| Reste simulé 5000 au lieu de 10001 (cible 340500) | j2 −3750, j4 −1250 ; dernier 340500 | CA4, division exacte |
| Poids tous à 0 sur R, reste 10001, R = {2,3,4} | 3333 / 3333 / 3335 | rythme nul : égalité, reliquat au dernier |
| Un seul jour restant (n = end−1) | tout sur ce jour, dernier = prévu | borne |
| Reste non divisible (10 ; poids 1/1/1) | 3 / 3 / 4 ; Σ = 10 | reliquat |
| Poids nul sur le dernier jour, reliquat 1 | le reliquat va quand même au dernier jour | hyp. 4 |
| Catégorie dépassée (aucun bucket) | rien ajouté, dernier = prévu | rien à répartir |
| Période en retard (n ≥ end) | un seul point (jour n) = prévu ; bas = ce point | cas du canard |
| `known` daté avant n+1 ou après la fin | ramené sur n+1 / dernier jour | clamp |
| `known` seul, sans bucket | à sa date, dernier = prévu | CA6 |
| Cible ≠ A + flux (+300) | `anchorGap` = 300 au premier jour restant, dernier = prévu | ancrage sans ajustement final |
| Égalité de soldes minimaux | le jour le plus tôt | hyp. 8 |
| Gros montants (10^12) | pas de perte, Σ parts = amount | bigint |
| `computePeriodForecast`, `period-forecast.spec.ts` | `expectedByCategory` somme = `expectedIncome` ; revenu réel négatif, virement entrant à réel négatif (attendu 0) | exposition sans changer le calcul |

## Fichiers de la partie sensible (le mode `standard` n'y touche pas)
- `functions/src/reporting/domain/what-if-curve.ts` et `what-if-curve.spec.ts`
- `functions/src/reporting/domain/period-forecast.ts` (ajout de `expectedByCategory`) et `period-forecast.spec.ts`
- `functions/src/reporting/application/simulate-what-if-curve.use-case.ts` et `.spec.ts` : construit `known`, `buckets` et poids ; il applique la règle, donc relu avec la fonction pure.

Non sensibles (standard) : route, DTO, module, `http/et-si-courbe.http` (écrit, lancé après), tout le front.

## Décision de Lucas (2026-12-11) — go, avec le passé
Conception validée. Ajout : la réponse contient aussi les points **du début de la période jusqu'à aujourd'hui inclus**, au réel À venir jour par jour (même calcul que l'`actual` de la Projection, `period-projection.ts`). Ces points sont identiques pour `saved` et `simulated` ; la partie à venir suit l'algorithme ci-dessus. Le point bas reste calculé d'aujourd'hui à la fin. Contrat fixé par le front (commit e0f9e8b) : `POST /{accountId}/periods/{periodId}/reporting/what-if-curve`, corps `{}` ou `{ budgets }`, réponse `{ status, saved?, simulated? }`, `Line = { points: [{ date, balance }], lowest: { date, balance } }`, `simulated` aux mêmes dates que `saved` ; le front est à adapter pour tracer aussi les jours passés.
