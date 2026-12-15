# Cas d'usage pour les controllers accounts et categories

## Le problème
Les controllers `accounts` et `categories` lisent et écrivent directement dans les dépôts (contrôle du propriétaire, fusion des champs, réglage du déclencheur de période). La règle métier vit dans le controller, hors des cas d'usage testés, contrairement au reste du back (cycle 3 du plan DDD). Refactorisation pure : aucun changement visible.

## Critères d'acceptation
- [ ] CA1 — Plus aucun dépôt n'est injecté dans `AccountsController` ni `CategoriesController` : `grep -nE "Repository" functions/src/accounts/infrastructure/accounts.controller.ts functions/src/categories/infrastructure/categories.controller.ts` ne renvoie rien (hors commentaires).
- [ ] CA2 — Chaque route des deux controllers appelle un cas d'usage et ne fait que lire la requête, appeler, convertir la réponse (tableau « Fichiers concernés »).
- [ ] CA3 — Mêmes routes, mêmes codes, mêmes corps de réponse : les e2e existants restent verts sans être modifiés (sauf ajouts).
- [ ] CA4 — Propriétaire du compte : lister/retirer des partages, partager et modifier le compte fonctionnent comme avant. Autre utilisateur connecté : 403 sur ces quatre actions (404 si le compte lui est invisible) et rien n'est écrit. Anonyme : 401. Vérifié en réel (httpYac, `functions/http/use-cases-accounts-categories.http`).
- [ ] CA5 — Catégories : modifier une catégorie du compte fonctionne ; catégorie d'un autre compte ou globale : 404 sans écriture ; membre en lecture seule d'un compte partagé : 403 sur modification et création, lecture autorisée. Vérifié en réel sur propriétaire, autre utilisateur, anonyme et compte partagé en lecture seule.
- [ ] CA6 — `GET /accounts` renvoie toujours `permission` (`owner`, `write`, `read`) calculée comme avant.
- [ ] CA7 — Les nouveaux cas d'usage ont chacun un test unitaire (refus propriétaire, introuvable, cas nominal) ; `npm run deps:check` vert ; vérification complète au vert.

## Règle critique
Le contrôle d'accès au compte ne change pas : compte introuvable → 404 (testé avant 403), propriétaire différent → 403 avec le message propre à chaque action, aucune écriture dans les deux cas. Test écrit AVANT le déplacement, pour chaque cas d'usage de compte (voir tableau, colonne « Test avant déplacement »).

## Retour arrière
`git revert` des commits du cycle puis nouvelle livraison ; aucune migration ni donnée à défaire.

## Parties sensibles
Aucune. Décision : pas d'argent, d'algorithme, de concurrence ni de nouvelle brique d'architecture (les cas d'usage sont le patron existant). Les droits d'accès via partages sont protégés par la règle critique et les tests écrits avant, pas par un point de contrôle.

## Ce qui change dans l'existant
- `docs/categories.md`, ligne « la modification passe directement par le dépôt, sans cas d'usage » : devient fausse (la modification passe par `UpdateCategoryUseCase`). Aucune autre règle modifiée ; les références `accounts.controller.ts:…` / `categories.controller.ts:…` de la doc sont à recaler par le documentaliste.

## Fichiers concernés
Décisions : un cas d'usage par action ; la conversion en réponse JSON (dates ISO, `initialBalance` en texte, `parseCents` du DTO) reste dans le controller comme pour `create` ; les messages d'erreur 403 sont conservés tels quels par action (« Only owner can list shares », « Only owner can remove shares », « Only owner can update the account », « Only the account owner can manage shares ») ; le contrôle propriétaire commun est factorisé dans un petit helper d'application.

| Route | Cas d'usage | Logique à sortir | Accès en jeu | Test existant | Test avant déplacement |
| --- | --- | --- | --- | --- | --- |
| `GET /accounts/:id/shares` | À créer : `accounts/application/list-account-shares.use-case.ts` | `accounts.controller.ts:110-111`, `assertOwner` `:180-189` | propriétaire seul (404 puis 403) | e2e `account-ownership.e2e-spec.ts:384-419` (propriétaire, 403, 404), `accounts.e2e-spec.ts:293-312`, http `account-shares.http` (propriétaire seulement) | Aucun manque en e2e ; http à compléter (autre utilisateur, anonyme) |
| `POST /accounts/:id/shares` | Existant : `share-account.use-case.ts` (déjà injecté, rien à déplacer) | aucune | propriétaire seul ; pas de partage avec soi ; email connu | e2e `accounts.e2e-spec.ts:193-260` (nominal, 403, 404 compte, 404 email, soi-même) ; unitaire `share-account.use-case.spec.ts` | Aucun manque |
| `DELETE /accounts/:id/shares/:userId` | À créer : `accounts/application/remove-account-share.use-case.ts` | `accounts.controller.ts:139-141` | propriétaire seul | e2e `accounts.e2e-spec.ts:263-290` (nominal, 403) | Manque : compte inconnu → 404 sans suppression (e2e à ajouter avant) |
| `PATCH /accounts/:id` | À créer : `accounts/application/update-account.use-case.ts` | `accounts.controller.ts:152-169` (contrôle, fusion des champs, `updatedAt`, `save`) | propriétaire seul (403 partagé, 404 invisible) | e2e `accounts.e2e-spec.ts:135-190`, `cross-account-references.e2e-spec.ts:384` ; `validation.e2e-spec.ts` | Aucun manque en e2e ; unitaire du nouveau cas d'usage écrit en premier (champs absents inchangés, `initialBalance` « 0 » appliqué) |
| `POST /accounts` | Existant : `create-account.use-case.ts` | aucune | connecté ; propriétaire = token | unitaire `create-account.use-case.spec.ts`, e2e `accounts.e2e-spec.ts` | Aucun manque |
| `GET /accounts` | Existant, à étendre : `get-accounts.use-case.ts` prend l'id de l'appelant et renvoie chaque compte avec sa `permission` | `accounts.controller.ts:229-254` (`permissionOf`, lecture des partages) | filtrage par RLS ; permission `read` par défaut | e2e `accounts.e2e-spec.ts:65-95` (owner/write/read) ; unitaire `get-accounts.use-case.spec.ts` (sans permission) | Étendre l'unitaire avant (owner, write, read, défaut read) |
| `GET /:accountId/categories` | Existant : `get-categories.use-case.ts` | aucune | RLS seulement (le controller ne lit pas l'identité) | unitaire `get-categories.use-case.spec.ts`, e2e `validation.e2e-spec.ts` | Aucun manque |
| `PATCH /:accountId/categories/:id` | À créer : `categories/application/update-category.use-case.ts` | `categories.controller.ts:135-165` (appartenance au compte, réglage `setPeriodTrigger` seulement si la valeur change et avant `save`, fusion des champs) | appartenance catégorie/compte (404) ; écriture ouverte par la RLS (403 membre lecture seule) | e2e `categories-period-trigger.e2e-spec.ts` (réglage, ordre, 404/403 simulés), `account-ownership.e2e-spec.ts:313-324` (globale → 404), `validation.e2e-spec.ts:753` | Aucun manque en e2e ; unitaire du nouveau cas d'usage écrit en premier (autre compte → 404, `description: null`, réglage non rappelé si inchangé). La vraie RLS reste couverte par `supabase/tests/period_trigger_test.sql` seulement |
| `POST /:accountId/categories` | Existant : `create-category.use-case.ts` | aucune | RLS seulement | unitaire `create-category.use-case.spec.ts`, e2e `validation.e2e-spec.ts` | Aucun manque |

Chemins d'exposition des données d'un compte partagé dans ces deux controllers : les neuf routes ci-dessus, toutes couvertes par un critère (CA4 à CA6) ; aucun favori, export ni fil dans ces modules.

- À modifier : `functions/src/accounts/infrastructure/accounts.controller.ts`, `functions/src/categories/infrastructure/categories.controller.ts` — retrait des dépôts, appel des cas d'usage
- À modifier : `functions/src/accounts/accounts.module.ts`, `functions/src/categories/categories.module.ts` — déclaration des nouveaux cas d'usage
- À modifier : `functions/src/accounts/application/get-accounts.use-case.ts` (+ `.spec.ts`) — ajout de la permission
- À créer : `list-account-shares.use-case.ts`, `remove-account-share.use-case.ts`, `update-account.use-case.ts`, helper `load-owned-account.ts` (tous dans `functions/src/accounts/application/`, chacun avec son `.spec.ts`) ; `functions/src/categories/application/update-category.use-case.ts` (+ `.spec.ts`)
- À modifier : `functions/test/accounts.e2e-spec.ts` — ajout du cas DELETE sur compte inconnu
- À modifier : `functions/http/account-shares.http`, ou à créer `functions/http/use-cases-accounts-categories.http` (n'existe pas) — les trois acteurs plus compte partagé en lecture seule
- `functions/test/e2e-app.ts` : aucun nouveau dépôt, les faux (Proxy) couvrent les méthodes déjà utilisées ; à vérifier, pas à modifier.

## Hors périmètre
Route de suppression de catégorie ou de compte ; changement des messages d'erreur ; déplacement de la conversion en réponse dans les cas d'usage ; atomicité réglage + enregistrement d'une catégorie (zone d'ombre existante de `docs/categories.md`, conservée telle quelle) ; autres modules.

## Hypothèses
- Lucas a délégué toutes les décisions (`besoin.md` : « FULL AUTONOMIE ») ; les choix ci-dessus (un cas d'usage par action, helper commun, pas de point de contrôle) sont les miens.
- Les routes `GET /:accountId/categories` et `POST` n'ont pas de contrôle d'accès dans le code : il reste dans la base (RLS), donc non testable en e2e (dépôts simulés) ; seule la vérification réelle httpYac le prouve.

## Points ouverts
Aucun.
