# Besoin — et-si-periode-suivante

Cycle 4 (dernier) du plan `specs/simulation-et-si/plan.md` (besoin et réponses de Lucas : `specs/simulation-et-si/besoin.md` ; spec d'ensemble : `specs/simulation-et-si/spec-globale.md`, CA6 et règle critique (c)).

Dans l'espace « Et si » (`/budgets/what-if`, cycles 1-3, v4.23.0), pouvoir choisir « Période suivante » : une période qui n'existe pas encore, simulée avec :
- solde de départ = prévu de fin de la période active **avec ses budgets simulés** (réponse de Lucas) ;
- budgets de départ = montants par défaut des nouvelles périodes, modifiables dans la simulation ;
- même durée que la période active ;
- aucune transaction réelle.
Elle affiche prévu de fin, courbe (budgets répartis au rythme passé, comme au cycle 3) et point bas, et se met à jour quand on modifie les budgets de la période active ou ceux de la suivante. Rien n'est enregistré ; « Appliquer aux défauts » (cycle 2) s'applique aux budgets simulés de la période suivante s'il est utilisé depuis cette vue (à trancher).

Mode : complet, **partie sensible** (chaînage active → suivante, calcul qui touche l'argent). Lucas : « Full auto », conception validée par Lucas avant le code.
