# Besoin

Met a jour la version de node utilisé dans le ci

## Cadrage (orchestrateur, reco appliquée)

- Constat : GitHub avertit que les actions `actions/checkout@v4`, `actions/setup-node@v4`, `google-github-actions/auth@v2`, `google-github-actions/setup-gcloud@v2` tournent sous Node 20, obsolète (forcées en Node 24).
- Cible : versions majeures sous Node 24, vérifiées dans leur `action.yml` : `actions/checkout@v7`, `actions/setup-node@v7`, `google-github-actions/auth@v3`, `google-github-actions/setup-gcloud@v3`.
- `node-version: '22'` (build et tests des apps) inchangé : aligné sur le runtime Firebase du back (`functions/package.json` `engines.node: 22`). Passer le runtime en 24 = décision de prod distincte.
- Critère : plus d'avertissement « Node.js 20 is deprecated » sur les deux workflows, déploiements toujours verts.
- Mode express.
