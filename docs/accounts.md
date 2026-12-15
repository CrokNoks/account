# Accounts — comptes bancaires de l'utilisateur et partage avec d'autres personnes

Mise à jour : 2026-12-15 · Commit : efbcbb9 (use-cases-accounts-categories : logique des routes déplacée du controller vers des cas d'usage, références recalées ; aucune règle modifiée) ; avant : a53ac34 (saisie-vocale-depense : `GET /accounts` renvoie `permission`) ; avant : 48fddba (nettoyage-clarte : références de lignes recalées ; aucune règle modifiée) ; avant : 67441b2 (virements-deux-cotes : effet du partage en lecture sur la suppression de transactions et sur les virements) ; avant : ac92968

## Vocabulaire
| Mot | Ce que ça veut dire ici |
| --- | --- |
| Compte | Un portefeuille (courant, épargne, espèces) qui contient des transactions |
| Propriétaire | Celui qui a créé le compte (`owner_id`) |
| Partage | Droit donné à un autre utilisateur sur un compte : `read` (lecture) ou `write` (lecture + écriture) |
| Solde initial | Montant du compte avant la première transaction, en centimes |

## Règles métier
| Règle | Source | Testée |
| --- | --- | --- |
| Un compte a un nom obligatoire ; solde initial 0 par défaut. Il n'a plus de description | `functions/src/accounts/domain/account.entity.ts`, `accounts.controller.ts:34-56` (DTO) | ✅ `account.entity.spec.ts` |
| Le nom est limité à 255 caractères (colonne `varchar(255)`) et doit contenir autre chose que des espaces (`@MaxLength(255)`, `@Matches(/\S/)`), création et modification : sinon 400 « name must be shorter than or equal to 255 characters » / « name must not be blank » (sans cela : 500 ou compte au nom vide). Le formulaire front exige déjà un nom (`required`) | `accounts.controller.ts` (DTO) | ✅ e2e `validation.e2e-spec.ts`, `http/entrees-invalides.http` |
| Le propriétaire d'un compte créé est l'utilisateur du token | `accounts.controller.ts:185` (`req.user.id`) | ✅ use case seul : `create-account.use-case.spec.ts` |
| Le solde initial est reçu en chaîne d'entier de centimes signé dans ±(2^53 − 1) (`@IsCents` / `parseCents`, `shared/`), décimal, notation scientifique ou hors bornes → 400, « -0 » lu comme 0 (création et modification) | `accounts.controller.ts` (DTO), `shared/domain/cents.ts` | ✅ e2e `validation.e2e-spec.ts` |
| La liste des comptes ne filtre pas dans le code : elle s'appuie sur la base, qui renvoie comptes possédés + partagés avec soi | `supabase-account.repository.ts:40-53`, `20260106081523_remote_schema.sql` (policy « Users can view accounts… ») | ✅ `get-accounts.use-case.spec.ts` (repo simulé) |
| Seul le propriétaire peut partager un compte | `application/share-account.use-case.ts:28-33` (`loadOwnedAccount`, 403 « Only the account owner can manage shares ») | ❌ |
| On ne peut partager qu'avec un utilisateur existant (déjà connecté au moins une fois, trouvé par email dans `app_users`) | `share-account.use-case.ts:35-40` | ❌ |
| On ne peut pas partager avec soi-même | `share-account.use-case.ts:42-46` | ❌ |
| Repartager avec la même personne remplace sa permission (une seule ligne par compte+utilisateur) | `supabase-account-share.repository.ts:51` (upsert avec `onConflict: 'account_id,user_id'`, sans quoi la base refusait le doublon : 500), contrainte `UNIQUE(account_id, user_id)` `20251221_schema_complete.sql:121` | ❌ |
| Seul le propriétaire peut retirer un partage (compte inconnu : 404 ; autre que le propriétaire : 403 « Only owner can remove shares ») | `application/remove-account-share.use-case.ts:18-27`, `application/load-owned-account.ts:10-20` | ✅ `remove-account-share.use-case.spec.ts` |
| Modifier un compte : réservé au propriétaire (403 sinon, 404 si le compte est inconnu ou invisible) ; seuls les champs fournis changent (nom, solde initial). 403 pour un utilisateur qui voit le compte via un partage, 404 pour un utilisateur sans aucun accès (la base cache le compte) ; rien n'est écrit dans les deux cas | `application/update-account.use-case.ts:18-37`, `application/load-owned-account.ts:10-20` (règle d'accès commune aux actions réservées au propriétaire : 404 testé d'abord, puis 403), `accounts.controller.ts:148-172` | ✅ `update-account.use-case.spec.ts`, e2e `cross-account-references.e2e-spec.ts`, `accounts.e2e-spec.ts:135-160` |
| Ancien champ `description` : création et modification l'acceptent encore (pour un front en cache) mais l'ignorent, sans erreur ni stockage ni renvoi. Un PATCH qui ne contient que `description` répond 200 et le compte reste inchangé. Tout autre champ inconnu (ex. `type`) reste refusé en 400 | `shared/infrastructure/ignored-legacy-field.decorator.ts`, `accounts.controller.ts:45,70` ; 400 : `shared/infrastructure/route-id.pipe.ts:35-36` | ✅ `accounts.e2e-spec.ts:78-133` |
| **Permission de l'appelant** : `GET /accounts` ajoute à chaque compte `permission` = `owner` (l'appelant est le propriétaire), `write` (son partage est en écriture) ou `read` (partage en lecture, ou aucun partage trouvé : valeur par défaut « par prudence »). Calculée par compte, une lecture des partages par compte non possédé (`findAllByAccount`) ; les réponses de création et de modification ne portent pas ce champ. Côté front, `Account.permission` est facultatif (absent : propriétaire ou inconnu) et la saisie vocale refuse un compte `read` | `application/get-accounts.use-case.ts:18-40` (`execute`, `permissionOf`), `accounts.controller.ts:209-221` (`findAll`), `frontend/src/features/accounts/model/types.ts:8-9` | ✅ `get-accounts.use-case.spec.ts`, e2e `accounts.e2e-spec.ts` |
| Les réponses (création, liste, modification) ne contiennent pas `description` | `accounts.controller.ts:164-171` | ✅ `accounts.e2e-spec.ts:79,92,120` |
| En base : voir un compte = propriétaire ou partagé ; créer = être propriétaire du compte créé ; modifier/supprimer = propriétaire | `supabase/migrations/20251221_schema_complete.sql:168-186` | ❌ |
| En base : fonction `has_account_access(compte, 'read'|'write')` : vrai si propriétaire ; sinon si partage de même permission (un `write` donne aussi `read`). Utilisée par les règles des autres tables (transactions, tags). Fonction `SECURITY DEFINER` au `search_path` figé (`public, pg_temp`), comme `get_owned_account_ids`, `auto_assign_user_id` et `sync_app_users` | `20260106081523_remote_schema.sql:48-70`, `20261127100000_security_definer_search_path.sql` | ❌ |
| Effet d'un partage `read` sur les transactions : la base ignore en silence la suppression d'une transaction du compte partagé (0 ligne, pas d'erreur) ; depuis le 2026-11-26 l'API compte les lignes supprimées et répond **403** « You do not have permission to modify this resource » au lieu d'un 204 qui ne supprimait rien. Un partage `read` sur le compte d'en face d'un virement empêche aussi de modifier le montant/la date ou de supprimer l'autre côté (403), un compte sans aucun accès donne 404. Détail : `docs/transactions.md` | `functions/src/transactions/infrastructure/supabase-transaction.repository.ts:367-386`, `transactions/application/transfer-write-access.service.ts:27-42` | ✅ `supabase-transaction.repository.spec.ts`, `bulk-delete-transactions.use-case.spec.ts`, e2e `transactions.e2e-spec.ts` (dépôts simulés, pas de vraie RLS) |
| En base : les partages sont gérables/visibles par le propriétaire ; un utilisateur voit aussi les partages qui le concernent | `20260106081523_remote_schema.sql:75-95` | ❌ |
| En base : `app_users` lisible par tout utilisateur connecté | `20251221_schema_complete.sql:321` | ❌ |
| `null` refusé en 400 sur `name` et `initialBalance`, à la création comme à la modification (champ absent = inchangé) | `accounts.controller.ts` (`@IsOptionalNotNull()`) | ✅ `functions/test/validation.e2e-spec.ts` (« null on a field that cannot be null »), `http/null-refuse.http` |

## Ce qu'on stocke
- Compte (`accounts`) : id, nom, propriétaire, solde initial (centimes, BIGINT depuis `20260307000000_migrate_to_v2.sql:14-15`), dates de création/modification. La colonne `description` a été supprimée par `20261031100000_drop_description_from_accounts.sql` (à appliquer après le déploiement du back qui ne l'écrit plus) ; le repository écrit exactement les colonnes du compte (test `supabase-account.repository.spec.ts`).
- Partage (`account_shares`) : id, compte, utilisateur, permission (`read`|`write`), date. Suppression du compte supprime ses partages (CASCADE).
- Utilisateur (`app_users`) : id, email (copie de l'auth Supabase).
- Front : un solde initial non vide et illisible est refusé avec un message d'erreur (création et modification) au lieu d'être enregistré comme 0.
- Front : compte actif et période active mémorisés dans le navigateur (`features/accounts/model/use-account-store.ts`) ; changer de compte remet la période à vide.

## Ce qu'on peut faire
Toutes les routes : connecté (token exigé via `@UseGuards` sur le contrôleur, `accounts.controller.ts:93`). Pas de middleware ni de décorateur d'identité ; `req.user` vient du guard (voir `auth.md`).

| Action | Point d'entrée | Qui | Effet | Source |
| --- | --- | --- | --- | --- |
| Lister mes comptes | `GET /accounts` | connecté ; filtrage par la base (RLS) ; `req.user.id` lu pour calculer `permission` | comptes possédés + partagés, chacun avec `permission` (`owner`, `write`, `read`) | `application/get-accounts.use-case.ts:18`, `accounts.controller.ts:209` |
| Créer un compte | `POST /accounts` | connecté, devient propriétaire | compte créé | `application/create-account.use-case.ts`, `accounts.controller.ts:181` |
| Modifier un compte | `PATCH /accounts/:id` | connecté + propriétaire contrôlé (403 sinon, 404 si le compte n'existe pas), sans écriture en cas de refus | compte mis à jour | `application/update-account.use-case.ts:18`, `accounts.controller.ts:151` |
| Voir les partages | `GET /accounts/:id/shares` | connecté + propriétaire contrôlé (403 sinon, 404 si le compte n'existe pas) | liste avec email (partages lus dans `account_shares`, emails lus ensuite dans `app_users` : `account_shares.user_id` référence `auth.users`, pas `app_users`, donc pas de jointure possible ; la route répondait 500) | `application/list-account-shares.use-case.ts:14-25`, `accounts.controller.ts:106`, `supabase-account-share.repository.ts` (`findAllByAccount`), `functions/http/account-shares.http` |
| Partager | `POST /accounts/:id/shares` (email, permission) | connecté + propriétaire contrôlé | partage créé/mis à jour | `share-account.use-case.ts` |
| Retirer un partage | `DELETE /accounts/:id/shares/:userId` | connecté + propriétaire contrôlé | partage supprimé ; 204 sans corps | `application/remove-account-share.use-case.ts:13-28`, `accounts.controller.ts:136` |
| Écrans front | `account-list`, `account-form`, `create-account-dialog`, `share-account-dialog`, `account-selector` ; hooks `use-accounts`, `use-create-account`, `use-update-account`, `use-account-shares`, `use-manage-share` | | | `frontend/src/features/accounts/` |

Il n'y a pas de route pour supprimer un compte (la base l'autoriserait au propriétaire).

## Zones d'ombre
- Un compte n'a ni type ni devise : ces colonnes n'existent pas en base et l'API rejette ces champs (400, `forbidNonWhitelisted`). Le front ne les envoie plus à la création (`create-account-dialog.tsx`) : le formulaire demande nom et solde initial (`messages/fr.json:212-216`), et la liste des comptes n'affiche plus de type ni de devise.
- Front : les boutons « partager » et « modifier » de `account-list.tsx` ne s'affichent que pour le propriétaire (`account.ownerId` comparé à l'utilisateur de la session Supabase, `features/auth/api/use-current-user-id.ts`) ; tant que l'utilisateur n'est pas connu, ils sont masqués. Test : `account-list.test.tsx`.
- Le type front `AccountShare` dans `model/types.ts` (rôles owner/viewer/editor) diffère de celui de `use-account-shares.ts` (read/write) ; le second correspond à l'API.
- Erreurs métier typées (`functions/src/shared/domain/errors.ts`), traduites par `DomainExceptionFilter` : compte ou utilisateur (email) introuvable → 404, partage/suppression de partage par un non-propriétaire → 403, partage avec soi-même → 400. Toutes les écritures des repositories Supabase passent par `toDomainError` (`functions/src/shared/infrastructure/supabase-error.ts`) : refus RLS (Postgres `42501`) → 403 « You do not have permission to modify this resource » (sans détail de policy), clé étrangère (`23503`) → 400 « Referenced resource does not exist », `23505` → 409 (message propre à chaque contrainte), `P0002` → 404 ; toute autre erreur technique reste un 500 « Internal server error ». Les lectures sont inchangées.
- `balance` apparaît dans le type front `Account` mais n'est jamais renvoyé par ces routes ; d'où il vient n'est pas dans ce module.
- `permission` : un compte partagé dont la ligne de partage de l'appelant n'est pas trouvée est annoncé `read` ; le code ne dit pas si ce cas peut se produire (la liste vient de la RLS). Une lecture des partages par compte partagé : le coût n'est pas mesuré.
