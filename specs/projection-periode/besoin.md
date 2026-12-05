# Besoin — projection-periode

Nouvelle page « Projection » (période ouverte seulement) : courbe du solde jour par jour jusqu'à la fin de période + chiffre final projeté.

Calcul par catégorie : réel d'aujourd'hui + ce que la période fermée précédente a fait après le même jour (J+n compté depuis le début de période). Revenus : même règle que les dépenses. Départ de la courbe : solde À venir d'aujourd'hui. Si la période précédente est plus courte, la courbe s'arrête à sa durée.

Factures pending de la période ouverte : une pending non issue d'une récurrente (ex. Leclerc drive) est comptée comme du réel ; une pending issue d'une récurrente (metadata.recurringId) déjà présente dans la période précédente est exclue (le rejeu la compte déjà) ; une récurrente absente de la période précédente est comptée. Double comptage possible des pending non récurrentes futures avec le rejeu : accepté tel quel par Lucas.

Graphique : réel en trait continu jusqu'à aujourd'hui ; projection en pointillé de la même couleur ; courbe de la période précédente en pointillé d'une autre couleur, pour comparer (hypothèse : alignée sur J+n, avec ses vrais soldes).

Mesure : rejeu sur les périodes passées — écart projection vs solde réel de fin de période, comparé à l'écart du prévu actuel.

Partie sensible : le calcul de la projection (argent) → conception validée par Lucas avant le code.

## Réponses de Lucas
1. Récurrente arrêtée depuis la période précédente (abonnement résilié) : rejouée quand même (simple).
2. Pas de période fermée précédente : message « Pas encore de période précédente pour projeter », pas de courbe.
3. Impact attendu : les dépenses par période baissent ou restent stables une fois la page en service (comparer les dépenses des périodes après mise en service à celles d'avant). Le rejeu sur l'historique (écart projection vs réel, comparé au prévu) reste un contrôle de justesse du calcul.

Mode : complet (argent + nouveau calcul, partie sensible).
4. Une période a toujours une date de fin (règle métier, Lucas). La base l'autorise vide (`end_date` nullable) : si elle manque, pas de projection (message), aucune fin inventée.
5. Petit cas validé : aujourd'hui au-delà de la durée de la précédente → courbe réelle seule, chiffre final = À venir d'aujourd'hui.
