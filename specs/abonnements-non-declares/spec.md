# Abonnements non déclarés

## Le problème
Des dépenses reviennent chaque mois (abonnements, assurances) sans être déclarées en récurrentes : elles n'entrent pas dans le prévisionnel ni dans les échéances, et Lucas doit les repérer et les recréer à la main. Mot du métier : « série » = mêmes dépenses (même libellé normalisé, même montant) revenant chaque mois.

## Critères d'acceptation
- [ ] CA1 — Étant donné un compte avec une dépense de même libellé et de même montant exact dans 3 mois civils consécutifs (une seule occurrence par mois, jours du mois à ± 3 jours), quand j'ouvre « À traiter » sur Aujourd'hui, alors une ligne propose de créer la récurrente (libellé, montant, jour).
- [ ] CA2 — Étant donné deux libellés qui ne diffèrent que par la casse, les espaces ou des chiffres variables (« PRLV 4521 NETFLIX » / « prlv 8830 netflix »), alors ils comptent dans la même série.
- [ ] CA3 — Étant donné un mois avec deux occurrences, un montant différent d'un centime, un écart de jour > 3, ou moins de 3 mois consécutifs, alors la série n'est pas proposée.
- [ ] CA4 — Étant donné une série dont la dernière occurrence date de plus d'un mois civil avant le mois en cours (abonnement arrêté), alors rien n'est proposé.
- [ ] CA5 — Étant donné une série déjà couverte par une récurrente du compte (même libellé normalisé, même montant en valeur absolue), ou des transactions issues d'une récurrente (`metadata.source = 'recurring'` ou `recurringId`), ou des `pending`, ou des virements entre comptes, alors rien n'est proposé.
- [ ] CA6 — Quand je clique « Créer la récurrente », alors une récurrente est créée avec le libellé, le montant, la catégorie et le jour du mois de la dernière occurrence, la ligne disparaît, et la série n'est plus jamais proposée.
- [ ] CA7 — Quand je clique « Ignorer », alors la ligne disparaît et la série ne revient pas (aujourd'hui comme après rechargement), sans pouvoir l'annuler.
- [ ] CA8 — Étant donné un compte partagé en lecture seule, alors aucune proposition n'est affichée ; et un utilisateur sans accès au compte ne reçoit rien (comme les autres routes de `reporting`).

## Règle critique
Une série n'est proposée que si elle compte au moins 3 mois civils consécutifs avec exactement une occurrence par mois, même libellé normalisé, même montant exact et jours à ± 3 jours, et qu'elle n'est ni déclarée ni ignorée. Une fausse proposition de ce qui est déjà déclaré doublerait la dépense au prévisionnel dès l'injection ; une série ratée n'a pas de coût.

## Retour arrière
Revert + nouvelle livraison ; la migration (clé d'ignorance élargie) est rétrocompatible, les récurrentes créées se suppriment par l'écran Récurrentes, les clés `SUB-…` ignorées se suppriment en base.

## Parties sensibles
- Algorithme de repérage des séries — algorithme (matching, normalisation du libellé, tolérance sur les jours, priorité entre exclusions) : conception à valider par Lucas avant le code (`specs/abonnements-non-declares/conception.md`), puis le code avant commit.

## Ce qui change dans l'existant
- `docs/reporting.md` : l'« Anomalie ignorée » durable (`ignored_anomaly_keys`) sert aussi aux séries ; la contrainte de format de clé (cible = UUID de transaction ou de catégorie, `supabase/migrations/20261205100000_ignored_anomaly_keys.sql:6-7`) est élargie. Le vocabulaire « Anomalie » ne change pas : une série non déclarée n'est pas une anomalie.
- `docs/recurring.md` : aucune règle modifiée. Rappel : une récurrente créée n'est pas injectée dans la période en cours (zone d'ombre « Rien ne les injecte… »).
- Décision d'emplacement (tranchée par le code) : « À traiter » (`frontend/src/features/reporting/ui/to-handle.tsx`) porte l'affichage ; le mécanisme anomalies ne porte **pas** tel quel la proposition : `IgnoreAnomalyDto` exige des `transactionIds` (`reporting.controller.ts:178-189`), `IgnoreAnomalyUseCase` vérifie chaque transaction (`ignore-anomaly.use-case.ts:25-31`), et la clé est `DUP|OUT-TRS-{uuid}` (`anomaly-keys.ts:5-9`), alors qu'une série n'a pas d'identifiant. On réutilise la table, son dépôt (`findKeysByAccount`, `addKeys`) et ses droits (lecture à l'accès « read », insertion à « write » : `…ignored_anomaly_keys.sql:15-21`), avec une nouvelle typologie `SUB`. La création passe par la route existante `POST /:accountId/recurring` (aucune route de création nouvelle). L'écran Récurrentes n'est pas retenu : il n'a ni notion de message ni d'ignorance durable.

## Fichiers concernés
Chemins vérifiés (Glob/Grep). Le schéma est géré par migrations (`supabase/migrations/`).
- À créer : `functions/src/reporting/domain/undeclared-subscriptions.ts` — fonction pure de repérage (partie sensible, < 150 lignes) ; libellé normalisé, séries, exclusions
- À créer : `functions/src/reporting/application/get-undeclared-subscriptions.use-case.ts` — lit transactions (6 mois ou plus avant aujourd'hui), récurrentes (`RecurringTransactionRepository.findAllByAccount`, `RecurringModule` déjà importé : `reporting.module.ts:7,36`), clés ignorées
- À créer : `functions/src/reporting/application/ignore-subscription.use-case.ts` — enregistre la clé `SUB`
- À créer : `supabase/migrations/{horodatage}_ignored_subscription_keys.sql` — élargit le CHECK de `ignored_anomaly_keys.key`
- À créer : `http/abonnements-non-declares.http` — vérification réelle (httpYac), acteurs : légitime, autre utilisateur, anonyme, compte partagé en lecture
- À créer : `frontend/src/features/reporting/api/use-undeclared-subscriptions.ts`, `use-ignore-subscription.ts`, `ui/subscriptions-to-handle.tsx` (+ `.test.tsx`)
- À modifier : `functions/src/reporting/domain/anomaly-keys.ts` — code `SUB` et clé de série (le seul endroit qui connaît le format)
- À modifier : `functions/src/reporting/infrastructure/reporting.controller.ts` — `GET reporting/subscriptions` et `POST reporting/subscriptions/ignore` (garde de classe `:352`)
- À modifier : `functions/src/reporting/reporting.module.ts` — déclarer les cas d'usage
- À modifier : `functions/test/e2e-app.ts` — câbler les nouveaux cas d'usage avec les faux dépôts (`:79`)
- À modifier : `frontend/src/features/reporting/ui/to-handle.tsx` — afficher les lignes ; compter dans « tout est à jour » (`:62`) ; masquer si `permission === 'read'` (`accounts/model/types.ts:9`)
- À modifier : `frontend/messages/fr.json`, `frontend/messages/en.json`
- À modifier (fin de cycle, documentaliste) : `docs/reporting.md`
- Tests : `functions/src/reporting/domain/undeclared-subscriptions.spec.ts` (à créer, règle critique d'abord), `functions/src/reporting/application/get-undeclared-subscriptions.use-case.spec.ts`, `ignore-subscription.use-case.spec.ts` (à créer), `functions/test/validation.e2e-spec.ts` ou `front-contract.e2e-spec.ts` (à modifier), `supabase/tests/ignored_anomaly_keys_test.sql` (à modifier : nouvelle forme de clé), `frontend/src/features/reporting/ui/to-handle.test.tsx` (à modifier)

## Chemins d'exposition (règle de visibilité sur les séries)
| Chemin | Statut |
| --- | --- |
| `GET reporting/subscriptions` (nouveau) | couvert : CA1-CA5, CA8 (authentifié, accès au compte par RLS) |
| `POST reporting/subscriptions/ignore` (nouveau) | couvert : CA7, CA8 (insertion refusée en lecture seule par RLS) |
| `POST /:accountId/recurring` (création) | couvert : CA6, CA8 (RLS) ; route existante inchangée |
| Bloc « À traiter » (Aujourd'hui) | couvert : CA1, CA8 |
| `GET reporting/anomalies` et `AnomaliesWidget` | non concernés : les séries n'y apparaissent pas ; `findKeysByAccount` renverra aussi les clés `SUB`, ignorées par les anomalies |
| Écran Récurrentes, exports | hors périmètre (aucune proposition ailleurs que dans « À traiter ») |

## Hors périmètre
Montants variables (électricité…), annulation d'un « Ignorer », propositions sur l'écran Récurrentes, injection immédiate de la récurrente créée dans la période en cours, revenus récurrents non déclarés.

## Hypothèses
Choix par défaut de `besoin.md` (non confirmés par Lucas, qui a dit « full auto ») : libellé normalisé, montant exact, dépense, ≥ 3 mois consécutifs, une occurrence par mois, ± 3 jours, exclusions « issue d'une récurrente / déjà déclarée », lecture seule sans proposition, montants variables exclus. Précisions de ce cadrage, à valider avec la conception :
- La série doit se terminer le mois en cours ou le mois précédent (CA4) ; le mois en cours peut ne pas avoir encore d'occurrence.
- Les `pending` et les virements (`metadata.transferId`) ne comptent pas.
- « Déjà déclarée » compare le montant en valeur absolue (le signe d'une récurrente n'est pas imposé : `docs/recurring.md`, zones d'ombre).
- L'écart de jour se mesure à la dernière occurrence ; la gestion de fin de mois (30, 31, 28) est tranchée dans la conception.
- Un libellé vide après normalisation (que des chiffres) n'est jamais proposé.
- Le montant fait partie de l'identité de la série : une hausse de prix ignorée puis changée fait réapparaître une proposition.
- Fenêtre de lecture : 6 mois avant le mois en cours (comme les anomalies, `get-anomalies.use-case.ts:68`).

## Points ouverts
Aucun qui exige Lucas : tout est par défaut, à confirmer à la validation de la conception.
