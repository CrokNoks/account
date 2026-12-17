# Besoin

ajoute un lecteur de ticket de carte bleue sans utiliser d'api IA externe

## Réponses de Lucas (cadrage)

> 1. Sous quel format le ticket de carte bleue est-il fourni à l'application (photo, fichier texte, scan PDF, ou saisie directe de la ligne) ?
> 2. Quels sont les champs précis que le lecteur doit extraire automatiquement du ticket (ex. montant, date, commerçant) sans IA externe ?
> 3. Comment doit se comporter l'application si l'extraction d'un ticket échoue ou est incomplète ?
>
> Mode proposé — Complet : Le besoin ajoute un lecteur de ticket de carte bleue, ce qui constitue une nouvelle brique d'architecture non couverte par l'existant.

Réponse de Lucas : 1 photo.
2 montant date et commerçant => pre-remplissage du formulaire
3 si erreur laisser le formulaire ouvert
