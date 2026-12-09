# Conception — saisie vocale d'une dépense (2 parties sensibles)

Base 8084df9. Rien n'est codé avant le go de Lucas.

---

# Partie 1 — Analyse du montant et du compte dans une phrase libre

## Ce que ça décide
Phrase + comptes visibles `{id, name}[]` → soit `{ amountCents, label, accountId | null, accountCandidates[] }`, soit un refus avec motif. Le montant est en centimes entiers (jamais de flottant, jamais de `parseFloat`/`Number("23.4")`). Aucun montant n'est deviné.

## L'algorithme (fonction pure, sans I/O)
1. Phrase vide après trim → refus `empty_phrase`. Découper en mots (garder le texte d'origine et sa forme normalisée : minuscules, sans accents NFD, ponctuation de bord retirée).
2. **Montants candidats** (regex sur le texte d'origine, un candidat = une suite de chiffres non collée à une lettre) :
   - forme « euros + cents » : `(\d+) (euros?|eur|€) (\d{2})` → un seul candidat `E,CC` (les deux nombres ne comptent que pour un). Un seul chiffre après « euros » n'est pas fusionné : « 23 euros 5 » donne deux candidats, donc refus.
   - sinon nombre : `\d{1,3}( \d{3})+` (espace, espace insécable ou fine, groupes de 3 exactement) ou `\d+`, suivi optionnel de `[.,]\d+`.
3. 0 candidat → `no_amount`. 2 candidats ou plus → `multiple_amounts`. Aucune tentative de choisir (pas de « le plus grand », pas de « le dernier »).
4. Conversion en texte, par entiers uniquement : retirer les espaces du groupe, séparer partie entière / décimale. Décimale de plus de 2 chiffres (« 23,456 », « 1.200 ») → `invalid_amount` (ambigu : milliers ou décimales). `cents = Number(entier)*100 + Number(décimale.padEnd(2,'0'))`. Une décimale à 1 chiffre (« 23,4 ») vaut 40 centimes.
5. `cents == 0` → `zero_amount`. `cents > 100_000_000` (1 000 000 €) ou entier non sûr → `amount_too_large` (garde-fou technique, à confirmer).
6. **Compte cité** : pour chaque compte au nom non vide, normaliser son nom comme les mots (casse, accents, ponctuation) et chercher la suite de mots exacte dans la phrase (mots entiers). Si un nom trouvé est inclus dans le span d'un nom plus long aussi trouvé (« Livret » dans « Livret A »), on garde le plus long. Un seul compte restant → `accountId`. Plusieurs → `accountId = null`, `accountCandidates` = leurs ids (choix demandé à l'écran, jamais le premier). Aucun → `accountId = null`, candidats vides (le front applique le compte actif, CA5).
7. **Libellé** = phrase d'origine moins : les mots du montant (nombre, « euro(s) », « eur », « € », cents), les mots du compte cité, et les petits mots qui les introduisent juste devant le nom du compte (liste fixe : `sur`, `le`, `la`, `du`, `compte`). Espaces réduits, ponctuation de bord retirée. Libellé vide autorisé (le front exige un libellé avant confirmation). Rien d'autre n'est réécrit (« 1 200 loyer » → « loyer »).
8. Le signe dit ou tapé (« -23 », « moins 23 ») est ignoré : montant toujours positif ; la négation se fait à la création (CA7).

## Données et structure
- Fonction pure `parseSpokenExpense(phrase, accounts)` dans `functions/src/transactions/domain/spoken-expense.ts` (< 150 lignes), spec voisine `spoken-expense.spec.ts`. Aucune lecture base, aucune catégorie.
- Le cas d'usage d'analyse (non sensible) lit les comptes visibles, appelle la fonction, appelle `predict-category` sur le libellé, journalise `voice_entry` (résultat + motif, sans montant ni libellé).
- Ce qui reste hors fonction : le droit d'écriture du compte cité à la création (CA6), vérifié dans l'incrément de création, non sensible mais à tester.

## Ce que je ne fais pas
Nombres écrits en lettres (« vingt-trois euros »), dates dans la phrase (« 12/05 » = deux nombres = refus), devises autres que €, revenus, choix du « meilleur » nombre, correction orthographique du libellé, flottant.

## Alternative écartée
Prendre le dernier ou le plus grand nombre comme montant : plus tolérant mais fabrique des montants faux (CA4 l'interdit).

## Cas de test (écrits avant le code)
| Entrée | Attendu | Pourquoi |
| --- | --- | --- |
| `23,40 Carrefour` | 2340, libellé `Carrefour` | CA3 virgule |
| `23.40 Carrefour` | 2340 | CA3 point |
| `23 euros 40 Carrefour` | 2340, `Carrefour` | CA3 euros+cents |
| `Carrefour 23 € ` | 2300, `Carrefour` | CA3 symbole |
| `1 200 loyer` (espace normal) | 120000, `loyer` | CA3 milliers |
| `1 200 loyer` (espace insécable / fine) | 120000 | dictée Android |
| `1200 loyer` | 120000 | pas de séparateur |
| `1 200,50 loyer` | 120050 | milliers + décimale |
| `23,4 pain` | 2340 | une décimale |
| `0,10 bonbon` | 10 | pas de perte du zéro |
| `19,99 abonnement` | 1999 | piège flottant (19.99*100 = 1998.99…) |
| `1,15 café` | 115 | piège flottant (1.15*100) |
| `23 euros pain` | 2300, `pain` | euros sans cents |
| `23 euros 5 pain` | refus `multiple_amounts` | pas de lecture « 05 » devinée |
| `Carrefour` | refus `no_amount` | CA4 |
| `` / `   ` | refus `empty_phrase` | |
| `12 pain 3 croissants` | refus `multiple_amounts` | CA4 |
| `1 200 et 300 loyer` | refus `multiple_amounts` | CA4 |
| `1 20 loyer` | refus `multiple_amounts` | dictée en deux nombres (décision Lucas) |
| `12/05 pain` | refus `multiple_amounts` | date = 2 nombres |
| `23,456 pain`, `1.200 loyer` | refus `invalid_amount` | ambigu |
| `0 pain`, `0,00 pain` | refus `zero_amount` | |
| `99999999999 x` | refus `amount_too_large` | |
| `Free2move 15` | 1500, libellé `Free2move` | chiffre collé à une lettre non candidat |
| `-23 pain`, `moins 23 pain` | 2300 | signe ignoré |
| `23 Carrefour sur Livret A`, comptes {Livret A, Livret} | compte Livret A, libellé `Carrefour` | plus long gagne, `sur` retiré |
| `23 pain compte LIVRET a`, compte `Livret A` | cité (casse) | |
| `23 pain Crédit Agricole`, compte `Credit agricole` | cité (accents) | |
| `23 pain sur Courant`, comptes {Courant perso, Courant pro} | pas d'ambiguïté ici : 0 trouvé | nom complet exigé |
| `23 pain Perso`, comptes {Perso, Perso} (2 ids) | `accountId null`, 2 candidats | ambiguïté → choix demandé |
| `23 pain Perso et Joint`, comptes {Perso, Joint} | 2 candidats | deux comptes cités |
| `23 pain`, nom de compte `Pain` (mot du libellé) | compte cité `Pain`, libellé vide | limite assumée, récap modifiable |
| `23 pain`, aucun compte cité | `accountId null`, 0 candidat | fallback front (CA5) |
| compte au nom vide | ignoré | |

## Exploitation
`voice_entry` à l'analyse : `{event, phase:'analyse', result:'success'|'refusal', reason}`. Aucun montant, libellé ni nom de compte. Retour arrière : revert (fonction pure, rien de stocké).

---

# Partie 2 — Règle de doublon à l'import (CA8)

## Ce que ça décide
Lignes du relevé + transactions du compte sur la fenêtre → pour chaque ligne, marque « Déjà présente » (identique, ou saisie vocale), « Ligne proche », ou rien.

## Marqueur d'une saisie vocale : `metadata.source = 'voice'`
- La colonne `metadata` (jsonb) existe déjà, le DTO de création l'accepte (`transaction.dto.ts:67`) et la réponse la renvoie (`transaction-response.dto.ts:63`) : **aucune migration**, aucun changement de contrat de création. Le front de saisie vocale poste `metadata: { source: 'voice' }` avec le POST existant.
- Inoffensif si plus lu (retour arrière). Même mécanisme que `metadata.transferId`.
- À vérifier au code : que la liste lue par l'import renvoie `metadata` et `reconciled`, et que la modification d'une transaction ne remplace pas `metadata` en entier (sinon le marqueur se perdrait à la première édition ; effet limité : retour à la règle ordinaire).
- Alternative écartée : colonne `source` (migration, RLS, repository, tests e2e) pour un gain nul ici ; ou détection par heuristique (libellé court, `createdAt` proche de la date) : fragile.

## L'algorithme (dans `markImportRows`, fonction pure, 3 passes)
Entrées étendues : `ExistingTransaction` gagne `reconciled?: boolean` et `metadata?: {source?: string}`. Une transaction est « vocale éligible » si `!pending && reconciled === false && metadata?.source === 'voice'` (champ absent → non éligible, prudent). La base filtrée (hors pending) et le drapeau `consumed` sont partagés par les trois passes.
1. **Identique (inchangée, en premier)** : même jour, même montant, même libellé comparé, première transaction non consommée, dans l'ordre du fichier. Une saisie vocale peut être consommée ici (elle reste une transaction ordinaire).
2. **Vocale (nouvelle)** : pour chaque ligne lisible sans marque, dans l'ordre du fichier, parmi les transactions vocales éligibles non consommées de même montant et d'écart `|jour ligne − jour tx|` de 0 à 3 (deux sens, `NEAR_DAYS`), prendre l'écart le plus petit (égalité : première dans l'ordre de la base). La marquer `duplicateOf = {date, description}` avec `byVoice: true`, consommer la transaction. Le libellé n'entre pas en jeu.
3. **Proche (inchangée)** : même montant, écart 1 à 3, parmi les non consommées ; ne s'applique qu'aux lignes sans marque. Une saisie vocale déjà prise par la passe 2 n'est donc plus proposée comme « proche ». Une saisie vocale éligible non consommée à 0 jour d'écart n'existe plus (la passe 2 l'aurait prise) ; une non éligible garde le comportement actuel.

Choix : identique avant vocale, car une correspondance exacte est plus sûre et laisse la saisie vocale libre pour une autre ligne ; sur un conflit, l'ordre du fichier décide, comme aujourd'hui. L'affectation est gloutonne (pas d'optimum global) : assumé, tout est recochable.

## Données, comptage, fuseau
- Jours comparés tels quels (`YYYY-MM-DD`, `dayNumber` en UTC), **sans fuseau**, comme la règle actuelle. Le fuseau métier intervient à la création : le front date la saisie du jour en `Europe/Paris` (`Intl`, jamais l'heure brute du téléphone ni UTC), incrément non sensible avec son test.
- Comptage des occurrences : une transaction vocale écarte au plus une ligne (drapeau `consumed`) ; 2 lignes de même montant et 1 saisie : la première (ordre du fichier) décochée, la seconde reste cochée ; 2 et 2 : les deux décochées.
- `pending` et rapprochées : ignorées par la passe 2. Fenêtre de lecture déjà « première date − 3 j à dernière date + 3 j » : suffisante pour les ±3 jours, pas de changement.
- `ImportRowMark` gagne `byVoice?: true` (utile à l'écran pour dire « Déjà saisie à la voix »). Le comptage `importStats` (`page.tsx`) ajoute `voiceMatched` (lignes marquées `byVoice`, même définition que `excluded` qui les inclut déjà) ; `ImportStatsDto` reçoit ce champ **optionnel** (0 à 100 000) et le journal `Import review` ajoute `voice=`. Ce câblage est non sensible (incrément suivant). Aucun effet sur ce qui est écrit.

## Ce que je ne fais pas
Pas de règle côté serveur ; pas de recherche sur le libellé pour les vocales ; pas de rapprochement automatique (`reconciled` n'est jamais modifié) ; pas de prise en compte des vocales `pending`, rapprochées, ou datées à plus de 3 jours ; pas de transfert de catégorie depuis la saisie vers la ligne ; pas de migration.

## Cas de test (dans `import-duplicates.test.ts`, écrits avant le code ; les tests existants restent verts)
| Situation | Attendu | Pourquoi |
| --- | --- | --- |
| vocale -23,40 « Carrefour » J ; ligne -23,40 « CB CARREFOUR 0812 » J | ligne `duplicateOf`, `byVoice` | CA8 jour 0 |
| idem, ligne à J+3 | duplicateOf byVoice | borne |
| idem, ligne à J-3 | duplicateOf byVoice | deux sens |
| idem, ligne à J+4 / J-4 | aucune marque | hors fenêtre |
| ligne de montant différent à J | aucune marque | montant exigé |
| même saisie mais `metadata` absente ou `source:'other'` | règle actuelle (proche si 1-3 j, rien à J) | seule la vocale est concernée |
| vocale `reconciled: true` | pas de byVoice (proche si 1-3 j) | spec : non rapprochée seulement |
| `reconciled` absent | pas de byVoice | prudence |
| vocale `pending: true` | ignorée | pending ignorées |
| 1 vocale, 2 lignes même montant J et J+1 | 1re décochée byVoice, 2e aucune marque (ni proche : consommée) | une saisie n'écarte qu'une ligne |
| 2 vocales, 2 lignes même montant | les deux décochées | 2 et 2 |
| 2 vocales, 1 ligne | la ligne marquée, 1 vocale intacte | 1 ligne |
| 1 vocale à J, 1 à J+2, ligne à J+1 | prend la plus proche, en cas d'égalité la 1re de la base | écart minimal |
| vocale « Café » J et ligne identique « Café » J | passe 1 : duplicateOf sans `byVoice` | identique d'abord |
| vocale V libellé identique à ligne L1 (J), autre ligne L2 même montant J+1 | L1 identique (V consommée), L2 non marquée par V | ordre des passes |
| vocale + ordinaire proche, ligne à J+1 | vocale prise (byVoice), ordinaire non proposée comme proche car ligne déjà marquée | passe 3 ignore les marquées |
| 2 lignes, 1 vocale déjà prise par L1, 1 ordinaire à 2 jours de L2 | L2 proche de l'ordinaire seulement | vocale prise n'est plus « proche » |
| ligne illisible | jamais comparée, ne consomme rien | règle actuelle |
| `windowForRows` | inchangée | fenêtre suffisante |
| dates `2026-03-28` / `2026-03-30` (heure d'été) | écart 2 | `dayNumber` UTC |

## Exploitation
`importStats.voiceMatched` + `Import review: … voice=N` pour la part des lignes reconnues. Retour arrière : revert ; le marqueur reste dans `metadata`, sans effet.

---

# Fichiers sensibles (le mode standard n'y touche pas)
- `functions/src/transactions/domain/spoken-expense.ts` et `spoken-expense.spec.ts` (nouveaux)
- `frontend/src/features/transactions/model/import-duplicates.ts` et `import-duplicates.test.ts`

# Incréments non sensibles prévus (mode standard)
1. Route d'analyse : cas d'usage + DTO + contrôleur (déclarée avant `:id`) + module, appelle `parseSpokenExpense` (stub typé tant que la fonction n'existe pas : **dépend de la partie 1**, donc à laisser pour `implementation` sauf signature figée : `parseSpokenExpense(phrase, accounts) → ParseResult`) ; prédiction de catégorie ; log `voice_entry` ; test unitaire et e2e.
2. Création : écriture du compte cité (CA6 : 403 explicite si pas propriétaire ni partage `write`), `metadata.source='voice'`, date du jour en `Europe/Paris`, catégorie déclencheuse sans bascule non voulue (test) ; log `voice_entry` création.
3. Page de saisie vocale (dictée fr-FR, repli saisie texte, récap modifiable, choix de compte ambigu ou lecture seule, bouton désactivé pendant l'envoi), `manifest.json` `shortcuts`, `messages/{fr,en}.json`.
4. Câblage import : `ExistingTransaction` lit `reconciled`/`metadata` (dans l'incrément sensible 2 pour le type), `importStats.voiceMatched` dans `page.tsx`, `ImportStatsDto`, journal `Import review`, e2e. Dépend de la partie 2.
5. `functions/http/saisie-vocale-depense.http` (vérification réelle), mise à jour de `docs/transactions.md` laissée au documentaliste.

## Précision de Lucas (contrôle 1)
- Toute transaction créée par saisie vocale est non pointée (`reconciled = false`) à la création, sans exception.
- Quand une saisie vocale rend une ligne du relevé « Déjà présente », elle reste non pointée : l'import ne la pointe pas, Lucas la pointe ensuite comme d'habitude.
