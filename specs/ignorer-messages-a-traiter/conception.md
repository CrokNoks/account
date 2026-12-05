# Conception — Clés ignorées par compte (ignorer-messages-a-traiter)

Deux parties sensibles, liées : (1) la table, (2) la construction et l'usage des clés. Pas de reprise des `metadata.ignoredAnomalies` (décision de Lucas : l'info disparaît des anciennes périodes à la clôture) ; elles ne sont simplement plus lues.

## Ce que ça calcule ou décide
- (1) Stocker, par compte, l'ensemble des clés d'anomalies ignorées, sans doublon.
- (2) `type` + `transactionIds` -> clés `DUP-TRS-{id}` / `OUT-TRS-{id}` ; l'analyse d'un type écarte, avant groupement, les transactions dont la clé de ce type est ignorée.

## Données et structure

### 1. Table `public.ignored_anomaly_keys` (migration `20261205100000_ignored_anomaly_keys.sql`)
```
id          uuid PK default gen_random_uuid()
account_id  uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE
key         text NOT NULL CHECK (key ~ '^[A-Z]{3}-(TRS|CAT)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
created_at  timestamptz NOT NULL default now()
UNIQUE (account_id, key)
```
- Unicité `(account_id, key)` = idempotence CA8-bis : ignorer deux fois ne crée rien de plus ; elle sert aussi d'index pour lire par compte. Une même clé sur deux comptes est permise (CA4).
- Une seule colonne `key` (pas de colonnes type/cible séparées) : le besoin est « appartient-il à l'ensemble ? ». Le CHECK refuse une clé mal formée. Pas de FK vers transactions : la cible peut être `CAT` plus tard, et la clé survit à une suppression sans effet (inoffensive).
- RLS activée, alignée sur `smart_rules` (migration `20261101100000`) via `has_account_access` :
  - SELECT : `'read'` (un partage en lecture voit les anomalies filtrées comme le propriétaire) ;
  - INSERT : `'write'` (mêmes droits que l'ignorance actuelle) ;
  - pas de UPDATE ni DELETE (pas d'annulation, hors périmètre ; le retour arrière se fait en SQL admin).
- Pas de trigger `updated_at` (ligne immuable).

### 2. Clés et filtrage (côté `functions/`)
- **Fonction pure** `functions/src/reporting/domain/anomaly-keys.ts` (nouvelle, < 40 lignes) :
  - `anomalyKey(type: 'duplicate'|'outlier', transactionId): string` ; table `{duplicate:'DUP', outlier:'OUT'}` + cible `TRS` ;
  - `isIgnored(ignored: ReadonlySet<string>, type, transactionId): boolean`.
  - Seul endroit qui connaît le format (utilisé par les deux use cases).
- **Dépôt** : port `IgnoredAnomalyRepository` (`reporting/domain/ignored-anomaly.repository.interface.ts`) + `SupabaseIgnoredAnomalyRepository` (`reporting/infrastructure/`), même convention que `SupabaseTagRepository` (client `SUPABASE_CLIENT`, `toDomainError`). Câblé dans `reporting.module.ts` (`provide: IgnoredAnomalyRepository`, importe `SupabaseModule`).
  - `findKeysByAccount(accountId): Promise<Set<string>>` : `select key where account_id = ?` (lecture simple ; volume borné par le nombre d'ignorances).
  - `addKeys(accountId, keys[]): Promise<void>` : un seul `upsert([...], { onConflict: 'account_id,key', ignoreDuplicates: true })` = un seul appel PostgREST = une seule instruction SQL, atomique (toutes ou aucune), idempotent.
- **get-anomalies** : lit `findKeysByAccount(accountId)` une fois (en parallèle de la lecture des transactions), puis `findDuplicates` et `findOutliers` reçoivent l'ensemble et font `if (isIgnored(set,'duplicate',t.id)) continue;` à la place des lignes 123-125 et 162-164, donc **avant** le groupement (clé de groupe et moyenne des catégories inchangées). `findOutliers` : la moyenne historique continue d'inclure les transactions ignorées (on n'écarte que du candidat, comme aujourd'hui). Plus aucune lecture de `metadata.ignoredAnomalies`.
- **ignore-anomaly** (nouvelle signature : dépôt de transactions + dépôt de clés) :
  1. vérifier chaque transaction avec `ensureBelongsToAccount` (404 identique inconnue / autre compte) ; **aucune écriture avant que toutes passent** ;
  2. dédoublonner les ids, construire les clés `anomalyKey(type, id)` ;
  3. `addKeys(accountId, keys)` en un appel (toutes ou aucune) ;
  4. log structuré : `{event:'anomaly_ignored', type, accountId, count}` (ni libellé, ni montant, ni id de transaction).
  Plus de réécriture de transactions ni de `updateMany`.
- `IgnoreAnomalyDto` : `@ArrayMaxSize(100)` sur `transactionIds` (décision de Lucas).

## Décisions de Lucas (validation conception)
- Ancien système supprimé : plus aucune lecture ni écriture de `metadata.ignoredAnomalies` (use cases, types, front). La migration exécute `UPDATE public.transactions SET metadata = metadata - 'ignoredAnomalies' WHERE metadata ? 'ignoredAnomalies'` (test SQL). Retour arrière : l'ancien code ne retrouve plus ses ignorées.
- Borne de 100 ids par requête (test).
- Doublon dont une transaction est supprimée : les autres restent ignorées (clé par transaction), test ajouté.

## Arrondis, limites et cas particuliers
- Aucun montant ajouté. Les seuils de détection (>= 500 centimes, moyenne x3, >= 3 en historique) ne changent pas.
- Ignorer `duplicate` n'écarte pas la transaction des `outlier` et inversement (CA3) : les clés diffèrent par le code.
- Un doublon A/B ignoré : A et B écartés ; une nouvelle C identique arrive, C seule ne forme pas de groupe (hypothèse assumée de la spec).
- Ordre de déploiement : migration puis code. Avec le code déployé avant la migration, la lecture de la table échouerait : migration d'abord.
- Si la lecture des clés échoue dans get-anomalies : l'erreur remonte (pas de repli silencieux qui ferait réapparaître des messages).
- `ON DELETE CASCADE` sur le compte uniquement.

## Exploitation
- Journal `anomaly_ignored` (mesure d'impact : comptage par période, par type). Erreurs d'écriture : exception NestJS habituelle, loguée par le filtre existant.
- Retour arrière : revert du code ; la table reste ; métadonnées intactes. Pour rendre un message : `delete from ignored_anomaly_keys where account_id = … and key = …`.
- Pas de feature flag (spec).

## Alternative écartée
Garder `metadata.ignoredAnomalies` et seulement changer la croix : plus simple, mais réécrit des transactions (updated_at, risque d'écrasement concurrent des métadonnées), ne distingue pas les cibles non-transactions et la spec demande la table. Autre écart : une clé par groupe de doublon (hash) au lieu d'une par transaction : une nouvelle transaction identique ferait réapparaître le message, et la clé dépendrait du groupement.

## Fichiers de la partie sensible (relecture contrôle 2)
- `supabase/migrations/20261205100000_ignored_anomaly_keys.sql` (table, unicité, CHECK, RLS)
- `supabase/tests/ignored_anomaly_keys_test.sql`
- `functions/src/reporting/infrastructure/reporting.controller.ts` (borne `@ArrayMaxSize(100)`) et `functions/test/e2e-app.ts` (mock)
- `functions/src/reporting/domain/anomaly-keys.ts` (+ `.spec.ts`)
- `functions/src/reporting/domain/ignored-anomaly.repository.interface.ts`
- `functions/src/reporting/infrastructure/supabase-ignored-anomaly.repository.ts` (+ `.spec.ts`)
- `functions/src/reporting/application/ignore-anomaly.use-case.ts` (+ spec)
- `functions/src/reporting/application/get-anomalies.use-case.ts` (+ spec) : seulement les deux filtres et la lecture des clés
- `functions/src/reporting/reporting.module.ts` (câblage, non sensible en soi mais lié)

Écart avec la spec : la spec liste « un dépôt » sans chemin ; je crée port + implémentation + fonction pure `anomaly-keys.ts` (3 fichiers, aucun hors `reporting/`).

## Cas de test qui prouvent que c'est juste
Le test 1 (règle critique) est écrit et vu échouer avant tout code.

| # | Entrées | Résultat attendu | Pourquoi |
| --- | --- | --- | --- |
| 1 | `ignore(compte1, [A,B], 'duplicate')` | `addKeys` appelé une fois avec `['DUP-TRS-A','DUP-TRS-B']` ; puis `get-anomalies` avec ces clés : plus de doublon A/B | règle critique |
| 2 | mêmes ids A/B sur compte2, clés ignorées seulement sur compte1 | doublon A/B toujours présent sur compte2 ; clés lues par compte | CA4 |
| 3 | clé `OUT-TRS-A` ignorée, A en doublon avec B | doublon A/B toujours détecté ; A écartée des outliers seulement | CA3 |
| 4 | clé `DUP-TRS-A` ignorée, A outlier | outlier A toujours détecté | CA3 inverse |
| 5 | `ignore` avec A du compte1 et B d'un autre compte | 404, `addKeys` jamais appelé | vérif avant écriture |
| 6 | `ignore` avec id inconnu | 404 identique, rien écrit | pas de fuite |
| 7 | `addKeys` échoue | erreur propagée, rien d'autre écrit | CA7 (toutes ou aucune) |
| 8 | ids en double dans `transactionIds` | une clé par id unique | idempotence |
| 9 | `anomalyKey('duplicate','x')`, `('outlier','x')` | `DUP-TRS-x`, `OUT-TRS-x` | format |
| 10 | doublon ignoré A/B ; autre doublon C/D | seul C/D reste | écartement avant groupement |
| 11 | outlier : A ignorée, historique la contient | moyenne inchangée, A non listée | moyenne non faussée |
| 12 | anciennes `metadata.ignoredAnomalies` présentes, aucune clé | plus lues : le message réapparaît (pas de reprise, assumé) | n'est plus lu |
| SQL c | insert de la même clé deux fois (même compte) / deux comptes | 2e refusé (23505) / accepté | unicité |
| SQL d | clé mal formée (`DUP-TRS-zzz`, `XX-TRS-…`) | refusée par le CHECK | contrainte |
| SQL e | RLS : propriétaire / partage write / partage read / étranger | insert ok / ok / refusé / refusé ; select ok / ok / ok / 0 ligne | alignée sur smart_rules |
| 13 | doublon A/B/C ignoré, B supprimée (absente des transactions) | A et C restent écartés | clé par transaction |
| 14 | DTO avec 101 ids | refusé (400) | borne |
| SQL g | metadata `{ignoredAnomalies:[..], dueDate:..}` + autre ligne sans la clé, migration rejouée | clé retirée, autres clés conservées | nettoyage |
| SQL f | suppression du compte | clés supprimées (cascade) | intégrité |

## Incréments non sensibles (peuvent avancer en parallèle, mode `standard`)
1. **Croix visible 44 px** : `frontend/src/features/reporting/ui/anomalies-widget.tsx` (retirer `opacity-0 group-hover`, zone cliquable >= 44 px de haut sur mobile, ligne toujours cliquable vers Opérations) + `anomalies-widget.test.tsx` (CA5). Aucun contrat d'API modifié : indépendant.
2. **CA8 « Tout est à jour »** : à vérifier par un test front dans `to-handle` / widget si tout est ignoré (aucune modification attendue ; au besoin test seul).
3. **Doc** `docs/reporting.md` (documentaliste, après le code).

À laisser pour `implementation` : tout ce qui touche la table, les deux use cases, le dépôt et le module (câblage dépendant du dépôt). Le front reste compatible tant que la route `anomalies/ignore` garde son contrat.
