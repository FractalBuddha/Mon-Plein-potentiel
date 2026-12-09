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
    .addItem('3. Activer les mises à jour (7 h, 18 h, 22 h et agenda chaque heure)', 'installerDeclencheurs')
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
    if (action === 'passage') {
      return jsonResponse_(getPassage_(params.id));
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
      case 'setDette':
        result = setDette_(body.id, body.etat);
        break;
      case 'addDette':
        result = addDette_(body.personne, body.sens, body.montant, body.note);
        break;
      case 'setVueGenerale':
        result = setVueGenerale_(body.id, body.montrer);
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
/**
 * Passage du livre autour d'une citation (onglet Citations : colonnes « ID Drive » et « Section »).
 * Seuls les fichiers nommés dans l'onglet Citations peuvent être lus ; le livre reste dans le Drive.
 */
function getPassage_(citationId) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Citations');
  if (!sh) return { ok: false, error: 'Onglet Citations introuvable.' };
  const data = sh.getDataRange().getValues();
  const h = data[0].map(String);
  const cId = findCol_(h, ['ID']), cTexte = findCol_(h, ['Texte']), cDrive = findCol_(h, ['ID Drive']),
    cSection = findCol_(h, ['Section']), cChap = findCol_(h, ['Chapitre']), cLivre = findCol_(h, ['Livre']);
  const row = data.slice(1).find(function (r) { return String(r[cId]).trim() === String(citationId || '').trim(); });
  if (!row || cDrive === -1 || cSection === -1 || !row[cDrive] || !row[cSection]) return { ok: false, error: 'Pas de livre relié à cette citation.' };
  const blob = DriveApp.getFileById(String(row[cDrive]).trim()).getBlob().setContentType('application/zip');
  const section = String(row[cSection]).trim();
  const fichier = Utilities.unzip(blob).find(function (b) { return b.getName().split('/').pop() === section; });
  if (!fichier) return { ok: false, error: 'Section introuvable dans le livre.' };
  const html = fichier.getDataAsString('UTF-8');
  const paras = html.split(/<\/(?:p|h[1-6]|li)>/i).map(function (x) {
    return x.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&#160;/g, ' ').replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
  }).filter(function (x) { return x; });
  const norm = function (t) { return String(t).replace(/[’']/g, "'").replace(/\s+/g, ' ').trim().toLowerCase(); };
  const debutCitation = norm(row[cTexte]).slice(0, 60);
  let idx = paras.findIndex(function (p) { return norm(p).indexOf(debutCitation) !== -1; });
  if (idx === -1) idx = 0;
  const de = Math.max(0, idx - 12), a = Math.min(paras.length, idx + 13);
  return { ok: true, livre: String(row[cLivre] || ''), chapitre: String(row[cChap] || ''), paragraphes: paras.slice(de, a), indexCitation: idx - de };
}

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

/** Dettes : marque une dette comme payée ou à payer (seul champ modifiable depuis l'app). */
function setDette_(id, etat) {
  const sh = getSheetOrThrow_('Dettes');
  const data = sh.getDataRange().getValues();
  const headers = data[0].map(String);
  const colId = findCol_(headers, ['ID']);
  const colEtat = findCol_(headers, ['État', 'Etat']);
  if (colId === -1 || colEtat === -1) throw new Error('Colonnes Dettes introuvables.');
  const val = etat === 'Payé' ? 'Payé' : 'À payer';
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][colId]).trim() === String(id).trim()) {
      sh.getRange(i + 1, colEtat + 1).setValue(val);
      return { id: id, etat: val };
    }
  }
  throw new Error('Dette introuvable.');
}

/** Vue générale de l'agenda : montrer ou cacher un événement (appui long dans l'app). Onglet « Vue générale ». */
function setVueGenerale_(id, montrer) {
  id = String(id || '').trim().slice(0, 60);
  if (!id) throw new Error('Événement introuvable.');
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName('Vue générale');
  if (!sh) { sh = ss.insertSheet('Vue générale'); sh.appendRow(['ID', 'Montrer']); }
  const val = montrer ? 'oui' : 'non';
  const data = sh.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]).trim() === id) { sh.getRange(i + 1, 2).setValue(val); return { id: id, montrer: val }; }
  }
  sh.appendRow([id, val]);
  return { id: id, montrer: val };
}

/** Dettes : ajoute une dette saisie dans l'app (À payer par défaut). */
function addDette_(personne, sens, montant, note) {
  personne = String(personne || '').trim().slice(0, 80);
  const m = Math.round(Number(String(montant).replace(',', '.')) * 100) / 100;
  if (!personne) throw new Error('Indique la personne.');
  if (!(m > 0) || m > 1000000) throw new Error('Montant invalide.');
  const sh = getSheetOrThrow_('Dettes');
  const data = sh.getDataRange().getValues();
  const headers = data[0].map(String);
  let max = 0;
  const colId = findCol_(headers, ['ID']);
  for (let i = 1; i < data.length; i++) {
    const n = parseInt(String(data[i][colId]).replace(/\D/g, ''), 10);
    if (n > max) max = n;
  }
  const tz = Session.getScriptTimeZone();
  const valeurs = {
    'ID': 'DT-' + (max + 1),
    'Date': Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd'),
    'Personne': personne,
    'Sens': sens === 'Je dois' ? 'Je dois' : 'On me doit',
    'Montant': m,
    'État': 'À payer',
    'Note': String(note || '').trim().slice(0, 500)
  };
  sh.appendRow(headers.map(function (h) { return valeurs[h.trim()] !== undefined ? valeurs[h.trim()] : ''; }));
  return valeurs;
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
      name: 'Écrans',
      color: '#76A5AF',
      headers: ['Date', 'Minutes', 'Déverrouillages', 'Applis principales', 'Dernière utilisation', 'Source'],
      rows: []
    },
    {
      name: 'Bilans',
      color: '#8E7CC3',
      headers: ['Date', 'Titre', 'Résumé'],
      rows: []
    },
    {
      name: 'Pensées',
      color: '#C27BA0',
      headers: ['ID', 'Ordre', 'Texte', 'Date ajout', 'Source', 'Pour le', 'Moment'],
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
    { name: 'Factures', color: '#7A7A5A', headers: ['ID', 'Fichier', 'ID Drive', 'Ajoutée le', 'Lue', 'Inscrite dans', 'Notes'], rows: [] },
    { name: 'Dettes', color: '#9A6B4F', headers: ['ID', 'Date', 'Personne', 'Sens', 'Montant', 'État', 'Note'], rows: [] },
    { name: 'Démarches', color: '#5A6E65', headers: ['ID', 'Ordre', 'Titre', 'Type', 'Quoi faire', 'Qui appeler', 'Numéro', 'Quoi dire', 'État', 'Relancer le', 'Source'], rows: [] },
    { name: 'Calendriers', color: '#3B7A9E', headers: ['Domaine', 'Couleur', 'ID calendrier'],
      rows: [['Travail', '#3D7394', ''], ['Finances', '#8C6A4A', ''], ['Spiritualité', '#6E5B9A', ''], ['Sport', '#3B7A57', ''], ['Alimentation', '#B86B27', ''], ['Personnel', '#5A6E65', 'principal']] },
    { name: 'Météo', color: '#3D7394', headers: ['Date', 'Résumé', 'Max', 'Min', 'Précipitations (%)', 'Transport', 'Raison', 'Départ', 'Lever', 'Coucher', 'Matin', 'Soir'], rows: [] },
    { name: 'Méditations', color: '#6E5B9A', headers: ['Date', 'Minutes', 'Version', 'Notes'], rows: [] },
    { name: 'Citations', color: '#6E5B9A', headers: ['ID', 'Texte', 'Livre', 'Chapitre', 'Page', 'ID Drive', 'Section', 'Choisie le', 'Pourquoi'], rows: [] },
    { name: 'Vue générale', color: '#5A6E65', headers: ['ID', 'Montrer'], rows: [] },
    { name: 'Centre', color: '#6E5B9A', headers: ['ID', 'Date', 'Début', 'Fin', 'Activité', 'Prix', 'Notes'], rows: [] },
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
        ['lien_claude', 'https://claude.ai/new', 'Lien du bouton Claude (ouvre l\'application Claude)'],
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
        ['carte_jour_releve', '', 'Carte commune : jour du mois où la période se termine (date du relevé)'],
        ['carte_delai_paiement_jours', '', 'Carte commune : jours entre le relevé et la date limite de paiement'],
        ['dossier_factures', '', 'ID du dossier Drive « Factures » (reçus et factures à faire lire par Claude)'],
        ['argent_onces', '', 'Nombre d\'onces d\'argent (pièces Maple Leaf) à évaluer au prix spot du jour'],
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
    if (['preparerDemain', 'synchroAgenda'].indexOf(t.getHandlerFunction()) !== -1) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('synchroAgenda').timeBased().everyHours(1).create();
  // Météo relue pour être prête vers 7 h, 18 h et 22 h (Google lance chaque déclencheur dans un intervalle d'environ 15 minutes).
  [6, 17, 21].forEach(function (h) {
    ScriptApp.newTrigger('preparerDemain').timeBased().everyDays(1).atHour(h).nearMinute(45).create();
  });
  const msg = '✅ La météo et la préparation se mettent à jour chaque jour vers 7 h, 18 h et 22 h, et l\'agenda se synchronise toutes les heures.';
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) { Logger.log(msg); }
}

/**
 * Agenda dans les deux sens : ce que Claude ou l'app ajoute dans l'onglet Agenda (lignes sans « GA- »)
 * est créé dans le Google Agenda principal, puis revient par l'import comme une ligne GA-.
 * Le domaine voyage dans la description de l'événement : « [Domaine : Travail] ».
 */
function exporterAgenda_() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Agenda');
  if (!sh || sh.getLastRow() < 2) return 0;
  const tz = Session.getScriptTimeZone();
  const data = sh.getDataRange().getValues();
  const h = data[0].map(String);
  const c = function (n) { return findCol_(h, [n]); };
  const cId = c('ID'), cDate = c('Date'), cHeure = c('Heure'), cTitre = c('Titre'), cStatut = c('Statut'), cNotes = c('Notes'), cDom = c('Domaine');
  const auj = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  const cal = CalendarApp.getDefaultCalendar();
  const aSupprimer = [];
  for (let i = 1; i < data.length; i++) {
    const r = data[i];
    if (String(r[cId]).indexOf('GA-') === 0) continue;
    const date = r[cDate] instanceof Date ? Utilities.formatDate(r[cDate], tz, 'yyyy-MM-dd') : String(r[cDate]).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < auj) continue;
    if (cStatut !== -1 && /annul/i.test(String(r[cStatut]))) continue;
    const titre = String(r[cTitre] || '').trim();
    if (!titre) continue;
    const desc = (cDom !== -1 && r[cDom] ? '[Domaine : ' + String(r[cDom]).trim() + ']\n' : '') + (cNotes !== -1 ? String(r[cNotes] || '') : '');
    const p = date.split('-').map(Number);
    const min = cHeure !== -1 ? minutesOf_(r[cHeure]) : null;
    if (min === null) {
      cal.createAllDayEvent(titre, new Date(p[0], p[1] - 1, p[2]), { description: desc });
    } else {
      const debut = new Date(p[0], p[1] - 1, p[2], Math.floor(min / 60), min % 60);
      cal.createEvent(titre, debut, new Date(debut.getTime() + 3600000), { description: desc });
    }
    aSupprimer.push(i + 1);
  }
  aSupprimer.reverse().forEach(function (ligne) { sh.deleteRow(ligne); });
  return aSupprimer.length;
}

/** Synchronisation de l'agenda (toutes les heures) : envoie les ajouts, puis relit Google Agenda. */
function synchroAgenda() {
  try { exporterAgenda_(); } catch (err) { console.warn('Export agenda : ' + err); }
  try { importerAgendas_(); } catch (err) { console.warn('Agendas : ' + err); }
}

function preparerDemain() {
  try { exporterAgenda_(); } catch (err) { console.warn('Export agenda : ' + err); }
  try { importerAgendas_(); } catch (err) { console.warn('Agendas : ' + err); }
  try { calculerMeteo_(); } catch (err) { console.warn('Météo : ' + err); }
  try { majArgent_(); } catch (err) { console.warn('Argent : ' + err); }
  try { repererFactures_(); } catch (err) { console.warn('Factures : ' + err); }
}

/**
 * Repère les nouvelles factures (photos ou PDF) du dossier Drive « Factures » et les note
 * dans l'onglet Factures, « Lue = non ». Claude les lit ensuite (bilan du soir) et inscrit
 * les montants dans Dépenses ou Commun dépenses, puis met « Lue = oui ».
 */
function repererFactures_() {
  const dossierId = getReglageValue_('dossier_factures');
  if (!dossierId) return;
  const sh = getSheetOrThrow_('Factures');
  const data = sh.getDataRange().getValues();
  const h = data[0].map(String);
  const cDrive = findCol_(h, ['ID Drive']);
  const connus = {};
  data.slice(1).forEach(function (r) { connus[String(r[cDrive])] = true; });
  const tz = Session.getScriptTimeZone();
  const it = DriveApp.getFolderById(dossierId).getFiles();
  let n = data.length;
  const nouvelles = [];
  while (it.hasNext()) {
    const f = it.next();
    if (connus[f.getId()]) continue;
    n++;
    nouvelles.push(h.map(function (col) {
      switch (col) {
        case 'ID': return 'FA-' + (n - 1);
        case 'Fichier': return f.getName();
        case 'ID Drive': return f.getId();
        case 'Ajoutée le': return Utilities.formatDate(f.getDateCreated(), tz, 'yyyy-MM-dd');
        case 'Lue': return 'non';
        default: return '';
      }
    }));
  }
  if (nouvelles.length) sh.getRange(sh.getLastRow() + 1, 1, nouvelles.length, h.length).setNumberFormat('@').setValues(nouvelles);
}

/**
 * Valeur des pièces d'argent au prix spot du jour, en dollars canadiens.
 * Prix XAG/USD : xaus.com (gratuit, sans clé). Taux USD/CAD : Banque du Canada.
 * Met à jour la ligne de Placements dont le nom contient « Maple Leaf ».
 */
function majArgent_() {
  const onces = Number(String(getReglageValue_('argent_onces') || '0').replace(',', '.'));
  if (!onces) return;
  const spot = JSON.parse(UrlFetchApp.fetch('https://xaus.com/api/v1/spot', { muteHttpExceptions: true }).getContentText());
  const usd = Number(spot && spot.silver_usd_oz);
  const fx = JSON.parse(UrlFetchApp.fetch('https://www.bankofcanada.ca/valet/observations/FXUSDCAD/json?recent=1', { muteHttpExceptions: true }).getContentText());
  const taux = Number(fx && fx.observations && fx.observations[0] && fx.observations[0].FXUSDCAD && fx.observations[0].FXUSDCAD.v);
  if (!usd || !taux) throw new Error('Prix de l\'argent indisponible.');
  const cadOz = Math.round(usd * taux * 100) / 100;
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Placements');
  if (!sh || sh.getLastRow() < 2) return;
  const data = sh.getDataRange().getValues();
  const h = data[0].map(String);
  const cNom = findCol_(h, ['Nom']), cVal = findCol_(h, ['Valeur']), cDate = findCol_(h, ['Date']), cNotes = findCol_(h, ['Notes']);
  const tz = Session.getScriptTimeZone();
  for (let i = 1; i < data.length; i++) {
    if (/maple leaf/i.test(String(data[i][cNom]))) {
      sh.getRange(i + 1, cVal + 1).setValue(Math.round(onces * cadOz * 100) / 100);
      if (cDate !== -1) sh.getRange(i + 1, cDate + 1).setNumberFormat('@').setValue(Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd'));
      if (cNotes !== -1) sh.getRange(i + 1, cNotes + 1).setValue(onces + ' onces à ' + cadOz.toFixed(2).replace('.', ',') + ' $ CA l\'once (prix spot du jour, mis à jour chaque matin)');
    }
  }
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
function suggererTransport_(max, precip, chargeLourde, pluieMm, neigeCm) {
  // La marche est le choix par défaut : un peu de neige se marche très bien.
  const pluie = Number(pluieMm || 0), neige = Number(neigeCm || 0);
  if (chargeLourde) return { mode: 'voiture', minutes: 20, raison: 'des choses lourdes à transporter' };
  if (pluie >= 5 || (precip >= 70 && max > 2 && neige < 1)) return { mode: 'voiture', minutes: 20, raison: 'pluie' };
  if (neige >= 10) return { mode: 'voiture', minutes: 20, raison: 'grosse bordée de neige' };
  if (max < -22) return { mode: 'voiture', minutes: 20, raison: 'grand froid' };
  if (neige > 0) return { mode: 'marche', minutes: 30, raison: 'un peu de neige, ça se marche' };
  return { mode: 'marche', minutes: 30, raison: max >= 5 ? 'beau temps' : 'temps sec' };
}

/** Résumé d'un moment de la journée (ex. 7 h à 9 h) à partir des prévisions heure par heure. */
function momentMeteo_(hourly, date, hDebut, hFin) {
  if (!hourly || !hourly.time) return '';
  const idx = [];
  hourly.time.forEach(function (t, i) {
    if (t.slice(0, 10) !== date) return;
    const h = Number(t.slice(11, 13));
    if (h >= hDebut && h <= hFin) idx.push(i);
  });
  if (!idx.length) return '';
  const temp = Math.round(idx.reduce(function (a, i) { return a + hourly.temperature_2m[i]; }, 0) / idx.length);
  const proba = Math.max.apply(null, idx.map(function (i) { return Number(hourly.precipitation_probability[i] || 0); }));
  const code = Math.max.apply(null, idx.map(function (i) { return Number(hourly.weather_code[i] || 0); }));
  return resumeMeteo_(code) + ', ' + temp + ' °C' + (proba >= 20 ? ', ' + proba + ' % de risque' : '');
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
    '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,rain_sum,snowfall_sum' +
    '&hourly=temperature_2m,precipitation_probability,weather_code&forecast_days=2&timezone=' + encodeURIComponent(tz);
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
    const t = suggererTransport_(max, precip, lourd, json.daily.rain_sum && json.daily.rain_sum[i], json.daily.snowfall_sum && json.daily.snowfall_sum[i]);
    const travail = events.filter(function (e) { return e.domaine === 'Travail' && e.heure !== null; })
      .map(function (e) { return e.heure; }).sort(function (a, b) { return a - b; });
    const cible = Math.min(arrivee, travail.length ? travail[0] - 10 : arrivee);
    const depart = cible - t.minutes - 5;
    const lever = depart - dureeMatin;
    const coucher = lever - dureeSommeil;
    return [date, resumeMeteo_(json.daily.weather_code[i]), max, min, precip, t.mode, t.raison, hhmm_(depart), hhmm_(lever), hhmm_(coucher),
      momentMeteo_(json.hourly, date, 7, 9), momentMeteo_(json.hourly, date, 16, 18)];
  });

  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Météo');
  if (!sh) throw new Error('Onglet Météo introuvable.');
  const entetes = ['Date', 'Résumé', 'Max', 'Min', 'Précipitations (%)', 'Transport', 'Raison', 'Départ', 'Lever', 'Coucher', 'Matin', 'Soir'];
  sh.getRange(1, 1, 1, entetes.length).setValues([entetes]).setFontWeight('bold');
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

  const maintenant = new Date();
  const debut = new Date(maintenant.getFullYear(), maintenant.getMonth(), maintenant.getDate());
  const fin = new Date(debut.getTime() + 30 * 86400000);
  const nouvelles = [];
  const vus = {};
  cals.forEach(function (c) {
    const idCal = String(c[2]).trim();
    // « principal » : le Google Agenda principal du compte (celui où Jonathan écrit à la main).
    const cal = /^(principal|primary)$/i.test(idCal) ? CalendarApp.getDefaultCalendar() : CalendarApp.getCalendarById(idCal);
    if (!cal) return;
    cal.getEvents(debut, fin).forEach(function (ev) {
      const id = 'GA-' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, ev.getId() + ev.getStartTime().getTime())).slice(0, 10);
      if (vus[id]) return;
      vus[id] = true;
      const tag = /\[Domaine\s*:\s*([^\]]+)\]/i.exec(ev.getDescription() || '');
      const row = h.map(function (col) {
        switch (col) {
          case 'ID': return id;
          case 'Date': return Utilities.formatDate(ev.getStartTime(), tz, 'yyyy-MM-dd');
          case 'Heure': return ev.isAllDayEvent() ? '' : Utilities.formatDate(ev.getStartTime(), tz, 'HH:mm');
          case 'Titre': return ev.getTitle();
          case 'Statut': return statuts[id] || 'À faire';
          case 'Domaine': return tag ? tag[1].trim() : String(c[0]);
          case 'Notes': return String(ev.getDescription() || '').replace(/\[Domaine\s*:[^\]]*\]\s*/i, '').trim();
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
