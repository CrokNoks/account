# Appliquer la simulation aux montants par défaut (cycle 2)

Cycle 2 de `specs/simulation-et-si/plan.md`. Reprend CA7 de `specs/simulation-et-si/spec-globale.md`. Front seul.

## Le problème
Dans l'espace « Et si », Lucas a trouvé des budgets qui lui plaisent mais ne peut pas les garder : pour en faire les montants par défaut des nouvelles périodes, il devrait les ressaisir sur l'écran Budgets.

## Critères d'acceptation
- [ ] CA1 — Étant donné une simulation en cours (au moins un budget modifié, sans champ illisible), quand Lucas appuie sur « Appliquer aux défauts » et confirme, alors les montants par défaut des nouvelles périodes deviennent les budgets simulés : pour chaque catégorie du compte, le montant simulé, ou 0 (« non configuré ») si elle n'a pas de budget simulé.
- [ ] CA2 — Une catégorie dont Lucas a supprimé le budget (champ vidé ou 0) passe à 0 dans les montants par défaut ; une catégorie non touchée garde le montant enregistré de la période (signe d'un virement compris).
- [ ] CA3 — Quand Lucas refuse la confirmation, alors rien n'est enregistré et la simulation reste affichée.
- [ ] CA4 — Les budgets de la période active et des périodes déjà créées ne changent pas (seuls les montants par défaut sont écrits).
- [ ] CA5 — Sans simulation (aucune modification) ou avec un champ illisible ou négatif signalé, le bouton est inactif : on n'applique que ce qu'on voit simulé.
- [ ] CA6 — Après l'application, un message confirme le succès et la simulation reste affichée telle quelle (la période n'a pas changé, « Réinitialiser » la jette comme avant). En cas d'échec (compte partagé en lecture seule, réseau, catégorie supprimée entre-temps), un message d'erreur est affiché, sans annoncer de succès, et la simulation est conservée pour réessayer.
- [ ] CA7 — Le bouton se manie sur téléphone, en français et en anglais, et dit « montants par défaut » à l'écran (jamais « budgets fixes », voir `features/budgets/ui/vocabulary.test.ts`).

## Règle critique
**Seul le contenu envoyé aux montants par défaut compte, et rien d'autre n'est écrit.** Testée avant le code : après saisies et confirmation, le seul appel d'écriture est `PUT /{accountId}/budget-templates`, avec une ligne par catégorie du compte (montant simulé, 0 si absent, signe repris tel quel) ; sans confirmation ou sans simulation, aucun appel d'écriture. Le test « règle critique : aucune écriture » du cycle 1 (`what-if-screen.test.tsx`) est adapté : il reste vrai sans appui sur le bouton.

## Retour arrière
Revert du commit front. Les montants par défaut déjà écrasés ne sont pas sauvegardés (comme « Écraser » dans `docs/budgets.md`) : les ressaisir si besoin ; aucune période n'est touchée.

## Parties sensibles
Aucune : route et règle existantes (`PUT /:accountId/budget-templates`, copie sans calcul via `buildTemplateItems`), pas de nouvelle brique.

## Ce qui change dans l'existant
- Change la règle « aucune écriture » de l'espace « Et si » (`docs/budgets.md`, cycle 1) : une seule écriture est désormais possible, les montants par défaut, uniquement sur action confirmée. Les budgets de période ne sont jamais écrits.
- Réutilise sans le modifier le geste « Écraser les montants par défaut » (`budgets-screen.tsx:222-255`) : même confirmation (`confirm`), même liste de catégories (`useBudgetTemplates`), « absent ou 0 = 0 », signe repris tel quel. À documenter ensuite (`docs/budgets.md`).

## Chemins d'exposition
Pas de règle de visibilité nouvelle. Seul chemin d'écriture : la route existante `PUT /:accountId/budget-templates` ; elle n'a pas de contrôle de droit dans le contrôleur (`budget-templates.controller.ts:69-84`), le refus d'un compte en lecture seule vient de la base (RLS en écriture « write », `docs/budgets.md`, `http/budgets-fixes.http` CA7). Autres chemins vers les défauts : l'écran Budgets (« Écraser »), inchangé.

## Fichiers concernés
- Modifier : `frontend/src/features/budgets/ui/what-if-screen.tsx` — bouton, confirmation, appel (hooks `useBudgetTemplates` et `useSaveBudgetTemplates` existants, `buildTemplateItems` existant avec la liste `full` déjà calculée)
- Modifier : `frontend/src/features/budgets/ui/what-if-screen.test.tsx` — tests du CA1 à CA6, adaptation du test « aucune écriture »
- Modifier : `frontend/messages/fr.json` et `frontend/messages/en.json` — bloc `WhatIfScreen` (bouton, confirmation, succès, échec)
- Pas de `.http` : aucune route nouvelle (déjà couverte par `http/ecraser-defauts.http` et `http/budgets-fixes.http`). Vérification réelle de l'écran par Playwright jetable (scratchpad), dont un compte partagé en lecture seule.
- Existant réutilisé sans modification : `frontend/src/features/budgets/model/budget-draft.ts` (`buildBudgets`, `buildTemplateItems`), `frontend/src/features/periods/api/use-save-budget-templates.ts`, `frontend/src/features/periods/api/use-budget-templates.ts`.
- Pas de migration, pas de changement back ni de `functions/test/e2e-app.ts`.

## Hors périmètre
- Courbe (cycle 3), période suivante (cycle 4).
- Sauvegarder les anciens montants par défaut ; appliquer à la période active ; enregistrer les budgets de la période.
- Masquer le bouton pour un compte en lecture seule (le geste « Écraser » ne le fait pas non plus).

## Hypothèses
Non confirmées par Lucas, sauf mention (tranchées en « full auto ») :
- Catégories envoyées : toutes celles du compte (liste de `useBudgetTemplates`), comme « Écraser » (`budgets-screen.tsx:241-244`) ; une catégorie sans budget simulé = 0. La décision « catégorie supprimée passe à 0 » est celle de Lucas (réponse A de `besoin.md`).
- Source des montants : la liste `full` de `buildBudgets` (enregistré + saisies), donc virements au sens déjà géré (sortant négatif) ; rien recalculé côté front.
- Compte en lecture seule : le bouton reste visible et l'échec est annoncé (même comportement que « Écraser », `budgets-screen.tsx:246-251`), pas de masquage.
- Après application, la simulation est conservée (pas de jet automatique) : la période n'a pas changé, et Lucas peut encore tester ou réessayer. Le bouton reste utilisable (réapplication idempotente).
- Confirmation par `confirm()` du navigateur, comme « Écraser ».
- Les anciens montants par défaut ne sont pas sauvegardés (comme « Écraser »).

## Points ouverts
Aucun.
