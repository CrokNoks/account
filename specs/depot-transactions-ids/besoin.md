# Besoin — depot-transactions-ids

P10 + O1 (audit du 2026-11-29, base Notion « Audit code account-v2 — suivi ») : readBack et deleteMany découpés par paquets de 200 ids (comme les autres lectures par ids) ; un seul jeu de filtres partagé par findAllByAccount et findAllByAccountUnpaginated (la version non paginée ignore aujourd'hui periodWindow). Comportement identique.

## Constats du cadrage

- `periodWindow` n'est passé que par le contrôleur de liste (version paginée) : partager les filtres ne change rien pour les appelants actuels.
- Règle existante (`docs/transactions.md`) : la suppression en lot est atomique (un seul `DELETE … IN (…)`). Le découpage ne doit pas casser cette atomicité.

## Réponses de Lucas (cadrage)

- Mode : complet (2 critères, règle d'atomicité en jeu), pas de partie sensible.
- Impact : d'abord mesurer en réel (stack locale) le nombre d'ids à partir duquel l'URL est refusée. Si la limite est très au-delà des usages, réduire P10 (readBack seul) ou l'abandonner. Validé.
- Taille des imports : indéterminée (import utilisé pour rattraper des saisies, donc potentiellement gros).
