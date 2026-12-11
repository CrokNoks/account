# Besoin — simulation-et-si

Simulation « et si » : saisir une dépense hypothétique et voir son effet sur le prévisionnel, sans l'enregistrer (idée 5 de la page Notion « Account — idées de fonctionnalités », marquée partie sensible).

## Existant repéré au cadrage
- Une simulation existe déjà, pour les **budgets** seulement : `POST /{accountId}/periods/{periodId}/reporting/forecast-simulation` (`simulate-period-forecast.use-case.ts`), utilisée par l'écran Budgets (« Modifiez un montant pour voir l'effet sur le prévu »).
- Prévu de fin de période = calcul par catégorie : une dépense dans une catégorie qui a encore du budget ne fait que consommer ce budget restant (`docs/reporting.md`, « Budget restant »).

## Précision de Lucas (2026-12-11)
Ce qui compte pour un compte de factures : simuler une ou plusieurs évolutions des budgets (ajout, réduction, augmentation, suppression) et voir comment une période se comporte avec ces données. La simulation des budgets existe déjà dans l'écran Budgets ; il manque les trois lacunes, toutes retenues :
1. Un mode simulation séparé de la saisie (un espace « et si » qu'on manipule et qu'on jette sans risquer de l'enregistrer).
2. Le comportement de la période dans le temps (courbe, point bas, jour par jour) avec les budgets simulés, pas seulement le prévu de fin.
3. Simuler une autre période que celle affichée, notamment la suivante qui n'existe pas encore.

Existant utile : la trésorerie prévue n'ajoute que les récurrentes (pas les budgets) ; la Projection rejoue la période précédente (pas les budgets).

## Réponses de Lucas (2026-12-11)
- **Courbe jour par jour** : le budget restant d'une catégorie est réparti dans le temps **au rythme passé**, c'est-à-dire comme la période précédente a dépensé cette catégorie jour après jour (proche de la Projection).
- **Période suivante** : solde de départ = prévu de fin de la période active (avec ses budgets simulés) ; budgets de départ = montants par défaut des nouvelles périodes ; même durée que la période active.
- **Sortie** : un bouton enregistre les budgets simulés comme **montants par défaut** des nouvelles périodes. Pas d'application directe à la période.
- **Catégorie supprimée dans la simulation** : « Appliquer aux défauts » met son montant par défaut à 0 (« non configuré »).
- **Mode** : complet (confirmé par Lucas).
