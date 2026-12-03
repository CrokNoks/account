# Besoin — liste-operations-allegee

C6 (audit, base Notion « Audit code account-v2 — suivi ») : frontend/src/features/transactions/ui/transaction-list.tsx (573 lignes, 19 useState) — sortir l'état des filtres (saisie / appliqués / réinitialisation) dans un hook useTransactionFilters (ou useReducer), et si utile la pagination et la sélection dans leurs hooks. Comportement de l'écran Opérations strictement identique.

Règles existantes en jeu (`docs/transactions.md`) : filtre d'état appliqué tout de suite et remis à « Toutes » par la réinitialisation ; sélection remise à zéro dès que compte, page, période, filtres ou recherche changent (`selectionScope`) ; changer de période ramène à la page 1 ; message de dépointage (`pointedFromUpcoming`) ; filtres venus d'un lien (`initialFilters`).

## Réponses de Lucas (cadrage)

- Mode : complet (plusieurs hooks, règles d'écran déplacées), pas de partie sensible.
- Vérification réelle : front + back lancés en local sur Supabase local ; script Playwright jetable (scratchpad, non committé) sur l'écran Opérations — filtres saisis/appliqués, réinitialisation, filtre d'état, page, période, sélection — joué avant et après, résultats comparés. Validé.
- Impact : lisibilité — transaction-list.tsx sous ~300 lignes, 5 useState au plus dans le composant, filtres testés dans leur hook. Validé.
