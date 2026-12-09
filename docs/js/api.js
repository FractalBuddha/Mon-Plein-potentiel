/**
 * Couche de communication avec Google Apps Script + cache local instantané + mode Démo.
 * Résout le bug multi-comptes Chrome Android (aucun cookie Google requis, auth par clé secrète).
 * Clés du stockage local préfixées « mpp_ » : d'autres apps peuvent être publiées sur la même origine
 * (fractalbuddha.github.io) et ne doivent jamais partager leurs réglages ni leur clé avec celle-ci.
 */
(function (global) {
  const KEY_CONFIG = 'mpp_config_v1';
  const KEY_CACHE = 'mpp_cache_v1';
  const KEY_DEMO = 'mpp_demo_v2';
  const KEY_IMG = 'mpp_img_v1';

  // Lien de démo à partager (?demo) : cet onglet reste en démo, sans toucher à la connexion enregistrée.
  function demoForcee() {
    try {
      if (new URLSearchParams(window.location.search).has('demo')) sessionStorage.setItem('mpp_force_demo', '1');
      return sessionStorage.getItem('mpp_force_demo') === '1';
    } catch (_) { return false; }
  }

  function loadConfig() {
    if (demoForcee()) return { mode: 'demo', url: '', token: '' };
    try {
      const raw = localStorage.getItem(KEY_CONFIG);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return { mode: 'demo', url: '', token: '' };
  }

  function saveConfig(cfg) {
    localStorage.setItem(KEY_CONFIG, JSON.stringify(cfg));
  }

  function isLive(cfg) {
    const c = cfg || loadConfig();
    return c.mode === 'live' && Boolean(c.url) && Boolean(c.token);
  }

  function getCachedData() {
    try {
      const raw = localStorage.getItem(KEY_CACHE);
      return raw ? JSON.parse(raw) : null;
    } catch (_) { return null; }
  }

  function setCachedData(data) {
    try {
      localStorage.setItem(KEY_CACHE, JSON.stringify({ ts: Date.now(), data: data }));
    } catch (_) {}
  }

  function todayKey() {
    const d = new Date();
    return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  }

  /**
   * La démo est recréée chaque jour : les intentions et les points saillants restent ceux d'aujourd'hui
   * (droit à l'oubli : aucune pile de retard). Les cases cochées dans la journée sont gardées.
   */
  function getDemoData() {
    try {
      const raw = localStorage.getItem(KEY_DEMO);
      if (raw) {
        const saved = JSON.parse(raw);
        if (saved && saved.jour === todayKey() && saved.data) return saved.data;
      }
    } catch (_) {}
    const fresh = global.DemoData.createDemoData(new Date());
    saveDemoData(fresh);
    return fresh;
  }

  function saveDemoData(data) {
    localStorage.setItem(KEY_DEMO, JSON.stringify({ jour: todayKey(), data: data }));
  }

  function resetDemoData() {
    const fresh = global.DemoData.createDemoData(new Date());
    saveDemoData(fresh);
    return fresh;
  }

  /**
   * Permet de configurer l'app en un seul clic via un lien ?setup=base64({url,token}).
   * Nettoie aussitôt l'URL pour que la clé secrète ne reste pas dans l'historique.
   */
  function consumeSetupParam() {
    try {
      const params = new URLSearchParams(window.location.search);
      const encoded = params.get('setup');
      if (!encoded) return false;
      const normalized = encoded.replace(/-/g, '+').replace(/_/g, '/');
      const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
      const json = atob(padded);
      const parsed = JSON.parse(json);
      if (parsed && parsed.url && parsed.token) {
        saveConfig({ mode: 'live', url: parsed.url.trim(), token: parsed.token.trim() });
        localStorage.removeItem(KEY_CACHE);
        const cleanUrl = window.location.pathname + window.location.hash;
        window.history.replaceState(null, '', cleanUrl);
        return true;
      }
    } catch (_) {}
    return false;
  }

  async function fetchLiveData(cfg) {
    const url = cfg.url + (cfg.url.indexOf('?') === -1 ? '?' : '&') +
      'action=data&token=' + encodeURIComponent(cfg.token);
    const res = await fetch(url, { method: 'GET', credentials: 'omit', redirect: 'follow' });
    const json = await res.json();
    if (!json || !json.ok) {
      throw new Error((json && json.error) || 'Impossible de lire les données.');
    }
    setCachedData(json.data);
    return json.data;
  }

  async function fetchImage() {
    const cfg = loadConfig();
    if (!isLive(cfg)) {
      return { ok: true, dataUrl: global.DemoData.DEMO_IMAGE_SVG, name: 'Illustration démo' };
    }
    try {
      const url = cfg.url + (cfg.url.indexOf('?') === -1 ? '?' : '&') +
        'action=image&token=' + encodeURIComponent(cfg.token);
      const res = await fetch(url, { method: 'GET', credentials: 'omit', redirect: 'follow' });
      const json = await res.json();
      if (json && json.ok && json.dataUrl) {
        try { localStorage.setItem(KEY_IMG, json.dataUrl); } catch (_) {}
        return json;
      }
    } catch (_) {}
    const cached = localStorage.getItem(KEY_IMG);
    return { ok: true, dataUrl: cached || null };
  }

  const photoCache = {};
  /** Photo d'un repas (miniature Drive), servie par le script ; en démo, une illustration. */
  async function fetchPhoto(fileId) {
    if (!fileId) return null;
    const cfg = loadConfig();
    if (!isLive(cfg) || fileId === 'demo') return global.DemoData.DEMO_IMAGE_SVG;
    if (photoCache[fileId]) return photoCache[fileId];
    try {
      const url = cfg.url + (cfg.url.indexOf('?') === -1 ? '?' : '&') +
        'action=photo&id=' + encodeURIComponent(fileId) + '&token=' + encodeURIComponent(cfg.token);
      const res = await fetch(url, { method: 'GET', credentials: 'omit', redirect: 'follow' });
      const json = await res.json();
      if (json && json.ok && json.dataUrl) {
        photoCache[fileId] = json.dataUrl;
        return json.dataUrl;
      }
    } catch (_) {}
    return null;
  }

  /** Passage du livre autour d'une citation (lu par le script dans le Drive, jamais copié dans le dépôt). */
  async function fetchPassage(citationId) {
    const cfg = loadConfig();
    if (!isLive(cfg)) return { ok: false, error: 'En démo, le livre n\'est pas relié.' };
    const url = cfg.url + (cfg.url.indexOf('?') === -1 ? '?' : '&') +
      'action=passage&id=' + encodeURIComponent(citationId) + '&token=' + encodeURIComponent(cfg.token);
    const res = await fetch(url, { method: 'GET', credentials: 'omit', redirect: 'follow' });
    return res.json();
  }

  async function testConnection(url, token) {
    const endpoint = url.trim() + (url.indexOf('?') === -1 ? '?' : '&') +
      'action=ping&token=' + encodeURIComponent(token.trim());
    const res = await fetch(endpoint, { method: 'GET', credentials: 'omit', redirect: 'follow' });
    const json = await res.json();
    if (!json || !json.ok) {
      throw new Error((json && json.error) || 'Connexion refusée (vérifie l\'URL et la clé).');
    }
    return json;
  }

  /**
   * Mutations encadrées (en mode Démo : appliquées localement ; en mode Live : POST Apps Script).
   */
  async function mutate(action, payload) {
    const cfg = loadConfig();
    if (!isLive(cfg)) {
      const data = getDemoData();
      applyLocalMutation(data, action, payload);
      saveDemoData(data);
      return data;
    }

    const res = await fetch(cfg.url, {
      method: 'POST',
      credentials: 'omit',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({ action: action, token: cfg.token }, payload))
    });
    const json = await res.json();
    if (!json || !json.ok) {
      throw new Error((json && json.error) || 'Erreur lors de l\'enregistrement.');
    }
    setCachedData(json.data);
    return json.data;
  }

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
      for (let i = 1; i < rows.length; i++) {
        if ((p.id && rows[i][0] === p.id) || rows[i][2] === p.titre) {
          rows[i][3] = p.statut;
          break;
        }
      }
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
    mutate: mutate
  };
})(window);
