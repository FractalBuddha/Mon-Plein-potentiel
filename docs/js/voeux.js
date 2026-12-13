/**
 * Vœux et engagements (Spiritualité). Liste par défaut, résumée en mots simples d'après les présentations
 * classiques de la tradition (Le Chemin joyeux de bonne fortune, Le Vœu de bodhisattva). Un onglet « Vœux »
 * du Google Sheet (ID, Catégorie, Ordre, Vœu, Détail, Source) remplace cette liste s'il existe.
 * À vérifier dans les livres ; les questions se posent à un enseignant du centre.
 */
(function (global) {
  'use strict';
  const CATEGORIES = [
    { id: 'Refuge', titre: 'Refuge', intro: 'Les douze engagements du refuge : six propres à chaque Joyau, six communs aux trois.' },
    { id: 'Pratimoksha', titre: 'Pratimoksha', intro: 'Pour un laïc : les huit préceptes du Mahayana, gardés pour un jour, de l\'aube à l\'aube suivante (Jour des Préceptes).' },
    { id: 'Bodhisattva', titre: 'Bodhisattva', intro: 'Les dix-huit chutes racines à éviter. Les quarante-six chutes secondaires sont dans Le Vœu de bodhisattva.' },
    { id: 'Tantra', titre: 'Tantra', intro: 'Vœux et engagements reçus lors d\'une initiation : chutes racines, chutes secondaires, engagements des cinq familles de Bouddha. À compléter avec ta documentation.' }
  ];
  const L = [
    ['Refuge', 'Ne pas prendre refuge en des dieux du monde ou en des enseignants dont la vue contredit celle de Bouddha.', 'Engagement propre à Bouddha, à abandonner.'],
    ['Refuge', 'Abandonner de nuire aux autres.', 'Engagement propre au Dharma, à abandonner.'],
    ['Refuge', 'Ne pas se laisser entraîner par ceux qui rejettent les enseignements de Bouddha.', 'Engagement propre à la Sangha, à abandonner.'],
    ['Refuge', 'Respecter toute image de Bouddha, qu\'elle soit belle ou modeste.', 'Engagement propre à Bouddha, à pratiquer.'],
    ['Refuge', 'Respecter tout texte de Dharma, même une seule lettre ; ne pas l\'enjamber ni le poser par terre.', 'Engagement propre au Dharma, à pratiquer.'],
    ['Refuge', 'Respecter les membres de la Sangha et les signes de l\'ordination.', 'Engagement propre à la Sangha, à pratiquer.'],
    ['Refuge', 'Se rappeler les qualités des Trois Joyaux et prendre refuge encore et encore.', 'Engagement commun.'],
    ['Refuge', 'Se rappeler leur bonté et offrir la première part de sa nourriture et de sa boisson.', 'Engagement commun.'],
    ['Refuge', 'Avec compassion, encourager les autres à prendre refuge.', 'Engagement commun.'],
    ['Refuge', 'Dans toute activité, faire des offrandes et des prières aux Trois Joyaux, avec confiance.', 'Engagement commun.'],
    ['Refuge', 'Prendre refuge trois fois le jour et trois fois la nuit, en se rappelant les bienfaits.', 'Engagement commun.'],
    ['Refuge', 'Ne jamais abandonner les Trois Joyaux, même en plaisantant ou au prix de sa vie.', 'Engagement commun.'],
    ['Pratimoksha', 'Ne pas tuer.', ''],
    ['Pratimoksha', 'Ne pas voler.', ''],
    ['Pratimoksha', 'Pas d\'activité sexuelle.', ''],
    ['Pratimoksha', 'Ne pas mentir.', ''],
    ['Pratimoksha', 'Ne pas prendre d\'alcool ni d\'autres intoxicants.', ''],
    ['Pratimoksha', 'Ne pas manger aux heures inappropriées : un seul repas, avant midi.', ''],
    ['Pratimoksha', 'Ne pas s\'asseoir sur des sièges hauts ou luxueux.', ''],
    ['Pratimoksha', 'Ne pas chanter ni danser, ne pas porter de bijoux, parfum ou maquillage.', ''],
    ['Bodhisattva', 'Se louer soi-même et rabaisser les autres, par attachement au gain ou au respect.', ''],
    ['Bodhisattva', 'Refuser de donner richesse ou Dharma, par avarice.', ''],
    ['Bodhisattva', 'Ne pas accepter les excuses d\'autrui et lui nuire, par colère.', ''],
    ['Bodhisattva', 'Abandonner le Mahayana et présenter un faux Dharma comme vrai.', ''],
    ['Bodhisattva', 'Prendre les biens des Trois Joyaux.', ''],
    ['Bodhisattva', 'Abandonner le Dharma : rejeter des enseignements de Bouddha.', ''],
    ['Bodhisattva', 'Faire quitter la robe à un ordonné ou lui nuire.', ''],
    ['Bodhisattva', 'Commettre l\'une des cinq actions sans intervalle.', ''],
    ['Bodhisattva', 'Entretenir des vues erronées.', ''],
    ['Bodhisattva', 'Détruire des lieux habités : villes, villages.', ''],
    ['Bodhisattva', 'Enseigner la vacuité à ceux qui ne sont pas prêts.', ''],
    ['Bodhisattva', 'Détourner quelqu\'un du Mahayana.', ''],
    ['Bodhisattva', 'Pousser quelqu\'un à abandonner ses vœux de Pratimoksha.', ''],
    ['Bodhisattva', 'Rabaisser le Hinayana.', ''],
    ['Bodhisattva', 'Prétendre faussement avoir réalisé la vacuité.', ''],
    ['Bodhisattva', 'Accepter des biens volés aux Trois Joyaux.', ''],
    ['Bodhisattva', 'Établir de mauvaises règles qui nuisent aux pratiquants.', ''],
    ['Bodhisattva', 'Abandonner la bodhichitta.', '']
  ];
  const SOURCE_DEFAUT = 'Résumé, à vérifier dans les livres de Guéshé Kelsang Gyatso';
  function lire(raw) {
    const t = raw && raw['Vœux'];
    if (t && t.length > 1) {
      const h = t[0].map(String);
      const c = (n) => h.indexOf(n);
      return t.slice(1).map((r, i) => ({
        id: String(r[c('ID')] || 'VX-' + i), categorie: String(r[c('Catégorie')] || '').trim(), ordre: Number(r[c('Ordre')]) || i + 1,
        texte: String(r[c('Vœu')] || '').trim(), detail: String(r[c('Détail')] || '').trim(), source: String(r[c('Source')] || '').trim()
      })).filter((v) => v.texte).sort((a, b) => a.ordre - b.ordre);
    }
    return L.map((v, i) => ({ id: 'VX-' + (i + 1), categorie: v[0], ordre: i + 1, texte: v[1], detail: v[2], source: SOURCE_DEFAUT }));
  }
  global.VOEUX = { CATEGORIES: CATEGORIES, lire: lire };
})(window);
