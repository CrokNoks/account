# Besoin — perf-evolution

Perf back P3 (audit du 2026-11-29, base Notion « Audit code account-v2 — suivi ») : l'onglet Évolution (`GetEvolutionUseCase`) est en O(périodes × transactions) — un seul parcours de l'historique pour calculer départs et réel de chaque période, résultat strictement identique.

Règle existante en jeu : `docs/reporting.md` l.47 (Évolution : `forecastBalance`, `realBankBalance`, départs avant le début, fenêtre `filterPeriodWindow`).

## Réponses de Lucas (cadrage)

- Mode : complet, partie sensible (calcul des soldes) : conception validée par Lucas avant le code.
- Impact : journal `evolution_built` avec `durationMs`, nombre de périodes, nombre de transactions (sans libellé ni montant). Validé.
- Comportement : réponse identique au centime près (mêmes champs, même ordre chronologique) ; test de référence comparant ancien et nouveau calcul sur un même jeu de données. Validé.
