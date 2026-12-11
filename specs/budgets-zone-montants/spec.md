# Budgets : une seule zone pour les montants

## Le problème
Sur l'écran Budgets, les montants (Prévu, Revenus prévus, Total budgété, Non alloué) sont dans 4 cartes séparées. Les autres écrans (Opérations) les groupent dans une seule zone : l'écran Budgets est incohérent et prend de la place sur mobile.

## Critères d'acceptation
- [ ] CA1 — Étant donné l'écran Budgets dont les stats de la période ont répondu, quand il s'affiche, alors Prévu, Revenus prévus, Total budgété et Non alloué (si présent) sont dans une seule carte, comme Opérations, en 2 colonnes sur mobile et sur une ligne sur bureau ; valeurs, notes de simulation sous le Prévu, grisé pendant le calcul, teinte du Non alloué et `data-testid` existants sont inchangés.

## Règle critique
Aucune règle métier touchée (affichage seul). À ne pas casser : les valeurs affichées restent identiques à avant, y compris pendant la simulation. Les tests existants de `budgets-screen.test.tsx` servent de filet.

## Retour arrière
Revert du commit + nouvelle livraison ; aucune donnée ni migration.

## Fichiers concernés
- À modifier : `frontend/src/features/budgets/ui/budgets-screen.tsx` — remplacer les 4 `Figure` (l. 339-379) par une carte unique de `FigureTile`, sur le modèle d'Opérations
- Modèle : `frontend/src/features/transactions/ui/operations-balances.tsx`, `frontend/src/components/ui/figure-tile.tsx`
- Tests : `frontend/src/features/budgets/ui/budgets-screen.test.tsx` (à adapter si besoin)

## Ce qui change dans l'existant
Aucune règle. La description de l'écran dans `docs/budgets.md` (« quatre cartes », grille 1/2/4 colonnes, l. 61-62) devra être mise à jour par le documentaliste.

## Hypothèses
- Le libellé du code est `unallocated` (« Non alloué » dans le besoin, « Non réparti » dans la doc) : on ne touche pas au texte.
- Vérification réelle : écran à voir lancé (Playwright) en mobile et bureau.
