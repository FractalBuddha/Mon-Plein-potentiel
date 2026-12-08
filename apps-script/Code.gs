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
const ALLOWED_REGLAGES = ['theme', 'taille_texte', 'afficher_coussin', 'ordre_tuiles', 'theme_soir'];

/**
 * Menu personnalisé dans Google Sheets pour installer en 2 clics.
 */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('☀️ Mon plein potentiel')
    .addItem('1. Initialiser les onglets et formules', 'initialiserModele')
    .addItem('2. Créer le lien magique 1-clic (téléphone)', 'afficherLienConnexion')
    .addItem('3. Activer la préparation de demain (chaque jour vers 18 h)', 'installerDeclencheurs')
    .addItem('Ajouter les nouvelles photos de repas (sans analyse)', 'importerPhotosRepas')
    .addSeparator()
    .addItem('Préparer demain maintenant (météo, transport, agendas)', 'preparerDemain')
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
    if (action === 'photo') {
      return jsonResponse_(getPhotoRepas_(params.id));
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
      case 'setDemarche':
        result = setDemarche_(body.id, body.etat, body.relancer);
        break;
      case 'setRepas':
        result = setRepas_(body.id, body.nom, body.ingredients, body.etapes, body.notes);
        break;
      case 'toggleEpicerie':
        result = toggleEpicerie_(body.id, body.coche);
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

    const rng = sh.getRange(1, 1, lastRow, lastCol);
    const values = rng.getValues();
    const headers = values[0].map(String);
    let display = null;
    out[name] = values.map(function (row, r) {
      return row.map(function (cell, c) {
        if (cell instanceof Date && cell.getFullYear() < 1900) {
          // Une heure seule (ex. 08:00 dans Réglages) : on garde le texte affiché
          if (!display) display = rng.getDisplayValues();
          return display[r][c];
        }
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

/** Change l'état d'une démarche : À faire, En attente (avec date de relance) ou Fait. */
function setDemarche_(id, etat, relancer) {
  const sh = getSheetOrThrow_('Démarches');
  const data = sh.getDataRange().getValues();
  const headers = data[0].map(String);
  const colId = findCol_(headers, ['ID']);
  const colEtat = findCol_(headers, ['État', 'Etat']);
  const colRel = findCol_(headers, ['Relancer le']);
  if (colId === -1 || colEtat === -1) throw new Error('Colonnes Démarches introuvables.');
  const val = ['À faire', 'En attente', 'Fait'].indexOf(etat) !== -1 ? etat : 'À faire';
  const rel = (val === 'En attente' && /^\d{4}-\d{2}-\d{2}$/.test(String(relancer || ''))) ? relancer : '';
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][colId]).trim() === String(id).trim()) {
      sh.getRange(i + 1, colEtat + 1).setValue(val);
      if (colRel !== -1) sh.getRange(i + 1, colRel + 1).setValue(rel);
      return { id: id, etat: val, relancer: rel };
    }
  }
  throw new Error('Démarche introuvable.');
}

/** Modifie la fiche d'un repas : nom, ingrédients et étapes (une ligne chacun). */
function setRepas_(id, nom, ingredients, etapes, notes) {
  const sh = getSheetOrThrow_('Repas');
  const data = sh.getDataRange().getValues();
  const headers = data[0].map(String);
  const col = function (n) { return findCol_(headers, [n]); };
  if (col('ID') === -1) throw new Error('Colonnes Repas introuvables.');
  const clean = function (v, max) { return String(v === undefined || v === null ? '' : v).slice(0, max); };
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][col('ID')]).trim() === String(id).trim()) {
      if (col('Nom') !== -1 && nom) sh.getRange(i + 1, col('Nom') + 1).setValue(clean(nom, 200));
      if (col('Ingrédients') !== -1) sh.getRange(i + 1, col('Ingrédients') + 1).setValue(clean(ingredients, 5000));
      if (col('Étapes') !== -1) sh.getRange(i + 1, col('Étapes') + 1).setValue(clean(etapes, 10000));
      if (col('Notes') !== -1) sh.getRange(i + 1, col('Notes') + 1).setValue(clean(notes, 2000));
      if (col('Analysé') !== -1 && (ingredients || etapes)) sh.getRange(i + 1, col('Analysé') + 1).setValue('oui');
      return { id: id };
    }
  }
  throw new Error('Repas introuvable.');
}

/** Miniature d'une photo de repas, seulement si elle est dans le dossier « dossier_repas ». */
function getPhotoRepas_(fileId) {
  try {
    const folderId = String(getReglageValue_('dossier_repas') || '').trim();
    if (!folderId || !fileId) return { ok: false, error: 'Photo non disponible.' };
    const file = DriveApp.getFileById(String(fileId).trim());
    const parents = file.getParents();
    let inFolder = false;
    while (parents.hasNext()) { if (parents.next().getId() === folderId) { inFolder = true; break; } }
    if (!inFolder) return { ok: false, error: 'Photo hors du dossier des repas.' };
    let blob = null;
    try { blob = file.getThumbnail(); } catch (_) { blob = null; }
    if (!blob && file.getSize() <= 750 * 1024) blob = file.getBlob();
    if (!blob) return { ok: false, error: 'Photo trop lourde.' };
    return { ok: true, dataUrl: 'data:' + (blob.getContentType() || 'image/jpeg') + ';base64,' + Utilities.base64Encode(blob.getBytes()) };
  } catch (err) {
    return { ok: false, error: String(err && err.message ? err.message : err) };
  }
}

/** Ajoute une ligne « à décrire » par nouvelle photo du dossier des repas. Aucune analyse d'image ici. */
function importerPhotosRepas() {
  const folderId = String(getReglageValue_('dossier_repas') || '').trim();
  const ui = SpreadsheetApp.getUi();
  if (!folderId) { ui.alert('Indique l\'ID du dossier des photos dans Réglages, ligne dossier_repas.'); return; }
  const sh = getSheetOrThrow_('Repas');
  const data = sh.getDataRange().getValues();
  const headers = data[0].map(String);
  const cPhoto = findCol_(headers, ['Photo']);
  const connues = {};
  data.slice(1).forEach(function (r) { connues[String(r[cPhoto])] = true; });
  const files = DriveApp.getFolderById(folderId).getFiles();
  const tz = Session.getScriptTimeZone();
  let n = data.length;
  let ajoutees = 0;
  while (files.hasNext()) {
    const f = files.next();
    if (f.getMimeType().indexOf('image/') !== 0 || connues[f.getId()]) continue;
    n += 1;
    const nom = f.getName().replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').trim();
    const row = headers.map(function (h) {
      switch (h) {
        case 'ID': return 'RP-' + n;
        case 'Nom': return /^(img|pxl|dsc|photo)\s?\d/i.test(nom) ? 'Photo à décrire' : nom;
        case 'Photo': return f.getId();
        case 'Ajouté le': return Utilities.formatDate(f.getDateCreated(), tz, 'yyyy-MM-dd');
        case 'Source': return 'Photo';
        case 'Analysé': return 'non';
        default: return '';
      }
    });
    sh.appendRow(row);
    ajoutees += 1;
  }
  ui.alert(ajoutees + ' photo' + (ajoutees > 1 ? 's' : '') + ' ajoutée' + (ajoutees > 1 ? 's' : '') + ' au répertoire, à décrire plus tard.');
}

/** Coche ou décoche un article de la liste d'épicerie. */
function toggleEpicerie_(id, coche) {
  const sh = getSheetOrThrow_('Épicerie');
  const data = sh.getDataRange().getValues();
  const headers = data[0].map(String);
  const colId = findCol_(headers, ['ID']);
  const colCoche = findCol_(headers, ['Coché']);
  if (colId === -1 || colCoche === -1) throw new Error('Colonnes Épicerie introuvables.');
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][colId]).trim() === String(id).trim()) {
      sh.getRange(i + 1, colCoche + 1).setValue(coche ? 'oui' : 'non');
      return { id: id, coche: Boolean(coche) };
    }
  }
  throw new Error('Article introuvable.');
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
  const range = sh.getDataRange();
  const data = range.getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]).trim() === cle) {
      // Une heure tapée (08:00) devient une date : on prend alors le texte affiché.
      if (data[i][1] instanceof Date) return String(range.getDisplayValues()[i][1] || '').trim();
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
        ['Achats divers', '🛍️', ''],
        ['Santé et pharmacie', '💊', ''],
        ['Maison', '🏠', '']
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
    { name: 'Ressentis', color: '#E6A23C', headers: ['Mois', 'Texte'], rows: [] },
    { name: 'Commun fixes', color: '#6C7A89', headers: ['ID', 'Nom', 'Montant', 'Taux taxe (%)', 'Jour paiement', 'Notes'], rows: [] },
    { name: 'Commun dépenses', color: '#4A90A4', headers: ['ID', 'Date', 'Marchand', 'Catégorie', 'Montant', 'Source', 'Détails'], rows: [] },
    { name: 'Commun comptes', color: '#7F8C8D', headers: ['ID', 'Nom', 'Type', 'Solde', 'Échéance', 'Notes'],
      rows: [['CC-1', 'Compte conjoint', 'Compte', '', '', ''], ['CC-2', 'Carte commune', 'Carte', '', '', 'Pas de paiement automatique'], ['CC-3', 'Surplus accumulé', 'Surplus', '', '', 'À décider à deux']] },
    { name: 'Objectifs', color: '#5B8A72', headers: ['ID', 'Nom', 'Cible', 'Actuel', 'Échéance', 'Notes'], rows: [] },
    { name: 'Placements', color: '#5B8A72', headers: ['ID', 'Nom', 'Type', 'Valeur', 'Date', 'Notes'], rows: [] },
    { name: 'Démarches', color: '#5A6E65', headers: ['ID', 'Ordre', 'Titre', 'Type', 'Quoi faire', 'Qui appeler', 'Numéro', 'Quoi dire', 'État', 'Relancer le', 'Source'], rows: [] },
    { name: 'Calendriers', color: '#3B7A9E', headers: ['Domaine', 'Couleur', 'ID calendrier'],
      rows: [['Travail', '#3D7394', ''], ['Finances', '#8C6A4A', ''], ['Spiritualité', '#6E5B9A', ''], ['Sport', '#3B7A57', ''], ['Alimentation', '#B86B27', '']] },
    { name: 'Météo', color: '#3D7394', headers: ['Date', 'Résumé', 'Max', 'Min', 'Précipitations (%)', 'Transport', 'Raison', 'Départ', 'Lever', 'Coucher'], rows: [] },
    { name: 'Méditations', color: '#6E5B9A', headers: ['Date', 'Minutes', 'Version', 'Notes'], rows: [] },
    { name: 'Citations', color: '#6E5B9A', headers: ['ID', 'Texte', 'Livre', 'Chapitre', 'Page'], rows: [] },
    { name: 'Sport', color: '#3B7A57', headers: ['Date', 'Activité', 'Version', 'Minutes', 'Notes'], rows: [] },
    { name: 'Repas', color: '#B86B27', headers: ['ID', 'Nom', 'Description', 'Photo', 'Ingrédients', 'Étapes', 'Notes', 'Ajouté le', 'Source', 'Analysé'], rows: [] },
    { name: 'Plan semaine', color: '#B86B27', headers: ['Date', 'Moment', 'Repas', 'Notes'], rows: [] },
    { name: 'Épicerie', color: '#B86B27', headers: ['ID', 'Article', 'Rayon', 'Magasin', 'Coché', 'Nouveauté'], rows: [] },
    { name: 'Relation', color: '#C27BA0', headers: ['ID', 'Date', 'Voix', 'Texte', 'Reformulation', 'Statut'], rows: [] },
    { name: 'Sommeil', color: '#607D8B', headers: ['Date', 'Médicament', 'Coucher', 'Lever', 'Qualité', 'Notes'], rows: [] },
    { name: 'Programmation', color: '#607D8B', headers: ['Date', 'Minutes', 'Heure de fin', 'Notes'], rows: [] },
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
        ['part_moi', '60', 'Part de la contribution au compte conjoint, en %'],
        ['nom_partenaire', '', 'Nom affiché dans Commun et Relation'],
        ['date_paye_connue', '', 'Une date de paye passée (AAAA-MM-JJ), pour repérer les mois à trois payes'],
        ['seuil_achat_reflexion', '50', 'Achat non prévu au-delà duquel on propose 48 h de réflexion'],
        ['heure_preparer_demain', '18:00', 'Heure où Aujourd\'hui montre demain'],
        ['heure_routine_soir', '21:00', 'Heure de la routine du soir (thème sombre)'],
        ['theme_soir', 'auto', 'auto ou non'],
        ['objectif_escalade_semaine', '2', 'Séances d\'escalade visées par semaine'],
        ['repere_programmation_h', '', 'Repère hebdomadaire de programmation, en heures'],
        ['meteo_latitude', '', 'Latitude pour la météo (jamais dans le dépôt GitHub)'],
        ['meteo_longitude', '', 'Longitude pour la météo'],
        ['heure_arrivee_travail', '08:00', 'Heure d\'arrivée visée les jours de travail'],
        ['duree_matin_min', '70', 'Minutes entre le lever et le départ (méditation comprise)'],
        ['duree_sommeil_min', '480', 'Durée de sommeil visée, en minutes'],
        ['dossier_belles_images', '', 'ID du dossier Google Drive Belles images'],
        ['dossier_repas', '', 'ID du dossier Drive des photos de repas (Alimentation > Repas faits)'],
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
        // setValues lit les formules selon la langue du Sheet (fr_CA : « ; »).
        // setFormula les lit toujours en anglais (« , »), donc on les réécrit ainsi.
        def.rows.forEach(function (row, i) {
          row.forEach(function (v, j) {
            if (typeof v === 'string' && v.charAt(0) === '=') sh.getRange(i + 2, j + 1).setFormula(v);
          });
        });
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
    const typeRule = SpreadsheetApp.newDataValidation().requireValueInList(['Courant', 'Ponctuel', 'Fixe', 'Prêt'], true).build();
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
  try { SpreadsheetApp.getUi().alert('✅ Tous les onglets, formules et listes déroulantes sont prêts !'); } catch (e) { Logger.log('✅ Tous les onglets, formules et listes déroulantes sont prêts !'); }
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


/* ============================================================================
 * PRÉPARER DEMAIN (déclencheur horaire gratuit, sans intelligence artificielle)
 * Météo Open-Meteo (gratuite, sans clé), transport suggéré, lever et coucher conseillés,
 * et import des agendas Google listés dans l'onglet Calendriers. À VÉRIFIER à l'usage.
 * ========================================================================== */

function installerDeclencheurs() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'preparerDemain') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('preparerDemain').timeBased().everyDays(1).atHour(17).nearMinute(45).create();
  try { SpreadsheetApp.getUi().alert('✅ La préparation de demain tournera chaque jour vers 18 h.'); } catch (e) { Logger.log('✅ La préparation de demain tournera chaque jour vers 18 h.'); }
}

function preparerDemain() {
  try { importerAgendas_(); } catch (err) { console.warn('Agendas : ' + err); }
  try { calculerMeteo_(); } catch (err) { console.warn('Météo : ' + err); }
}

function hhmm_(min) {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return ('0' + Math.floor(m / 60)).slice(-2) + ':' + ('0' + (m % 60)).slice(-2);
}
function minutesOf_(v) {
  if (v instanceof Date) return v.getHours() * 60 + v.getMinutes();
  const m = /^(\d{1,2})[:h ]?(\d{2})?/.exec(String(v || '').trim());
  return m ? Number(m[1]) * 60 + Number(m[2] || 0) : null;
}

function resumeMeteo_(code) {
  if (code === 0) return 'Ensoleillé';
  if (code <= 3) return 'Nuageux par moments';
  if (code <= 48) return 'Brouillard';
  if (code <= 67 || (code >= 80 && code <= 82)) return 'Pluie';
  if (code <= 77 || code === 85 || code === 86) return 'Neige';
  return 'Orages';
}

/** Même règle que suggererTransport() dans docs/js/vie.js. */
function suggererTransport_(max, precip, chargeLourde) {
  if (chargeLourde) return { mode: 'voiture', minutes: 20, raison: 'des choses lourdes à transporter' };
  if (precip >= 60) return { mode: 'voiture', minutes: 20, raison: 'pluie ou neige probable' };
  if (max < -15) return { mode: 'voiture', minutes: 20, raison: 'grand froid' };
  if (max >= 5 && max <= 28 && precip <= 30) return { mode: 'marche', minutes: 30, raison: 'beau temps' };
  if (max >= 2 && precip <= 30) return { mode: 'vélo', minutes: 15, raison: 'temps frais mais sec' };
  return { mode: 'voiture', minutes: 20, raison: 'temps incertain' };
}

function lireAgendaDuJour_(isoDate) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Agenda');
  if (!sh || sh.getLastRow() < 2) return [];
  const tz = Session.getScriptTimeZone();
  const data = sh.getDataRange().getValues();
  const h = data[0].map(String);
  const cDate = findCol_(h, ['Date']), cHeure = findCol_(h, ['Heure']), cNotes = findCol_(h, ['Notes']),
    cDom = findCol_(h, ['Domaine']), cStatut = findCol_(h, ['Statut']), cTitre = findCol_(h, ['Titre']);
  return data.slice(1).map(function (r) {
    const d = r[cDate] instanceof Date ? Utilities.formatDate(r[cDate], tz, 'yyyy-MM-dd') : String(r[cDate]).slice(0, 10);
    return { date: d, heure: cHeure !== -1 ? minutesOf_(r[cHeure]) : null, notes: cNotes !== -1 ? String(r[cNotes]) : '',
      titre: cTitre !== -1 ? String(r[cTitre]) : '', domaine: cDom !== -1 ? String(r[cDom]) : '', statut: cStatut !== -1 ? String(r[cStatut]) : '' };
  }).filter(function (e) { return e.date === isoDate && e.statut.toLowerCase() !== 'annulé'; });
}

function calculerMeteo_() {
  const lat = getReglageValue_('meteo_latitude');
  const lon = getReglageValue_('meteo_longitude');
  if (!lat || !lon) throw new Error('Latitude et longitude à remplir dans Réglages.');
  const tz = Session.getScriptTimeZone();
  const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + encodeURIComponent(lat) + '&longitude=' + encodeURIComponent(lon) +
    '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=2&timezone=' + encodeURIComponent(tz);
  const json = JSON.parse(UrlFetchApp.fetch(url, { muteHttpExceptions: true }).getContentText());
  if (!json.daily) throw new Error('Réponse météo inattendue.');

  const arrivee = minutesOf_(getReglageValue_('heure_arrivee_travail') || '08:00');
  const dureeMatin = Number(getReglageValue_('duree_matin_min') || 70);
  const dureeSommeil = Number(getReglageValue_('duree_sommeil_min') || 480);

  const lignes = json.daily.time.map(function (date, i) {
    const max = Math.round(json.daily.temperature_2m_max[i]);
    const min = Math.round(json.daily.temperature_2m_min[i]);
    const precip = Number(json.daily.precipitation_probability_max[i] || 0);
    const events = lireAgendaDuJour_(date);
    const lourd = events.some(function (e) { return /lourd/i.test(e.notes); });
    const t = suggererTransport_(max, precip, lourd);
    const travail = events.filter(function (e) { return e.domaine === 'Travail' && e.heure !== null; })
      .map(function (e) { return e.heure; }).sort(function (a, b) { return a - b; });
    const cible = Math.min(arrivee, travail.length ? travail[0] - 10 : arrivee);
    const depart = cible - t.minutes - 5;
    const lever = depart - dureeMatin;
    const coucher = lever - dureeSommeil;
    return [date, resumeMeteo_(json.daily.weather_code[i]), max, min, precip, t.mode, t.raison, hhmm_(depart), hhmm_(lever), hhmm_(coucher)];
  });

  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Météo');
  if (!sh) throw new Error('Onglet Météo introuvable.');
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).clearContent();
  sh.getRange(2, 1, lignes.length, lignes[0].length).setNumberFormat('@').setValues(lignes.map(function (l) { return l.map(String); }));
}

/** Importe les 30 prochains jours des agendas Google listés dans Calendriers (lignes « GA- » de l'onglet Agenda). */
function importerAgendas_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const shCal = ss.getSheetByName('Calendriers');
  const shAg = ss.getSheetByName('Agenda');
  if (!shCal || !shAg) return;
  const cals = shCal.getDataRange().getValues().slice(1).filter(function (r) { return r[0] && r[2]; });
  if (!cals.length) return;
  const tz = Session.getScriptTimeZone();

  const data = shAg.getDataRange().getValues();
  const h = data[0].map(String);
  const cId = findCol_(h, ['ID']), cStatut = findCol_(h, ['Statut']);
  const statuts = {};
  const garder = [data[0]];
  data.slice(1).forEach(function (r) {
    if (String(r[cId]).indexOf('GA-') === 0) statuts[r[cId]] = r[cStatut];
    else garder.push(r);
  });

  const debut = new Date(); const fin = new Date(debut.getTime() + 30 * 86400000);
  const nouvelles = [];
  cals.forEach(function (c) {
    const cal = CalendarApp.getCalendarById(String(c[2]).trim());
    if (!cal) return;
    cal.getEvents(debut, fin).forEach(function (ev) {
      const id = 'GA-' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, ev.getId() + ev.getStartTime().getTime())).slice(0, 10);
      const row = h.map(function (col) {
        switch (col) {
          case 'ID': return id;
          case 'Date': return Utilities.formatDate(ev.getStartTime(), tz, 'yyyy-MM-dd');
          case 'Heure': return ev.isAllDayEvent() ? '' : Utilities.formatDate(ev.getStartTime(), tz, 'HH:mm');
          case 'Titre': return ev.getTitle();
          case 'Statut': return statuts[id] || 'À faire';
          case 'Notes': return '';
          case 'Domaine': return String(c[0]);
          default: return '';
        }
      });
      nouvelles.push(row);
    });
  });
  const toutes = garder.concat(nouvelles);
  shAg.clearContents();
  shAg.getRange(1, 1, toutes.length, h.length).setNumberFormat('@').setValues(toutes.map(function (r) {
    return r.map(function (v) { return v instanceof Date ? Utilities.formatDate(v, tz, 'yyyy-MM-dd') : String(v); });
  }));
}
