# Lecteur de ticket de carte bleue

## Le problème
Saisir manuellement le montant, la date et le commerçant d'un ticket de carte bleue est fastidieux. L'application a besoin d'extraire automatiquement ces informations depuis une photo de ticket pour pré-remplir le formulaire de transaction sans utiliser d'API IA externe.

## Critères d'acceptation
- [ ] CA1 — Étant donné le formulaire de saisie de transaction (sur le tiroir de saisie mobile et sur le grand écran), quand l'utilisateur fournit une photo de ticket de carte bleue, alors l'application extrait automatiquement le montant (converti en dépense par défaut, le signe négatif étant appliqué), la date (au format YYYY-MM-DD) et le commerçant (libellé/description) et pré-remplit les champs correspondants du formulaire.
- [ ] CA2 — Étant donné une tentative d'extraction depuis une photo de ticket, quand l'extraction échoue ou est incomplète (par exemple illisible ou données manquantes), alors l'application laisse le formulaire ouvert sans bloquer l'utilisateur.

## Règle critique
L'analyse de l'image du ticket se fait sans faire appel à un service d'IA externe (pas d'API payante ou tierce type OpenAI/Anthropic/Google AI) pour garantir la confidentialité et l'absence de coût externe.

## Retour arrière
Revert des commits de la fonctionnalité, suppression du code d'analyse d'image et des composants associés. Pas de migration de base de données nécessaire.

## Parties sensibles
Algorithme (extraction locale de texte / OCR ou parsing d'image de ticket sans IA externe).

## Ce qui change dans l'existant
Aucune règle de `docs/` n'est modifiée ou contredite.

## Fichiers concernés
- À créer : `frontend/src/features/transactions/lib/receipt-reader.ts` — logique d'extraction locale depuis l'image
- À modifier : `frontend/src/features/transactions/ui/create-transaction-drawer.tsx` — ajout du bouton de lecture de ticket et du pré-remplissage sur les formulaires bureau et mobile
- Tests : `frontend/src/features/transactions/lib/receipt-reader.test.ts` — tests unitaires de l'extraction

## Hors périmètre
- Utilisation d'une API d'IA externe (OCR cloud type Google Cloud Vision, OpenAI Vision, etc.)
- Enregistrement direct en base de la photo du ticket

## Hypothèses
L'extraction locale s'appuie sur des heuristiques simples ou une bibliothèque légère intégrée au navigateur (ou saisie/analyse directe par pattern matching si texte fourni ou OCR web basique).

## Points ouverts
Aucun.
