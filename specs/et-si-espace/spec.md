# Espace « Et si » (cycle 1)

Cycle 1 de `specs/simulation-et-si/plan.md`. Reprend CA1 et CA2 de `specs/simulation-et-si/spec-globale.md`. Front seul.

## Le problème
Lucas ne peut tester des changements de budgets (ajout, réduction, hausse, suppression) que sur l'écran Budgets, mêlé à la saisie (bouton « Enregistrer » à côté). Il veut un espace séparé qu'il manipule et jette sans risquer d'enregistrer, sur la période active.

## Critères d'acceptation
- [ ] CA1 — Étant donné l'espace « Et si » ouvert sur la période active, quand Lucas ajoute (montant sur une catégorie sans budget), réduit, augmente ou supprime (vide ou 0) des budgets, alors rien n'est enregistré : budgets de la période et montants par défaut inchangés, et l'espace n'offre aucun bouton d'enregistrement.
- [ ] CA2 — Quand des budgets sont simulés, alors l'espace affiche le prévu de fin simulé à côté du prévu de fin enregistré, avec l'écart (même calcul que la simulation de l'écran Budgets, fourni par l'API).
- [ ] CA3 — Quand Lucas appuie sur « Réinitialiser », ou quitte l'espace puis y revient, alors la simulation est jetée : les montants affichés sont ceux enregistrés et seul le prévu enregistré apparaît.
- [ ] CA4 — Étant donné aucune modification, alors le prévu simulé n'est pas affiché ; seul le prévu enregistré l'est (aucun écart).
- [ ] CA5 — Quand un montant saisi est illisible ou négatif (hors virement), alors le champ est signalé et la simulation n'est pas lancée (mêmes règles que l'écran Budgets).
- [ ] CA6 — L'espace est accessible depuis l'écran Budgets par un lien (seule modification de cet écran), se lit et se manie sur téléphone, en français et en anglais.

## Règle critique
**Aucune écriture.** L'espace ne contient aucun appel d'enregistrement (budgets de période, montants par défaut) : seule la route de lecture `forecast-simulation` est appelée. Testée avant le code : écran rendu, saisies faites, « Réinitialiser » appuyé, aucun appel autre que `POST …/reporting/forecast-simulation`.

## Retour arrière
Revert du commit ; aucune migration, aucune donnée à défaire (rien n'est écrit).

## Parties sensibles
Aucune : le calcul reste celui de l'API existante (aucun calcul d'argent côté front, comme l'écran Budgets), pas de nouvelle brique d'architecture.

## Ce qui change dans l'existant
Aucune règle de `docs/` modifiée. Réutilise la règle « Simulation du prévu » (`docs/reporting.md`) et les règles de saisie de `budget-draft.ts`. À documenter ensuite (`docs/budgets.md` : espace « Et si »).

## Chemins d'exposition
Pas de règle de visibilité ni de droit nouvelle. La route `forecast-simulation` est déjà celle de l'écran Budgets (lecture seule suffit, droits inchangés, `reporting.controller.ts:486`) ; un compte partagé en lecture peut donc utiliser l'espace, ce qui est sans risque puisque rien n'est écrit.

## Fichiers concernés
Existant réutilisé sans modification : `frontend/src/features/budgets/model/budget-draft.ts` (`changedDrafts`, `draftErrors`, `buildBudgets`, `displayValue`, `directionsOf`), `frontend/src/features/budgets/api/use-forecast-simulation.ts`, `frontend/src/features/budgets/api/use-periods.ts`, `frontend/src/features/budgets/model/sort-budget-lines.ts`, hooks `usePeriodBudgets`, `useBudgetBreakdown`, `useReportingStats`.
- Créer : `frontend/src/features/budgets/ui/what-if-screen.tsx` — l'espace (période active, saisies locales, prévu simulé vs enregistré, « Réinitialiser »)
- Créer : `frontend/src/app/[locale]/(dashboard)/budgets/what-if/page.tsx` — page (même modèle que `budgets/fixed/page.tsx`)
- Modifier : `frontend/src/shared/ui/layout/nav-config.ts` (l. 47, ajouter `{ path: '/budgets/what-if', entry: '/budgets', titleKey: 'budgets' }`)
- Modifier : `frontend/src/features/budgets/ui/budgets-screen.tsx` — un lien vers l'espace, rien d'autre
- Modifier : `frontend/messages/fr.json` et `frontend/messages/en.json` (nouveau bloc `WhatIfScreen`, clé du lien dans `BudgetsScreen`)
- Créer : `frontend/src/features/budgets/ui/what-if-screen.test.tsx` ; Modifier : `frontend/src/features/budgets/ui/budgets-screen.test.tsx` (présence du lien)
- Vérification réelle de l'écran : Playwright jetable (scratchpad), back et front lancés en local. Pas de `.http` : aucune route nouvelle (la route est déjà couverte par `http/budgets-simulation.http`).
- Pas de migration, pas de changement back ni de `functions/test/e2e-app.ts`.

## Hors périmètre
- Appliquer aux défauts (cycle 2), courbe et point bas (cycle 3), période suivante (cycle 4).
- Choisir une autre période que l'active ; période fermée ; plusieurs scénarios.
- Modifier l'écran Budgets existant hors le lien.

## Hypothèses
Non confirmées par Lucas (tranchées en « full auto ») :
- « Période active » = la période marquée `isActive` du compte (comme `budgets-screen.tsx:85`), pas la période choisie dans le sélecteur global ; l'espace n'a pas de sélecteur. Sans période active : message « aucune période active », pas de simulation.
- Ajouter = saisir un montant sur une catégorie sans budget ; supprimer = vider le champ ou saisir 0. L'espace réutilise donc la même liste de catégories et les mêmes règles de saisie que l'écran Budgets (tableaux Dépenses et Revenus, colonne budget enregistré en plus de celle simulée), sans les dupliquer en logique : `budget-draft.ts` est importé tel quel.
- Le prévu enregistré affiché vient de `useReportingStats` (`forecastBalance`) ; le simulé et l'écart de `forecast-simulation` (`forecastBalance`, `delta`), comme l'écran Budgets.
- Quitter l'espace jette la simulation sans confirmation (rien n'est en jeu, contrairement à l'écran Budgets) ; l'état est local au composant, jamais persisté.
- Pas de garde de sortie ni de bannière « conflit » : rien n'est enregistré.
- Pas de note « sans effet » ni de cartes revenus/dépenses prévus : prévu de fin et écart seulement.

## Points ouverts
Aucun.
