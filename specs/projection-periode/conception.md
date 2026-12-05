# Conception — calcul de la projection de fin de période

## Ce que ça calcule ou décide
Entrées : période ouverte (début S, fin E), aujourd'hui, départ « À venir » et fenêtre de la période ouverte, période fermée précédente (début Ps, fin Pe, départ « À venir », fenêtre). Sortie : trois courbes jour par jour (réelle, projetée, précédente), le solde final projeté et le détail par catégorie, en centimes entiers (`bigint`).

## Données et structure
- `functions/src/reporting/domain/period-projection.ts` : fonction pure `buildPeriodProjection`, aucune lecture de base, aucun `Date.now`.
- Le cas d'usage (non sensible) charge les données, choisit la précédente, appelle la fonction et journalise. Il réutilise `loadPeriodForecastInput` (départ `startNonPending`, fenêtre déjà filtrée par `isInPeriodWindow`) et `sumAmountsBeforeDateByBalance` pour le départ de la précédente.

```ts
interface ProjectionTransaction {
  date: Date; amount: bigint; categoryId: string | null;
  pending: boolean; metadata?: { recurringId?: string };
}
interface PeriodProjectionInput {
  start: Date; end: Date; today: Date;            // dates calendaires UTC
  startNonPending: bigint;                        // solde initial + non pending avant S
  transactions: ProjectionTransaction[];          // fenêtre de la période ouverte (isInPeriodWindow)
  previous: { start: Date; end: Date; startNonPending: bigint;
              transactions: ProjectionTransaction[] }; // fenêtre de la précédente, bornée à end
}
interface ProjectionPoint { day: number; date: string;
  actual: bigint | null; projected: bigint | null; previous: bigint | null }
function buildPeriodProjection(i: PeriodProjectionInput): {
  points: ProjectionPoint[]; todayDay: number; lastDay: number;
  upcomingToday: bigint; finalBalance: bigint;
  byCategory: Array<{ categoryId: string | null; amount: bigint }>; // flux projetés, somme = finalBalance - upcomingToday
}
```

Les cas « pas de précédente » et « pas de fin » sont tranchés par le cas d'usage avant l'appel : réponse `status: 'no_previous' | 'no_end_date' | 'ok'`, sans courbe ni montant (messages côté front). Une précédente fermée sans fin se traite comme `no_end_date`.

## L'algorithme
Indices : jour j = nombre de jours depuis le début de la période (jour 0 = début).
1. `n` = jours entre S et `today` (min 0) ; `L` = jours entre S et E ; `D` = jours entre Ps et Pe ; `lastDay = min(D, L)` (CA3 : la courbe s'arrête à la durée de la précédente, ou à la fin de la période ouverte si elle est plus courte).
2. **Courbe réelle** (j de 0 à n) : `startNonPending` + somme des transactions **non `pending`** de la fenêtre avec `date <= today` et index <= j. `upcomingToday` = valeur au jour n (le « À venir » d'aujourd'hui).
3. **Courbe précédente** (j de 0 à D) : `previous.startNonPending` + somme des non `pending` de sa fenêtre avec index <= j (ses vrais soldes À venir, les `pending` n'y sont pas, comme partout).
4. **Rejeu** : flux de la précédente aux indices k tels que `n < k <= lastDay`, **toutes** transactions de sa fenêtre (`pending` comprises, tous types de catégories, sans catégorie comprise, montants signés). Une récurrente arrêtée est rejouée (CA8). Les transactions au-delà de `lastDay` sont ignorées.
5. **Tri des transactions de la période ouverte** à ajouter à la projection (retenues = « comptées comme du réel ») :
   - `pending` sans `recurringId` : retenue (CA4) ;
   - `pending` avec `recurringId` présent dans une transaction de la fenêtre de la précédente (même `recurringId`, quel que soit son état) : **exclue**, le rejeu la compte déjà (CA5) ;
   - `pending` avec `recurringId` absent de la précédente : retenue ;
   - non `pending` datée après aujourd'hui : retenue (elle n'est pas dans `upcomingToday`, qui s'arrête à aujourd'hui) ;
   - non `pending` datée jusqu'à aujourd'hui : déjà dans le réel, jamais ajoutée.
   Jour de placement d'une retenue : `max(index de sa date, n + 1)` (une `pending` ancienne tombe le premier jour projeté, jamais sur le jour 0 : pas de saut du point d'aujourd'hui), puis `min(·, lastDay)` (une retenue datée après l'horizon est comptée au dernier jour plutôt que perdue).
6. **Courbe projetée** (j de n à lastDay, seulement si `lastDay > n`) : au jour n = `upcomingToday` (raccord avec le réel), puis `projected[j] = projected[j-1] + rejeu du jour j + retenues placées au jour j`.
7. `finalBalance` = projeté au `lastDay` si `lastDay > n`, sinon `upcomingToday` (aujourd'hui au-delà de la durée de la précédente : courbe réelle seule, décision 5). `byCategory` = mêmes flux regroupés par `categoryId` (`null` = sans catégorie), triés par montant croissant puis id.
8. `points` : un par jour de 0 à `max(n, lastDay, D)` ; `actual`, `projected`, `previous` à `null` hors de leur plage. Le point du jour n porte `actual` et `projected` (même valeur).

## Arrondis, limites et cas particuliers
- Centimes entiers `bigint`, aucune division, aucun arrondi. Les montants sortent en chaîne.
- Fenêtre de la précédente bornée à sa fin (`isInPeriodWindow` sur période fermée ; chargement avec `endDate = Pe`) : si elle déborde sur la période ouverte, le rejeu s'arrête à Pe.
- Période ouverte commençant après aujourd'hui : `n = 0`.
- Double comptage `pending` non récurrente future + rejeu : accepté (hors périmètre).
- Hypothèses prises ici (à confirmer par le go) : le point du jour n reste le réel ; une retenue ancienne ou future au-delà de l'horizon est ramenée dans la plage.

## Exploitation
Journal `period_projection_built` dans le cas d'usage : `accountId`, `periodId`, `todayDay`, `lastDay`, `hasPrevious`, `status` ; ni montant ni libellé. Lecture seule, retour arrière par revert, pas de feature flag.

## Alternative écartée
Projeter par une moyenne de dépense journalière (dépensé depuis le début / n jours, prolongé jusqu'à la fin) : plus simple, mais ignore les revenus et les gros prélèvements à date fixe ; Lucas a choisi le rejeu de la précédente.

## Fichiers de la partie sensible (le mode standard n'y touche pas)
- `functions/src/reporting/domain/period-projection.ts`
- `functions/src/reporting/domain/period-projection.spec.ts`
- `functions/src/reporting/application/get-period-projection.use-case.ts` et son `.spec.ts` : câblage de la sensible (choix de la précédente, départs), laissés au mode `implementation`.

Le mode standard peut faire : front (page, hook, écran, `nav-config.ts`, messages), `supabase/queries/projection-periode.sql`. Le contrat de réponse est celui de la fonction (champs en chaîne) + `status` et `previousPeriodId`. Route et module attendent le cas d'usage : mode `implementation`.

## Cas de test qui prouvent que c'est juste
Base : S = 2026-11-01, E = 2026-11-30 (L = 29), aujourd'hui = 2026-11-05 (n = 4), `startNonPending` = 100000. Fenêtre ouverte, non `pending` : j2 -2000 (cat A), j4 -3000 (cat B). Réel : j0 100000, j1 100000, j2 98000, j3 98000, j4 95000 (= `upcomingToday`).
Précédente : Ps = 2026-10-01, Pe = 2026-10-31 (D = 30), départ 80000 ; k0 +200000 (cat Rev), k2 -5000 (A), k4 -1000 (A), k6 -4000 (B), k10 -7000 (A), k20 -2500 (B, `pending`, recurringId R1), k30 -1500 (A). `lastDay` = 29.
Courbe précédente : j0 280000, j2 275000, j4 274000, j6 270000, j10 263000, j20 263000 (`pending` exclue), j30 261500.

| # | Entrées (écart à la base) | Résultat attendu | Pourquoi |
| --- | --- | --- | --- |
| 1 | base | projeté j4 95000, j5 95000, j6 91000, j10 84000, j20 81500, j29 81500 ; final 81500 ; byCategory B -6500, A -7000 ; k30 (-1500) ignoré | rejeu après J+n, `pending` de la précédente comptée, borne `lastDay`, J+n exclu (k4 déjà dans le réel) |
| 2 | + ouverte : `pending` 11-12 (j11) -9000 (A), sans recurringId | j10 84000, j11 75000 ; final 72500 | CA4 : non récurrente comptée à sa date |
| 3 | + ouverte : `pending` 11-21 -2500 (B), recurringId R1 | final 81500 (inchangé) | CA5 : récurrente déjà dans la précédente, exclue |
| 4 | + ouverte : `pending` 11-25 (j24) -1200 (C), recurringId R2 absent de la précédente | final 80300 | CA5 : récurrente absente, comptée |
| 5 | + ouverte : `pending` 11-02 -800 (A), sans recurringId | j4 95000, j5 94200 ; final 80700 | `pending` ancienne placée à n+1, pas de saut au jour n |
| 6 | précédente plus courte : Pe = 10-20 (D = 19) ; lignes k20 et k30 absentes de sa fenêtre | lastDay 19, dernier point j19 ; rejeu -4000 (j6), -7000 (j10) ; final 84000 ; courbe précédente s'arrête à j19 | CA3 |
| 7 | cas 6 + ouverte : `pending` 11-25 (j24) -1200 (C), sans recurringId | final 82800, comptée à j19 | retenue au-delà de l'horizon ramenée à lastDay |
| 8 | cas 6 avec aujourd'hui = 11-22 (n = 21) | `projected` nul partout ; final = `upcomingToday` = 95000 | décision 5 : réel seul |
| 9 | période ouverte plus courte : E = 11-20 (L = 19), D = 30 | lastDay 19 ; final 84000 | fin de période ouverte respectée |
| 10 | précédente : + k15 -999 (C, recurringId R3 absent de l'ouverte) | final 80501 ; byCategory C -999 | CA8 : récurrente arrêtée rejouée |
| 11 | précédente : + k8 +1500 sans catégorie | final 83000 ; byCategory `null` +1500 | sans catégorie et revenus rejoués |
| 12 | précédente sans transaction après k4 | final 95000 ; projeté plat | rien à rejouer |
| 13 | + ouverte : non `pending` 11-10 (j9) -500 (A) | j8 ... j9 en baisse de 500 ; final 81000 | non `pending` future comptée à sa date, absente du réel |
| 14 | précédente avec Pe = 11-03 débordant, transaction à 11-04 hors de sa fenêtre | transaction ignorée | rejeu borné à la fin de la précédente |
| 15 | début de période après aujourd'hui | n = 0, `upcomingToday` = `startNonPending` | borne |
