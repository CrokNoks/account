# Besoin

Sur l'écran budget je souhaite avoir une seule zone pour les 4 montants comme sur les autres ecrran

## Cadrage (orchestrateur, reco appliquée)

- Aujourd'hui : `budgets-screen.tsx:340-376`, 4 cartes séparées (`Figure`, `text-2xl font-bold`) : Prévu (avec notes de simulation), Revenus prévus, Total budgété, Non alloué (conditionnel).
- Cible : une seule carte comme Opérations (`operations-balances.tsx`), montants en `FigureTile` (`components/ui/figure-tile.tsx`) ; grille 2 colonnes sur mobile, une ligne sur bureau.
- Conservés : notes de simulation sous le Prévu (calculating, forecast-delta, no-effect, simulation_error), grisé pendant le calcul (`data-stale`, opacité), teinte du Non alloué, `data-testid` existants.
- Aucun calcul ni règle modifiés : affichage seul. Mode express.
