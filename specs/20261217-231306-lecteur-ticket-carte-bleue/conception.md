# Conception — lecteur de ticket CB (partie sensible : extraction)

## Découpage
1. `frontend/src/features/transactions/lib/receipt-reader.ts` : `parseReceiptText(text, today = todayDateOnly())` pure, sans I/O, sans flottants. Retourne `{ amountCents: string|null, date: 'YYYY-MM-DD'|null, merchant: string|null }`. Seule partie à relire. Test : `receipt-reader.test.ts`, écrit avant.
2. Même fichier, `readReceiptImage(file)` (fine couche, non sensible) : import dynamique de `tesseract.js` au clic, langue `fra`, puis `parseReceiptText`. Aucune image envoyée à un service d'IA.
3. UI : bouton « Lire un ticket » (`<input type="file" accept="image/*" capture="environment">`) dans `transaction-form.tsx`, mode `standard` seulement, bureau et mobile.

## OCR : choix
- Nouvelle dépendance à signaler : `tesseract.js` (WASM, tourne dans le navigateur).
- Moteur, worker et données `fra` : CDN par défaut de tesseract.js (jsdelivr). Choix le plus simple ; seuls les fichiers du moteur et de langue sont téléchargés, jamais l'image ni le texte (le calcul reste local). Auto-hébergement dans `public/` écarté : ~15 Mo à versionner et à servir, et le service worker `sw.js` est à ne pas perturber. À reconsidérer si Lucas veut le zéro appel réseau.
- Échec de chargement (hors ligne) = même traitement que CA2.

## Algorithme (ordre de décision)
Normalisation : retours chariot unifiés, espaces multiples réduits, casse conservée pour le commerçant, comparaison en majuscules sans accents pour les libellés.
- **Montant** : (1) ligne contenant `MONTANT`, `TOTAL`, `A PAYER`, `DEBIT` : premier nombre décimal `\d{1,3}([ .]\d{3})*[,.]\d{2}` sur la ligne (ou la suivante si absent) ; (2) sinon nombre décimal à 2 chiffres collé à `EUR`/`€` (avant ou après) ; (3) sinon `null` (jamais deviner le plus grand nombre). Ignorés : nombres sans 2 décimales (numéros de carte `XXXX 1234`, terminal, transaction, autorisation), heures `12:34:56`, dates. Conversion en centimes par chaînes + `BigInt` (via `parseAmountToCents` si adapté), jamais `parseFloat`. Zéro ou > `MAX_ENTRY_CENTS` : `null`. Plusieurs candidats de même priorité : le premier.
- **Signe** : mot `ANNULATION`, `REMBOURSEMENT`, `CREDIT`, `AVOIR` dans le texte : positif (revenu) ; sinon négatif (dépense). Chaîne en centimes entiers (« -1250 »).
- **Date** : `JJ/MM/AA`, `JJ/MM/AAAA`, `JJ.MM.AA`, `JJ-MM-AAAA` (séparateur `/ . -`) ; AA = 20AA. Vérifier jour/mois réels (29/02 selon bissextile), sinon candidat suivant puis `null`. Date future par rapport à `today` : `null` (OCR douteux). Première date valide du texte. Format ISO `AAAA-MM-JJ` non géré (pas sur un ticket FR).
- **Commerçant** : première ligne « significative » : après trim, ≥ 3 lettres, au moins 50 % de lettres, hors liste (`CARTE BANCAIRE`, `CB`, `TICKET CLIENT`, `A CONSERVER`, `DUPLICATA`, `VENTE`, `COPIE`, `MERCI`…), hors lignes contenant date, heure, montant ou `TEL`. Retourné nettoyé (espaces) et tronqué à 100 caractères, `null` si rien.
- Texte vide, espaces ou illisible : trois `null`. Champs indépendants : un échec n'en bloque pas un autre.

## Tableau de tests (receipt-reader.test.ts)
| Cas | Attendu |
| --- | --- |
| Ticket complet (commerçant, `MONTANT 12,50 EUR`, `17/12/2026`) | `-1250`, `2026-12-17`, commerçant |
| `TOTAL 1 234,56` | `-123456` |
| `XXXX XXXX XXXX 1234`, `12:34:56`, `TERM 004512`, `AUTO 123456` + `MONTANT 8,90` | `-890` |
| Pas de libellé, `45,00 EUR` seul ; `€ 45,00` | `-4500` |
| Plusieurs `TOTAL` | premier |
| Entier seul `12 EUR`, nombre à 3 décimales | `null` |
| Montant `0,00` | `null` |
| `REMBOURSEMENT` / `ANNULATION` / `CREDIT` + montant | positif |
| `JJ/MM/AA`, `JJ/MM/AAAA`, `JJ.MM.AA`, `JJ-MM-AAAA` | ISO |
| `31/02/2026`, `32/13/2026` | `null` ; date invalide puis valide : la valide |
| Date future | `null` |
| Bruit seul en tête (`CARTE BANCAIRE`, `TICKET CLIENT`, chiffres) puis `CARREFOUR MARKET` | `CARREFOUR MARKET` |
| Aucune ligne significative | commerçant `null` |
| `""`, espaces, `###` | trois `null` |
| Casse/accents : `Montant`, `rembourséMent` | reconnus |
| Ligne MONTANT sans nombre, nombre sur la ligne suivante | pris |

## Comportement UI
- Le formulaire possède l'état : le bouton va dans `transaction-form.tsx` (écart au fichier listé, `create-transaction-drawer.tsx` ne gère pas l'état des champs). Pas de modification du drawer sauf si nécessaire.
- Pendant l'OCR : bouton désactivé + libellé « Lecture… ». Résultat appliqué uniquement aux champs **encore vides** : montant vide, libellé vide ; la date n'est remplacée que si elle vaut encore la valeur par défaut (aujourd'hui) et n'a pas été touchée (drapeau `dateTouched`). Jamais d'écrasement d'une saisie manuelle.
- Montant : bureau, texte signé (`centsToInputString`) ; mobile, valeur absolue + `direction` posée selon le signe (cohérent avec `entry-amount.ts`).
- Libellé : appliqué par le même chemin que `handleDescriptionChange` (donc catégorie suggérée via `usePredictCategory`, 600 ms, qui ne remplace jamais une catégorie choisie).
- Rien n'est enregistré avant « Ajouter » / « Enregistrer ». Aucune photo conservée ni envoyée à l'API.
- CA2 : tout `null` ou erreur OCR : toast d'info (« Ticket illisible, saisissez à la main »), formulaire inchangé et ouvert ; résultat partiel : champs lus remplis, les autres vides, toast d'info. Textes dans `messages/fr.json` et `en.json`.
- Aucune règle de `docs/` modifiée ; mettre à jour `docs/transactions.md` en fin de cycle (documentaliste).

## Hypothèses et risques
- Qualité OCR variable (tickets thermiques) : l'utilisateur relit toujours avant d'enregistrer.
- Poids du moteur hors bundle initial (import dynamique) ; tests unitaires sur le texte seulement, OCR moqué dans les tests UI (jsdom ne l'exécute pas). Vérification réelle d'écran : photo d'un ticket de test via Playwright si faisable, sinon dit.
