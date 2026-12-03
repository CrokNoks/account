# Dépassements : une lecture au lieu d'une par période

## Le problème
La liste des dépassements et le graphique d'une catégorie lisent les budgets et les transactions une fois par période fermée (2N lectures, en séquence). Plus le compte a de périodes, plus l'onglet Dépassements est lent. Le résultat affiché ne doit pas changer.

## Critères d'acceptation
- [ ] CA1 — Étant donné un compte aux périodes fermées variées (contiguës, qui partagent un jour de borne, séparées par un trou, une sans date de fin, avec `pending`, avec catégories sans budget), quand on calcule la liste, alors le résultat est identique à celui de l'ancien calcul (copié dans le test de référence).
- [ ] CA2 — Même jeu, quand on calcule le graphique d'une catégorie, alors les points (`budget`, `real`, `overrun`) sont identiques à l'ancien calcul.
- [ ] CA3 — Quel que soit le nombre de périodes fermées (1, 12, 40), la liste et le graphique font au total 2 lectures : budgets de toutes les périodes, transactions de la plage couvrant les périodes. 0 période fermée = 0 lecture, comme avant.
- [ ] CA4 — Une transaction datée entre deux périodes n'entre dans aucune ; un jour de borne partagé par deux périodes compte dans les deux (bornes incluses, comme avant).
- [ ] CA5 — Une période fermée sans date de fin garde son comportement actuel : toutes les transactions à partir de son début, même postérieures à d'autres périodes (voir Points ouverts).
- [ ] CA6 — Un compte de plus de 1000 budgets cumulés (ex. 30 périodes × 40 catégories) donne le même résultat : la lecture groupée des budgets n'est pas tronquée.
- [ ] CA7 — Les erreurs de contrôle (période inconnue ou d'un autre compte, période active, début après fin, catégorie inconnue ou de type non suivi) sortent dans le même ordre qu'avant, avant toute lecture de budgets ou de transactions.
- [ ] CA8 — Mesure réelle sur un compte à 12 périodes fermées : temps de réponse de la liste et du graphique, avant/après, médiane de plusieurs appels.

## Règle critique
Une transaction n'est comptée dans une période que si sa date est dans `[début, fin]` bornes incluses (date seule, sans heure), sans fin = pas de borne haute, jamais par `period_id`. La répartition en mémoire doit donner, période par période, exactement l'ensemble que donnait la lecture filtrée par dates. Test de référence écrit avant le code : ancien calcul copié vs nouveau, jeu de CA1.

## Mesure d'impact
- Indicateur qui doit bouger : temps de réponse de `GET /reporting/overruns` et `GET /reporting/overruns-chart` (compte à 12 périodes fermées, médiane).
- Équipe qui en profite : Performance.
- Comment on le mesure : chronométrage réel avant/après sur l'application lancée (valeurs notées dans le compte rendu du cycle). Pas de nouveau journal (décision de Lucas).

## Exploitation
- Journaux inchangés (`overruns_report_built`, `overruns_chart_built`).
- Retour arrière : revert du commit.
- Feature flag : non (résultat identique, vérifié par le test de référence).

## Parties sensibles
- Calcul de dépassement : répartition des transactions par période et budgets par période (calcul métier). Conception à valider par Lucas avant le code, code avant commit.

## Ce qui change dans l'existant
Aucune règle de `docs/reporting.md` ne change. À mettre à jour par le documentaliste : le chargement par période décrit autour de `application/period-overruns.ts`.

## Fichiers concernés
Exposition de la règle : seuls `GET /reporting/overruns` (liste) et `GET /reporting/overruns-chart` (graphique) appellent `loadPeriodOverruns` ; les deux sont couverts (CA1, CA2). Le détail de budget, Aujourd'hui et la répartition ont leur propre lecture : hors périmètre.
- À modifier : `functions/src/reporting/application/period-overruns.ts` — chargement groupé (2 lectures) puis répartition par période, fonction pure `computeOverrunsForPeriod` réutilisée
- À modifier : `functions/src/reporting/application/get-overruns-by-period.use-case.ts` — remplace la boucle de lectures (l.50)
- À modifier : `functions/src/reporting/application/get-category-overruns-chart.use-case.ts` — idem (l.84)
- À modifier : `functions/src/budgets/domain/budget.repository.interface.ts` — lecture des budgets de plusieurs périodes (absente aujourd'hui, seul `findAllByPeriod` existe)
- À modifier : `functions/src/budgets/infrastructure/supabase-budget.repository.ts` — implémentation, sans troncature à 1000 lignes
- Tests : `functions/src/reporting/application/overruns.use-cases.spec.ts` (test de référence, nombre de lectures, ordre des erreurs) ; `functions/src/budgets/infrastructure/supabase-budget.repository.spec.ts` (nouvelle lecture)
- Orchestrateur : `functions/test/e2e-app.ts` — le mock est un Proxy qui crée chaque méthode à la demande (l.40-47) : la nouvelle méthode est probablement couverte sans modification. À confirmer par `test:e2e` ; les e2e actuels ne couvrent que 400/404 (`docs/reporting.md`). Si un test e2e lit des périodes fermées, y ajouter la valeur par défaut de la nouvelle méthode.
- Schéma : aucune migration (lecture seule).
- Vérification complète : tsc, build, jest, test:e2e, test:sql.

## Hors périmètre
- Période active, « À traiter », répartition du budget (autres lectures).
- Index ou requête SQL d'agrégation côté base.
- Nouveau journal de mesure.

## Hypothèses
- Les budgets sont lus par périodes (`period_id` dans l'ensemble des périodes fermées concernées) ; le port expose le `periodId` de chaque budget (déjà dans `BudgetInstance`).
- La lecture des transactions couvre `[plus petit début, plus grande fin]` ; si une période n'a pas de fin, pas de borne haute (équivalent de `endDate: undefined`, `period-overruns.ts:26`).
- « 2 lectures » compte les appels au port ; la pagination interne du dépôt (1000 lignes, déjà en place pour les transactions : `supabase-transaction.repository.ts:212-224`) n'est pas comptée.
- Ordre des erreurs de lecture : budgets et transactions restent lancés ensemble, une seule erreur remontée comme avant.

## Points ouverts
- Période fermée sans date de fin : le code actuel lui attribue toutes les transactions à partir de son début (aucune borne haute). `docs/reporting.md` l'annonce « bornée à sa fin ». Le cas est-il possible en données réelles ? Par défaut, on garde le comportement actuel (CA5) ; Lucas tranche si ce comportement est voulu ou un défaut à traiter séparément.

## Décision de Lucas (validation de la spec)

CA5 : comportement actuel conservé pour une période fermée sans date de fin (aucun cas en prod : 0/38, mesuré le 2026-12-03 en lecture seule). Zone d'ombre à documenter (`docs/reporting.md` dit « bornée à sa fin »). Confirmé par Lucas.
CA4 : un jour de borne partagé par deux périodes est impossible en base (contrainte `periods_no_overlap`, bornes incluses) ; le test reste pour figer le comportement.
