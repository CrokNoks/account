# Besoin — decoupage-reporting-controller

Cycle 5 du plan DDD/clean archi (Notion https://app.notion.com/p/4374e661a203819784f7d84501bd676b) : découper functions/src/reporting/infrastructure/reporting.controller.ts (773 lignes, 18 routes) en 3 ou 4 controllers par sujet (prévisionnel, « Et si », anomalies/abonnements, calendrier/stats). Routes, codes HTTP et réponses identiques ; les DTO suivent leur controller. Aucun changement de comportement. Lucas demande la FULL AUTONOMIE : pas de point de contrôle, trancher seul, livrer jusqu'en prod.

## Décisions prises en autonomie (Lucas a délégué)

- Pas de question métier : déplacement de routes sans changement de comportement.
- Attention à l'ordre de déclaration des routes dans NestJS (une route paramétrée déclarée avant une route fixe peut la capturer) : l'ordre effectif de résolution doit rester identique.
