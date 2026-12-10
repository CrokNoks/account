# Rattacher une transaction à une récurrente (création et modification)

## Le problème
Quand Lucas saisit à la main le loyer, l'application ne sait pas que c'est l'occurrence de la récurrente « loyer » : Échéances et trésorerie la projettent encore, et la facture `pending` du loyer reste comptée dans le prévu en plus de la transaction. Il veut le dire en saisissant ou modifiant la transaction.

Vocabulaire repris de `docs/recurring.md` et `docs/reporting.md` : lien (`metadata.recurringId`), échéance d'origine (`metadata.dueDate`), occurrence réglée, fenêtre de la période (`isInPeriodWindow`).

## Critères d'acceptation
- [ ] CA1 — Étant donné une récurrente du même compte et de la même catégorie que la transaction, quand je crée ou modifie la transaction en la choisissant, alors elle porte le lien et l'échéance d'origine de l'occurrence la plus proche de sa date (à égalité, la plus ancienne) ; Échéances et trésorerie ne projettent plus cette occurrence.
- [ ] CA2 — Étant donné la facture `pending` (non pointée) de la même récurrente et de la même échéance d'origine, située dans la fenêtre de la période active du compte, quand je rattache, alors elle est supprimée dans la même opération que l'écriture de la transaction : l'occurrence ne compte qu'une fois dans le prévu.
- [ ] CA3 — Étant donné une facture de la même occurrence pointée, ou hors de la fenêtre de la période active, ou un compte sans période active, ou la transaction elle-même, alors rien n'est supprimé (le lien est quand même posé).
- [ ] CA4 — Étant donné que l'écriture ou la suppression est refusée (droits, base), alors rien n'est modifié : ni la transaction ni la facture.
- [ ] CA5 — Étant donné une récurrente d'une autre catégorie que celle de la transaction (y compris l'une sans catégorie et l'autre avec), d'un autre compte ou inconnue, ou un compte en lecture seule, alors le rattachement est refusé (400/403/404 selon le cas) sans aucune écriture ; le front ne propose que les récurrentes de la catégorie choisie.
- [ ] CA6 — Étant donné une transaction rattachée, quand je change sa catégorie pour une autre que celle de la récurrente sans la détacher, alors la modification est refusée sans écriture ; si je la détache dans la même modification, elle passe.
- [ ] CA7 — Étant donné une transaction rattachée, quand je la détache, alors le lien et l'échéance sont retirés et la facture supprimée n'est pas recréée ; changer de récurrente = détacher puis rattacher (la `pending` de la nouvelle occurrence est supprimée).
- [ ] CA8 — Étant donné une transaction rattachée, quand je modifie autre chose (date, montant, libellé) sans toucher au choix, alors le lien et l'échéance d'origine ne bougent pas et aucune facture n'est supprimée.

## Règle critique
Une occurrence ne compte qu'une fois : l'écriture du lien et la suppression de la `pending` de la même occurrence (même récurrente, même échéance d'origine, `pending`, dans la fenêtre de la période active) sont atomiques, y compris quand la création déclenche une bascule de période. L'échéance est calculée par le serveur ; le lien est fusionné dans `metadata` sans écraser le reste. Testée avant le code, en base et en cas d'usage.

## Retour arrière
Revert du code + nouvelle livraison ; la migration ajoute une fonction SQL sans toucher aux tables (la laisser est sans effet) ; les `pending` déjà supprimées ne sont pas recréées (la transaction rattachée les remplace).

## Parties sensibles
Aucune (décision de Lucas : pas de point de contrôle).

## Ce qui change dans l'existant
- `docs/recurring.md` / `docs/reporting.md` : le lien et l'échéance d'origine, posés seulement à l'injection, peuvent aussi l'être à la saisie ou à la modification, à la demande de la personne.
- `docs/transactions.md` : création et modification simples peuvent supprimer une `pending` (aujourd'hui seules la suppression de période et le nettoyage de l'import le font) ; refus 400 d'une récurrente d'une autre catégorie.
- Bascule inchangée. Une paie (catégorie déclencheuse) rattachée désigne la paie déclenchante par son lien (`apply-period-switch.service.ts:124`). Chemin création + bascule : `create-transaction.use-case.ts:78-89` écrit via `applyPeriodSwitches`, dont la fonction SQL accepte déjà une liste de `pending` à retirer (`supabase-period.repository.ts:171`) : la suppression doit passer par elle, sinon la transaction et la `pending` seraient écrites séparément.

## Fichiers concernés
- À modifier : `functions/src/transactions/infrastructure/dto/transaction.dto.ts`, `transactions.controller.ts` — champ de choix de la récurrente (annulable à la modification)
- À modifier : `functions/src/transactions/application/create-transaction.use-case.ts`, `update-transaction.use-case.ts` — pose/retrait du lien (fusion dans `metadata`), recherche de la `pending`, contrôle de catégorie (CA5, CA6)
- À modifier : `functions/src/transactions/domain/transaction.repository.interface.ts`, `infrastructure/supabase-transaction.repository.ts` — écriture + suppression en une transaction base (`.rpc()`)
- À modifier : `functions/src/shared/application/account-references.service.ts` — la récurrente doit appartenir au compte
- À modifier : `functions/src/periods/application/apply-period-switch.service.ts` — cas bascule (ids à retirer transmis)
- À modifier : `functions/test/e2e-app.ts` — faux de la nouvelle méthode de dépôt
- À créer : `supabase/migrations/20261210110000_attach_recurring_remove_pending.sql` (dossier existant ; dernière : `20261205100000_…`), `supabase/tests/attach_recurring_test.sql`, `http/rattacher-a-une-recurrente.http`
- À modifier (front) : `frontend/src/features/transactions/ui/transaction-form.tsx`, `edit-transaction-dialog.tsx`, `api/use-create-transaction.ts`, `api/use-update-transaction.ts`, `frontend/messages/fr.json`, `en.json` — sélecteur filtré par la catégorie choisie (hook `useRecurringTransactions`), non proposé en lecture seule
- Tests : `create-transaction.use-case.spec.ts`, `update-transaction.use-case.spec.ts`, `functions/test/transactions.e2e-spec.ts`, `transaction-form.test.tsx`, `edit-transaction-dialog.test.tsx`

## Hors périmètre
- Saisie vocale, import, modification en lot : aucun rattachement.
- Recréer une `pending` supprimée ; côté de virement (`transferId`).

## Hypothèses
- Choix de l'occurrence : la plus proche de la date, à égalité la plus ancienne (comme la règle sans lien, `docs/reporting.md`), même à plus de 15 jours. Non confirmé par Lucas.
- « Même catégorie » = égalité stricte des identifiants (absence = absence). Décision par défaut de Claude, confirmée par Lucas pour le principe (refus, 400).
- CA6 : refuser le changement de catégorie d'une transaction rattachée (plutôt que détacher d'office) est un choix par défaut de Claude, cohérent avec le refus.
- Effet connu : la fenêtre de la période active exclut la prochaine paie `pending` datée après la fin (`period-window.ts:48-69`). Rattacher une paie saisie en avance à cette occurrence ne supprime donc pas cette `pending` (hors fenêtre), conformément à la règle de Lucas ; elle reste comptée dans le prévu.
- Une occurrence déjà réglée par une autre transaction non `pending` n'est pas refusée.

## Points ouverts
Aucun.
