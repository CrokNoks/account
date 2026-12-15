# Besoin — use-cases-accounts-categories

Cycle 3 du plan DDD/clean archi (Notion https://app.notion.com/p/4374e661a203819784f7d84501bd676b) : les controllers accounts et categories ne s'adressent plus directement aux dépôts ; chaque action passe par un cas d'usage (*.use-case.ts dans application/), le controller ne fait que valider, appeler et convertir la réponse. Logique aujourd'hui dans les controllers (ex. accounts.controller.ts:169, partage, suppression de partage, mise à jour ; categories.controller.ts setPeriodTrigger, update) déplacée dans les cas d'usage. Aucun changement de comportement (routes, codes HTTP, réponses identiques). Lucas demande la FULL AUTONOMIE : pas de point de contrôle, trancher seul, livrer jusqu'en prod.

## Décisions prises en autonomie (Lucas a délégué)

- Pas de question métier : refactorisation sans changement de comportement.
- Les contrôles d'accès (propriétaire, partage en lecture seule) restent strictement identiques ; ils doivent être couverts par des tests avant le déplacement s'ils ne le sont pas.
