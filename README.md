# Mon plein potentiel

Application web installable (PWA) qui sert de mémoire externe et de compagnon doux pour la vie quotidienne : Aujourd'hui, Agenda, Finances, Démarches et Moi. On parle à Claude, Claude met à jour le Google Sheet, l'application affiche.

Ce dépôt est public et ne contient **que la structure** : aucune donnée personnelle, aucune clé, aucun numéro de compte, aucune capture avec de vraies données. Les données vivent dans un Google Sheet privé, lu par un script Apps Script protégé par une clé secrète.

## Structure

- `docs/` : l'application (publiée sur GitHub Pages depuis la branche `main`, dossier `/docs`). S'ouvre en **mode démo** avec des données fictives tant qu'elle n'est pas connectée.
  - `js/demo-data.js` : données fictives, recréées chaque jour.
  - `js/finance.js` : calculs purs (reste du mois, taxes du Québec, paye aux deux semaines, doublons, données d'Aujourd'hui).
  - `js/api.js` : configuration, cache local, lien magique, appels au script, mode démo.
  - `js/app.js` : écrans, barre du bas à cinq onglets, navigation avec le bouton Retour d'Android.
  - `sw.js` : service worker (cache `mon-plein-potentiel-v2` ; changer ce nom force une mise à jour).
- `apps-script/` : le script à coller dans le Google Sheet (`Code.gs`, `appsscript.json`). Menu « ☀️ Mon plein potentiel ».

## Lancer en local (mode démo)

```
cd docs
python3 -m http.server 8765
# ouvrir http://localhost:8765/
```

## Règles

- Ne jamais partager le lien magique ni une capture de la page Paramètres : la clé y figure.
- Pour mettre à jour le script : Déployer, Gérer les déploiements, crayon, Nouvelle version (ne pas faire « Nouveau déploiement », l'adresse /exec changerait).
