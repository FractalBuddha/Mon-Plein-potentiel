/**
 * Mon plein potentiel — Application Web Progressive (PWA)
 * - Barre du bas à 5 onglets : Aujourd'hui, Agenda, Finances (Aperçu / Budget / Fixes / Historique), Démarches, Moi
 * - Petite icône « Parler à Claude » en haut de chaque onglet
 * - Navigation fluide avec bouton Retour Android natif (replaceState à l'init, pushState sur navigation)
 * - Thème & taille de texte pilotés par l'onglet Réglages
 * - Chargement instantané depuis le cache local + rafraîchissement en arrière-plan
 */
(function () {
  const F = window.Finance;
  const Api = window.Api;

  const state = {
    raw: null,
    dash: null,
    syncing: false,
    syncError: '',
    section: 'aujourdhui', // aujourdhui | agenda | finances | demarches | moi | parametres
    budgetTab: 'apercu', // apercu | budget | fixes | historique
    coussinOpen: false,
    expandedIds: {},
    histPeriod: 'mois', // 7j | mois | mois_passe | annee | custom
    histGroup: 'date', // date | categorie
    histFrom: '',
    histTo: '',
    agendaShowDone: false,
    centreTout: false,
    bilanMois: '', // AAAA-MM affiché dans le calendrier des bilans
    bilanJour: '', // AAAA-MM-JJ choisi
    autresActionsOpen: false,
    vie: null,
    moiTab: '', // '' | spiritualite | sport | alimentation | relation | journal | sante
    agendaDomaine: 'tout',
    demarchesFiltre: 'toutes',
    demarcheOuverte: '',
    showAttente: false,
    showFaites: true,
    relationOpen: false,
    repasOuvert: '',
    photos: {},
    photosProgres: '',
    agendaSync: '',
    meteoEtat: ''
  };
  const V = window.Vie;

  const TABS = [
    { id: 'aujourdhui', icon: ICO('soleil'), label: 'Aujourd\'hui' },
    { id: 'agenda', icon: ICO('orbite'), label: 'Agenda' },
    { id: 'finances', icon: ICO('piece'), label: 'Finances' },
    { id: 'demarches', icon: ICO('pierres'), label: 'Démarches' },
    { id: 'moi', icon: ICO('pousse'), label: 'Moi' }
  ];

  function esc(str) {
    return String(str === null || str === undefined ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatDateLong(d) {
    return d.toLocaleDateString('fr-CA', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });
  }

  function formatDateShort(iso) {
    const d = F.parseIsoDate(iso);
    if (!d) return iso || '';
    return d.toLocaleDateString('fr-CA', { day: 'numeric', month: 'short' }).replace(/\.$/, '');
  }

  /* Le message du bas dit clairement où en est un changement : en cours (reste affiché),
     enregistré (vert, avec ✓) ou pas enregistré (rouge, reste plus longtemps, touche pour fermer). */
  function showToast(msg, genre) {
    const el = document.getElementById('toast');
    const m = String(msg || '');
    const g = genre || (/^✓/.test(m) ? 'ok'
      : /^(erreur|google agenda :|le script|pas de connexion|pas connecté|impossible)/i.test(m) || /n'a pas pu|pas été enregistr|ne répond pas/i.test(m) ? 'err'
      : /(…|\.\.\.)$/.test(m) ? 'attente' : 'info');
    el.textContent = g === 'err' && !/^⚠/.test(m) ? '⚠ ' + m : m;
    el.classList.remove('hidden', 'toast-ok', 'toast-err', 'toast-attente');
    el.classList.add('toast-' + (g === 'info' ? 'ok' : g));
    if (g === 'info') el.classList.remove('toast-ok');
    el.onclick = () => el.classList.add('hidden');
    clearTimeout(showToast._t);
    const duree = g === 'err' ? 7000 : g === 'attente' ? 70000 : g === 'ok' ? 3500 : 2800;
    showToast._t = setTimeout(() => el.classList.add('hidden'), duree);
  }

  /**
   * « C'est fait » avec un petit délai annulable : rien n'est enregistré
   * avant la fin du délai, et « Annuler » remet tout comme avant.
   */
  function faitAvecDelai(bouton, action, libelle) {
    const DELAI = 4000;
    if (faitAvecDelai._en) { clearTimeout(faitAvecDelai._en.t); faitAvecDelai._en.run(); }
    if (bouton) { bouton.disabled = true; bouton.textContent = libelle ? '✓ ' + libelle : '✓ Fait'; }
    let bar = document.getElementById('undo-bar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'undo-bar';
      bar.className = 'undo-bar';
      document.body.appendChild(bar);
    }
    bar.innerHTML = '<span>' + (libelle ? esc(libelle) : 'Marqué comme fait') + '</span><button type="button">Annuler</button>';
    bar.classList.remove('hidden');
    const en = { run: () => { faitAvecDelai._en = null; bar.classList.add('hidden'); action(); } };
    en.t = setTimeout(en.run, DELAI);
    faitAvecDelai._en = en;
    bar.querySelector('button').onclick = () => {
      clearTimeout(en.t);
      faitAvecDelai._en = null;
      bar.classList.add('hidden');
      render();
    };
  }

  function applyThemeFromReglages(reg) {
    const ANCIENS = { sauge: 'foret', ocean: 'lac', sable: 'terre', lavande: 'ardoise' };
    const theme0 = (reg && reg.theme) || 'foret';
    const theme = ANCIENS[theme0] || theme0;
    const text = (reg && reg.taille_texte) || 'normal';
    document.body.setAttribute('data-theme', theme);
    document.body.setAttribute('data-text', text);
  }

  function setData(raw) {
    state.raw = raw;
    state.dash = F.computeDashboard(raw, new Date());
    state.vie = V.computeVie(raw, state.dash);
    applyThemeFromReglages(state.dash.reglages);
    // Le soir, à l'heure de la routine, l'application passe d'elle-même en thème sombre et calme
    document.body.setAttribute('data-soir', state.vie.moment.themeSoir ? '1' : '0');
    completerMeteoMoments();
    render();
  }

  /* Météo du matin et du retour : si le Sheet ne les a pas encore, l'app les calcule elle-même
     (Open-Meteo, heure par heure, coordonnées des Réglages). */
  const NOMS_JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  function nomJour(isoDate) {
    const p = String(isoDate || '').split('-').map(Number);
    if (p.length !== 3 || !p[0]) return '';
    return NOMS_JOURS[new Date(p[0], p[1] - 1, p[2]).getDay()];
  }
  function majuscule(t) { return t ? t.charAt(0).toUpperCase() + t.slice(1) : ''; }
  function resumeCode(code) {
    if (code === 0) return 'Ensoleillé';
    if (code <= 3) return 'Nuageux par moments';
    if (code <= 48) return 'Brouillard';
    if (code <= 67 || (code >= 80 && code <= 82)) return 'Pluie';
    if (code <= 77 || code === 85 || code === 86) return 'Neige';
    return 'Orages';
  }
  function momentHoraire(h, date, debut, fin) {
    const idx = [];
    h.time.forEach((t, i) => {
      const hr = Number(t.slice(11, 13));
      if (t.slice(0, 10) === date && hr >= debut && hr <= fin) idx.push(i);
    });
    if (!idx.length) return '';
    const temp = Math.round(idx.reduce((a, i) => a + h.temperature_2m[i], 0) / idx.length);
    const proba = Math.max.apply(null, idx.map((i) => Number(h.precipitation_probability[i] || 0)));
    const code = Math.max.apply(null, idx.map((i) => Number(h.weather_code[i] || 0)));
    return resumeCode(code) + ', ' + temp + ' °C' + (proba >= 20 ? ', ' + proba + ' % de risque' : '');
  }
  let horaireMeteo = null, meteoActuelle = null, meteoJours = null, horaireMeteoA = 0, horaireMeteoEnCours = false;
  function appliquerMoments() {
    if (!horaireMeteo || !state.vie) return false;
    let change = false;
    [state.vie.meteo.aujourdhui, state.vie.meteo.demain].forEach((m) => {
      if (!m) return;
      if (!m.matin) { m.matin = momentHoraire(horaireMeteo, m.date, 7, 9); change = change || !!m.matin; }
      if (!m.soir) { m.soir = momentHoraire(horaireMeteo, m.date, 16, 18); change = change || !!m.soir; }
    });
    // Demain absent du Sheet (ex. avant la mise à jour de 18 h) : on le bâtit avec les prévisions en direct.
    if (!state.vie.meteo.demain && meteoJours) {
      const dm = F.isoOf(new Date(state.dash.now.getTime() + 86400000));
      const i = meteoJours.time.indexOf(dm);
      if (i !== -1) {
        state.vie.meteo.demain = {
          date: dm, resume: resumeCode(Number(meteoJours.weather_code[i])),
          max: String(Math.round(meteoJours.temperature_2m_max[i])), min: String(Math.round(meteoJours.temperature_2m_min[i])),
          matin: momentHoraire(horaireMeteo, dm, 7, 9), soir: momentHoraire(horaireMeteo, dm, 16, 18), enDirect: true
        };
        change = true;
      }
    }
    return change || !!meteoActuelle;
  }
  /** Prévisions en direct (Open-Meteo), relues au plus toutes les 15 minutes. */
  function completerMeteoMoments() {
    const v = state.vie, reg = state.dash && state.dash.reglages;
    if (!v || !reg) return;
    if (horaireMeteo && Date.now() - horaireMeteoA < 15 * 60000) { appliquerMoments(); return; }
    const lat = parseFloat(String(reg.meteo_latitude || '').replace(',', '.'));
    const lon = parseFloat(String(reg.meteo_longitude || '').replace(',', '.'));
    if (!isFinite(lat) || !isFinite(lon) || horaireMeteoEnCours) return;
    horaireMeteoEnCours = true;
    Api.lireMeteo()
      .then((j) => {
        horaireMeteoEnCours = false;
        horaireMeteo = j.hourly; meteoJours = j.daily || null; horaireMeteoA = Date.now();
        meteoActuelle = j.current && isFinite(j.current.temperature_2m) ? j.current : null;
        if (j.depuisCache) { const dc = new Date(j.depuisCache); state.meteoEtat = 'Dernière météo reçue le ' + dc.toLocaleDateString('fr-CA', { day: 'numeric', month: 'long' }) + ' à ' + dc.getHours() + ' h ' + String(dc.getMinutes()).padStart(2, '0') + '.'; meteoActuelle = null; }
        else state.meteoEtat = '';
        if (appliquerMoments() || true) render();
      })
      .catch((e) => { horaireMeteoEnCours = false; state.meteoEtat = (e && e.message) || 'Météo en direct indisponible.'; });
  }
  function cielInfo(now, lat, lon) {
    const i = window.CIEL.infos(now, lat, lon);
    const hm = (x) => x.getHours() + ' h ' + String(x.getMinutes()).padStart(2, '0');
    return '<div class="ciel-info" id="ciel-info">' +
      '<span><span class="meteo-h">Lever</span> ' + hm(i.lever) + '</span>' +
      '<span><span class="meteo-h">Lune</span> ' + i.luneTexte + '</span>' +
      '<span><span class="meteo-h">Coucher</span> ' + hm(i.coucher) + '</span></div>';
  }
  function tempA(date, heure) {
    if (!horaireMeteo) return null;
    const i = horaireMeteo.time.indexOf(date + 'T' + String(heure).padStart(2, '0') + ':00');
    return i === -1 || !isFinite(horaireMeteo.temperature_2m[i]) ? null : Math.round(horaireMeteo.temperature_2m[i]);
  }
  function codeA(date, heure) {
    if (!horaireMeteo) return null;
    const i = horaireMeteo.time.indexOf(date + 'T' + String(heure).padStart(2, '0') + ':00');
    return i === -1 ? null : Number(horaireMeteo.weather_code[i]);
  }
  function tempTexte(t) { const m = /(-?\d+)\s*°C/.exec(String(t || '')); return m ? Number(m[1]) : null; }

  /* ========================================================================
   * ROUTAGE & BOUTON RETOUR ANDROID
   * ====================================================================== */
  // Pile des écrans visités : le bouton Retour remonte d'un écran à la fois, et l'Accueil est le dernier arrêt.
  const pileVues = [];
  function vueCourante() {
    return { section: state.section, budgetTab: state.budgetTab, moiTab: state.moiTab || '', repasOuvert: state.repasOuvert || '',
      cuVue: (state.cuisine && state.cuisine.vue) || '', spiTab: state.spiTab || 'pratique' };
  }
  function memeVue(a, b) { return a.section === b.section && a.budgetTab === b.budgetTab && a.moiTab === b.moiTab && a.repasOuvert === b.repasOuvert && a.cuVue === b.cuVue && (a.spiTab || 'pratique') === (b.spiTab || 'pratique'); }
  function memoriserVue() {
    const v = vueCourante();
    if (!pileVues.length || !memeVue(pileVues[pileVues.length - 1], v)) pileVues.push(v);
    if (pileVues.length > 40) pileVues.shift();
  }
  function ecrireHash() {
    const hash = '#' + state.section +
      (state.section === 'finances' ? '/' + state.budgetTab : '') +
      (state.section === 'moi' && state.moiTab ? '/' + state.moiTab : '');
    try { window.history.replaceState({ section: state.section, budgetTab: state.budgetTab, moiTab: state.moiTab, base: true }, '', hash); } catch (_) {}
  }
  function restaurerVue(v) {
    state.section = v.section; state.budgetTab = v.budgetTab; state.moiTab = v.moiTab; state.repasOuvert = v.repasOuvert;
    if (state.cuisine && v.cuVue) state.cuisine.vue = v.cuVue;
    if (v.spiTab) state.spiTab = v.spiTab;
    ecrireHash();
    window.scrollTo(0, 0);
    render();
  }
  window.memoriserVue = memoriserVue; // utilisé par cuisine.js avant de changer de vue
  function navigate(section, sub, push) {
    const avant = vueCourante();
    state.section = section || 'aujourdhui';
    if (state.section === 'finances' && sub) state.budgetTab = sub;
    if (state.section === 'moi') { state.moiTab = sub || ''; state.repasOuvert = ''; }
    if (state.section === 'agenda' && avant.section !== 'agenda') state.agendaDomaine = 'tout'; // l'Agenda s'ouvre sur la Vue générale
    if (state.section === 'aujourdhui') pileVues.length = 0; // l'Accueil est la racine
    else if (!memeVue(avant, vueCourante())) { if (!pileVues.length || !memeVue(pileVues[pileVues.length - 1], avant)) pileVues.push(avant); }
    ecrireHash();
    window.scrollTo(0, 0);
    render();
  }

  // Un pas en arrière : d'abord la fenêtre ouverte, puis l'écran précédent, et enfin l'Accueil.
  function retourArriere() {
    const fond = document.getElementById('modal-backdrop');
    if (fond && !fond.classList.contains('hidden')) { closeModal(); return; }
    if (document.body.classList.contains('med-ouverte')) { meditationMod().fermer(); return; }
    if (document.body.classList.contains('cu-mode-cuisine')) { try { cuisineMod().fermerCuisine(); } catch (_) {} return; }
    const ici = vueCourante();
    while (pileVues.length) {
      const v = pileVues.pop();
      if (!memeVue(v, ici)) { restaurerVue(v); return; }
    }
    if (state.section !== 'aujourdhui' || state.moiTab || state.repasOuvert) {
      restaurerVue({ section: 'aujourdhui', budgetTab: state.budgetTab, moiTab: '', repasOuvert: '', cuVue: ici.cuVue });
    }
  }

  // Bouton Retour Android : on garde toujours une entrée d'historique « garde » au-dessus de la base,
  // pour que Retour reste dans l'app. Chrome ignore les entrées ajoutées sans geste de la personne :
  // la garde est donc reposée au premier toucher qui suit (geste réel), et après chaque retour.
  let gardePosee = false;
  function poserGarde() {
    try { window.history.pushState({ section: state.section, garde: true }, '', window.location.hash || '#aujourdhui'); gardePosee = true; } catch (_) {}
  }
  ['pointerdown', 'keydown', 'touchstart'].forEach(function (ev) {
    document.addEventListener(ev, function () { if (!gardePosee) poserGarde(); }, true);
  });
  // Android (geste ou bouton Retour) : CloseWatcher, quand le navigateur le permet, garde l'app ouverte.
  (function () {
    if (!('CloseWatcher' in window)) return;
    let veille = null;
    function armer() {
      if (veille) return;
      try {
        veille = new CloseWatcher();
        veille.onclose = function () { veille = null; retourArriere(); armer(); };
      } catch (_) { veille = null; }
    }
    armer();
    document.addEventListener('pointerdown', armer, true);
  })();
  window.addEventListener('popstate', function () {
    retourArriere();
    gardePosee = false; // reposée pour de vrai au prochain toucher
    poserGarde();
    gardePosee = false;
  });

  /* ========================================================================
   * CHARGEMENT INITIAL & SYNCHRO
   * ====================================================================== */
  let premiereSync = true;
  async function refreshData(silent) {
    const cfg = Api.loadConfig();
    if (!Api.isLive(cfg)) {
      setData(Api.getDemoData());
      return;
    }

    const cached = Api.getCachedData();
    if (cached && cached.data && !state.raw) {
      setData(cached.data);
    }

    state.syncing = true;
    state.syncError = '';
    if (!silent) render();

    try {
      const fresh = await Api.fetchLiveData(cfg);
      state.syncing = false;
      setData(fresh);
      if (premiereSync && Api.etatBase().pret) {
        premiereSync = false;
        setTimeout(() => syncAgenda(true), 300);
        setTimeout(() => syncEcrans(false), 2500);
      }
    } catch (err) {
      state.syncing = false;
      state.syncError = err.message || 'Hors-ligne';
      if (!state.raw) {
        setData(Api.getDemoData());
      } else {
        render();
      }
      showToast('Mode hors-ligne : dernières données affichées.');
    }
  }

  /* ========================================================================
   * RENDU PRINCIPAL
   * ====================================================================== */
  function render() {
    if (!state.dash) return;
    const root = document.getElementById('view-root');
    if (state.section === 'aujourdhui') root.innerHTML = renderAujourdhui();
    else if (state.section === 'finances') root.innerHTML = renderBudgetSection();
    else if (state.section === 'agenda') root.innerHTML = renderAgendaSection();
    else if (state.section === 'demarches') root.innerHTML = renderDemarchesSection();
    else if (state.section === 'moi') root.innerHTML = renderMoiSection();
    else if (state.section === 'parametres') root.innerHTML = renderParametresSection();
    renderTabbar();
    bindEvents();
    if (state.section === 'aujourdhui') { try { ajusterDate(); } catch (_) {} }
  }

  function renderTabbar() {
    const bar = document.getElementById('tabbar');
    const current = state.section === 'parametres' ? 'moi' : state.section;
    bar.innerHTML = TABS.map((t) =>
      '<button type="button" class="tab ' + (current === t.id ? 'active' : '') + '" data-tab="' + t.id + '"' +
        (current === t.id ? ' aria-current="page"' : '') + '>' +
        '<span class="tab-icon" aria-hidden="true">' + t.icon + '</span>' +
        '<span class="tab-label">' + esc(t.label) + '</span>' +
      '</button>'
    ).join('');
  }

  /* ---- Assistants (Claude & Gemini) ---- */
  function assistantDefaut() {
    const reg = (state.dash && state.dash.reglages) || {};
    const v = String(reg.assistant_defaut || 'claude').trim().toLowerCase();
    return v === 'gemini' || v === 'choix' ? v : 'claude';
  }
  function lienAssistant(qui) {
    const reg = (state.dash && state.dash.reglages) || {};
    if (qui === 'gemini') {
      const g = String(reg.lien_gemini || '').trim();
      return /^https:\/\//i.test(g) ? g : 'https://gemini.google.com/app';
    }
    const c = String(reg.lien_claude || '').trim();
    return /^https:\/\//i.test(c) && c.indexOf('/projects') === -1 ? c : 'https://claude.ai/new';
  }
  function texteBilanDuSoir() {
    const d = state.dash;
    const today = F.isoOf(d.now);
    const parts = ['Bilan du soir (' + today + ').'];
    if (d.intentions.length) {
      parts.push('Intentions du jour : ' + d.intentions.map((i) => i.texte + ' (' + (i.faite || 'non cochée') + ')').join(' ; ') + '.');
    }
    if (d.actionsFaites && d.actionsFaites.length) {
      parts.push('Actions marquées faites : ' + d.actionsFaites.slice(0, 5).map((a) => a.texte).join(', ') + '.');
    }
    parts.push('Je te raconte ma journée :');
    return parts.join('\n');
  }
  async function lancerAssistant(qui, texteACopier) {
    const nom = qui === 'gemini' ? 'Gemini' : 'Claude';
    if (texteACopier) {
      try {
        await navigator.clipboard.writeText(texteACopier);
        showToast('✓ Copié pour ' + nom);
      } catch (_) {
        showToast('Ouverture de ' + nom + '…');
      }
    }
    window.open(lienAssistant(qui), '_blank', 'noopener');
  }
  function ouvrirAssistant(qui, texteACopier) {
    const cible = qui || assistantDefaut();
    if (cible !== 'choix') { lancerAssistant(cible, texteACopier); return; }
    openModal(
      '<h3 style="margin:0 0 8px;">Parler à mon assistant</h3>' +
      '<p class="sub-note" style="margin:0 0 12px;">' +
        (texteACopier ? 'Le contexte sera copié automatiquement dans le presse-papiers.' : 'Les deux accèdent au même Google Sheet « Mon plein potentiel ».') +
      '</p>' +
      '<div class="modal-actions" style="flex-wrap:wrap;">' +
        '<button type="button" class="btn-primary" id="as-claude">Claude</button>' +
        '<button type="button" class="btn-primary" id="as-gemini">Gemini</button>' +
        '<button type="button" class="btn-ghost" id="mod-close">Annuler</button>' +
      '</div>'
    );
    document.getElementById('mod-close').onclick = closeModal;
    document.getElementById('as-claude').onclick = () => { closeModal(); lancerAssistant('claude', texteACopier); };
    document.getElementById('as-gemini').onclick = () => { closeModal(); lancerAssistant('gemini', texteACopier); };
  }

  /** Petite icône discrète qui ouvre l'assistant choisi (Claude, Gemini ou sélecteur). */
  function talkIcon() {
    const def = assistantDefaut();
    const svg = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
      '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/></svg>';
    if (def === 'choix') {
      return '<button type="button" class="btn-icon btn-talk-icon" data-action="ouvrir-assistant" ' +
        'aria-label="Parler à Claude ou Gemini" title="Parler à Claude ou Gemini">' + svg + '</button>';
    }
    const label = def === 'gemini' ? 'Parler à Gemini' : 'Parler à Claude';
    return '<a class="btn-icon btn-talk-icon" href="' + esc(lienAssistant(def)) + '" target="_blank" rel="noopener" ' +
      'aria-label="' + label + '" title="' + label + '">' + svg + '</a>';
  }

  function pageHeader(title, right) {
    return (
      '<header class="topbar"><div class="topbar-row">' +
        '<h2 class="topbar-title topbar-title-left">' + esc(title) + '</h2>' +
        '<div class="header-icons">' + talkIcon() + (right || '') + '</div>' +
      '</div></header>'
    );
  }

  function comingSoon(text) {
    return '<div class="card soon-card"><p class="muted" style="margin:0;">' + esc(text) + '</p></div>';
  }

  function renderDemoBanner() {
    if (Api.isLive()) return '';
    return (
      '<div class="demo-pill">' +
        '<span>Mode démo, données fictives</span>' +
        '<button type="button" data-action="open-settings">Connecter</button>' +
      '</div>'
    );
  }

  // Pensée du jour : deux par jour (matin jusqu'à 15 h, soir ensuite), écrites au bilan.
  function choisirPensee(liste) {
    if (!liste || !liste.length) return null;
    const now = new Date();
    const iso = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
    const moment = now.getHours() < 15 ? 'matin' : 'soir';
    const duJour = liste.filter(function (p) { return p.pourLe === iso; });
    const exact = duJour.find(function (p) { return p.moment.indexOf(moment) === 0; });
    if (exact) return exact;
    if (duJour.length) return duJour[0];
    const passees = liste.filter(function (p) { return p.pourLe && p.pourLe < iso; })
      .sort(function (a, b) { return b.pourLe.localeCompare(a.pourLe) || (a.moment === 'soir' ? -1 : 1); });
    if (passees.length) return passees[0];
    return liste[0];
  }

  /* ---- 1. AUJOURD'HUI ---- */
  function renderAujourdhui() {
    const d = state.dash;
    const prenom = (d.reglages.prenom || '').trim();
    const pensee = choisirPensee(d.pensees);
    const vie = state.vie;
    // Prochaine action : d'abord les actions du jour, puis les démarches faisables aujourd'hui
    // Les finances n'y figurent que si on les ajoute soi-même (une action ajoutée à la main n'a pas de domaine).
    const estFinance = (x) => /financ/i.test(String(x || ''));
    const toutes = d.actionsAFaire.filter((a) => !estFinance(a.domaine)).map((a) => ({ kind: 'action', id: a.id, texte: a.texte, detail: a.detail, domaine: a.domaine }))
      .concat(vie.demarches.faisables.filter((m) => !estFinance(m.type)).map((m) => ({
        kind: 'demarche', id: m.id, texte: m.titre,
        detail: [m.quoi, m.qui ? 'Qui : ' + m.qui + (m.numero ? ', ' + m.numero : '') : '', m.dire ? 'Quoi dire : ' + m.dire : ''].filter(Boolean).join(' '),
        domaine: 'Démarches'
      })));
    const prochaines = toutes.slice(0, 3);
    const autres = toutes.slice(3);

    const auj = F.isoOf(d.now);
    const dem = F.isoOf(new Date(d.now.getFullYear(), d.now.getMonth(), d.now.getDate() + 1));
    const dateCourte = (iso) => { const p = iso.split('-').map(Number); return majuscule(new Date(p[0], p[1] - 1, p[2]).toLocaleDateString('fr-CA', { weekday: 'long', day: 'numeric' })); };
    const dateTitre = (iso) => { const p = iso.split('-').map(Number); return majuscule(new Date(p[0], p[1] - 1, p[2]).toLocaleDateString('fr-CA', { weekday: 'long', day: 'numeric', month: 'long' })); };
    const head =
      '<div class="home-header">' +
        '<h1 class="home-jour">' + esc(dateTitre(auj)) + '</h1>' +
        '<div class="header-icons">' +
          boutonActualiser() +
          talkIcon() +
          '<button class="btn-icon" type="button" data-action="open-settings" aria-label="Paramètres">' + ICO('reglages') + '</button>' +
        '</div>' +
      '</div>';

    let ciel = '';
    try {
      if (window.CIEL) {
        const lat = Number(String(d.reglages.meteo_latitude || '46.3592').replace(',', '.')) || 46.3592;
        const lon = Number(String(d.reglages.meteo_longitude || '-72.5688').replace(',', '.')) || -72.5688;
        const maintenant = new Date();
        const sj = window.CIEL.soleil(maintenant, lat, lon);
        const larg = Math.min(540, document.documentElement.clientWidth || window.innerWidth || 400);
        const meteoCiel = { code: meteoActuelle ? Number(meteoActuelle.weather_code) : codeA(auj, maintenant.getHours()), temp: meteoActuelle ? Number(meteoActuelle.temperature_2m) : tempA(auj, maintenant.getHours()) };
        state.cielParams = { lat: lat, lon: lon, meteo: meteoCiel };
        ciel = '<div class="ciel' + (maintenant >= sj.lever && maintenant <= sj.coucher ? ' est-jour' : '') + '" id="ciel-vivant">' + window.CIEL.dessiner(maintenant, lat, lon, larg, meteoCiel) + '</div>' +
          cielInfo(maintenant, lat, lon);
        if (!window.__cielTic) window.__cielTic = setInterval(() => {
          if (document.hidden) return;
          const z = document.getElementById('ciel-vivant');
          if (!z || !state.cielParams) return;
          const p = state.cielParams;
          try {
            const mtn = new Date();
            z.innerHTML = window.CIEL.dessiner(mtn, p.lat, p.lon, Math.min(540, document.documentElement.clientWidth || 400), p.meteo);
            const inf = document.getElementById('ciel-info'); if (inf) inf.outerHTML = cielInfo(mtn, p.lat, p.lon);
          } catch (_) {}
        }, 120000);
      }
    } catch (_) { ciel = ''; }
    const m = vie.meteo.aujourdhui;
    const md = vie.meteo.demain;
    // Toucher la météo ouvre MétéoMédia (l'application si elle est installée), pour la ville des Réglages.
    const villeMM = String(d.reglages.meteomedia_ville || '').trim().replace(/^\/+|\/+$/g, '');
    const lienMM = (vue) => villeMM && /^[a-z0-9\-\/]+$/i.test(villeMM)
      ? ' data-meteo-lien="https://www.meteomedia.com/fr/ville/ca/' + esc(villeMM) + '/' + vue + '" role="link" tabindex="0" style="cursor:pointer;"' : '';
    const hNow = d.now.getHours();
    const codeNow = meteoActuelle ? Number(meteoActuelle.weather_code) : codeA(auj, hNow);
    const condAuj = codeNow !== null && isFinite(codeNow) ? resumeCode(codeNow) : (m ? m.resume : '');
    const tNow = meteoActuelle ? Math.round(meteoActuelle.temperature_2m) : tempA(auj, hNow);
    const t17 = tempA(auj, 17) !== null ? tempA(auj, 17) : tempTexte(m && m.soir);
    const iDem = meteoJours ? meteoJours.time.indexOf(dem) : -1;
    const condDem = iDem !== -1 ? resumeCode(Number(meteoJours.weather_code[iDem])) : (md ? md.resume : '');
    const t7d = tempA(dem, 7) !== null ? tempA(dem, 7) : tempTexte(md && md.matin);
    const t17d = tempA(dem, 17) !== null ? tempA(dem, 17) : tempTexte(md && md.soir);
    const deg = (t) => t === null || t === undefined || !isFinite(t) ? '—' : t + ' °C';
    const ligneMeteo = (cond, parts, vue) =>
      '<p class="meteo-ligne"' + lienMM(vue) + '><span aria-hidden="true">' + meteoIcone({ resume: cond }) + '</span> ' +
        esc(cond || 'Météo à venir') + '</p>' +
      '<div class="meteo-temps"' + lienMM(vue) + '>' + parts.map((x) =>
        '<span class="meteo-t"><span class="meteo-h">' + esc(x[0]) + '</span><span class="meteo-deg ' + classeTemp(x[1]) + '">' + esc(deg(x[1])) + '</span></span>').join('') + '</div>';
    const classeTemp = (v) => v === null || v === undefined || !isFinite(v) ? '' : v <= -15 ? 't-glacial' : v <= -5 ? 't-froid' : v <= 4 ? 't-frais' : v <= 18 ? 't-doux' : 't-chaud';
    const meteo =
      '<div class="meteo-bloc meteo-cote">' +
        '<div class="meteo-col">' +
          '<p class="home-jour home-jour-2">Aujourd\'hui</p>' +
          ligneMeteo(condAuj, [['maint.', tNow], ['17 h', t17]], 'actuelle') +
        '</div>' +
        '<div class="meteo-col">' +
          '<p class="home-jour home-jour-2">' + esc(dateCourte(dem)) + '</p>' +
          ligneMeteo(condDem, [['7 h', t7d], ['17 h', t17d]], 'horaire') +
        '</div>' +
      '</div>' +
      (state.meteoEtat ? '<p class="sub-note" style="margin:-10px 0 12px;">' + esc(state.meteoEtat) + '</p>' : '');

    const ligneAction = (a) => {
      const ouvert = state.actionOuverte === a.kind + ':' + a.id;
      return '<li class="autre-action' + (ouvert ? ' ouverte' : '') + '">' +
        '<button type="button" class="autre-action-tete" data-ouvrir-action="' + esc(a.kind + ':' + a.id) + '" aria-expanded="' + ouvert + '">' +
          '<span class="autre-action-texte">' + esc(a.texte) + (a.domaine ? ' <span class="muted">· ' + esc(a.domaine) + '</span>' : '') + '</span>' +
          '<span class="autre-action-fleche" aria-hidden="true">' + (ouvert ? '▾' : '▸') + '</span>' +
        '</button>' +
        (ouvert
          ? '<div class="autre-action-corps">' +
              (a.detail ? '<p class="next-action-detail">' + esc(a.detail) + '</p>' : '<p class="next-action-detail muted">Pas de détail noté.</p>') +
              '<div class="next-action-row">' +
                '<button type="button" class="btn-primary btn-small" data-action-done="' + esc(a.id) + '" data-kind="' + a.kind + '">C\'est fait</button>' +
                '<button type="button" class="btn-secondary btn-small" data-action-edit="' + esc(a.id) + '" data-kind="' + a.kind + '">' + ICO('crayon') + ' Modifier</button>' +
                '<button type="button" class="btn-ghost btn-small" data-action-enlever="' + esc(a.id) + '" data-kind="' + a.kind + '">Enlever</button>' +
              '</div>' +
            '</div>'
          : '') +
      '</li>';
    };
    const action = prochaines.length
      ? '<section class="card next-action" aria-label="Prochaines actions">' +
          '<p class="card-label">Prochaines actions</p>' +
          '<ul class="autres-actions actions-pliees">' + prochaines.map(ligneAction).join('') +
            (state.autresActionsOpen ? autres.map(ligneAction).join('') : '') +
          '</ul>' +
          '<div class="next-action-row" style="margin-top:10px;">' +
            '<button type="button" class="btn-ghost btn-small" data-action="ajouter-action">＋ Ajouter</button>' +
            (autres.length
              ? '<button type="button" class="btn-ghost btn-small" data-action="toggle-autres">' +
                  (state.autresActionsOpen ? 'Masquer les autres' : 'Voir les autres (' + autres.length + ')') +
                '</button>'
              : '') +
          '</div>' +
        '</section>'
      : '<section class="card next-action"><p class="card-label">Prochaines actions</p>' +
          '<p class="next-action-text">Rien d\'autre pour l\'instant.</p>' +
          '<p class="next-action-detail">Tu peux fermer l\'application et vivre ta journée.</p>' +
          '<div class="next-action-row"><button type="button" class="btn-secondary btn-small" data-action="ajouter-action">＋ Ajouter une action</button></div></section>';

    const intentions = d.intentions.length
      ? '<h3 class="section-title">Intentions du jour</h3>' +
        '<div class="card">' +
          d.intentions.map((it) => {
            const choix = (label, val, txt) =>
              '<button type="button" class="chip intent-chip ' + (it.faite === val ? 'active' : '') + '" ' +
                'data-intent="' + esc(it.id) + '" data-intent-val="' + val + '" aria-pressed="' + (it.faite === val) + '">' +
                (it.faite === val ? ICO('cochee') + ' ' : ICO('case') + ' ') + label + (txt ? ' <span class="intent-sub">' + esc(txt) + '</span>' : '') +
              '</button>';
            return (
              '<div class="intent-row">' +
                '<p class="intent-text"><strong>' + esc(it.texte) + '</strong>' + (it.raison ? ' ' + esc(it.raison) : '') + '</p>' +
                '<div class="chips intent-chips">' +
                  choix('Minimale', 'minimale', it.minimale) +
                  choix('Pleine', 'pleine', it.pleine) +
                '</div>' +
              '</div>'
            );
          }).join('') +
          '<p class="sub-note" style="margin:8px 0 0;">La version minimale compte comme réussie.</p>' +
        '</div>'
      : '';

    const rappelCarteHtml = vie.commun.rappelCarte
      ? '<div class="card alert-card">' + ICO('carte') + ' ' + esc(vie.commun.rappelCarte) + '</div>'
      : '';

    const nbAttente = Api.enAttente ? Api.enAttente() : 0;
    const attenteHtml = nbAttente
      ? '<div class="demo-pill"><span>' + nbAttente + ' changement' + (nbAttente > 1 ? 's' : '') + ' en attente de réseau</span>' +
          '<button type="button" data-action="actualiser">Synchroniser</button></div>'
      : '';

    const demain = vie.meteo.demain;
    const preparer = vie.moment.preparerDemain && demain && (demain.lever || demain.coucher)
      ? '<h3 class="section-title">Préparer demain, ' + esc(nomJour(demain.date)) + '</h3>' +
        '<div class="card">' +
          '<p style="margin:0;">Coucher conseillé ce soir : <strong>' + esc(formatHeure(demain.coucher)) + '</strong>. Lever : <strong>' + esc(formatHeure(demain.lever)) + '</strong>.</p>' +
        '</div>'
      : '';

    const defAs = assistantDefaut();
    const soir = vie.moment.estSoir
      ? '<section class="card soir-card">' +
          '<p class="card-label">Fin de journée</p>' +
          '<p style="margin:0 0 8px;">C\'est l\'heure du bilan du soir, en version légère : cinq à dix minutes avec Sélian.</p>' +
          '<div class="next-action-row" style="margin-bottom:6px;">' +
            '<button type="button" class="' + (defAs === 'gemini' ? 'btn-secondary' : 'btn-primary') + ' btn-small" data-bilan-assistant="claude">Bilan · Claude</button>' +
            '<button type="button" class="' + (defAs === 'gemini' ? 'btn-primary' : 'btn-secondary') + ' btn-small" data-bilan-assistant="gemini">Bilan · Gemini</button>' +
          '</div>' +
          '<p class="sub-note" style="margin:0 0 8px;">Copie le résumé du jour dans le presse-papiers avant d\'ouvrir l\'assistant.</p>' +
          (d.intentions.length
            ? '<p class="sub-note" style="margin:0 0 8px;">Intentions du jour : ' + d.intentions.map((i) => esc(i.texte) + ' (' + (i.faite ? esc(i.faite) : 'pas cochée') + ')').join(', ') + '.</p>'
            : '') +
          '<p style="margin:0;">Ensuite, on pose le téléphone et on prend un livre.</p>' +
        '</section>'
      : '';

    const chiffre =
      '<button class="card money-line" type="button" data-tab="finances">' +
        '<span class="card-label" style="margin:0;">Reste à dépenser librement ce mois-ci</span>' +
        '<span class="money-amount">' + esc(F.formatMoney(d.resteCeMois, false)) + '</span>' +
      '</button>';

    const penseeHtml = pensee
      ? '<div class="thought-banner thought-top">' +
          '<div class="thought-banner-label">Pensée du jour</div>' +
          '<p class="thought-banner-text">' + esc(pensee.texte) + '</p>' +
          '<p class="thought-source">— ' + esc(pensee.source || 'Conseil de Sélian') + '</p>' +
        '</div>'
      : '';

    return head + ciel + renderDemoBanner() + attenteHtml + rappelCarteHtml + meteo + penseeHtml + action + soir + intentions + preparer + chiffre;
  }

  // Bouton Actualiser, coloré selon la synchronisation : jaune pendant qu'elle roule,
  // vert si les données ont moins de 12 h, rouge au-delà de 12 h sans synchronisation.
  function etatSync() {
    if (!Api.isLive()) return '';
    if (state.actualisationEnCours) return 'sync-jaune';
    const c = Api.getCachedData();
    const ts = c && c.ts ? Number(c.ts) : 0;
    return ts && Date.now() - ts < 12 * 3600 * 1000 ? 'sync-vert' : 'sync-rouge';
  }
  function boutonActualiser() {
    const e = etatSync();
    const titre = e === 'sync-jaune' ? 'Synchronisation en cours' : e === 'sync-vert' ? 'Synchronisé' : e === 'sync-rouge' ? 'Pas synchronisé depuis plus de 12 h' : 'Actualiser';
    return '<button class="btn-icon btn-sync ' + e + '" type="button" data-action="actualiser" aria-label="Actualiser. ' + titre + '" title="' + titre + '">' + ICO('actualiser') + '</button>';
  }

  // La date de l'en-tête tient sur une ligne : la taille est calculée pour la date la plus longue de l'année.
  function ajusterDate() {
    const h = document.querySelector('.home-jour:not(.home-jour-2)');
    if (!h) return;
    h.style.fontSize = '';
    const dispo = h.clientWidth;
    if (!dispo) return;
    const base = parseFloat(getComputedStyle(h).fontSize) || 28;
    const mesure = document.createElement('span');
    mesure.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;font:inherit;';
    mesure.textContent = 'Mercredi 30 septembre';
    h.appendChild(mesure);
    const w = mesure.getBoundingClientRect().width;
    mesure.remove();
    if (w > dispo) h.style.fontSize = Math.floor(base * dispo / w * 10) / 10 + 'px';
  }
  window.addEventListener('resize', () => { try { ajusterDate(); } catch (_) {} });

  function meteoIcone(m) {
    const r = String((m && m.resume) || '').toLowerCase();
    if (r.indexOf('neige') !== -1) return ICO('neige');
    if (r.indexOf('pluie') !== -1 || r.indexOf('averse') !== -1) return ICO('pluie');
    if (r.indexOf('nuag') !== -1 || r.indexOf('couvert') !== -1) return ICO('nuage');
    if (r.indexOf('soleil') !== -1 || r.indexOf('dégagé') !== -1) return ICO('clair');
    return ICO('eclaircie');
  }

  function formatHeure(h) {
    const m = /^(\d{1,2}):(\d{2})/.exec(String(h || ''));
    if (!m) return h || '';
    return Number(m[1]) + ' h' + (m[2] === '00' ? '' : ' ' + m[2]);
  }

  /* ---- 2. SECTION BUDGET ---- */
  function renderBudgetSection() {
    const tabs = [
      { id: 'apercu', label: 'Le mois' },
      { id: 'afaire', label: 'À faire' },
      { id: 'budget', label: 'Enveloppes' },
      { id: 'fixes', label: 'Fixes' },
      { id: 'historique', label: 'Historique' },
      { id: 'commun', label: 'Commun' },
      { id: 'dettes', label: 'Dettes' },
      { id: 'longterme', label: 'Long terme' }
    ];

    let body = '';
    if (state.budgetTab === 'apercu') body = renderBudgetApercu();
    else if (state.budgetTab === 'budget') body = renderBudgetCategories();
    else if (state.budgetTab === 'fixes') body = renderBudgetFixes();
    else if (state.budgetTab === 'historique') body = renderBudgetHistorique();
    else if (state.budgetTab === 'commun') body = renderCommun();
    else if (state.budgetTab === 'dettes') body = renderDettes();
    else if (state.budgetTab === 'longterme') body = renderLongTerme();
    else if (state.budgetTab === 'afaire') body = renderListeDemarches((m) => m.categorie === 'Finances', 'Finances');

    return (
      '<header class="topbar">' +
        '<div class="topbar-row">' +
          '<h2 class="topbar-title topbar-title-left">Finances</h2>' +
          '<div class="header-icons"><button class="btn-icon" type="button" data-action="docs-finance" aria-label="Actualiser les documents" title="Nouveaux documents : factures, paies, relevés">' + ICO('actualiser') + '</button>' + talkIcon() + '</div>' +
        '</div>' +
        '<div class="subtabs subtabs-grille">' +
          tabs.map((t) =>
            '<button type="button" class="subtab ' + (state.budgetTab === t.id ? 'active' : '') + '" data-btab="' + t.id + '">' + t.label + '</button>'
          ).join('') +
        '</div>' +
      '</header>' +
      renderDemoBanner() +
      body
    );
  }

  function renderExpenseRow(d) {
    const key = d.id || (d.date + d.marchand + d.montant);
    const hasDetails = d.details && d.details.length > 0;
    const isOpen = Boolean(state.expandedIds[key]);

    return (
      '<div class="list-item ' + (hasDetails ? 'list-item-clickable' : '') + '" ' +
        (hasDetails ? 'data-toggle-exp="' + esc(key) + '"' : '') + '>' +
        '<div class="item-left">' +
          '<span class="item-icon">' + ICO_DE(d.icone) + '</span>' +
          '<div class="item-text">' +
            '<div class="item-title">' + esc(d.marchand) + (hasDetails ? ' <span class="muted" style="font-size:0.8em;">' + (isOpen ? '▾' : '▸') + ' ' + d.details.length + ' article' + (d.details.length > 1 ? 's' : '') + '</span>' : '') + '</div>' +
            '<div class="item-meta">' + esc(formatDateShort(d.date)) + ' · ' + esc(d.categorie) + '</div>' +
            (hasDetails && isOpen
              ? '<div class="details-box"><ul class="details-list">' +
                  d.details.map((line) => '<li>' + esc(line) + '</li>').join('') +
                '</ul></div>'
              : '') +
          '</div>' +
        '</div>' +
        '<div class="item-amount">' + esc(F.formatMoney(d.montant, true)) + '</div>' +
      '</div>'
    );
  }

  function renderBudgetApercu() {
    const d = state.dash;
    const showCoussin = (d.reglages.afficher_coussin || 'oui').toLowerCase() !== 'non' && d.coussin.disponible;

    return (
      '<div class="card card-hero">' +
        '<p class="card-label">Il te reste ce mois-ci</p>' +
        '<p class="big-amount ' + (d.resteCeMois < 0 ? 'negative' : '') + '">' + esc(F.formatMoney(d.resteCeMois, false)) + '</p>' +
        '<p class="sub-note">' +
          (d.resteCeMois >= 0
            ? 'Environ ' + esc(F.formatMoney(d.resteParJour, false)) + ' par jour (' + d.joursRestants + ' jours restants)'
            : 'Le mois dépasse légèrement tes revenus mensuels.') +
        '</p>' +
        (d.totalPrevusMoisMax > 0
          ? '<div class="pill-note">' + ICO('cadenas') + ' ' + esc(F.formatMoney(d.totalPrevusMoisMax, false)) + ' déjà mis de côté pour ce qui est prévu ce mois-ci</div>'
          : '') +
        (d.totalExtrasRecus > 0
          ? '<div class="pill-note">' + ICO('etoile') + ' Inclut ' + esc(F.formatMoney(d.totalExtrasRecus, false)) + ' reçus en extra</div>'
          : '') +
      '</div>' +

      (state.vie.bilanFinances
        ? '<div class="card"><p class="card-label">Le point de la semaine</p><p style="margin:0;">' + esc(state.vie.bilanFinances) + '</p></div>'
        : '') +
      renderPayes() +
      (d.doublons.length > 0
        ? '<div class="card alert-card">' + ICO('attention') + ' Doublon possible détecté (' + esc(d.doublons[0].a) + ' / ' + esc(d.doublons[0].b) + ' · ' + esc(F.formatMoney(d.doublons[0].montant, true)) + '). Tu peux demander à Claude ou Gemini de vérifier.</div>'
        : '') +

      '<div class="card">' +
        '<div class="list-item">' +
          '<div class="item-left">' +
            '<span class="item-icon">' + ICO('banque') + '</span>' +
            '<div class="item-text"><div class="item-title">Compte courant</div><div class="item-meta">Dernier solde relevé</div></div>' +
          '</div>' +
          '<div class="item-amount">' + esc(F.formatMoney(d.soldeCourant, false)) + '</div>' +
        '</div>' +
        (d.cartesPerso || []).map((c) =>
          '<div class="list-item"><div class="item-left"><span class="item-icon">' + ICO('carte') + '</span>' +
            '<div class="item-text"><div class="item-title">' + esc(c.nom) + '</div><div class="item-meta">Solde de la carte, à payer' + (c.date ? ' · relevé du ' + esc(formatDateShort(c.date)) : '') + '</div></div></div>' +
            '<div class="item-amount">' + esc(F.formatMoney(c.aPayer, false)) + '</div></div>'
        ).join('') +
      '</div>' +

      (d.aVenir.length > 0
        ? '<h3 class="section-title">À venir</h3><div class="card">' +
            d.aVenir.map((p) => {
              const isDep = p.type.toLowerCase().indexOf('dépense') !== -1;
              const range = p.min === p.max
                ? F.formatMoney(p.min, false)
                : F.formatMoney(p.min, false) + ' à ' + F.formatMoney(p.max, false) + ' (estimé)';
              return (
                '<div class="list-item">' +
                  '<div class="item-left">' +
                    '<span class="item-icon">' + (isDep ? ICO('repere') : ICO('etoile')) + '</span>' +
                    '<div class="item-text">' +
                      '<div class="item-title">' + esc(p.description) + '</div>' +
                      '<div class="item-meta">' + esc(formatDateShort(p.date)) + ' · ' + (isDep ? 'Dépense prévue' : 'Entrée à venir') + '</div>' +
                    '</div>' +
                  '</div>' +
                  '<div class="item-amount">' + esc(range) + '</div>' +
                '</div>'
              );
            }).join('') +
          '</div>'
        : '') +

      '<h3 class="section-title">Dernières dépenses</h3>' +
      '<div class="card">' +
        (d.depensesMois.length
          ? d.depensesMois.slice(0, 6).map(renderExpenseRow).join('')
          : '<p class="muted" style="margin:0;">Aucune dépense enregistrée ce mois-ci.</p>') +
      '</div>' +

      renderPrets(d.prets) +

      (showCoussin
        ? '<div class="card">' +
            '<button class="accordion-btn" type="button" data-action="toggle-coussin">' +
              '<span>' + ICO('bouee') + ' Mon coussin de secours</span>' +
              '<span>' + (state.coussinOpen ? '▾' : '▸') + '</span>' +
            '</button>' +
            (state.coussinOpen
              ? '<div class="accordion-body">' + esc(d.coussin.message) + '</div>'
              : '') +
          '</div>'
        : '')
    );
  }

  function renderPayes() {
    const v = state.vie;
    const lignes = [];
    if (v.payesDuMois && v.payesDuMois.length) {
      lignes.push('Payes ce mois-ci : ' + v.payesDuMois.map(formatDateShort).join(', ') + '.');
      if (v.payesDuMois.length >= 3) lignes.push('Mois à trois payes : le budget compte deux payes, la troisième peut aller directement à l\'épargne maison.');
    }
    lignes.push('Achat non prévu de plus de ' + F.formatMoney(v.seuilReflexion, false) + ' : on se donne 48 heures avant de décider.');
    return '<div class="card soon-card">' + lignes.map((l) => '<p style="margin:0 0 4px;font-size:0.92rem;">' + esc(l) + '</p>').join('') + '</div>';
  }

  /** Prêts aux amis : suivis à part, jamais comptés comme dépenses. */
  function renderPrets(prets) {
    if (!prets || !prets.length) return '';
    return (
      '<h3 class="section-title">Prêts aux amis</h3>' +
      '<div class="card">' +
        prets.map((p) => {
          const etat = p.solde > 0.004
            ? 'Reste à recevoir : ' + F.formatMoney(p.solde, true)
            : 'Rien à recevoir selon ce qui est noté';
          return (
            '<div class="list-item"><div class="item-text">' +
              '<div class="item-title">' + esc(p.nom) + '</div>' +
              '<div class="item-meta">Prêté ' + esc(F.formatMoney(p.prete, true)) + ' · remboursé ' + esc(F.formatMoney(p.rembourse, true)) +
                (p.depuis ? ' · depuis le ' + esc(formatDateShort(p.depuis)) : '') + '</div>' +
            '</div><div class="item-amount muted" style="font-size:0.85rem;text-align:right;">' + esc(etat) + '</div></div>'
          );
        }).join('') +
        '<p class="muted" style="margin:6px 0 0;font-size:0.85rem;">Les prêts ne sont pas comptés dans tes dépenses du mois.</p>' +
      '</div>'
    );
  }

  function renderCommun() {
    const c = state.vie.commun;
    return (
      '<div class="card card-hero">' +
        '<p class="card-label">Compte conjoint</p>' +
        '<p class="big-amount">' + esc(F.formatMoney(c.compte ? c.compte.solde : 0, false)) + '</p>' +
        '<p class="sub-note">Contribution au prorata : ' + c.partMoi + ' % pour moi, ' + c.partAutre + ' % pour ' + esc(c.nomPartenaire) + '.</p>' +
      '</div>' +
      (c.rappelCarte ? '<div class="card alert-card">' + esc(c.rappelCarte) + '</div>' : '') +
      (c.carte
        ? '<div class="card"><div class="list-item"><div class="item-left"><span class="item-icon">' + ICO('carte') + '</span><div class="item-text"><div class="item-title">' + esc(c.carte.nom) + '</div><div class="item-meta">' +
            (c.carte.echeance ? 'Paiement au plus tard le ' + esc(formatDateShort(c.carte.echeance)) : '') +
            (c.carte.finPeriode ? ' · fin de la période le ' + esc(formatDateShort(c.carte.finPeriode)) : '') +
            (c.carte.notes ? ' · ' + esc(c.carte.notes) : '') +
          '</div></div></div><div class="item-amount">' + esc(F.formatMoney(c.carte.solde, true)) + '</div></div></div>'
        : '') +
      (c.surplus
        ? '<div class="card"><div class="list-item"><div class="item-left"><span class="item-icon">' + ICO('pot') + '</span><div class="item-text"><div class="item-title">' + esc(c.surplus.nom) + '</div><div class="item-meta">C\'est à vous deux de décider quoi en faire.</div></div></div><div class="item-amount">' + esc(F.formatMoney(c.surplus.solde, false)) + '</div></div></div>'
        : '') +
      '<h3 class="section-title">Dépenses fixes communes</h3>' +
      '<div class="card">' +
        (c.fixes.length ? c.fixes.map((fx) =>
          '<div class="list-item"><div class="item-text"><div class="item-title">' + esc(fx.nom) + '</div><div class="item-meta">' + (fx.jourPaiement ? 'jour ' + esc(fx.jourPaiement) : '') + '</div></div><div class="item-amount">' + esc(F.formatMoney(fx.montantTTC, true)) + '</div></div>'
        ).join('') : '<p class="muted" style="margin:0;">Aucune dépense fixe commune.</p>') +
        '<div class="list-item"><strong>Total</strong><strong>' + esc(F.formatMoney(c.totalFixes, true)) + '</strong></div>' +
      '</div>' +
      '<h3 class="section-title">Ce mois-ci</h3>' +
      '<div class="card">' +
        '<div class="list-item"><span class="muted">Épicerie commune</span><strong>' + esc(F.formatMoney(c.totalEpicerieMois, true)) + '</strong></div>' +
        (c.depensesMois.length ? c.depensesMois.map((x) => renderExpenseRow(Object.assign({ icone: x.source.toLowerCase().indexOf('carte') !== -1 ? 'carte' : 'banque' }, x))).join('') : '<p class="muted" style="margin:0;">Aucune dépense commune ce mois-ci.</p>') +
      '</div>'
    );
  }

  function renderDetteRow(d) {
    return (
      '<div class="list-item">' +
        '<div class="item-text" style="flex:1;">' +
          '<div class="item-title">' + esc(d.personne || '—') + '</div>' +
          '<div class="item-meta">' + (d.date ? esc(formatDateShort(d.date)) : '') + (d.note ? (d.date ? ' · ' : '') + esc(d.note) : '') + '</div>' +
        '</div>' +
        '<div style="text-align:right;">' +
          '<div class="item-amount">' + esc(F.formatMoney(d.montant, false)) + '</div>' +
          '<button type="button" class="btn-secondary btn-small" data-dette="' + esc(d.id) + '" data-dette-etat="' + (d.paye ? 'À payer' : 'Payé') + '">' + (d.paye ? '↩ À payer' : 'Marquer payé') + '</button>' +
        '</div>' +
      '</div>'
    );
  }

  function renderDettes() {
    const dt = state.vie.dettes;
    const bloc = (titre, list, total) =>
      '<h3 class="section-title">' + titre + (list.length ? ' · ' + esc(F.formatMoney(total, false)) : '') + '</h3>' +
      '<div class="card">' + (list.length ? list.map(renderDetteRow).join('') : '<p class="muted" style="margin:0;">Rien pour l\'instant.</p>') + '</div>';
    return (
      bloc('On me doit', dt.onMeDoit, dt.totalOnMeDoit) +
      bloc('Je dois', dt.jeDois, dt.totalJeDois) +
      (dt.payees.length
        ? '<h3 class="section-title">Réglées</h3><div class="card">' + dt.payees.map(renderDetteRow).join('') + '</div>'
        : '') +
      '<button type="button" class="btn-primary" id="add-dette-btn" style="width:100%;margin-top:6px;">+ Ajouter une dette</button>' +
      '<p class="sub-note">Tu peux aussi le dire à Claude ou Gemini (« Marc me doit 40 $ pour le souper »).</p>'
    );
  }

  function renderLongTerme() {
    const lt = state.vie.longTerme;
    return (
      '<h3 class="section-title">Objectifs</h3>' +
      '<div class="card">' +
        (lt.objectifs.length ? lt.objectifs.map((o) =>
          '<div class="budget-row">' +
            '<div class="budget-row-top"><strong>' + esc(o.nom) + '</strong><span><strong>' + esc(F.formatMoney(o.actuel, false)) + '</strong> <span class="muted">/ ' + esc(F.formatMoney(o.cible, false)) + '</span></span></div>' +
            '<div class="progress-track"><div class="progress-fill" style="width:' + o.pct + '%;"></div></div>' +
            '<div class="item-meta" style="margin-top:4px;">' + (o.echeance ? 'Échéance visée : ' + esc(formatDateShort(o.echeance)) + ' ' + esc(o.echeance.slice(0, 4)) : '') + (o.notes ? ' · ' + esc(o.notes) : '') + '</div>' +
          '</div>'
        ).join('') : '<p class="muted" style="margin:0;">Les objectifs du plan financier viendront ici.</p>') +
      '</div>' +
      '<h3 class="section-title">Placements</h3>' +
      '<div class="card">' +
        (lt.placements.length ? lt.placements.map((pl) =>
          '<div class="list-item"><div class="item-text"><div class="item-title">' + esc(pl.nom) + '</div><div class="item-meta">' + esc(pl.type) + (pl.date ? ' · relevé du ' + esc(formatDateShort(pl.date)) : '') + '</div></div><div class="item-amount">' + esc(F.formatMoney(pl.valeur, false)) + '</div></div>'
        ).join('') + '<div class="list-item"><strong>Total</strong><strong>' + esc(F.formatMoney(lt.totalPlacements, false)) + '</strong></div>'
        : '<p class="muted" style="margin:0;">Aucun placement noté.</p>') +
      '</div>' +
      '<p class="sub-note">Les étapes du plan financier deviennent des Démarches.</p>'
    );
  }

  function renderBudgetCategories() {
    const d = state.dash;
    return (
      '<p class="sub-note" style="margin-bottom:10px;">Touche une enveloppe pour ajuster son montant mensuel.</p>' +
      '<div class="card">' +
        d.budgets.map((b) => (
          '<div class="budget-row" data-edit-budget="' + esc(b.categorie) + '">' +
            '<div class="budget-row-top">' +
              '<span><strong>' + ICO_DE(b.icone) + ' ' + esc(b.categorie) + '</strong></span>' +
              '<span><strong>' + esc(F.formatMoney(b.depense, false)) + '</strong>' +
                (b.budget !== null ? ' <span class="muted">/ ' + esc(F.formatMoney(b.budget, false)) + '</span>' : ' <span class="muted">· pas de budget</span>') +
              '</span>' +
            '</div>' +
            (b.budget !== null
              ? '<div class="progress-track"><div class="progress-fill ' + (b.depasse ? 'over' : '') + '" style="width:' + b.pct + '%;"></div></div>'
              : '') +
          '</div>'
        )).join('') +
      '</div>' +
      '<div class="card">' +
        '<div class="list-item"><span class="muted">Disponible après fixes</span><strong>' + esc(F.formatMoney(d.disponibleApresFixes, false)) + '</strong></div>' +
        '<div class="list-item"><span class="muted">Total de tes budgets</span><strong>' + esc(F.formatMoney(d.totalBudgetsAlloues, false)) + '</strong></div>' +
        '<div class="list-item"><span class="muted">Non encore attribué</span><strong>' + esc(F.formatMoney(d.nonAttribue, false)) + '</strong></div>' +
      '</div>'
    );
  }

  function renderBudgetFixes() {
    const d = state.dash;
    return (
      '<div class="card card-hero">' +
        '<p class="card-label">Pour vivre le mois (revenus − fixes)</p>' +
        '<p class="big-amount">' + esc(F.formatMoney(d.disponibleApresFixes, true)) + '</p>' +
        '<p class="sub-note">' + esc(F.formatMoney(d.revenusMensuels, true)) + ' − ' + esc(F.formatMoney(d.totalFixesTTC, true)) + '</p>' +
      '</div>' +

      '<h3 class="section-title">Entrées d\'argent</h3>' +
      '<div class="card">' +
        d.revenus.map((r) => (
          '<div class="list-item">' +
            '<div class="item-text">' +
              '<div class="item-title">' + esc(r.nom) + '</div>' +
              '<div class="item-meta">' + esc(r.frequence) + (r.jourDepot ? ' · jour ' + esc(r.jourDepot) : '') +
                (F.facteurMensuel(r.frequence) === 0 ? ' (non compté chaque mois)' : '') +
              '</div>' +
            '</div>' +
            '<div class="item-amount">' + esc(F.formatMoney(r.montant, true)) + '</div>' +
          '</div>'
        )).join('') +
      '</div>' +

      '<h3 class="section-title">Dépenses fixes (touche pour modifier)</h3>' +
      '<div class="card">' +
        d.fixes.map((fx) => (
          '<div class="list-item list-item-clickable" data-edit-fixe="' + esc(fx.id || fx.nom) + '">' +
            '<div class="item-text">' +
              '<div class="item-title">' + esc(fx.nom) + '</div>' +
              '<div class="item-meta">' +
                (fx.tauxTaxe > 0
                  ? esc(F.formatMoney(fx.montantHT, true)) + ' + ' + fx.tauxTaxe + ' % taxes'
                  : 'Sans taxes') +
                (fx.jourPaiement ? ' · jour ' + esc(fx.jourPaiement) : '') +
              '</div>' +
            '</div>' +
            '<div class="item-amount">' + esc(F.formatMoney(fx.montantTTC, true)) + '</div>' +
          '</div>'
        )).join('') +
      '</div>'
    );
  }

  function filterHistorique() {
    const d = state.dash;
    const now = d.now;
    const list = d.allDepenses.filter((item) => {
      if (!item.dateObj) return false;
      if (state.histPeriod === '7j') {
        const diff = (now - item.dateObj) / (1000 * 60 * 60 * 24);
        return diff >= 0 && diff <= 7;
      }
      if (state.histPeriod === 'mois') {
        return item.dateObj.getFullYear() === now.getFullYear() && item.dateObj.getMonth() === now.getMonth();
      }
      if (state.histPeriod === 'mois_passe') {
        const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
        return item.dateObj.getFullYear() === prev.getFullYear() && item.dateObj.getMonth() === prev.getMonth();
      }
      if (state.histPeriod === 'annee') {
        return item.dateObj.getFullYear() === now.getFullYear();
      }
      if (state.histPeriod === 'custom') {
        if (state.histFrom && item.date < state.histFrom) return false;
        if (state.histTo && item.date > state.histTo) return false;
        return true;
      }
      return true;
    });
    return list;
  }

  function renderBudgetHistorique() {
    const items = filterHistorique();
    const total = F.round2(items.reduce((acc, x) => acc + x.montant, 0));
    const periods = [
      { id: '7j', label: '7 jours' },
      { id: 'mois', label: 'Ce mois' },
      { id: 'mois_passe', label: 'Mois passé' },
      { id: 'annee', label: 'Cette année' },
      { id: 'custom', label: 'Dates' }
    ];

    let content = '';
    if (!items.length) {
      content = '<div class="card"><p class="muted" style="margin:0;">Aucune dépense sur cette période.</p></div>';
    } else if (state.histGroup === 'date') {
      content = '<div class="card">' + items.map(renderExpenseRow).join('') + '</div>';
    } else {
      const byCat = {};
      items.forEach((it) => {
        if (!byCat[it.categorie]) byCat[it.categorie] = { icone: it.icone, total: 0, rows: [] };
        byCat[it.categorie].total = F.round2(byCat[it.categorie].total + it.montant);
        byCat[it.categorie].rows.push(it);
      });
      content = Object.keys(byCat)
        .sort((a, b) => byCat[b].total - byCat[a].total)
        .map((cat) =>
          '<div class="card">' +
            '<div class="list-item" style="padding-top:0;">' +
              '<strong>' + ICO_DE(byCat[cat].icone) + ' ' + esc(cat) + '</strong>' +
              '<strong>' + esc(F.formatMoney(byCat[cat].total, true)) + '</strong>' +
            '</div>' +
            byCat[cat].rows.map(renderExpenseRow).join('') +
          '</div>'
        ).join('');
    }

    return (
      '<div class="chips">' +
        periods.map((p) =>
          '<button type="button" class="chip ' + (state.histPeriod === p.id ? 'active' : '') + '" data-hperiod="' + p.id + '">' + p.label + '</button>'
        ).join('') +
      '</div>' +
      (state.histPeriod === 'custom'
        ? '<div class="date-range">' +
            '<input type="date" id="hist-from" value="' + esc(state.histFrom) + '">' +
            '<input type="date" id="hist-to" value="' + esc(state.histTo) + '">' +
          '</div>'
        : '') +
      '<div class="chips">' +
        '<button type="button" class="chip ' + (state.histGroup === 'date' ? 'active' : '') + '" data-hgroup="date">Par date</button>' +
        '<button type="button" class="chip ' + (state.histGroup === 'categorie' ? 'active' : '') + '" data-hgroup="categorie">Par catégorie</button>' +
        '<span class="muted" style="margin-left:auto;align-self:center;font-size:0.88rem;">Total : <strong>' + esc(F.formatMoney(total, true)) + '</strong></span>' +
      '</div>' +
      content
    );
  }

  /* ---- 3. AGENDA ---- */
  function couleurDomaine(dom) {
    const c = state.vie.calendriers.find((x) => x.domaine === dom);
    return c ? c.couleur : '#8A9A92';
  }

  /** Type d'un conseil Relation, pour sa couleur. */
  function typeConseil(statut) {
    const t = String(statut || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (t.indexOf('cle') === 0) return 'cle';
    if (t.indexOf('avant') === 0) return 'avant';
    if (t.indexOf('a dire') === 0) return 'dire';
    if (t.indexOf('a eviter') === 0) return 'eviter';
    if (t.indexOf('empathie') === 0) return 'empathie';
    if (t.indexOf('quotidien') === 0) return 'quotidien';
    return 'piste';
  }

  /** Conseils triés par type, avec un titre de couleur au début de chaque groupe. */
  function groupesConseils(notes) {
    const ordre = [['cle', 'Clés'], ['avant', 'Avant de parler'], ['dire', 'À dire'], ['eviter', 'À éviter'], ['empathie', 'Empathie'], ['quotidien', 'Au quotidien'], ['piste', 'Pistes']];
    const out = [];
    ordre.forEach(function (o) {
      const g = notes.filter((n) => typeConseil(n.statut) === o[0]);
      g.forEach((n, i) => out.push(Object.assign({}, n, i === 0 ? { tete: o[0], libelle: o[1], nb: g.length } : {})));
    });
    return out;
  }

  function renderAgendaSection() {
    const d = state.dash;
    const now = d.now;
    const today = F.isoOf(now);
    const limite = F.isoOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 14));
    const filtre = state.agendaDomaine;
    // Activités du centre de méditation (onglet Centre) : visibles avec le filtre « Centre » ou « Spiritualité »
    const centreItems = ((state.vie.spiritualite && state.vie.spiritualite.centre) || []).map((c) => ({
      id: c.id, date: c.date, heure: c.debut, fin: c.fin, titre: c.titre, domaine: 'Centre',
      notes: [c.prix, c.notes].filter(Boolean).join(' · '), statut: '', centre: true
    }));
    // Vue générale : chaque événement peut y être ajouté ou retiré par un appui long (onglet « Vue générale »)
    const vueGen = {};
    F.sheetToObjects((state.raw && state.raw['Vue générale']) || []).forEach((r) => {
      vueGen[String(r['ID'] || '').trim()] = String(r['Montrer'] || '').trim().toLowerCase() === 'oui';
    });
    // Le centre et l'horaire de Gabriel restent hors de la vue générale par défaut (demande du 10 déc.)
    const dansVueGenerale = (a) => (a.id in vueGen ? vueGen[a.id] : !a.centre && a.domaine !== 'Gabriel');
    const items = d.agenda.concat(centreItems).filter((a) => {
      if (filtre === 'tout') return dansVueGenerale(a);
      if (a.centre) return filtre === 'Centre' || filtre === 'Spiritualité';
      return a.domaine === filtre;
    })
      .sort((x, y) => (x.date + (x.heure || '')).localeCompare(y.date + (y.heure || '')));
    // Un événement d'aujourd'hui dont l'heure de fin est passée disparaît de la liste (demande du 10 déc.)
    const ici = new Date();
    const hhmm = String(ici.getHours()).padStart(2, '0') + ':' + String(ici.getMinutes()).padStart(2, '0');
    const finDe = (a) => {
      if (/^\d{1,2}:\d{2}/.test(a.fin || '')) return String(a.fin).padStart(5, '0').slice(0, 5);
      const m = /^(\d{1,2}):(\d{2})/.exec(a.heure || '');
      if (!m) return '';
      const t = Math.min(23 * 60 + 59, Number(m[1]) * 60 + Number(m[2]) + 60);
      return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0');
    };
    const termine = (a) => a.date < F.isoOf(ici) || (a.date === F.isoOf(ici) && finDe(a) !== '' && finDe(a) <= hhmm);
    const aVenir = items.filter((a) => a.date >= today && a.date <= limite && a.statut.toLowerCase() !== 'fait' && !termine(a));
    const plusTard = items.filter((a) => a.date > limite && a.statut.toLowerCase() !== 'fait');
    const faits = items.filter((a) => a.statut.toLowerCase() === 'fait').reverse();

    const parJour = {};
    aVenir.forEach((a) => { (parJour[a.date] = parJour[a.date] || []).push(a); });

    function rowHtml(a, isDone) {
      const annule = a.statut.toLowerCase() === 'annulé';
      if (a.centre) {
        return '<div class="list-item agenda-item" data-longpress="' + esc(a.id) + '" data-vg="' + (dansVueGenerale(a) ? '1' : '0') + '" data-centre-edit="' + esc(a.id) + '" style="--dom:#6E5B9A;"><div class="item-left">' +
          '<span class="item-time">' + esc(formatHeure(a.heure) || '·') + '</span>' +
          '<div class="item-text"><div class="item-title">' + esc(a.titre) + '</div>' +
          '<div class="item-meta"><span class="dom-dot"></span>Centre' + (a.fin ? ', jusqu\'à ' + esc(formatHeure(a.fin)) : '') + (a.notes ? ' · ' + esc(a.notes) : '') + '</div></div></div></div>';
      }
      return (
        '<div class="list-item agenda-item"' + (a.id ? ' data-longpress="' + esc(a.id) + '" data-vg="' + (dansVueGenerale(a) ? '1' : '0') + '" data-ev-edit="' + esc(a.id) + '"' : '') + ' style="--dom:' + esc(couleurDomaine(a.domaine)) + ';">' +
          '<div class="item-left">' +
            '<span class="item-time">' + esc(formatHeure(a.heure) || '·') + '</span>' +
            '<div class="item-text">' +
              (isDone ? '<div class="item-meta">' + esc(V.jourNom(a.date) + ' ' + formatDateShort(a.date)) + '</div>' : '') +
              '<div class="item-title' + (annule || isDone ? ' barre' : '') + '">' + esc(a.titre) + (annule ? ' <span class="muted" style="font-weight:500;">(annulé)</span>' : '') + '</div>' +
              '<div class="item-meta"><span class="dom-dot"></span>' + esc(a.domaine || 'Sans domaine') + (a.fin && a.heure ? ', ' + esc(formatHeure(a.heure)) + ' à ' + esc(formatHeure(a.fin)) : '') + (a.notes ? ' · ' + esc(a.notes) : '') + '</div>' +
            '</div>' +
          '</div>' +
          (annule ? '' :
          '<button type="button" class="btn-secondary btn-small" data-toggle-agenda="' + esc(a.id || a.titre) + '" data-next="' + (isDone ? 'À faire' : 'Fait') + '">' +
            (isDone ? '↩' : '✓') +
          '</button>') +
        '</div>'
      );
    }

    // Tous les filtres visibles d'un coup (grille, sans défilement horizontal), dans un ordre réfléchi.
    const ORDRE_CAL = ['Personnel', 'Commun', 'Gabriel', 'Travail', 'Spiritualité', 'Centre', 'Sport', 'Finances', 'Alimentation'];
    const cals = state.vie.calendriers.slice();
    if (centreItems.length) cals.push({ domaine: 'Centre', couleur: '#6E5B9A' });
    cals.sort((a, b) => {
      const ia = ORDRE_CAL.indexOf(a.domaine), ib = ORDRE_CAL.indexOf(b.domaine);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib) || a.domaine.localeCompare(b.domaine);
    });
    const chips = '<div class="chips chips-grille">' +
      '<button type="button" class="chip ' + (filtre === 'tout' ? 'active' : '') + '" data-agenda-dom="tout">Vue générale</button>' +
      cals.map((c) =>
        '<button type="button" class="chip chip-dom ' + (filtre === c.domaine ? 'active' : '') + '" data-agenda-dom="' + esc(c.domaine) + '" style="--dom:' + esc(c.couleur) + ';"><span class="dom-dot"></span>' + esc(c.domaine) + '</button>'
      ).join('') +
    '</div>';

    const jours = Object.keys(parJour).sort();
    return (
      pageHeader('Agenda', boutonActualiser()) +
      renderDemoBanner() +
      chips +
      '<div class="next-action-row" style="margin:10px 0;"><button type="button" class="btn-primary btn-small" data-action="ajouter-evenement">＋ Ajouter un événement' + (filtre !== 'tout' ? ' (' + esc(filtre) + ')' : '') + '</button>' +
        (state.agendaSync ? '<span class="sub-note" style="margin:0;">' + esc(state.agendaSync) + '</span>' : '') + '</div>' +
      (jours.length
        ? jours.map((j) =>
            '<h3 class="section-title">' + esc(j === today ? 'Aujourd\'hui' : (V.jourNom(j) + ' ' + formatDateShort(j))) + '</h3>' +
            '<div class="card">' + parJour[j].map((a) => rowHtml(a, false)).join('') + '</div>'
          ).join('')
        : '<div class="card"><p class="muted" style="margin:0;">' + (filtre === 'Gabriel'
            ? 'Aucun quart de Gabriel dans les deux prochaines semaines.'
            : 'Rien dans les deux prochaines semaines.') + '</p></div>') +
      (plusTard.length
        ? '<h3 class="section-title">Plus tard</h3><div class="card">' + plusTard.map((a) => rowHtml(a, false)).join('') + '</div>'
        : '') +
      (faits.length
        ? '<div class="card"><button class="accordion-btn" type="button" data-action="toggle-done"><span>Archive : faits (' + faits.length + ')</span><span>' + (state.agendaShowDone ? '▾' : '▸') + '</span></button>' +
            (state.agendaShowDone ? '<div class="accordion-body">' + faits.map((a) => rowHtml(a, true)).join('') + '</div>' : '') +
          '</div>'
        : '') +
      '<p class="sub-note">Toucher un événement : le modifier. Appui long : l\'ajouter à la vue générale ou l\'en retirer. ✓ : fait, il part dans l\'archive.</p>' +
      '<p class="sub-note">Les agendas sont synchronisés avec Google Agenda : ce que tu ajoutes ou modifies ici y est aussi.</p>'
    );
  }

  /* ---- 4. DÉMARCHES ---- */
  function renderDemarcheCard(m, triable) {
    const open = state.demarcheOuverte === m.id;
    return (
      '<div class="list-item list-item-clickable demarche" data-demarche="' + esc(m.id) + '">' +
        (triable ? '<span class="poignee" data-glisser="' + esc(m.id) + '" role="button" aria-label="Glisser pour changer la priorité" title="Glisser pour changer la priorité">⋮⋮</span>' : '') +
        '<div class="item-text" style="flex:1;">' +
          '<div class="item-title">' + esc(m.titre) + '</div>' +
          '<div class="item-meta">' + esc(m.categorie || m.type) +
            (m.enAttente && m.relancer ? ' · en attente, relancer à partir du ' + esc(formatDateShort(m.relancer)) : '') +
            (m.relanceDue ? ' · le délai est passé, on peut relancer' : '') +
          '</div>' +
          (open
            ? '<div class="details-box">' +
                (m.quoi ? '<p><strong>Quoi faire :</strong> ' + esc(m.quoi) + '</p>' : '') +
                (m.qui ? '<p><strong>Qui appeler :</strong> ' + esc(m.qui) + (m.numero ? ', <a href="tel:' + esc(m.numero.replace(/[^0-9+]/g, '')) + '">' + esc(m.numero) + '</a>' : '') + '</p>' : '') +
                (m.dire ? '<p><strong>Quoi dire :</strong> ' + esc(m.dire) + '</p>' : '') +
                (m.source ? '<p class="muted">Source : ' + esc(m.source) + '</p>' : '') +
                (!m.fait
                  ? '<div class="next-action-row">' +
                      '<button type="button" class="btn-primary btn-small" data-demarche-etat="Fait" data-id="' + esc(m.id) + '">C\'est fait</button>' +
                      (!m.enAttente ? '<button type="button" class="btn-secondary btn-small" data-demarche-etat="En attente" data-id="' + esc(m.id) + '">En attente (relancer dans 7 jours)</button>' : '') +
                      '<button type="button" class="btn-ghost btn-small" data-demarche-modif="' + esc(m.id) + '">' + ICO('crayon') + ' Modifier</button>' +
                    '</div>'
                  : '<button type="button" class="btn-secondary btn-small" data-demarche-etat="À faire" data-id="' + esc(m.id) + '">↩ Remettre à faire</button>') +
              '</div>'
            : '') +
        '</div>' +
      '</div>'
    );
  }

  // Liste de démarches (Démarches et Finances > À faire) : faisables triables par glisser-déposer, puis en attente et faites.
  function renderListeDemarches(keep, categorieAjout) {
    const dm = state.vie.demarches;
    const faisables = dm.faisables.filter(keep);
    const attente = dm.enAttente.filter(keep);
    const faites = dm.faites.filter(keep);
    return '<div class="next-action-row" style="margin:10px 0;"><button type="button" class="btn-primary btn-small" data-action="ajouter-demarche" data-categorie="' + esc(categorieAjout || '') + '">＋ Ajouter</button>' +
        (faisables.length > 1 ? '<span class="sub-note" style="margin:0;">Glisse ⋮⋮ pour changer la priorité.</span>' : '') + '</div>' +
      '<h3 class="section-title">Faisables maintenant</h3>' +
      '<div class="card liste-triable">' + (faisables.length ? faisables.map((m) => renderDemarcheCard(m, faisables.length > 1)).join('') : '<p class="muted" style="margin:0;">Rien à faire pour l\'instant.</p>') + '</div>' +
      (attente.length
        ? '<div class="card"><button class="accordion-btn" type="button" data-action="toggle-attente"><span>En attente (' + attente.length + ')</span><span>' + (state.showAttente ? '▾' : '▸') + '</span></button>' +
            (state.showAttente ? '<div class="accordion-body">' + attente.map((m) => renderDemarcheCard(m)).join('') + '</div>' : '') + '</div>'
        : '') +
      (faites.length
        ? '<div class="card"><button class="accordion-btn" type="button" data-action="toggle-faites"><span>Faites (' + faites.length + ')</span><span>' + (state.showFaites ? '▾' : '▸') + '</span></button>' +
            (state.showFaites ? '<div class="accordion-body">' + faites.map((m) => renderDemarcheCard(m)).join('') + '</div>' : '') + '</div>'
        : '') +
      '<p class="sub-note">Une étape en attente ne revient ici qu\'une fois le délai passé.</p>';
  }

  function renderDemarchesSection() {
    const f = ['Perso', 'Finances', 'Achat'].indexOf(state.demarchesFiltre) !== -1 ? state.demarchesFiltre : 'toutes';
    const keep = (m) => f === 'toutes' || m.categorie === f;
    return (
      pageHeader('Démarches') +
      renderDemoBanner() +
      '<div class="chips">' +
        [['toutes', 'Toutes'], ['Perso', 'Perso'], ['Finances', 'Finances'], ['Achat', 'Achat']].map((c) =>
          '<button type="button" class="chip ' + (f === c[0] ? 'active' : '') + '" data-dem-filtre="' + c[0] + '">' + c[1] + '</button>'
        ).join('') +
      '</div>' +
      renderListeDemarches(keep, f === 'toutes' ? 'Perso' : f)
    );
  }

  // Finances > Actualiser : liste les nouveaux documents des dossiers Factures, Paies et Relevés (jamais le sous-dossier Archive),
  // prépare la demande à Claude, puis range les documents lus dans Archive.
  async function ouvrirDocsFinance() {
    if (!Api.isLive()) { showToast('Disponible une fois branché à ton Google Sheet.'); return; }
    openModal('<h3 style="margin:0 0 10px;">Nouveaux documents</h3><p class="muted" style="margin:0;">Je regarde les dossiers Factures, Paies et Relevés…</p>');
    let r;
    try { r = await Api.docsFinance(false); }
    catch (err) {
      const msg = String((err && err.message) || '');
      openModal('<h3 style="margin:0 0 10px;">Nouveaux documents</h3><p style="margin:0 0 10px;">' +
        (/non autoris|inconnue/i.test(msg) ? 'Le script Google doit d\'abord être mis à jour (Gérer les déploiements, Nouvelle version).' : 'Les dossiers ne répondent pas : ' + esc(msg)) + '</p>' +
        '<div class="modal-actions"><button type="button" class="btn-ghost" id="mod-close">Fermer</button></div>');
      document.getElementById('mod-close').onclick = closeModal;
      return;
    }
    const docs = r.documents || [];
    const parDossier = {};
    docs.forEach((d) => { (parDossier[d.dossier] = parDossier[d.dossier] || []).push(d); });
    const demande = 'Actualise mes finances : lis les nouveaux documents des dossiers Factures, Paies et Relevés bancaires (pas le sous-dossier Archive) et inscris-les dans mon Google Sheet Mon plein potentiel. Documents : ' +
      docs.map((d) => d.dossier + ' / ' + d.nom).join(' ; ') + '.';
    const defAs = assistantDefaut();
    openModal('<h3 style="margin:0 0 10px;">Nouveaux documents</h3>' +
      (docs.length
        ? Object.keys(parDossier).map((k) => '<p class="card-label" style="margin:8px 0 2px;">' + esc(k) + '</p>' +
            parDossier[k].map((d) => '<p style="margin:0;">' + esc(d.nom) + (d.date ? ' <span class="muted">· ' + esc(formatDateShort(d.date)) + '</span>' : '') + '</p>').join('')).join('') +
          '<p class="sub-note" style="margin:12px 0 6px;">1. Je copie la demande et j\'ouvre Claude ou Gemini : colle-la pour qu\'il lise ces documents.</p>' +
          '<p class="sub-note" style="margin:0 0 10px;">2. Une fois terminé, range-les dans Archive : ils ne seront plus relus.</p>' +
          '<div class="modal-actions" style="flex-wrap:wrap;">' +
            '<button type="button" class="' + (defAs === 'gemini' ? 'btn-secondary' : 'btn-primary') + '" id="df-claude">Copier · Claude</button>' +
            '<button type="button" class="' + (defAs === 'gemini' ? 'btn-primary' : 'btn-secondary') + '" id="df-gemini">Copier · Gemini</button>' +
            '<button type="button" class="btn-secondary" id="df-archiver">Ranger dans Archive</button>' +
            '<button type="button" class="btn-ghost" id="mod-close">Fermer</button></div>'
        : '<p style="margin:0 0 10px;">Aucun nouveau document. Tout ce qui a été lu est déjà dans Archive.</p>' +
          '<div class="modal-actions"><button type="button" class="btn-ghost" id="mod-close">Fermer</button></div>'));
    document.getElementById('mod-close').onclick = closeModal;
    const bc = document.getElementById('df-claude');
    if (bc) bc.onclick = () => lancerAssistant('claude', demande);
    const bg = document.getElementById('df-gemini');
    if (bg) bg.onclick = () => lancerAssistant('gemini', demande);
    const ba = document.getElementById('df-archiver');
    if (ba) ba.onclick = async () => {
      ba.disabled = true;
      try {
        const res = await Api.docsFinance(true, docs.map((d) => d.id));
        closeModal();
        showToast('✓ ' + (res.archives || 0) + ' document' + ((res.archives || 0) > 1 ? 's' : '') + ' rangé' + ((res.archives || 0) > 1 ? 's' : '') + ' dans Archive');
      } catch (err) { ba.disabled = false; showToast('Échec : ' + ((err && err.message) || 'réessaie')); }
    };
  }

  const TYPE_DE_CATEGORIE = { Perso: 'Personnelle', Finances: 'Financière', Achat: 'Achat' };
  function openDemarcheModal(id, categorie) {
    const m = id ? state.vie.demarches.toutes.find((x) => x.id === id) : null;
    const cat = m ? m.categorie : (categorie || 'Perso');
    const champ = (cle, label, val, long) => '<div class="field"><label for="dm-' + cle + '">' + label + '</label>' +
      (long ? '<textarea id="dm-' + cle + '" rows="3" maxlength="2000">' + esc(val || '') + '</textarea>' : '<input id="dm-' + cle + '" type="text" maxlength="300" value="' + esc(val || '') + '">') + '</div>';
    openModal('<h3 style="margin:0 0 10px;">' + (m ? 'Modifier la démarche' : 'Ajouter une démarche') + '</h3>' +
      champ('titre', 'Quoi', m && m.titre) +
      '<div class="field"><label for="dm-cat">Catégorie</label><select id="dm-cat">' + ['Perso', 'Finances', 'Achat'].map((c) => '<option' + (c === cat ? ' selected' : '') + '>' + c + '</option>').join('') + '</select></div>' +
      champ('quoi', 'Détail (facultatif)', m && m.quoi, true) +
      champ('qui', 'Qui joindre (facultatif)', m && m.qui) +
      champ('num', 'Numéro (facultatif)', m && m.numero) +
      (m ? '' : '<label class="sub-note" style="display:flex;gap:8px;align-items:center;margin:0 0 10px;"><input id="dm-premier" type="checkbox"> La mettre en premier</label>') +
      '<div class="modal-actions"><button type="button" class="btn-primary" id="dm-save">Enregistrer</button><button type="button" class="btn-ghost" id="mod-close">Annuler</button></div>');
    document.getElementById('mod-close').onclick = closeModal;
    document.getElementById('dm-save').onclick = () => {
      const v = (k) => document.getElementById('dm-' + k).value.trim();
      if (!v('titre')) { showToast('Écris la démarche'); return; }
      const valeurs = { 'Titre': v('titre'), 'Type': TYPE_DE_CATEGORIE[v('cat')] || 'Personnelle', 'Quoi faire': v('quoi'), 'Qui appeler': v('qui'), 'Numéro': v('num') };
      const premier = document.getElementById('dm-premier') && document.getElementById('dm-premier').checked;
      closeModal();
      if (m) { runMutation('majLigne', { onglet: 'Démarches', id: m.id, valeurs: valeurs }, 'Démarche modifiée'); return; }
      const ordres = state.vie.demarches.toutes.map((x) => x.ordre).filter((x) => x < 999);
      const ordre = ordres.length ? (premier ? Math.min.apply(null, ordres) - 1 : Math.max.apply(null, ordres) + 1) : 1;
      runMutation('ajouterLigne', { onglet: 'Démarches', entetes: ['ID', 'Ordre', 'Titre', 'Type', 'Quoi faire', 'Qui appeler', 'Numéro', 'Quoi dire', 'État', 'Relancer le', 'Source'],
        valeurs: Object.assign({ 'ID': 'DM-' + Date.now(), 'Ordre': ordre, 'État': 'À faire', 'Source': 'Ajoutée dans l\'app' }, valeurs) }, 'Démarche ajoutée');
    };
  }

  // Glisser-déposer : on tient la poignée ⋮⋮, on déplace la ligne, et l'ordre est enregistré au relâchement.
  function lierGlisser() {
    document.querySelectorAll('[data-glisser]').forEach((poignee) => {
      poignee.onpointerdown = (e) => {
        e.preventDefault();
        const ligne = poignee.closest('[data-demarche]');
        const liste = ligne && ligne.parentElement;
        if (!liste) return;
        const avant = Array.from(liste.querySelectorAll(':scope > [data-demarche]')).map((x) => x.getAttribute('data-demarche'));
        ligne.classList.add('en-glisse');
        try { poignee.setPointerCapture(e.pointerId); } catch (_) {}
        poignee.onpointermove = (ev) => {
          const autres = Array.from(liste.querySelectorAll(':scope > [data-demarche]')).filter((x) => x !== ligne);
          const cible = autres.find((x) => { const r = x.getBoundingClientRect(); return ev.clientY < r.top + r.height / 2; });
          if (cible) { if (cible !== ligne.nextElementSibling) liste.insertBefore(ligne, cible); }
          else if (liste.lastElementChild !== ligne) liste.appendChild(ligne);
        };
        const fin = () => {
          poignee.onpointermove = null; poignee.onpointerup = null; poignee.onpointercancel = null;
          ligne.classList.remove('en-glisse');
          const apres = Array.from(liste.querySelectorAll(':scope > [data-demarche]')).map((x) => x.getAttribute('data-demarche'));
          if (apres.join('|') === avant.join('|')) return;
          // On réutilise les mêmes numéros d'ordre, redistribués dans le nouvel ordre.
          const parId = {}; state.vie.demarches.toutes.forEach((x) => { parId[x.id] = x.ordre; });
          const places = avant.map((id) => parId[id]).sort((a, b) => a - b);
          for (let i = 1; i < places.length; i++) if (places[i] <= places[i - 1]) places[i] = places[i - 1] + 1;
          const ordres = {}; apres.forEach((id, i) => { ordres[id] = places[i]; });
          runMutation('ordonnerLignes', { onglet: 'Démarches', colonne: 'Ordre', ordres: ordres }, 'Priorités enregistrées');
        };
        poignee.onpointerup = fin; poignee.onpointercancel = fin;
      };
    });
  }

  /* ---- 5. MOI ---- */
  let _meditation = null;
  function meditationMod() {
    if (!_meditation) _meditation = window.Meditation.creer({ esc: esc, ICO: ICO, isoOf: F.isoOf, runMutation: runMutation });
    return _meditation;
  }
  const MOI_ITEMS = [
    { id: 'spiritualite', icon: ICO('ondes', 'ic-lg'), titre: 'Spiritualité', sub: 'Méditation, citations exactes, centre' },
    { id: 'sport', icon: ICO('montagne', 'ic-lg'), titre: 'Sport', sub: 'Escalade, exercices au travail, yoga' },
    { id: 'alimentation', icon: ICO('carotte', 'ic-lg'), titre: 'Alimentation', sub: 'Plan de la semaine, épicerie, répertoire' },
    { id: 'journal', icon: ICO('plume', 'ic-lg'), titre: 'Journal des intentions', sub: 'Les intentions et leur suite' },
    { id: 'bilans', icon: ICO('phases', 'ic-lg'), titre: 'Calendrier des bilans', sub: 'Le résumé de chaque bilan du soir' },
    { id: 'sante', icon: ICO('croissant', 'ic-lg'), titre: 'Sommeil et écrans', sub: 'Observations factuelles' },
    { id: 'relation', icon: ICO('liens', 'ic-lg'), titre: 'Relation', sub: 'Section discrète' }
  ];

  function renderMoiSection() {
    if (state.moiTab) return renderMoiSub(state.moiTab);
    return (
      pageHeader('Moi', '<button class="btn-icon" type="button" data-action="open-settings" aria-label="Paramètres">' + ICO('reglages') + '</button>') +
      renderDemoBanner() +
      '<div class="card">' +
        MOI_ITEMS.map((it) =>
          '<button type="button" class="list-item list-item-clickable moi-item" data-moi="' + it.id + '">' +
            '<span class="item-left">' +
              '<span class="item-icon">' + it.icon + '</span>' +
              '<span class="item-text"><span class="item-title">' + esc(it.titre) + '</span><span class="item-meta">' + esc(it.sub) + '</span></span>' +
            '</span>' +
            '<span class="muted">›</span>' +
          '</button>'
        ).join('') +
      '</div>' +
      '<button type="button" class="btn-secondary" data-action="open-settings" style="width:100%;">' + ICO('reglages') + ' Paramètres</button>'
    );
  }

  function subHeader(title) {
    return (
      '<header class="topbar"><div class="topbar-row">' +
        '<button class="btn-back" type="button" data-moi="">‹ Moi</button>' +
        '<h2 class="topbar-title">' + esc(title) + '</h2>' +
        '<div class="header-icons">' + talkIcon() + '</div>' +
      '</div></header>'
    );
  }

  /** Met à jour directement l'image dans le DOM sans redessiner toute la page. */
  function appliquerPhotoDansDom(fileId, url) {
    const safe = url.replace(/'/g, '%27');
    document.querySelectorAll('[data-photo-id]').forEach((el) => {
      if (el.getAttribute('data-photo-id') === fileId) {
        el.style.backgroundImage = 'url(\'' + safe + '\')';
      }
    });
  }
  /** Charge une photo de repas en arrière-plan, puis l'applique sans reconstruire toute la grille. */
  function photoStyle(fileId, charger) {
    const url = state.photos[fileId];
    if (url) return 'background-image:url(\'' + url.replace(/'/g, '%27') + '\');';
    const cle = fileId + (charger ? '|c' : '');
    if (!photoStyle.demandes[cle]) {
      photoStyle.demandes[cle] = true;
      Api.fetchPhoto(fileId, !!charger).then((u) => {
        if (u) {
          state.photos[fileId] = u;
          appliquerPhotoDansDom(fileId, u);
        }
      });
    }
    return '';
  }
  photoStyle.demandes = {};
  async function chargerToutesPhotos() {
    const liste = state.vie.alimentation.repas.filter((r) => r.photo && !state.photos[r.photo]);
    if (!liste.length) return;
    let n = 0, ok = 0;
    for (const r of liste) {
      n++;
      state.photosProgres = 'Photos : ' + n + ' / ' + liste.length;
      const progEl = document.querySelector('[data-action="charger-photos"] + .sub-note');
      if (progEl) progEl.textContent = state.photosProgres;
      else if (n === 1) render();
      const u = await Api.fetchPhoto(r.photo, true);
      if (u) { state.photos[r.photo] = u; ok++; appliquerPhotoDansDom(r.photo, u); }
      else if (n <= 2 && Api.erreurPhoto(r.photo)) { state.photosProgres = 'Arrêté : ' + Api.erreurPhoto(r.photo); render(); return; }
    }
    state.photosProgres = ok + ' photo' + (ok > 1 ? 's' : '') + ' chargée' + (ok > 1 ? 's' : '') + '.';
    render();
  }

  let cuisine = null;
  function cuisineMod() {
    if (!cuisine) {
      cuisine = window.Cuisine.creer({
        state: state, ICO: ICO, Api: Api, render: render, runMutation: runMutation, openModal: openModal, closeModal: closeModal,
        showToast: showToast, photoStyle: photoStyle, setData: setData, vide: vide, talkIcon: talkIcon, renderDemoBanner: renderDemoBanner,
        ouvrirAssistant: ouvrirAssistant
      });
    }
    return cuisine;
  }

  function vide(t) { return '<p class="muted" style="margin:0;">' + esc(t) + '</p>'; }

  function renderBilansCalendrier(bl) {
    const today = F.isoOf(state.dash.now);
    const mois = state.bilanMois || today.slice(0, 7);
    const an = Number(mois.slice(0, 4));
    const m = Number(mois.slice(5, 7));
    const premier = new Date(an, m - 1, 1);
    const nbJours = new Date(an, m, 0).getDate();
    const decal = (premier.getDay() + 6) % 7; // lundi en premier
    const nomMois = premier.toLocaleDateString('fr-CA', { month: 'long', year: 'numeric' });
    const cases = [];
    for (let i = 0; i < decal; i++) cases.push('<span class="bcal-vide"></span>');
    for (let j = 1; j <= nbJours; j++) {
      const iso = mois + '-' + String(j).padStart(2, '0');
      const a = !!bl.parDate[iso];
      const cls = 'bcal-jour' + (a ? ' bcal-a' : '') + (iso === today ? ' bcal-auj' : '') + (iso === state.bilanJour ? ' bcal-choisi' : '');
      cases.push('<button type="button" class="' + cls + '" data-bilan-jour="' + iso + '"' + (a ? '' : ' aria-label="' + j + ', pas de bilan"') + '>' + j + '</button>');
    }
    const choisi = state.bilanJour && bl.parDate[state.bilanJour];
    const dernier = Object.keys(bl.parDate).sort().reverse()[0];
    const montre = choisi || (!state.bilanJour && dernier ? bl.parDate[dernier] : null);
    return (
      '<div class="card">' +
        '<div class="bcal-tete">' +
          '<button type="button" class="btn-ghost btn-small" data-bilan-mois="-1" aria-label="Mois précédent">‹</button>' +
          '<strong>' + esc(majuscule(nomMois)) + '</strong>' +
          '<button type="button" class="btn-ghost btn-small" data-bilan-mois="1" aria-label="Mois suivant">›</button>' +
        '</div>' +
        '<div class="bcal-grille">' + ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((d) => '<span class="bcal-nom">' + d + '</span>').join('') + cases.join('') + '</div>' +
        '<p class="sub-note" style="margin:8px 0 0;">Un point = un bilan écrit ce soir-là. Touche un jour pour le relire.</p>' +
      '</div>' +
      (montre
        ? '<h3 class="section-title">' + esc(majuscule(V.jourNom(montre.date))) + ' ' + esc(formatDateShort(montre.date)) + (montre.titre ? ' · ' + esc(montre.titre) : '') + '</h3>' +
          '<div class="card"><p style="margin:0;white-space:pre-line;">' + esc(montre.resume) + '</p></div>'
        : '<div class="card">' + vide(state.bilanJour ? 'Pas de bilan ce jour-là.' : 'Le premier bilan du soir apparaîtra ici.') + '</div>')
    );
  }

  /* Sports que j'aime, rangés par saison. Une ligne « sports_aimes » dans Réglages (séparés par des virgules) remplace la liste. */
  const SPORTS_AIMES = [
    { nom: 'Escalade de bloc', saison: 'an' }, { nom: 'Natation', saison: 'an' }, { nom: 'Marche en nature', saison: 'an' },
    { nom: 'Jogging', saison: 'an' }, { nom: 'Yoga', saison: 'an' },
    { nom: 'Raquette', saison: 'hiver' }, { nom: 'Ski de fond', saison: 'hiver' }, { nom: 'Patin à glace', saison: 'hiver' },
    { nom: 'Vélo', saison: 'ete' }, { nom: 'Tennis', saison: 'ete' }, { nom: 'Patin à roulettes', saison: 'ete' }, { nom: 'Slackline', saison: 'ete' }
  ];
  function renderSportsAimes() {
    const reg = (state.dash && state.dash.reglages) || {};
    const perso = String(reg.sports_aimes || '').split(',').map((x) => x.trim()).filter(Boolean);
    const mois = (state.dash && state.dash.now ? state.dash.now : new Date()).getMonth();
    const hiver = mois === 11 || mois <= 2;
    const enSaison = (sp) => sp.saison === 'an' || (sp.saison === 'hiver') === hiver;
    const puce = (nom, actif) => '<span class="chip' + (actif ? ' active' : '') + '" style="cursor:default;">' + esc(nom) + '</span>';
    let contenu;
    if (perso.length) {
      contenu = '<div class="sports-aimes">' + perso.map((n) => puce(n, false)).join('') + '</div>';
    } else {
      const groupe = (titre, liste) => liste.length ? '<p class="sub-note" style="margin:6px 0 4px;">' + titre + '</p><div class="sports-aimes">' + liste.map((sp) => puce(sp.nom, enSaison(sp))).join('') + '</div>' : '';
      contenu = groupe('Toute l\'année', SPORTS_AIMES.filter((sp) => sp.saison === 'an')) +
        groupe('Hiver', SPORTS_AIMES.filter((sp) => sp.saison === 'hiver')) +
        groupe('Belle saison', SPORTS_AIMES.filter((sp) => sp.saison === 'ete'));
    }
    return '<div class="card"><p class="card-label">Sports que j\'aime</p>' + contenu +
      (perso.length ? '' : '<p class="sub-note" style="margin:8px 0 0;">En couleur : ceux de la saison.</p>') + '</div>';
  }

  function renderMoiSub(id) {
    const v = state.vie;
    const item = MOI_ITEMS.find((x) => x.id === id) || MOI_ITEMS[0];
    let body = '';
    if (id === 'spiritualite') {
      const sp = v.spiritualite;
      const limite = F.isoOf(new Date(state.dash.now.getTime() + 7 * 86400000));
      const tousCentre = sp.centre || [];
      const centre = state.centreTout ? tousCentre : tousCentre.filter((c) => c.date <= limite);
      const ligneCentre = (c) => '<div class="list-item"><div class="item-text"><div class="item-title">' + esc(c.titre) + '</div>' +
        '<div class="item-meta">' + esc(majuscule(c.jour)) + ' ' + esc(formatDateShort(c.date)) + (c.debut ? ', ' + esc(formatHeure(c.debut)) + (c.fin ? ' à ' + esc(formatHeure(c.fin)) : '') : '') +
        (c.prix ? ' · ' + esc(c.prix) : '') + (c.notes ? ' · ' + esc(c.notes) : '') + '</div></div></div>';
      const aujS = F.isoOf(state.dash.now);
      const objs = F.sheetToObjects((state.raw && state.raw['Objectifs spirituels']) || [])
        .map((o) => ({ id: String(o['ID'] || ''), type: String(o['Type'] || ''), texte: String(o['Objectif'] || ''), faitLe: String(o['Fait le'] || '').slice(0, 10), statut: String(o['Statut'] || '') }))
        .filter((o) => o.texte && o.statut !== 'Retiré');
      const ligneObj = (o) => {
        const fait = o.type === 'Quotidien' ? o.faitLe === aujS : o.statut === 'Atteint';
        return '<div class="list-item"><button type="button" class="epicerie-item ' + (fait ? 'coche' : '') + '" style="flex:1;" data-obj="' + esc(o.id) + '" data-obj-type="' + esc(o.type) + '" aria-pressed="' + fait + '">' +
          (fait ? ICO('cochee') : ICO('case')) + ' ' + esc(o.texte) + '</button>' +
          '<button type="button" class="btn-ghost btn-mini" data-obj-retirer="' + esc(o.id) + '" aria-label="Enlever">' + ICO('fermer') + '</button></div>';
      };
      const quot = objs.filter((o) => o.type === 'Quotidien'), glob = objs.filter((o) => o.type !== 'Quotidien');
      const sousOnglets = '<div class="subtabs" style="margin:0 0 12px;">' +
        [['pratique', 'Pratique'], ['voeux', 'Vœux et engagements']].map((t) =>
          '<button type="button" class="subtab ' + ((state.spiTab || 'pratique') === t[0] ? 'active' : '') + '" data-spi-tab="' + t[0] + '">' + t[1] + '</button>').join('') + '</div>';
      if (state.spiTab === 'voeux' && window.VOEUX) {
        const vx = window.VOEUX.lire(state.raw);
        body = sousOnglets + window.VOEUX.CATEGORIES.map((c) => {
          const items = vx.filter((x) => x.categorie === c.id);
          const ouvert = state.voeuOuvert === c.id;
          return '<div class="card"><button class="accordion-btn" type="button" data-voeu-cat="' + esc(c.id) + '"><span>' + esc(c.titre) + (items.length ? ' (' + items.length + ')' : '') + '</span><span>' + (ouvert ? '▾' : '▸') + '</span></button>' +
            (ouvert
              ? '<div class="accordion-body"><p class="sub-note" style="margin:0 0 8px;">' + esc(c.intro) + '</p>' +
                  (items.length
                    ? '<ol class="liste-voeux">' + items.map((x) => '<li><span>' + esc(x.texte) + '</span>' + (x.detail ? ' <span class="muted">' + esc(x.detail) + '</span>' : '') + '</li>').join('') + '</ol>'
                    : vide('Rien encore : envoie-moi ta documentation et je les ajoute.')) +
                '</div>'
              : '') + '</div>';
        }).join('') +
        '<p class="sub-note">Résumés en mots simples, à vérifier dans les livres de Guéshé Kelsang Gyatso (Le Chemin joyeux de bonne fortune, Le Vœu de bodhisattva). Les questions de tradition se posent à un enseignant du centre.</p>';
      } else body = sousOnglets +
        '<h3 class="section-title">Objectifs du jour</h3>' +
        '<div class="card">' + (quot.length ? quot.map(ligneObj).join('') : vide('Aucun objectif quotidien pour l\'instant.')) +
          '<p class="sub-note" style="margin:8px 0 0;">Les cases se décochent d\'elles-mêmes chaque matin.</p></div>' +
        '<h3 class="section-title">Objectifs globaux</h3>' +
        '<div class="card">' + (glob.length ? glob.map(ligneObj).join('') : vide('Aucun objectif global pour l\'instant.')) + '</div>' +
        '<div class="next-action-row" style="margin:0 0 14px;"><button type="button" class="btn-secondary btn-small" data-action="ajouter-objectif">＋ Ajouter un objectif</button></div>' +
        meditationMod().rendre(state.raw, state.medOuverte) +
        '<h3 class="section-title">Méditation cette semaine</h3>' +
        '<div class="card">' +
          (sp.semaine.length ? sp.semaine.map((m) =>
            '<div class="list-item"><div class="item-text"><div class="item-title" style="font-weight:500;">' + esc(m.jour) + ', ' + esc(m.minutes) + ' minutes' + (m.version ? ' <span class="muted">(' + esc(m.version) + ')</span>' : '') + '</div>' +
            (m.notes ? '<div class="item-meta">' + esc(m.notes) + '</div>' : '') + '</div></div>'
          ).join('') : vide('Aucune méditation notée cette semaine. On repart d\'aujourd\'hui.')) +
          '<p class="sub-note" style="margin:8px 0 0;">Version minimale : 10 minutes. Version pleine : 40 minutes. Les deux comptent.</p>' +
        '</div>' +
        '<h3 class="section-title">Citations</h3>' +
        '<div class="card">' +
          (sp.citations.length ? sp.citations.map((c, i) =>
            (c.choisieLe ? '<p class="card-label" style="margin:0 0 4px;">Choisie par Sélian' + (c.pourquoi ? ' : ' + esc(c.pourquoi) : '') + '</p>' : '') +
            '<blockquote class="citation" role="button" tabindex="0" data-citation="' + esc(c.id) + '">« ' + esc(c.texte) + ' »<footer>' + esc(c.livre) + (c.chapitre ? ', ' + esc(c.chapitre) : '') + (c.page ? ', p. ' + esc(c.page) : '') + ' · <span class="lien-doux">ouvrir le livre</span></footer></blockquote>'
          ).join('') : vide('Les citations exactes viendront des livres déposés dans le Drive, toujours avec le livre et le chapitre. Jamais de citation de mémoire.')) +
        '</div>' +
        '<h3 class="section-title">Au centre' + (state.centreTout ? '' : ', cette semaine') + '</h3>' +
        '<div class="card">' +
          (centre.length ? centre.map(ligneCentre).join('') : vide('Rien au centre cette semaine.')) +
          (tousCentre.length > centre.length || state.centreTout
            ? '<button type="button" class="btn-ghost btn-small" id="centre-tout" style="margin-top:8px;">' + (state.centreTout ? 'Voir seulement cette semaine' : 'Voir tout le calendrier (' + tousCentre.length + ')') + '</button>'
            : '') +
        '</div>' +
        '<p class="sub-note">Le rappel du yoga des six sessions passe par Google Agenda. Les questions de tradition se posent à un enseignant du centre.</p>';
    } else if (id === 'sport') {
      const sp = v.sport;
      body =
        renderSportsAimes() +
        '<div class="card">' +
          '<p class="card-label">Escalade cette semaine</p>' +
          '<p style="margin:0;">' + (sp.escaladeSemaine.length ? esc(sp.escaladeSemaine.join(', ')) + '.' : 'Pas encore cette semaine.') + ' Visé : ' + sp.objectifEscalade + ' fois par semaine, dont le dimanche.</p>' +
          (sp.coutParVisite !== null ? '<p class="sub-note" style="margin:6px 0 0;">Ce mois-ci : ' + sp.visitesMois + ' visite' + (sp.visitesMois > 1 ? 's' : '') + ', ' + esc(F.formatMoney(sp.coutParVisite, false)) + ' chacune avec l\'abonnement.</p>' : '') +
          (sp.suggererAmi ? '<p class="sub-note" style="margin:6px 0 0;">Idée : inviter un ami à l\'escalade cette semaine.</p>' : '') +
        '</div>' +
        '<h3 class="section-title">Cette semaine</h3>' +
        '<div class="card">' +
          (sp.semaine.length ? sp.semaine.map((x) =>
            '<div class="list-item"><div class="item-text"><div class="item-title" style="font-weight:500;">' + esc(x.jour) + ' : ' + esc(x.activite) + (x.minutes ? ', ' + esc(x.minutes) + ' min' : '') + (x.version ? ' <span class="muted">(' + esc(x.version) + ')</span>' : '') + '</div>' +
            (x.notes ? '<div class="item-meta">' + esc(x.notes) + '</div>' : '') + '</div></div>'
          ).join('') : vide('Rien de noté cette semaine.')) +
        '</div>' +
        '<p class="sub-note">Au travail : accrocher l\'exercice à un moment qui arrive déjà (après la préparation d\'un labo : 3 tractions, 10 pompes). Le soir : une séance de yoga douce de 20 minutes.</p>';
    } else if (id === 'alimentation') {
      const al = v.alimentation;
      const fiche = state.repasOuvert && al.repas.find((x) => x.id === state.repasOuvert);
      if (fiche) return cuisineMod().rendreFiche(fiche.id);
      body = cuisineMod().rendre();
    } else if (id === 'journal') {
      const jr = v.journal;
      body =
        (jr.jours.length ? jr.jours.map((j) =>
          '<h3 class="section-title">' + esc(j.jour) + ' ' + esc(formatDateShort(j.date)) + '</h3>' +
          '<div class="card">' + j.items.map((i) =>
            '<div class="list-item"><div class="item-text"><div class="item-title" style="font-weight:500;">' + esc(i.texte) + (i.raison ? ' <span class="muted">' + esc(i.raison) + '</span>' : '') + '</div>' +
            ((i.minimale || i.pleine) ? '<div class="item-meta">' + (i.minimale ? 'Minimale : ' + esc(i.minimale) : '') + (i.minimale && i.pleine ? ' · ' : '') + (i.pleine ? 'Pleine : ' + esc(i.pleine) : '') + '</div>' : '') +
            '<div class="item-meta">' + (i.faite ? 'Version ' + esc(i.faite) : (j.date === F.isoOf(state.dash.now) ? 'Pas encore cochée' : 'Non cochée')) + (i.notes ? ' · ' + esc(i.notes) : '') + '</div></div></div>'
          ).join('') + '</div>'
        ).join('') : '<div class="card">' + vide('Aucune intention notée pour l\'instant.') + '</div>') +
        '<h3 class="section-title">Ressenti du mois</h3>' +
        '<div class="card">' +
          (jr.ressentis.length ? jr.ressentis.map((r) => '<div class="list-item"><div class="item-text"><div class="item-title" style="font-weight:500;">' + esc(r.texte) + '</div><div class="item-meta">' + esc(r.mois) + '</div></div></div>').join('') : vide('Une fois par mois, quelques phrases sur ce que l\'application change.')) +
        '</div>';
    } else if (id === 'bilans') {
      body = renderBilansCalendrier(v.bilans);
    } else if (id === 'sante') {
      const sa = v.sante;
      body =
        '<h3 class="section-title">Sommeil, sept derniers jours</h3>' +
        '<div class="card">' +
          (sa.sommeil.length ? sa.sommeil.map((x) =>
            '<div class="list-item"><div class="item-text"><div class="item-title" style="font-weight:500;">' + esc(x.jour) + ' : coucher ' + esc(formatHeure(x.coucher)) + (x.lever ? ', lever ' + esc(formatHeure(x.lever)) : '') + '</div>' +
            '<div class="item-meta">' + (x.medicament ? 'Médicament : ' + esc(x.medicament) : '') + (x.qualite ? ' · sommeil ' + esc(x.qualite) : '') + (x.notes ? ' · ' + esc(x.notes) : '') + '</div></div></div>'
          ).join('') : vide('Rien de noté.')) +
          '<p class="sub-note" style="margin:8px 0 0;">Des observations à montrer au médecin, pas des conclusions.</p>' +
        '</div>' +
        '<h3 class="section-title">Téléphone, sept derniers jours</h3>' +
        '<div class="card">' +
          ((sa.ecrans || []).length ? sa.ecrans.map((x) =>
            '<div class="list-item"><div class="item-text"><div class="item-title" style="font-weight:500;">' + esc(majuscule(x.jour)) + ' : ' + esc(Math.floor(x.minutes / 60) + ' h ' + String(Math.round(x.minutes % 60)).padStart(2, '0')) + '</div>' +
            '<div class="item-meta">' + [x.deverrouillages ? x.deverrouillages + ' déverrouillages' : '', x.derniere ? 'dernière utilisation ' + esc(formatHeure(x.derniere)) : '', x.applis ? esc(x.applis) : ''].filter(Boolean).join(' · ') + '</div></div></div>'
          ).join('') : vide('Les données de StayFree apparaîtront ici après le premier export.')) +
          '<div class="next-action-row" style="margin-top:10px;"><button type="button" class="btn-secondary btn-small" id="relire-stayfree">' + ICO('actualiser') + ' Relire l\'export StayFree</button></div>' +
          '<p class="sub-note" style="margin:6px 0 0;">L\'app lit le dernier fichier du dossier Drive « Données téléphone ».</p>' +
        '</div>' +
        '<h3 class="section-title">Programmation cette semaine</h3>' +
        '<div class="card">' +
          '<p style="margin:0;">' + esc(String(sa.programmationHeures).replace('.', ',')) + ' h' + (sa.repereHeures ? ' (repère : ' + esc(sa.repereHeures) + ' h)' : '') + '.' +
            (sa.soirsTard ? ' ' + sa.soirsTard + ' soir' + (sa.soirsTard > 1 ? 's' : '') + ' après 22 h 30.' : '') + '</p>' +
        '</div>';
    } else if (id === 'relation') {
      const rl = v.relation;
      body =
        '<div class="card">' +
          '<button class="accordion-btn" type="button" data-action="toggle-relation"><span>Notes (' + rl.notes.length + ')</span><span>' + (state.relationOpen ? '▾' : '▸') + '</span></button>' +
          (state.relationOpen
            ? '<div class="accordion-body"><p class="legende-conseils">' + [['cle', 'Clé'], ['avant', 'Avant de parler'], ['dire', 'À dire'], ['eviter', 'À éviter'], ['empathie', 'Empathie'], ['quotidien', 'Quotidien'], ['piste', 'Piste']].map((x) => '<span class="relation-note-leg" data-type="' + x[0] + '">' + x[1] + '</span>').join('') + '</p>' + (rl.notes.length ? groupesConseils(rl.notes).map((n) => (n.tete ? '<p class="tete-conseils" data-type="' + n.tete + '">' + esc(n.libelle) + ' (' + n.nb + ')</p>' : '') +
                '<div class="relation-note" data-type="' + esc(typeConseil(n.statut)) + '"><p class="item-meta" style="margin:0;">' +
                  (n.statut ? '<span class="type-conseil">' + esc(n.statut) + '</span> ' : '') + esc(n.voix) + ', ' + esc(formatDateShort(n.date)) + '</p>' +
                '<p style="margin:4px 0;">' + esc(n.texte) + '</p>' +
                (n.reformulation ? '<p class="sub-note" style="margin:0;">' + esc(n.reformulation) + '</p>' : '') + '</div>'
              ).join('') : vide('Aucune note.')) + '</div>'
            : '') +
        '</div>' +
        '<p class="sub-note">Deux voix séparées, gardées sans trancher. Ce que dit ' + esc(rl.nom) + ' n\'est écrit qu\'avec son accord, après relecture.</p>';
    }
    return subHeader(item.titre) + renderDemoBanner() + body;
  }

  /* ---- 6. PARAMÈTRES & CONNEXION ---- */
  function renderParametresSection() {
    const cfg = Api.loadConfig();
    const reg = state.dash.reglages || {};
    const themes = [
      { id: 'foret', label: 'Forêt' },
      { id: 'lac', label: 'Lac' },
      { id: 'terre', label: 'Terre' },
      { id: 'ardoise', label: 'Ardoise' }
    ];

    return (
      '<header class="topbar"><div class="topbar-row">' +
        '<button class="btn-back" type="button" data-tab="moi">‹ Moi</button>' +
        '<h2 class="topbar-title">Paramètres</h2>' +
        '<span style="width:42px;"></span>' +
      '</div></header>' +

      '<div class="card">' +
        '<h3 style="margin:0 0 10px;">Apparence</h3>' +
        '<p class="card-label">Couleur</p>' +
        '<div class="chips">' +
          themes.map((t) =>
            '<button type="button" class="chip ' + ((({ sauge: 'foret', ocean: 'lac', sable: 'terre', lavande: 'ardoise' })[reg.theme] || reg.theme || 'foret') === t.id ? 'active' : '') + '" data-set-theme="' + t.id + '">' + t.label + '</button>'
          ).join('') +
        '</div>' +
        '<p class="card-label" style="margin-top:12px;">Taille du texte</p>' +
        '<div class="chips">' +
          '<button type="button" class="chip ' + ((reg.taille_texte || 'normal') === 'normal' ? 'active' : '') + '" data-set-text="normal">Normal</button>' +
          '<button type="button" class="chip ' + (reg.taille_texte === 'grand' ? 'active' : '') + '" data-set-text="grand">Plus grand</button>' +
        '</div>' +
        '<p class="card-label" style="margin-top:12px;">Nuit plus profonde le soir (dès ' + esc(state.vie.moment.heureRoutine) + ')</p>' +
        '<div class="chips">' +
          '<button type="button" class="chip ' + ((reg.theme_soir || 'auto') !== 'non' ? 'active' : '') + '" data-set-soir="auto">Automatique</button>' +
          '<button type="button" class="chip ' + (reg.theme_soir === 'non' ? 'active' : '') + '" data-set-soir="non">Jamais</button>' +
        '</div>' +
      '</div>' +

      '<div class="card">' +
        '<h3 style="margin:0 0 8px;">Assistant (Claude et Gemini)</h3>' +
        '<p class="sub-note" style="margin:0 0 10px;">Les deux peuvent lire et actualiser le même Google Sheet. Choisis celui que le bouton micro ouvre en premier.</p>' +
        '<div class="chips">' +
          [['claude', 'Claude'], ['gemini', 'Gemini'], ['choix', 'Me demander']].map((a) =>
            '<button type="button" class="chip ' + (assistantDefaut() === a[0] ? 'active' : '') + '" data-set-assistant="' + a[0] + '">' + a[1] + '</button>'
          ).join('') +
        '</div>' +
        '<div class="field" style="margin-top:12px;">' +
          '<label for="cfg-gemini">Lien Gemini (ou lien de ton Gem dédié)</label>' +
          '<input id="cfg-gemini" type="url" placeholder="https://gemini.google.com/app" value="' + esc(reg.lien_gemini || '') + '">' +
        '</div>' +
        '<div class="modal-actions"><button type="button" class="btn-secondary btn-small" id="btn-save-gemini">Enregistrer le lien Gemini</button></div>' +
      '</div>' +

      (function () {
        const eb = Api.etatBase();
        const live = Api.isLive();
        const nbAtt = Api.enAttente ? Api.enAttente() : 0;
        let etat;
        if (!live) etat = 'Pas connecté : l\'app montre la démo fictive.';
        else if (eb.erreur && !eb.pret) etat = 'Pas joint : ' + eb.erreur;
        else if (!eb.pret) etat = 'Chargement de tes données...';
        else etat = 'Connecté : ' + eb.onglets + ' onglets lus dans ton Google Sheet.';
        return '<div class="card">' +
          '<h3 style="margin:0 0 8px;">Tes données</h3>' +
          '<p class="sub-note" style="margin:0 0 12px;">Elles sont dans ton Google Sheet « Mon plein potentiel – données », lues et écrites par ton script Google (ainsi que par Claude ou Gemini).</p>' +
          '<p style="margin:0 0 12px;">' + esc(etat) + '</p>' +
          (nbAtt ? '<p class="sub-note" style="margin:0 0 12px;color:var(--warn);">' + nbAtt + ' changement' + (nbAtt > 1 ? 's' : '') + ' en attente hors-ligne (synchronisés automatiquement au retour du réseau).</p>' : '') +
          '<p class="sub-note" style="margin:0 0 12px;">Version de l\'app : ' + VERSION_APP + (state.agendaSync ? ' · Agenda : ' + esc(state.agendaSync) : '') + '</p>' +
          (function () {
            const ec = Api.etatCommun ? Api.etatCommun() : null;
            if (!ec) return '';
            const quand = ec.maj ? new Date(ec.maj).toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit' }) : '';
            return '<p class="sub-note" style="margin:0 0 6px;">Partagé avec ' + esc(reg.nom_partenaire || 'ton partenaire') + ' par le Google Sheet « Commun » : Alimentation, Finances commun, Relation et Centre.</p>' +
              '<p style="margin:0 0 12px;">' + esc(ec.erreur || (ec.actif ? 'Commun à jour' + (quand ? ' (lu à ' + quand + ')' : '') + '.' : 'Commun pas encore relié (voir id_sheet_commun dans Réglages).')) + '</p>';
          })() +
          '<div class="modal-actions">' +
            (live ? '<button type="button" class="btn-secondary" id="btn-go-demo">Voir la démo</button>'
                  : ((cfg.url && cfg.token) ? '<button type="button" class="btn-primary" id="btn-go-live">Revenir à mes données</button>' : '') +
                    '<button type="button" class="btn-secondary" id="btn-reset-demo">Réinitialiser démo</button>') +
          '</div>' +
        '</div>';
      })() +

      '<div class="card">' +
        '<h3 style="margin:0 0 8px;">Connexion au script Google</h3>' +
        '<p class="sub-note" style="margin:0 0 12px;">Le plus simple : ouvre le lien magique (menu Mon plein potentiel du Sheet). Sinon, colle les deux infos ici.</p>' +
        '<div class="field">' +
          '<label for="cfg-url">Adresse du script (finit par /exec)</label>' +
          '<input id="cfg-url" type="url" placeholder="https://script.google.com/macros/s/.../exec" value="' + esc(cfg.url || '') + '">' +
        '</div>' +
        '<div class="field">' +
          '<label for="cfg-token">Clé secrète</label>' +
          '<input id="cfg-token" type="password" placeholder="Clé secrète" value="' + esc(cfg.token || '') + '">' +
        '</div>' +
        '<div class="modal-actions"><button type="button" class="btn-primary" id="btn-connect">Tester et connecter</button></div>' +
        '<p class="sub-note" style="margin:12px 0 0;">Ne partage jamais le lien magique ni une capture de cette carte : la clé y figure.</p>' +
      '</div>'
    );
  }

  /* ========================================================================
   * MODALES D'ÉDITION (BUDGET & FIXES)
   * ====================================================================== */
  function openModal(html) {
    document.getElementById('modal-card').innerHTML = html;
    document.getElementById('modal-backdrop').classList.remove('hidden');
    document.body.classList.add('modal-ouverte');
    document.getElementById('modal-backdrop').scrollTop = 0;
  }

  function closeModal() {
    document.getElementById('modal-backdrop').classList.add('hidden');
    document.body.classList.remove('modal-ouverte');
  }

  function openDetteModal() {
    openModal(
      '<h3 style="margin:0 0 10px;">Ajouter une dette</h3>' +
      '<div class="field"><label for="mod-dt-sens">Sens</label>' +
        '<select id="mod-dt-sens"><option value="Je dois">Je dois</option><option value="On me doit">On me doit</option></select></div>' +
      '<div class="field"><label for="mod-dt-pers">Personne</label><input id="mod-dt-pers" type="text" maxlength="80" placeholder="Ex. Marc"></div>' +
      '<div class="field"><label for="mod-dt-mont">Montant ($)</label><input id="mod-dt-mont" type="number" inputmode="decimal" min="0" step="0.01" placeholder="Ex. 40"></div>' +
      '<div class="field"><label for="mod-dt-note">Note (facultatif)</label><input id="mod-dt-note" type="text" maxlength="500" placeholder="Ex. souper de vendredi"></div>' +
      '<div class="modal-actions">' +
        '<button type="button" class="btn-primary" id="mod-dt-save">Enregistrer</button>' +
        '<button type="button" class="btn-ghost" id="mod-close">Annuler</button>' +
      '</div>'
    );
    document.getElementById('mod-close').onclick = closeModal;
    document.getElementById('mod-dt-save').onclick = () => {
      const personne = document.getElementById('mod-dt-pers').value.trim();
      const montant = parseFloat(String(document.getElementById('mod-dt-mont').value).replace(',', '.'));
      if (!personne) { showToast('Indique la personne'); return; }
      if (!(montant > 0)) { showToast('Indique un montant'); return; }
      const payload = { personne: personne, sens: document.getElementById('mod-dt-sens').value, montant: montant, note: document.getElementById('mod-dt-note').value.trim() };
      closeModal();
      runMutation('addDette', payload, 'Dette ajoutée');
    };
  }

  async function openPassage(citationId) {
    const c = (state.vie.spiritualite.citations || []).find((x) => x.id === citationId);
    if (!c) return;
    openModal('<h3 style="margin:0 0 6px;">' + esc(c.livre) + '</h3><p class="muted" style="margin:0 0 10px;">' + esc(c.chapitre) + '</p><p class="muted">Ouverture du livre…</p>');
    let r;
    try { r = await Api.fetchPassage(citationId); } catch (e) { r = { ok: false, error: 'Connexion impossible.' }; }
    if (document.getElementById('modal-backdrop').classList.contains('hidden')) return;
    const corps = r && r.ok && r.paragraphes
      ? '<div class="lecteur" id="lecteur">' + r.paragraphes.map((p, i) =>
          '<p' + (i === r.indexCitation ? ' class="passage-cite" id="passage-cite"' : '') + '>' + esc(p) + '</p>').join('') + '</div>'
      : '<blockquote class="citation">« ' + esc(c.texte) + ' »</blockquote><p class="muted">' + esc((r && r.error) || 'Livre non disponible.') + '</p>';
    openModal(
      '<h3 style="margin:0 0 4px;">' + esc(c.livre) + '</h3><p class="muted" style="margin:0 0 10px;">' + esc(c.chapitre) + '</p>' + corps +
      '<div class="modal-actions"><button type="button" class="btn-ghost" id="mod-close">Fermer</button></div>'
    );
    document.getElementById('mod-close').onclick = closeModal;
    const cible = document.getElementById('passage-cite');
    const lecteur = document.getElementById('lecteur');
    if (cible && lecteur) lecteur.scrollTop = Math.max(0, cible.offsetTop - lecteur.offsetTop - 40);
  }

  function openBudgetModal(categorie) {
    const item = state.dash.budgets.find((b) => b.categorie === categorie);
    if (!item) return;
    openModal(
      '<h3 style="margin:0 0 10px;">' + ICO_DE(item.icone) + ' Budget ' + esc(item.categorie) + '</h3>' +
      '<div class="field">' +
        '<label for="mod-bud-val">Montant par mois ($)</label>' +
        '<input id="mod-bud-val" type="number" inputmode="decimal" min="0" step="1" value="' + (item.budget !== null ? item.budget : '') + '" placeholder="Ex. 350">' +
      '</div>' +
      '<div class="modal-actions">' +
        '<button type="button" class="btn-primary" id="mod-bud-save">Enregistrer</button>' +
        '<button type="button" class="btn-secondary" id="mod-bud-none">Pas de budget</button>' +
        '<button type="button" class="btn-ghost" id="mod-close">Annuler</button>' +
      '</div>'
    );

    document.getElementById('mod-close').onclick = closeModal;
    document.getElementById('mod-bud-save').onclick = async () => {
      const val = document.getElementById('mod-bud-val').value;
      closeModal();
      await runMutation('setBudget', { categorie: item.categorie, montant: val === '' ? '' : Number(val) }, 'Budget mis à jour');
    };
    document.getElementById('mod-bud-none').onclick = async () => {
      closeModal();
      await runMutation('setBudget', { categorie: item.categorie, montant: '' }, 'Budget retiré');
    };
  }

  function openFixeModal(idOrNom) {
    const item = state.dash.fixes.find((f) => f.id === idOrNom || f.nom === idOrNom);
    if (!item) return;
    openModal(
      '<h3 style="margin:0 0 10px;">' + esc(item.nom) + '</h3>' +
      '<div class="field">' +
        '<label for="mod-fix-val">Montant avant taxes ($)</label>' +
        '<input id="mod-fix-val" type="number" inputmode="decimal" min="0" step="0.01" value="' + item.montantHT + '">' +
      '</div>' +
      '<div class="field">' +
        '<label for="mod-fix-tax">Taxes (Québec)</label>' +
        '<select id="mod-fix-tax">' +
          '<option value="0" ' + (item.tauxTaxe === 0 ? 'selected' : '') + '>Sans taxes (0 %)</option>' +
          '<option value="9" ' + (item.tauxTaxe === 9 ? 'selected' : '') + '>Assurance (9 %)</option>' +
          '<option value="14.975" ' + (Math.abs(item.tauxTaxe - 14.975) < 0.01 ? 'selected' : '') + '>TPS + TVQ (14,975 %)</option>' +
        '</select>' +
      '</div>' +
      '<div class="modal-actions">' +
        '<button type="button" class="btn-primary" id="mod-fix-save">Enregistrer</button>' +
        '<button type="button" class="btn-ghost" id="mod-close">Annuler</button>' +
      '</div>'
    );

    document.getElementById('mod-close').onclick = closeModal;
    document.getElementById('mod-fix-save').onclick = async () => {
      const val = Number(document.getElementById('mod-fix-val').value);
      const taux = Number(document.getElementById('mod-fix-tax').value);
      closeModal();
      await runMutation('setFixe', { id: item.id, nom: item.nom, montant: val, tauxTaxe: taux }, 'Dépense fixe mise à jour');
    };
  }

  /* ---- Google Agenda ---- */
  const ENTETES_AGENDA = ['ID', 'Date', 'Heure', 'Titre', 'Statut', 'Notes', 'Domaine', 'Fin', 'Calendrier'];
  function calendrierDe(domaine) {
    const c = F.sheetToObjects((state.raw && state.raw['Calendriers']) || []).find((x) => String(x['Domaine']) === domaine);
    const id = c ? String(c['ID calendrier'] || '').trim() : '';
    return !id || id === 'principal' ? 'primary' : id;
  }
  const VERSION_APP = 24;
  let agendaLocalAEcrire = false;
  const ajoutsRecents = {}; // ID → moment où l'app l'a ajouté (gardé visible le temps que Google le montre)
  /* Met l'événement tout de suite dans l'agenda affiché, sans attendre Google (rien n'est écrit ici). */
  function poserLocalement(id, e, calId, ancienId) {
    const lignes = ((state.raw && state.raw['Agenda']) || [ENTETES_AGENDA]).map((r) => r.slice());
    const ent = lignes[0] || ENTETES_AGENDA;
    const iId = ent.indexOf('ID');
    const vals = { 'ID': id, 'Date': e.date, 'Heure': e.heure || '', 'Titre': e.titre, 'Statut': 'À faire', 'Notes': e.notes || '', 'Domaine': e.domaine || '', 'Fin': e.fin || '', 'Calendrier': calId };
    const ligne = ent.map((k) => (vals[k] !== undefined ? vals[k] : ''));
    const pos = lignes.findIndex((r, i) => i > 0 && String(r[iId]) === String(ancienId || id));
    if (pos > 0) {
      const ancien = lignes[pos];
      lignes[pos] = ent.map((k, j) => (vals[k] !== undefined && k !== 'Statut' ? vals[k] : ancien[j]));
    } else lignes.push(ligne);
    ajoutsRecents[id] = Date.now();
    agendaLocalAEcrire = true; // l'onglet Agenda du Sheet sera réécrit à la prochaine synchro
    setData(Object.assign({}, state.raw, { 'Agenda': lignes }));
  }
  function hhmm(dt) { const m = /T(\d{2}:\d{2})/.exec(String(dt || '')); return m ? m[1] : ''; }
  /* StayFree : l'app lit le dernier export déposé dans le dossier Drive « Données téléphone »
     et met à jour l'onglet Écrans (une ligne par jour). Relu au plus toutes les 3 heures, ou quand le fichier change. */
  const DOSSIER_ECRANS = ''; // le script Google lit le dossier indiqué dans Réglages (dossier_ecrans)
  let ecransEnCours = false;
  async function syncEcrans(force) {
    if (ecransEnCours || !Api.isLive() || !window.StayFree || !Api.outil) return;
    ecransEnCours = true;
    try {
      const dossier = String((state.dash && state.dash.reglages && state.dash.reglages.dossier_ecrans) || DOSSIER_ECRANS).trim();
      const ref = Api.dbDoc('cache/stayfree');
      let deja = null;
      try { const sn = ref && await ref.get(); deja = sn && sn.exists ? sn.data() : null; } catch (_) {}
      if (!force && deja && Date.now() - Number(deja.verifie || 0) < 3 * 3600000) return;
      const res = await Api.outil('Google Drive', 'search_files', {
        query: "'" + dossier.replace(/'/g, '') + "' in ancestors and trashed = false and (mimeType contains 'csv' or mimeType contains 'text' or mimeType contains 'spreadsheet' or mimeType contains 'excel')",
        orderBy: 'modifiedTime desc', pageSize: 5, excludeContentSnippets: true
      });
      const f = ((res && res.files) || [])[0];
      if (!f) { if (ref) await ref.set(Object.assign({}, deja || {}, { verifie: Date.now(), etat: 'aucun fichier' })); return; }
      if (!force && deja && deja.id === f.id && deja.modif === f.modifiedTime) { await ref.set(Object.assign({}, deja, { verifie: Date.now() })); return; }
      const contenu = await Api.outil('Google Drive', 'read_file_content', { fileId: f.id });
      const jours = window.StayFree.lire((contenu && (contenu.fileContent || contenu.content || contenu.text)) || '');
      if (!jours.length) {
        if (ref) await ref.set({ id: f.id, modif: f.modifiedTime, verifie: Date.now(), etat: 'format non reconnu', titre: String(f.title || '') });
        return;
      }
      const entetes = ['Date', 'Minutes', 'Déverrouillages', 'Applis principales', 'Dernière utilisation', 'Source'];
      const anciennes = ((state.raw && state.raw['Écrans']) || []).slice(1);
      const h0 = ((state.raw && state.raw['Écrans']) || [entetes])[0];
      const parDate = {};
      anciennes.forEach((r) => { const o = {}; h0.forEach((k, i) => { o[k] = r[i]; }); parDate[String(o['Date'] || '').slice(0, 10)] = o; });
      jours.forEach((j) => {
        const o = parDate[j.date] || {};
        parDate[j.date] = { 'Date': j.date, 'Minutes': j.minutes, 'Déverrouillages': j.deverrouillages !== null ? j.deverrouillages : (o['Déverrouillages'] || ''),
          'Applis principales': j.applis || o['Applis principales'] || '', 'Dernière utilisation': o['Dernière utilisation'] || '', 'Source': 'StayFree' };
      });
      const lignes = [entetes].concat(Object.keys(parDate).filter(Boolean).sort().map((d) => entetes.map((k) => parDate[d][k] !== undefined ? parDate[d][k] : '')));
      await Api.mutate('remplacerOnglet', { onglet: 'Écrans', lignes: lignes });
      if (ref) await ref.set({ id: f.id, modif: f.modifiedTime, verifie: Date.now(), etat: jours.length + ' jours lus', titre: String(f.title || '') });
      if (force) showToast('✓ Temps d\'écran mis à jour (' + jours.length + ' jours)');
    } catch (e) {
      try { console.warn('[MPP StayFree]', e); } catch (_) {}
      if (force) showToast('Le fichier StayFree n\'a pas pu être lu.');
    } finally { ecransEnCours = false; }
  }

  async function syncAgenda(silencieux) {
    if (!Api.isLive() || !state.raw) return;
    const n = state.dash.now;
    const debut = F.isoOf(new Date(n.getFullYear(), n.getMonth(), n.getDate() - 30)) + 'T00:00:00';
    const fin = F.isoOf(new Date(n.getFullYear(), n.getMonth(), n.getDate() + 120)) + 'T00:00:00';
    const cals = {};
    F.sheetToObjects(state.raw['Calendriers'] || []).forEach((c) => {
      const dom = String(c['Domaine'] || '').trim(), id = String(c['ID calendrier'] || '').trim();
      if (dom && id) cals[id === 'principal' ? 'primary' : id] = cals[id === 'principal' ? 'primary' : id] || dom;
    });
    if (!cals.primary) cals.primary = 'Personnel';
    state.agendaSync = 'Synchronisation avec Google Agenda…';
    if (!silencieux) render();
    try {
      const anciens = {};
      F.sheetToObjects(state.raw['Agenda'] || []).forEach((a) => { anciens[String(a['ID'])] = a; });
      const lignes = [ENTETES_AGENDA];
      const vus = {};
      // Tous les calendriers lus en un seul appel Apps Script (avec repli automatique si l'ancien script est encore déployé).
      const ids = Object.keys(cals);
      const tous = Api.listerTousEvenements
        ? await Api.listerTousEvenements(ids, debut, fin)
        : null;
      const lus = ids.map((calId) => (tous && tous[calId]) || { ok: false, error: 'erreur' });
      const rates = ids.filter((_, i) => !lus[i].ok);
      if (rates.length === ids.length) throw (lus[0].err || new Error(lus[0].error || 'Google Agenda indisponible'));
      // Un calendrier pas lu : on garde ses événements tels qu'ils étaient, pour ne rien effacer par erreur.
      Object.keys(anciens).forEach((id) => {
        const a = anciens[id];
        if (rates.indexOf(String(a['Calendrier'] || 'primary')) !== -1) { vus[id] = true; lignes.push(ENTETES_AGENDA.map((k) => a[k] !== undefined ? a[k] : '')); }
      });
      ids.forEach((calId, i) => {
        if (!lus[i].ok) return;
        lus[i].evs.forEach((ev) => {
          if (!ev || !ev.id || ev.status === 'cancelled') return;
          if (ev.eventType === 'birthday' || /^joyeux anniversaire/i.test(String(ev.summary || ''))) return; // ta fête (profil Google) n'a pas sa place ici
          const id = 'GA-' + ev.id;
          if (vus[id]) return; vus[id] = true;
          const desc = String(ev.description || '').replace(/<[^>]+>/g, ' ');
          const tag = /\[Domaine\s*:\s*([^\]]+)\]/i.exec(desc);
          const date = ev.start && (ev.start.date || String(ev.start.dateTime || '').slice(0, 10));
          const ancien = anciens[id] || {};
          lignes.push([id, date || '', ev.start && ev.start.dateTime ? hhmm(ev.start.dateTime) : '', String(ev.summary || '(sans titre)'),
            ancien['Statut'] || 'À faire', desc.replace(/\[Domaine\s*:[^\]]*\]\s*/i, '').trim(),
            tag ? tag[1].trim() : cals[calId], ev.end && ev.end.dateTime ? hhmm(ev.end.dateTime) : '', calId]);
        });
      });
      // Un événement que l'app vient d'ajouter ou qu'un assistant a écrit dans le Sheet (sans GA-) reste visible jusqu'à son export.
      Object.keys(anciens).forEach((id) => {
        const a = anciens[id];
        const attenteExport = !/^GA-/.test(id) && !/^NOUVEAU-/.test(id);
        if (!vus[id] && (attenteExport || (ajoutsRecents[id] && Date.now() - ajoutsRecents[id] < 300000))) {
          vus[id] = true;
          lignes.push(ENTETES_AGENDA.map((k) => a[k] !== undefined ? a[k] : ''));
        }
      });
      // On garde l'archive des événements plus anciens que la fenêtre lue.
      Object.keys(anciens).forEach((id) => {
        const a = anciens[id];
        if (!vus[id] && String(a['Date'] || '') < debut.slice(0, 10)) lignes.push(ENTETES_AGENDA.map((k) => a[k] !== undefined ? a[k] : ''));
      });
      const avant = JSON.stringify(state.raw['Agenda'] || []);
      if (agendaLocalAEcrire || JSON.stringify(lignes) !== avant) {
        agendaLocalAEcrire = false;
        const data = await Api.mutate('remplacerOnglet', { onglet: 'Agenda', lignes: lignes });
        setData(data);
      }
      state.agendaSync = rates.length ? 'Un calendrier (' + rates.map((c) => cals[c]).join(', ') + ') n\'a pas répondu ; ses événements restent comme avant.' : '';
    } catch (e) {
      state.agendaSync = 'Google Agenda pas joint (' + ((e && (e.code || e.message)) || 'erreur') + ').';
    }
    render();
  }
  async function actualiser() {
    if (state.actualisationEnCours) return;
    state.actualisationEnCours = true;
    render();
    showToast('Actualisation…');
    // Le bouton ne reste jamais jaune plus de 45 s : au-delà, la suite continue en arrière-plan.
    let fini = false;
    const garde = setTimeout(() => {
      if (fini) return;
      fini = true;
      state.actualisationEnCours = false;
      render();
      showToast('Le script Google est lent : la lecture continue en arrière-plan. Version ' + VERSION_APP + '.', 'err');
    }, 45000);
    try {
      horaireMeteoA = 0;
      completerMeteoMoments();
      // chargerCommun relit déjà toutes les données (une seule lecture au lieu de deux).
      if (Api.chargerCommun) await Api.chargerCommun();
      else if (Api.isLive()) { try { await Api.fetchLiveData(Api.loadConfig(), true); } catch (_) {} }
      const eb = Api.etatBase ? Api.etatBase() : null;
      const ec = Api.etatCommun ? Api.etatCommun() : null;
      if (!(eb && eb.erreur)) await syncAgenda(true); // données pas jointes : inutile d'attendre aussi l'agenda
      if (fini) return;
      if (eb && eb.erreur) showToast('Actualisation incomplète : ' + eb.erreur, 'err');
      else if (ec && ec.erreur) showToast('Sheet Commun pas lu : ' + ec.erreur, 'err');
      else if (state.agendaSync) showToast(state.agendaSync, 'err');
      else showToast('✓ Données actualisées (version ' + VERSION_APP + ')');
    } catch (e) {
      if (!fini) showToast('Actualisation impossible : ' + ((e && e.message) || 'erreur'), 'err');
    } finally {
      clearTimeout(garde);
      if (!fini) { fini = true; state.actualisationEnCours = false; render(); }
    }
  }

  function champsEvenement(ev) {
    const doms = state.vie.calendriers.map((c) => c.domaine).filter((x) => x !== 'Centre');
    if (doms.indexOf(ev.domaine) === -1 && ev.domaine) doms.push(ev.domaine);
    return '<div class="field"><label for="ev-titre">Titre</label><input id="ev-titre" type="text" maxlength="200" value="' + esc(ev.titre || '') + '"></div>' +
      '<div class="field"><label for="ev-date">Date</label><input id="ev-date" type="date" value="' + esc(ev.date || '') + '"></div>' +
      '<div class="field" style="display:flex;gap:8px;"><div style="flex:1;"><label for="ev-debut">Début</label><input id="ev-debut" type="time" value="' + esc(ev.heure || '') + '"></div>' +
        '<div style="flex:1;"><label for="ev-fin">Fin</label><input id="ev-fin" type="time" value="' + esc(ev.fin || '') + '"></div></div>' +
      '<p class="sub-note" style="margin:-4px 0 8px;">Sans heure : toute la journée.</p>' +
      '<div class="field"><label for="ev-dom">Agenda</label><select id="ev-dom">' + doms.map((x) => '<option' + (x === ev.domaine ? ' selected' : '') + '>' + esc(x) + '</option>').join('') + '</select></div>' +
      '<div class="field"><label for="ev-notes">Notes</label><input id="ev-notes" type="text" maxlength="1000" value="' + esc(ev.notes || '') + '"></div>';
  }
  function lireChampsEvenement() {
    const v = (id) => document.getElementById(id).value.trim();
    return { titre: v('ev-titre'), date: v('ev-date'), heure: v('ev-debut'), fin: v('ev-fin'), domaine: v('ev-dom'), notes: v('ev-notes') };
  }
  function versGoogle(e) {
    const ajout = (iso) => { const p = iso.split('-').map(Number); return F.isoOf(new Date(p[0], p[1] - 1, p[2] + 1)); };
    let debut, fin, allDay = false;
    if (e.heure) {
      debut = e.date + 'T' + e.heure + ':00';
      let f = e.fin;
      if (!f || f <= e.heure) { const h = Number(e.heure.slice(0, 2)) + 1; f = (h > 23 ? '23:59' : String(h).padStart(2, '0') + e.heure.slice(2)); }
      fin = e.date + 'T' + f + ':00';
    } else { allDay = true; debut = e.date + 'T00:00:00'; fin = ajout(e.date) + 'T00:00:00'; }
    return { summary: e.titre, startTime: debut, endTime: fin, allDay: allDay,
      description: '[Domaine: ' + e.domaine + ']' + (e.notes ? '\n' + e.notes : ''), notificationLevel: 'NONE' };
  }
  function openEvenementModal(ev) {
    const nouveau = !ev.id;
    openModal('<h3 style="margin:0 0 10px;">' + (nouveau ? 'Ajouter un événement' : 'Modifier l\'événement') + '</h3>' + champsEvenement(ev) +
      '<div class="modal-actions"><button type="button" class="btn-primary" id="ev-save">Enregistrer</button><button type="button" class="btn-ghost" id="mod-close">Annuler</button></div>');
    document.getElementById('mod-close').onclick = closeModal;
    document.getElementById('ev-save').onclick = async () => {
      const e = lireChampsEvenement();
      if (!e.titre || !e.date) { showToast('Indique au moins un titre et une date'); return; }
      closeModal();
      // L'événement apparaît tout de suite ; Google Agenda est mis à jour en arrière-plan.
      const tmp = nouveau ? 'NOUVEAU-' + Date.now() : ev.id;
      const g = versGoogle(e);
      g.calendarId = nouveau ? calendrierDe(e.domaine) : (ev.calendrier || 'primary');
      const agendaAvant = state.raw && state.raw['Agenda'];
      poserLocalement(tmp, e, g.calendarId, ev.id);
      showToast('Enregistrement dans Google Agenda…');
      let note = '';
      try {
        let r;
        if (nouveau) {
          try { r = await Api.creerEvenement(g); }
          catch (err) {
            // Calendrier commun en lecture seule pour ton compte : l'événement va dans ton agenda, marqué au bon domaine.
            if (g.calendarId === 'primary' || !/forbidden|permission|droit|writer|403|not ?found|introuvable/i.test(String((err && err.message) || ''))) throw err;
            g.calendarId = 'primary';
            r = await Api.creerEvenement(g);
            note = ' (dans ton agenda, le calendrier ' + e.domaine + ' n\'accepte pas l\'ajout)';
          }
          const vrai = r && r.result && r.result.id ? 'GA-' + r.result.id : tmp;
          delete ajoutsRecents[tmp];
          poserLocalement(vrai, e, g.calendarId, tmp);
        } else {
          g.eventId = String(ev.id).replace(/^GA-/, '');
          await Api.modifierEvenement(g);
        }
        showToast('✓ Enregistré dans Google Agenda' + note);
        syncAgenda(true); // relecture en arrière-plan, sans faire attendre
      } catch (err) {
        delete ajoutsRecents[tmp];
        if (agendaAvant) setData(Object.assign({}, state.raw, { 'Agenda': agendaAvant })); // on retire ce qui n'a pas été enregistré
        showToast('Pas enregistré dans Google Agenda : ' + ((err && (err.message || err.code)) || 'erreur'), 'err');
        syncAgenda(true); // remet l'agenda comme Google le voit
      }
    };
  }
  function openCentreModal(c) {
    openModal('<h3 style="margin:0 0 10px;">' + (c ? 'Modifier l\'activité du centre' : 'Ajouter une activité au centre') + '</h3>' +
      '<div class="field"><label for="ce-titre">Activité</label><input id="ce-titre" type="text" maxlength="200" value="' + esc(c ? c.titre : '') + '"></div>' +
      '<div class="field"><label for="ce-date">Date</label><input id="ce-date" type="date" value="' + esc(c ? c.date : '') + '"></div>' +
      '<div class="field" style="display:flex;gap:8px;"><div style="flex:1;"><label for="ce-debut">Début</label><input id="ce-debut" type="time" value="' + esc(c ? c.heure : '') + '"></div>' +
        '<div style="flex:1;"><label for="ce-fin">Fin</label><input id="ce-fin" type="time" value="' + esc(c ? c.fin : '') + '"></div></div>' +
      '<div class="field"><label for="ce-notes">Notes</label><input id="ce-notes" type="text" maxlength="500" value="' + esc(c ? c.notesBrutes || '' : '') + '"></div>' +
      '<div class="modal-actions"><button type="button" class="btn-primary" id="ce-save">Enregistrer</button><button type="button" class="btn-ghost" id="mod-close">Annuler</button></div>');
    document.getElementById('mod-close').onclick = closeModal;
    document.getElementById('ce-save').onclick = () => {
      const v = (id) => document.getElementById(id).value.trim();
      const vals = { 'Activité': v('ce-titre'), 'Date': v('ce-date'), 'Début': v('ce-debut'), 'Fin': v('ce-fin'), 'Notes': v('ce-notes') };
      if (!vals['Activité'] || !vals['Date']) { showToast('Indique l\'activité et la date'); return; }
      closeModal();
      if (c) runMutation('majLigne', { onglet: 'Centre', id: c.id, valeurs: vals }, 'Activité modifiée');
      else runMutation('ajouterLigne', { onglet: 'Centre', valeurs: Object.assign({ 'ID': 'CE-' + Date.now() }, vals) }, 'Activité ajoutée');
    };
  }

  /* ---- Prochaine action : ajouter, modifier, enlever ---- */
  function openActionModal(kind, id) {
    let texte = '', detail = '';
    if (kind === 'action') { const a = state.dash.actionsAFaire.find((x) => x.id === id); if (a) { texte = a.texte; detail = a.detail || ''; } }
    else if (kind === 'demarche') { const m = state.vie.demarches.toutes.find((x) => x.id === id); if (m) { texte = m.titre; detail = m.quoi || ''; } }
    openModal('<h3 style="margin:0 0 10px;">' + (id ? 'Modifier l\'action' : 'Ajouter une action') + '</h3>' +
      '<div class="field"><label for="ac-texte">Action</label><input id="ac-texte" type="text" maxlength="200" value="' + esc(texte) + '"></div>' +
      '<div class="field"><label for="ac-detail">Détail (facultatif)</label><input id="ac-detail" type="text" maxlength="500" value="' + esc(detail) + '"></div>' +
      (id ? '' : '<label class="sub-note" style="display:flex;gap:8px;align-items:center;margin:0 0 10px;"><input id="ac-premier" type="checkbox" checked> La mettre en premier</label>') +
      '<div class="modal-actions"><button type="button" class="btn-primary" id="ac-save">Enregistrer</button><button type="button" class="btn-ghost" id="mod-close">Annuler</button></div>');
    document.getElementById('mod-close').onclick = closeModal;
    document.getElementById('ac-save').onclick = () => {
      const t = document.getElementById('ac-texte').value.trim(), dt = document.getElementById('ac-detail').value.trim();
      if (!t) { showToast('Écris l\'action'); return; }
      closeModal();
      if (!id) {
        const ordres = F.sheetToObjects(state.raw['Actions'] || []).map((a) => Number(a['Ordre']) || 0);
        const premier = document.getElementById('ac-premier') ? document.getElementById('ac-premier').checked : true;
        const ordre = ordres.length ? (premier ? Math.min.apply(null, ordres) - 1 : Math.max.apply(null, ordres) + 1) : 1;
        runMutation('ajouterLigne', { onglet: 'Actions', entetes: ['ID', 'Ordre', 'Action', 'Détail', 'Domaine', 'Statut'],
          valeurs: { 'ID': 'AC-' + Date.now(), 'Ordre': ordre, 'Action': t, 'Détail': dt, 'Domaine': '', 'Statut': 'À faire' } }, 'Action ajoutée');
      } else if (kind === 'action') runMutation('majLigne', { onglet: 'Actions', id: id, valeurs: { 'Action': t, 'Détail': dt } }, 'Action modifiée');
      else runMutation('majLigne', { onglet: 'Démarches', id: id, valeurs: { 'Titre': t, 'Quoi faire': dt } }, 'Démarche modifiée');
    };
  }

  function openObjectifModal() {
    openModal('<h3 style="margin:0 0 10px;">Ajouter un objectif</h3>' +
      '<div class="field"><label for="ob-type">Type</label><select id="ob-type"><option>Quotidien</option><option>Global</option></select></div>' +
      '<div class="field"><label for="ob-texte">Objectif</label><input id="ob-texte" type="text" maxlength="200" placeholder="Ex. 10 minutes de méditation"></div>' +
      '<div class="modal-actions"><button type="button" class="btn-primary" id="ob-save">Enregistrer</button><button type="button" class="btn-ghost" id="mod-close">Annuler</button></div>');
    document.getElementById('mod-close').onclick = closeModal;
    document.getElementById('ob-save').onclick = () => {
      const t = document.getElementById('ob-texte').value.trim();
      if (!t) { showToast('Écris l\'objectif'); return; }
      closeModal();
      runMutation('ajouterLigne', { onglet: 'Objectifs spirituels', entetes: ['ID', 'Type', 'Objectif', 'Créé le', 'Fait le', 'Statut'],
        valeurs: { 'ID': 'OS-' + Date.now(), 'Type': document.getElementById('ob-type') ? document.getElementById('ob-type').value : 'Quotidien', 'Objectif': t, 'Créé le': F.isoOf(state.dash.now), 'Fait le': '', 'Statut': 'Actif' } }, 'Objectif ajouté');
    };
  }

  async function runMutation(action, payload, okMsg) {
    let enFile = false;
    try {
      const updated = await Api.mutate(action, payload, {
        onLocal: (localData) => {
          setData(localData);
          if (Api.isLive()) showToast('Enregistrement…');
        },
        onRollback: (ancienData) => {
          setData(ancienData);
        },
        onQueued: () => {
          enFile = true;
        }
      });
      setData(updated);
      if (enFile) showToast('Hors-ligne : gardé localement, sera synchronisé au retour du réseau.');
      else showToast('✓ Enregistré : ' + okMsg.charAt(0).toLowerCase() + okMsg.slice(1));
    } catch (err) {
      showToast('Pas enregistré. ' + (err.message || 'Réessaie dans un instant.'), 'err');
    }
  }

  /* ========================================================================
   * LIAISON DES ÉVÉNEMENTS
   * ====================================================================== */
  function bindEvents() {
    document.querySelectorAll('[data-tab]').forEach((el) => {
      el.onclick = () => {
        const target = el.getAttribute('data-tab');
        if (target === state.section && !(target === 'moi' && state.moiTab)) { window.scrollTo(0, 0); return; }
        navigate(target, null, true);
      };
    });
    document.querySelectorAll('[data-btab]').forEach((el) => {
      el.onclick = () => navigate('finances', el.getAttribute('data-btab'), false);
    });
    document.querySelectorAll('[data-action="toggle-autres"]').forEach((el) => {
      el.onclick = () => { state.autresActionsOpen = !state.autresActionsOpen; render(); };
    });
    document.querySelectorAll('[data-action-done]').forEach((el) => {
      el.onclick = () => {
        const id = el.getAttribute('data-action-done');
        const estDemarche = el.getAttribute('data-kind') === 'demarche';
        faitAvecDelai(el, () => {
          if (estDemarche) runMutation('setDemarche', { id: id, etat: 'Fait' }, 'Noté. Prochaine action affichée.');
          else runMutation('setAction', { id: id, statut: 'Fait' }, 'Noté. Prochaine action affichée.');
        });
      };
    });
    document.querySelectorAll('[data-action="actualiser"]').forEach((el) => { el.onclick = () => actualiser(); });
    document.querySelectorAll('[data-action="ajouter-action"]').forEach((el) => { el.onclick = () => openActionModal('', ''); });
    document.querySelectorAll('[data-action-edit]').forEach((el) => {
      el.onclick = () => openActionModal(el.getAttribute('data-kind'), el.getAttribute('data-action-edit'));
    });
    document.querySelectorAll('[data-action-enlever]').forEach((el) => {
      el.onclick = () => {
        const id = el.getAttribute('data-action-enlever');
        const estDemarche = el.getAttribute('data-kind') === 'demarche';
        faitAvecDelai(el, () => {
          if (estDemarche) runMutation('majLigne', { onglet: 'Démarches', id: id, valeurs: { 'État': 'Retirée' } }, 'Enlevée de la liste');
          else runMutation('majLigne', { onglet: 'Actions', id: id, valeurs: { 'Statut': 'Retirée' } }, 'Enlevée de la liste');
        }, 'Enlevée');
      };
    });
    document.querySelectorAll('[data-action="ajouter-evenement"]').forEach((el) => {
      el.onclick = () => {
        const f = state.agendaDomaine;
        if (f === 'Centre') { openCentreModal(null); return; }
        openEvenementModal({ domaine: f === 'tout' || f === 'Spiritualité' && false ? 'Personnel' : f, date: F.isoOf(state.dash.now) });
      };
    });
    document.querySelectorAll('[data-ev-edit]').forEach((el) => {
      el.addEventListener('click', (e) => {
        if (e.defaultPrevented || e.target.closest('button')) return;
        const a = state.dash.agenda.find((x) => x.id === el.getAttribute('data-ev-edit'));
        if (!a) return;
        if (!/^GA-/.test(a.id)) { showToast('Cet événement ne vient pas de Google Agenda.'); return; }
        openEvenementModal(a);
      });
    });
    document.querySelectorAll('[data-centre-edit]').forEach((el) => {
      el.addEventListener('click', (e) => {
        if (e.defaultPrevented || e.target.closest('button')) return;
        const c = ((state.vie.spiritualite && state.vie.spiritualite.centre) || []).find((x) => x.id === el.getAttribute('data-centre-edit'));
        if (c) openCentreModal({ id: c.id, titre: c.titre, date: c.date, heure: c.debut, fin: c.fin, notesBrutes: c.notes });
      });
    });
    document.querySelectorAll('[data-action="charger-photos"]').forEach((el) => { el.onclick = () => chargerToutesPhotos(); });
    document.querySelectorAll('[data-action="ajouter-objectif"]').forEach((el) => { el.onclick = () => openObjectifModal(); });
    document.querySelectorAll('[data-obj]').forEach((el) => {
      el.onclick = () => {
        const id = el.getAttribute('data-obj'), quot = el.getAttribute('data-obj-type') === 'Quotidien', fait = el.getAttribute('aria-pressed') === 'true';
        const vals = quot ? { 'Fait le': fait ? '' : F.isoOf(state.dash.now) } : { 'Statut': fait ? 'Actif' : 'Atteint', 'Fait le': fait ? '' : F.isoOf(state.dash.now) };
        runMutation('majLigne', { onglet: 'Objectifs spirituels', id: id, valeurs: vals }, fait ? 'Case décochée' : 'Noté');
      };
    });
    document.querySelectorAll('[data-obj-retirer]').forEach((el) => {
      el.onclick = () => runMutation('majLigne', { onglet: 'Objectifs spirituels', id: el.getAttribute('data-obj-retirer'), valeurs: { 'Statut': 'Retiré' } }, 'Objectif enlevé');
    });
    document.querySelectorAll('[data-moi]').forEach((el) => {
      el.onclick = () => navigate('moi', el.getAttribute('data-moi'), true);
    });
    document.querySelectorAll('[data-bilan-jour]').forEach((el) => {
      el.onclick = () => { const j = el.getAttribute('data-bilan-jour'); state.bilanJour = state.bilanJour === j ? '' : j; render(); };
    });
    document.querySelectorAll('[data-bilan-mois]').forEach((el) => {
      el.onclick = () => {
        const base = state.bilanMois || F.isoOf(state.dash.now).slice(0, 7);
        const d = new Date(Number(base.slice(0, 4)), Number(base.slice(5, 7)) - 1 + Number(el.getAttribute('data-bilan-mois')), 1);
        state.bilanMois = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
        state.bilanJour = '';
        render();
      };
    });
    document.querySelectorAll('[data-agenda-dom]').forEach((el) => {
      el.onclick = () => { state.agendaDomaine = el.getAttribute('data-agenda-dom'); render(); };
    });
    document.querySelectorAll('[data-spi-tab]').forEach((el) => {
      el.onclick = () => { const t = el.getAttribute('data-spi-tab'); if (t !== (state.spiTab || 'pratique')) { memoriserVue(); state.spiTab = t; render(); } };
    });
    meditationMod().lier(state.raw, (nom) => { state.medOuverte = state.medOuverte === nom ? '' : nom; render(); });
    document.querySelectorAll('[data-voeu-cat]').forEach((el) => {
      el.onclick = () => { const c = el.getAttribute('data-voeu-cat'); state.voeuOuvert = state.voeuOuvert === c ? '' : c; render(); };
    });
    document.querySelectorAll('[data-dem-filtre]').forEach((el) => {
      el.onclick = () => { state.demarchesFiltre = el.getAttribute('data-dem-filtre'); render(); };
    });
    document.querySelectorAll('[data-demarche]').forEach((el) => {
      el.onclick = (e) => {
        if (e.target.closest('button, a, [data-glisser]')) return;
        const id = el.getAttribute('data-demarche');
        state.demarcheOuverte = state.demarcheOuverte === id ? '' : id;
        render();
      };
    });
    document.querySelectorAll('[data-action="docs-finance"]').forEach((el) => { el.onclick = () => ouvrirDocsFinance(); });
    document.querySelectorAll('[data-action="ajouter-demarche"]').forEach((el) => {
      el.onclick = () => openDemarcheModal('', el.getAttribute('data-categorie'));
    });
    document.querySelectorAll('[data-demarche-modif]').forEach((el) => {
      el.onclick = () => openDemarcheModal(el.getAttribute('data-demarche-modif'));
    });
    lierGlisser();
    document.querySelectorAll('[data-demarche-etat]').forEach((el) => {
      el.onclick = () => {
        const etat = el.getAttribute('data-demarche-etat');
        const payload = { id: el.getAttribute('data-id'), etat: etat };
        if (etat === 'En attente') {
          const n = state.dash.now;
          payload.relancer = F.isoOf(new Date(n.getFullYear(), n.getMonth(), n.getDate() + 7));
        }
        const go = () => runMutation('setDemarche', payload, etat === 'Fait' ? 'Noté' : (etat === 'En attente' ? 'En attente, elle reviendra dans 7 jours' : 'Remise à faire'));
        if (etat === 'Fait') faitAvecDelai(el, go); else go();
      };
    });
    document.querySelectorAll('[data-dette]').forEach((el) => {
      el.onclick = () => {
        const etat = el.getAttribute('data-dette-etat');
        runMutation('setDette', { id: el.getAttribute('data-dette'), etat: etat }, etat === 'Payé' ? 'Noté comme payé' : 'Remis à payer');
      };
    });
    document.querySelectorAll('[data-repas]').forEach((el) => {
      el.onclick = () => { memoriserVue(); state.repasOuvert = el.getAttribute('data-repas'); window.scrollTo(0, 0); render(); };
    });
    if (state.section === 'moi' && state.moiTab === 'alimentation') cuisineMod().lier();
    document.querySelectorAll('[data-action="ouvrir-assistant"]').forEach((el) => {
      el.onclick = () => ouvrirAssistant('choix');
    });
    document.querySelectorAll('[data-bilan-assistant]').forEach((el) => {
      el.onclick = () => lancerAssistant(el.getAttribute('data-bilan-assistant'), texteBilanDuSoir());
    });
    document.querySelectorAll('[data-set-assistant]').forEach((el) => {
      el.onclick = () => runMutation('setReglage', { cle: 'assistant_defaut', valeur: el.getAttribute('data-set-assistant') }, 'Assistant enregistré');
    });
    const btnSaveGemini = document.getElementById('btn-save-gemini');
    if (btnSaveGemini) {
      btnSaveGemini.onclick = () => {
        const val = (document.getElementById('cfg-gemini') || {}).value.trim();
        if (val && !/^https:\/\//i.test(val)) { showToast('Le lien doit commencer par https://', 'err'); return; }
        runMutation('setReglage', { cle: 'lien_gemini', valeur: val }, 'Lien Gemini enregistré');
      };
    }
    document.querySelectorAll('[data-epicerie]').forEach((el) => {
      el.onclick = () => {
        const id = el.getAttribute('data-epicerie');
        runMutation('toggleEpicerie', { id: id, coche: el.getAttribute('aria-pressed') !== 'true' }, 'Liste mise à jour');
      };
    });
    [['toggle-attente', 'showAttente'], ['toggle-faites', 'showFaites'], ['toggle-relation', 'relationOpen']].forEach((pair) => {
      document.querySelectorAll('[data-action="' + pair[0] + '"]').forEach((el) => {
        el.onclick = () => { state[pair[1]] = !state[pair[1]]; render(); };
      });
    });
    document.querySelectorAll('[data-set-soir]').forEach((el) => {
      el.onclick = () => runMutation('setReglage', { cle: 'theme_soir', valeur: el.getAttribute('data-set-soir') }, 'Réglage enregistré');
    });
    document.querySelectorAll('[data-intent]').forEach((el) => {
      el.onclick = () => {
        const id = el.getAttribute('data-intent');
        const val = el.getAttribute('data-intent-val');
        const item = state.dash.intentions.find((i) => i.id === id);
        const next = item && item.faite === val ? '' : val;
        runMutation('setIntention', { id: id, faite: next }, next ? 'Noté' : 'Case décochée');
      };
    });
    document.querySelectorAll('[data-action="open-settings"]').forEach((el) => {
      el.onclick = () => navigate('parametres', null, true);
    });
    document.querySelectorAll('[data-action="toggle-coussin"]').forEach((el) => {
      el.onclick = () => { state.coussinOpen = !state.coussinOpen; render(); };
    });
    document.querySelectorAll('[data-action="toggle-done"]').forEach((el) => {
      el.onclick = () => { state.agendaShowDone = !state.agendaShowDone; render(); };
    });
    document.querySelectorAll('[data-toggle-exp]').forEach((el) => {
      el.onclick = () => {
        const k = el.getAttribute('data-toggle-exp');
        state.expandedIds[k] = !state.expandedIds[k];
        render();
      };
    });
    document.querySelectorAll('[data-longpress]').forEach((el) => {
      let minuterie = null, declenche = false;
      const annuler = () => { if (minuterie) { clearTimeout(minuterie); minuterie = null; } };
      el.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button')) return;
        declenche = false;
        minuterie = setTimeout(() => {
          minuterie = null; declenche = true;
          if (navigator.vibrate) navigator.vibrate(15);
          const id = el.getAttribute('data-longpress');
          const dedans = el.getAttribute('data-vg') === '1';
          const titre = (el.querySelector('.item-title') || {}).textContent || '';
          openModal(
            '<h3 style="margin:0 0 8px;">' + esc(titre) + '</h3>' +
            '<p class="muted" style="margin:0 0 12px;">' + (dedans ? 'Cet événement est dans la vue générale.' : 'Cet événement n\'est pas dans la vue générale.') + '</p>' +
            '<div class="modal-actions">' +
              '<button type="button" class="btn-primary" id="mod-vg">' + (dedans ? 'Retirer de la vue générale' : 'Ajouter à la vue générale') + '</button>' +
              '<button type="button" class="btn-ghost" id="mod-close">Annuler</button>' +
            '</div>'
          );
          document.getElementById('mod-close').onclick = closeModal;
          document.getElementById('mod-vg').onclick = () => {
            closeModal();
            runMutation('setVueGenerale', { id: id, montrer: !dedans }, dedans ? 'Retiré de la vue générale' : 'Ajouté à la vue générale');
          };
        }, 550);
      });
      ['pointerup', 'pointerleave', 'pointercancel', 'pointermove'].forEach((t) => el.addEventListener(t, (e) => {
        if (t === 'pointermove' && Math.abs(e.movementX) + Math.abs(e.movementY) < 4) return;
        annuler();
      }));
      el.addEventListener('contextmenu', (e) => e.preventDefault());
      el.addEventListener('click', (e) => { if (declenche) { e.stopPropagation(); e.preventDefault(); declenche = false; } }, true);
    });
    document.querySelectorAll('[data-citation]').forEach((el) => {
      el.onclick = () => openPassage(el.getAttribute('data-citation'));
    });
    document.querySelectorAll('[data-meteo-lien]').forEach((el) => {
      el.onclick = () => { const a = document.createElement('a'); a.href = el.getAttribute('data-meteo-lien'); a.target = '_blank'; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); };
    });
    const centreBtn = document.getElementById('centre-tout');
    if (centreBtn) centreBtn.onclick = () => { state.centreTout = !state.centreTout; render(); };
    document.querySelectorAll('[data-ouvrir-action]').forEach((el) => {
      el.onclick = () => { const k = el.getAttribute('data-ouvrir-action'); state.actionOuverte = state.actionOuverte === k ? '' : k; render(); };
    });
    const relireSF = document.getElementById('relire-stayfree');
    if (relireSF) relireSF.onclick = () => { showToast('Lecture de l\'export StayFree...'); syncEcrans(true).then(() => render()); };
    const addDetteBtn = document.getElementById('add-dette-btn');
    if (addDetteBtn) addDetteBtn.onclick = openDetteModal;
    document.querySelectorAll('[data-edit-budget]').forEach((el) => {
      el.onclick = () => openBudgetModal(el.getAttribute('data-edit-budget'));
    });
    document.querySelectorAll('[data-edit-fixe]').forEach((el) => {
      el.onclick = () => openFixeModal(el.getAttribute('data-edit-fixe'));
    });
    document.querySelectorAll('[data-hperiod]').forEach((el) => {
      el.onclick = () => { state.histPeriod = el.getAttribute('data-hperiod'); render(); };
    });
    document.querySelectorAll('[data-hgroup]').forEach((el) => {
      el.onclick = () => { state.histGroup = el.getAttribute('data-hgroup'); render(); };
    });
    const hf = document.getElementById('hist-from');
    const ht = document.getElementById('hist-to');
    if (hf) hf.onchange = () => { state.histFrom = hf.value; render(); };
    if (ht) ht.onchange = () => { state.histTo = ht.value; render(); };

    document.querySelectorAll('[data-toggle-agenda]').forEach((el) => {
      el.onclick = () => {
        const key = el.getAttribute('data-toggle-agenda');
        const next = el.getAttribute('data-next');
        const item = state.dash.agenda.find((a) => a.id === key || a.titre === key);
        if (item) runMutation('toggleAgenda', { id: item.id, titre: item.titre, statut: next }, next === 'Fait' ? 'Marqué comme fait' : 'Remis à faire');
      };
    });

    document.querySelectorAll('[data-set-theme]').forEach((el) => {
      el.onclick = () => runMutation('setReglage', { cle: 'theme', valeur: el.getAttribute('data-set-theme') }, 'Couleur enregistrée');
    });
    document.querySelectorAll('[data-set-text]').forEach((el) => {
      el.onclick = () => runMutation('setReglage', { cle: 'taille_texte', valeur: el.getAttribute('data-set-text') }, 'Taille du texte enregistrée');
    });

    const btnConnect = document.getElementById('btn-connect');
    if (btnConnect) {
      btnConnect.onclick = async () => {
        const url = document.getElementById('cfg-url').value.trim();
        const token = document.getElementById('cfg-token').value.trim();
        if (!url || !token) { showToast('Entre l\'adresse et la clé secrète.'); return; }
        try {
          showToast('Test de connexion...');
          await Api.testConnection({ mode: 'live', url: url, token: token });
          Api.saveConfig({ mode: 'live', url: url, token: token });
          try { localStorage.removeItem('mpp_cache_v1'); } catch (_) {}
          showToast('✓ Connecté à ton Google Sheet');
          await refreshData(false);
          navigate('aujourdhui', null, false);
        } catch (err) {
          showToast('Échec : ' + (err.message || 'vérifie l\'adresse et la clé'));
        }
      };
    }
    const btnGoLive = document.getElementById('btn-go-live');
    if (btnGoLive) {
      btnGoLive.onclick = async () => {
        Api.saveConfig(Object.assign({}, Api.loadConfig(), { mode: 'live' }));
        await refreshData(false);
        navigate('aujourdhui', null, false);
      };
    }

    const btnGoDemo = document.getElementById('btn-go-demo');
    if (btnGoDemo) {
      btnGoDemo.onclick = () => {
        const cfg = Api.loadConfig();
        Api.saveConfig(Object.assign({}, cfg, { mode: 'demo' }));
        showToast('Retour en mode démo');
        refreshData(false);
        navigate('aujourdhui', null, false);
      };
    }

    const btnResetDemo = document.getElementById('btn-reset-demo');
    if (btnResetDemo) {
      btnResetDemo.onclick = () => {
        Api.resetDemoData();
        showToast('Données démo réinitialisées');
        refreshData(false);
      };
    }
  }

  document.getElementById('modal-backdrop').addEventListener('click', (e) => {
    if (e.target.id === 'modal-backdrop') closeModal();
  });

  /* ========================================================================
   * DÉMARRAGE
   * ====================================================================== */
  if (!window.MPP_ARTEFACT && 'serviceWorker' in navigator) {
    // Mise à jour automatique : quand une nouvelle version prend le relais, on recharge une fois.
    const avaitControleur = !!navigator.serviceWorker.controller;
    let recharge = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!avaitControleur || recharge) return;
      recharge = true;
      window.location.reload();
    });
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then((reg) => {
        // Vérifie s'il y a une nouvelle version chaque fois qu'on revient dans l'app.
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') reg.update().catch(() => {});
        });
      }).catch(() => {});
    });
  }

  const configuredViaLink = Api.consumeSetupParam();
  if (configuredViaLink) {
    showToast('✓ Connexion configurée automatiquement !');
  }

  // Remplace l'état initial sans empiler (bouton Retour quitte proprement depuis Aujourd'hui)
  window.history.replaceState({ section: 'aujourdhui', budgetTab: 'apercu', moiTab: '', base: true }, '', '#aujourdhui');
  pileVues.length = 0;
  poserGarde();
  gardePosee = false; // la première garde n'a pas de geste : on en repose une au premier toucher
  refreshData(false);
  // Synchronisations périodiques / retour en ligne : redessine avec les données fraîches.
  Api.surChangement(() => {
    refreshData(true);
    if (state.section === 'parametres' || state.moiTab === 'parametres') render();
  });
})();
