# Saisie vocale d'une dépense

## Le problème
Lucas note ses dépenses après coup, au relevé. Depuis Android, il veut dicter « 23,40 Carrefour » en quelques secondes pour ne pas oublier l'achat. Sans règle de doublon, l'import bancaire recrée ensuite la même dépense.

## Critères d'acceptation
- [ ] CA1 — Étant donné la PWA installée sur Android, quand Lucas appuie longuement sur l'icône, alors un raccourci « Dépense vocale » ouvre la page de saisie vocale. Cette page lance la dictée en français. Si le navigateur n'a pas de reconnaissance vocale, ou si le micro est refusé, la même page propose de taper la phrase.
- [ ] CA2 — Étant donné une phrase dictée ou tapée avec un seul montant lisible, quand elle est analysée, alors un récapitulatif affiche montant, libellé, catégorie proposée et compte. Chaque valeur est modifiable avant de confirmer. Rien n'est créé avant la confirmation.
- [ ] CA3 — Étant donné les phrases « 23,40 », « 23.40 », « 23 euros 40 », « 23 € » et « 1 200 » (avec libellé), quand elles sont analysées, alors les montants lus sont 2340, 2340, 2340, 2300 et 120000 centimes. Le libellé est le reste de la phrase.
- [ ] CA4 — Étant donné une phrase sans nombre ou avec plusieurs nombres pouvant être le montant, quand elle est analysée, alors la saisie est refusée avec un message explicite et rien n'est proposé. Aucun montant n'est deviné.
- [ ] CA5 — Étant donné une phrase qui cite le nom d'un compte de l'utilisateur, quand elle est analysée, alors ce compte est proposé. Sans compte cité, c'est le compte actif mémorisé par le navigateur. S'il n'y en a pas non plus, l'utilisateur doit choisir un compte avant de confirmer.
- [ ] CA6 — Étant donné un compte cité qui n'appartient pas à l'utilisateur ou qui ne lui est pas partagé en écriture, quand il confirme, alors la création est refusée et rien n'est écrit.
- [ ] CA7 — Étant donné une saisie confirmée, quand la transaction est créée, alors c'est une dépense (montant négatif), datée du jour, non rapprochée et non `pending`, avec la catégorie confirmée.
- [ ] CA8 — Étant donné une transaction créée par saisie vocale et non rapprochée, quand le relevé importé contient une ligne de même montant datée de 0 à 3 jours d'écart, alors cette ligne est « Déjà présente » (décochée), même si le libellé diffère. Chaque saisie vocale n'écarte qu'une ligne du relevé.

## Règle critique
Le montant est lu en centimes entiers, sans flottant, ou la saisie est refusée. Un montant faux est une dépense fausse dans les soldes. Test écrit avant le code : les cas de CA3 et de CA4, plus « un seul nombre = montant, sinon refus ».

## Mesure d'impact
- Indicateur qui doit bouger : part des dépenses du relevé importé déjà saisies à la voix avant l'import. Un second indicateur suit le délai entre l'achat et la saisie.
- Équipe qui en profite : Performance (moins de temps passé à rattraper les dépenses au relevé).
- Comment on le mesure : log `voice_entry` à chaque analyse et chaque création, avec résultat succès ou refus et motif du refus. Il ne contient ni montant ni libellé. À l'import, comptage des lignes rendues « Déjà présente » grâce à une saisie vocale, ajouté au comptage d'import existant (`importStats`, `docs/transactions.md` l.41). Le délai achat→saisie se déduit de la date de création et de celle de la ligne importée correspondante.

## Exploitation
- À voir en prod : logs `voice_entry` (succès/refus par motif), nombre de lignes reconnues à l'import.
- Retour arrière : revert des commits ; les transactions déjà créées restent des transactions ordinaires. Le marqueur qui les identifie est inoffensif s'il n'est plus lu.
- Feature flag : non. Le raccourci et la page sont additifs. La règle d'import ne touche que les saisies vocales, qui n'existent qu'après livraison.

## Parties sensibles
- Analyse du montant à partir d'une phrase libre : calcul qui touche l'argent.
- Règle de doublon à l'import : algorithme qui décide d'écarter des lignes du relevé. Une erreur masque une vraie dépense ou recrée un doublon.

## Ce qui change dans l'existant
- Modifie `docs/transactions.md` l.32-34 : une ligne du relevé devient aussi « Déjà présente » face à une saisie vocale non rapprochée, de même montant, de 0 à 3 jours d'écart, sans condition sur le libellé. Le comptage des occurrences s'applique (une transaction n'écarte qu'une ligne) et les `pending` restent ignorées. Cela touche aussi le comptage de l'import (l.41) et la ligne proche (l.35) : une ligne proche ne peut plus l'être face à une saisie vocale déjà prise.
- Ajoute une route d'analyse de phrase : aucune règle existante modifiée. La création passe par `POST /:accountId/transactions` (l.27, 64) sans changement de règle.
- Précision tirée du code : cette route de création ne vérifie pas l'accès au compte, c'est la base (RLS) qui refuse (`docs/transactions.md`, « Ce qu'on peut faire »). CA6 doit donc être tenu explicitement pour le compte cité.

## Fichiers concernés
Vérifiés par Glob/Grep. Aucun code existant de reconnaissance vocale ; seul `create-transaction-drawer.tsx` contient « voice » (à vérifier par le développeur, probablement sans lien).
- À modifier : `frontend/public/manifest.json` — champ `shortcuts` (absent aujourd'hui).
- À modifier : `frontend/src/features/transactions/model/import-duplicates.ts` — règle « Déjà présente » pour les saisies vocales ; test dans `import-duplicates.test.ts`.
- À modifier : `frontend/src/app/[locale]/(dashboard)/transactions/import/page.tsx` — comptage des lignes reconnues grâce à une saisie vocale (`importStats`) ; tests dans `page.test.tsx` du même dossier.
- À modifier : `functions/src/transactions/infrastructure/transactions.controller.ts` — route d'analyse (déclarée avant `:id`, voir « Ordre des routes » dans `docs/transactions.md`) ; DTO dans `infrastructure/dto/`.
- À modifier : `functions/src/transactions/transactions.module.ts` — branchement du nouveau cas d'usage.
- À créer : le cas d'usage d'analyse de phrase et sa spec dans `functions/src/transactions/application/`. Il réutilise `predict-category.use-case.ts`.
- À créer : la page de saisie vocale dans `frontend/src/app/[locale]/(dashboard)/` (dossier à nommer par le développeur) et ses textes dans `frontend/messages/{fr,en}.json`. Elle lit `frontend/src/features/accounts/model/use-account-store.ts` (`activeAccountId`).
- À modifier ou créer selon la technique choisie : l'identification d'une saisie vocale, le contrat d'import (`dto/bulk-transactions.dto.ts`, `ImportStatsDto`) et `functions/test/transactions.e2e-spec.ts`.
- Schéma : migrations dans `supabase/migrations/` si le marqueur est une colonne ou un champ stocké (le projet a un dossier de migrations).
- Scénario réel à écrire : `functions/http/saisie-vocale-depense.http`.

## Hors périmètre
- Revenus et virements dictés. Date autre que le jour de la saisie.
- Option B (assistant ou widget Android natif).
- Plafond ou règles de montant propres à la saisie mobile (`docs/transactions.md` l.101) : non reprises ici.
- Reconnaissance d'une saisie vocale déjà rapprochée ou `pending`.
- Anglais (dictée fr-FR seulement). Les textes de la page suivent les deux langues de l'application.

## Hypothèses
- Le raccourci du manifest est une page de l'application, derrière la connexion habituelle. Sans session, la connexion passe d'abord.
- Une saisie vocale doit rester identifiable après sa création (pour l'import et la mesure). La technique est laissée au développeur.
- La saisie vocale reconnue ne peut pas écarter une ligne du relevé si elle a été rapprochée entre-temps : seules les non rapprochées comptent (réponse de Lucas).
- Le nom de compte est cherché parmi les comptes visibles de l'utilisateur, sans tenir compte de la casse ni des accents. Les mots du nom cité sont retirés du libellé. Si deux comptes correspondent, c'est un refus ou un choix demandé : à trancher.
- Les 3 jours d'écart sont comptés entre la date de la saisie vocale et celle de la ligne du relevé, dans les deux sens (comme « Ligne proche », l.35).
- Le montant est toujours positif dans la phrase et devient négatif à la création. Un signe dit ou tapé est ignoré.
- Une phrase tapée suit les mêmes règles qu'une phrase dictée.

## Décisions de Lucas (points ouverts tranchés)
- « 1 200 » : lu 120000 s'il arrive en un seul nombre ; si la dictée rend deux nombres séparés, refus (CA4). À confirmer sur des dictées réelles.
- Compte cité ambigu : choix demandé dans le récapitulatif, jamais le premier au hasard.
- Compte actif en lecture seule : refusé dès le récapitulatif (choix d'un compte écrivable demandé).
- Doublon à l'import : la règle reste côté écran, comme l'import actuel. Suffisant.
- Pas de clé d'idempotence : accepté ; bouton de confirmation désactivé pendant l'envoi.

## Petits cas (canard)
- Une catégorie déclencheuse de période proposée ne doit pas provoquer de bascule non voulue : à couvrir par un test.
- « Datée du jour » dans le fuseau métier de l'application, ni l'heure brute du téléphone ni UTC.
