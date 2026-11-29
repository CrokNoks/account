# Besoin — transactions-controller-allege

C1 (audit du 2026-11-29, base Notion « Audit code account-v2 — suivi ») : transactions.controller.ts (775 lignes) — extraire la logique métier de update() (résolution du pending, fusion des champs fournis, virement, bascule de période) dans un UpdateTransactionUseCase comme pour create ; sortir la construction de la fenêtre de période de findAll ; déplacer les DTO dans infrastructure/dto/. Comportement strictement identique.

Règles existantes en jeu : `docs/transactions.md` (modification simple : `resolvePending`, sortie du pending d'une paie → date du jour et bascule de période atomique, virement → UpdateTransferUseCase, `null` refusé sur certains champs, références vérifiées) ; `docs/periods.md` (bascule).

## Réponses de Lucas (cadrage)

- Mode : complet (3 critères, règles existantes déplacées), pas de partie sensible (aucun calcul ni algorithme modifié).
- Impact : clarté — taille du contrôleur (775 lignes → cible < 250), `update()` réduit à un appel au cas d'usage. Validé.
- Comportement : strictement identique pour l'API (routes, Swagger, messages, ordre des contrôles) ; filet = e2e existants (dont `validation.e2e-spec.ts`) verts sans modification. Validé.
