# Besoin — et-si-appliquer-defauts

Cycle 2 du plan `specs/simulation-et-si/plan.md` (besoin et réponses de Lucas : `specs/simulation-et-si/besoin.md` ; spec d'ensemble : `specs/simulation-et-si/spec-globale.md`, CA7).

Dans l'espace « Et si » (`/budgets/what-if`, livré au cycle 1, v4.21.0), un bouton « Appliquer aux défauts », avec confirmation, enregistre les budgets simulés comme montants par défaut des nouvelles périodes. Une catégorie supprimée dans la simulation passe à 0 (« non configuré ») — décision de Lucas (réponse A). Les budgets des périodes déjà créées ne changent pas. Réutilise la route existante des montants par défaut (`PUT /:accountId/budget-templates`, geste « Écraser les montants par défaut » de `docs/budgets.md`).

Mode : complet (écriture sur des montants), sans partie sensible (route existante, pas de nouveau calcul). Lucas : « Full auto ».
