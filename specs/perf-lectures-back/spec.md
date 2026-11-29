# Perf des lectures en base : prédiction, actions en lot, références

## Le problème
L'import (prédiction de catégories, création en lot) et les actions en lot (modifier, supprimer) lisent la base bien plus que nécessaire : règles intelligentes relues à chaque ligne, historique entier du compte chargé pour vérifier quelques ids, une lecture par catégorie et par étiquette. Plus le compte grossit, plus ces écrans sont lents.

## Critères d'acceptation
- [ ] CA1 — Étant donné un compte avec des règles intelligentes, quand on prédit (ou importe) N descriptions, alors les règles du compte sont lues en base une seule fois (pas N), et chaque ligne reçoit le même résultat qu'avant (priorité la plus haute d'abord, catégorie + tags de la règle, sinon classifieur).
- [ ] CA2 — Étant donné un lot de K ids à modifier, quand on modifie en lot, alors seules les K transactions demandées sont lues (jamais l'historique entier du compte). Un id inconnu ou d'un autre compte annule tout le lot : 404 « Transaction not found », aucune écriture.
- [ ] CA3 — Même chose pour la suppression en lot : seules les transactions demandées sont lues ; un id inconnu ou d'un autre compte donne 404 « Transaction not found » sans rien supprimer ; la suppression de l'autre côté d'un virement et le contrôle du droit d'écriture sur le compte lié restent identiques.
- [ ] CA4 — Étant donné une demande qui référence M catégories et P étiquettes, quand on vérifie qu'elles appartiennent au compte, alors il y a une lecture pour les catégories et une pour les étiquettes (pas M + P). Une catégorie ou étiquette inconnue, d'un autre compte ou globale donne 400 « Category does not belong to this account » / « Tag does not belong to this account ».
- [ ] CA5 — Ordre des contrôles inchangé : références (catégorie avant étiquettes) avant lecture des transactions en modification en lot ; toutes les vérifications avant la première écriture, sur tous les chemins qui utilisent ces services (création, import, récurrentes, périodes, règles intelligentes, prévision).
- [ ] CA6 — Chaque appel de prédiction multiple, d'import en lot, de modification en lot et de suppression en lot journalise `durationMs` et le nombre de lignes, sans libellé ni montant.

## Règle critique
Une transaction, catégorie ou étiquette d'un autre compte n'est jamais acceptée : un seul élément hors compte dans la demande fait échouer toute la demande (même réponse que « inconnu »), avant toute écriture. Testée avant le code, y compris avec un doublon d'id et un mélange valide / invalide.

## Mesure d'impact
- Indicateur qui doit bouger : temps de réponse de l'import (prédiction + création) et des modifications/suppressions en lot sur un gros compte.
- Équipe qui en profite : Performance.
- Comment on le mesure : log `durationMs` + `rows` (nombre de lignes) par opération, avant/après sur un même volume ; en test, nombre de lectures en base (règles : 1 ; transactions : K ; références : 1 par type).

## Exploitation
- Voir en prod : les journaux `durationMs`/`rows` des 4 opérations ; les erreurs 404/400 existantes inchangées.
- Retour arrière : revert du commit (aucune donnée ni schéma touchés).
- Feature flag : non (comportement identique, couvert par tests).

## Parties sensibles
Aucune.

## Ce qui change dans l'existant
Aucune règle de `docs/transactions.md` ni `docs/smart-rules.md` ne change (pas de modification de comportement). À mettre à jour par le documentaliste : la mention « historique lu une fois / règles lues » si elle existe.

## Fichiers concernés
- À modifier : `functions/src/smart-rules/application/match-smart-rules.use-case.ts` — règles lues une fois pour plusieurs descriptions
- À modifier : `functions/src/smart-rules/domain/smart-rule.repository.interface.ts` et `functions/src/smart-rules/infrastructure/supabase-smart-rule.repository.ts` — si besoin
- À modifier : `functions/src/transactions/application/predict-category.use-case.ts` — prédiction multiple
- À modifier : `functions/src/transactions/application/bulk-create-transactions.use-case.ts` — règles et références de l'import
- À modifier : `functions/src/transactions/application/bulk-update-transactions.use-case.ts`, `bulk-delete-transactions.use-case.ts` — lecture des seuls ids demandés
- À modifier : `functions/src/transactions/domain/transaction.repository.interface.ts` et `functions/src/transactions/infrastructure/supabase-transaction.repository.ts` — lecture par ids et compte
- À modifier : `functions/src/shared/application/account-references.service.ts`, `functions/src/categories/domain/category.repository.interface.ts`, `functions/src/tags/domain/tag.repository.interface.ts` (+ leurs implémentations Supabase) — lecture groupée
- Tests : `predict-category.use-case.spec.ts`, `match-smart-rules.use-case.spec.ts`, `bulk-create-transactions.use-case.spec.ts`, `bulk-update-transactions.use-case.spec.ts`, `bulk-delete-transactions.use-case.spec.ts`, `supabase-transaction.repository.spec.ts` ; à créer : `functions/src/shared/application/account-references.service.spec.ts` (absent)
- Docs : `docs/transactions.md`, `docs/smart-rules.md`

## Hors périmètre
- P3, P4 et autres points de l'audit.
- Suppression simple (`deleteOne`), déjà ciblée sur un id.
- Cache entre requêtes ; classifieur de prédiction (déjà entraîné une seule fois).

## Hypothèses
- L'import (création en lot) vérifie aujourd'hui les références ligne par ligne (`bulk-create-transactions.use-case.ts:58-60`) : CA1 et CA4 s'appliquent à l'ensemble du lot (une lecture par type pour tout l'import). Confirmé par Lucas.
- Aucun fichier de migration : pas de changement de schéma attendu.
- `durationMs` n'existe encore nulle part dans `functions/src` : format de log nouveau, à aligner sur le style existant (`Logger` Nest, nombres seulement).

## Points ouverts
Aucun.
