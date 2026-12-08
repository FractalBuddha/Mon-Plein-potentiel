/**
 * Mon plein potentiel — Backend API Google Apps Script (PWA)
 *
 * Sécurité & robustesse :
 * - Permissions minimales (spreadsheets.currentonly + drive.readonly)
 * - Authentification par jeton secret stocké dans ScriptProperties (API_TOKEN)
 * - LockService sur toutes les écritures pour éviter les conflits
 * - Portes d'écriture strictement limitées (ne touche jamais Dépenses, Revenus, Comptes, Instructions)
 * - Claude écrit dans le Sheet ; l'app ne modifie que quelques champs permis
 * - N'expose jamais les onglets sensibles (Instructions, Interface)
 */

const EXCLUDED_SHEETS = ['Interface', 'Instructions', 'Résumé du mois'];
const ALLOWED_REGLAGES = ['theme', 'taille_texte', 'afficher_coussin', 'ordre_tuiles'];

/**
 * Menu personnalisé dans Google Sheets pour installer en 2 clics.
 */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('☀️ Mon plein potentiel')
    .addItem('1. Initialiser les onglets et formules', 'initialiserModele')
    .addItem('2. Créer le lien magique 1-clic (téléphone)', 'afficherLienConnexion')
    .addSeparator()
    .addItem('Régénérer la clé secrète (si téléphone perdu)', 'regenererCleSecrete')
    .addToUi();
}

/**
 * Endpoint GET : lecture des données ou d'une image aléatoire de « Belles images ».
 */
function doGet(e) {
  try {
    const params = (e && e.parameter) ? e.parameter : {};
    if (!verifierJeton_(params.token)) {
      return jsonResponse_({ ok: false, error: 'Clé de connexion invalide.' });
    }

    const action = params.action || 'data';
    if (action === 'ping') {
      return jsonResponse_({ ok: true, status: 'ready', version: '2.0' });
    }
    if (action === 'image') {
      return jsonResponse_(getRandomImage_());
    }
    if (action === 'data') {
      return jsonResponse_({ ok: true, data: getData_() });
    }
    return jsonResponse_({ ok: false, error: 'Action inconnue.' });
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

/**
 * Endpoint POST : portes d'écriture encadrées (Content-Type: text/plain pour éviter le preflight CORS).
 */
function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const body = JSON.parse(raw);

    if (!verifierJeton_(body.token)) {
      return jsonResponse_({ ok: false, error: 'Clé de connexion invalide.' });
    }

    if (!lock.tryLock(10000)) {
      return jsonResponse_({ ok: false, error: 'Le fichier est occupé, réessaie dans un instant.' });
    }

    let result;
    switch (body.action) {
      case 'setBudget':
        result = setBudget_(body.categorie, body.montant);
        break;
      case 'setFixe':
        result = setFixe_(body.id, body.nom, body.montant, body.tauxTaxe);
        break;
      case 'toggleAgenda':
        result = toggleAgenda_(body.id, body.titre, body.statut);
        break;
      case 'promotePensee':
        result = promotePensee_(body.id, body.texte);
        break;
      case 'setReglage':
        result = setReglage_(body.cle, body.valeur);
        break;
      case 'setIntention':
        result = setIntention_(body.id, body.faite);
        break;
      case 'setAction':
        result = setAction_(body.id, body.statut);
        break;
      default:
        return jsonResponse_({ ok: false, error: 'Action d\'écriture non autorisée.' });
    }

    return jsonResponse_({ ok: true, result: result, data: getData_() });
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err && err.message ? err.message : err) });
  } finally {
    try { lock.releaseLock(); } catch (_) {}
  }
}

/* ============================================================================
 * LECTURE DES DONNÉES
 * ========================================================================== */

function getData_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const tz = ss.getSpreadsheetTimeZone() || 'America/Toronto';
  const out = {};

  ss.getSheets().forEach(function (sh) {
    const name = sh.getName();
    if (EXCLUDED_SHEETS.indexOf(name) !== -1) return;

    const lastRow = sh.getLastRow();
    const lastCol = sh.getLastColumn();
    if (lastRow === 0 || lastCol === 0) {
      out[name] = [];
      return;
    }

    const values = sh.getRange(1, 1, lastRow, lastCol).getValues();
    const headers = values[0].map(String);
    out[name] = values.map(function (row) {
      return row.map(function (cell, c) {
        if (cell instanceof Date) {
          // Les colonnes « Heure » sont rendues en HH:mm, les autres en date ISO
          const isHeure = /^heure/i.test(headers[c] || '');
          return Utilities.formatDate(cell, tz, isHeure ? 'HH:mm' : 'yyyy-MM-dd');
        }
        return cell;
      });
    });
  });

  return out;
}

/**
 * Lit une photo au hasard dans le dossier Drive « Belles images » (lecture seule).
 * Utilise getThumbnail() en priorité pour charger vite même pour les grosses photos de téléphone.
 */
function getRandomImage_() {
  try {
    const folderId = getReglageValue_('dossier_belles_images');
    if (!folderId) {
      return { ok: true, dataUrl: null, reason: 'no_folder_configured' };
    }

    const folder = DriveApp.getFolderById(String(folderId).trim());
    const files = folder.getFiles();
    const images = [];
    const allowedMime = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

    while (files.hasNext()) {
      const f = files.next();
      if (allowedMime.indexOf(f.getMimeType()) !== -1) {
        images.push(f);
      }
    }

    if (!images.length) {
      return { ok: true, dataUrl: null, reason: 'empty_folder' };
    }

    const chosen = images[Math.floor(Math.random() * images.length)];
    let blob = null;

    // Priorité à la miniature Drive (rapide, légère, sans UrlFetchApp)
    try {
      blob = chosen.getThumbnail();
    } catch (_) {
      blob = null;
    }

    // Repli sur le fichier original seulement s'il fait <= 750 Ko
    if (!blob && chosen.getSize() <= 750 * 1024) {
      blob = chosen.getBlob();
    }

    if (!blob) {
      return { ok: true, dataUrl: null, reason: 'image_too_large_no_thumbnail' };
    }

    const mime = blob.getContentType() || chosen.getMimeType() || 'image/jpeg';
    const b64 = Utilities.base64Encode(blob.getBytes());
    return {
      ok: true,
      name: chosen.getName(),
      dataUrl: 'data:' + mime + ';base64,' + b64
    };
  } catch (err) {
    return { ok: true, dataUrl: null, reason: String(err && err.message ? err.message : err) };
  }
}

/* ============================================================================
 * PORTES D'ÉCRITURE ENCADRÉES
 * ========================================================================== */

function setBudget_(categorie, montant) {
  if (!categorie) throw new Error('Catégorie manquante.');
  const sh = getSheetOrThrow_('Budgets');
  const data = sh.getDataRange().getValues();
  const headers = data[0].map(String);
  const colCat = findCol_(headers, ['Catégorie', 'Categorie']);
  const colBudget = findCol_(headers, ['Budget mensuel', 'Budget']);
  if (colCat === -1 || colBudget === -1) throw new Error('Colonnes Budgets introuvables.');

  for (let i = 1; i < data.length; i++) {
    if (String(data[i][colCat]).trim().toLowerCase() === String(categorie).trim().toLowerCase()) {
      const val = (montant === '' || montant === null || montant === undefined) ? '' : Number(montant);
      if (val !== '' && (isNaN(val) || val < 0)) throw new Error('Montant invalide.');
      sh.getRange(i + 1, colBudget + 1).setValue(val);
      return { categorie: categorie, montant: val };
    }
  }
  throw new Error('Catégorie introuvable : ' + categorie);
}

function setFixe_(id, nom, montant, tauxTaxe) {
  const sh = getSheetOrThrow_('Fixes');
  const data = sh.getDataRange().getValues();
  const headers = data[0].map(String);
  const colId = findCol_(headers, ['ID']);
  const colNom = findCol_(headers, ['Nom', 'Description']);
  const colMontant = findCol_(headers, ['Montant', 'Montant avant taxes']);
  const colTaux = findCol_(headers, ['Taux taxe (%)', 'Taux taxe']);

  if (colNom === -1 || colMontant === -1) throw new Error('Colonnes Fixes introuvables.');

  const num = Number(montant);
  if (isNaN(num) || num < 0) throw new Error('Montant invalide.');

  for (let i = 1; i < data.length; i++) {
    const matchId = id && colId !== -1 && String(data[i][colId]).trim() === String(id).trim();
    const matchNom = nom && String(data[i][colNom]).trim().toLowerCase() === String(nom).trim().toLowerCase();
    if (matchId || matchNom) {
      sh.getRange(i + 1, colMontant + 1).setValue(num);
      if (colTaux !== -1 && tauxTaxe !== undefined && tauxTaxe !== null && tauxTaxe !== '') {
        const t = Number(tauxTaxe);
        if (!isNaN(t) && t >= 0 && t <= 30) {
          sh.getRange(i + 1, colTaux + 1).setValue(t);
        }
      }
      return { nom: data[i][colNom], montant: num };
    }
  }
  throw new Error('Dépense fixe introuvable.');
}

function toggleAgenda_(id, titre, statut) {
  const sh = getSheetOrThrow_('Agenda');
  const data = sh.getDataRange().getValues();
  const headers = data[0].map(String);
  const colId = findCol_(headers, ['ID']);
  const colTitre = findCol_(headers, ['Titre', 'Événement', 'Description']);
  const colStatut = findCol_(headers, ['Statut']);
  if (colTitre === -1 || colStatut === -1) throw new Error('Colonnes Agenda introuvables.');

  const nextStatut = (statut === 'À faire' || statut === 'Fait') ? statut : 'Fait';

  for (let i = 1; i < data.length; i++) {
    const matchId = id && colId !== -1 && String(data[i][colId]).trim() === String(id).trim();
    const matchTitre = titre && String(data[i][colTitre]).trim() === String(titre).trim();
    if (matchId || matchTitre) {
      sh.getRange(i + 1, colStatut + 1).setValue(nextStatut);
      return { titre: data[i][colTitre], statut: nextStatut };
    }
  }
  throw new Error('Élément d\'agenda introuvable.');
}

function promotePensee_(id, texte) {
  const sh = getSheetOrThrow_('Pensées');
  const data = sh.getDataRange().getValues();
  if (data.length <= 1) return { updated: false };

  const headers = data[0].map(String);
  const colId = findCol_(headers, ['ID']);
  const colOrdre = findCol_(headers, ['Ordre']);
  const colTexte = findCol_(headers, ['Texte', 'Pensée']);
  if (colOrdre === -1 || colTexte === -1) throw new Error('Colonnes Pensées introuvables.');

  const rows = [];
  let chosenIdx = -1;
  for (let i = 1; i < data.length; i++) {
    const txt = String(data[i][colTexte]).trim();
    if (!txt) continue;
    const matchId = id && colId !== -1 && String(data[i][colId]).trim() === String(id).trim();
    const matchTxt = texte && txt === String(texte).trim();
    if (chosenIdx === -1 && (matchId || matchTxt)) {
      chosenIdx = rows.length;
    }
    rows.push({ rowIndex: i + 1, ordre: Number(data[i][colOrdre]) || (i + 10) });
  }

  if (chosenIdx === -1) throw new Error('Pensée introuvable.');

  const chosen = rows.splice(chosenIdx, 1)[0];
  rows.sort(function (a, b) { return a.ordre - b.ordre; });
  rows.unshift(chosen);

  rows.forEach(function (item, idx) {
    sh.getRange(item.rowIndex, colOrdre + 1).setValue(idx + 1);
  });

  return { updated: true };
}

/** Coche la version minimale ou pleine d'une intention (valeur vide = décoché). */
function setIntention_(id, faite) {
  const sh = getSheetOrThrow_('Intentions');
  const data = sh.getDataRange().getValues();
  const headers = data[0].map(String);
  const colId = findCol_(headers, ['ID']);
  const colFaite = findCol_(headers, ['Faite']);
  if (colId === -1 || colFaite === -1) throw new Error('Colonnes Intentions introuvables.');
  const val = (faite === 'minimale' || faite === 'pleine') ? faite : '';
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][colId]).trim() === String(id).trim()) {
      sh.getRange(i + 1, colFaite + 1).setValue(val);
      return { id: id, faite: val };
    }
  }
  throw new Error('Intention introuvable.');
}

/** Marque une action comme faite (ou la remet à faire). */
function setAction_(id, statut) {
  const sh = getSheetOrThrow_('Actions');
  const data = sh.getDataRange().getValues();
  const headers = data[0].map(String);
  const colId = findCol_(headers, ['ID']);
  const colStatut = findCol_(headers, ['Statut']);
  if (colId === -1 || colStatut === -1) throw new Error('Colonnes Actions introuvables.');
  const val = statut === 'Fait' ? 'Fait' : 'À faire';
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][colId]).trim() === String(id).trim()) {
      sh.getRange(i + 1, colStatut + 1).setValue(val);
      return { id: id, statut: val };
    }
  }
  throw new Error('Action introuvable.');
}

function setReglage_(cle, valeur) {
  if (ALLOWED_REGLAGES.indexOf(cle) === -1) {
    throw new Error('Réglage non modifiable depuis l\'app : ' + cle);
  }
  const sh = getSheetOrThrow_('Réglages');
  const data = sh.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]).trim() === cle) {
      sh.getRange(i + 1, 2).setValue(String(valeur));
      return { cle: cle, valeur: valeur };
    }
  }
  sh.appendRow([cle, String(valeur), 'Modifié depuis l\'app']);
  return { cle: cle, valeur: valeur };
}

/* ============================================================================
 * SÉCURITÉ & UTILITAIRES
 * ========================================================================== */

function getOrCreateToken_() {
  const props = PropertiesService.getScriptProperties();
  let token = props.getProperty('API_TOKEN');
  if (!token) {
    token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 8);
    props.setProperty('API_TOKEN', token);
  }
  return token;
}

function verifierJeton_(candidate) {
  const expected = PropertiesService.getScriptProperties().getProperty('API_TOKEN');
  if (!expected || !candidate) return false;
  const a = String(candidate);
  const b = String(expected);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function getReglageValue_(cle) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName('Réglages');
  if (!sh) return '';
  const data = sh.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]).trim() === cle) {
      return String(data[i][1] || '').trim();
    }
  }
  return '';
}

function getSheetOrThrow_(name) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sh) throw new Error('Onglet manquant : ' + name);
  return sh;
}

function findCol_(headers, names) {
  const lower = headers.map(function (h) { return h.trim().toLowerCase(); });
  for (let i = 0; i < names.length; i++) {
    const idx = lower.indexOf(names[i].toLowerCase());
    if (idx !== -1) return idx;
  }
  return -1;
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/* ============================================================================
 * INSTALLATION AUTOMATIQUE DU GOOGLE SHEET (1 CLIC)
 * ========================================================================== */

function initialiserModele() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ss.setSpreadsheetLocale('fr_CA');
  ss.setSpreadsheetTimeZone('America/Toronto');

  const schemas = [
    {
      name: 'Résumé du mois',
      color: '#5B8A72',
      headers: ['Indicateur', 'Montant ($)', 'Explication'],
      rows: [
        ['Revenus du mois (deux payes)', '=SUMIF(Revenus!D2:D,"Mensuel",Revenus!C2:C)+2*SUMIF(Revenus!D2:D,"Aux deux semaines",Revenus!C2:C)', 'Revenus mensuels + deux payes aux deux semaines'],
        ['Entrées extras reçues ce mois-ci', '=SUMIFS(Prévus!E2:E,Prévus!C2:C,"Entrée",Prévus!G2:G,"Fait",Prévus!B2:B,">="&TEXT(EOMONTH(TODAY(),-1)+1,"yyyy-mm-dd"),Prévus!B2:B,"<="&TEXT(EOMONTH(TODAY(),0),"yyyy-mm-dd"))', 'Extras marqués Fait dans Prévus'],
        ['Dépenses fixes (taxes incluses)', '=SUMPRODUCT(Fixes!C2:C,(1+Fixes!D2:D/100))', 'Contribution au commun, téléphone, abonnements, assurances, épargnes'],
        ['Dépenses courantes ce mois-ci', '=SUMIFS(Dépenses!E2:E,Dépenses!F2:F,"Courant",Dépenses!B2:B,">="&TEXT(EOMONTH(TODAY(),-1)+1,"yyyy-mm-dd"),Dépenses!B2:B,"<="&TEXT(EOMONTH(TODAY(),0),"yyyy-mm-dd"))', 'Dépenses du mois courant'],
        ['Dépenses prévues à venir ce mois-ci (max)', '=SUMIFS(Prévus!F2:F,Prévus!C2:C,"Dépense",Prévus!G2:G,"Prévu",Prévus!B2:B,">="&TEXT(EOMONTH(TODAY(),-1)+1,"yyyy-mm-dd"),Prévus!B2:B,"<="&TEXT(EOMONTH(TODAY(),0),"yyyy-mm-dd"))', 'Réservé par prudence (montant max)'],
        ['IL TE RESTE CE MOIS-CI', '=B2+B3-B4-B5-B6', 'Chiffre clé que Claude lit en 1 appel']
      ]
    },
    {
      name: 'Dépenses',
      color: '#4A90A4',
      headers: ['ID', 'Date', 'Marchand', 'Catégorie', 'Montant', 'Type', 'No facture', 'Détails', 'Fichier source'],
      rows: []
    },
    {
      name: 'Fixes',
      color: '#6C7A89',
      headers: ['ID', 'Nom', 'Montant', 'Taux taxe (%)', 'Jour paiement', 'Notes'],
      rows: []
    },
    {
      name: 'Revenus',
      color: '#5B8A72',
      headers: ['ID', 'Nom', 'Montant', 'Fréquence', 'Jour dépôt', 'Notes'],
      rows: []
    },
    {
      name: 'Comptes',
      color: '#7F8C8D',
      headers: ['ID', 'Nom', 'Type', 'Solde', 'Date relevé', 'Notes'],
      rows: []
    },
    {
      name: 'Budgets',
      color: '#D9822B',
      headers: ['Catégorie', 'Icône', 'Budget mensuel'],
      rows: [
        ['Épicerie', '🛒', ''],
        ['Restaurants et livraisons', '🍜', ''],
        ['Transport et essence', '🚲', ''],
        ['Loisirs', '🧗', ''],
        ['Achats divers', '🛍️', '']
      ]
    },
    {
      name: 'Prévus',
      color: '#8E6C88',
      headers: ['ID', 'Date', 'Type', 'Description', 'Montant min', 'Montant max', 'Statut'],
      rows: []
    },
    {
      name: 'Agenda',
      color: '#3B7A9E',
      headers: ['ID', 'Date', 'Heure', 'Titre', 'Statut', 'Notes', 'Domaine'],
      rows: []
    },
    {
      name: 'Actions',
      color: '#4A7C64',
      headers: ['ID', 'Ordre', 'Action', 'Détail', 'Domaine', 'Statut'],
      rows: []
    },
    {
      name: 'Intentions',
      color: '#E6A23C',
      headers: ['ID', 'Date', 'Intention', 'Raison', 'Version minimale', 'Version pleine', 'Faite'],
      rows: []
    },
    {
      name: 'Pensées',
      color: '#C27BA0',
      headers: ['ID', 'Ordre', 'Texte', 'Date ajout', 'Source'],
      rows: [
        ['P-1', 1, 'Une seule chose à la fois : la prochaine action suffit pour aujourd\'hui.', Utilities.formatDate(new Date(), 'America/Toronto', 'yyyy-MM-dd'), 'Conseil de Sélian']
      ]
    },
    {
      name: 'Instructions',
      color: '#5C6BC0',
      headers: ['Date', 'Consigne', 'Source'],
      rows: [
        [Utilities.formatDate(new Date(), 'America/Toronto', 'yyyy-MM-dd'), 'Ton doux et factuel, sans jugement : des faits situés, pas de pourcentages ni de séries brisées.', 'Départ'],
        [Utilities.formatDate(new Date(), 'America/Toronto', 'yyyy-MM-dd'), 'Rien ne bouge sans accord : proposer, puis attendre un oui avant d\'écrire.', 'Départ'],
        [Utilities.formatDate(new Date(), 'America/Toronto', 'yyyy-MM-dd'), 'Ne jamais recopier de numéro de compte ni l\'adresse d\'un document source.', 'Départ']
      ]
    },
    {
      name: 'Réglages',
      color: '#607D8B',
      headers: ['Clé', 'Valeur', 'Description'],
      rows: [
        ['prenom', 'Jonathan', 'Prénom affiché sur Aujourd\'hui'],
        ['theme', 'sauge', 'Thème visuel : sauge, lavande, sable, ocean'],
        ['taille_texte', 'normal', 'normal ou grand'],
        ['afficher_coussin', 'non', 'oui ou non (section repliée dans Finances)'],
        ['seuil_jours_coussin', '30', 'Nombre minimal de jours d\'historique avant d\'estimer la durée du coussin'],
        ['lien_claude', 'https://claude.ai/projects', 'Lien exact du projet Claude (bouton Parler à Claude)'],
        ['dossier_belles_images', '', 'ID du dossier Google Drive Belles images'],
        ['url_pwa', 'https://fractalbuddha.github.io/Mon-Plein-potentiel/', 'URL GitHub Pages de la PWA (pour générer le lien de connexion)']
      ]
    }
  ];

  schemas.forEach(function (def) {
    let sh = ss.getSheetByName(def.name);
    const isNew = !sh;
    if (!sh) {
      sh = ss.insertSheet(def.name);
    }
    sh.setTabColor(def.color);

    if (isNew || sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, def.headers.length)
        .setValues([def.headers])
        .setFontWeight('bold')
        .setBackground('#EEF2F0')
        .setFontColor('#1F2933');
      sh.setFrozenRows(1);

      if (def.rows.length > 0) {
        sh.getRange(2, 1, def.rows.length, def.headers.length).setValues(def.rows);
      }
      for (let c = 1; c <= def.headers.length; c++) {
        sh.autoResizeColumn(c);
        if (sh.getColumnWidth(c) < 110) sh.setColumnWidth(c, 120);
      }
    }
  });

  // Listes déroulantes utiles
  const shDep = ss.getSheetByName('Dépenses');
  const shBud = ss.getSheetByName('Budgets');
  if (shDep && shBud) {
    const catRule = SpreadsheetApp.newDataValidation().requireValueInRange(shBud.getRange('A2:A50'), true).build();
    shDep.getRange('D2:D500').setDataValidation(catRule);
    const typeRule = SpreadsheetApp.newDataValidation().requireValueInList(['Courant', 'Ponctuel', 'Fixe'], true).build();
    shDep.getRange('F2:F500').setDataValidation(typeRule);
  }

  const shFixes = ss.getSheetByName('Fixes');
  if (shFixes) {
    const taxRule = SpreadsheetApp.newDataValidation().requireValueInList(['0', '9', '14.975'], true).build();
    shFixes.getRange('D2:D100').setDataValidation(taxRule);
  }

  // Supprimer "Feuille 1" / "Sheet1" si elle est vide
  ['Feuille 1', 'Sheet1'].forEach(function (defaultName) {
    const emptySh = ss.getSheetByName(defaultName);
    if (emptySh && emptySh.getLastRow() === 0 && ss.getSheets().length > 1) {
      ss.deleteSheet(emptySh);
    }
  });

  getOrCreateToken_();
  SpreadsheetApp.getUi().alert('✅ Tous les onglets, formules et listes déroulantes sont prêts !');
}

function afficherLienConnexion() {
  const token = getOrCreateToken_();
  const ui = SpreadsheetApp.getUi();
  const pwaUrl = (getReglageValue_('url_pwa') || 'https://fractalbuddha.github.io/Mon-Plein-potentiel/').replace(/\?.*$/, '');

  const resp = ui.prompt(
    'Lien magique 1-clic pour le téléphone',
    'Colle ici l\'URL de déploiement (/exec) obtenue après « Déployer → Nouveau déploiement » :',
    ui.ButtonSet.OK_CANCEL
  );

  if (resp.getSelectedButton() !== ui.Button.OK) return;
  const scriptUrl = resp.getResponseText().trim();
  if (!scriptUrl || scriptUrl.indexOf('/exec') === -1) {
    ui.alert('L\'adresse doit finir par /exec. Vérifie dans Extensions → Apps Script → Gérer les déploiements.');
    return;
  }

  const payload = JSON.stringify({ url: scriptUrl, token: token });
  const encoded = Utilities.base64EncodeWebSafe(payload).replace(/=+$/, '');
  const magicLink = pwaUrl + '?setup=' + encoded;

  ui.alert(
    '✅ Lien magique prêt (1 clic sur le téléphone !)',
    'Envoie ce lien sur ton téléphone et ouvre-le dans Chrome. L\'app va se connecter automatiquement sans rien copier-coller :\n\n' +
    magicLink + '\n\n' +
    '(Ensuite : menu ⋮ → Installer l\'application. Garde ce lien privé.)',
    ui.ButtonSet.OK
  );
}

function regenererCleSecrete() {
  const props = PropertiesService.getScriptProperties();
  const newToken = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 8);
  props.setProperty('API_TOKEN', newToken);
  SpreadsheetApp.getUi().alert('Nouvelle clé générée :\n\n' + newToken + '\n\nL\'ancienne clé ne fonctionne plus.');
}
