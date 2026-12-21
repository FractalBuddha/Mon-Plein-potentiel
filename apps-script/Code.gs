/**
 * Mon plein potentiel — script Google (Apps Script) de l'app du téléphone (PWA)
 *
 * - Lit et écrit tes onglets du Google Sheet « Mon plein potentiel – données » (le Sheet où vit ce script).
 * - Les onglets partagés avec ton partenaire (Alimentation, Finances commun, Relation, Centre) vivent dans le Sheet
 *   « Commun », dont l'ID est dans Réglages, ligne id_sheet_commun. Un onglet vide du Commun reçoit une seule fois
 *   la copie de celui des données.
 * - Authentification par clé secrète (ScriptProperties API_TOKEN), donnée au téléphone par le lien magique.
 * - LockService sur toutes les écritures. Une écriture ne remplace que les cellules qui ont changé,
 *   et ne touche jamais une cellule qui contient une formule.
 * - N'expose jamais les onglets Instructions, Interface, Résumé du mois et Météo direct.
 * - Google Agenda par le service avancé « Google Calendar API » (mêmes identifiants d'événements que l'app).
 * - Rien de personnel dans ce fichier : les ID de dossiers et de Sheets sont dans l'onglet Réglages.
 */

const EXCLUDED_SHEETS = ['Interface', 'Instructions', 'Résumé du mois', 'Météo direct'];
const ALLOWED_REGLAGES = ['theme', 'taille_texte', 'afficher_coussin', 'ordre_tuiles', 'theme_soir', 'assistant_defaut', 'lien_gemini', 'lien_claude'];
const COMMUNS = ['Repas', 'Plan semaine', 'Épicerie', 'Garde-manger', 'Historique repas', 'Sélection repas',
  'Commun fixes', 'Commun dépenses', 'Commun comptes', 'Relation', 'Centre'];
const ENTETES_AGENDA = ['ID', 'Date', 'Heure', 'Titre', 'Statut', 'Notes', 'Domaine', 'Fin', 'Calendrier'];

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
      return jsonResponse_({ ok: true, status: 'ready', version: '3.1' });
    }
    if (action === 'image') {
      return jsonResponse_(getRandomImage_());
    }
    if (action === 'photo') {
      return jsonResponse_(getPhotoRepas_(params.id));
    }
    if (action === 'data') {
      const d = getData_();
      return jsonResponse_({ ok: true, data: d.data, commun: d.commun });
    }
    if (action === 'onglets') {
      return jsonResponse_({ ok: true, onglets: lireOnglets_(JSON.parse(params.noms || '[]')) });
    }
    if (action === 'passage') {
      return jsonResponse_(getPassage_(params.id));
    }
    if (action === 'evenements') {
      return jsonResponse_({ ok: true, evenements: listerEvenements_(params.cal, params.debut, params.fin) });
    }
    if (action === 'evenementsTous') {
      return jsonResponse_({ ok: true, calendriers: listerTousEvenements_(JSON.parse(params.cals || '[]'), params.debut, params.fin) });
    }
    if (action === 'fichiersEcrans') {
      return jsonResponse_({ ok: true, fichiers: fichiersEcrans_() });
    }
    if (action === 'lireFichierEcrans') {
      return jsonResponse_({ ok: true, contenu: lireFichierEcrans_(params.id) });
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
      case 'mutation':
        result = executerMutation_(body.type, body.payload || {});
        SpreadsheetApp.flush();
        return jsonResponse_({ ok: true, result: result });
      case 'ecrireOnglets':
        result = ecrireOnglets_(body.onglets || {});
        return jsonResponse_({ ok: true, result: result });
      case 'creerEvenement':
        return jsonResponse_({ ok: true, result: creerEvenement_(body.evenement || {}) });
      case 'modifierEvenement':
        return jsonResponse_({ ok: true, result: modifierEvenement_(body.evenement || {}) });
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
      case 'docsFinance':
        return jsonResponse_({ ok: true, result: docsFinance_(body.archiver, body.ids) });
      case 'setVueGenerale':
        result = setVueGenerale_(body.id, body.montrer);
        break;
      default:
        return jsonResponse_({ ok: false, error: 'Action d\'écriture non autorisée.' });
    }

    return jsonResponse_({ ok: true, result: result, data: getData_().data });
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err && err.message ? err.message : err) });
  } finally {
    try { lock.releaseLock(); } catch (_) {}
  }
}

/* ============================================================================
 * LECTURE DES DONNÉES
 * ========================================================================== */

/** Une valeur de cellule telle que l'app la connaît : dates en AAAA-MM-JJ, heures en HH:mm. */
function normaliserCellule_(cell, entete, affiche, tz) {
  if (cell instanceof Date) {
    if (cell.getFullYear() < 1900) {
      // Une heure seule (ex. 08:00) : on part du texte affiché, remis en HH:mm.
      const m = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])?$/.exec(String(affiche || '').trim());
      if (!m) return affiche;
      let h = Number(m[1]);
      if (m[3] && /p/i.test(m[3]) && h < 12) h += 12;
      if (m[3] && /a/i.test(m[3]) && h === 12) h = 0;
      return ('0' + h).slice(-2) + ':' + m[2];
    }
    const isHeure = /^heure/i.test(entete || '');
    return Utilities.formatDate(cell, tz, isHeure ? 'HH:mm' : 'yyyy-MM-dd');
  }
  return cell;
}

/** Toutes les lignes d'un onglet, normalisées. tz : fuseau du classeur (passé une fois par classeur). */
function lireFeuille_(sh, tz) {
  if (!tz) {
    try { tz = sh.getParent().getSpreadsheetTimeZone() || fuseau_(); } catch (_) { tz = fuseau_(); }
  }
  const lastRow = sh.getLastRow();
  const lastCol = sh.getLastColumn();
  if (lastRow === 0 || lastCol === 0) return [];
  const rng = sh.getRange(1, 1, lastRow, lastCol);
  const values = rng.getValues();
  const headers = values[0].map(String);
  let display = null;
  return values.map(function (row, r) {
    return row.map(function (cell, c) {
      if (cell instanceof Date && cell.getFullYear() < 1900 && !display) display = rng.getDisplayValues();
      return normaliserCellule_(cell, headers[c], display ? display[r][c] : '', tz);
    });
  });
}

function fuseau_(ss) {
  return (ss || SpreadsheetApp.getActiveSpreadsheet()).getSpreadsheetTimeZone() || 'America/Toronto';
}

/** Le Sheet « Commun » (ID dans Réglages, ligne id_sheet_commun), ou null. */
function ouvrirCommun_(idConnu) {
  const id = String(idConnu !== undefined ? idConnu : (getReglageValue_('id_sheet_commun') || '')).trim();
  if (!id) return null;
  return SpreadsheetApp.openById(id);
}

/** Retourne la bonne feuille (Commun si onglet partagé et présent, sinon Principal). */
function feuillePour_(nom, creerSiAbsent) {
  if (EXCLUDED_SHEETS.indexOf(nom) !== -1) throw new Error('Onglet protégé : ' + nom);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (COMMUNS.indexOf(nom) !== -1) {
    try {
      const cs = ouvrirCommun_();
      if (cs) {
        const shC = cs.getSheetByName(nom);
        if (shC) return shC;
      }
    } catch (_) {}
  }
  const sh = ss.getSheetByName(nom);
  if (sh) return sh;
  if (creerSiAbsent) return ss.insertSheet(nom);
  throw new Error('Onglet manquant : ' + nom);
}

/**
 * Toutes les données : lit d'abord Réglages puis le Sheet Commun, afin de ne jamais lire deux fois
 * les 11 onglets partagés. Un onglet commun vide reçoit une seule fois la copie de celui des données.
 */
function getData_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const ssTz = fuseau_(ss);
  const out = {};

  const shReg = ss.getSheetByName('Réglages');
  if (shReg) out['Réglages'] = lireFeuille_(shReg, ssTz);
  let idCommun = '';
  if (out['Réglages']) {
    for (let i = 1; i < out['Réglages'].length; i++) {
      if (String(out['Réglages'][i][0]).trim() === 'id_sheet_commun') {
        idCommun = String(out['Réglages'][i][1] || '').trim();
        break;
      }
    }
  }

  const commun = { actif: false, erreur: '' };
  const lusDansCommun = {};
  const videsDansCommun = {};
  let cs = null;
  let csTz = ssTz;
  try {
    cs = ouvrirCommun_(idCommun);
    if (cs) {
      csTz = fuseau_(cs);
      COMMUNS.forEach(function (n) {
        const sh = cs.getSheetByName(n);
        if (!sh) return;
        const v = lireFeuille_(sh, csTz);
        if (v.length > 1) {
          out[n] = v;
          lusDansCommun[n] = true;
        } else {
          videsDansCommun[n] = true;
        }
      });
      commun.actif = true;
    }
  } catch (err) {
    commun.erreur = 'Sheet commun pas joint (' + String(err && err.message ? err.message : err) + ').';
  }

  const aCopier = [];
  ss.getSheets().forEach(function (sh) {
    const name = sh.getName();
    if (EXCLUDED_SHEETS.indexOf(name) !== -1) return;
    if (name === 'Réglages' && out['Réglages']) return;
    if (lusDansCommun[name]) return; // déjà lu dans Commun : évite une double lecture
    out[name] = lireFeuille_(sh, ssTz);
    if (videsDansCommun[name] && out[name].length > 1) aCopier.push(name);
  });

  if (cs && aCopier.length) {
    const lock = LockService.getScriptLock();
    if (lock.tryLock(20000)) {
      try {
        aCopier.forEach(function (n) {
          const sh = cs.getSheetByName(n);
          if (sh && sh.getLastRow() === 0) ecrireFeuille_(sh, out[n], csTz);
        });
      } finally { lock.releaseLock(); }
    }
  }
  return { data: out, commun: commun };
}

/** Relit quelques onglets (avant d'écrire dans un onglet commun, pour ne pas écraser l'autre). */
function lireOnglets_(noms) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const ssTz = fuseau_(ss);
  let cs = null;
  let csTz = ssTz;
  try { cs = ouvrirCommun_(); if (cs) csTz = fuseau_(cs); } catch (_) { cs = null; }
  const out = {};
  (noms || []).forEach(function (n) {
    n = String(n);
    if (EXCLUDED_SHEETS.indexOf(n) !== -1) return;
    const shC = cs && COMMUNS.indexOf(n) !== -1 ? cs.getSheetByName(n) : null;
    const v = shC ? lireFeuille_(shC, csTz) : [];
    if (v.length) { out[n] = v; return; }
    const sh = ss.getSheetByName(n);
    out[n] = sh ? lireFeuille_(sh, ssTz) : [];
  });
  return out;
}

/** Valeur prête à écrire : le texte qui ressemble à une formule ou à une fraction reste du texte. */
function versCellule_(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number' || typeof v === 'boolean') return v;
  if (typeof v === 'object') v = JSON.stringify(v);
  const t = String(v);
  if (/^[=+@]/.test(t) || /^\d+\s*\/\s*\d+/.test(t)) return "'" + t;
  return t;
}

/**
 * Écrit un onglet entier, mais ne remplace que les lignes qui ont changé.
 * Une cellule qui contient une formule n'est jamais touchée. Les lignes en trop sont vidées (sauf leurs formules).
 */
function ecrireFeuille_(sh, lignes, tz) {
  lignes = lignes || [];
  const largeurNouv = lignes.reduce(function (m, r) { return Math.max(m, (r || []).length); }, 0);
  const lastRow = sh.getLastRow();
  const lastCol = sh.getLastColumn();
  const nRows = Math.max(lignes.length, lastRow);
  const nCols = Math.max(largeurNouv, lastCol, 1);
  if (nRows === 0) return 0;
  if (sh.getMaxRows() < nRows) sh.insertRowsAfter(sh.getMaxRows(), nRows - sh.getMaxRows());
  if (sh.getMaxColumns() < nCols) sh.insertColumnsAfter(sh.getMaxColumns(), nCols - sh.getMaxColumns());

  let actuel = [], formules = [];
  if (lastRow > 0 && lastCol > 0) {
    actuel = lireFeuille_(sh, tz);
    formules = sh.getRange(1, 1, lastRow, lastCol).getFormulas();
  }
  const egal = function (a, b) {
    const x = a === null || a === undefined ? '' : String(a);
    const y = b === null || b === undefined ? '' : String(b);
    return x === y;
  };
  const aEcrire = [];
  for (let r = 0; r < nRows; r++) {
    const nouv = lignes[r] || [];
    const vieux = actuel[r] || [];
    const f = formules[r] || [];
    let change = false;
    const ligne = [];
    for (let c = 0; c < nCols; c++) {
      if (f[c]) { ligne.push(f[c]); continue; }
      const v = c < nouv.length ? nouv[c] : '';
      if (!egal(v, vieux[c])) change = true;
      ligne.push(versCellule_(v));
    }
    if (change) aEcrire.push({ r: r, ligne: ligne });
  }
  // Paquets de lignes qui se suivent : une seule écriture par paquet.
  let i = 0;
  while (i < aEcrire.length) {
    let j = i;
    while (j + 1 < aEcrire.length && aEcrire[j + 1].r === aEcrire[j].r + 1) j++;
    const bloc = aEcrire.slice(i, j + 1).map(function (x) { return x.ligne; });
    sh.getRange(aEcrire[i].r + 1, 1, bloc.length, nCols).setValues(bloc);
    i = j + 1;
  }
  return aEcrire.length;
}

/** Porte d'écriture de l'app : { nom de l'onglet: lignes }. Les onglets communs vont dans le Sheet Commun. */
function ecrireOnglets_(onglets) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const ssTz = fuseau_(ss);
  let cs = null;
  let csTz = ssTz;
  const out = {};
  Object.keys(onglets).forEach(function (nom) {
    if (EXCLUDED_SHEETS.indexOf(nom) !== -1) throw new Error('Onglet protégé : ' + nom);
    const lignes = onglets[nom];
    if (!Array.isArray(lignes)) throw new Error('Lignes invalides pour ' + nom);
    let sh = null;
    let tz = ssTz;
    if (COMMUNS.indexOf(nom) !== -1) {
      if (cs === null) {
        cs = ouvrirCommun_() || false;
        if (cs) csTz = fuseau_(cs);
      }
      if (cs) {
        sh = cs.getSheetByName(nom);
        if (sh) tz = csTz;
      }
    }
    if (!sh) sh = ss.getSheetByName(nom) || ss.insertSheet(nom);
    out[nom] = ecrireFeuille_(sh, lignes, tz);
  });
  SpreadsheetApp.flush();
  return out;
}

/**
 * Porte d'écriture rapide (1 seul aller-retour) pour les micro-changements de l'app
 * (épicerie, intentions, actions, démarches, objectifs, etc.). Respecte le Sheet Commun et les formules.
 */
function executerMutation_(type, p) {
  switch (type) {
    case 'setBudget': return setBudget_(p.categorie, p.montant);
    case 'setFixe': return setFixe_(p.id, p.nom, p.montant, p.tauxTaxe);
    case 'toggleAgenda': return toggleAgenda_(p.id, p.titre, p.statut);
    case 'promotePensee': return promotePensee_(p.id, p.texte);
    case 'setReglage': return setReglage_(p.cle, p.valeur);
    case 'setIntention': return setIntention_(p.id, p.faite);
    case 'setAction': return setAction_(p.id, p.statut);
    case 'setDemarche': return setDemarche_(p.id, p.etat, p.relancer);
    case 'setRepas': return setRepas_(p.id, p.nom, p.ingredients, p.etapes, p.notes);
    case 'toggleEpicerie': return toggleEpicerie_(p.id, p.coche);
    case 'setDette': return setDette_(p.id, p.etat);
    case 'addDette': return addDette_(p.personne, p.sens, p.montant, p.note);
    case 'setVueGenerale': return setVueGenerale_(p.id, p.montrer);
    case 'ajouterLigne': return ajouterLigne_(p.onglet, p.entetes, p.valeurs || {});
    case 'majLigne': return majLigne_(p.onglet, p.id, p.valeurs || {}, p.cle || 'ID');
    case 'ordonnerLignes': return ordonnerLignes_(p.onglet, p.colonne || 'Ordre', p.ordres || {});
    default: throw new Error('Mutation non prise en charge : ' + type);
  }
}

function ajouterLigne_(onglet, entetes, valeurs) {
  const sh = feuillePour_(String(onglet || ''), true);
  if (sh.getLastRow() === 0) {
    const h0 = (Array.isArray(entetes) && entetes.length) ? entetes : Object.keys(valeurs);
    if (!h0.length) return { added: false };
    sh.getRange(1, 1, 1, h0.length).setValues([h0]);
  }
  const lastCol = Math.max(1, sh.getLastColumn());
  const h = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
  Object.keys(valeurs).forEach(function (k) {
    if (h.indexOf(k) === -1) {
      h.push(k);
      sh.getRange(1, h.length).setValue(k);
    }
  });
  const row = h.map(function (k) { return valeurs[k] !== undefined ? versCellule_(valeurs[k]) : ''; });
  sh.appendRow(row);
  return { added: true, onglet: onglet };
}

function majLigne_(onglet, id, valeurs, cle) {
  const sh = feuillePour_(String(onglet || ''), false);
  const lastRow = sh.getLastRow();
  const lastCol = sh.getLastColumn();
  if (lastRow < 2 || lastCol < 1) throw new Error('Ligne introuvable dans ' + onglet);
  const h = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
  const cId = h.indexOf(cle || 'ID');
  if (cId === -1) throw new Error('Colonne ' + (cle || 'ID') + ' introuvable dans ' + onglet);
  Object.keys(valeurs).forEach(function (k) {
    if (h.indexOf(k) === -1) {
      h.push(k);
      sh.getRange(1, h.length).setValue(k);
    }
  });
  const ids = sh.getRange(2, cId + 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]).trim() === String(id).trim()) {
      const r = i + 2;
      Object.keys(valeurs).forEach(function (k) {
        const c = h.indexOf(k);
        if (c === -1) return;
        const cell = sh.getRange(r, c + 1);
        if (!cell.getFormula()) cell.setValue(versCellule_(valeurs[k]));
      });
      return { updated: true, onglet: onglet, id: id };
    }
  }
  throw new Error('Ligne introuvable : ' + id);
}

function ordonnerLignes_(onglet, colonne, ordres) {
  const sh = feuillePour_(String(onglet || ''), false);
  const lastRow = sh.getLastRow();
  const lastCol = sh.getLastColumn();
  if (lastRow < 2 || lastCol < 1) return { updated: 0 };
  const h = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
  const cId = h.indexOf('ID');
  const cO = h.indexOf(colonne || 'Ordre');
  if (cId === -1 || cO === -1) return { updated: 0 };
  const ids = sh.getRange(2, cId + 1, lastRow - 1, 1).getValues();
  const rngO = sh.getRange(2, cO + 1, lastRow - 1, 1);
  const valsO = rngO.getValues();
  const formsO = rngO.getFormulas();
  let count = 0;
  for (let i = 0; i < ids.length; i++) {
    const k = String(ids[i][0]).trim();
    if (Object.prototype.hasOwnProperty.call(ordres, k) && !formsO[i][0]) {
      valsO[i][0] = ordres[k];
      count++;
    }
  }
  if (count) rngO.setValues(valsO);
  return { updated: count };
}

/* ============================================================================
 * GOOGLE AGENDA (service avancé Calendar : mêmes identifiants que l'app)
 * ========================================================================== */

function versRfc3339_(local, tz) {
  const t = String(local || '').replace(/Z$/, '');
  const d = Utilities.parseDate(t.length === 10 ? t + 'T00:00:00' : t.slice(0, 19), tz, "yyyy-MM-dd'T'HH:mm:ss");
  return d.toISOString();
}

function listerEvenements_(cal, debut, fin) {
  const tz = fuseau_();
  const calId = /^(principal|primary|)$/i.test(String(cal || '')) ? 'primary' : String(cal);
  const out = [];
  let page = null;
  for (let n = 0; n < 10; n++) {
    const opts = { timeMin: versRfc3339_(debut, tz), timeMax: versRfc3339_(fin, tz), singleEvents: true, orderBy: 'startTime', maxResults: 250 };
    if (page) opts.pageToken = page;
    const r = Calendar.Events.list(calId, opts);
    (r.items || []).forEach(function (ev) {
      out.push({ id: ev.id, status: ev.status, summary: ev.summary || '', description: ev.description || '',
        start: ev.start || {}, end: ev.end || {}, eventType: ev.eventType || '' });
    });
    page = r.nextPageToken;
    if (!page) break;
  }
  return out;
}

/** Lit plusieurs calendriers en une seule exécution Apps Script (réduit fortement les délais d'actualisation). */
function listerTousEvenements_(cals, debut, fin) {
  const out = {};
  (cals || []).forEach(function (calId) {
    const id = String(calId || '').trim();
    if (!id) return;
    try {
      out[id] = { ok: true, evs: listerEvenements_(id, debut, fin) };
    } catch (err) {
      out[id] = { ok: false, error: String(err && err.message ? err.message : err) };
    }
  });
  return out;
}

function ressourceEvenement_(g, tz) {
  const res = {};
  if (g.summary !== undefined) res.summary = String(g.summary);
  if (g.description !== undefined) res.description = String(g.description);
  if (g.startTime) {
    if (g.allDay) {
      res.start = { date: String(g.startTime).slice(0, 10) };
      res.end = { date: String(g.endTime || g.startTime).slice(0, 10) };
    } else {
      res.start = { dateTime: String(g.startTime).slice(0, 19), timeZone: tz };
      res.end = { dateTime: String(g.endTime || g.startTime).slice(0, 19), timeZone: tz };
    }
  }
  return res;
}

function creerEvenement_(g) {
  const calId = g.calendarId && !/^principal$/i.test(g.calendarId) ? String(g.calendarId) : 'primary';
  const ev = Calendar.Events.insert(ressourceEvenement_(g, fuseau_()), calId);
  return { id: ev.id };
}

function modifierEvenement_(g) {
  if (!g.eventId) throw new Error('Événement sans identifiant.');
  const calId = g.calendarId && !/^principal$/i.test(g.calendarId) ? String(g.calendarId) : 'primary';
  const ev = Calendar.Events.patch(ressourceEvenement_(g, fuseau_()), calId, String(g.eventId));
  return { id: ev.id };
}

/* ============================================================================
 * TEMPS D'ÉCRAN (exports StayFree dans le dossier Drive indiqué dans Réglages, ligne dossier_ecrans)
 * ========================================================================== */

function fichiersDuDossier_(dossier, profondeur, liste) {
  const it = dossier.getFiles();
  while (it.hasNext()) {
    const f = it.next();
    if (/csv|text|spreadsheet|excel/i.test(f.getMimeType())) liste.push(f);
  }
  if (profondeur > 0) {
    const sous = dossier.getFolders();
    while (sous.hasNext()) fichiersDuDossier_(sous.next(), profondeur - 1, liste);
  }
  return liste;
}

function fichiersEcrans_() {
  const id = String(getReglageValue_('dossier_ecrans') || '').trim();
  if (!id) return [];
  const liste = fichiersDuDossier_(DriveApp.getFolderById(id), 2, []);
  liste.sort(function (a, b) { return b.getLastUpdated().getTime() - a.getLastUpdated().getTime(); });
  return liste.slice(0, 5).map(function (f) {
    return { id: f.getId(), title: f.getName(), modifiedTime: f.getLastUpdated().toISOString(), mimeType: f.getMimeType() };
  });
}

function dansDossier_(fichier, dossierId, profondeur) {
  const parents = fichier.getParents();
  while (parents.hasNext()) {
    const p = parents.next();
    if (p.getId() === dossierId) return true;
    if (profondeur > 0 && dansDossier_(p, dossierId, profondeur - 1)) return true;
  }
  return false;
}

function lireFichierEcrans_(fileId) {
  const id = String(getReglageValue_('dossier_ecrans') || '').trim();
  if (!id || !fileId) throw new Error('Dossier des écrans non indiqué dans Réglages.');
  const f = DriveApp.getFileById(String(fileId));
  if (!dansDossier_(f, id, 3)) throw new Error('Fichier hors du dossier des écrans.');
  if (f.getMimeType() === MimeType.GOOGLE_SHEETS) {
    const v = SpreadsheetApp.openById(f.getId()).getSheets()[0].getDataRange().getDisplayValues();
    return v.map(function (r) {
      return r.map(function (c) { return /[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(',');
    }).join('\n');
  }
  return f.getBlob().getDataAsString('UTF-8');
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
  const sh = feuillePour_('Repas', false);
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
  const sh = feuillePour_('Épicerie', false);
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
  const valStr = String(valeur === undefined || valeur === null ? '' : valeur).trim();
  if ((cle === 'lien_gemini' || cle === 'lien_claude') && valStr && !/^https:\/\//i.test(valStr)) {
    throw new Error('Le lien doit commencer par https://');
  }
  const sh = getSheetOrThrow_('Réglages');
  const data = sh.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]).trim() === cle) {
      sh.getRange(i + 1, 2).setValue(valStr);
      return { cle: cle, valeur: valStr };
    }
  }
  sh.appendRow([cle, valStr, 'Modifié depuis l\'app']);
  return { cle: cle, valeur: valStr };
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
      rows: [['Travail', '#3D7394', ''], ['Spiritualité', '#6E5B9A', ''], ['Sport', '#3B7A57', ''], ['Personnel', '#5A6E65', 'principal'], ['Commun', '#C0703A', '']] },
    { name: 'Météo', color: '#3D7394', headers: ['Date', 'Résumé', 'Max', 'Min', 'Précipitations (%)', 'Transport', 'Raison', 'Départ', 'Lever', 'Coucher', 'Matin', 'Soir'], rows: [] },
    { name: 'Méditations', color: '#6E5B9A', headers: ['Date', 'Minutes', 'Version', 'Notes'], rows: [] },
    { name: 'Méditations guidées', color: '#6E5B9A', headers: ['ID', 'Méditation', 'Ordre', 'Minutes', 'Titre', 'Texte'], rows: [] },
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
        ['lien_gemini', 'https://gemini.google.com/app', 'Lien du bouton Gemini (ou lien d\'un Gem dédié)'],
        ['assistant_defaut', 'claude', 'Assistant ouvert par le micro : claude, gemini ou choix'],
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
 * Agenda dans les deux sens : ce que Claude, Gemini ou l'app ajoute dans l'onglet Agenda (lignes sans « GA- »)
 * est créé dans le bon Google Agenda (selon Calendriers, sinon principal) avec sa vraie heure de fin,
 * puis revient par l'import comme une ligne GA-. Le domaine voyage dans la description : « [Domaine : Travail] ».
 */
function exporterAgenda_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName('Agenda');
  if (!sh || sh.getLastRow() < 2) return 0;
  const tz = fuseau_(ss);
  const calParDom = {};
  const shCal = ss.getSheetByName('Calendriers');
  if (shCal && shCal.getLastRow() > 1) {
    const cv = shCal.getDataRange().getValues();
    const ch = cv[0].map(String);
    const cDomC = findCol_(ch, ['Domaine']), cIdC = findCol_(ch, ['ID calendrier']);
    cv.slice(1).forEach(function (r) {
      const dom = String(r[cDomC] || '').trim();
      let cid = String(r[cIdC] || '').trim();
      if (dom && cid) calParDom[dom.toLowerCase()] = cid === 'principal' ? 'primary' : cid;
    });
  }
  const data = sh.getDataRange().getValues();
  const h = data[0].map(String);
  const c = function (n) { return findCol_(h, [n]); };
  const cId = c('ID'), cDate = c('Date'), cHeure = c('Heure'), cFin = c('Fin'),
    cTitre = c('Titre'), cStatut = c('Statut'), cNotes = c('Notes'), cDom = c('Domaine');
  const auj = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  const aSupprimer = [];
  for (let i = 1; i < data.length; i++) {
    const r = data[i];
    if (String(r[cId]).indexOf('GA-') === 0) continue;
    const date = r[cDate] instanceof Date ? Utilities.formatDate(r[cDate], tz, 'yyyy-MM-dd') : String(r[cDate]).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < auj) continue;
    if (cStatut !== -1 && /annul/i.test(String(r[cStatut]))) continue;
    const titre = String(r[cTitre] || '').trim();
    if (!titre) continue;
    const dom = cDom !== -1 ? String(r[cDom] || '').trim() : '';
    const desc = (dom ? '[Domaine : ' + dom + ']\n' : '') + (cNotes !== -1 ? String(r[cNotes] || '') : '');
    const min = cHeure !== -1 ? minutesOf_(r[cHeure]) : null;
    const minFin = cFin !== -1 ? minutesOf_(r[cFin]) : null;
    let evPayload;
    if (min === null) {
      const p = date.split('-').map(Number);
      const lendemain = Utilities.formatDate(new Date(p[0], p[1] - 1, p[2] + 1), tz, 'yyyy-MM-dd');
      evPayload = { summary: titre, description: desc, allDay: true, startTime: date, endTime: lendemain };
    } else {
      const finM = (minFin !== null && minFin > min) ? minFin : Math.min(23 * 60 + 59, min + 60);
      evPayload = { summary: titre, description: desc, allDay: false, startTime: date + 'T' + hhmm_(min) + ':00', endTime: date + 'T' + hhmm_(finM) + ':00' };
    }
    const calId = (dom && calParDom[dom.toLowerCase()]) || 'primary';
    try {
      Calendar.Events.insert(ressourceEvenement_(evPayload, tz), calId);
    } catch (err) {
      if (calId === 'primary') throw err;
      Calendar.Events.insert(ressourceEvenement_(evPayload, tz), 'primary');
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
 * Dossiers de documents financiers : Factures (Réglages : dossier_factures), et à côté de lui les dossiers
 * Paies et Relevés (ou les Réglages dossier_paies et dossier_releves s'ils sont remplis).
 * Seuls les fichiers posés directement dans ces dossiers comptent : le sous-dossier Archive n'est jamais lu.
 */
function dossiersFinance_() {
  const out = [];
  const idF = String(getReglageValue_('dossier_factures') || '').trim();
  const idP = String(getReglageValue_('dossier_paies') || '').trim();
  const idR = String(getReglageValue_('dossier_releves') || '').trim();
  let fact = null;
  if (idF) { fact = DriveApp.getFolderById(idF); out.push({ nom: 'Factures', dossier: fact }); }
  if (idP) out.push({ nom: 'Paies', dossier: DriveApp.getFolderById(idP) });
  if (idR) out.push({ nom: 'Relevés', dossier: DriveApp.getFolderById(idR) });
  if (fact && (!idP || !idR)) {
    const parents = fact.getParents();
    if (parents.hasNext()) {
      const it = parents.next().getFolders();
      while (it.hasNext()) {
        const d = it.next(), n = d.getName();
        if (!idP && /^paies?$/i.test(n.trim())) out.push({ nom: 'Paies', dossier: d });
        if (!idR && /^relev/i.test(n.trim())) out.push({ nom: 'Relevés', dossier: d });
      }
    }
  }
  return out;
}

/** Liste les nouveaux documents financiers, ou (archiver) range ceux de la liste dans le sous-dossier Archive. */
function docsFinance_(archiver, ids) {
  const tz = Session.getScriptTimeZone();
  const voulus = {};
  (ids || []).forEach(function (id) { voulus[String(id)] = true; });
  const documents = [];
  let archives = 0;
  dossiersFinance_().forEach(function (x) {
    let archive = null;
    const it = x.dossier.getFiles();
    while (it.hasNext()) {
      const f = it.next();
      if (!archiver) {
        documents.push({ id: f.getId(), nom: f.getName(), dossier: x.nom, date: Utilities.formatDate(f.getDateCreated(), tz, 'yyyy-MM-dd') });
        continue;
      }
      if (!voulus[f.getId()]) continue;
      if (!archive) {
        const a = x.dossier.getFoldersByName('Archive');
        archive = a.hasNext() ? a.next() : x.dossier.createFolder('Archive');
      }
      f.moveTo(archive);
      archives++;
    }
  });
  if (archiver) {
    // Les factures rangées sont notées comme lues dans l'onglet Factures.
    try {
      const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Factures');
      if (sh && sh.getLastRow() > 1) {
        const v = sh.getDataRange().getValues();
        const h = v[0].map(String);
        const cD = findCol_(h, ['ID Drive']), cL = findCol_(h, ['Lue']);
        if (cD !== -1 && cL !== -1) for (let i = 1; i < v.length; i++) if (voulus[String(v[i][cD])]) sh.getRange(i + 1, cL + 1).setValue('oui');
      }
    } catch (err) { console.warn('Factures lues : ' + err); }
  }
  documents.sort(function (a, b) { return a.dossier.localeCompare(b.dossier) || a.date.localeCompare(b.date); });
  return { documents: documents, archives: archives };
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

/**
 * Synchro de l'onglet Agenda avec Google Agenda (toutes les heures), au même format que l'app :
 * une ligne « GA-<identifiant Google> » par événement, du mois passé aux 4 prochains mois.
 * Le Statut déjà donné dans l'app est gardé ; les événements plus anciens restent comme archive.
 */
function importerAgendas_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const shAg = ss.getSheetByName('Agenda');
  if (!shAg) return;
  const tz = fuseau_();
  const shCal = ss.getSheetByName('Calendriers');
  const cals = {};
  if (shCal && shCal.getLastRow() > 1) {
    const v = shCal.getDataRange().getValues();
    const h = v[0].map(String);
    const cDom = findCol_(h, ['Domaine']), cId = findCol_(h, ['ID calendrier']);
    v.slice(1).forEach(function (r) {
      const dom = String(r[cDom] || '').trim();
      let id = String(r[cId] || '').trim();
      if (!dom || !id) return;
      if (id === 'principal') id = 'primary';
      if (!cals[id]) cals[id] = dom;
    });
  }
  if (!cals.primary) cals.primary = 'Personnel';

  const n = new Date();
  const debut = Utilities.formatDate(new Date(n.getFullYear(), n.getMonth(), n.getDate() - 30), tz, 'yyyy-MM-dd') + 'T00:00:00';
  const fin = Utilities.formatDate(new Date(n.getFullYear(), n.getMonth(), n.getDate() + 120), tz, 'yyyy-MM-dd') + 'T00:00:00';

  const existant = lireFeuille_(shAg, tz);
  const h0 = (existant[0] || ENTETES_AGENDA).map(String);
  const anciens = {};
  existant.slice(1).forEach(function (r) {
    const o = {};
    h0.forEach(function (k, i) { o[k] = r[i]; });
    anciens[String(o['ID'])] = o;
  });
  const hhmm = function (dt) { const m = /T(\d{2}:\d{2})/.exec(String(dt || '')); return m ? m[1] : ''; };
  const lignes = [ENTETES_AGENDA];
  const vus = {};
  Object.keys(cals).forEach(function (calId) {
    let evs = [];
    try { evs = listerEvenements_(calId, debut, fin); } catch (err) { console.warn('Agenda ' + calId + ' : ' + err); return; }
    evs.forEach(function (ev) {
      if (!ev || !ev.id || ev.status === 'cancelled') return;
      if (ev.eventType === 'birthday' || /^joyeux anniversaire/i.test(String(ev.summary || ''))) return; // ta fête (profil Google) ne va pas dans l'Agenda
      const id = 'GA-' + ev.id;
      if (vus[id]) return;
      vus[id] = true;
      const desc = String(ev.description || '').replace(/<[^>]+>/g, ' ');
      const tag = /\[Domaine\s*:\s*([^\]]+)\]/i.exec(desc);
      const date = ev.start && (ev.start.date || String(ev.start.dateTime || '').slice(0, 10));
      const ancien = anciens[id] || {};
      lignes.push([id, date || '', ev.start && ev.start.dateTime ? hhmm(ev.start.dateTime) : '', String(ev.summary || '(sans titre)'),
        ancien['Statut'] || 'À faire', desc.replace(/\[Domaine\s*:[^\]]*\]\s*/i, '').trim(),
        tag ? tag[1].trim() : cals[calId], ev.end && ev.end.dateTime ? hhmm(ev.end.dateTime) : '', calId]);
    });
  });
  // Archive : les événements plus anciens que la fenêtre lue restent.
  Object.keys(anciens).forEach(function (id) {
    const a = anciens[id];
    if (!vus[id] && String(a['Date'] || '') < debut.slice(0, 10)) lignes.push(ENTETES_AGENDA.map(function (k) { return a[k] !== undefined ? a[k] : ''; }));
  });
  ecrireFeuille_(shAg, lignes, tz);
}
