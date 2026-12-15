# Besoin — use-cases-periods-smart-rules

Cycle 4 du plan DDD/clean archi (Notion https://app.notion.com/p/4374e661a203819784f7d84501bd676b) : les controllers periods (periods.controller.ts, budget-templates.controller.ts) et smart-rules ne s'adressent plus directement aux dépôts ; chaque action passe par un cas d'usage (*.use-case.ts dans application/), le controller ne fait que valider, appeler et convertir la réponse. Même approche que le cycle 3 (specs/use-cases-accounts-categories). Aucun changement de comportement (routes, codes HTTP, réponses identiques). Lucas demande la FULL AUTONOMIE : pas de point de contrôle, trancher seul, livrer jusqu'en prod.

## Décisions prises en autonomie (Lucas a délégué)

- Pas de question métier : refactorisation sans changement de comportement.
- Les règles de période (modification des dates, chevauchement, période active, prévisualisation de suppression) sont déplacées telles quelles ; elles doivent être couvertes par des tests avant le déplacement s'il en manque.
- Le corps de requête ne doit jamais écraser un paramètre de route (leçon du cycle 3).
