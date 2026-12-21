/**
 * Données de démonstration 100 % fictives (aucune donnée réelle, aucun numéro de compte).
 * Elles servent à montrer l'application sans jamais exposer les vraies données du Google Sheet.
 * Les dates sont calculées par rapport à aujourd'hui pour que la démo reste toujours actuelle.
 */
(function (global) {
  function pad(n) { return String(n).padStart(2, '0'); }
  function isoDate(d) {
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function addDays(base, delta) {
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + delta);
    return isoDate(d);
  }
  function dayInCurrentMonth(base, day) {
    const maxDay = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate();
    const clamped = Math.min(Math.max(1, day), Math.min(base.getDate(), maxDay));
    return isoDate(new Date(base.getFullYear(), base.getMonth(), clamped));
  }
  function dayInPrevMonth(base, day) {
    const d = new Date(base.getFullYear(), base.getMonth() - 1, Math.min(day, 28));
    return isoDate(d);
  }

  function createDemoData(now) {
    const today = now instanceof Date ? now : new Date();
    const t = isoDate(today);

    return {
      Revenus: [
        ['ID', 'Nom', 'Montant', 'Fréquence', 'Jour dépôt', 'Notes'],
        ['R-1', 'Paye (fictive)', 1650, 'Aux deux semaines', '', 'Comptée deux fois par mois']
      ],
      Fixes: [
        ['ID', 'Nom', 'Montant', 'Taux taxe (%)', 'Jour paiement', 'Notes'],
        ['F-1', 'Contribution au compte conjoint', 1100, 0, 1, 'Une seule ligne pour la part commune'],
        ['F-2', 'Téléphone', 45, 14.975, 18, 'Forfait mensuel'],
        ['F-3', 'Abonnement d\'escalade', 70, 14.975, 3, 'Remboursé en partie par le syndicat'],
        ['F-4', 'Assurance auto', 90, 9, 10, 'Taxe d\'assurance 9 %'],
        ['F-5', 'Épargne maison', 250, 0, 15, 'Traitée comme une facture'],
        ['F-6', 'Épargne voiture', 100, 0, 15, 'Traitée comme une facture']
      ],
      Comptes: [
        ['ID', 'Nom', 'Type', 'Solde', 'Date relevé', 'Notes'],
        ['C-1', 'Compte courant', 'Courant', 1320, t, 'Solde fictif']
      ],
      Budgets: [
        ['Catégorie', 'Icône', 'Budget mensuel'],
        ['Restaurants et livraisons', '🍜', 120],
        ['Transport et essence', '🚲', 110],
        ['Loisirs', '🧗', 120],
        ['Achats divers', '🛍️', 100],
        ['Santé et pharmacie', '💊', 40],
        ['Maison', '🏠', 40]
      ],
      Dépenses: [
        ['ID', 'Date', 'Marchand', 'Catégorie', 'Montant', 'Type', 'No facture', 'Détails', 'Fichier source'],
        ['D-101', dayInCurrentMonth(today, 1), 'Pharmacie', 'Santé et pharmacie', 18.40, 'Courant', 'FAC-002', 'Vitamine D 9,99 | Pansements 4,49 | Crème hydratante 3,92', ''],
        ['D-102', dayInCurrentMonth(today, 2), 'Café près du cégep', 'Restaurants et livraisons', 6.75, 'Courant', '', '', ''],
        ['D-103', dayInCurrentMonth(today, 3), 'Station-service', 'Transport et essence', 38.00, 'Courant', '', '', ''],
        ['D-104', dayInCurrentMonth(today, 4), 'Librairie', 'Loisirs', 24.95, 'Courant', '', '', ''],
        ['D-092', dayInPrevMonth(today, 14), 'Restaurant végé', 'Restaurants et livraisons', 31.50, 'Courant', '', '', ''],
        ['D-093', dayInPrevMonth(today, 20), 'Quincaillerie', 'Achats divers', 18.40, 'Courant', '', '', ''],
        ['D-106', dayInCurrentMonth(today, 3), 'Ami fictif', '', 40, 'Prêt', '', 'Prêt fictif', ''],
        ['D-094', dayInPrevMonth(today, 25), 'Ami fictif', '', -60, 'Prêt', '', 'Remboursement fictif', '']
      ],
      Prévus: [
        ['ID', 'Date', 'Type', 'Description', 'Montant min', 'Montant max', 'Statut'],
        ['PR-1', addDays(today, 6), 'Dépense', 'Changement des pneus', 80, 120, 'Prévu']
      ],
      Agenda: [
        ['ID', 'Date', 'Heure', 'Titre', 'Statut', 'Notes', 'Domaine'],
        ['A-1', t, '13:00', 'Labo de chimie', 'À faire', 'Local fictif B-204', 'Travail'],
        ['A-2', t, '17:00', 'Escalade de bloc', 'À faire', 'Séance courte de 30 minutes possible', 'Sport'],
        ['A-3', addDays(today, 1), '18:30', 'Programme fondamental', 'À faire', 'Au centre', 'Spiritualité'],
        ['A-4', addDays(today, 3), '10:00', 'Appel à la caisse', 'À faire', 'Voir la démarche', 'Finances'],
        ['A-5', addDays(today, 4), '', 'Payer la carte commune', 'À faire', 'Pas de paiement automatique', 'Finances'],
        ['A-6', addDays(today, 2), '13:00', 'Labo de physique', 'Annulé', 'Annulé cette semaine', 'Travail'],
        ['A-7', addDays(today, 2), '17:30', 'Escalade de bloc', 'À faire', 'Vélo possible si sec', 'Sport'],
        ['A-8', addDays(today, 5), '10:00', 'Méditation du dimanche', 'À faire', 'Au centre', 'Spiritualité'],
        ['A-9', addDays(today, 6), '', 'Plan des repas de la semaine', 'À faire', '', 'Alimentation']
      ],
      Actions: [
        ['ID', 'Ordre', 'Action', 'Détail', 'Domaine', 'Statut'],
        ['AC-1', 1, 'Appeler la caisse avant midi', 'Numéro fictif : 1 800 555-0100. Deux questions : les frais du compte et le délai d\'ouverture.', 'Démarches', 'À faire'],
        ['AC-2', 2, 'Préparer le sac d\'escalade', 'Chaussons, craie, bouteille d\'eau.', 'Sport', 'À faire'],
        ['AC-3', 3, 'Envoyer la demande de remboursement au syndicat', 'Reçu de l\'abonnement d\'escalade.', 'Démarches', 'À faire']
      ],
      Intentions: [
        ['ID', 'Date', 'Intention', 'Raison', 'Version minimale', 'Version pleine', 'Faite'],
        ['I-1', t, 'Méditer', 'pour être plus patient aujourd\'hui', '10 minutes', '40 minutes', ''],
        ['I-2', t, 'Bouger au travail', 'pour garder de l\'énergie l\'après-midi', '3 tractions', '3 tractions et 10 pompes', ''],
        ['I-3', t, 'Pas d\'achat impulsif', 'pour garder de la marge ce mois-ci', 'attendre 48 h avant un achat de plus de 50 $', 'aucun achat non prévu', ''],
        ['I-4', addDays(today, -1), 'Méditer', 'pour arriver calme à la rencontre', '10 minutes', '40 minutes', 'minimale'],
        ['I-5', addDays(today, -1), 'Ordinateur fermé à 21 h', 'pour mieux dormir', '22 h', '21 h', ''],
        ['I-6', addDays(today, -2), 'Parole juste', 'rencontre difficile à 14 h', 'une pause avant de répondre', 'écouter jusqu\'au bout', 'pleine']
      ],
      Ressentis: [
        ['Mois', 'Texte'],
        [isoDate(new Date(today.getFullYear(), today.getMonth() - 1, 1)).slice(0, 7), 'Ressenti fictif : l\'écran du matin aide à démarrer, je l\'ouvre moins le soir.']
      ],
      'Commun fixes': [
        ['ID', 'Nom', 'Montant', 'Taux taxe (%)', 'Jour paiement', 'Notes'],
        ['CF-1', 'Loyer', 1400, 0, 1, 'Montant fictif'],
        ['CF-2', 'Électricité', 90, 14.975, 15, 'Versements égaux'],
        ['CF-3', 'Internet', 60, 14.975, 20, ''],
        ['CF-4', 'Assurance habitation', 35, 9, 5, '']
      ],
      'Commun dépenses': [
        ['ID', 'Date', 'Marchand', 'Catégorie', 'Montant', 'Source', 'Détails'],
        ['CD-1', dayInCurrentMonth(today, 2), 'Grande surface', 'Épicerie commune', 112.40, 'Carte commune', 'Riz 12,99 | Noix 18,49 | Conserves 14,20 | Fruits 22,10 | Légumes 31,40 | Fromage 13,22'],
        ['CD-2', dayInCurrentMonth(today, 5), 'Épicerie du quartier', 'Épicerie commune', 58.75, 'Carte commune', ''],
        ['CD-3', dayInCurrentMonth(today, 6), 'Quincaillerie', 'Maison', 26.30, 'Compte conjoint', '']
      ],
      'Commun comptes': [
        ['ID', 'Nom', 'Type', 'Solde', 'Échéance', 'Notes'],
        ['CC-1', 'Compte conjoint', 'Compte', 2150, '', 'Solde fictif'],
        ['CC-2', 'Carte commune', 'Carte', 171.15, addDays(today, 4), 'Pas de paiement automatique'],
        ['CC-3', 'Surplus accumulé', 'Surplus', 850, '', 'À décider à deux']
      ],
      Objectifs: [
        ['ID', 'Nom', 'Cible', 'Actuel', 'Échéance', 'Notes'],
        ['O-1', 'Mise de fonds maison', 40000, 12500, '2029-06-30', 'Montants fictifs'],
        ['O-2', 'Remplacement de la voiture', 15000, 3200, '2028-12-31', '']
      ],
      Placements: [
        ['ID', 'Nom', 'Type', 'Valeur', 'Date', 'Notes'],
        ['PL-1', 'Épargne maison', 'Compte d\'épargne', 12500, t, 'Fictif'],
        ['PL-2', 'Retraite', 'Fonds', 21000, t, 'Fictif']
      ],
      Démarches: [
        ['ID', 'Ordre', 'Titre', 'Type', 'Quoi faire', 'Qui appeler', 'Numéro', 'Quoi dire', 'État', 'Relancer le', 'Source'],
        ['DM-1', 1, 'Ouvrir le compte d\'épargne maison', 'Financière', 'Appeler avant midi pour prendre rendez-vous.', 'Conseiller à la caisse', '1 800 555-0100', 'Deux questions : les frais du compte et le délai d\'ouverture.', 'À faire', '', 'Plan financier (fictif)'],
        ['DM-2', 2, 'Remboursement syndical de l\'escalade', 'Personnelle', 'Envoyer le reçu de l\'abonnement.', 'Syndicat', '', 'Demande de remboursement des activités physiques.', 'À faire', '', ''],
        ['DM-3', 3, 'Vérifier l\'avis de cotisation', 'Financière', 'Comparer avec la déclaration.', '', '', '', 'En attente', addDays(today, 10), 'Plan financier (fictif)'],
        ['DM-4', 4, 'Relancer la compagnie d\'assurance', 'Personnelle', 'Demander où en est le dossier.', 'Service à la clientèle', '1 800 555-0199', 'Numéro de dossier noté dans le Sheet.', 'En attente', addDays(today, -1), ''],
        ['DM-5', 5, 'Mettre à jour le budget de l\'épicerie', 'Financière', '', '', '', '', 'Fait', '', '']
      ],
      Calendriers: [
        ['Domaine', 'Couleur', 'ID calendrier'],
        ['Travail', '#3D7394', ''],
        ['Spiritualité', '#6E5B9A', ''],
        ['Sport', '#3B7A57', ''],
        ['Personnel', '#5A6E65', 'principal'],
        ['Commun', '#C0703A', ''],
        ['Gabriel', '#A0527D', '']
      ],
      Météo: [
        ['Date', 'Résumé', 'Max', 'Min', 'Précipitations (%)', 'Transport', 'Raison', 'Départ', 'Lever', 'Coucher', 'Matin', 'Soir'],
        [t, 'Ensoleillé', 9, 1, 10, 'marche', 'beau temps', '07:25', '06:15', '22:15', 'Ensoleillé, 3 °C', 'Nuageux par moments, 8 °C'],
        [addDays(today, 1), 'Pluie l\'après-midi', 6, 2, 70, 'voiture', 'pluie', '07:35', '06:25', '22:25', 'Nuageux par moments, 3 °C', 'Pluie, 5 °C, 70 % de risque']
      ],
      Dettes: [
        ['ID', 'Date', 'Personne', 'Sens', 'Montant', 'État', 'Note'],
        ['DT-1', addDays(today, -12), 'Alex', 'On me doit', 40, 'À payer', 'Souper au resto, sa part'],
        ['DT-2', addDays(today, -5), 'Sam', 'Je dois', 25, 'À payer', 'Billet de spectacle'],
        ['DT-3', addDays(today, -30), 'Alex', 'On me doit', 15, 'Payé', '']
      ],
      Méditations: [
        ['Date', 'Minutes', 'Version', 'Notes'],
        [addDays(today, -1), 15, 'minimale', 'Réveil tardif après une soirée de programmation'],
        [addDays(today, -2), 40, 'pleine', ''],
        [addDays(today, -3), 25, 'minimale', '']
      ],
      'Méditations guidées': [
        ['ID', 'Méditation', 'Ordre', 'Minutes', 'Titre', 'Texte'],
        ['MG-1', 'Respiration (exemple fictif)', 1, 2, 'Arriver', 'Je m\'assois confortablement et je laisse la journée se déposer.'],
        ['MG-2', 'Respiration (exemple fictif)', 2, 5, 'Suivre le souffle', 'Je porte attention à la sensation de l\'air qui entre et qui sort. Si je pars dans mes pensées, je reviens.'],
        ['MG-3', 'Respiration (exemple fictif)', 3, 1, 'Dédier', 'Je souhaite que ce calme profite aussi aux autres.']
      ],
      Citations: [
        ['ID', 'Texte', 'Livre', 'Chapitre', 'Page']
      ],
      Centre: [
        ['ID', 'Date', 'Début', 'Fin', 'Activité', 'Prix', 'Notes'],
        ['CE-1', addDays(today, 0), '18:00', '18:30', 'Méditation guidée', '3 $', 'Exemple fictif'],
        ['CE-2', addDays(today, 1), '16:00', '17:15', 'Prières pour tous', 'Gratuit', ''],
        ['CE-3', addDays(today, 3), '10:00', '11:15', 'Cours et méditation : un sujet d\'exemple', '12 $', 'Exemple fictif'],
        ['CE-4', addDays(today, 9), '09:00', '17:00', 'Journée retraite', '', 'Bienvenue à tous']
      ],
      Sport: [
        ['Date', 'Activité', 'Version', 'Minutes', 'Notes'],
        [addDays(today, -2), 'Escalade', 'pleine', 90, ''],
        [addDays(today, -1), 'Exercices au travail', 'minimale', 5, '3 tractions, 10 pompes'],
        [addDays(today, -1), 'Yoga', 'minimale', 20, 'DVD, séance douce'],
        [addDays(today, -6), 'Escalade', 'minimale', 30, 'Séance courte']
      ],
      Repas: [
        ['ID', 'Nom', 'Description', 'Photo', 'Ingrédients', 'Étapes', 'Notes', 'Ajouté le', 'Source', 'Analysé'],
        ['RP-1', 'Cari de lentilles et courge', 'Doux et réconfortant.', 'demo', 'Lentilles corail, 1 tasse\nCourge musquée, 2 tasses en cubes\nLait de coco, 1 boîte\nOignon, ail, gingembre\nPâte de cari, 2 c. à soupe\nRiz brun', 'Faire revenir l\'oignon, l\'ail et le gingembre.\nAjouter la pâte de cari, la courge et les lentilles.\nCouvrir d\'eau et de lait de coco, mijoter 25 minutes.\nServir sur le riz.', '', addDays(today, -20), 'Photo', 'oui'],
        ['RP-2', 'Tofu croustillant et légumes rôtis', 'Tofu ferme, carottes, betteraves, sauce tahini.', 'demo', 'Tofu ferme\nCarottes\nBetteraves\nTahini, citron, ail', 'Rôtir les légumes 35 minutes à 425 °F.\nDorer le tofu à la poêle.\nNapper de sauce tahini.', '', addDays(today, -15), 'Fiche de recettes aimée', 'oui'],
        ['RP-3', 'Chili aux haricots', 'Haricots noirs, maïs, poivrons, épices.', 'demo', 'Haricots noirs\nMaïs\nPoivrons\nTomates en dés\nCumin, paprika fumé', '', '', addDays(today, -8), 'Photo', 'oui'],
        ['RP-4', 'Photo à décrire', '', 'demo', '', '', '', addDays(today, -1), 'Photo', 'non']
      ],
      'Plan semaine': [
        ['Date', 'Moment', 'Repas', 'Notes'],
        [t, 'Souper', 'Chili aux haricots', 'Reste pour le dîner'],
        [addDays(today, 1), 'Souper', 'Cari de lentilles et courge', ''],
        [addDays(today, 2), 'Souper', 'Soupe aux pois chiches et chou', 'Nouveauté'],
        [addDays(today, 3), 'Souper', 'Tofu croustillant et légumes rôtis', '']
      ],
      Épicerie: [
        ['ID', 'Article', 'Rayon', 'Magasin', 'Coché', 'Nouveauté'],
        ['E-1', 'Lentilles corail', 'Vrac', 'Épicerie du quartier', 'non', 'non'],
        ['E-2', 'Courge musquée', 'Fruits et légumes', 'Épicerie du quartier', 'non', 'non'],
        ['E-3', 'Chou vert', 'Fruits et légumes', 'Épicerie du quartier', 'oui', 'non'],
        ['E-4', 'Tofu ferme', 'Réfrigérés', 'Épicerie du quartier', 'non', 'non'],
        ['E-5', 'Tempeh', 'Réfrigérés', 'Épicerie du quartier', 'non', 'oui'],
        ['E-6', 'Riz brun (gros format)', 'Sec', 'Entrepôt', 'non', 'non'],
        ['E-7', 'Noix mélangées (gros format)', 'Sec', 'Entrepôt', 'non', 'non']
      ],
      Relation: [
        ['ID', 'Date', 'Voix', 'Texte', 'Reformulation', 'Statut'],
        ['RL-1', addDays(today, -3), 'Selon moi', 'Demande fictive : ranger l\'ordinateur pendant le souper.', 'Du point de vue de l\'autre : le souper est un moment pour se parler, sans écran.', 'Devenue intention'],
        ['RL-2', addDays(today, -3), 'Selon l\'autre', 'Version fictive de l\'autre personne, relue et acceptée.', '', 'Relu']
      ],
      Sommeil: [
        ['Date', 'Médicament', 'Coucher', 'Lever', 'Qualité', 'Notes'],
        [addDays(today, -1), 'oui', '23:40', '06:30', 'moyenne', 'Programmation tard'],
        [addDays(today, -2), 'oui', '22:15', '06:20', 'bonne', ''],
        [addDays(today, -3), 'non', '22:45', '07:00', 'bonne', 'Congé']
      ],
      Programmation: [
        ['Date', 'Minutes', 'Heure de fin', 'Notes'],
        [addDays(today, -1), 150, '23:20', ''],
        [addDays(today, -2), 60, '21:30', '']
      ],
      Écrans: [
        ['Date', 'Minutes', 'Déverrouillages', 'Applis principales', 'Dernière utilisation', 'Source'],
        [addDays(today, -1), 185, 64, 'Navigateur, Messages', '22:40', 'Exemple fictif'],
        [addDays(today, -2), 140, 51, 'Musique, Cartes', '21:55', 'Exemple fictif']
      ],
      Bilans: [
        ['Date', 'Titre', 'Résumé'],
        [addDays(today, -1), 'Journée calme', 'Exemple de résumé fictif : marche le matin, travail tranquille, souper simple. Ce qui en ressort : se coucher un peu plus tôt.'],
        [addDays(today, -3), 'Belle soirée', 'Exemple fictif : méditation de 10 minutes, appel à un ami, lecture avant de dormir.']
      ],
      Pensées: [
        ['ID', 'Ordre', 'Texte', 'Date ajout', 'Source', 'Pour le', 'Moment'],
        ['P-1', 1, 'Une seule chose à la fois : la prochaine action suffit pour aujourd\'hui.', t, 'Conseil de Sélian', t, 'matin'],
        ['P-2', 2, 'Une journée sautée n\'efface rien : on repart d\'aujourd\'hui.', t, 'Conseil de Sélian', t, 'soir']
      ],
      Réglages: [
        ['Clé', 'Valeur', 'Description'],
        ['prenom', 'Jonathan', 'Prénom affiché sur Aujourd\'hui'],
        ['theme', 'sauge', 'sauge, lavande, sable ou ocean'],
        ['taille_texte', 'normal', 'normal ou grand'],
        ['afficher_coussin', 'non', 'Afficher la carte repliée du coussin'],
        ['seuil_jours_coussin', '30', 'Jours minimaux d\'historique'],
        ['carte_jour_releve', 27, 'Carte commune : jour du relevé'],
        ['carte_delai_paiement_jours', 23, 'Carte commune : jours avant la date limite'],
        ['lien_claude', 'https://claude.ai/new', 'Lien du bouton Claude (ouvre l\'application Claude)'],
        ['lien_gemini', 'https://gemini.google.com/app', 'Lien du bouton Gemini (ou lien d\'un Gem dédié)'],
        ['assistant_defaut', 'choix', 'Assistant ouvert par le micro : claude, gemini ou choix'],
        ['part_moi', '55', 'Part au compte conjoint, en % (fictif en démo)'],
        ['nom_partenaire', 'l\'autre personne', 'Nom affiché dans Commun et Relation'],
        ['date_paye_connue', addDays(today, -4), 'Une date de paye passée, pour repérer les mois à trois payes'],
        ['seuil_achat_reflexion', '50', 'Achat non prévu au-delà duquel on propose 48 h de réflexion'],
        ['heure_preparer_demain', '18:00', 'Heure où Aujourd\'hui montre demain'],
        ['heure_routine_soir', '21:00', 'Heure de la routine du soir (thème sombre)'],
        ['theme_soir', 'auto', 'auto ou non'],
        ['objectif_escalade_semaine', '2', 'Séances d\'escalade visées par semaine'],
        ['repere_programmation_h', '8', 'Repère hebdomadaire de programmation, en heures']
      ]
    };
  }

  // Illustration douce intégrée pour le mode démo (aucune image externe requise)
  const DEMO_IMAGE_SVG = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 320">' +
    '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
    '<stop offset="0%" stop-color="#DCEAE2"/><stop offset="55%" stop-color="#EDF3EE"/><stop offset="100%" stop-color="#F6E8DC"/>' +
    '</linearGradient></defs>' +
    '<rect width="800" height="320" fill="url(#g)"/>' +
    '<circle cx="650" cy="86" r="56" fill="#F9DFC4" opacity="0.85"/>' +
    '<path d="M0 240 Q 200 180 420 230 T 800 210 L 800 320 L 0 320 Z" fill="#A5C4B2" opacity="0.55"/>' +
    '<path d="M0 270 Q 240 220 500 265 T 800 250 L 800 320 L 0 320 Z" fill="#6D977E" opacity="0.45"/>' +
    '</svg>'
  );

  const api = { createDemoData: createDemoData, DEMO_IMAGE_SVG: DEMO_IMAGE_SVG };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.DemoData = api;
})(typeof window !== 'undefined' ? window : globalThis);
