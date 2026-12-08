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
    autresActionsOpen: false
  };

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

  function applyThemeFromReglages(reg) {
    const theme = (reg && reg.theme) || 'sauge';
    const text = (reg && reg.taille_texte) || 'normal';
    document.body.setAttribute('data-theme', theme);
    document.body.setAttribute('data-text', text);
  }

  function setData(raw) {
    state.raw = raw;
    state.dash = F.computeDashboard(raw, new Date());
    applyThemeFromReglages(state.dash.reglages);
    render();
  }

  /* ========================================================================
   * ROUTAGE & BOUTON RETOUR ANDROID
   * ====================================================================== */
  function navigate(section, budgetTab, push) {
    state.section = section || 'aujourdhui';
    if (budgetTab) state.budgetTab = budgetTab;
    const hash = '#' + state.section + (state.section === 'finances' ? '/' + state.budgetTab : '');
    if (push) {
      window.history.pushState({ section: state.section, budgetTab: state.budgetTab }, '', hash);
    } else {
      window.history.replaceState({ section: state.section, budgetTab: state.budgetTab }, '', hash);
    }
    window.scrollTo(0, 0);
    render();
  }

  window.addEventListener('popstate', function (e) {
    if (e.state && e.state.section) {
      state.section = e.state.section;
      if (e.state.budgetTab) state.budgetTab = e.state.budgetTab;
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
    const href = reg.lien_claude || 'https://claude.ai/projects';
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

  /* ---- 1. AUJOURD'HUI ---- */
  function renderAujourdhui() {
    const d = state.dash;
    const prenom = (d.reglages.prenom || '').trim();
    const pensee = d.pensees.length ? d.pensees[0] : null;
    const prochaine = d.actionsAFaire[0];
    const autres = d.actionsAFaire.slice(1);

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

    const meteo =
      '<div class="meteo-line">' +
        '<span aria-hidden="true">🌤️</span>' +
        '<span class="muted">Météo et transport suggéré : à venir (étape 4).</span>' +
      '</div>';

    const action = prochaine
      ? '<section class="card next-action" aria-label="Prochaine action">' +
          '<p class="card-label">Prochaine action</p>' +
          '<p class="next-action-text">' + esc(prochaine.texte) + '</p>' +
          (prochaine.detail ? '<p class="next-action-detail">' + esc(prochaine.detail) + '</p>' : '') +
          '<div class="next-action-row">' +
            '<button type="button" class="btn-primary" data-action-done="' + esc(prochaine.id) + '">C\'est fait</button>' +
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

    const saillants = d.agendaAujourdhui.length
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
        '</div>'
      : '';

    const chiffre =
      '<button class="card money-line" type="button" data-tab="finances">' +
        '<span class="card-label" style="margin:0;">Reste à dépenser librement ce mois-ci</span>' +
        '<span class="money-amount">' + esc(F.formatMoney(d.resteCeMois, false)) + '</span>' +
      '</button>';

    const penseeHtml = pensee
      ? '<div class="thought-banner">' +
          '<div class="thought-banner-label">Pensée du jour</div>' +
          '<p class="thought-banner-text">' + esc(pensee.texte) + '</p>' +
          '<p class="thought-source">— ' + esc(pensee.source || 'Conseil de Sélian') + '</p>' +
        '</div>'
      : '';

    return head + renderDemoBanner() + meteo + action + intentions + saillants + chiffre + penseeHtml +
      '<p class="sub-note" style="text-align:center;margin-top:18px;">' +
        '<span class="sync-dot ' + (state.syncing ? 'syncing' : '') + '"></span>' +
        (Api.isLive() ? (state.syncing ? 'Synchronisation...' : 'Connecté à ton Google Sheet') : 'Données de démonstration locales') +
      '</p>';
  }

  function formatHeure(h) {
    const m = /^(\d{1,2}):(\d{2})/.exec(String(h || ''));
    if (!m) return h || '';
    return Number(m[1]) + ' h' + (m[2] === '00' ? '' : ' ' + m[2]);
  }

  /* ---- 2. SECTION BUDGET ---- */
  function renderBudgetSection() {
    const tabs = [
      { id: 'apercu', label: 'Aperçu' },
      { id: 'budget', label: 'Budget' },
      { id: 'fixes', label: 'Fixes' },
      { id: 'historique', label: 'Historique' }
    ];

    let body = '';
    if (state.budgetTab === 'apercu') body = renderBudgetApercu();
    else if (state.budgetTab === 'budget') body = renderBudgetCategories();
    else if (state.budgetTab === 'fixes') body = renderBudgetFixes();
    else if (state.budgetTab === 'historique') body = renderBudgetHistorique();

    return (
      '<header class="topbar">' +
        '<div class="topbar-row">' +
          '<h2 class="topbar-title topbar-title-left">Finances · le mois</h2>' +
          '<div class="header-icons">' + talkIcon() + '</div>' +
        '</div>' +
        '<div class="subtabs">' +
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

  function renderBudgetCategories() {
    const d = state.dash;
    return (
      '<p class="sub-note" style="margin-bottom:10px;">Touche une catégorie pour ajuster ton montant mensuel.</p>' +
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

  /* ---- 3. SECTION À PRÉVOIR ---- */
  function renderAgendaSection() {
    const d = state.dash;
    const now = d.now;
    const in7 = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7);
    const todo = d.agenda.filter((a) => a.statut.toLowerCase() !== 'fait');
    const done = d.agenda.filter((a) => a.statut.toLowerCase() === 'fait');
    const cetteSemaine = todo.filter((a) => !a.dateObj || a.dateObj <= in7);
    const plusTard = todo.filter((a) => a.dateObj && a.dateObj > in7);

    function rowHtml(a, isDone) {
      return (
        '<div class="list-item">' +
          '<div class="item-text">' +
            '<div class="item-title" style="' + (isDone ? 'text-decoration:line-through;opacity:0.6;' : '') + '">' + esc(a.titre) + '</div>' +
            '<div class="item-meta">' + esc(formatDateShort(a.date)) + (a.heure ? ', ' + esc(formatHeure(a.heure)) : '') +
              (a.domaine ? ' · ' + esc(a.domaine) : '') + (a.notes ? ' · ' + esc(a.notes) : '') + '</div>' +
          '</div>' +
          '<button type="button" class="btn-secondary btn-small" data-toggle-agenda="' + esc(a.id || a.titre) + '" data-next="' + (isDone ? 'À faire' : 'Fait') + '">' +
            (isDone ? '↩ Remettre' : '✓ Fait') +
          '</button>' +
        '</div>'
      );
    }

    return (
      pageHeader('Agenda') +
      renderDemoBanner() +
      '<p class="sub-note">Première version : une liste simple. Les calendriers par domaine viendront à l\'étape 4.</p>' +
      '<h3 class="section-title">Cette semaine</h3>' +
      '<div class="card">' +
        (cetteSemaine.length ? cetteSemaine.map((a) => rowHtml(a, false)).join('') : '<p class="muted" style="margin:0;">Rien d\'urgent cette semaine.</p>') +
      '</div>' +
      '<h3 class="section-title">Plus tard</h3>' +
      '<div class="card">' +
        (plusTard.length ? plusTard.map((a) => rowHtml(a, false)).join('') : '<p class="muted" style="margin:0;">Rien de prévu plus tard.</p>') +
      '</div>' +
      (done.length
        ? '<div class="card"><button class="accordion-btn" type="button" data-action="toggle-done"><span>Terminés (' + done.length + ')</span><span>' + (state.agendaShowDone ? '▾' : '▸') + '</span></button>' +
            (state.agendaShowDone ? '<div class="accordion-body">' + done.map((a) => rowHtml(a, true)).join('') + '</div>' : '') +
          '</div>'
        : '')
    );
  }

  /* ---- 4. DÉMARCHES ---- */
  function renderDemarchesSection() {
    return (
      pageHeader('Démarches') +
      renderDemoBanner() +
      comingSoon('Ici viendra la liste des étapes à cocher (quoi faire, qui appeler, quoi dire), filtrable entre démarches financières et personnelles. Construction prévue à l\'étape 3.')
    );
  }

  /* ---- 5. MOI ---- */
  function renderMoiSection() {
    const items = [
      { icon: '🪷', titre: 'Spiritualité', sub: 'Méditation, citations exactes, centre' },
      { icon: '🧗', titre: 'Sport', sub: 'Escalade, exercices au travail, yoga' },
      { icon: '🥕', titre: 'Alimentation', sub: 'Répertoire, plan de la semaine, épicerie' },
      { icon: '🤝', titre: 'Relation', sub: 'Section discrète, deux voix' },
      { icon: '📓', titre: 'Journal des intentions', sub: 'Les intentions et leur suite' }
    ];
    return (
      pageHeader('Moi', '<button class="btn-icon" type="button" data-action="open-settings" aria-label="Paramètres">⚙️</button>') +
      renderDemoBanner() +
      '<div class="card">' +
        items.map((it) =>
          '<div class="list-item">' +
            '<div class="item-left">' +
              '<span class="item-icon">' + it.icon + '</span>' +
              '<div class="item-text"><div class="item-title">' + esc(it.titre) + '</div><div class="item-meta">' + esc(it.sub) + '</div></div>' +
            '</div>' +
            '<span class="muted" style="font-size:0.85rem;">À venir</span>' +
          '</div>'
        ).join('') +
      '</div>' +
      '<p class="sub-note">Ces sections seront construites aux étapes 5 et 6.</p>' +
      '<button type="button" class="btn-secondary" data-action="open-settings" style="width:100%;">⚙️ Paramètres</button>'
    );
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
        if (target === state.section) { window.scrollTo(0, 0); return; }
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
      el.onclick = () => runMutation('setAction', { id: el.getAttribute('data-action-done'), statut: 'Fait' }, 'Noté. Prochaine action affichée.');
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
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  const configuredViaLink = Api.consumeSetupParam();
  if (configuredViaLink) {
    showToast('✓ Connexion configurée automatiquement !');
  }

  // Remplace l'état initial sans empiler (bouton Retour quitte proprement depuis Aujourd'hui)
  window.history.replaceState({ section: 'aujourdhui', budgetTab: 'apercu' }, '', '#aujourdhui');
  refreshData(false);
})();
