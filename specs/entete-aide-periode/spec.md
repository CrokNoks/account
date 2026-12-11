# Écart uniforme entre aide et sélecteur de période

## Le problème
Dans l'en-tête des écrans Aujourd'hui et Opérations, l'écart entre le bouton d'aide et le sélecteur de période diffère (`gap-4` contre `gap-2`). L'interface paraît incohérente.

## Critères d'acceptation
- [ ] CA1 — Étant donné les écrans Aujourd'hui et Opérations, quand on regarde l'en-tête, alors l'écart entre le bouton d'aide et le sélecteur de période est identique, celui d'Aujourd'hui (`gap-4`).

## Retour arrière
Revert du commit et nouvelle livraison ; ni migration ni donnée.

## Fichiers concernés
- À modifier : `frontend/src/app/[locale]/(dashboard)/transactions/page.tsx:74` — `gap-2` devient `gap-4` sur le conteneur aide + sélecteur
- Référence (inchangé) : `frontend/src/app/[locale]/(dashboard)/page.tsx:74`
