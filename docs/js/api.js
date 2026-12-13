/**
 * Version téléphone (PWA) : les données vivent dans tes Google Sheets, lues et écrites par ton script Google
 * (Apps Script, déployé en application Web). L'app parle au script avec l'adresse /exec et une clé secrète,
 * données une seule fois par le lien magique (?setup=...). Sans connexion, ou en mode démo, l'app montre la démo fictive.
 * Les onglets partagés avec Gabriel (Alimentation, Finances commun, Relation, Centre) sont dans le Sheet « Commun » :
 * le script s'en occupe, l'app n'a rien à savoir de plus.
 * Clés du stockage local préfixées « mpp_ » : d'autres apps peuvent partager l'origine fractalbuddha.github.io.
 */
(function (global) {
  'use strict';

  const KEY_CONFIG = 'mpp_config_v1';
  const KEY_CACHE = 'mpp_cache_v1';
  const KEY_DEMO = 'mpp_demo_v2';
  const KEY_IMG = 'mpp_img_v1';
  const KEY_METEO = 'mpp_meteo_v1';
  const KEY_QUEUE = 'mpp_queue_v1';
  const KEY_DB = 'mpp_db_';
  const CACHE_PHOTOS = 'mpp-photos-v1';

  const COMMUNS = ['Repas', 'Plan semaine', 'Épicerie', 'Garde-manger', 'Historique repas', 'Sélection repas',
    'Commun fixes', 'Commun dépenses', 'Commun comptes', 'Relation', 'Centre'];
  const MUTATIONS_ATOMIQUES = ['toggleEpicerie', 'setIntention', 'setAction', 'setDemarche', 'setBudget', 'setFixe',
    'toggleAgenda', 'setDette', 'addDette', 'setVueGenerale', 'setReglage', 'setRepas', 'ajouterLigne', 'majLigne', 'ordonnerLignes'];
  function estCommun(nom) { return COMMUNS.indexOf(nom) !== -1; }

  const base = { data: null, pret: false, erreur: '', maj: 0, enCours: null, abonnes: [] };
  const commun = { actif: false, erreur: '', maj: 0 };
  let mutationNonSupportee = false;
  let evenementsTousNonSupporte = false;
  let vidageEnCours = null;

  function lire(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }
  function ecrire(k, v) { try { localStorage.setItem(k, v); } catch (_) {} }
  function retirer(k) { try { localStorage.removeItem(k); } catch (_) {} }

  // Lien de démo à partager (?demo) : cet onglet reste en démo, sans toucher à la connexion enregistrée.
  function demoForcee() {
    try {
      if (new URLSearchParams(global.location.search).has('demo')) sessionStorage.setItem('mpp_force_demo', '1');
      return sessionStorage.getItem('mpp_force_demo') === '1';
    } catch (_) { return false; }
  }

  function loadConfig() {
    if (demoForcee()) return { mode: 'demo', url: '', token: '' };
    try { const raw = lire(KEY_CONFIG); if (raw) return JSON.parse(raw); } catch (_) {}
    return { mode: 'demo', url: '', token: '' };
  }
  function saveConfig(cfg) { ecrire(KEY_CONFIG, JSON.stringify(cfg)); }
  function isLive(cfg) {
    const c = cfg || loadConfig();
    return c.mode === 'live' && Boolean(c.url) && Boolean(c.token);
  }

  function getCachedData() {
    try { const raw = lire(KEY_CACHE); return raw ? JSON.parse(raw) : null; } catch (_) { return null; }
  }
  function setCachedData(data) { ecrire(KEY_CACHE, JSON.stringify({ ts: Date.now(), data: data })); }

  function todayKey() {
    const d = new Date();
    return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  }
  function getDemoData() {
    try {
      const raw = lire(KEY_DEMO);
      if (raw) {
        const saved = JSON.parse(raw);
        if (saved && saved.jour === todayKey() && saved.data) return saved.data;
      }
    } catch (_) {}
    const fresh = global.DemoData.createDemoData(new Date());
    saveDemoData(fresh);
    return fresh;
  }
  function saveDemoData(data) { ecrire(KEY_DEMO, JSON.stringify({ jour: todayKey(), data: data })); }
  function resetDemoData() { const f = global.DemoData.createDemoData(new Date()); saveDemoData(f); return f; }

  /**
   * Configuration en un clic par le lien ?setup=base64({url,token}).
   * Nettoie aussitôt l'adresse pour que la clé secrète ne reste pas dans l'historique.
   */
  function consumeSetupParam() {
    try {
      const params = new URLSearchParams(global.location.search);
      const encoded = params.get('setup');
      if (!encoded) return false;
      const normalized = encoded.replace(/-/g, '+').replace(/_/g, '/');
      const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
      const parsed = JSON.parse(atob(padded));
      global.history.replaceState(null, '', global.location.pathname + global.location.hash);
      if (parsed && parsed.url && parsed.token) {
        saveConfig({ mode: 'live', url: String(parsed.url).trim(), token: String(parsed.token).trim() });
        retirer(KEY_CACHE);
        base.data = null; base.maj = 0;
        return true;
      }
    } catch (_) {}
    return false;
  }

  function avertir() { base.abonnes.forEach(function (cb) { try { cb(); } catch (_) {} }); }
  function surChangement(cb) { base.abonnes.push(cb); }

  /* ---- Appels au script Google ---- */
  function adresse(cfg, params) {
    const q = Object.keys(params).map(function (k) { return k + '=' + encodeURIComponent(params[k]); }).join('&');
    return cfg.url + (cfg.url.indexOf('?') === -1 ? '?' : '&') + q + '&token=' + encodeURIComponent(cfg.token);
  }
  async function lireReponse(res) {
    let json = null;
    try { json = await res.json(); } catch (_) {
      throw new Error('Le script Google a répondu autre chose que des données (vérifie qu\'il est déployé pour « Tout le monde »).');
    }
    if (!json || !json.ok) throw new Error((json && json.error) || 'Le script Google n\'a pas pu répondre.');
    return json;
  }
  /* Un appel au script qui ne répond pas s'arrête au bout du délai, au lieu de faire tourner l'app sans fin. */
  async function avecDelai(url, opts, ms) {
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const t = ctl ? setTimeout(function () { ctl.abort(); }, ms) : null;
    try {
      return await fetch(url, ctl ? Object.assign({ signal: ctl.signal }, opts) : opts);
    } catch (e) {
      if (e && e.name === 'AbortError') throw new Error(opts.method === 'POST'
        ? 'Le script Google n\'a pas confirmé à temps. Actualise pour voir si le changement est passé.'
        : 'Le script Google ne répond pas (plus de ' + Math.round(ms / 1000) + ' s). Réessaie dans un instant.');
      throw new Error('Pas de connexion au script Google. Vérifie ton réseau.');
    } finally { if (t) clearTimeout(t); }
  }
  async function appelGet(params, cfg) {
    const c = cfg || loadConfig();
    if (!isLive(c)) throw new Error('Pas connecté à tes données.');
    const res = await avecDelai(adresse(c, params), { method: 'GET', credentials: 'omit', redirect: 'follow' }, 40000);
    return lireReponse(res);
  }
  async function appelPost(corps, cfg) {
    const c = cfg || loadConfig();
    if (!isLive(c)) throw new Error('Pas connecté à tes données.');
    // text/plain : pas de requête préalable (CORS), le script lit le JSON lui-même.
    const res = await avecDelai(c.url, { method: 'POST', credentials: 'omit', redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ token: c.token }, corps)) }, 60000);
    return lireReponse(res);
  }

  function retenir(json) {
    base.data = json.data;
    base.pret = true;
    base.erreur = '';
    base.maj = Date.now();
    const ci = json.commun || {};
    commun.actif = Boolean(ci.actif);
    commun.erreur = ci.erreur || '';
    commun.maj = Date.now();
    setCachedData(base.data);
  }

  /** Lit toutes les données. Une lecture de moins de 20 secondes est réutilisée telle quelle. */
  async function fetchLiveData(cfg, force) {
    if (!force && base.data && Date.now() - base.maj < 20000) return base.data;
    if (base.enCours) return base.enCours;
    base.enCours = (async function () {
      try {
        if (lireFile().length) await viderFile(cfg);
        const json = await appelGet({ action: 'data' }, cfg);
        retenir(json);
        // S'il reste des changements locaux non envoyés, on les réapplique par-dessus les données reçues.
        const restants = lireFile();
        if (restants.length) {
          restants.forEach(function (item) { try { applyLocalMutation(base.data, item.action, item.payload); } catch (_) {} });
          setCachedData(base.data);
        }
        return base.data;
      } catch (e) {
        base.erreur = (e && e.message) || 'Connexion impossible.';
        throw e;
      } finally { base.enCours = null; }
    })();
    return base.enCours;
  }

  /** Relit tout (pour voir ce que Gabriel a changé dans le commun), puis prévient l'app. */
  async function chargerCommun() {
    if (!isLive()) return;
    try { await fetchLiveData(null, true); avertir(); } catch (_) { avertir(); }
  }
  setInterval(function () { if (isLive() && base.data && !document.hidden) chargerCommun(); }, 180000);
  try { document.addEventListener('visibilitychange', function () {
    if (!document.hidden && isLive() && base.data && Date.now() - base.maj > 60000) chargerCommun();
  }); } catch (_) {}

  function etatCommun() {
    if (!isLive()) return null;
    return { actif: commun.actif, erreur: commun.erreur, maj: commun.maj, onglets: COMMUNS.slice() };
  }
  function etatBase() {
    const live = isLive();
    return { branchee: live, pret: live && base.pret, vide: false, erreur: base.erreur,
      onglets: base.data ? Object.keys(base.data).length : 0 };
  }

  async function fetchImage() {
    const cfg = loadConfig();
    if (!isLive(cfg)) return { ok: true, dataUrl: global.DemoData.DEMO_IMAGE_SVG, name: 'Illustration démo' };
    try {
      const json = await appelGet({ action: 'image' }, cfg);
      if (json && json.dataUrl) { ecrire(KEY_IMG, json.dataUrl); return json; }
    } catch (_) {}
    return { ok: true, dataUrl: lire(KEY_IMG) || null };
  }

  /* ---- Photos des repas : miniatures Drive servies par le script, gardées sur le téléphone ---- */
  const photos = {};
  const erreursPhoto = {};
  const file = [];
  let actives = 0;
  function enFile(tache) {
    return new Promise(function (ok) {
      file.push(function () { return tache().then(ok, function () { ok(null); }); });
      suivante();
    });
  }
  function suivante() {
    while (actives < 2 && file.length) {
      const t = file.shift();
      actives++;
      t().then(function () { actives--; suivante(); });
    }
  }
  function clePhoto(id) { return new Request('./__photos__/' + encodeURIComponent(id)); }
  async function photoEnCache(id) {
    try {
      if (!global.caches) return null;
      const c = await caches.open(CACHE_PHOTOS);
      const r = await c.match(clePhoto(id));
      return r ? await r.text() : null;
    } catch (_) { return null; }
  }
  async function garderPhoto(id, dataUrl) {
    try { if (global.caches) { const c = await caches.open(CACHE_PHOTOS); await c.put(clePhoto(id), new Response(dataUrl)); } } catch (_) {}
  }
  /** charger = false : seulement la copie déjà gardée ; true : la demande au script si besoin. */
  async function fetchPhoto(ref, charger) {
    if (!ref) return null;
    if (!isLive() || ref === 'demo') return global.DemoData.DEMO_IMAGE_SVG;
    const id = String(ref);
    if (id.indexOf('https://') === 0) return id;
    if (photos[id]) return photos[id];
    const cache = await photoEnCache(id);
    if (cache) { photos[id] = cache; return cache; }
    if (!charger) return null;
    return enFile(async function () {
      try {
        const json = await appelGet({ action: 'photo', id: id });
        if (!json.dataUrl) { erreursPhoto[id] = 'Photo non disponible.'; return null; }
        photos[id] = json.dataUrl;
        delete erreursPhoto[id];
        garderPhoto(id, json.dataUrl);
        return json.dataUrl;
      } catch (e) {
        erreursPhoto[id] = (e && e.message) || 'erreur';
        return null;
      }
    });
  }
  function erreurPhoto(id) { return erreursPhoto[id] || ''; }

  async function fetchPassage(citationId) {
    try { return await appelGet({ action: 'passage', id: citationId }); }
    catch (e) { return { ok: false, error: (e && e.message) || 'Connexion impossible.' }; }
  }

  async function testConnection(cfg) {
    const json = await appelGet({ action: 'ping' }, cfg);
    return json;
  }

  /* ---- Météo : Open-Meteo directement (gratuit, sans clé), position prise dans Réglages ---- */
  function reglage(cle) {
    const d = base.data || ((getCachedData() || {}).data) || {};
    const r = (d['Réglages'] || []).find(function (x, i) { return i > 0 && x[0] === cle; });
    return r ? r[1] : '';
  }
  async function lireMeteo() {
    const lat = parseFloat(String(reglage('meteo_latitude')).replace(',', '.'));
    const lon = parseFloat(String(reglage('meteo_longitude')).replace(',', '.'));
    if (!isFinite(lat) || !isFinite(lon)) throw { code: 'meteo_position', message: 'Indique meteo_latitude et meteo_longitude dans Réglages.' };
    const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + lat + '&longitude=' + lon +
      '&current=temperature_2m,weather_code&hourly=temperature_2m,precipitation_probability,weather_code' +
      '&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=America%2FToronto&forecast_days=3';
    try {
      const res = await fetch(url, { credentials: 'omit' });
      if (!res.ok) throw new Error('météo ' + res.status);
      const j = await res.json();
      if (!j || !j.hourly) throw new Error('météo vide');
      const out = { current: j.current || null, hourly: j.hourly, daily: j.daily || null, depuisCache: 0 };
      ecrire(KEY_METEO, JSON.stringify({ maj: Date.now(), m: out }));
      return out;
    } catch (e) {
      try {
        const c = JSON.parse(lire(KEY_METEO) || 'null');
        if (c && c.m && c.m.hourly) return Object.assign({}, c.m, { depuisCache: c.maj });
      } catch (_) {}
      throw { code: 'meteo_vide', message: 'La météo n\'a pas pu être lue pour l\'instant. Touche Actualiser dans quelques minutes.' };
    }
  }

  /* ---- Google Agenda, par le script ---- */
  async function listerEvenements(calendrier, debut, fin) {
    const json = await appelGet({ action: 'evenements', cal: calendrier, debut: debut, fin: fin });
    return json.evenements || [];
  }
  async function listerTousEvenements(cals, debut, fin) {
    const ids = (cals || []).slice();
    if (!ids.length) return {};
    if (!evenementsTousNonSupporte) {
      try {
        const json = await appelGet({ action: 'evenementsTous', cals: JSON.stringify(ids), debut: debut, fin: fin });
        if (json && json.calendriers) return json.calendriers;
      } catch (err) {
        if (/inconnue|non autoris/i.test(String((err && err.message) || ''))) evenementsTousNonSupporte = true;
        else throw err;
      }
    }
    // Repli compatible avec l'ancienne version de Code.gs (un appel par calendrier)
    const lus = await Promise.all(ids.map(function (calId) {
      return listerEvenements(calId, debut, fin).then(
        function (evs) { return { ok: true, evs: evs || [] }; },
        function (err) { return { ok: false, error: (err && err.message) || 'erreur', err: err }; }
      );
    }));
    const out = {};
    ids.forEach(function (calId, i) { out[calId] = lus[i]; });
    return out;
  }
  async function creerEvenement(e) { return appelPost({ action: 'creerEvenement', evenement: e }); }
  async function modifierEvenement(e) { return appelPost({ action: 'modifierEvenement', evenement: e }); }

  /**
   * Petits outils que l'artefact prenait chez les connecteurs Claude.
   * Google Drive : seulement le dossier des exports StayFree (le script refuse le reste).
   * Nana (prix d'épicerie) passe par Claude : pas offert dans l'app du téléphone.
   */
  async function appelOutil(serveur, outil, entree) {
    if (serveur === 'Google Drive' && outil === 'search_files') {
      const json = await appelGet({ action: 'fichiersEcrans' });
      return { files: json.fichiers || [] };
    }
    if (serveur === 'Google Drive' && outil === 'read_file_content') {
      const json = await appelGet({ action: 'lireFichierEcrans', id: (entree && entree.fileId) || '' });
      return { fileContent: json.contenu || '' };
    }
    throw { code: 'hors_claude', message: serveur === 'Nana'
      ? 'Les prix de Nana passent par Claude : ils ne sont pas offerts dans l\'app du téléphone.'
      : 'Pas offert dans l\'app du téléphone.' };
  }

  /** Petit coffre local (remplace la base de l'artefact pour les caches : StayFree, prix). */
  function dbDoc(chemin) {
    const k = KEY_DB + chemin;
    return {
      get: async function () {
        let v = null;
        try { v = JSON.parse(lire(k) || 'null'); } catch (_) { v = null; }
        return { exists: v !== null, data: function () { return v; } };
      },
      set: async function (obj) { ecrire(k, JSON.stringify(obj)); }
    };
  }

  /** Dictée par la reconnaissance vocale du navigateur (Chrome sur Android), même forme que celle de Claude. */
  function dictee() {
    const SR = global.SpeechRecognition || global.webkitSpeechRecognition;
    if (!SR) return null;
    const cb = { partiel: [], final: [], etat: [] };
    let rec = null;
    const emettre = function (liste, x) { liste.forEach(function (f) { try { f(x); } catch (_) {} }); };
    return {
      onPartial: function (f) { cb.partiel.push(f); },
      onFinal: function (f) { cb.final.push(f); },
      onState: function (f) { cb.etat.push(f); },
      start: function () {
        return new Promise(function (ok, ko) {
          try {
            rec = new SR();
            rec.lang = 'fr-CA';
            rec.interimResults = true;
            rec.continuous = true;
            rec.onresult = function (ev) {
              let partiel = '';
              for (let i = ev.resultIndex; i < ev.results.length; i++) {
                const t = ev.results[i][0].transcript;
                if (ev.results[i].isFinal) emettre(cb.final, { text: t.trim() }); else partiel += t;
              }
              if (partiel) emettre(cb.partiel, { text: partiel.trim() });
            };
            rec.onerror = function (ev) {
              emettre(cb.etat, { state: 'idle' });
              if (ev && (ev.error === 'not-allowed' || ev.error === 'service-not-allowed')) ko({ code: 'not_granted' });
            };
            rec.onend = function () { emettre(cb.etat, { state: 'idle' }); };
            rec.onstart = function () { emettre(cb.etat, { state: 'listening' }); ok(); };
            rec.start();
          } catch (e) { ko(e); }
        });
      },
      stop: function () { try { if (rec) rec.stop(); } catch (_) {} return Promise.resolve(); }
    };
  }

  /* ---- File d'attente hors-ligne & écritures ---- */
  function lireFile() {
    try { const raw = lire(KEY_QUEUE); const q = raw ? JSON.parse(raw) : []; return Array.isArray(q) ? q : []; }
    catch (_) { return []; }
  }
  function sauverFile(q) {
    if (!q || !q.length) retirer(KEY_QUEUE);
    else ecrire(KEY_QUEUE, JSON.stringify(q.slice(-50)));
  }
  function estErreurReseau(err) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
    const msg = String((err && err.message) || '');
    return /pas de connexion|vérifie ton réseau|failed to fetch|networkerror/i.test(msg);
  }
  async function lireOnglets(noms, cfg) {
    const json = await appelGet({ action: 'onglets', noms: JSON.stringify(noms) }, cfg);
    return json.onglets || {};
  }

  /** Envoie une mutation au script : porte atomique rapide si supportée, sinon repli sur ecrireOnglets. */
  async function envoyerMutation(action, payload, avant, dataLocale, cfg) {
    if (!mutationNonSupportee && MUTATIONS_ATOMIQUES.indexOf(action) !== -1) {
      try {
        await appelPost({ action: 'mutation', type: action, payload: payload }, cfg);
        return dataLocale;
      } catch (err) {
        if (/non autoris|non prise en charge|inconnue/i.test(String((err && err.message) || ''))) {
          mutationNonSupportee = true;
        } else {
          throw err;
        }
      }
    }
    let data = dataLocale;
    let changes = Object.keys(data).filter(function (k) { return JSON.stringify(data[k]) !== JSON.stringify(avant[k]); });
    if (!changes.length) return data;
    const partages = changes.filter(estCommun);
    if (partages.length) {
      // On relit d'abord ces onglets pour ne pas écraser ce que le partenaire vient d'y mettre.
      let frais;
      try { frais = await lireOnglets(partages, cfg); }
      catch (e) { throw new Error('Le Google Sheet commun ne répond pas. Réessaie dans un instant.'); }
      const base2 = JSON.parse(JSON.stringify(avant));
      partages.forEach(function (n) { if (frais[n] && frais[n].length) base2[n] = frais[n]; });
      data = JSON.parse(JSON.stringify(base2));
      applyLocalMutation(data, action, payload);
      changes = Object.keys(data).filter(function (k) { return JSON.stringify(data[k]) !== JSON.stringify(base2[k]); });
      if (!changes.length) return data;
    }
    const envoi = {};
    changes.forEach(function (n) { envoi[n] = data[n]; });
    await appelPost({ action: 'ecrireOnglets', onglets: envoi }, cfg);
    return data;
  }

  async function viderFile(cfg) {
    if (!isLive(cfg) || vidageEnCours) return vidageEnCours || 0;
    const q = lireFile();
    if (!q.length) return 0;
    vidageEnCours = (async function () {
      let envoyes = 0;
      const reste = [];
      let baseCourante = base.data || ((getCachedData() || {}).data) || {};
      for (let i = 0; i < q.length; i++) {
        const item = q[i];
        try {
          const copie = JSON.parse(JSON.stringify(baseCourante));
          applyLocalMutation(copie, item.action, item.payload);
          baseCourante = await envoyerMutation(item.action, item.payload, baseCourante, copie, cfg);
          envoyes++;
        } catch (err) {
          if (estErreurReseau(err)) {
            reste.push.apply(reste, q.slice(i));
            break;
          }
          // Erreur métier définitive (ex. ligne supprimée) : on n'empêche pas la suite de passer.
        }
      }
      sauverFile(reste);
      if (envoyes) {
        base.data = baseCourante;
        base.maj = Date.now();
        setCachedData(baseCourante);
      }
      vidageEnCours = null;
      if (envoyes) avertir();
      return envoyes;
    })();
    return vidageEnCours;
  }

  try {
    global.addEventListener('online', function () {
      if (isLive() && lireFile().length) viderFile().catch(function () {});
    });
  } catch (_) {}

  function enAttente() { return lireFile().length; }

  async function mutate(action, payload, opts) {
    if (!isLive()) {
      const data = getDemoData();
      applyLocalMutation(data, action, payload);
      saveDemoData(data);
      if (opts && typeof opts.onLocal === 'function') opts.onLocal(data);
      return data;
    }
    if (!base.data) {
      const cached = getCachedData();
      if (cached && cached.data) base.data = cached.data;
      else {
        try { await fetchLiveData(); } catch (_) {}
        if (!base.data) throw new Error('Données encore en chargement, réessaie dans un instant.');
      }
    }
    const avant = base.data;
    const dataLocale = JSON.parse(JSON.stringify(avant));
    applyLocalMutation(dataLocale, action, payload);
    const changes = Object.keys(dataLocale).filter(function (k) { return JSON.stringify(dataLocale[k]) !== JSON.stringify(avant[k]); });
    if (!changes.length) return dataLocale;

    // UI optimiste : on applique localement tout de suite pour une réponse instantanée sur téléphone.
    base.data = dataLocale;
    setCachedData(dataLocale);
    if (opts && typeof opts.onLocal === 'function') opts.onLocal(dataLocale);

    try {
      // Si des changements attendaient hors-ligne, on les passe d'abord dans l'ordre.
      if (lireFile().length) await viderFile();
      const finalData = await envoyerMutation(action, payload, avant, dataLocale);
      base.data = finalData;
      base.maj = Date.now();
      setCachedData(finalData);
      return finalData;
    } catch (err) {
      if (estErreurReseau(err)) {
        const q = lireFile();
        q.push({ action: action, payload: payload, ts: Date.now() });
        sauverFile(q);
        if (opts && typeof opts.onQueued === 'function') opts.onQueued(q.length);
        return dataLocale;
      }
      // Revenir en arrière si le serveur a refusé la modification.
      base.data = avant;
      setCachedData(avant);
      if (opts && typeof opts.onRollback === 'function') opts.onRollback(avant);
      throw err;
    }
  }

  async function importerDepart() { throw new Error('Tes données sont déjà dans ton Google Sheet.'); }

  function applyLocalMutation(data, action, p) {
    if (action === 'setBudget') {
      const rows = data['Budgets'] || [];
      for (let i = 1; i < rows.length; i++) {
        if (String(rows[i][0]).toLowerCase() === String(p.categorie).toLowerCase()) {
          rows[i][2] = p.montant === '' || p.montant === null ? '' : Number(p.montant);
          break;
        }
      }
    } else if (action === 'setFixe') {
      const rows = data['Fixes'] || [];
      for (let i = 1; i < rows.length; i++) {
        if ((p.id && rows[i][0] === p.id) || String(rows[i][1]).toLowerCase() === String(p.nom).toLowerCase()) {
          rows[i][2] = Number(p.montant);
          if (p.tauxTaxe !== undefined && p.tauxTaxe !== '') rows[i][3] = Number(p.tauxTaxe);
          break;
        }
      }
    } else if (action === 'toggleAgenda') {
      const rows = data['Agenda'] || [];
      const h = rows[0] || [];
      const cId = h.indexOf('ID'), cT = h.indexOf('Titre'), cS = h.indexOf('Statut');
      for (let i = 1; i < rows.length; i++) {
        if ((p.id && rows[i][cId] === p.id) || rows[i][cT] === p.titre) {
          rows[i][cS] = p.statut;
          break;
        }
      }
    } else if (action === 'ajouterLigne') {
      if (!data[p.onglet] || !data[p.onglet].length) data[p.onglet] = [p.entetes || Object.keys(p.valeurs)];
      const rows = data[p.onglet];
      const h = rows[0];
      Object.keys(p.valeurs).forEach(function (k) { if (h.indexOf(k) === -1) { h.push(k); rows.forEach(function (r, i) { if (i) r.push(''); }); } });
      rows.push(h.map(function (k) { return p.valeurs[k] !== undefined ? p.valeurs[k] : ''; }));
    } else if (action === 'majLigne') {
      const rows = data[p.onglet] || [];
      const h = rows[0] || [];
      const cId = h.indexOf(p.cle || 'ID');
      Object.keys(p.valeurs).forEach(function (k) { if (h.indexOf(k) === -1) { h.push(k); rows.forEach(function (r, i) { if (i) r.push(''); }); } });
      for (let i = 1; i < rows.length; i++) {
        if (String(rows[i][cId]) === String(p.id)) {
          Object.keys(p.valeurs).forEach(function (k) { rows[i][h.indexOf(k)] = p.valeurs[k]; });
          break;
        }
      }
    } else if (action === 'ordonnerLignes') {
      const rows = data[p.onglet] || [];
      const h = rows[0] || [];
      const cId = h.indexOf('ID'), cO = h.indexOf(p.colonne || 'Ordre');
      if (cId !== -1 && cO !== -1) for (let i = 1; i < rows.length; i++) {
        const k = String(rows[i][cId]);
        if (Object.prototype.hasOwnProperty.call(p.ordres, k)) rows[i][cO] = p.ordres[k];
      }
    } else if (action === 'remplacerOnglet') {
      data[p.onglet] = p.lignes;
    } else if (action === 'promotePensee') {
      const rows = data['Pensées'] || [];
      const items = rows.slice(1);
      const idx = items.findIndex(function (r) { return (p.id && r[0] === p.id) || r[2] === p.texte; });
      if (idx !== -1) {
        const chosen = items.splice(idx, 1)[0];
        items.sort(function (a, b) { return Number(a[1]) - Number(b[1]); });
        items.unshift(chosen);
        items.forEach(function (r, k) { r[1] = k + 1; });
        data['Pensées'] = [rows[0]].concat(items);
      }
    } else if (action === 'setIntention') {
      const rows = data['Intentions'] || [];
      const h = rows[0] || [];
      const cId = h.indexOf('ID');
      const cFaite = h.indexOf('Faite');
      for (let i = 1; i < rows.length; i++) {
        if (rows[i][cId] === p.id) {
          rows[i][cFaite] = p.faite || '';
          break;
        }
      }
    } else if (action === 'setAction') {
      const rows = data['Actions'] || [];
      const h = rows[0] || [];
      const cId = h.indexOf('ID');
      const cStatut = h.indexOf('Statut');
      for (let i = 1; i < rows.length; i++) {
        if (rows[i][cId] === p.id) {
          rows[i][cStatut] = p.statut === 'Fait' ? 'Fait' : 'À faire';
          break;
        }
      }
    } else if (action === 'setDemarche') {
      const rows = data['Démarches'] || [];
      const h = rows[0] || [];
      const cId = h.indexOf('ID'); const cEtat = h.indexOf('État'); const cRel = h.indexOf('Relancer le');
      for (let i = 1; i < rows.length; i++) {
        if (rows[i][cId] === p.id) {
          rows[i][cEtat] = ['À faire', 'En attente', 'Fait'].indexOf(p.etat) !== -1 ? p.etat : 'À faire';
          if (cRel !== -1) rows[i][cRel] = p.etat === 'En attente' ? (p.relancer || '') : '';
          break;
        }
      }
    } else if (action === 'setDette') {
      const rows = data['Dettes'] || [];
      const h = rows[0] || [];
      for (let i = 1; i < rows.length; i++) {
        if (rows[i][h.indexOf('ID')] === p.id) { rows[i][h.indexOf('État')] = p.etat === 'Payé' ? 'Payé' : 'À payer'; break; }
      }
    } else if (action === 'setVueGenerale') {
      const rows = data['Vue générale'] || (data['Vue générale'] = [['ID', 'Montrer']]);
      const v = p.montrer ? 'oui' : 'non';
      const r = rows.find(function (x, i) { return i > 0 && x[0] === p.id; });
      if (r) r[1] = v; else rows.push([p.id, v]);
    } else if (action === 'addDette') {
      const rows = data['Dettes'] || (data['Dettes'] = [['ID', 'Date', 'Personne', 'Sens', 'Montant', 'État', 'Note']]);
      const h = rows[0];
      const n = rows.length;
      const v = { 'ID': 'DT-' + (100 + n), 'Date': new Date().toISOString().slice(0, 10), 'Personne': p.personne, 'Sens': p.sens === 'Je dois' ? 'Je dois' : 'On me doit', 'Montant': Number(p.montant), 'État': 'À payer', 'Note': p.note || '' };
      rows.push(h.map(function (k) { return v[k] !== undefined ? v[k] : ''; }));
    } else if (action === 'setRepas') {
      const rows = data['Repas'] || [];
      const h = rows[0] || [];
      for (let i = 1; i < rows.length; i++) {
        if (rows[i][h.indexOf('ID')] === p.id) {
          if (h.indexOf('Nom') !== -1) rows[i][h.indexOf('Nom')] = p.nom;
          if (h.indexOf('Ingrédients') !== -1) rows[i][h.indexOf('Ingrédients')] = p.ingredients;
          if (h.indexOf('Étapes') !== -1) rows[i][h.indexOf('Étapes')] = p.etapes;
          if (h.indexOf('Notes') !== -1) rows[i][h.indexOf('Notes')] = p.notes;
          if (h.indexOf('Analysé') !== -1 && (p.ingredients || p.etapes)) rows[i][h.indexOf('Analysé')] = 'oui';
          break;
        }
      }
    } else if (action === 'toggleEpicerie') {
      const rows = data['Épicerie'] || [];
      const h = rows[0] || [];
      const cId = h.indexOf('ID'); const cCoche = h.indexOf('Coché');
      for (let i = 1; i < rows.length; i++) {
        if (rows[i][cId] === p.id) { rows[i][cCoche] = p.coche ? 'oui' : 'non'; break; }
      }
    } else if (action === 'setReglage') {
      const rows = data['Réglages'] || [];
      let found = false;
      for (let i = 1; i < rows.length; i++) {
        if (rows[i][0] === p.cle) {
          rows[i][1] = String(p.valeur);
          found = true;
          break;
        }
      }
      if (!found) rows.push([p.cle, String(p.valeur), '']);
    }
  }

  global.Api = {
    loadConfig: loadConfig,
    saveConfig: saveConfig,
    isLive: isLive,
    getCachedData: getCachedData,
    getDemoData: getDemoData,
    resetDemoData: resetDemoData,
    consumeSetupParam: consumeSetupParam,
    fetchLiveData: fetchLiveData,
    fetchImage: fetchImage,
    fetchPhoto: fetchPhoto,
    fetchPassage: fetchPassage,
    testConnection: testConnection,
    mutate: mutate,
    etatBase: etatBase,
    etatCommun: etatCommun,
    chargerCommun: chargerCommun,
    surChangement: surChangement,
    importerDepart: importerDepart,
    erreurPhoto: erreurPhoto,
    lireMeteo: lireMeteo,
    outil: appelOutil,
    dbDoc: dbDoc,
    dictee: dictee,
    listerEvenements: listerEvenements,
    listerTousEvenements: listerTousEvenements,
    enAttente: enAttente,
    viderFile: viderFile,
    docsFinance: async function (archiver, ids) { const j = await appelPost({ action: 'docsFinance', archiver: !!archiver, ids: ids || [] }); return j.result || {}; },
    creerEvenement: creerEvenement,
    modifierEvenement: modifierEvenement
  };
})(window);
