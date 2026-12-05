# Ignorer des messages du bloc « À traiter »

## Le problème
Dans « À traiter » (écran Aujourd'hui), une anomalie ponctuelle (doublon, dépense inhabituelle) reste affichée tant qu'elle est vraie. Aujourd'hui elle s'ignore via une croix visible au survol seulement (inutilisable sur mobile), et l'ignorance est écrite dans les métadonnées des transactions. On passe à une table de clés ignorées par compte.

## Critères d'acceptation
- [ ] CA1 — Étant donné un doublon affiché dans À traiter, quand je clique sa croix, alors il disparaît tout de suite, ne revient pas après rechargement ni quand les messages sont régénérés, et la marque « Doublon possible » disparaît aussi d'Opérations.
- [ ] CA2 — Même chose pour une « dépense inhabituelle » (et sa marque dans Opérations).
- [ ] CA3 — Ignorer une transaction pour un type ne l'écarte que de l'analyse de ce type : une transaction ignorée en « dépense inhabituelle » reste analysée pour les doublons, et inversement.
- [ ] CA4 — Ignorer sur un compte ne touche pas les messages d'un autre compte.
- [ ] CA5 — La croix est visible en permanence (pas seulement au survol) et fait au moins 44 px de haut sur mobile ; la ligne reste cliquable vers Opérations.
- CA6 — retiré (décision de Lucas : pas de reprise, voir Hors périmètre).
- [ ] CA7 — Si l'enregistrement échoue, le message réapparaît avec un message d'erreur (comportement actuel conservé).
- [ ] CA8 — Quand toutes les anomalies sont ignorées et qu'il n'y a ni CB à pointer, ni dépassement, ni prochaine paie, alors « Tout est à jour » s'affiche.

## Règle critique
Une clé = code de la typologie + type de cible + identifiant : `DUP-TRS-{transactionId}` (doublon), `OUT-TRS-{transactionId}` (dépense inhabituelle) ; `TRS` = transaction, `CAT` = catégorie (le type de cible sert à les différencier ; `CAT` n'est utilisé par aucune typologie pour l'instant). Ignorer un message enregistre une clé par transaction du message. Une transaction dont la clé d'un type est ignorée est écartée de l'analyse de ce type avant le groupement (comportement actuel de `get-anomalies.use-case.ts:123-125` et `162-164`, conservé). Test écrit avant le code : doublon de A et B ignoré → clés `DUP-TRS-A` et `DUP-TRS-B`, plus de doublon A/B ; mêmes ids sur un autre compte non touchés ; `OUT-TRS-A` n'écarte pas A des doublons.

## Mesure d'impact
- Indicateur qui doit bouger : nombre de messages ignorés par période (et part des affichages de À traiter qui finissent en « Tout est à jour »).
- Équipe qui en profite : Performance (moins de bruit à traiter).
- Comment on le mesure : journal à chaque ignorance (code de la typologie, compte, période, nombre de clés ; ni libellé ni montant) ; comptage de ce journal par période.

## Exploitation
- À voir en prod : le journal d'ignorance ; les erreurs d'écriture .
- Retour arrière : revert du code ; la table des clés peut rester (inoffensive). La migration supprime `ignoredAnomalies` des métadonnées des transactions : l'ancien code ne retrouverait pas ses ignorées (acceptable, l'information est perdue à la clôture de toute façon). Pour rendre un message, supprimer ses clés.
- Feature flag : non (bloc d'affichage, aucune donnée comptable modifiée).

## Parties sensibles
- Table des clés ignorées par compte — nouvelle table structurante (nouvelle brique d'architecture).

## Ce qui change dans l'existant
- **Change la règle « Ignorer une anomalie »** de `docs/reporting.md` (l. 60) : l'ignorance s'écrit dans la table des clés, plus dans les métadonnées des transactions ; `ignoredAnomalies` n'est plus lu (ni repris). Les règles de détection (l. 57-59) ne changent pas.
- Complète « Marques d'anomalie sur Opérations » (l. 79) : les marques suivent les clés ignorées.
- La section « Ce qu'on stocke » (« Rien en propre ») devient fausse.

Chemins d'exposition des anomalies :
| Chemin | Couvert |
| --- | --- |
| À traiter (`AnomaliesWidget embedded`) | CA1, CA2 |
| Version non intégrée d'`AnomaliesWidget` (carte seule) | CA1, CA2 (même route, même filtre) |
| Marques sur Opérations (`transaction-list.tsx`, même route anomalies) | CA1, CA2 |

## Fichiers concernés
- À modifier : `functions/src/reporting/application/get-anomalies.use-case.ts` — filtrer par clés ignorées au lieu des métadonnées (l. 123-125, 162-164)
- À modifier : `functions/src/reporting/application/ignore-anomaly.use-case.ts` — écrire les clés au lieu de réécrire les transactions
- À modifier : `functions/src/reporting/infrastructure/reporting.controller.ts` — route `anomalies/ignore` (l. 398), `IgnoreAnomalyDto` (l. 177)
- À modifier : `functions/src/reporting/reporting.module.ts` — câblage
- À modifier : `frontend/src/features/reporting/ui/anomalies-widget.tsx` — croix visible en permanence, 44 px (l. 116-124 : `opacity-0 group-hover`)
- À créer : une migration dans `supabase/migrations/` (migrations datées, dernière `20261129100000_…`) : table des clés, règles d'accès comme les autres tables du compte, suppression de `ignoredAnomalies` dans `transactions.metadata` ; test SQL dans `supabase/tests/`
- À modifier : `functions/test/e2e-app.ts` — mock du nouveau dépôt
- À créer : dépôt de la table dans `functions/src/reporting/` (conventions des autres dépôts)
- Tests à modifier : `functions/src/reporting/application/ignore-anomaly.use-case.spec.ts`, `get-anomalies.use-case.spec.ts`, `frontend/src/features/reporting/ui/anomalies-widget.test.tsx`
- Doc : `docs/reporting.md` (documentaliste)

## Hors périmètre
- Reprise des anomalies déjà ignorées (`metadata.ignoredAnomalies`) : décision de Lucas, cette information disparaît des anciennes périodes à la clôture ; une anomalie de la période ouverte déjà ignorée peut réapparaître une fois. L'ancien système est supprimé complètement : plus aucune lecture ni écriture de `ignoredAnomalies` (back, front), et la migration retire cette clé de `transactions.metadata`.
- **Dépassement de catégorie** : non ignorable (décision de Lucas). Il reste affiché dans À traiter ; l'utilisateur doit ajuster son budget (autre sujet). Aucune croix, aucun changement de `current-overruns.ts`, de `to-handle.tsx` ni du bloc Budgets.
- Annuler une ignorance, ou lister / gérer les ignorés.
- Ignorer CB à pointer ou prochaine paie.

## Hypothèses
- « Période ouverte seulement » : la croix est proposée dans À traiter, qui lit la période active ; une période fermée n'a pas de croix.
- Conséquence assumée de la clé par transaction : si une nouvelle transaction identique arrive après l'ignorance d'un doublon A/B, A et B restent écartés ; la nouvelle seule ne forme pas un doublon.
- Borne : `IgnoreAnomalyDto.transactionIds` limité à 100 éléments.
- Doublon dont une transaction est ensuite supprimée : les clés des autres restent ignorées (une clé par transaction), la transaction supprimée n'est plus analysée.
- Qui peut ignorer : mêmes droits que l'ignorance actuelle (écriture sur le compte).

## Points ouverts
Aucun.
