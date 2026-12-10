# Style uniforme des tuiles « libellé + chiffre »

## Le problème
Sur Aujourd'hui et Opérations, les soldes prévu et en cours n'ont pas le même style (taille, chiffres alignés, retour à la ligne). Deux autres zones (tiroir d'une étiquette, détail d'un jour du calendrier) divergent aussi. L'interface paraît incohérente.

## Critères d'acceptation
- [ ] CA1 — Étant donné les tuiles « libellé + montant/chiffre » d'Aujourd'hui, d'Opérations, du tiroir d'une étiquette et du détail d'un jour du calendrier, quand on les affiche (mobile et bureau), alors elles ont le même style, fourni par un composant commun : libellé `text-sm font-medium text-muted-foreground`, montant `font-black tracking-tight tabular-nums whitespace-nowrap`, `text-2xl` sur mobile et `text-lg` sur bureau. Les `data-testid` existants sont conservés.

## Retour arrière
Revert du commit et nouvelle livraison front ; pas de migration ni de données.

## Fichiers concernés
- À modifier : `frontend/src/features/reporting/ui/dashboard-stats.tsx` — référence du style, passe sur le composant commun
- À modifier : `frontend/src/features/transactions/ui/operations-balances.tsx` — aligné sur la référence
- À modifier : `frontend/src/features/tags/ui/tag-detail-drawer.tsx` — tuiles alignées
- À modifier : `frontend/src/features/reporting/ui/calendar/calendar-day-detail.tsx` — tuiles alignées
- À créer : composant commun dans `frontend/src/components/ui/` (aucun existant trouvé)
- Tests : `frontend/src/features/reporting/ui/dashboard-stats.test.tsx`, `frontend/src/features/transactions/ui/operations-balances.test.tsx` (à adapter si besoin ; pas de test pour les deux autres fichiers)

## Hors périmètre
Chiffre principal (prévu) d'Aujourd'hui, solde final de la projection, solde initial des comptes.

## Hypothèses
- Purement visuel : aucune règle métier ni calcul ne change. Aucune partie sensible, aucune règle de `docs/` modifiée.
