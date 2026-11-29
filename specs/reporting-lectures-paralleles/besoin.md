# Besoin — reporting-lectures-paralleles

P8 (audit du 2026-11-29, base Notion « Audit code account-v2 — suivi ») : dans le reporting (load-period-forecast-input, get-evolution, get-anomalies et autres use cases du module), lancer en parallèle (Promise.all) les lectures indépendantes (compte, période, catégories, départs, transactions) au lieu de les enchaîner. Résultats et erreurs identiques.

Constat du cadrage : 13 fichiers de `functions/src/reporting/application/` enchaînent 2 à 5 lectures en base.

## Réponses de Lucas (cadrage)

- Mode : express (un critère, aucun calcul modifié).
- Erreurs : ordre des contrôles d'aujourd'hui conservé (on attend toutes les lectures puis on contrôle dans le même ordre). Validé.
- Impact : temps de réponse des routes stats / prévu mesuré en réel avant/après sur un même compte, sans nouveau journal. Validé.
