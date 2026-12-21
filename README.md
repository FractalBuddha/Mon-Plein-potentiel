# Mon plein potentiel

Application web installable (PWA) qui sert de mémoire externe et de compagnon doux pour la vie quotidienne : Aujourd'hui, Agenda, Finances (le mois, Commun, long terme), Démarches et Moi (Spiritualité, Sport, Alimentation, Journal des intentions, Sommeil et écrans, Relation). On parle à **Claude ou Gemini**, l'assistant met à jour le Google Sheet, l'application affiche.

Ce dépôt est public et ne contient **que la structure** : aucune donnée personnelle, aucune clé, aucun numéro de compte, aucune capture avec de vraies données. Les données vivent dans un Google Sheet privé, lu par un script Apps Script protégé par une clé secrète.

## Structure

- `docs/` : l'application (publiée sur GitHub Pages depuis la branche `main`, dossier `/docs`). S'ouvre en **mode démo** avec des données fictives tant qu'elle n'est pas connectée.
  - `js/demo-data.js` : données fictives, recréées chaque jour.
  - `js/finance.js` : calculs purs (reste du mois, taxes du Québec, paye aux deux semaines, doublons, données d'Aujourd'hui).
  - `js/vie.js` : calculs purs des autres modules (Commun, Démarches, agendas par domaine, transport suggéré, soir, sport, alimentation…).
  - `js/api.js` : configuration, cache local, UI optimiste, file d'attente hors-ligne, lien magique, appels au script, météo Open-Meteo, mode démo.
  - `js/app.js` : écrans, barre du bas à cinq onglets, support Claude & Gemini, navigation avec le bouton Retour d'Android.
  - `js/meditation.js` : méditations guidées par temps (minuterie, son de bol), textes lus dans l'onglet « Méditations guidées » du Sheet.
  - `js/cuisine.js`, `js/ciel.js`, `js/stayfree.js`, `js/icones.js` : alimentation, ciel du jour, lecture des exports StayFree, icônes.
  - `sw.js` : service worker (cache `mon-plein-potentiel-v25` ; changer ce nom force une mise à jour).
- Retour de l'artefact (décembre 2026) : l'interface faite dans l'artefact Claude est revenue ici. Les prix d'épicerie en direct par Nana et la réécriture de recettes automatique ne marchent que dans l'artefact ; sur téléphone, l'app propose de copier la demande pour Claude ou Gemini, et la dictée utilise la reconnaissance vocale du navigateur.
- `apps-script/` : le script à coller dans le Google Sheet (`Code.gs`, `appsscript.json`, avec le service avancé Google Calendar). Les onglets partagés (Alimentation, Finances commun, Relation, Centre) sont lus et écrits dans le Sheet « Commun » dont l'ID est dans Réglages (`id_sheet_commun`) ; le dossier StayFree est dans Réglages (`dossier_ecrans`). Une écriture de l'app ne change que les cellules modifiées et ne touche jamais une formule. Menu « ☀️ Mon plein potentiel » : initialiser les onglets, lien magique, préparation de demain chaque jour vers 18 h (météo Open-Meteo, transport, lever et coucher, import des agendas Google), ajout des photos de repas.
- `claude-prompts/consignes_projet.md` : consignes du projet Claude (règles de ton, onglets, bilan du soir).
- `gemini-prompts/consignes_gem.md` : consignes équivalentes pour créer un Gem Gemini qui actualise les mêmes Google Sheets.
- `tests/run-tests.js` : tests Node (sans dépendance) pour les moteurs purs (`finance.js`, `vie.js`, `stayfree.js`, `cuisine.js`, `meditation.js`).

## À vérifier à l'usage

- Le déclencheur quotidien et la météo depuis Apps Script.
- Les rappels par Google Agenda (yoga des six sessions, carte commune).
- Une source fiable pour les circulaires d'épicerie.
- Le sommeil estimé par le téléphone (impossible dans une PWA ; plus tard).

## Lancer en local (mode démo) et lancer les tests

```
cd docs
python3 -m http.server 8765
# ouvrir http://localhost:8765/
```

```
node tests/run-tests.js
```

## Règles

- Ne jamais partager le lien magique ni une capture de la page Paramètres : la clé y figure.
- Pour mettre à jour le script : Déployer, Gérer les déploiements, crayon, Nouvelle version (ne pas faire « Nouveau déploiement », l'adresse /exec changerait).
