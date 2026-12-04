# Soldes en banque et à venir en tête de l'accueil mobile

## Le problème
Sur mobile (< `lg`), l'écran Aujourd'hui met le prévu de fin de période en chiffre principal. Lucas ne s'en sert pas sur mobile : il veut voir En banque et À venir. Aujourd'hui ils sont masqués (`max-lg:hidden`, `dashboard-stats.tsx:65`) : En banque est enfoui dans la composition, À venir est dans Opérations.

## Critères d'acceptation
- [ ] CA1 — Étant donné une période active, sur mobile, quand l'écran Aujourd'hui s'ouvre, alors « En banque » et « À venir » s'affichent en tête du hero, côte à côte, en gros caractères, avec les montants `realBankBalance` et `upcomingBalance` de la réponse stats.
- [ ] CA2 — Étant donné une période active, sur mobile, alors le prévu de fin de période (`forecastBalance`, titre « Prévu le {fin} » ou « Prévu en fin de période ») reste affiché, sous En banque et À venir, en caractères plus petits qu'eux.
- [ ] CA3 — Étant donné une période active, sur mobile, alors « Jour X sur Y » et la composition du prévu (dont En banque et le volet « Budget restant ») restent comme avant.
- [ ] CA4 — Étant donné un solde négatif, alors le montant s'écrit avec « - » et en orange d'alerte, comme les autres soldes (règle de couleur de `docs/reporting.md`).
- [ ] CA5 — Étant donné un écran mobile (390 px de large), quand l'écran Aujourd'hui s'ouvre, alors En banque et À venir sont visibles sans défiler ni changer d'onglet.
- [ ] CA6 — Étant donné le bureau (≥ `lg`), alors le hero est identique à aujourd'hui (prévu en chiffre principal, En banque et À venir en petit à droite).
- [ ] CA7 — Étant donné une période clôturée (bureau et mobile), alors le hero est identique à aujourd'hui (chiffre principal = solde en banque, pas de À venir ni de composition).

## Règle critique
Les montants affichés sont ceux de la réponse stats, sans aucun calcul côté front, et chaque libellé garde son montant : « En banque » = `realBankBalance`, « À venir » = `upcomingBalance`, prévu = `forecastBalance`. Test écrit avant le code : sur mobile, avec des stats aux trois montants différents, chaque libellé porte le bon montant, et le prévu est plus petit que les deux soldes.

## Mesure d'impact
- Indicateur qui doit bouger : En banque et À venir lisibles à l'ouverture de l'accueil mobile, sans défilement ni changement d'onglet.
- Équipe qui en profite : Performance (consultation plus rapide).
- Comment on le mesure : vérification réelle, front lancé en local, capture Playwright à 390 px montrant les deux montants dans la zone visible sans défiler (CA5). Pas de suite e2e mobile committée. Aucun log ajouté.

## Exploitation
- Ce qu'on doit pouvoir voir en prod : rien de nouveau (affichage seul).
- Retour arrière : revert du commit.
- Feature flag : non (affichage seul, aucune donnée touchée).

## Parties sensibles
Aucune. Pas de calcul nouveau : les trois montants viennent déjà de la réponse stats.

## Ce qui change dans l'existant
Change la règle « Accueil sur mobile » de `docs/reporting.md` (l.114) : les petits soldes En banque et À venir ne sont plus masqués sur mobile pour une période active, et le prévu n'y est plus le chiffre principal. Change la ligne « titre du prévu » (l.127) : « Prévu le {fin} » reste affiché sur mobile mais en secondaire. Le solde à venir reste aussi en tête d'Opérations (`operations-balances.tsx`), inchangé. Le test `dashboard-stats.test.tsx` (l.195-197 : En banque et À venir masqués sous `lg`, prévu non masqué) doit être mis à jour.

Chemins d'exposition des soldes : hero Aujourd'hui bureau (inchangé), hero mobile (CA1), hero période clôturée (CA7, inchangé), composition (inchangée, CA3), tête d'Opérations (inchangée, hors périmètre).

## Fichiers concernés
- À modifier : `frontend/src/features/reporting/ui/dashboard-stats.tsx` — `BalanceBar` : bloc En banque / À venir en tête sur mobile, prévu secondaire, période active seulement
- À modifier : `frontend/src/features/reporting/ui/dashboard-stats.test.tsx` — tests mobile (CA1 à CA4), bureau et clôturée inchangés (CA6, CA7), mise à jour des l.195-197
- À modifier : `docs/reporting.md` — règles l.114 et l.127 (documentaliste)
- Lecture seule : `frontend/src/features/reporting/ui/forecast-composition.tsx` (inchangé)

## Hors périmètre
- Back, calculs, réponse stats.
- Bureau, période clôturée.
- Composition du prévu, tête d'Opérations.
- Retrait de « À venir » d'Opérations.

## Hypothèses
- Il n'existe pas d'e2e mobile : `playwright.config.ts` n'a que le projet `chromium` desktop, et aucun `e2e/*.spec.ts` ne fixe de viewport. Le « e2e mobile existant » n'existe donc pas ; il faut en créer un.
- Les e2e visent la recette par défaut (`RECETTE_FRONT_URL`) ; la mémoire de Lucas dit la recette supprimée le 2026-11-25. L'e2e ne tourne que sur un front local (`E2E_BASE_URL`), à vérifier. Sinon CA5 se vérifie par rendu réel à 390 px, et on le dit.
- « En gros » = au moins la taille du chiffre principal actuel (`text-3xl`) n'est pas exigée ; seul compte que les soldes soient plus grands que le prévu.
- Les identifiants `balance-bank` et `balance-upcoming` existent déjà côté bureau : la version mobile ne doit pas créer de doublon ambigu dans les tests.

## Points ouverts
- Tranché par Lucas : pas de suite e2e mobile ni de changement de `playwright.config.ts` ; CA5 vérifié en réel (front local, capture Playwright 390 px), sinon « tests seulement ».
