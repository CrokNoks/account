# Besoin

Je viens de remarquer que sur les écrans aujourd'hui et transactions la zone avec les soldes prévu et en cours n'ont pas les même styles. Uniformise moi ca. Et si tu trouve d'autre zones tu peux les inclure.

## Cadrage (orchestrateur, reco appliquée)

- Référence : le style des soldes d'Aujourd'hui (`dashboard-stats.tsx`) — libellé `text-sm font-medium text-muted-foreground`, montant `font-black tracking-tight tabular-nums whitespace-nowrap`, `text-2xl` sur mobile, `text-lg` sur bureau.
- Écart : Opérations (`operations-balances.tsx`) affiche `text-xl` sur mobile, sans `tabular-nums` ni `nowrap`, en flex-wrap.
- Autres zones « libellé + chiffre » au style divergent, incluses : tuiles du tiroir d'une étiquette (`tag-detail-drawer.tsx`) et du détail d'un jour du calendrier (`calendar-day-detail.tsx`).
- Hors périmètre : le chiffre principal (prévu) d'Aujourd'hui, le solde final de la projection et le solde initial des comptes (mises en page différentes, rôle de chiffre principal).
- Mode express : purement visuel, aucune règle métier, aucun calcul.
