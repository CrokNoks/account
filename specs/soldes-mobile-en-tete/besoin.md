# Besoin

Dans le mobile, il manquait 2 informations dans la partie haute, à savoir le montant actuel en banque et le montant à venir en banque. C'est ces 2-là qui sont les plus importants, même pas le prévu à la fin de la période. Sur mobile, je m'en fous un peu. C'est vraiment le banque et le à venir en banque qui importe.

## Constat (code)
- `frontend/src/features/reporting/ui/dashboard-stats.tsx` (BalanceBar) : En banque et À venir sont masqués sous `lg` (`max-lg:hidden`) ; sur mobile, le chiffre principal est le prévu de fin de période, En banque n'apparaît que dans la composition, À venir en tête d'Opérations.

## Réponses de Lucas (cadrage)
- Prévu de fin de période sur mobile : reste visible mais secondaire, plus petit, sous En banque et À venir (qui passent en gros, côte à côte, en tête). Composition inchangée.
- Période clôturée : comportement inchangé (chiffre principal = solde en banque), le changement ne concerne que la période active.
- Impact attendu : sur mobile, En banque et À venir lisibles à l'ouverture sans scroller ni changer d'onglet — mesuré par un test e2e mobile (les deux montants visibles au-dessus de la ligne de flottaison).
