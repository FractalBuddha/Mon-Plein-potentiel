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
    imageUrl: null,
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
    photos: {}
  };
  const V = window.Vie;

  const TABS = [
    { id: 'aujourdhui', icon: '☀️', label: 'Aujourd\'hui' },
    { id: 'agenda', icon: '📅', label: 'Agenda' },
    { id: 'finances', icon: '💰', label: 'Finances' },
    { id: 'demarches', icon: '✅', label: 'Démarches' },
    { id: 'moi', icon: '🌱', label: 'Moi' }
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

  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.add('hidden'), 2800);
  }

  /**
   * « C'est fait » avec un petit délai annulable : rien n'est enregistré
   * avant la fin du délai, et « Annuler » remet tout comme avant.
   */
  function faitAvecDelai(bouton, action) {
    const DELAI = 4000;
    if (faitAvecDelai._en) { clearTimeout(faitAvecDelai._en.t); faitAvecDelai._en.run(); }
    if (bouton) { bouton.disabled = true; bouton.textContent = '✓ Fait'; }
    let bar = document.getElementById('undo-bar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'undo-bar';
      bar.className = 'undo-bar';
      document.body.appendChild(bar);
    }
    bar.innerHTML = '<span>Marqué comme fait</span><button type="button">Annuler</button>';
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
    const theme = (reg && reg.theme) || 'sauge';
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
    fetch('https://api.open-meteo.com/v1/forecast?latitude=' + lat.toFixed(4) + '&longitude=' + lon.toFixed(4) +
      '&current=temperature_2m,apparent_temperature,weather_code' +
      '&hourly=temperature_2m,precipitation_probability,weather_code' +
      '&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=America%2FToronto&forecast_days=3')
      .then((r) => r.json())
      .then((j) => {
        horaireMeteoEnCours = false;
        if (!j || !j.hourly || !j.hourly.time) return;
        horaireMeteo = j.hourly; meteoJours = j.daily || null; horaireMeteoA = Date.now();
        meteoActuelle = j.current && typeof j.current.temperature_2m === 'number' ? j.current : null;
        if (appliquerMoments()) render();
      })
      .catch(() => { horaireMeteoEnCours = false; });
  }

  /* ========================================================================
   * ROUTAGE & BOUTON RETOUR ANDROID
   * ====================================================================== */
  function navigate(section, sub, push) {
    state.section = section || 'aujourdhui';
    if (state.section === 'finances' && sub) state.budgetTab = sub;
    if (state.section === 'moi') { state.moiTab = sub || ''; state.repasOuvert = ''; }
    const hash = '#' + state.section +
      (state.section === 'finances' ? '/' + state.budgetTab : '') +
      (state.section === 'moi' && state.moiTab ? '/' + state.moiTab : '');
    const st = { section: state.section, budgetTab: state.budgetTab, moiTab: state.moiTab };
    if (push) {
      window.history.pushState(st, '', hash);
    } else {
      window.history.replaceState(st, '', hash);
    }
    window.scrollTo(0, 0);
    render();
  }

  window.addEventListener('popstate', function (e) {
    if (e.state && e.state.section) {
      state.section = e.state.section;
      if (e.state.budgetTab) state.budgetTab = e.state.budgetTab;
      state.moiTab = e.state.moiTab || '';
    } else {
      state.section = 'aujourdhui';
    }
    render();
  });

  /* ========================================================================
   * CHARGEMENT INITIAL & SYNCHRO
   * ====================================================================== */
  async function refreshData(silent) {
    const cfg = Api.loadConfig();
    if (!Api.isLive(cfg)) {
      setData(Api.getDemoData());
      const img = await Api.fetchImage();
      state.imageUrl = img.dataUrl;
      render();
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
      Api.fetchImage().then((img) => {
        if (img && img.dataUrl) {
          state.imageUrl = img.dataUrl;
          render();
        }
      });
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

  /** Petite icône discrète qui ouvre le projet Claude (« Parler à Claude »). */
  function talkIcon() {
    const reg = state.dash.reglages || {};
    // Ouvre simplement l'application Claude (sur le téléphone, le lien ouvre l'app installée).
    const lien = reg.lien_claude && reg.lien_claude.indexOf('/projects') === -1 ? reg.lien_claude : 'https://claude.ai/new';
    const href = lien;
    return '<a class="btn-icon btn-talk-icon" href="' + esc(href) + '" target="_blank" rel="noopener" ' +
      'aria-label="Parler à Claude" title="Parler à Claude">' +
      '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
        '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/>' +
      '</svg></a>';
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
        '<span>✨ Mode démo · données fictives</span>' +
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
    const toutes = d.actionsAFaire.map((a) => ({ kind: 'action', id: a.id, texte: a.texte, detail: a.detail, domaine: a.domaine }))
      .concat(vie.demarches.faisables.map((m) => ({
        kind: 'demarche', id: m.id, texte: m.titre,
        detail: [m.quoi, m.qui ? 'Qui : ' + m.qui + (m.numero ? ', ' + m.numero : '') : '', m.dire ? 'Quoi dire : ' + m.dire : ''].filter(Boolean).join(' '),
        domaine: 'Démarches'
      })));
    const prochaine = toutes[0];
    const autres = toutes.slice(1);

    const head =
      '<div class="home-header">' +
        '<div>' +
          '<h1 class="home-greeting">Bonjour' + (prenom ? ' ' + esc(prenom) : '') + '</h1>' +
          '<p class="home-date">' + esc(formatDateLong(d.now)) + '</p>' +
        '</div>' +
        '<div class="header-icons">' + talkIcon() +
          '<button class="btn-icon" type="button" data-action="open-settings" aria-label="Paramètres">⚙️</button>' +
        '</div>' +
      '</div>';

    const m = vie.meteo.aujourdhui;
    const md = vie.meteo.demain;
    const jourAuj = majuscule(nomJour(F.isoOf(d.now)));
    const maintenant = meteoActuelle
      ? 'maintenant ' + Math.round(meteoActuelle.temperature_2m) + ' °C' +
        (Math.abs(meteoActuelle.apparent_temperature - meteoActuelle.temperature_2m) >= 3 ? ' (ressenti ' + Math.round(meteoActuelle.apparent_temperature) + ')' : '') +
        ', ' + resumeCode(Number(meteoActuelle.weather_code)).toLowerCase()
      : '';
    // Toucher la météo ouvre MétéoMédia (l'application si elle est installée), pour la ville des Réglages.
    const villeMM = String(d.reglages.meteomedia_ville || '').trim().replace(/^\/+|\/+$/g, '');
    const lienMM = (vue) => villeMM && /^[a-z0-9\-\/]+$/i.test(villeMM)
      ? ' data-meteo-lien="https://www.meteomedia.com/fr/ville/ca/' + esc(villeMM) + '/' + vue + '" role="link" tabindex="0" style="cursor:pointer;"' : '';
    const ligneAuj = (m || maintenant)
      ? '<div class="meteo-line"' + lienMM('actuelle') + '>' +
          '<span aria-hidden="true">' + (m ? meteoIcone(m) : '🌤️') + '</span>' +
          '<span><strong>' + esc(jourAuj) + '</strong>' + (maintenant ? ', ' + esc(maintenant) : '') +
            (m ? '<span class="meteo-moments">Aujourd\'hui : ' + esc(m.resume) + (m.max !== '' ? ', max ' + esc(m.max) + ' °C' : '') +
              (m.transport ? ' · <strong>' + esc(m.transport) + '</strong>' + (m.depart ? ', départ ' + esc(formatHeure(m.depart)) : '') : '') + '</span>' : '') +
          '</span>' +
        '</div>'
      : '<div class="meteo-line"><span aria-hidden="true">🌤️</span><span class="muted">Météo pas encore calculée pour aujourd\'hui.</span></div>';
    const ligneDemain = md
      ? '<div class="meteo-line"' + lienMM('horaire') + '>' +
          '<span aria-hidden="true">' + meteoIcone(md) + '</span>' +
          '<span><strong>Demain, ' + esc(nomJour(md.date)) + '</strong> : ' + esc(md.resume) +
            (md.max !== '' ? ', ' + esc(md.min) + ' à ' + esc(md.max) + ' °C' : '') +
            ((md.matin || md.soir) ? '<span class="meteo-moments">' + (md.matin ? 'Matin : ' + esc(md.matin) : '') + (md.matin && md.soir ? '<br>' : '') + (md.soir ? 'Vers 17 h : ' + esc(md.soir) : '') + '</span>' : '') +
          '</span>' +
        '</div>'
      : '';
    const meteo = ligneAuj + ligneDemain;

    const action = prochaine
      ? '<section class="card next-action" aria-label="Prochaine action">' +
          '<p class="card-label">Prochaine action</p>' +
          '<p class="next-action-text">' + esc(prochaine.texte) + '</p>' +
          (prochaine.detail ? '<p class="next-action-detail">' + esc(prochaine.detail) + '</p>' : '') +
          '<div class="next-action-row">' +
            '<button type="button" class="btn-primary" data-action-done="' + esc(prochaine.id) + '" data-kind="' + prochaine.kind + '">C\'est fait</button>' +
            (autres.length
              ? '<button type="button" class="btn-ghost" data-action="toggle-autres">' +
                  (state.autresActionsOpen ? 'Masquer les autres' : 'Voir les autres (' + autres.length + ')') +
                '</button>'
              : '') +
          '</div>' +
          (state.autresActionsOpen && autres.length
            ? '<ul class="autres-actions">' +
                autres.map((a) => '<li>' + esc(a.texte) + (a.domaine ? ' <span class="muted">· ' + esc(a.domaine) + '</span>' : '') + '</li>').join('') +
              '</ul>'
            : '') +
        '</section>'
      : '<section class="card next-action"><p class="card-label">Prochaine action</p>' +
          '<p class="next-action-text">Rien d\'autre pour l\'instant.</p>' +
          '<p class="next-action-detail">Tu peux fermer l\'application et vivre ta journée.</p></section>';

    const intentions = d.intentions.length
      ? '<h3 class="section-title">Intentions du jour</h3>' +
        '<div class="card">' +
          d.intentions.map((it) => {
            const choix = (label, val, txt) =>
              '<button type="button" class="chip intent-chip ' + (it.faite === val ? 'active' : '') + '" ' +
                'data-intent="' + esc(it.id) + '" data-intent-val="' + val + '" aria-pressed="' + (it.faite === val) + '">' +
                (it.faite === val ? '☑ ' : '☐ ') + label + (txt ? ' <span class="intent-sub">' + esc(txt) + '</span>' : '') +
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

    const rappels = [];
    if (vie.commun.rappelCarte) rappels.push(vie.commun.rappelCarte);
    const saillants = (d.agendaAujourdhui.length || rappels.length)
      ? '<h3 class="section-title">Points saillants</h3>' +
        '<div class="card">' +
          d.agendaAujourdhui.map((a) =>
            '<div class="list-item">' +
              '<div class="item-left">' +
                '<span class="item-time">' + esc(formatHeure(a.heure) || '·') + '</span>' +
                '<div class="item-text"><div class="item-title">' + esc(a.titre) + '</div>' +
                  (a.notes ? '<div class="item-meta">' + esc(a.notes) + '</div>' : '') +
                '</div>' +
              '</div>' +
            '</div>'
          ).join('') +
          rappels.map((r) => '<div class="list-item"><div class="item-left"><span class="item-time">·</span><div class="item-text"><div class="item-title" style="font-weight:500;">' + esc(r) + '</div></div></div></div>').join('') +
        '</div>'
      : '';

    const demain = vie.meteo.demain;
    const preparer = vie.moment.preparerDemain && demain
      ? '<h3 class="section-title">Préparer demain, ' + esc(nomJour(demain.date)) + '</h3>' +
        '<div class="card">' +
          '<p style="margin:0 0 6px;"><span aria-hidden="true">' + meteoIcone(demain) + '</span> <strong>' + esc(majuscule(nomJour(demain.date))) + '</strong> : ' + esc(demain.resume) +
            (demain.max !== '' ? ', ' + esc(demain.min) + ' à ' + esc(demain.max) + ' °C' : '') + '.</p>' +
          (demain.transport ? '<p style="margin:0 0 6px;">Transport suggéré : <strong>' + esc(demain.transport) + '</strong>' + (demain.raison ? ' (' + esc(demain.raison) + ')' : '') + (demain.depart ? ', départ ' + esc(formatHeure(demain.depart)) : '') + '.</p>' : '') +
          ((demain.lever || demain.coucher)
            ? '<p style="margin:0;">Coucher conseillé ce soir : <strong>' + esc(formatHeure(demain.coucher)) + '</strong>. Lever : <strong>' + esc(formatHeure(demain.lever)) + '</strong>.</p>'
            : '') +
        '</div>'
      : '';

    const soir = vie.moment.estSoir
      ? '<section class="card soir-card">' +
          '<p class="card-label">Fin de journée</p>' +
          '<p style="margin:0 0 8px;">C\'est l\'heure du bilan du soir, en version légère : cinq à dix minutes avec Sélian.</p>' +
          '<a class="btn-primary btn-small bilan-btn" href="' + esc((state.dash.reglages || {}).lien_claude && (state.dash.reglages || {}).lien_claude.indexOf('/projects') === -1 ? state.dash.reglages.lien_claude : 'https://claude.ai/new') + '" target="_blank" rel="noopener">Ouvrir Claude</a>' +
          '<p class="sub-note" style="margin:6px 0 8px;">Commence par : <strong>Bilan du soir</strong></p>' +
          (d.intentions.length
            ? '<p class="sub-note" style="margin:0 0 8px;">Intentions du jour : ' + d.intentions.map((i) => esc(i.texte) + ' (' + (i.faite ? esc(i.faite) : 'pas cochée') + ')').join(', ') + '.</p>'
            : '') +
          '<p style="margin:0;">Ensuite, on pose le téléphone et on prend un livre. 📖</p>' +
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

    return head + penseeHtml + renderDemoBanner() + meteo + soir + action + intentions + saillants + preparer + chiffre +
      '<p class="sub-note" style="text-align:center;margin-top:18px;">' +
        '<span class="sync-dot ' + (state.syncing ? 'syncing' : '') + '"></span>' +
        (Api.isLive() ? (state.syncing ? 'Synchronisation...' : 'Connecté à ton Google Sheet') : 'Données de démonstration locales') +
      '</p>';
  }

  function meteoIcone(m) {
    const r = String((m && m.resume) || '').toLowerCase();
    if (r.indexOf('neige') !== -1) return '🌨️';
    if (r.indexOf('pluie') !== -1 || r.indexOf('averse') !== -1) return '🌧️';
    if (r.indexOf('nuag') !== -1 || r.indexOf('couvert') !== -1) return '☁️';
    if (r.indexOf('soleil') !== -1 || r.indexOf('dégagé') !== -1) return '☀️';
    return '🌤️';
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

    return (
      '<header class="topbar">' +
        '<div class="topbar-row">' +
          '<h2 class="topbar-title topbar-title-left">Finances</h2>' +
          '<div class="header-icons">' + talkIcon() + '</div>' +
        '</div>' +
        '<div class="subtabs subtabs-scroll">' +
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
          '<span class="item-icon">' + esc(d.icone) + '</span>' +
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
          ? '<div class="pill-note">🔒 ' + esc(F.formatMoney(d.totalPrevusMoisMax, false)) + ' déjà mis de côté pour ce qui est prévu ce mois-ci</div>'
          : '') +
        (d.totalExtrasRecus > 0
          ? '<div class="pill-note">✨ Inclut ' + esc(F.formatMoney(d.totalExtrasRecus, false)) + ' reçus en extra</div>'
          : '') +
      '</div>' +

      (state.vie.bilanFinances
        ? '<div class="card"><p class="card-label">Le point de la semaine</p><p style="margin:0;">' + esc(state.vie.bilanFinances) + '</p></div>'
        : '') +
      renderPayes() +
      (d.doublons.length > 0
        ? '<div class="card alert-card">⚠️ Doublon possible détecté (' + esc(d.doublons[0].a) + ' / ' + esc(d.doublons[0].b) + ' · ' + esc(F.formatMoney(d.doublons[0].montant, true)) + '). Tu peux demander à Claude de vérifier.</div>'
        : '') +

      '<div class="card">' +
        '<div class="list-item">' +
          '<div class="item-left">' +
            '<span class="item-icon">🏦</span>' +
            '<div class="item-text"><div class="item-title">Compte courant</div><div class="item-meta">Dernier solde relevé</div></div>' +
          '</div>' +
          '<div class="item-amount">' + esc(F.formatMoney(d.soldeCourant, false)) + '</div>' +
        '</div>' +
        (d.cartesPerso || []).map((c) =>
          '<div class="list-item"><div class="item-left"><span class="item-icon">💳</span>' +
            '<div class="item-text"><div class="item-title">' + esc(c.nom) + '</div><div class="item-meta">Solde de la carte, à payer' + (c.date ? ' · relevé du ' + esc(formatDateShort(c.date)) : '') + '</div></div></div>' +
            '<div class="item-amount">' + esc(F.formatMoney(c.aPayer, false)) + '</div></div>'
        ).join('') +
      '</div>' +

      (d.aVenir.length > 0
        ? '<h3 class="section-title">🔮 À venir</h3><div class="card">' +
            d.aVenir.map((p) => {
              const isDep = p.type.toLowerCase().indexOf('dépense') !== -1;
              const range = p.min === p.max
                ? F.formatMoney(p.min, false)
                : F.formatMoney(p.min, false) + ' à ' + F.formatMoney(p.max, false) + ' (estimé)';
              return (
                '<div class="list-item">' +
                  '<div class="item-left">' +
                    '<span class="item-icon">' + (isDep ? '📌' : '✨') + '</span>' +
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
              '<span>🛟 Mon coussin de secours</span>' +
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
      '<h3 class="section-title">🤝 Prêts aux amis</h3>' +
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
        ? '<div class="card"><div class="list-item"><div class="item-left"><span class="item-icon">💳</span><div class="item-text"><div class="item-title">' + esc(c.carte.nom) + '</div><div class="item-meta">' +
            (c.carte.echeance ? 'Paiement au plus tard le ' + esc(formatDateShort(c.carte.echeance)) : '') +
            (c.carte.finPeriode ? ' · fin de la période le ' + esc(formatDateShort(c.carte.finPeriode)) : '') +
            (c.carte.notes ? ' · ' + esc(c.carte.notes) : '') +
          '</div></div></div><div class="item-amount">' + esc(F.formatMoney(c.carte.solde, true)) + '</div></div></div>'
        : '') +
      (c.surplus
        ? '<div class="card"><div class="list-item"><div class="item-left"><span class="item-icon">🫙</span><div class="item-text"><div class="item-title">' + esc(c.surplus.nom) + '</div><div class="item-meta">C\'est à vous deux de décider quoi en faire.</div></div></div><div class="item-amount">' + esc(F.formatMoney(c.surplus.solde, false)) + '</div></div></div>'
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
        (c.depensesMois.length ? c.depensesMois.map((x) => renderExpenseRow(Object.assign({ icone: x.source.toLowerCase().indexOf('carte') !== -1 ? '💳' : '🏦' }, x))).join('') : '<p class="muted" style="margin:0;">Aucune dépense commune ce mois-ci.</p>') +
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
      '<p class="sub-note">Tu peux aussi le dire à Claude (« Marc me doit 40 $ pour le souper »).</p>'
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
              '<span><strong>' + esc(b.icone) + ' ' + esc(b.categorie) + '</strong></span>' +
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
                (r.frequence.toLowerCase() !== 'mensuel' ? ' (non compté chaque mois)' : '') +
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
              '<strong>' + esc(byCat[cat].icone) + ' ' + esc(cat) + '</strong>' +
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
    const dansVueGenerale = (a) => (a.id in vueGen ? vueGen[a.id] : !a.centre);
    const items = d.agenda.concat(centreItems).filter((a) => {
      if (filtre === 'tout') return dansVueGenerale(a);
      if (a.centre) return filtre === 'Centre' || filtre === 'Spiritualité';
      return a.domaine === filtre;
    })
      .sort((x, y) => (x.date + (x.heure || '')).localeCompare(y.date + (y.heure || '')));
    const aVenir = items.filter((a) => a.date >= today && a.date <= limite && a.statut.toLowerCase() !== 'fait');
    const plusTard = items.filter((a) => a.date > limite && a.statut.toLowerCase() !== 'fait');
    const faits = items.filter((a) => a.statut.toLowerCase() === 'fait');

    const parJour = {};
    aVenir.forEach((a) => { (parJour[a.date] = parJour[a.date] || []).push(a); });

    function rowHtml(a, isDone) {
      const annule = a.statut.toLowerCase() === 'annulé';
      if (a.centre) {
        return '<div class="list-item agenda-item" data-longpress="' + esc(a.id) + '" data-vg="' + (dansVueGenerale(a) ? '1' : '0') + '" style="--dom:#6E5B9A;"><div class="item-left">' +
          '<span class="item-time">' + esc(formatHeure(a.heure) || '·') + '</span>' +
          '<div class="item-text"><div class="item-title">' + esc(a.titre) + '</div>' +
          '<div class="item-meta"><span class="dom-dot"></span>Centre' + (a.fin ? ', jusqu\'à ' + esc(formatHeure(a.fin)) : '') + (a.notes ? ' · ' + esc(a.notes) : '') + '</div></div></div></div>';
      }
      return (
        '<div class="list-item agenda-item"' + (a.id ? ' data-longpress="' + esc(a.id) + '" data-vg="' + (dansVueGenerale(a) ? '1' : '0') + '"' : '') + ' style="--dom:' + esc(couleurDomaine(a.domaine)) + ';">' +
          '<div class="item-left">' +
            '<span class="item-time">' + esc(formatHeure(a.heure) || '·') + '</span>' +
            '<div class="item-text">' +
              '<div class="item-title' + (annule || isDone ? ' barre' : '') + '">' + esc(a.titre) + (annule ? ' <span class="muted" style="font-weight:500;">(annulé)</span>' : '') + '</div>' +
              '<div class="item-meta"><span class="dom-dot"></span>' + esc(a.domaine || 'Sans domaine') + (a.notes ? ' · ' + esc(a.notes) : '') + '</div>' +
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
    const ORDRE_CAL = ['Personnel', 'Gabriel', 'Travail', 'Spiritualité', 'Centre', 'Finances', 'Sport', 'Alimentation'];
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
      pageHeader('Agenda') +
      renderDemoBanner() +
      chips +
      (jours.length
        ? jours.map((j) =>
            '<h3 class="section-title">' + esc(j === today ? 'Aujourd\'hui' : (V.jourNom(j) + ' ' + formatDateShort(j))) + '</h3>' +
            '<div class="card">' + parJour[j].map((a) => rowHtml(a, false)).join('') + '</div>'
          ).join('')
        : '<div class="card"><p class="muted" style="margin:0;">' + (filtre === 'Gabriel'
            ? 'L\'horaire de travail de Gabriel viendra ici. Dis ses quarts à Claude (« Gabriel travaille lundi de 8 h à 16 h »), ou partage son Google Agenda : son identifiant va dans l\'onglet Calendriers, à la ligne Gabriel.'
            : 'Rien dans les deux prochaines semaines.') + '</p></div>') +
      (plusTard.length
        ? '<h3 class="section-title">Plus tard</h3><div class="card">' + plusTard.map((a) => rowHtml(a, false)).join('') + '</div>'
        : '') +
      (faits.length
        ? '<div class="card"><button class="accordion-btn" type="button" data-action="toggle-done"><span>Faits (' + faits.length + ')</span><span>' + (state.agendaShowDone ? '▾' : '▸') + '</span></button>' +
            (state.agendaShowDone ? '<div class="accordion-body">' + faits.map((a) => rowHtml(a, true)).join('') + '</div>' : '') +
          '</div>'
        : '') +
      '<p class="sub-note">Appui long sur un événement : l\'ajouter à la vue générale ou l\'en retirer.</p>' +
      '<p class="sub-note">Un labo qui bouge ou qui est annulé : dis-le simplement à Claude (« labo de jeudi annulé »). Les rendez-vous ne bougent qu\'avec ton accord.</p>'
    );
  }

  /* ---- 4. DÉMARCHES ---- */
  function renderDemarcheCard(m) {
    const open = state.demarcheOuverte === m.id;
    return (
      '<div class="list-item list-item-clickable demarche" data-demarche="' + esc(m.id) + '">' +
        '<div class="item-text" style="flex:1;">' +
          '<div class="item-title">' + esc(m.titre) + '</div>' +
          '<div class="item-meta">' + esc(m.type) +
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
                    '</div>'
                  : '<button type="button" class="btn-secondary btn-small" data-demarche-etat="À faire" data-id="' + esc(m.id) + '">↩ Remettre à faire</button>') +
              '</div>'
            : '') +
        '</div>' +
      '</div>'
    );
  }

  function renderDemarchesSection() {
    const dm = state.vie.demarches;
    const f = state.demarchesFiltre;
    const keep = (m) => f === 'toutes' || (f === 'financieres' ? m.type.toLowerCase().indexOf('financ') !== -1 : m.type.toLowerCase().indexOf('financ') === -1);
    const faisables = dm.faisables.filter(keep);
    const attente = dm.enAttente.filter(keep);
    const faites = dm.faites.filter(keep);
    return (
      pageHeader('Démarches') +
      renderDemoBanner() +
      '<div class="chips">' +
        [['toutes', 'Toutes'], ['financieres', 'Financières'], ['personnelles', 'Personnelles']].map((c) =>
          '<button type="button" class="chip ' + (f === c[0] ? 'active' : '') + '" data-dem-filtre="' + c[0] + '">' + c[1] + '</button>'
        ).join('') +
      '</div>' +
      '<h3 class="section-title">Faisables maintenant</h3>' +
      '<div class="card">' + (faisables.length ? faisables.map(renderDemarcheCard).join('') : '<p class="muted" style="margin:0;">Rien à faire pour l\'instant.</p>') + '</div>' +
      (attente.length
        ? '<div class="card"><button class="accordion-btn" type="button" data-action="toggle-attente"><span>En attente (' + attente.length + ')</span><span>' + (state.showAttente ? '▾' : '▸') + '</span></button>' +
            (state.showAttente ? '<div class="accordion-body">' + attente.map(renderDemarcheCard).join('') + '</div>' : '') + '</div>'
        : '') +
      (faites.length
        ? '<div class="card"><button class="accordion-btn" type="button" data-action="toggle-faites"><span>Faites (' + faites.length + ')</span><span>' + (state.showFaites ? '▾' : '▸') + '</span></button>' +
            (state.showFaites ? '<div class="accordion-body">' + faites.map(renderDemarcheCard).join('') + '</div>' : '') + '</div>'
        : '') +
      '<p class="sub-note">Une étape en attente ne revient ici qu\'une fois le délai passé.</p>'
    );
  }

  /* ---- 5. MOI ---- */
  const MOI_ITEMS = [
    { id: 'spiritualite', icon: '🪷', titre: 'Spiritualité', sub: 'Méditation, citations exactes, centre' },
    { id: 'sport', icon: '🧗', titre: 'Sport', sub: 'Escalade, exercices au travail, yoga' },
    { id: 'alimentation', icon: '🥕', titre: 'Alimentation', sub: 'Plan de la semaine, épicerie, répertoire' },
    { id: 'journal', icon: '📓', titre: 'Journal des intentions', sub: 'Les intentions et leur suite' },
    { id: 'bilans', icon: '📅', titre: 'Calendrier des bilans', sub: 'Le résumé de chaque bilan du soir' },
    { id: 'sante', icon: '🌙', titre: 'Sommeil et écrans', sub: 'Observations factuelles' },
    { id: 'relation', icon: '🤝', titre: 'Relation', sub: 'Section discrète' }
  ];

  function renderMoiSection() {
    if (state.moiTab) return renderMoiSub(state.moiTab);
    return (
      pageHeader('Moi', '<button class="btn-icon" type="button" data-action="open-settings" aria-label="Paramètres">⚙️</button>') +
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
      '<button type="button" class="btn-secondary" data-action="open-settings" style="width:100%;">⚙️ Paramètres</button>'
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

  /** Charge une photo de repas en arrière-plan, puis redessine. */
  function photoStyle(fileId) {
    const url = state.photos[fileId];
    if (url) return 'background-image:url(\'' + url.replace(/'/g, '%27') + '\');';
    if (state.photos[fileId] === undefined) {
      state.photos[fileId] = null;
      Api.fetchPhoto(fileId).then((u) => { if (u) { state.photos[fileId] = u; render(); } });
    }
    return '';
  }

  function renderFicheRepas(r) {
    return (
      '<header class="topbar"><div class="topbar-row">' +
        '<button class="btn-back" type="button" data-repas="">‹ Alimentation</button>' +
        '<h2 class="topbar-title">Fiche repas</h2>' +
        '<div class="header-icons">' + talkIcon() + '</div>' +
      '</div></header>' +
      renderDemoBanner() +
      (r.photo ? '<div class="fiche-photo" style="' + photoStyle(r.photo) + '"></div>' : '') +
      '<div class="card">' +
        '<h3 style="margin:0 0 4px;">' + esc(r.nom) + '</h3>' +
        (r.description ? '<p class="sub-note" style="margin:0 0 8px;">' + esc(r.description) + '</p>' : '') +
        '<p class="card-label" style="margin-top:12px;">Ingrédients</p>' +
        (r.ingredients.length ? '<ul class="fiche-liste">' + r.ingredients.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>' : vide('Pas encore décrits.')) +
        '<p class="card-label" style="margin-top:12px;">Étapes</p>' +
        (r.etapes.length ? '<ol class="fiche-liste">' + r.etapes.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ol>' : vide('Pas d\'étapes notées (pas toujours nécessaire).')) +
        (r.notes ? '<p class="sub-note" style="margin:10px 0 0;">' + esc(r.notes) + '</p>' : '') +
        '<div class="modal-actions"><button type="button" class="btn-secondary" data-edit-repas="' + esc(r.id) + '">✏️ Modifier la fiche</button></div>' +
      '</div>' +
      (r.aAnalyser ? '<p class="sub-note">Cette photo n\'est pas encore décrite. Claude pourra proposer les ingrédients quand tu le lui demanderas ; tu pourras les corriger ici.</p>' : '')
    );
  }

  function openRepasModal(id) {
    const r = state.vie.alimentation.repas.find((x) => x.id === id);
    if (!r) return;
    openModal(
      '<h3 style="margin:0 0 10px;">Modifier la fiche</h3>' +
      '<div class="field"><label for="rep-nom">Nom</label><input id="rep-nom" type="text" value="' + esc(r.nom) + '"></div>' +
      '<div class="field"><label for="rep-ing">Ingrédients (un par ligne)</label><textarea id="rep-ing" rows="7">' + esc(r.ingredients.join('\n')) + '</textarea></div>' +
      '<div class="field"><label for="rep-eta">Étapes (une par ligne, facultatif)</label><textarea id="rep-eta" rows="6">' + esc(r.etapes.join('\n')) + '</textarea></div>' +
      '<div class="field"><label for="rep-not">Notes</label><textarea id="rep-not" rows="2">' + esc(r.notes) + '</textarea></div>' +
      '<div class="modal-actions">' +
        '<button type="button" class="btn-primary" id="rep-save">Enregistrer</button>' +
        '<button type="button" class="btn-ghost" id="mod-close">Annuler</button>' +
      '</div>'
    );
    document.getElementById('mod-close').onclick = closeModal;
    document.getElementById('rep-save').onclick = async () => {
      const payload = {
        id: r.id,
        nom: document.getElementById('rep-nom').value.trim() || r.nom,
        ingredients: document.getElementById('rep-ing').value.trim(),
        etapes: document.getElementById('rep-eta').value.trim(),
        notes: document.getElementById('rep-not').value.trim()
      };
      closeModal();
      await runMutation('setRepas', payload, 'Fiche enregistrée');
    };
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
      body =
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
      if (fiche) return renderFicheRepas(fiche);
      body =
        '<h3 class="section-title">Plan de la semaine</h3>' +
        '<div class="card">' +
          (al.plan.length ? al.plan.map((p) => '<div class="list-item"><div class="item-text"><div class="item-title" style="font-weight:500;">' + esc(p.jour) + ' : ' + esc(p.repas) + '</div>' + (p.notes ? '<div class="item-meta">' + esc(p.notes) + '</div>' : '') + '</div></div>').join('') : vide('Pas encore de plan pour la semaine.')) +
        '</div>' +
        '<h3 class="section-title">Liste d\'épicerie' + (al.restants ? ' (' + al.restants + ' à prendre)' : '') + '</h3>' +
        (Object.keys(al.magasins).length ? Object.keys(al.magasins).map((mag) =>
          '<div class="card"><p class="card-label">' + esc(mag) + '</p>' +
            Object.keys(al.magasins[mag]).map((rayon) =>
              '<p class="rayon">' + esc(rayon) + '</p>' +
              al.magasins[mag][rayon].map((a) =>
                '<button type="button" class="epicerie-item ' + (a.coche ? 'coche' : '') + '" data-epicerie="' + esc(a.id) + '" aria-pressed="' + a.coche + '">' +
                  (a.coche ? '☑' : '☐') + ' ' + esc(a.article) + (a.nouveaute ? ' <span class="muted">· découverte</span>' : '') +
                '</button>'
              ).join('')
            ).join('') +
          '</div>'
        ).join('') : '<div class="card">' + vide('La liste est vide.') + '</div>') +
        '<h3 class="section-title">Répertoire des repas</h3>' +
        (al.repas.length
          ? '<div class="repas-grid">' + al.repas.map((r) =>
              '<button type="button" class="repas-tile" data-repas="' + esc(r.id) + '">' +
                (r.photo ? '<span class="repas-photo" style="' + photoStyle(r.photo) + '"></span>' : '<span class="repas-photo repas-photo-vide">🍲</span>') +
                '<span class="repas-nom">' + esc(r.nom) + '</span>' +
                (r.aAnalyser ? '<span class="repas-badge">à décrire</span>' : '') +
              '</button>'
            ).join('') + '</div>'
          : '<div class="card">' + vide('Le répertoire se remplit avec chaque repas réussi.') + '</div>') +
        '<p class="sub-note">Aliments entiers en base, canadien et de saison quand c\'est possible. La comparaison des circulaires reste à vérifier.</p>';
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
            ? '<div class="accordion-body">' + (rl.notes.length ? rl.notes.map((n) =>
                '<div class="relation-note"><p class="item-meta" style="margin:0;">' + esc(n.voix) + ', ' + esc(formatDateShort(n.date)) + (n.statut ? ' · ' + esc(n.statut) : '') + '</p>' +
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
      { id: 'sauge', label: '🌿 Sauge' },
      { id: 'lavande', label: '🌸 Lavande' },
      { id: 'sable', label: '🌾 Sable' },
      { id: 'ocean', label: '🌊 Océan' }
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
            '<button type="button" class="chip ' + ((reg.theme || 'sauge') === t.id ? 'active' : '') + '" data-set-theme="' + t.id + '">' + t.label + '</button>'
          ).join('') +
        '</div>' +
        '<p class="card-label" style="margin-top:12px;">Taille du texte</p>' +
        '<div class="chips">' +
          '<button type="button" class="chip ' + ((reg.taille_texte || 'normal') === 'normal' ? 'active' : '') + '" data-set-text="normal">Normal</button>' +
          '<button type="button" class="chip ' + (reg.taille_texte === 'grand' ? 'active' : '') + '" data-set-text="grand">Plus grand</button>' +
        '</div>' +
        '<p class="card-label" style="margin-top:12px;">Thème sombre le soir (dès ' + esc(state.vie.moment.heureRoutine) + ')</p>' +
        '<div class="chips">' +
          '<button type="button" class="chip ' + ((reg.theme_soir || 'auto') !== 'non' ? 'active' : '') + '" data-set-soir="auto">Automatique</button>' +
          '<button type="button" class="chip ' + (reg.theme_soir === 'non' ? 'active' : '') + '" data-set-soir="non">Jamais</button>' +
        '</div>' +
      '</div>' +

      '<div class="card">' +
        '<h3 style="margin:0 0 8px;">Connexion au Google Sheet</h3>' +
        '<p class="sub-note" style="margin:0 0 12px;">À configurer une seule fois lors de l\'installation (fonctionne même avec plusieurs comptes Google sur le téléphone).</p>' +
        '<div class="field">' +
          '<label for="cfg-url">Adresse du script Apps Script (finit par /exec)</label>' +
          '<input id="cfg-url" type="url" placeholder="https://script.google.com/macros/s/.../exec" value="' + esc(cfg.url || '') + '">' +
        '</div>' +
        '<div class="field">' +
          '<label for="cfg-token">Clé secrète (depuis le menu ☀️ Mon plein potentiel du Sheet)</label>' +
          '<input id="cfg-token" type="password" placeholder="Clé secrète" value="' + esc(cfg.token || '') + '">' +
        '</div>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn-primary" id="btn-connect">Tester et connecter</button>' +
          (Api.isLive()
            ? '<button type="button" class="btn-secondary" id="btn-go-demo">Mode démo</button>'
            : '<button type="button" class="btn-secondary" id="btn-reset-demo">Réinitialiser démo</button>') +
        '</div>' +
        '<p class="sub-note" style="margin:12px 0 0;">Ne partage jamais le lien magique ni une capture de cette page : la clé y figure.</p>' +
      '</div>'
    );
  }

  /* ========================================================================
   * MODALES D'ÉDITION (BUDGET & FIXES)
   * ====================================================================== */
  function openModal(html) {
    document.getElementById('modal-card').innerHTML = html;
    document.getElementById('modal-backdrop').classList.remove('hidden');
  }

  function closeModal() {
    document.getElementById('modal-backdrop').classList.add('hidden');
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
      '<h3 style="margin:0 0 10px;">' + esc(item.icone) + ' Budget ' + esc(item.categorie) + '</h3>' +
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
      '<h3 style="margin:0 0 10px;">📌 ' + esc(item.nom) + '</h3>' +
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

  async function runMutation(action, payload, okMsg) {
    try {
      showToast('Enregistrement...');
      const updated = await Api.mutate(action, payload);
      setData(updated);
      showToast('✓ ' + okMsg);
    } catch (err) {
      showToast('Erreur : ' + (err.message || 'impossible d\'enregistrer'));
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
    document.querySelectorAll('[data-dem-filtre]').forEach((el) => {
      el.onclick = () => { state.demarchesFiltre = el.getAttribute('data-dem-filtre'); render(); };
    });
    document.querySelectorAll('[data-demarche]').forEach((el) => {
      el.onclick = (e) => {
        if (e.target.closest('button, a')) return;
        const id = el.getAttribute('data-demarche');
        state.demarcheOuverte = state.demarcheOuverte === id ? '' : id;
        render();
      };
    });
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
      el.onclick = () => { state.repasOuvert = el.getAttribute('data-repas'); window.scrollTo(0, 0); render(); };
    });
    document.querySelectorAll('[data-edit-repas]').forEach((el) => {
      el.onclick = () => openRepasModal(el.getAttribute('data-edit-repas'));
    });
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
      el.onclick = () => { window.open(el.getAttribute('data-meteo-lien'), '_blank', 'noopener'); };
    });
    const centreBtn = document.getElementById('centre-tout');
    if (centreBtn) centreBtn.onclick = () => { state.centreTout = !state.centreTout; render(); };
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
          await Api.testConnection(url, token);
          Api.saveConfig({ mode: 'live', url: url, token: token });
          localStorage.removeItem('mpp_cache_v1');
          showToast('✓ Connecté à ton Google Sheet !');
          await refreshData(false);
          navigate('aujourdhui', null, false);
        } catch (err) {
          showToast('Échec : ' + (err.message || 'vérifie les infos'));
        }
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
  if ('serviceWorker' in navigator) {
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
  window.history.replaceState({ section: 'aujourdhui', budgetTab: 'apercu', moiTab: '' }, '', '#aujourdhui');
  refreshData(false);
})();
