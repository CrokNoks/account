# Besoin — perf-lectures-back

Perf back (issu de l'audit du 2026-11-29, base Notion « Audit code account-v2 — suivi ») :

- P1 : règles intelligentes lues une seule fois par prédiction multiple (`predict-categories`, import).
- P2 : modification et suppression en lot ne chargent que les ids demandés (plus tout l'historique du compte).
- P5 : vérification des références catégorie/étiquette en une requête par type (plus une requête par id).

Aucun changement de comportement attendu : mêmes réponses, mêmes erreurs, mêmes règles.

## Réponses de Lucas (cadrage)

- Mode : complet (3 critères, contrôle d'appartenance en jeu), sans partie sensible.
- Impact : temps de réponse de l'import (prédiction) et des actions en lot, journalisé (`durationMs` + nombre de lignes, sans libellé ni montant). Validé.
- Comportement strictement identique pour l'utilisateur : mêmes codes et messages (404 « Transaction not found », 400 « Category/Tag does not belong to this account »), même ordre des contrôles. Validé.
