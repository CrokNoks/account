# Simulation « et si » des budgets

## Le problème
Lucas ne peut tester des changements de budgets (ajout, réduction, hausse, suppression) que sur l'écran Budgets, mêlé à la saisie, et n'y voit que le prévu de fin de la période affichée. Il ne voit ni comment le solde évolue jour après jour (point bas), ni l'effet sur la période suivante, qui n'existe pas encore.

## Critères d'acceptation
- [ ] CA1 — Étant donné l'espace « Et si » ouvert, quand Lucas ajoute, réduit, augmente ou supprime des budgets, alors rien n'est enregistré (budgets des périodes et montants par défaut inchangés) ; quitter l'espace ou « Réinitialiser » jette la simulation.
- [ ] CA2 — Étant donné la période active choisie, quand des budgets sont simulés, alors l'espace affiche le prévu de fin simulé à côté du prévu enregistré, avec l'écart (même calcul que la simulation actuelle de l'écran Budgets).
- [ ] CA3 — Étant donné une période active ayant une fin et une période fermée avant elle, quand des budgets sont simulés, alors une courbe du solde « À venir » jour par jour s'affiche : le réel jusqu'à aujourd'hui, puis le simulé. Le budget restant de chaque catégorie y est réparti sur les jours restants **au rythme passé** (comme la période précédente a dépensé cette catégorie, jour après jour).
- [ ] CA4 — Quand la courbe simulée est affichée, alors le point bas (solde et jour) est indiqué, comparé à celui des budgets enregistrés.
- [ ] CA5 — Étant donné aucun budget modifié, alors la courbe simulée est identique à celle des budgets enregistrés et son dernier point égale le prévu de fin enregistré (au centime).
- [ ] CA6 — Étant donné « Période suivante » choisie, alors la période simulée a : solde de départ = prévu de fin de la période active **avec ses budgets simulés** ; budgets de départ = montants par défaut des nouvelles périodes ; même durée que la période active ; aucune transaction réelle. Elle affiche prévu de fin, courbe et point bas, et se met à jour quand on modifie les budgets de la période active ou ceux de la suivante.
- [ ] CA7 — Quand Lucas appuie sur « Appliquer aux défauts » (avec confirmation), alors les budgets simulés deviennent les montants par défaut des nouvelles périodes : une catégorie supprimée dans la simulation passe à 0 (« non configuré »). Les budgets des périodes déjà créées ne changent pas.
- [ ] CA8 — Étant donné une période sans fin ou sans période fermée avant elle, alors le prévu de fin simulé reste affiché et la courbe est remplacée par un message qui dit pourquoi. L'écran se lit et se manie sur téléphone (mobile d'abord).

## Règle critique
**La courbe tombe juste sur le prévu.** Pour toute période simulée : (a) le dernier point de la courbe = le prévu de fin simulé, au centime ; (b) pour chaque catégorie, la somme des montants répartis sur les jours = son budget restant, au centime (le reliquat d'arrondi va au dernier jour, jamais de flottant) ; (c) pour la période suivante, solde de départ = prévu de fin simulé de la période active. Testée avant le code (fonction pure, calculée à la main).

## Retour arrière
Revert du commit + nouvelle livraison ; aucune migration, aucune donnée à défaire (seul « Appliquer aux défauts » écrit, via la route existante des montants par défaut ; les anciens défauts ne sont pas sauvegardés, comme pour « Écraser » de l'écran Budgets).

## Parties sensibles
- Répartition du budget restant au rythme passé et courbe jour par jour : algorithme et calcul qui touche l'argent (arrondi, reliquat, pondération).
- Chaînage période active → période suivante projetée : calcul qui touche l'argent.

Conception à valider (`conception.md`) avant le code. Le reste (écran, câblage, bouton « Appliquer ») avance sans point de contrôle. Le calcul doit rester une fonction pure < 150 lignes.

## Ce qui change dans l'existant
Aucune règle de `docs/` modifiée. S'ajoutent : une simulation « courbe » à côté de `forecast-simulation` (`docs/reporting.md`, règle « Simulation du prévu », qui reste inchangée et réutilisée) et un second point d'entrée vers les montants par défaut (`docs/budgets.md`, règle « Écraser les montants par défaut », même geste : une ligne par catégorie du compte, absent ou 0 = 0). À documenter ensuite.

## Fichiers concernés
Existant à réutiliser sans le modifier : `functions/src/reporting/domain/period-forecast.ts` (prévu par catégorie, budget restant), `functions/src/reporting/application/load-period-forecast-input.ts` (réel et départs), `functions/src/reporting/domain/period-projection.ts` et `get-period-projection.use-case.ts` (modèle de lecture de la période précédente, jour j), `functions/src/reporting/domain/period-window.ts`, `frontend/src/features/budgets/model/budget-draft.ts` (`buildTemplateItems`), `frontend/src/features/periods/api/use-save-budget-templates.ts` (route `PUT /:accountId/budget-templates`).
- À créer : `functions/src/reporting/domain/what-if-curve.ts` — répartition au rythme passé, courbe, point bas (fonction pure)
- À créer : `functions/src/reporting/application/simulate-what-if.use-case.ts` — lecture (période, précédente fermée, défauts via `findTemplatesByAccount`), active ou suivante
- À modifier : `functions/src/reporting/infrastructure/reporting.controller.ts` — nouvelle route de lecture seule à côté de `forecast-simulation` (l. 486) ; DTO
- À modifier : `functions/src/reporting/reporting.module.ts` — enregistrer le cas d'usage
- À créer : `frontend/src/features/budgets/api/use-what-if.ts`, `frontend/src/features/budgets/ui/what-if-screen.tsx`, `frontend/src/app/[locale]/(dashboard)/budgets/what-if/page.tsx` — espace « Et si » (hypothèse : sous `/budgets`, comme `/budgets/fixed`)
- À modifier : `frontend/src/shared/ui/layout/nav-config.ts` (l. 45-47, titre de la route), `frontend/messages/fr.json`, `frontend/messages/en.json`, lien depuis `budgets-screen.tsx`
- À créer : `functions/http/simulation-et-si.http` — vérification réelle (légitime, lecteur, autre utilisateur, anonyme)
- Tests à créer : `functions/src/reporting/domain/what-if-curve.spec.ts`, `functions/src/reporting/application/simulate-what-if.use-case.spec.ts`, `frontend/src/features/budgets/ui/what-if-screen.test.tsx`
- Pas de migration (aucune table) ; `functions/test/e2e-app.ts` : à compléter seulement si une méthode de dépôt est ajoutée (aucune prévue).
- Découpage conseillé en 3 commits : (1) fonction pure + test, (2) cas d'usage + route, (3) écran + « Appliquer aux défauts ».

## Hors périmètre
- Application directe des budgets simulés à une période existante (Lucas : seulement les montants par défaut).
- Simulation de dépenses ponctuelles (une transaction hypothétique) : le besoin de Lucas porte sur les budgets.
- Plusieurs scénarios sauvegardés ou comparés ; période fermée comme base d'une simulation.
- Modifier la Projection, la trésorerie prévue ou l'écran Budgets existant (hors un lien vers l'espace).

## Hypothèses
Non confirmées par Lucas :
- Périodes simulables : la période active et la suivante seulement (« autre période » lu comme « la suivante »).
- Rythme passé : la dernière période **fermée** avant la période simulée, celle de la Projection (`findPrevious`). Pour la période suivante, c'est donc la même (l'active n'est pas finie). Une catégorie sans dépense dans la précédente sur les jours concernés est répartie à égalité sur les jours restants.
- Les revenus attendus (budget positif restant) sont répartis de la même façon, au jour où la précédente les a reçus.
- Les récurrentes ne s'ajoutent pas à la courbe : les budgets les couvrent, sinon le dernier point ne tomberait plus sur le prévu. Les `pending` et transactions futures déjà saisies sont placées à leur date et consomment le budget restant (règle du prévu).
- Périodes sans fin : la période suivante a besoin d'une durée ; sans fin sur l'active, pas de courbe (CA8) ni de période suivante.
- Droit d'accès : lecture seule suffit pour simuler (même niveau que la simulation actuelle) ; « Appliquer aux défauts » exige l'écriture, masqué ou refusé pour un compte partagé en lecture (la RLS de `budget_templates` le garantit).
- Le détail de ce qui s'affiche chaque jour (par catégorie) n'est pas demandé : courbe, point bas, prévu de fin seulement.

## Points ouverts
- Cycle trop large ? Trois lacunes + l'écriture des défauts tiennent en 3 commits, mais la conception est dense. Si Lucas préfère, découper : cycle A = courbe et point bas sur la période active (CA1 à CA5, CA7) ; cycle B = période suivante (CA6).
- Rythme passé de la période suivante : OK avec la dernière période fermée, ou préfère-t-il l'active (réel + prévu) comme modèle ?
