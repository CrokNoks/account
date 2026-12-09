# Besoin — saisie vocale d'une dépense

Saisie vocale d'une dépense depuis Android (option A) : raccourci PWA « Dépense vocale » (manifest shortcuts) → page qui lance la dictée du navigateur (Web Speech API, fr-FR) → le back analyse la phrase (montant en centimes entiers, libellé, catégorie via predict-category, compte cité dans la phrase sinon dernier compte utilisé) → récapitulatif à confirmer → création via le POST existant (non rapprochée). Montant ambigu = refus, pas de devinette. Vérifier le non-doublon avec l'import bancaire. Mesure : part des dépenses saisies avant leur import bancaire et délai achat→saisie, log voice_entry sans montant ni libellé.

Décisions de Lucas : option A d'abord ; compte par défaut = dernier compte utilisé si aucun n'est fourni dans la phrase.

## Constats du cadrage
- « Dernier compte utilisé » = compte actif mémorisé par le navigateur (`frontend/src/features/accounts/model/use-account-store.ts`, persist `account-storage`).
- Import : « Déjà présente » (décochée) exige même jour + même montant + même libellé ; « Ligne proche » (laissée cochée) = même montant à 1-3 jours (`docs/transactions.md` l.12, 32). Une saisie vocale « Carrefour » ne sera donc jamais reconnue « Déjà présente » face à « CB CARREFOUR 0812… ».

## Réponses de Lucas
- Doublon : à l'import, une saisie vocale non rapprochée de même montant, de 0 à 3 jours d'écart, rend la ligne du relevé « Déjà présente » (décochée). Ça modifie la règle d'import existante.
- Sens : dépenses seulement (montant négatif), datées du jour de la saisie.
- Impact : part des dépenses du relevé importé déjà saisies à la voix avant l'import (log voice_entry + lignes reconnues à l'import).
