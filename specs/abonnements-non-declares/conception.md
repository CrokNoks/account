# Conception — repérage des séries non déclarées

## Ce que ça calcule ou décide
Transactions du compte (6 mois), récurrentes déclarées, clés ignorées, date du jour → liste de propositions de récurrentes (une par série repérée, ni déclarée ni ignorée).

## L'algorithme
Fonction pure `findUndeclaredSubscriptions({ transactions, recurrings, ignoredKeys, today })` dans `domain/undeclared-subscriptions.ts`.

1. **Libellé normalisé** `normalizeLabel(s)` : minuscules, accents retirés (NFD), tout ce qui n'est pas `a-z` devient un espace (chiffres et ponctuation compris), espaces réduits et rognés. « PRLV 4521 NETFLIX » → `prlv netflix`. Vide → transaction ignorée.
2. **Transactions retenues** : montant < 0, non `pending`, sans `metadata.transferId`, sans `metadata.source = 'recurring'` ni `metadata.recurringId`, libellé normalisé non vide.
3. **Regroupement** par `libellé normalisé | montant exact` (centimes, bigint).
4. Par groupe, regroupement par mois civil `YYYY-MM`. Soit M le dernier mois du groupe :
   - M doit être le mois en cours ou le précédent (CA4) ;
   - M doit compter **une seule** occurrence (sinon rien) ;
   - la série est la suite de mois consécutifs se terminant à M, **chacun avec une seule occurrence** (un mois à 2 occurrences ou un mois manquant la coupe) ; longueur ≥ 3.
5. **Jours** : référence = jour de la dernière occurrence `d`. Pour chaque occurrence du mois `m` de jour `j` : `|j − min(d, joursDuMois(m))| ≤ 3`. Ainsi une dépense du 31 tombant le 28/29/30 en mois courts reste dans la série. Pas de rebouclage entre fin et début de mois (le 30 et le 2 ne sont pas voisins : série ratée, sans coût).
6. **Exclusions**, dans l'ordre : (a) clé ignorée `SUB-SER-…` ; (b) déjà déclarée : une récurrente de même |montant| dont le libellé normalisé est égal à celui de la série, ou inclus dans celui-ci (ou l'inverse) **par mots entiers** (`« netflix »` ⊂ `prlv netflix`) ; une récurrente au libellé vide après normalisation ne couvre rien par le libellé.
7. **Sortie** : `{ key, normalizedLabel, label, amount, categoryId, dayOfMonth, occurrences }` ; `label`, `amount` (signe conservé : négatif), `categoryId` et `dayOfMonth` viennent de la **dernière occurrence**. Tri : jour du mois puis libellé (stable).

## Données et structure
- Fonction pure, aucune lecture : le cas d'usage lit les transactions de `début du mois courant − 6 mois` à aujourd'hui (`findAllByAccountUnpaginated`), les récurrentes (`findAllByAccount`) et les clés (`findKeysByAccount`, erreur remontée, pas de repli).
- Clé de série (dans `anomaly-keys.ts`, seul endroit qui connaît le format) : `SUB-SER-` + 32 hex de `sha256(libelléNormalisé|montantAbsolu)` mis en forme d'UUID. L'ignorance porte donc sur (libellé, montant) : un changement de prix refait apparaître la série.
- Ignorer : le client envoie `normalizedLabel` + `amount` ; le serveur renormalise, refuse un libellé vide (400) et calcule la clé. Écriture à droit « write » (RLS). Création : route existante `POST /:accountId/recurring` ; une fois la récurrente créée, la règle « déjà déclarée » masque la série (aucune clé écrite).
- Migration : le CHECK de `ignored_anomaly_keys.key` accepte aussi `SUB-SER-{forme uuid}`.

## Arrondis, limites et cas particuliers
Centimes bigint exacts, aucune tolérance de montant. Montant du dernier mois seul retenu pour la création (identique dans la série). Mois en cours sans occurrence : accepté. Occurrences dans le futur (non pending) hors fenêtre (borne = aujourd'hui). Priorité : ignorée > déclarée > proposée ; toute exclusion supprime la proposition.

## Retour arrière
Revert + nouvelle livraison. La migration est rétrocompatible ; les clés `SUB-SER-…` se suppriment en base ; les récurrentes créées se suppriment par l'écran Récurrentes.

## Alternative écartée
Tolérance de montant (±x %) ou rebouclage des jours entre fin/début de mois : plus de rappel, mais risque de fausses propositions qui doubleraient le prévisionnel. Une série ratée n'a pas de coût.

## Cas de test qui prouvent que c'est juste
| Entrées | Résultat attendu | Pourquoi |
| --- | --- | --- |
| 3 mois consécutifs, « Netflix » −1399 jours 5,6,5 | 1 proposition, jour = 5 | CA1 |
| « PRLV 4521 NETFLIX » / « prlv 8830  netflix » / « Prlv 12 Netflix » | 1 série | CA2 |
| un mois avec 2 occurrences (dernier ou milieu) | rien | CA3 |
| montant −1399 / −1399 / −1400 | rien | CA3 |
| jours 5, 5, 9 (écart 4) / 5,5,8 (écart 3) | rien / proposée | bornes CA3 |
| seulement 2 mois ; mois manquant au milieu | rien | CA3 |
| dernière occurrence il y a 2 mois / le mois précédent | rien / proposée | CA4 |
| mois en cours sans occurrence, série jusqu'au mois précédent | proposée | hypothèse |
| déclarée « Netflix » 1399 vs série `prlv netflix` 1399 ; montant différent | rien ; proposée | CA5, doublon canard |
| récurrente « Net » vs série « netflix » | proposée | mots entiers, pas sous-chaîne |
| récurrente de signe positif, même |montant| | rien | valeur absolue |
| transactions `source: recurring` / `recurringId` / `pending` / `transferId` / revenus | rien | CA5 |
| clé ignorée | rien ; même libellé, autre montant → proposée | CA7 |
| 31, 28 (fév.), 31 / 30, 28, 29 | proposée | fins de mois |
| libellé « 12345 » seul | rien | libellé vide |
| dernière occurrence −1399 | proposition montant −1399 (signe de la dernière) | canard |
