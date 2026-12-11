# Besoin

Un autre ajustement de style. Dans le header contenant le bouton d'aide et le sélecteur de periode, l'écart entre les 2 n'est pas le même entre les écrans aujourd'hui et opérations

## Cadrage (orchestrateur, reco appliquée)

- Aujourd'hui (`app/[locale]/(dashboard)/page.tsx:74`) : `gap-4` entre bouton d'aide et sélecteur. Opérations (`transactions/page.tsx:74`) : `gap-2`.
- Référence : Aujourd'hui (`gap-4`), comme au cycle soldes-style-uniforme.
- Autres écrans : aucun autre n'a bouton d'aide + sélecteur de période (Budgets a le sélecteur seul, Comptes l'aide seule).
- Mode express : purement visuel.
