# Besoin — et-si-courbe

Cycle 3 du plan `specs/simulation-et-si/plan.md` (besoin et réponses de Lucas : `specs/simulation-et-si/besoin.md` ; spec d'ensemble : `specs/simulation-et-si/spec-globale.md`, CA3, CA4, CA5, CA8 et règle critique (a)(b) ; hypothèses de la spec globale à trancher ici).

Dans l'espace « Et si » (`/budgets/what-if`, cycles 1-2, v4.22.0), afficher la courbe du solde « À venir » jour par jour de la période active avec les budgets simulés : le réel jusqu'à aujourd'hui, puis le simulé, où le budget restant de chaque catégorie est réparti sur les jours restants **au rythme passé** (comme la période précédente a dépensé cette catégorie jour après jour — réponse de Lucas). Point bas (solde et jour) comparé à celui des budgets enregistrés. Sans modification, courbe identique à celle des budgets enregistrés et dernier point = prévu enregistré, au centime. Période sans fin ou sans période fermée avant : prévu affiché, courbe remplacée par un message qui dit pourquoi. Mobile d'abord.

Mode : complet, **partie sensible** (répartition au rythme passé, arrondis, courbe qui tombe sur le prévu). Lucas : « Full auto », mais la conception de la partie sensible est validée par Lucas avant le code (CLAUDE.md).
