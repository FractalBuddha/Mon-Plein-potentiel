# Mon plein potentiel

Application web installable (PWA) qui sert de mémoire externe et de compagnon doux pour la vie quotidienne : Aujourd'hui, Agenda, Finances (le mois, Commun, long terme), Démarches et Moi (Spiritualité, Sport, Alimentation, Journal des intentions, Sommeil et écrans, Relation). On parle à Claude, Claude met à jour le Google Sheet, l'application affiche.

Ce dépôt est public et ne contient **que la structure** : aucune donnée personnelle, aucune clé, aucun numéro de compte, aucune capture avec de vraies données. Les données vivent dans un Google Sheet privé, lu par un script Apps Script protégé par une clé secrète.

## Structure

- `docs/` : l'application (publiée sur GitHub Pages depuis la branche `main`, dossier `/docs`). S'ouvre en **mode démo** avec des données fictives tant qu'elle n'est pas connectée.
  - `js/demo-data.js` : données fictives, recréées chaque jour.
  - `js/finance.js` : calculs purs (reste du mois, taxes du Québec, paye aux deux semaines, doublons, données d'Aujourd'hui).
  - `js/vie.js` : calculs purs des autres modules (Commun, Démarches, agendas par domaine, transport suggéré, soir, sport, alimentation…).
  - `js/api.js` : configuration, cache local, lien magique, appels au script, mode démo.
  - `js/app.js` : écrans, barre du bas à cinq onglets, navigation avec le bouton Retour d'Android.
  - `sw.js` : service worker (cache `mon-plein-potentiel-v3` ; changer ce nom force une mise à jour).
- `apps-script/` : le script à coller dans le Google Sheet (`Code.gs`, `appsscript.json`). Menu « ☀️ Mon plein potentiel » : initialiser les onglets, lien magique, préparation de demain chaque jour vers 18 h (météo Open-Meteo, transport, lever et coucher, import des agendas Google), ajout des photos de repas.
- `claude-prompts/consignes_projet.md` : consignes du projet Claude (règles de ton, onglets, bilan du soir).

## À vérifier à l'usage

- Le déclencheur quotidien et la météo depuis Apps Script.
- Les rappels par Google Agenda (yoga des six sessions, carte commune).
- Une source fiable pour les circulaires d'épicerie.
- Le sommeil estimé par le téléphone (impossible dans une PWA ; plus tard).

## Lancer en local (mode démo)

```
cd docs
python3 -m http.server 8765
# ouvrir http://localhost:8765/
```

## Règles

- Ne jamais partager le lien magique ni une capture de la page Paramètres : la clé y figure.
- Pour mettre à jour le script : Déployer, Gérer les déploiements, crayon, Nouvelle version (ne pas faire « Nouveau déploiement », l'adresse /exec changerait).
