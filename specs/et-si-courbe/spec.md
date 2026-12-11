# Courbe « Et si » : solde À venir jour par jour (cycle 3)

Cycle 3 de `specs/simulation-et-si/plan.md`. Reprend CA3, CA4, CA5, CA8 et la règle critique (a)(b) de `specs/simulation-et-si/spec-globale.md`. Le chaînage vers la période suivante (CA6, (c)) est le cycle 4 : hors périmètre.

## Le problème
Dans l'espace « Et si » (v4.22.0), Lucas voit le prévu de fin simulé mais pas comment le solde évolue jour après jour avec ses budgets simulés, ni son point bas.

## Critères d'acceptation
- [ ] CA1 — Étant donné la période active avec une fin et une période fermée avant elle, quand Lucas ouvre l'espace, alors une courbe du solde « À venir » s'affiche, jour par jour du début à la fin de la période : le réel jusqu'à aujourd'hui (le même que celui de la page Projection), puis la suite avec les budgets enregistrés. Dès qu'un budget est simulé, la courbe simulée s'affiche en plus, à côté de celle des budgets enregistrés.
- [ ] CA2 — Le budget restant de chaque catégorie (dépenses, épargne, virements sortants) et le revenu attendu (revenus, virements entrants) sont répartis sur les jours restants au rythme de la période précédente : un jour pèse ce que la précédente a dépensé (ou reçu) dans cette catégorie le même jour de période.
- [ ] CA3 — Étant donné aucun budget modifié, alors la courbe simulée est identique à celle des budgets enregistrés (ou n'est pas affichée en double) et son dernier point égale le prévu de fin enregistré (`forecastBalance` des stats), au centime.
- [ ] CA4 — Étant donné des budgets simulés, alors le dernier point de la courbe simulée égale le prévu de fin simulé (celui de `forecast-simulation`), au centime.
- [ ] CA5 — Le point bas (solde et jour) de la courbe simulée est affiché, comparé à celui des budgets enregistrés (écart de solde, et jour si différent), calculé d'aujourd'hui à la fin de la période.
- [ ] CA6 — Les factures `pending` et les transactions datées après aujourd'hui, déjà saisies, sont placées à leur date sur la courbe et consomment le budget restant de leur catégorie (comme dans le prévu) ; les récurrentes non encore saisies ne sont pas ajoutées.
- [ ] CA7 — Étant donné une période active sans fin, ou sans période fermée avant elle (ou dont la précédente n'a pas de fin), alors le prévu enregistré et le prévu simulé restent affichés, la courbe est remplacée par un message qui dit pourquoi (« sans date de fin » / « pas de période fermée avant »).
- [ ] CA8 — La courbe se lit et se manie sur téléphone (largeur écran, point bas lisible sans survol), en français et en anglais ; elle est en lecture seule : aucune écriture n'est ajoutée.

## Règle critique
**La courbe tombe juste sur le prévu.** Pour toute simulation : (a) le dernier point de la courbe = le prévu de fin correspondant (enregistré ou simulé), au centime ; (b) pour chaque catégorie, la somme des montants répartis sur les jours = son budget restant (ou revenu attendu), au centime : le reliquat d'arrondi va au dernier jour, jamais de flottant ; (c) mêmes entrées, mêmes budgets = même courbe. Testée avant le code, fonction pure, calculée à la main (dont : rythme passé nul sur la catégorie, un seul jour restant, budget non divisible par les poids, catégorie déjà dépassée donc rien à répartir).

## Retour arrière
Revert du commit ; aucune migration, aucune donnée à défaire (lecture seule).

## Parties sensibles
- Répartition du budget restant au rythme passé et courbe jour par jour : algorithme et calcul qui touche l'argent (pondération, arrondi, reliquat, ancrage sur le prévu). Conception à valider par Lucas avant le code (`conception.md`), puis le code avant le commit.
- Le reste (écran, graphique, route de lecture) n'est pas sensible.

## Ce qui change dans l'existant
- Aucune règle de `docs/` modifiée. Ajoute une règle (« Courbe Et si », `docs/reporting.md` et `docs/budgets.md`) et un second sens à « Point bas » : celui de la courbe Et si (d'aujourd'hui à la fin de période), distinct du point bas de la trésorerie prévue. À documenter ensuite.
- Réutilise sans le changer : la règle du prévu (`computePeriodForecast`), la période précédente de la Projection (période **fermée** la plus proche avant, `get-period-projection.use-case.ts:166-173`), la fenêtre de période (`period-window.ts`), le réel À venir de la Projection (`period-projection.ts:116-123`).
- Modification mineure de lecture, sans changement de calcul : `computePeriodForecast` expose aussi le revenu attendu **par catégorie** (aujourd'hui seul le total `expectedIncome` et le reste des dépenses `remainingByCategory` sont rendus, `period-forecast.ts:51-59`), pour ne pas dupliquer l'aiguillage revenu / dépense / virement.

## Chemins d'exposition
Pas de règle de visibilité nouvelle. Un seul chemin : la nouvelle route de lecture, sous `SupabaseAuthGuard` posé sur le contrôleur (`reporting.controller.ts:382`) ; l'accès au compte suit la base (RLS), comme `forecast-simulation` (l. 486) : un compte partagé en lecture peut simuler, un autre utilisateur ou un anonyme n'obtient rien (401 / compte introuvable). Les autres écrans (Budgets, Projection, stats) ne changent pas.

## Fichiers concernés
Vérifiés par Glob : aucun des fichiers « Créer » n'existe.
- Modifier : `functions/src/reporting/domain/period-forecast.ts` — expose `expectedByCategory` (Σ = `expectedIncome`) ; test dans `period-forecast.spec.ts`
- Créer : `functions/src/reporting/domain/what-if-curve.ts` + `what-if-curve.spec.ts` — répartition au rythme passé, courbe, point bas (fonction pure, `bigint`, < 150 lignes)
- Créer : `functions/src/reporting/application/simulate-what-if-curve.use-case.ts` + `.spec.ts` — lit période active, précédente, transactions, budgets enregistrés ; statuts `ok` / `no_end_date` / `no_previous` (comme la Projection)
- Modifier : `functions/src/reporting/infrastructure/reporting.controller.ts` (route `POST periods/:periodId/reporting/what-if-curve` à côté de la l. 486, DTO) ; `functions/src/reporting/reporting.module.ts` (enregistrer le cas d'usage)
- Aucun dépôt nouveau ni méthode de dépôt : `functions/test/e2e-app.ts` inchangé. Pas de migration (le projet gère le schéma par `supabase/migrations/`, aucune table ici).
- Front, créer : `frontend/src/features/budgets/api/use-what-if-curve.ts` ; `frontend/src/features/budgets/ui/what-if-curve.tsx` (graphique recharts, même style que `frontend/src/features/reporting/ui/projection-screen.tsx`, `formatAxisTick` réutilisé) + test
- Front, modifier : `frontend/src/features/budgets/ui/what-if-screen.tsx` (+ `what-if-screen.test.tsx`), `frontend/messages/fr.json`, `frontend/messages/en.json`
- Créer : `http/et-si-courbe.http` — vérification réelle (légitime, lecteur en lecture seule, autre utilisateur, anonyme ; période sans fin, sans précédente)
- Découpage conseillé : (1) fonction pure + tests (règle critique), (2) cas d'usage + route + `.http`, (3) écran.

## Hors périmètre
- Période suivante simulée, chaînage des soldes (cycle 4).
- Courbe par catégorie, détail par jour, récurrentes ajoutées à la courbe, autre période que l'active, plusieurs scénarios.
- Modifier la page Projection, la trésorerie prévue, l'écran Budgets.

## Hypothèses
Non confirmées par Lucas (tranchées en « full auto », à valider avec la conception) :
1. **Ancrage sur le prévu.** Le prévu s'écrit : départ complet + toutes les transactions de la fenêtre + revenus attendus + budget restant (≤ 0) (`period-forecast.ts:193-198`, par catégorie `retenu = réel + reste`). La courbe part donc du réel À venir d'aujourd'hui, et la suite = tout ce qui sépare ce chiffre du prévu, posé jour par jour : (i) transactions connues non encore comptées dans À venir (pending, datées après aujourd'hui, pending d'avant le début de la période) à leur date ; (ii) budget restant et revenus attendus répartis au rythme passé. Le dernier point égale le prévu par construction, sans ajustement final.
2. **Rythme passé** = la précédente fermée de la Projection (`findPrevious`). Poids d'une catégorie le jour j = ce que la précédente y a dépensé (sorties) ou reçu (entrées), toutes transactions de sa fenêtre, `pending` comprises, au même numéro de jour depuis son début ; seuls les jours à venir (après aujourd'hui, jusqu'à la fin de la période simulée) comptent. Les jours au-delà de la durée de la précédente pèsent 0.
3. **Catégorie sans dépense passée** sur ces jours (poids total 0, ou catégorie absente de la précédente) : répartie à égalité sur les jours restants, reliquat au dernier jour.
4. **Arrondi** : part du jour = ⌊reste × poids ÷ somme des poids⌋ sur valeurs absolues en centimes entiers ; le reliquat va au **dernier jour** de la période, y compris si ce jour a un poids nul.
5. **Revenus attendus** : même répartition, avec les entrées de la précédente comme poids.
6. **Récurrentes** non saisies : non ajoutées (le prévu ne les compte pas ; les ajouter casserait le dernier point). Les `pending` et transactions futures saisies : à leur date, bornée à [lendemain d'aujourd'hui, dernier jour] (comme `period-projection.ts:210`) ; la prochaine paie, hors fenêtre, n'y est pas (`period-window.ts:48-61`).
7. **Aujourd'hui** : le réel est celui du jour inclus (« réel jusqu'à aujourd'hui »), la suite commence le lendemain. Si aujourd'hui est déjà au-delà de la fin (période active en retard), il ne reste aucun jour : tout le reste est posé sur le jour d'aujourd'hui et la courbe s'arrête là.
8. **Point bas** : minimum des soldes de fin de journée d'aujourd'hui (compris) à la fin ; à égalité, le jour le plus tôt. Comparé à celui de la courbe enregistrée, calculée par la même fonction avec les budgets enregistrés.
9. **Statuts** : calqués sur la Projection (`get-period-projection.use-case.ts:99-102`) : active sans fin ou précédente sans fin → « sans date de fin » ; pas de période fermée avant → « pas de période fermée avant » ; le prévu reste affiché (déjà chargé par les stats et la simulation existantes, non modifiées).
10. **Droit** : lecture seule suffit, comme `forecast-simulation`. La courbe simulée n'est demandée que quand la simulation est valide (même condition que le prévu simulé).
11. **Catégorie déjà dépassée** (rien à répartir) ou transfert dont le budget est ignoré : contribution nulle ; un budget saisi sur une catégorie sans dépense passée suit l'hypothèse 3.
12. **Écart connu** : une transaction dont la catégorie n'est plus dans la liste du compte n'est pas comptée dans le prévu (`period-forecast.ts`, « catégorie absente ») : la courbe prend le prévu pour référence, donc l'ignore aussi.

## Points ouverts
- Rythme de la période suivante : cycle 4 (la précédente fermée est la même, voir `spec-globale.md`).
- Le point bas affiché (aujourd'hui → fin) diffère de celui de la trésorerie prévue (récurrentes seules) : les deux chiffres peuvent ne pas concorder ; le libellé doit le dire (« avec vos budgets »). Lucas confirme ou non avec la conception.
