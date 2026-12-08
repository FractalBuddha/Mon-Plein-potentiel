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
        ['Épicerie', '🛒', 320],
        ['Restaurants et livraisons', '🍜', 120],
        ['Transport et essence', '🚲', 110],
        ['Loisirs', '🧗', 120],
        ['Achats divers', '🛍️', 100]
      ],
      Dépenses: [
        ['ID', 'Date', 'Marchand', 'Catégorie', 'Montant', 'Type', 'No facture', 'Détails', 'Fichier source'],
        ['D-101', dayInCurrentMonth(today, 1), 'Épicerie du quartier', 'Épicerie', 64.20, 'Courant', 'FAC-002', 'Lentilles 3,49 | Tofu ferme 4,29 | Courge musquée 3,80 | Pommes 5,99 | Riz brun 6,49 | Légumes de saison 18,40 | Yogourt 5,49 | Pain 4,25 | Noix 12,00', ''],
        ['D-102', dayInCurrentMonth(today, 2), 'Café près du cégep', 'Restaurants et livraisons', 6.75, 'Courant', '', '', ''],
        ['D-103', dayInCurrentMonth(today, 3), 'Station-service', 'Transport et essence', 38.00, 'Courant', '', '', ''],
        ['D-104', dayInCurrentMonth(today, 4), 'Librairie', 'Loisirs', 24.95, 'Courant', '', '', ''],
        ['D-105', dayInCurrentMonth(today, 5), 'Marché', 'Épicerie', 22.60, 'Courant', '', '', ''],
        ['D-091', dayInPrevMonth(today, 8), 'Épicerie du quartier', 'Épicerie', 71.30, 'Courant', 'FAC-001', '', ''],
        ['D-092', dayInPrevMonth(today, 14), 'Restaurant végé', 'Restaurants et livraisons', 31.50, 'Courant', '', '', ''],
        ['D-093', dayInPrevMonth(today, 20), 'Quincaillerie', 'Achats divers', 18.40, 'Courant', '', '', '']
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
        ['A-5', addDays(today, 9), '', 'Payer la carte commune', 'À faire', 'Pas de paiement automatique', 'Finances']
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
        ['I-3', t, 'Pas d\'achat impulsif', 'pour garder de la marge ce mois-ci', 'attendre 48 h avant un achat de plus de 50 $', 'aucun achat non prévu', '']
      ],
      Pensées: [
        ['ID', 'Ordre', 'Texte', 'Date ajout', 'Source'],
        ['P-1', 1, 'Une seule chose à la fois : la prochaine action suffit pour aujourd\'hui.', t, 'Conseil de Sélian'],
        ['P-2', 2, 'Une journée sautée n\'efface rien : on repart d\'aujourd\'hui.', t, 'Conseil de Sélian']
      ],
      Réglages: [
        ['Clé', 'Valeur', 'Description'],
        ['prenom', '', 'Prénom affiché sur Aujourd\'hui (vide en démo)'],
        ['theme', 'sauge', 'sauge, lavande, sable ou ocean'],
        ['taille_texte', 'normal', 'normal ou grand'],
        ['afficher_coussin', 'non', 'Afficher la carte repliée du coussin'],
        ['seuil_jours_coussin', '30', 'Jours minimaux d\'historique'],
        ['lien_claude', 'https://claude.ai/projects', 'Projet Claude de l\'application']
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
