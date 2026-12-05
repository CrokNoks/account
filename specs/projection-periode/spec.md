# Projection de fin de période

## Le problème
Lucas ne sait pas où son solde va atterrir à la fin de la période ouverte : le « prévu » actuel repose sur les budgets, pas sur ce qu'il fait vraiment d'une période à l'autre. Il dépense sans voir venir la fin de période.

## Critères d'acceptation
- [ ] CA1 — Étant donné une période ouverte et une période fermée précédente, quand j'ouvre la page « Projection », alors je vois la courbe du solde jour par jour jusqu'à la fin de période et le chiffre final projeté.
- [ ] CA2 — Étant donné aujourd'hui = J+n depuis le début de période, quand la projection est calculée, alors elle part du solde À venir d'aujourd'hui et ajoute, jour après jour, ce que la période précédente a fait après son J+n (revenus et dépenses, même règle), le tout par catégorie.
- [ ] CA3 — Étant donné la période précédente plus courte que la période ouverte, quand la courbe est tracée, alors elle s'arrête à la durée de la période précédente.
- [ ] CA4 — Étant donné une facture `pending` non issue d'une récurrente (ex. Leclerc drive) dans la période ouverte, alors elle est comptée comme du réel à sa date.
- [ ] CA5 — Étant donné une facture `pending` issue d'une récurrente (`metadata.recurringId`) déjà présente dans la période précédente, alors elle est exclue de la projection (le rejeu la compte déjà) ; si la récurrente est absente de la période précédente, elle est comptée.
- [ ] CA6 — Étant donné le graphique, alors le réel est en trait continu jusqu'à aujourd'hui, la projection en pointillé de la même couleur, et la période précédente en pointillé d'une autre couleur, alignée sur J+n avec ses vrais soldes.
- [ ] CA7 — Étant donné une période ouverte sans période fermée précédente, alors la page affiche « Pas encore de période précédente pour projeter » et aucune courbe.
- [ ] CA8 — Étant donné une récurrente arrêtée depuis la période précédente (abonnement résilié), alors elle est rejouée quand même (décision de Lucas).

## Règle critique
Le calcul du solde projeté, en centimes entiers : solde À venir d'aujourd'hui + flux de la période précédente après J+n, par catégorie, avec le tri des `pending` (CA4, CA5). Testé avant le code sur un jeu chiffré à la main (période précédente, pending récurrente présente / absente, pending non récurrente), résultat exact au centime.

## Mesure d'impact
- Indicateur qui doit bouger : dépenses par période, qui baissent ou restent stables une fois la page en service (périodes après mise en service comparées à celles d'avant).
- Équipe qui en profite : Croissance (gagner plus : dépenser moins).
- Comment on le mesure : requête en lecture seule dans `supabase/queries/` (dépenses par période, avant / après mise en service). Contrôle de justesse : rejeu sur les périodes passées, écart projection vs solde réel de fin de période, comparé à l'écart du prévu actuel (même requête ou script).

## Exploitation
- À voir en prod : journal `period_projection_built` (compte, période, jour courant, nombre de jours projetés, présence d'une période précédente ; ni montant ni libellé), comme `spending_pace_built`.
- Retour arrière : revert du commit ; lecture seule, aucune donnée à corriger.
- Feature flag : non (nouvelle page en lecture seule, aucune règle existante modifiée).

## Parties sensibles
- Calcul de la projection — calcul métier qui touche l'argent (centimes entiers) : conception validée par Lucas avant le code, code validé avant le commit (skill `point-de-controle`).

## Ce qui change dans l'existant
Aucune règle de `docs/` modifiée. Le prévu actuel (`docs/reporting.md`, solde prévisionnel) reste tel quel ; la projection est un second chiffre, distinct. À documenter ensuite dans `docs/reporting.md` (documentaliste).

## Fichiers concernés
Chemins vérifiés (rien de ce qui est listé « Créer » n'existe).
- Créer : `functions/src/reporting/domain/period-projection.ts` — calcul pur de la projection (+ `period-projection.spec.ts`, écrit en premier)
- Créer : `functions/src/reporting/application/get-period-projection.use-case.ts` — lit période, précédente, transactions, catégories ; modèle : `get-spending-pace.use-case.ts` (précédente, J+n, today)
- Modifier : `functions/src/reporting/infrastructure/reporting.controller.ts` — nouvelle route de lecture (garde `SupabaseAuthGuard` déjà posée sur le contrôleur, l.316)
- Modifier : `functions/src/reporting/reporting.module.ts` — déclarer le cas d'usage (l.20 et l.49 pour le rythme)
- Réutiliser : `functions/src/reporting/domain/period-window.ts` (`isInPeriodWindow`)
- Créer : `functions/src/reporting/application/get-period-projection.use-case.spec.ts`
- Créer : `frontend/src/app/[locale]/(dashboard)/projection/page.tsx` ; `frontend/src/features/reporting/api/use-period-projection.ts` ; `frontend/src/features/reporting/ui/projection-screen.tsx` (+ test)
- Modifier : `frontend/src/shared/ui/layout/nav-config.ts` (table `ROUTES`, titre ; accès à la page), `frontend/messages/fr.json` et `en.json`
- Créer : `functions/http/projection-periode.http` (vérification en réel) ; `supabase/queries/projection-periode.sql` (mesure)

## Hors périmètre
Projection d'une période fermée ; modification du prévu actuel ; double comptage des `pending` non récurrentes futures avec le rejeu (accepté par Lucas) ; prise en compte des récurrentes arrêtées.

## Hypothèses
- « Période précédente » = période **fermée** dont le début est le plus proche avant celui de la période ouverte (le rythme de dépense, `get-spending-pace.use-case.ts:64,132`, prend la précédente sans exiger qu'elle soit fermée).
- Alignement J+n : jour 0 = début de période, comparé jour à jour ; « aujourd'hui » = date du fuseau métier (`todayDateOnly`).
- Flux de la période précédente = ses transactions de fenêtre (`isInPeriodWindow`), `pending` éventuelles comprises, tous types de catégories (dépenses, revenus, virements, sans catégorie), montants signés.
- Courbe réelle = solde À venir de chaque jour passé (non `pending`, solde initial et départ inclus), pas En banque.
- Une `pending` de la période ouverte datée avant aujourd'hui est comptée au jour courant ; une `pending` future, à sa date. La prochaine paie (`isNextPaie`) reste hors fenêtre.
- « Déjà présente dans la période précédente » = une transaction de la précédente porte le même `recurringId`.
- La page n'existe que pour la période active ; sur une période fermée, elle n'est pas proposée.
- Courbe de la période précédente = solde À venir de cette période à chaque J+n, depuis son début, jusqu'à sa fin.
- Emplacement de l'accès à la page (menu ou lien depuis Aujourd'hui) : non précisé, laissé au développeur selon `nav-config.ts`.
- Un rejeu historique exige les mêmes règles appliquées à une période passée « comme si » elle était ouverte à J+n ; la méthode est laissée au développeur.

## Points ouverts
- Aucun bloquant. À trancher par Lucas à la conception : sens de la courbe du jour 0 si une `pending` ancienne fait sauter le solde le jour courant (hypothèse ci-dessus).
