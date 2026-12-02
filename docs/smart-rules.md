# Règles intelligentes — classer automatiquement une transaction d'après sa description

Mise à jour : 2026-12-02 · Commit : 48fddba (nettoyage-clarte : jeton d'injection `SmartRuleRepository` en classe abstraite, références de lignes recalées ; aucune règle modifiée) ; avant : 07d3da6 (perf-lectures-back : `executeMany`) ; avant : a010dfb

## Vocabulaire
| Mot | Ce que ça veut dire ici |
| --- | --- |
| Règle intelligente | « Si la description contient X, alors catégorie Y et étiquettes Z ». |
| Motif (pattern) | Le texte cherché dans la description. |
| Priorité | Entier ; plus il est grand, plus la règle passe en premier. |
| Étiquettes (tags) | Identifiants d'étiquettes ajoutées à la transaction (module tags, hors périmètre). |

## Règles métier
| Règle | Source | Testée |
| --- | --- | --- |
| Une règle correspond si la description contient le motif, sans tenir compte des majuscules (simple « contient », pas d'expression régulière) | `functions/src/smart-rules/domain/smart-rule.entity.ts:57-63` | ❌ |
| Les règles sont essayées de la plus haute priorité à la plus basse ; la première qui correspond gagne, les autres sont ignorées | `match-smart-rules.use-case.ts:25-33` | ✅ `match-smart-rules.use-case.spec.ts` (`executeMany`) |
| Aucune correspondance : catégorie vide, aucune étiquette | `match-smart-rules.use-case.ts:32` | ✅ `match-smart-rules.use-case.spec.ts` |
| À l'import/création en masse, si la transaction n'a pas de catégorie, la règle fournit catégorie et étiquettes (celles de la règle s'ajoutent à celles déjà données) | `functions/src/transactions/application/bulk-create-transactions.use-case.ts:68-87` | ✅ `bulk-create-transactions.use-case.spec.ts` |
| Supprimer une étiquette la retire des règles du même compte (`smart_rules.tag_ids` n'a pas de clé étrangère) : sans cela, l'import qui appliquait la règle écrivait un id disparu et échouait en entier. La même migration purge les ids déjà orphelins | trigger `tags_remove_from_smart_rules` (`supabase/migrations/20261128100000_smart_rules_tag_cleanup.sql`) | ✅ `supabase/tests/smart_rules_tag_cleanup_test.sql` (purge des orphelins : non testée) |
| La prédiction de catégorie essaie les règles en premier (avant tout autre moyen) | `functions/src/transactions/application/predict-category.use-case.ts:54-77` | ✅ `predict-category.use-case.spec.ts` |
| Création : catégorie vide si non fournie, étiquettes vides, priorité 0 par défaut | `smart-rules.controller.ts:90-96` | ❌ |
| Le motif doit contenir autre chose que des espaces et faire au plus 255 caractères (création et modification) : sinon 400 « pattern must not be blank » / « pattern must be shorter than or equal to 255 characters ». 255 est un plafond choisi (colonne `TEXT`, pas de limite en base), aligné sur les autres libellés. L'entité ne valide toujours rien ; le front bloque déjà le bouton si vide | `smart-rules.controller.ts` (DTO) ; `frontend/.../create-smart-rule-dialog.tsx:153` | ✅ e2e `validation.e2e-spec.ts` |
| Modification partielle : seuls les champs envoyés changent ; règle absente = 404 | `smart-rules.controller.ts:105-111` | ❌ |
| Supprimer un compte supprime ses règles ; supprimer une catégorie laisse la règle sans catégorie | `supabase/migrations/20260316000002_smart_rules_and_savings_goals.sql:7,9` | ❌ |
| Accès en base : lecture avec l'accès **lecture** au compte (un partage en lecture seule voit les règles), création/modification/suppression avec l'accès **écriture** (4 règles RLS distinctes). Migration à pousser : `supabase db push` (par Lucas) | `20261101100000_smart_rules_read_access.sql` | ✅ `http/regles-lecture-seule.http` |
| Suppression refusée : règle visible mais écriture non autorisée (partage en lecture seule) = 403, rien supprimé ; règle inexistante ou compte inaccessible = 404. La modification refusée répond déjà 403 (erreur RLS 42501) | `supabase-smart-rule.repository.ts` (`delete`) ; `smart-rules.controller.ts` | ✅ `supabase-smart-rule.repository.spec.ts`, `http/regles-lecture-seule.http` |
| Tests du module : le dépôt (suppression), l'entité et le cas d'usage de correspondance (`execute` et `executeMany` : priorité, aucune règle, une seule lecture, liste vide) ; le contrôleur n'a pas de test unitaire (voir lignes ci-dessus) | `functions/src/smart-rules/**/*.spec.ts` | partiel |
| `null` refusé en 400 sur `pattern`, `tagIds` et `priority` (création et modification ; absent = inchangé) ; `categoryId: null` = pas de catégorie | `smart-rules.controller.ts` (`@IsOptionalNotNull()`) | ✅ `functions/test/validation.e2e-spec.ts` (« null on a field that cannot be null »), `http/null-refuse.http` |

## Ce qu'on stocke
Table `smart_rules` : id ; compte ; motif (texte) ; catégorie (peut être vide) ; étiquettes (liste d'identifiants, vide par défaut) ; priorité (entier, 0 par défaut) ; dates de création/modification (trigger `updated_at`, ligne 44). Aucun montant.

## Ce qu'on peut faire
Qui : toutes les routes exigent un token de connexion valide (`@UseGuards(SupabaseAuthGuard)`, `smart-rules.controller.ts:70`). Pas de middleware ni de décorateur d'identité : le contrôleur ne lit pas l'utilisateur. Droits contrôlés en base (RLS) ; la suppression vérifie en plus qu'une ligne a bien été supprimée, le client Supabase portant le token de l'utilisateur (`functions/src/supabase/supabase.module.ts:25-38`). En modification/suppression, la règle doit appartenir à `:accountId` (`account-ownership.ts`) : inexistante ou d'un autre compte = 404 identique, sans écriture.

| Action | Point d'entrée | Effet | Source |
| --- | --- | --- | --- |
| Lister | `GET /:accountId/smart-rules` | triées par priorité décroissante | `smart-rules.controller.ts:78`, `supabase-smart-rule.repository.ts:29` |
| Créer | `POST /:accountId/smart-rules` | crée | `smart-rules.controller.ts:85` |
| Modifier | `PATCH /:accountId/smart-rules/:id` | modification partielle | `smart-rules.controller.ts:102` |
| Supprimer | `DELETE /:accountId/smart-rules/:id` | supprime ; 204 sans corps | `smart-rules.controller.ts:149` |
| Appliquer les règles | pas de route : cas d'usage interne `MatchSmartRulesUseCase` | utilisé par le module transactions ; `execute` (une description) passe par `executeMany` (plusieurs descriptions) : les règles du compte sont lues **une seule fois** par appel, et pas du tout pour une liste vide ; un résultat par description, dans l'ordre | `match-smart-rules.use-case.ts:10-34` |

Front (`frontend/src/features/smart-rules/`) : liste avec création/modification/suppression (confirmation navigateur) (`ui/smart-rules-list.tsx`), dialogue de création (`ui/create-smart-rule-dialog.tsx`). Hooks `useSmartRules`, `useCreateSmartRule`, `useUpdateSmartRule`, `useDeleteSmartRule` (clé `['smart-rules', accountId]`).

## Statuts et transitions
Pas de cycle de vie.

## Zones d'ombre
- Les identifiants reçus en body (`categoryId`, `tagIds`) doivent être des UUID : sinon 400 (voir `transactions.md`). Ceux de la route (`:accountId`, `:id`) le sont aussi (voir `transactions.md`).
- Deux règles de même priorité : l'ordre entre elles dépend de l'ordre renvoyé par la base (tri stable non garanti par le code).
- Quand une règle donne une catégorie vide mais des étiquettes, la prédiction de catégorie renvoie quand même un résultat (voir `predict-category.use-case.ts:70-77`) ; l'intention n'est pas documentée.
- À la création et à la modification, la catégorie et les étiquettes citées doivent appartenir au compte de l'URL : sinon 400 sans écriture (`AccountReferencesService`, `smart-rules.controller.ts`) ; e2e `cross-account-references.e2e-spec.ts`.
- Les règles ne sont pas rejouées sur les transactions déjà existantes (aucun code trouvé).
- « Regex plus tard » : commentaire du code (`smart-rule.entity.ts:61`), pas de décision confirmée.
