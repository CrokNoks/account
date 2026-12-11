# Plan de dev — simulation « et si »

Besoin : `besoin.md`. Spec d'ensemble (8 CA, référence) : `spec-globale.md`. Validé par Lucas le 2026-12-11 (« Go. Full auto ») : un cycle /quickcycle par ligne, chacun déployé.

| # | Cycle (slug) | Livre | Sensible | CA de la spec globale |
|---|---|---|---|---|
| 1 | `et-si-espace` | Page « Et si » séparée de Budgets, période active : ajouter / modifier / supprimer des budgets, prévu simulé vs enregistré + écart, « Réinitialiser », rien d'enregistré. Front seul (route `forecast-simulation` existante). | non | CA1, CA2 |
| 2 | `et-si-appliquer-defauts` | « Appliquer aux défauts » avec confirmation ; catégorie supprimée → 0. Route existante des montants par défaut. | non | CA7 |
| 3 | `et-si-courbe` | Courbe jour par jour de la période active, budget restant réparti au rythme de la précédente ; point bas comparé ; message sans fin / sans précédente. | oui | CA3, CA4, CA5, CA8 |
| 4 | `et-si-periode-suivante` | Période suivante simulée (départ = prévu simulé de l'active, budgets = défauts, même durée) : prévu, courbe, point bas. | oui | CA6 |

Les hypothèses de `spec-globale.md` sur la courbe se tranchent au début du cycle 3.
