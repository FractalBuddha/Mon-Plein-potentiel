/* Alimentation : recettes filtrées, ingrédients en commun, semaine suggérée, liste d'épicerie,
   prix et spéciaux par Nana (Eezly), garde-manger, historique et mode cuisine.
   Données : onglets Repas, Plan semaine, Épicerie, Garde-manger, Historique repas, Sélection repas. */
(function (global) {
  'use strict';

  /* ---------------------------------------------------------------- outils texte */
  function sa(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/œ/g, 'oe'); }
  function e(s) {
    return String(s === null || s === undefined ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function maj1(s) { s = String(s || '').trim(); return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  function isoJour(d) { const x = d || new Date(); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); }
  function dateCourte(iso) {
    if (!iso) return '';
    const d = new Date(iso.slice(0, 10) + 'T12:00:00');
    return isNaN(d) ? iso : d.toLocaleDateString('fr-CA', { day: 'numeric', month: 'long' });
  }
  function depuis(iso) {
    if (!iso) return '';
    const j = Math.round((new Date(isoJour() + 'T12:00:00') - new Date(iso.slice(0, 10) + 'T12:00:00')) / 86400000);
    if (j <= 0) return 'aujourd\'hui';
    if (j === 1) return 'hier';
    if (j < 14) return 'il y a ' + j + ' jours';
    if (j < 60) return 'il y a ' + Math.round(j / 7) + ' semaines';
    return 'il y a ' + Math.round(j / 30) + ' mois';
  }
  function argent(n) { return (Math.round(n * 100) / 100).toFixed(2).replace('.', ',') + ' $'; }

  /* ------------------------------------------------------------ ingrédients */
  const VIDES = { de: 1, d: 1, du: 1, des: 1, la: 1, le: 1, les: 1, l: 1, a: 1, au: 1, aux: 1, en: 1, et: 1,
    frais: 1, fraiche: 1, fraiches: 1, rape: 1, rapee: 1, rapes: 1, rapees: 1, maison: 1, tranche: 1, tranches: 1,
    cubes: 1, cube: 1, cuit: 1, cuite: 1, morceaux: 1, petit: 0, gout: 1, choix: 1, rondelles: 1, lanieres: 1, bouquets: 1 };
  const IGNORES = ['eau', 'cafe', 'garniture', 'legumes au choix', 'legumes de saison'];
  const BASES = ['huile', 'sel', 'poivre', 'epice', 'paprika', 'cumin', 'curcuma', 'cari', 'garam', 'ras-el-hanout', 'origan', 'chili',
    'sauce soya', 'vinaigre', 'farine', 'sucre', 'beurre', 'fecule', 'poudre a pate', 'bouillon', 'ail', 'mayonnaise', 'moutarde',
    'ketchup', 'relish', 'condiment', 'sirop d\'erable', 'sirop', 'chapelure', 'huile de sesame', 'pate de chili', 'sauce piquante'];

  /** Une ligne d'ingrédients peut en contenir plusieurs (« Oignon, ail, gingembre »). */
  function decouper(ligne) {
    let t = String(ligne || '').replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
    if (!t) return [];
    t = t.replace(/tomates? en d[eé]s/i, 'Tomates en conserve');
    return t.split(/\s*,\s*/).map(function (p) {
      p = p.split(/\s+ou\s+/i)[0].replace(/[.;:]+$/, '').trim();
      return p;
    }).filter(function (p) { return p && p.length > 1; });
  }
  const FRAC = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 };
  const QTE_RE = /^\s*(\d+\s+\d\/\d|\d+\/\d+|\d+(?:[.,]\d+)?|[½¼¾⅓⅔])\s*(kg|g|ml|l|lb|oz|tasses?|t\.|c\.\s*à\s*(?:soupe|s\.|thé|t\.)|boîtes?|conserves?|gousses?|paquets?|bottes?|tranches?)?(?=[\s.,]|$)\.?/i;
  /** Lit la quantité au début d'un morceau d'ingrédient (« 2 tasses de riz », « 500 g de tofu »). */
  function lireQuantite(ligne) {
    const m = QTE_RE.exec(String(ligne || ''));
    if (!m) return null;
    let t = m[1].trim(), n;
    if (FRAC[t] != null) n = FRAC[t];
    else if (/\s/.test(t)) { const q = t.split(/\s+/); const f = q[1].split('/'); n = Number(q[0]) + Number(f[0]) / Number(f[1]); }
    else if (t.indexOf('/') !== -1) { const f = t.split('/'); n = Number(f[0]) / Number(f[1]); }
    else n = Number(t.replace(',', '.'));
    if (!isFinite(n) || !n) return null;
    let u = (m[2] || '').toLowerCase().replace(/\s+/g, ' ');
    u = u.replace(/^tasses?$|^t\.$/, 'tasse').replace(/^c\. ?à ?(soupe|s\.)$/, 'c. à soupe').replace(/^c\. ?à ?(thé|t\.)$/, 'c. à thé')
      .replace(/^boîtes?$|^conserves?$/, 'boîte').replace(/^gousses?$/, 'gousse').replace(/^paquets?$/, 'paquet').replace(/^bottes?$/, 'botte').replace(/^tranches?$/, 'tranche');
    return { n: n, u: u, long: m[0].length };
  }
  /** Une ligne devient des morceaux { nom, q } : la quantité seule (« 1 tasse ») s'attache au morceau d'avant. */
  function morceaux(ligne) {
    const out = [];
    decouper(ligne).forEach(function (p) {
      const q = lireQuantite(p);
      let reste = q ? p.slice(q.long).replace(/^\s*(de\s+|d['’]\s*)/i, '').trim() : p;
      if (!reste || /^(en |coupée?s?\b|hachée?s?\b|tranchée?s?\b|émincée?s?\b|râpée?s?\b)/i.test(reste)) {
        if (q && out.length && !out[out.length - 1].q) out[out.length - 1].q = q;
        return;
      }
      out.push({ nom: reste, q: q });
    });
    return out;
  }
  function joliNombre(n) { const r = Math.round(n * 100) / 100; return String(r).replace('.', ','); }
  function pluriel(u, n) { if (!u || n <= 1 || /^(g|kg|ml|l|lb|oz|c\. à .*)$/.test(u)) return u; return u + 's'; }

  function cle(nom) {
    let s = sa(nom).replace(/['’]/g, ' ').replace(/vegetarien(ne)?s?|vegetales?|veg[eé]/g, 'vege').replace(/[^a-z0-9\- ]/g, ' ');
    const mots = s.split(/\s+/).filter(function (m) { return m && !VIDES[m]; }).map(function (m) {
      return m.length > 3 && /[sx]$/.test(m) && !/(riz|noix|pois|ananas|frais|gras)$/.test(m) ? m.slice(0, -1) : m;
    });
    return mots.join(' ').trim();
  }
  function estBase(k) {
    return BASES.some(function (b) { const c = cle(b); return k === c || k.indexOf(c + ' ') === 0 && k.split(' ').length <= 3; });
  }
  function estIgnore(k) { return IGNORES.some(function (b) { return k === cle(b); }); }

  const RAYONS = [
    ['Garde-manger et épices', ['beurre arachide', 'beurre ail', 'pate chili', 'pate cari', 'poudre cari', 'sauce soya', 'sauce teriyaki', 'sauce sucree', 'sauce hollandaise', 'sauce brune', 'huile', 'sel', 'poivre', 'epice', 'paprika', 'cumin', 'curcuma', 'cari', 'garam', 'ras-el', 'origan', 'vinaigre', 'mayonnaise', 'moutarde', 'ketchup', 'relish', 'condiment', 'sirop', 'fecule', 'farine', 'sucre', 'poudre', 'chapelure', 'sesame', 'nori', 'noix', 'amande', 'arachide', 'cajou', 'chocolat', 'biscuit', 'glacage', 'confiture', 'cornichon', 'vinaigrette', 'sauce piquante', 'jus']],
    ['Boulangerie', ['pate pizza', 'pain', 'bagel', 'baguette', 'tortilla', 'pita', 'naan', 'muffin anglai', 'vol-au-vent', 'gateau eponge', 'chausson']],
    ['Protéines végé', ['tofu', 'seitan', 'proteine', 'galette', 'saucisse', 'boulette', 'filet', 'croquette', 'pepperoni', 'corn dog', 'edamame']],
    ['Surgelés', ['frite', 'surgel']],
    ['Légumineuses et conserves', ['pois chiche', 'haricot noir', 'haricot blanc', 'haricot rouge', 'lentille', 'tomate conserve', 'tomate sechee', 'sauce tomate', 'sauce enchilada', 'lait coco', 'mai', 'salsa', 'guacamole', 'pesto', 'bouillon', 'petit pois', 'haricot']],
    ['Pâtes, riz et céréales', ['penne', 'spaghetti', 'farfalle', 'rigatoni', 'linguine', 'lasagne', 'macaroni', 'gnocchi', 'orzo', 'coquille', 'tortellini', 'ravioli', 'rotini', 'nouille', 'riz', 'couscou', 'orge', 'epeautre', 'quinoa', 'pate']],
    ['Fruits et légumes', ['laitue', 'tomate', 'oignon', 'gingembre', 'epinard', 'champignon', 'poivron', 'brocoli', 'carotte', 'courgette', 'laitue', 'roquette', 'mesclun', 'kale', 'chou', 'pomme', 'patate', 'avocat', 'citron', 'lime', 'persil', 'coriandre', 'basilic', 'herbe', 'celeri', 'poireau', 'concombre', 'radi', 'asperge', 'courge', 'feve', 'pousse', 'framboise', 'ananas', 'bleuet', 'fruit', 'orange', 'piment', 'ail', 'verdure', 'legume']],
    ['Produits laitiers et œufs', ['fromage', 'mozzarella', 'cheddar', 'parmesan', 'feta', 'ricotta', 'chevre', 'bocconcini', 'gruyere', 'creme', 'lait', 'beurre', 'yogourt', 'oeuf']]
  ];
  function rayonDe(k) {
    for (let i = 0; i < RAYONS.length; i++) {
      const r = RAYONS[i];
      if (r[1].some(function (m) { return (k === m || k.indexOf(m) === 0 || k.indexOf(' ' + m) !== -1); })) return r[0];
    }
    return 'Autre';
  }
  const ORDRE_RAYONS = ['Fruits et légumes', 'Produits laitiers et œufs', 'Protéines végé', 'Boulangerie', 'Pâtes, riz et céréales', 'Légumineuses et conserves', 'Surgelés', 'Garde-manger et épices', 'Autre'];

  /* ------------------------------------------------------------------ lecture */
  function lignes(raw, nom) {
    const t = (raw && raw[nom]) || [];
    if (!t.length) return [];
    const h = t[0];
    return t.slice(1).map(function (r) { const o = {}; h.forEach(function (k, i) { o[k] = r[i] === undefined || r[i] === null ? '' : r[i]; }); return o; });
  }
  function str(v) { return v === undefined || v === null ? '' : String(v).trim(); }
  function listeTexte(v) { return str(v).split(/\n/).map(function (x) { return x.trim(); }).filter(Boolean); }

  function lireRecettes(raw) {
    const hist = lireHistorique(raw);
    const derniere = {};
    hist.forEach(function (h) { if (!derniere[h.id] || derniere[h.id] < h.date) derniere[h.id] = h.date; });
    return lignes(raw, 'Repas').filter(function (r) { return str(r['Nom']); }).map(function (r) {
      const ingredients = listeTexte(r['Ingrédients']);
      const items = [];
      ingredients.forEach(function (l) { morceaux(l).forEach(function (mc) { const k = cle(mc.nom); if (k && !estIgnore(k) && !items.some(function (x) { return x.cle === k; })) items.push({ nom: maj1(mc.nom), cle: k, base: estBase(k), q: mc.q }); }); });
      let original = null;
      try { original = str(r['Original']) ? JSON.parse(str(r['Original'])) : null; } catch (_) { original = null; }
      const src = str(r['Source']);
      return {
        id: str(r['ID']), nom: str(r['Nom']), description: str(r['Description']), photo: str(r['Photo']),
        ingredients: ingredients, etapes: listeTexte(r['Étapes']), notes: str(r['Notes']),
        ajoute: str(r['Ajouté le']).slice(0, 10),
        source: src === 'Photo' || !src ? 'Mes recettes' : src, sourceDetail: str(r['Source détail']),
        categorie: str(r['Catégorie']) || 'Autre', difficulte: str(r['Difficulté']).toLowerCase(),
        temps: Number(str(r['Temps']).replace(',', '.')) || 0, portions: Number(str(r['Portions'])) || 4,
        etoiles: Number(str(r['Étoiles'])) || 0, estime: str(r['Estimé']).toLowerCase() === 'oui',
        version: str(r['Version']).toLowerCase().indexOf('modif') === 0 ? 'modifiee' : 'auto',
        modifieLe: str(r['Modifié le']).slice(0, 10), original: original,
        depuisPhoto: !!str(r['Photo']),
        aAnalyser: str(r['Analysé']).toLowerCase() === 'non',
        items: items, cles: items.filter(function (x) { return !x.base; }).map(function (x) { return x.cle; }),
        derniere: derniere[str(r['ID'])] || ''
      };
    });
  }
  function lireHistorique(raw) {
    return lignes(raw, 'Historique repas').map(function (h) { return { date: str(h['Date']).slice(0, 10), id: str(h['Repas']), nom: str(h['Nom']), note: str(h['Note']) }; })
      .filter(function (h) { return h.date; });
  }
  function lireGardeManger(raw) {
    return lignes(raw, 'Garde-manger').map(function (g) { return { id: str(g['ID']), article: str(g['Article']), rayon: str(g['Rayon']) || rayonDe(cle(g['Article'])), cle: cle(g['Article']), ajoute: str(g['Ajouté le']) }; })
      .filter(function (g) { return g.article; });
  }
  function lireSelection(raw) {
    return lignes(raw, 'Sélection repas').map(function (s) { return str(s['ID']); }).filter(Boolean);
  }
  function lireEpicerie(raw) {
    return lignes(raw, 'Épicerie').map(function (a) {
      return { id: str(a['ID']), article: str(a['Article']), rayon: str(a['Rayon']) || 'Autre', magasin: str(a['Magasin']), coche: str(a['Coché']).toLowerCase() === 'oui',
        nouveaute: str(a['Nouveauté']).toLowerCase() === 'oui', pour: str(a['Pour']), prix: str(a['Prix']) };
    }).filter(function (a) { return a.article; });
  }

  /* ---------------------------------------------------------------- logique */
  function enCommun(a, b) { return a.cles.filter(function (k) { return b.cles.indexOf(k) !== -1; }); }
  function distincts(recettes) {
    const s = {};
    recettes.forEach(function (r) { r.cles.forEach(function (k) { s[k] = 1; }); });
    return Object.keys(s);
  }
  function aLaMaison(r, gm) {
    const gc = gm.map(function (g) { return g.cle; });
    const ok = r.cles.filter(function (k) { return gc.indexOf(k) !== -1; });
    return { ok: ok, part: r.cles.length ? ok.length / r.cles.length : 0 };
  }

  const TEMPS = [{ id: '', t: 'Tous' }, { id: 'court', t: 'Moins de 20 min' }, { id: 'moyen', t: '20 à 40 min' }, { id: 'long', t: 'Plus de 40 min' }];
  const DIFF = [{ id: '', t: 'Toutes' }, { id: 'simple', t: 'Simple' }, { id: 'moyenne', t: 'Moyenne' }, { id: 'élaborée', t: 'Élaborée' }];
  const ETO = [{ id: '', t: 'Toutes' }, { id: '4', t: '4 et plus' }, { id: '3', t: '3 et plus' }, { id: '0', t: 'Pas notées' }];
  const SOURCES = ['Mes recettes', 'Chef\'s Plate', 'Création IA'];
  /** Sources connues : les deux de base, puis celles déjà entrées dans les fiches (personnes, sites web). */
  function sourcesDe(recettes) {
    const l = SOURCES.slice();
    recettes.forEach(function (r) { if (r.source && l.indexOf(r.source) === -1) l.push(r.source); });
    return l;
  }
  function typeSource(r) {
    const d = sa(r.sourceDetail);
    if (d.indexOf('site') === 0 || /^https?:/.test(d)) return 'site';
    if (d.indexOf('personne') === 0) return 'personne';
    if (d.indexOf('livre') === 0) return 'livre';
    return '';
  }
  function urlSource(r) {
    const m = /(https:\/\/[^\s]+)/.exec(r.sourceDetail || '');
    return m ? m[1] : '';
  }
  const TRIS = [{ id: '', t: 'Par défaut' }, { id: 'oubli', t: 'Pas faites depuis longtemps' }, { id: 'etoiles', t: 'Mieux notées' }, { id: 'vite', t: 'Plus rapides' }, { id: 'maison', t: 'Avec ce que j\'ai' }];

  function filtrer(recettes, f, gm) {
    const q = cle(f.q || '');
    let l = recettes.filter(function (r) {
      if (f.diff && r.difficulte !== f.diff) return false;
      if (f.temps === 'court' && !(r.temps && r.temps < 20)) return false;
      if (f.temps === 'moyen' && !(r.temps >= 20 && r.temps <= 40)) return false;
      if (f.temps === 'long' && !(r.temps > 40)) return false;
      if (f.eto === '0' && r.etoiles) return false;
      if (f.eto && f.eto !== '0' && r.etoiles < Number(f.eto)) return false;
      if (f.source && r.source !== f.source) return false;
      if (f.cat && r.categorie !== f.cat) return false;
      if (q) {
        const dansNom = cle(r.nom).indexOf(q) !== -1;
        const dansIng = r.items.some(function (x) { return x.cle.indexOf(q) !== -1; });
        if (!dansNom && !dansIng) return false;
      }
      return true;
    });
    if (f.tri === 'oubli') l = l.slice().sort(function (a, b) { return (a.derniere || '0').localeCompare(b.derniere || '0'); });
    else if (f.tri === 'etoiles') l = l.slice().sort(function (a, b) { return b.etoiles - a.etoiles; });
    else if (f.tri === 'vite') l = l.slice().sort(function (a, b) { return (a.temps || 999) - (b.temps || 999); });
    else if (f.tri === 'maison') l = l.slice().sort(function (a, b) { return aLaMaison(b, gm).part - aLaMaison(a, gm).part; });
    return l;
  }

  /** Choisit n recettes qui partagent le plus d'ingrédients (moins de choses différentes à acheter). */
  function suggerer(candidates, n, deja, exclus, gm, speciaux) {
    const pris = deja.slice();
    const gc = gm.map(function (g) { return g.cle; });
    const spec = speciaux || [];
    const ilYa = function (iso) { return iso ? (Date.now() - new Date(iso + 'T12:00:00')) / 86400000 : 999; };
    const score = function (r) {
      const union = distincts(pris);
      const nouveaux = r.cles.filter(function (k) { return union.indexOf(k) === -1 && gc.indexOf(k) === -1; }).length;
      const partages = r.cles.filter(function (k) { return union.indexOf(k) !== -1; }).length;
      const enSpecial = r.cles.filter(function (k) { return spec.indexOf(k) !== -1; }).length;
      const recent = ilYa(r.derniere) < 10 ? 3 : 0;
      const mince = r.cles.length < 4 ? 2 : 0;
      const memeCat = pris.filter(function (x) { return x.categorie === r.categorie; }).length * 1.5;
      return partages * 2 - nouveaux + (r.etoiles ? (r.etoiles - 3) * 0.8 : 0) + enSpecial * 0.7 - recent - mince - memeCat + Math.random() * 0.6;
    };
    const dispo = candidates.filter(function (r) { return exclus.indexOf(r.id) === -1 && r.categorie !== 'Dessert' && r.categorie !== 'Déjeuner'; });
    while (pris.length < deja.length + n) {
      const reste = dispo.filter(function (r) { return pris.indexOf(r) === -1; });
      if (!reste.length) break;
      let meilleur = null, ms = -1e9;
      reste.forEach(function (r) { const s = score(r); if (s > ms) { ms = s; meilleur = r; } });
      pris.push(meilleur);
    }
    return pris.slice(deja.length);
  }

  /** Liste fusionnée : un article par ingrédient, avec les recettes qui l'utilisent. */
  function fusionner(recettes) {
    const m = {};
    recettes.forEach(function (r) {
      r.items.forEach(function (it) {
        if (!m[it.cle]) m[it.cle] = { cle: it.cle, nom: it.nom, base: it.base, rayon: rayonDe(it.cle), pour: [] };
        if (m[it.cle].pour.indexOf(r.nom) === -1) m[it.cle].pour.push(r.nom);
      });
    });
    return Object.keys(m).map(function (k) { return m[k]; }).sort(function (a, b) {
      return ORDRE_RAYONS.indexOf(a.rayon) - ORDRE_RAYONS.indexOf(b.rayon) || a.nom.localeCompare(b.nom, 'fr');
    });
  }

  /* ----------------------------------------------------------------- module */
  function creer(ctx) {
    const S = ctx.state;
    if (!S.cuisine) S.cuisine = { vue: 'recettes', f: { q: '', diff: '', temps: '', eto: '', source: '', cat: '', tri: '' }, filtresOuverts: false, suggestion: null, nbSuggestion: 5, voirOriginal: false, prix: null, prixEtat: '', speciaux: null, speciauxEtat: '' };
    const C = S.cuisine;
    const ICO = ctx.ICO;
    const MAGASINS = [650, 1294, 568, 951]; // Super C, Maxi, Metro, Walmart les plus proches (Nana, Trois-Rivières)

    let cacheRaw = null, cacheDonnees = null;
    function donnees() {
      const raw = S.raw || {};
      if (cacheRaw === raw && cacheDonnees) return cacheDonnees;
      const gm = lireGardeManger(raw);
      const recettes = lireRecettes(raw);
      const sel = lireSelection(raw).map(function (id) { return recettes.find(function (r) { return r.id === id; }); }).filter(Boolean);
      cacheRaw = raw;
      cacheDonnees = { raw: raw, recettes: recettes, gm: gm, sel: sel, hist: lireHistorique(raw), epicerie: lireEpicerie(raw) };
      return cacheDonnees;
    }

    /* ------------------------------ caches db (prix et spéciaux de Nana) */
    let cachesLus = false;
    async function lireCaches() {
      if (cachesLus) return;
      cachesLus = true;
      try {
        const p = ctx.Api.dbDoc && ctx.Api.dbDoc('cache/nana-prix');
        const s = ctx.Api.dbDoc && ctx.Api.dbDoc('cache/nana-speciaux');
        if (p) { const sn = await p.get(); if (sn && sn.exists) C.prix = sn.data(); }
        if (s) { const sn = await s.get(); if (sn && sn.exists) C.speciaux = sn.data(); }
        // Nana n'est disponible que dans l'artefact Claude : ne pas déclencher d'erreur automatique sur la PWA.
        if (global.MPP_ARTEFACT && (!C.speciaux || Date.now() - Number(C.speciaux.maj || 0) > 20 * 3600000)) lireSpeciaux(false);
        ctx.render();
      } catch (_) {}
    }
    function enJson(r) {
      if (r && typeof r === 'object' && Array.isArray(r.content)) {
        const t = r.content.map(function (c) { return c && c.text ? c.text : ''; }).join('');
        try { return JSON.parse(t); } catch (_) { return r; }
      }
      if (typeof r === 'string') { try { return JSON.parse(r); } catch (_) { return null; } }
      return r;
    }

    async function lireSpeciaux(force) {
      if (C.speciauxEtat === 'lecture') return;
      C.speciauxEtat = 'lecture';
      if (force) ctx.render();
      try {
        const r = enJson(await ctx.Api.outil('Nana', 'market_deals', { country: 'CA', city: 'Trois-Rivières', language: 'fr', store_ids: MAGASINS, limit: 50 }));
        const offres = [];
        ((r && r.banners) || []).forEach(function (b) {
          (b.deals || []).forEach(function (d) {
            offres.push({ magasin: b.banner_name, nom: d.name, marque: d.brand || '', format: d.size || '', prix: Number(d.sale_price), regulier: Number(d.regular_price), rabais: Math.round(Number(d.discount_percent) || 0), cle: cle(d.name) });
          });
        });
        C.speciaux = { maj: Date.now(), offres: offres, date: r && r.as_of ? String(r.as_of).slice(0, 10) : isoJour() };
        C.speciauxEtat = '';
        const ref = ctx.Api.dbDoc && ctx.Api.dbDoc('cache/nana-speciaux');
        if (ref) { try { await ref.set(C.speciaux); } catch (_) {} }
      } catch (err) {
        C.speciauxEtat = err && err.code === 'hors_claude' ? err.message : 'Les spéciaux n\'ont pas pu être lus (' + ((err && (err.message || err.code)) || 'Nana indisponible') + ').';
      }
      ctx.render();
    }

    /** Pour chaque recette, les ingrédients en spécial cette semaine. */
    function speciauxPourRecettes(recettes) {
      const offres = (C.speciaux && C.speciaux.offres) || [];
      if (!offres.length) return [];
      const parIng = {};
      recettes.forEach(function (r) {
        r.items.forEach(function (it) {
          if (it.base || it.cle.length < 3) return;
          const mots = it.cle.split(' ');
          const o = offres.filter(function (d) {
            const dc = ' ' + d.cle + ' ';
            if (d.cle.indexOf('terre') !== -1 && it.cle.indexOf('terre') === -1) return false;
            if (mots.length === 1 && d.cle.split(' ')[0] !== mots[0]) return false;
            return mots.every(function (m) { return dc.indexOf(' ' + m + ' ') !== -1 || dc.indexOf(' ' + m + 's ') !== -1; });
          }).sort(function (a, b) { return b.rabais - a.rabais; })[0];
          if (!o) return;
          if (!parIng[it.cle]) parIng[it.cle] = { cle: it.cle, nom: it.nom, offre: o, recettes: [] };
          if (parIng[it.cle].recettes.indexOf(r) === -1) parIng[it.cle].recettes.push(r);
        });
      });
      const parOffre = {};
      Object.keys(parIng).forEach(function (k) {
        const x = parIng[k]; const ko = x.offre.magasin + '|' + x.offre.nom;
        if (!parOffre[ko]) { parOffre[ko] = x; return; }
        x.recettes.forEach(function (r) { if (parOffre[ko].recettes.indexOf(r) === -1) parOffre[ko].recettes.push(r); });
        if (x.cle.length < parOffre[ko].cle.length) { parOffre[ko].nom = x.nom; parOffre[ko].cle = x.cle; }
      });
      return Object.keys(parOffre).map(function (k) { return parOffre[k]; }).sort(function (a, b) { return b.recettes.length - a.recettes.length; });
    }

    async function comparerPrix(articles, portions) {
      if (!articles.length) { ctx.showToast('La liste est vide.'); return; }
      C.prixEtat = 'Nana compare les prix…';
      ctx.render();
      try {
        const items = articles.slice(0, 60).map(function (a) { return { term: a.article.replace(/\([^)]*\)/g, '').trim().slice(0, 60) }; });
        const base = { country: 'CA', city: 'Trois-Rivières', language: 'fr', store_ids: MAGASINS, items: items };
        let r = enJson(await ctx.Api.outil('Nana', 'market_basket', base));
        const magasins = {};
        const lignesArt = {};
        const absorber = function (rep) {
          ((rep && rep.stores) || []).concat((rep && rep.earlier_stores) || []).forEach(function (s) {
            const tot = s.total !== undefined ? Number(s.total) : Number(s.partial_total);
            magasins[s.banner_name] = { nom: s.banner_name, adresse: s.street || '', total: isNaN(tot) ? null : tot, complet: !!s.complete, prixes: s.items_priced, sur: s.item_count };
          });
          ((rep && rep.items) || []).forEach(function (it) {
            const t = it.term;
            lignesArt[t] = lignesArt[t] || {};
            (it.stores || []).forEach(function (l) {
              lignesArt[t][l.banner_name] = { prix: Number(l.price), special: !!l.on_sale, nom: l.name || '', format: l.size || '', compte: l.in_total !== false };
            });
          });
          return rep;
        };
        absorber(r);
        for (let i = 0; i < 3 && r && r.continuation && r.pending && r.pending.length; i++) {
          C.prixEtat = (r.progress || 'Lecture des autres épiceries…');
          ctx.render();
          await new Promise(function (ok) { setTimeout(ok, 2500); });
          r = absorber(enJson(await ctx.Api.outil('Nana', 'market_basket', Object.assign({}, base, { continuation: r.continuation }))));
        }
        const liste = Object.keys(magasins).map(function (k) { return magasins[k]; });
        const complets = liste.filter(function (m) { return m.complet; }).sort(function (a, b) { return a.total - b.total; });
        let moinsCher = complets[0] ? complets[0].nom : '';
        if (!moinsCher && r && r.cheapest_store) moinsCher = typeof r.cheapest_store === 'string' ? r.cheapest_store : (r.cheapest_store.banner_name || '');
        C.prix = { maj: Date.now(), magasins: liste, moinsCher: moinsCher, articles: lignesArt, nb: items.length, portions: portions || 0, date: r && r.as_of ? String(r.as_of).slice(0, 10) : isoJour() };
        C.prixEtat = '';
        const ref = ctx.Api.dbDoc && ctx.Api.dbDoc('cache/nana-prix');
        if (ref) { try { await ref.set(C.prix); } catch (_) {} }
      } catch (err) {
        C.prixEtat = err && err.code === 'hors_claude' ? err.message : 'Les prix n\'ont pas pu être lus (' + ((err && (err.message || err.code)) || 'Nana indisponible') + '). Réessaie dans un moment.';
      }
      ctx.render();
    }

    /* ------------------------------------------------------- mutations */
    async function ecrireOnglet(nom, l, msg) { await ctx.runMutation('remplacerOnglet', { onglet: nom, lignes: l }, msg); }
    function ongletOuVide(nom, entetes) {
      const t = (S.raw && S.raw[nom]) || [];
      return t.length ? JSON.parse(JSON.stringify(t)) : [entetes];
    }
    async function setSelection(ids, msg) {
      const l = [['ID', 'Ajouté le']].concat(ids.map(function (id) { return [id, isoJour()]; }));
      await ecrireOnglet('Sélection repas', l, msg || 'Sélection mise à jour');
    }
    async function basculerSelection(id) {
      const ids = lireSelection(S.raw || {});
      const i = ids.indexOf(id);
      if (i === -1) ids.push(id); else ids.splice(i, 1);
      await setSelection(ids, i === -1 ? 'Ajoutée à ma semaine' : 'Retirée de ma semaine');
    }
    async function majRecette(id, valeurs, msg) {
      await ctx.runMutation('majLigne', { onglet: 'Repas', id: id, valeurs: valeurs }, msg || 'Recette enregistrée');
    }
    async function noterFait(r, note) {
      await ctx.runMutation('ajouterLigne', { onglet: 'Historique repas', entetes: ['Date', 'Repas', 'Nom', 'Note'], valeurs: { 'Date': isoJour(), 'Repas': r.id, 'Nom': r.nom, 'Note': note || '' } }, 'Noté dans l\'historique');
    }
    async function ajouterGarde(article) {
      const t = ongletOuVide('Garde-manger', ['ID', 'Article', 'Rayon', 'Ajouté le']);
      const k = cle(article);
      if (t.slice(1).some(function (r) { return cle(r[1]) === k; })) { ctx.showToast('Déjà dans le garde-manger'); return; }
      let n = 1; t.slice(1).forEach(function (r) { const m = /GM-(\d+)/.exec(r[0] || ''); if (m) n = Math.max(n, Number(m[1]) + 1); });
      t.push(['GM-' + n, maj1(article), rayonDe(k), isoJour()]);
      await ecrireOnglet('Garde-manger', t, 'Ajouté au garde-manger');
    }
    async function retirerGarde(id) {
      const t = ongletOuVide('Garde-manger', ['ID', 'Article', 'Rayon', 'Ajouté le']);
      await ecrireOnglet('Garde-manger', [t[0]].concat(t.slice(1).filter(function (r) { return r[0] !== id; })), 'Retiré du garde-manger');
    }

    /** Écrit la liste d'épicerie : remplace les articles pas cochés, ou ajoute à la liste. */
    async function ecrireListe(articles, mode) {
      const ent = ['ID', 'Article', 'Rayon', 'Magasin', 'Coché', 'Nouveauté', 'Pour', 'Prix'];
      const avant = lireEpicerie(S.raw || {});
      const garde = mode === 'ajouter' ? avant : [];
      let n = 0; avant.forEach(function (a) { const m = /EP-(\d+)/.exec(a.id); if (m) n = Math.max(n, Number(m[1])); });
      const cles = garde.map(function (a) { return cle(String(a.article).replace(/\([^)]*\)/g, ' ')); });
      const lignesL = [ent].concat(garde.map(function (a) { return [a.id, a.article, a.rayon, a.magasin, a.coche ? 'oui' : 'non', a.nouveaute ? 'oui' : 'non', a.pour, a.prix]; }));
      articles.forEach(function (a) {
        if (cles.indexOf(a.cle) !== -1) return;
        n++;
        lignesL.push(['EP-' + n, a.nom, a.rayon, '', 'non', 'non', a.pour.join(' · '), '']);
      });
      await ecrireOnglet('Épicerie', lignesL, 'Liste d\'épicerie prête');
    }

    /* ------------------------------------------------------------- vues */
    function etoiles(n, id) {
      let h = '<span class="etoiles" aria-label="' + (n ? n + ' étoile' + (n > 1 ? 's' : '') + ' sur 5' : 'pas encore notée') + '">';
      for (let i = 1; i <= 5; i++) {
        h += id ? '<button type="button" class="etoile-btn ' + (i <= n ? 'pleine' : '') + '" data-cu-note="' + e(id) + '" data-n="' + i + '" aria-label="' + i + ' sur 5">' + ICO('etoile') + '</button>'
          : '<span class="etoile-pt ' + (i <= n ? 'pleine' : '') + '"></span>';
      }
      return h + '</span>';
    }
    function metaLigne(r) {
      const p = [];
      if (r.temps) p.push(r.temps + ' min');
      if (r.difficulte) p.push(r.difficulte);
      return p.join(' · ');
    }
    function chips(nom, options, val) {
      return '<div class="chips cu-chips">' + options.map(function (o) {
        return '<button type="button" class="chip ' + (val === o.id ? 'active' : '') + '" data-cu-f="' + nom + '" data-v="' + e(o.id) + '">' + e(o.t) + '</button>';
      }).join('') + '</div>';
    }

    // Liste déroulante des origines : les trois de base, puis les sites web, les livres et les personnes déjà entrés.
    function choixOrigine(recettes, val) {
      const groupes = { site: [], livre: [], personne: [], autre: [] };
      const vus = {};
      recettes.forEach(function (r) {
        if (!r.source || SOURCES.indexOf(r.source) !== -1 || vus[r.source]) return;
        vus[r.source] = true;
        (groupes[typeSource(r)] || groupes.autre).push(r.source);
      });
      const opt = function (v, t) { return '<option value="' + e(v) + '"' + (v === val ? ' selected' : '') + '>' + e(t || v) + '</option>'; };
      const grp = function (titre, l) { return l.length ? '<optgroup label="' + titre + '">' + l.sort(function (a, b) { return a.localeCompare(b, 'fr'); }).map(function (x) { return opt(x); }).join('') + '</optgroup>' : ''; };
      return '<select class="cu-origine" data-cu-fsel="source">' + opt('', 'Toutes les origines') + SOURCES.map(function (x) { return opt(x, x === 'Création IA' ? 'Création ou suggestion IA' : x); }).join('') +
        grp('Sites web', groupes.site) + grp('Livres de recettes', groupes.livre) + grp('Personnes', groupes.personne) + grp('Autres', groupes.autre) + '</select>';
    }

    function vueOnglets() {
      const t = [{ id: 'recettes', t: 'Recettes' }, { id: 'semaine', t: 'Semaine et épicerie' }, { id: 'garde', t: 'Garde-manger' }];
      return '<div class="subtabs cu-onglets">' + t.map(function (o) {
        return '<button type="button" class="subtab ' + (C.vue === o.id ? 'active' : '') + '" data-cu-vue="' + o.id + '">' + e(o.t) + '</button>';
      }).join('') + '</div>';
    }

    function barreSelection(d) {
      if (!d.sel.length) return '';
      const n = distincts(d.sel).length;
      return '<div class="cu-barre"><span><strong>' + d.sel.length + '</strong> recette' + (d.sel.length > 1 ? 's' : '') + ' choisie' + (d.sel.length > 1 ? 's' : '') + ' · ' + n + ' ingrédients différents</span>' +
        '<button type="button" class="btn-primary btn-small" data-cu-vue="semaine">Ma semaine</button></div>';
    }

    function vueSpeciaux(d) {
      const sp = speciauxPourRecettes(d.recettes).slice(0, 8);
      if (C.speciauxEtat && C.speciauxEtat !== 'lecture') return '<p class="sub-note">' + e(C.speciauxEtat) + '</p>';
      if (!sp.length) return C.speciauxEtat === 'lecture' ? '<p class="sub-note">Nana lit les spéciaux de la semaine…</p>' : '';
      return '<h3 class="section-title">En spécial cette semaine</h3>' +
        '<div class="cu-speciaux">' + sp.map(function (s) {
          return '<button type="button" class="cu-special" data-cu-q="' + e(s.nom) + '">' +
            '<span class="cu-special-nom">' + e(s.nom) + '</span>' +
            '<span class="cu-special-prix">' + e(argent(s.offre.prix)) + ' chez ' + e(s.offre.magasin) + (s.offre.rabais ? ' (−' + s.offre.rabais + ' %)' : '') + '</span>' +
            '<span class="cu-special-pour">' + s.recettes.length + ' recette' + (s.recettes.length > 1 ? 's' : '') + '</span>' +
          '</button>';
        }).join('') + '</div>' +
        '<p class="sub-note">Spéciaux lus par Nana le ' + e(dateCourte((C.speciaux && C.speciaux.date) || '')) + '. Touche un ingrédient pour voir les recettes. <button type="button" class="lien-btn" data-cu-action="relire-speciaux">Relire</button></p>';
    }

    function vueRecettes(d) {
      const f = C.f;
      const l = filtrer(d.recettes, f, d.gm);
      const cats = [];
      d.recettes.forEach(function (r) { if (cats.indexOf(r.categorie) === -1) cats.push(r.categorie); });
      cats.sort(function (a, b) { return a.localeCompare(b, 'fr'); });
      const nbActifs = ['diff', 'temps', 'eto', 'source', 'cat'].filter(function (k) { return f[k]; }).length;
      const nbEstimees = d.recettes.filter(function (r) { return r.estime; }).length;
      return vueSpeciaux(d) +
        '<div class="cu-recherche">' +
          '<input id="cu-q" type="search" placeholder="Nom ou ingrédient (ex. pois chiches)" value="' + e(f.q) + '" autocomplete="off">' +
          '<button type="button" class="btn-secondary btn-small" data-cu-action="filtres">' + ICO('reglages') + ' Filtres' + (nbActifs ? ' (' + nbActifs + ')' : '') + '</button>' +
        '</div>' +
        (C.filtresOuverts ?
          '<div class="card cu-filtres">' +
            '<p class="card-label">Difficulté</p>' + chips('diff', DIFF, f.diff) +
            '<p class="card-label">Temps</p>' + chips('temps', TEMPS, f.temps) +
            '<p class="card-label">Étoiles</p>' + chips('eto', ETO, f.eto) +
            '<p class="card-label">Origine</p>' + choixOrigine(d.recettes, f.source) +
            '<p class="card-label">Catégorie</p>' + chips('cat', [{ id: '', t: 'Toutes' }].concat(cats.map(function (c) { return { id: c, t: c }; })), f.cat) +
            '<p class="card-label">Ordre</p>' + chips('tri', TRIS, f.tri) +
            (nbActifs || f.tri ? '<div class="modal-actions"><button type="button" class="btn-ghost btn-small" data-cu-action="effacer-filtres">Tout effacer</button></div>' : '') +
          '</div>' : '') +
        '<p class="sub-note">' + l.length + ' recette' + (l.length > 1 ? 's' : '') + (l.length !== d.recettes.length ? ' sur ' + d.recettes.length : '') +
          (f.tri === 'maison' ? ' · triées selon ce qui est déjà au garde-manger' : '') + '</p>' +
        (ctx.Api.isLive() && d.recettes.some(function (r) { return r.photo && !S.photos[r.photo]; })
          ? '<div class="next-action-row" style="margin:0 0 10px;"><button type="button" class="btn-secondary btn-small" data-action="charger-photos">' + ICO('photo') + ' Charger les photos</button>' +
              (S.photosProgres ? '<span class="sub-note" style="margin:0;">' + e(S.photosProgres) + '</span>' : '') + '</div>'
          : (S.photosProgres ? '<p class="sub-note">' + e(S.photosProgres) + '</p>' : '')) +
        (l.length ? '<div class="repas-grid">' + l.map(function (r) {
          const choisi = d.sel.indexOf(r) !== -1;
          const maison = f.tri === 'maison' ? aLaMaison(r, d.gm) : null;
          return '<div class="repas-tile cu-tile' + (choisi ? ' cu-choisi' : '') + '">' +
            '<button type="button" class="cu-tile-ouvrir" data-repas="' + e(r.id) + '">' +
              (r.photo ? '<span class="repas-photo" data-photo-id="' + e(r.photo) + '" style="' + ctx.photoStyle(r.photo) + '"></span>' : '<span class="repas-photo repas-photo-vide">' + ICO('bol', 'ic-lg') + '</span>') +
              '<span class="repas-nom">' + e(r.nom) + '</span>' +
              '<span class="cu-meta">' + e(metaLigne(r)) + '</span>' +
              (r.etoiles ? '<span class="cu-meta">' + etoiles(r.etoiles) + '</span>' : '') +
              (maison ? '<span class="cu-meta">' + maison.ok.length + ' sur ' + r.cles.length + ' à la maison</span>' : '') +
              (r.version === 'modifiee' ? '<span class="repas-badge cu-badge-modif">ma version</span>' : '') +
            '</button>' +
            '<button type="button" class="cu-choisir" data-cu-choisir="' + e(r.id) + '" aria-pressed="' + choisi + '">' + (choisi ? ICO('cochee') + ' Choisie' : ICO('plus') + ' Choisir') + '</button>' +
          '</div>';
        }).join('') + '</div>' : '<div class="card">' + ctx.vide('Aucune recette ne correspond. Essaie d\'enlever un filtre.') + '</div>') +
        (nbEstimees ? '<p class="sub-note">Le temps, la difficulté et la catégorie de ' + nbEstimees + ' recettes ont été estimés d\'après la photo. Corrige-les dans chaque fiche au besoin ; les étoiles sont à toi.</p>' : '') +
        barreSelection(d);
    }

    function vueSemaine(d) {
      const reg = (S.dash && S.dash.reglages) || {};
      const al = (S.vie && S.vie.alimentation) || { plan: [] };
      const sug = C.suggestion ? C.suggestion.map(function (id) { return d.recettes.find(function (r) { return r.id === id; }); }).filter(Boolean) : null;
      const selU = distincts(d.sel);
      const partages = selU.filter(function (k) { return d.sel.filter(function (r) { return r.cles.indexOf(k) !== -1; }).length > 1; });
      const ep = d.epicerie;
      const restants = ep.filter(function (a) { return !a.coche; }).length;
      const parMag = {};
      ep.forEach(function (a) { const m = a.magasin || 'Épicerie'; (parMag[m] = parMag[m] || {}); (parMag[m][a.rayon] = parMag[m][a.rayon] || []).push(a); });
      const prix = C.prix;
      const portions = d.sel.reduce(function (s, r) { return s + (r.portions || 4); }, 0);
      void reg;
      return '' +
        '<h3 class="section-title">Suggère ma semaine</h3>' +
        '<div class="card">' +
          '<p class="sub-note" style="margin-top:0;">Nana et moi choisissons des soupers qui partagent leurs ingrédients, selon tes filtres de l\'onglet Recettes' + (C.speciaux && C.speciaux.offres && C.speciaux.offres.length ? ' et les spéciaux de la semaine' : '') + '.</p>' +
          '<div class="cu-ligne"><label for="cu-nb">Nombre de soupers</label>' +
            '<select id="cu-nb">' + [3, 4, 5, 6, 7].map(function (n) { return '<option value="' + n + '"' + (n === C.nbSuggestion ? ' selected' : '') + '>' + n + '</option>'; }).join('') + '</select>' +
            '<button type="button" class="btn-primary btn-small" data-cu-action="suggerer">' + ICO('etoile') + ' Suggère</button></div>' +
          (sug ? (sug.length ?
            '<div class="cu-sug">' + sug.map(function (r) {
              return '<div class="list-item cu-sug-item"><button type="button" class="item-text cu-lien" data-repas="' + e(r.id) + '"><span class="item-title">' + e(r.nom) + '</span><span class="item-meta">' + e(metaLigne(r)) + (r.derniere ? ' · faite ' + e(depuis(r.derniere)) : '') + '</span></button>' +
                '<button type="button" class="btn-ghost btn-small" data-cu-remplacer="' + e(r.id) + '">Remplacer</button></div>';
            }).join('') + '</div>' +
            '<p class="sub-note">' + distincts(sug).length + ' ingrédients différents pour ' + sug.length + ' soupers.</p>' +
            '<div class="modal-actions"><button type="button" class="btn-primary" data-cu-action="garder-sug">Garder ces choix</button><button type="button" class="btn-ghost" data-cu-action="oublier-sug">Oublier</button></div>'
            : ctx.vide('Aucune recette ne correspond aux filtres.')) : '') +
        '</div>' +

        '<h3 class="section-title">Mes recettes choisies' + (d.sel.length ? ' (' + d.sel.length + ')' : '') + '</h3>' +
        '<div class="cu-choisies">' +
          (d.sel.length ?
            '<div class="repas-grid">' + d.sel.map(function (r) {
              const autres = d.sel.filter(function (x) { return x !== r; });
              const com = autres.reduce(function (s, x) { return s.concat(enCommun(r, x).filter(function (k) { return s.indexOf(k) === -1; })); }, []);
              return '<div class="repas-tile cu-tile">' +
                '<button type="button" class="cu-tile-ouvrir" data-repas="' + e(r.id) + '">' +
                  (r.photo ? '<span class="repas-photo" data-photo-id="' + e(r.photo) + '" style="' + ctx.photoStyle(r.photo) + '"></span>' : '<span class="repas-photo repas-photo-vide">' + ICO('bol', 'ic-lg') + '</span>') +
                  '<span class="repas-nom">' + e(r.nom) + '</span>' +
                  '<span class="cu-meta">' + e(metaLigne(r)) + '</span>' +
                  (r.etoiles ? '<span class="cu-meta">' + etoiles(r.etoiles) + '</span>' : '') +
                  (com.length ? '<span class="cu-meta">' + com.length + ' ingrédient' + (com.length > 1 ? 's' : '') + ' en commun</span>' : '') +
                  (r.version === 'modifiee' ? '<span class="repas-badge cu-badge-modif">ma version</span>' : '') +
                '</button>' +
                '<button type="button" class="cu-choisir" data-cu-choisir="' + e(r.id) + '" aria-pressed="true">' + ICO('fermer') + ' Retirer</button>' +
              '</div>';
            }).join('') + '</div>' +
            '<p class="sub-note">' + selU.length + ' ingrédients différents, dont ' + partages.length + ' servent à plus d\'une recette.</p>' +
            '<div class="modal-actions cu-actions">' +
              '<button type="button" class="btn-primary" data-cu-action="faire-liste">' + ICO('sac') + ' Faire la liste d\'épicerie</button>' +
              '<button type="button" class="btn-secondary" data-cu-action="au-plan">Mettre au plan</button>' +
              '<button type="button" class="btn-ghost" data-cu-action="vider-sel">Tout retirer</button>' +
            '</div>'
            : ctx.vide('Choisis des recettes dans l\'onglet Recettes, ou demande une suggestion.')) +
        '</div>' +

        '<h3 class="section-title">Plan de la semaine</h3>' +
        '<div class="card">' +
          (al.plan && al.plan.length ? al.plan.map(function (p) {
            const r = d.recettes.find(function (x) { return x.nom === p.repas; });
            return '<div class="list-item"><div class="item-text"><div class="item-title" style="font-weight:500;">' + e(p.jour) + ' : ' + (r ? '<button type="button" class="cu-lien-inline" data-repas="' + e(r.id) + '">' + e(p.repas) + '</button>' : e(p.repas)) + '</div>' + (p.notes ? '<div class="item-meta">' + e(p.notes) + '</div>' : '') + '</div></div>';
          }).join('') : ctx.vide('Pas encore de plan pour la semaine.')) +
        '</div>' +

        '<h3 class="section-title">Liste d\'épicerie' + (restants ? ' (' + restants + ' à prendre)' : '') + '</h3>' +
        (Object.keys(parMag).length ? Object.keys(parMag).map(function (mag) {
          const rayons = Object.keys(parMag[mag]).sort(function (a, b) { return ORDRE_RAYONS.indexOf(a) - ORDRE_RAYONS.indexOf(b); });
          return '<div class="card"><p class="card-label">' + e(mag) + '</p>' +
            rayons.map(function (ray) {
              return '<p class="rayon">' + e(ray) + '</p>' + parMag[mag][ray].map(function (a) {
                const lp = prix && prix.articles ? prix.articles[a.article.replace(/\([^)]*\)/g, '').trim()] : null;
                const ici = lp && prix.moinsCher && lp[prix.moinsCher];
                return '<button type="button" class="epicerie-item ' + (a.coche ? 'coche' : '') + '" data-epicerie="' + e(a.id) + '" aria-pressed="' + a.coche + '">' +
                  (a.coche ? ICO('cochee') : ICO('case')) + ' ' + e(a.article) +
                  (ici ? ' <span class="muted">· ' + e(argent(ici.prix)) + (ici.special ? ' en spécial' : '') + '</span>' : '') +
                  (a.pour ? '<span class="cu-pour">pour ' + e(a.pour) + '</span>' : '') +
                '</button>';
              }).join('');
            }).join('') + '</div>';
        }).join('') +
        '<div class="modal-actions cu-actions">' +
          (global.MPP_ARTEFACT
            ? '<button type="button" class="btn-secondary" data-cu-action="prix">' + ICO('balance') + ' Comparer les prix</button>'
            : '<button type="button" class="btn-secondary" data-cu-action="prix-assistant">' + ICO('balance') + ' Comparer les prix (assistant)</button>') +
          (ep.some(function (a) { return a.coche; }) ? '<button type="button" class="btn-ghost" data-cu-action="ranger">Ranger les cochés au garde-manger</button>' : '') +
        '</div>'
        : '<div class="card">' + ctx.vide('La liste est vide. Choisis des recettes, puis « Faire la liste d\'épicerie ».') + '</div>') +
        (C.prixEtat ? '<p class="sub-note">' + e(C.prixEtat) + '</p>' : '') +
        (prix && prix.magasins && prix.magasins.length ? vuePrix(prix, portions) : '') +

        vueHistorique(d);
    }

    function vuePrix(prix, portions) {
      const tri = prix.magasins.slice().sort(function (a, b) { return (b.complet - a.complet) || ((a.total || 0) - (b.total || 0)); });
      const mc = tri.find(function (m) { return m.nom === prix.moinsCher; });
      const port = portions || prix.portions || 0;
      return '<h3 class="section-title">Prix de la liste</h3><div class="card">' +
        tri.map(function (m) {
          return '<div class="list-item"><div class="item-text"><div class="item-title" style="font-weight:500;">' + e(m.nom) + (m.nom === prix.moinsCher ? ' <span class="cu-moins-cher">le moins cher</span>' : '') + '</div>' +
            '<div class="item-meta">' + (m.complet ? 'Toute la liste' : m.prixes + ' articles sur ' + m.sur + ' trouvés') + (m.adresse ? ' · ' + e(m.adresse) : '') + '</div></div>' +
            '<strong>' + (m.total !== null ? (m.complet ? '' : 'partiel ') + e(argent(m.total)) : '…') + '</strong></div>';
        }).join('') +
        (mc && port ? '<p class="sub-note">Environ ' + e(argent(mc.total / port)) + ' par portion chez ' + e(mc.nom) + ' (' + port + ' portions prévues ; les épices et ce qui reste à la maison ne sont pas comptés à part).</p>' : '') +
        '<p class="sub-note">Prix lus par Nana le ' + e(dateCourte(prix.date)) + ', magasins les plus proches à Trois-Rivières. IGA n\'a pas de magasin dans la zone de Nana.</p>' +
        (prix.moinsCher ? '<div class="modal-actions"><button type="button" class="btn-secondary btn-small" data-cu-action="magasin">Mettre ' + e(prix.moinsCher) + ' sur la liste</button></div>' : '') +
      '</div>';
    }

    function vueHistorique(d) {
      const h = d.hist.slice().sort(function (a, b) { return b.date.localeCompare(a.date); }).slice(0, 8);
      return '<h3 class="section-title">Derniers repas faits</h3><div class="card">' +
        (h.length ? h.map(function (x) {
          return '<div class="list-item"><div class="item-text"><div class="item-title" style="font-weight:500;">' + e(x.nom) + '</div><div class="item-meta">' + e(dateCourte(x.date)) + (x.note ? ' · ' + e(x.note) : '') + '</div></div></div>';
        }).join('') : ctx.vide('Quand tu touches « Je l\'ai fait » dans une fiche ou finis le mode cuisine, le repas s\'ajoute ici.')) +
      '</div>';
    }

    const BASES_RAPIDES = ['Riz', 'Pâtes', 'Huile d\'olive', 'Sauce soya', 'Farine', 'Sucre', 'Oignons', 'Ail', 'Lait de coco', 'Pois chiches', 'Sauce tomate', 'Bouillon de légumes', 'Épices à tacos', 'Cari', 'Beurre', 'Œufs'];
    function vueGarde(d) {
      const parR = {};
      d.gm.forEach(function (g) { (parR[g.rayon] = parR[g.rayon] || []).push(g); });
      const pret = d.recettes.map(function (r) { return { r: r, m: aLaMaison(r, d.gm) }; })
        .filter(function (x) { return x.r.cles.length && x.m.part >= 0.5; })
        .sort(function (a, b) { return b.m.part - a.m.part; }).slice(0, 6);
      const deja = d.gm.map(function (g) { return g.cle; });
      return '<div class="card">' +
          '<div class="cu-recherche"><input id="cu-gm" type="text" placeholder="Ajouter (ex. lentilles corail)" maxlength="80"><button type="button" class="btn-primary btn-small" data-cu-action="ajout-gm">Ajouter</button></div>' +
          '<div class="chips cu-chips">' + BASES_RAPIDES.filter(function (b) { return deja.indexOf(cle(b)) === -1; }).map(function (b) {
            return '<button type="button" class="chip" data-cu-gm-rapide="' + e(b) + '">' + ICO('plus') + ' ' + e(b) + '</button>';
          }).join('') + '</div>' +
        '</div>' +
        (d.gm.length ? ORDRE_RAYONS.filter(function (r) { return parR[r]; }).map(function (r) {
          return '<div class="card"><p class="card-label">' + e(r) + '</p>' + parR[r].map(function (g) {
            return '<div class="list-item"><div class="item-text"><div class="item-title" style="font-weight:500;">' + e(g.article) + '</div></div>' +
              '<button type="button" class="btn-icon" data-cu-gm-retirer="' + e(g.id) + '" aria-label="Retirer ' + e(g.article) + '">' + ICO('fermer') + '</button></div>';
          }).join('') + '</div>';
        }).join('') : '<div class="card">' + ctx.vide('Le garde-manger est vide. Ajoute ce que tu as à la maison : la liste d\'épicerie le sautera.') + '</div>') +
        '<h3 class="section-title">Que cuisiner avec ce que j\'ai</h3><div class="card">' +
          (pret.length ? pret.map(function (x) {
            const manque = x.r.cles.filter(function (k) { return x.m.ok.indexOf(k) === -1; });
            const noms = x.r.items.filter(function (it) { return manque.indexOf(it.cle) !== -1; }).map(function (it) { return it.nom; });
            return '<div class="list-item"><button type="button" class="item-text cu-lien" data-repas="' + e(x.r.id) + '"><span class="item-title">' + e(x.r.nom) + '</span>' +
              '<span class="item-meta">' + (noms.length ? 'Il manque : ' + e(noms.join(', ')) : 'Tout est à la maison') + '</span></button></div>';
          }).join('') : ctx.vide(d.gm.length ? 'Pas encore assez d\'ingrédients pour une recette complète.' : 'Ajoute quelques ingrédients pour voir les idées.')) +
        '</div>';
    }

    /* Une seule fois : ajoute les nouvelles colonnes à l'onglet Repas, avec les estimations faites d'après les photos. */
    let migration = false;
    async function migrer() {
      const t = S.raw && S.raw['Repas'];
      if (migration || !t || !t.length || t[0].indexOf('Catégorie') !== -1 || !ctx.Api.isLive()) return;
      migration = true;
      try {
        const res = await fetch('./donnees/estimations-repas.json', { cache: 'no-store' });
        const est = res.ok ? await res.json() : {};
        const h = t[0].slice();
        const nouv = ['Catégorie', 'Difficulté', 'Temps', 'Portions', 'Étoiles', 'Estimé', 'Version', 'Modifié le', 'Original', 'Source détail'];
        const cId = h.indexOf('ID'), cS = h.indexOf('Source');
        const l = [h.concat(nouv)].concat(t.slice(1).map(function (r) {
          const x = est[r[cId]] || ['Autre', '', ''];
          const r2 = r.slice(); while (r2.length < h.length) r2.push('');
          const src = String(r2[cS] || '');
          if (cS !== -1 && (src === 'Photo' || !src)) r2[cS] = 'Mes recettes';
          const por = x[0] === 'Dessert' ? 8 : x[0] === 'Déjeuner' ? 2 : 4;
          return r2.concat([x[0], x[1], x[2], por, '', est[r[cId]] ? 'oui' : 'non', 'auto', '', '', src === 'Photo' ? 'Photo' : '']);
        }));
        const data = await ctx.Api.mutate('remplacerOnglet', { onglet: 'Repas', lignes: l });
        ctx.setData(data);
        ctx.showToast('Recettes enrichies : catégorie, temps et difficulté');
      } catch (err) { migration = false; try { console.warn('[MPP cuisine] migration', err); } catch (_) {} }
    }

    function rendre() {
      lireCaches();
      setTimeout(migrer, 0);
      const d = donnees();
      return vueOnglets() + (C.vue === 'semaine' ? vueSemaine(d) : C.vue === 'garde' ? vueGarde(d) : vueRecettes(d));
    }

    /* ------------------------------------------------------------- fiche */
    function rendreFiche(id) {
      const d = donnees();
      const r = d.recettes.find(function (x) { return x.id === id; });
      if (!r) return '';
      const choisi = d.sel.indexOf(r) !== -1;
      const voisins = d.recettes.filter(function (x) { return x !== r; }).map(function (x) { return { r: x, c: enCommun(r, x) }; })
        .filter(function (x) { return x.c.length >= 2; }).sort(function (a, b) { return b.c.length - a.c.length; }).slice(0, 4);
      const gc = d.gm.map(function (g) { return g.cle; });
      const orig = C.voirOriginal && r.original;
      const ingAff = orig ? (r.original.ingredients || []) : r.ingredients;
      const etaAff = orig ? (r.original.etapes || []) : r.etapes;
      const sp = speciauxPourRecettes([r]);
      return (
        '<header class="topbar"><div class="topbar-row">' +
          '<button class="btn-back" type="button" data-repas="">‹ Alimentation</button>' +
          '<h2 class="topbar-title">Fiche repas</h2>' +
          '<div class="header-icons">' + ctx.talkIcon() + '</div>' +
        '</div></header>' +
        ctx.renderDemoBanner() +
        (r.photo ? '<div class="fiche-photo" data-photo-id="' + e(r.photo) + '" style="' + ctx.photoStyle(r.photo, true) + '"></div>' : '') +
        (r.version === 'modifiee'
          ? '<div class="cu-version cu-version-modif">' + ICO('crayon') + '<span><strong>Ma version</strong>, modifiée le ' + e(dateCourte(r.modifieLe)) + '</span>' +
              (r.original ? '<button type="button" class="lien-btn" data-cu-action="original">' + (C.voirOriginal ? 'Voir ma version' : 'Voir l\'original') + '</button>' : '') + '</div>'
          : '<div class="cu-version">' + ICO('photo') + '<span><strong>Recette automatique</strong>' + (r.depuisPhoto ? ', déduite d\'une photo' : '') + '. À corriger au besoin.</span></div>') +
        (orig ? '<p class="sub-note cu-orig-note">Tu regardes la recette d\'origine, avant tes changements.</p>' : '') +
        '<div class="card">' +
          '<h3 style="margin:0 0 4px;">' + e(orig ? (r.original.nom || r.nom) : r.nom) + '</h3>' +
          (r.description ? '<p class="sub-note" style="margin:0 0 8px;">' + e(r.description) + '</p>' : '') +
          '<div class="cu-fiche-meta">' +
            '<span>' + e(r.categorie) + '</span>' +
            (r.temps ? '<span>' + r.temps + ' min</span>' : '') +
            (r.difficulte ? '<span>' + e(r.difficulte) + '</span>' : '') +
            '<span>' + r.portions + ' portions</span>' +
            (urlSource(r) ? '<a class="cu-src-lien" href="' + e(urlSource(r)) + '" target="_blank" rel="noopener">' + e(r.source) + '</a>' : '<span>' + e(r.source) + (typeSource(r) === 'personne' ? ' (personne)' : '') + '</span>') +
          '</div>' +
          (r.estime ? '<p class="sub-note" style="margin:4px 0 0;">Temps, difficulté et catégorie estimés.</p>' : '') +
          '<div class="cu-note-ligne"><span class="card-label" style="margin:0;">Ma note</span>' + etoiles(r.etoiles, r.id) + '</div>' +
          '<p class="sub-note" style="margin:6px 0 0;">' + (r.derniere ? 'Faite la dernière fois ' + e(depuis(r.derniere)) + ' (' + e(dateCourte(r.derniere)) + ').' : 'Pas encore notée dans l\'historique.') + '</p>' +
          '<div class="modal-actions cu-actions">' +
            '<button type="button" class="btn-primary" data-cu-cuisine="' + e(r.id) + '">' + ICO('pot') + ' Mode cuisine</button>' +
            '<button type="button" class="btn-secondary" data-cu-choisir="' + e(r.id) + '" aria-pressed="' + choisi + '">' + (choisi ? ICO('cochee') + ' Dans ma semaine' : ICO('plus') + ' Choisir pour la semaine') + '</button>' +
            '<button type="button" class="btn-ghost" data-cu-fait="' + e(r.id) + '">Je l\'ai fait aujourd\'hui</button>' +
          '</div>' +
        '</div>' +
        (sp.length ? '<div class="card cu-spec-fiche"><p class="card-label">En spécial cette semaine</p>' + sp.map(function (s) {
          return '<div class="item-meta">' + e(s.nom) + ' : ' + e(s.offre.nom) + ', ' + e(argent(s.offre.prix)) + ' chez ' + e(s.offre.magasin) + (s.offre.rabais ? ' (−' + s.offre.rabais + ' %)' : '') + '</div>';
        }).join('') + '</div>' : '') +
        '<div class="card">' +
          '<p class="card-label">Ingrédients</p>' +
          (ingAff.length ? '<ul class="fiche-liste">' + ingAff.map(function (x) {
            const k = morceaux(x).map(function (mc) { return cle(mc.nom); });
            const dispo = k.length && k.every(function (c) { return gc.indexOf(c) !== -1 || estBase(c); }) && k.some(function (c) { return gc.indexOf(c) !== -1; });
            return '<li>' + e(x) + (dispo ? ' <span class="cu-maison">à la maison</span>' : '') + '</li>';
          }).join('') + '</ul>' : ctx.vide('Pas encore décrits.')) +
          '<p class="card-label" style="margin-top:12px;">Étapes</p>' +
          (etaAff.length ? '<ol class="fiche-liste">' + etaAff.map(function (x) { return '<li>' + e(x) + '</li>'; }).join('') + '</ol>' : ctx.vide('Pas d\'étapes notées.')) +
          (r.notes && !orig ? '<p class="sub-note" style="margin:10px 0 0;">' + e(r.notes) + '</p>' : '') +
          (orig ? '' : '<div class="modal-actions cu-actions">' +
            '<button type="button" class="btn-secondary" data-cu-modif-mots="' + e(r.id) + '">' + ICO('micro') + ' Changer en mots ou à la voix</button>' +
            '<button type="button" class="btn-ghost" data-edit-repas="' + e(r.id) + '">' + ICO('crayon') + ' Modifier la fiche</button>' +
          '</div>') +
        '</div>' +
        (voisins.length ? '<div class="card"><p class="card-label">Partage ses ingrédients avec</p>' + voisins.map(function (v) {
          const noms = r.items.filter(function (it) { return v.c.indexOf(it.cle) !== -1; }).map(function (it) { return it.nom.toLowerCase(); });
          return '<div class="list-item"><button type="button" class="item-text cu-lien" data-repas="' + e(v.r.id) + '"><span class="item-title">' + e(v.r.nom) + '</span><span class="item-meta">' + v.c.length + ' en commun : ' + e(noms.join(', ')) + '</span></button></div>';
        }).join('') + '<p class="sub-note">Les cuisiner la même semaine allège la liste d\'épicerie.</p></div>' : '')
      );
    }

    /* ------------------------------------------------ modale de modification */
    function instantane(r) { return JSON.stringify({ nom: r.nom, ingredients: r.ingredients, etapes: r.etapes, notes: r.notes, date: isoJour() }); }
    async function enregistrerContenu(r, nouveau, msg) {
      const v = {};
      const change = nouveau.nom !== r.nom || nouveau.ingredients.join('\n') !== r.ingredients.join('\n') || nouveau.etapes.join('\n') !== r.etapes.join('\n');
      v['Nom'] = nouveau.nom; v['Ingrédients'] = nouveau.ingredients.join('\n'); v['Étapes'] = nouveau.etapes.join('\n');
      if (nouveau.notes !== undefined) v['Notes'] = nouveau.notes;
      if (change) {
        if (r.version !== 'modifiee' || !r.original) v['Original'] = instantane(r);
        v['Version'] = 'modifiée';
        v['Modifié le'] = isoJour();
        v['Analysé'] = 'oui';
      }
      ['Catégorie', 'Difficulté', 'Temps', 'Portions', 'Source', 'Source détail'].forEach(function (k) { if (nouveau[k] !== undefined) v[k] = nouveau[k]; });
      if (nouveau.metaChangee) v['Estimé'] = 'non';
      await majRecette(r.id, v, msg);
    }

    function ouvrirModif(id) {
      const d = donnees();
      const r = d.recettes.find(function (x) { return x.id === id; });
      if (!r) return;
      const cats = [];
      d.recettes.forEach(function (x) { if (cats.indexOf(x.categorie) === -1) cats.push(x.categorie); });
      ['Pizza', 'Pâtes', 'Bol et sauté', 'Mexicain', 'Burger et sandwich', 'Salade-repas', 'Soupe', 'Mijoté et réconfort', 'Déjeuner', 'Dessert'].forEach(function (c) { if (cats.indexOf(c) === -1) cats.push(c); });
      const sel = function (idc, liste, val) { return '<select id="' + idc + '">' + liste.map(function (o) { return '<option' + (o === val ? ' selected' : '') + '>' + e(o) + '</option>'; }).join('') + '</select>'; };
      ctx.openModal(
        '<h3 style="margin:0 0 10px;">Modifier la fiche</h3>' +
        '<div class="field"><label for="rep-nom">Nom</label><input id="rep-nom" type="text" value="' + e(r.nom) + '"></div>' +
        '<div class="cu-champs2">' +
          '<div class="field"><label for="rep-cat">Catégorie</label>' + sel('rep-cat', cats, r.categorie) + '</div>' +
          '<div class="field"><label for="rep-dif">Difficulté</label>' + sel('rep-dif', ['simple', 'moyenne', 'élaborée'], r.difficulte || 'simple') + '</div>' +
          '<div class="field"><label for="rep-tps">Temps (min)</label><input id="rep-tps" type="number" min="0" step="5" value="' + (r.temps || '') + '"></div>' +
          '<div class="field"><label for="rep-por">Portions</label><input id="rep-por" type="number" min="1" step="1" value="' + (r.portions || 4) + '"></div>' +
          '<div class="field cu-pleine"><label for="rep-src">Source</label><select id="rep-src">' +
            sourcesDe(d.recettes).map(function (o) { return '<option value="' + e(o) + '"' + (o === r.source ? ' selected' : '') + '>' + e(o) + '</option>'; }).join('') +
            '<option value="__site">Nouveau site web…</option><option value="__livre">Nouveau livre de recettes…</option><option value="__pers">Nouvelle personne…</option><option value="__autre">Autre source…</option>' +
          '</select></div>' +
          '<div id="rep-src-new" class="cu-pleine" hidden>' +
            '<div class="field"><label for="rep-src-nom" id="rep-src-nom-l">Nom</label><input id="rep-src-nom" type="text" maxlength="60"></div>' +
            '<div class="field" id="rep-src-url-f" hidden><label for="rep-src-url">Adresse du site (facultatif)</label><input id="rep-src-url" type="url" inputmode="url" placeholder="https://www.ricardocuisine.com/…"></div>' +
          '</div>' +
        '</div>' +
        '<div class="field"><label for="rep-ing">Ingrédients (un par ligne)</label><textarea id="rep-ing" rows="7">' + e(r.ingredients.join('\n')) + '</textarea></div>' +
        '<div class="field"><label for="rep-eta">Étapes (une par ligne)</label><textarea id="rep-eta" rows="6">' + e(r.etapes.join('\n')) + '</textarea></div>' +
        '<div class="field"><label for="rep-not">Notes</label><textarea id="rep-not" rows="2">' + e(r.notes) + '</textarea></div>' +
        '<p class="sub-note">Si tu changes le nom, les ingrédients ou les étapes, la fiche devient « Ma version » et l\'original reste consultable.</p>' +
        '<div class="modal-actions"><button type="button" class="btn-primary" id="rep-save">Enregistrer</button><button type="button" class="btn-ghost" id="mod-close">Annuler</button></div>'
      );
      document.getElementById('mod-close').onclick = ctx.closeModal;
      const srcSel = document.getElementById('rep-src');
      srcSel.onchange = function () {
        const v = srcSel.value, nouv = v.indexOf('__') === 0;
        document.getElementById('rep-src-new').hidden = !nouv;
        document.getElementById('rep-src-url-f').hidden = v !== '__site';
        document.getElementById('rep-src-nom-l').textContent = v === '__site' ? 'Nom du site (ex. Ricardo)' : v === '__livre' ? 'Titre du livre' : v === '__pers' ? 'Nom de la personne' : 'Nom de la source';
        if (nouv) document.getElementById('rep-src-nom').focus();
      };
      document.getElementById('rep-save').onclick = async function () {
        const val = function (i) { return document.getElementById(i).value; };
        let source = val('rep-src'), detail = r.sourceDetail;
        if (source.indexOf('__') === 0) {
          const nom = val('rep-src-nom').trim();
          if (!nom) { document.getElementById('rep-src-nom').focus(); ctx.showToast('Écris le nom de la source.'); return; }
          const url = val('rep-src-url').trim();
          detail = source === '__site' ? 'Site web' + (/^https:\/\//i.test(url) ? ' : ' + url : (url ? ' : https://' + url.replace(/^http:\/\//i, '') : '')) : source === '__pers' ? 'Personne' : source === '__livre' ? 'Livre' : '';
          source = nom;
        } else if (source !== r.source) {
          const autre = d.recettes.find(function (x) { return x.source === source; });
          detail = autre ? autre.sourceDetail : '';
        }
        const meta = { 'Catégorie': val('rep-cat'), 'Difficulté': val('rep-dif'), 'Temps': val('rep-tps'), 'Portions': val('rep-por'), 'Source': source, 'Source détail': detail };
        const metaChangee = meta['Catégorie'] !== r.categorie || meta['Difficulté'] !== r.difficulte || Number(meta['Temps']) !== r.temps;
        const nouveau = Object.assign({
          nom: val('rep-nom').trim() || r.nom,
          ingredients: val('rep-ing').split('\n').map(function (x) { return x.trim(); }).filter(Boolean),
          etapes: val('rep-eta').split('\n').map(function (x) { return x.trim(); }).filter(Boolean),
          notes: val('rep-not').trim(), metaChangee: metaChangee
        }, meta);
        ctx.closeModal();
        await enregistrerContenu(r, nouveau, 'Fiche enregistrée');
      };
    }

    /* Changer en mots ou à la voix : la dictée remplit la consigne, Claude propose, Jonathan valide. */
    let dictee = null;
    async function ouvrirModifMots(id) {
      const d = donnees();
      const r = d.recettes.find(function (x) { return x.id === id; });
      if (!r) return;
      ctx.openModal(
        '<h3 style="margin:0 0 6px;">Changer la recette</h3>' +
        '<p class="sub-note" style="margin:0 0 10px;">Dis ou écris ce que tu changes. Ex. « J\'ai remplacé la crème par du lait de coco et ajouté des pois chiches. »</p>' +
        '<div class="field"><textarea id="cu-consigne" rows="4" placeholder="Ce que je change…"></textarea></div>' +
        '<div class="modal-actions"><button type="button" class="btn-secondary" id="cu-micro" hidden>' + ICO('micro') + ' Parler</button>' +
          '<button type="button" class="btn-primary" id="cu-appliquer">Proposer la nouvelle version</button><button type="button" class="btn-ghost" id="mod-close">Annuler</button></div>' +
        '<div id="cu-propo"></div>'
      );
      document.getElementById('mod-close').onclick = function () { if (dictee) { try { dictee.stop(); } catch (_) {} } ctx.closeModal(); };
      const ta = document.getElementById('cu-consigne');
      const bm = document.getElementById('cu-micro');
      try {
        const dc = ctx.Api.dictee ? ctx.Api.dictee() : null;
        if (dc && bm) {
          dictee = dc;
          bm.hidden = false;
          let base = '', ecoute = false;
          dc.onPartial(function (x) { ta.value = (base + ' ' + x.text).trim(); });
          dc.onFinal(function (x) { base = (base + ' ' + x.text).trim(); ta.value = base; });
          dc.onState(function (x) { ecoute = x.state === 'listening'; bm.innerHTML = ecoute ? ICO('point') + ' J\'écoute… (toucher pour arrêter)' : ICO('micro') + ' Parler'; });
          bm.onclick = function () {
            if (ecoute) { dc.stop().catch(function () {}); return; }
            base = ta.value.trim();
            dc.start().catch(function (err) { if (err && err.code === 'not_granted') bm.hidden = true; ctx.showToast('Micro non disponible : écris le changement.'); });
          };
        }
      } catch (_) {}
      document.getElementById('cu-appliquer').onclick = async function () {
        const consigne = ta.value.trim();
        const zone = document.getElementById('cu-propo');
        if (!consigne) { ta.focus(); return; }
        let sample = null;
        try { sample = global.claude && global.claude.use ? await global.claude.use('sample') : null; } catch (_) {} // seulement dans l'artefact Claude
        if (!sample) { zone.innerHTML = '<p class="sub-note">La réécriture par Claude n\'est pas offerte dans l\'app du téléphone. Utilise « Modifier la fiche » pour changer à la main.</p>'; return; }
        zone.innerHTML = '<p class="sub-note">Claude prépare la nouvelle version…</p>';
        const demande = 'Tu modifies une recette végétarienne en français du Québec. Applique seulement le changement demandé, garde le reste tel quel. ' +
          'Réponds en JSON : {"nom": string, "ingredients": [string], "etapes": [string], "resume": string (une phrase sur ce qui a changé)}. ' +
          'Un ingrédient par élément, une étape par élément. Aucune viande ni poisson.\n\nRecette actuelle :\n' +
          JSON.stringify({ nom: r.nom, ingredients: r.ingredients, etapes: r.etapes }) + '\n\nChangement demandé :\n' + consigne;
        try {
          const p = await sample.json(demande, { modelTier: 'quick', cache: false });
          if (!p || !Array.isArray(p.ingredients) || !Array.isArray(p.etapes)) throw new Error('réponse incomplète');
          const nouveau = { nom: String(p.nom || r.nom).slice(0, 120), ingredients: p.ingredients.map(String).filter(Boolean), etapes: p.etapes.map(String).filter(Boolean) };
          zone.innerHTML = '<div class="cu-apercu">' +
            (p.resume ? '<p class="sub-note" style="margin-top:0;">' + e(p.resume) + '</p>' : '') +
            '<p class="card-label">' + e(nouveau.nom) + '</p>' +
            '<p class="card-label">Ingrédients</p><ul class="fiche-liste">' + nouveau.ingredients.map(function (x) { return '<li' + (r.ingredients.indexOf(x) === -1 ? ' class="cu-nouveau"' : '') + '>' + e(x) + '</li>'; }).join('') + '</ul>' +
            '<p class="card-label">Étapes</p><ol class="fiche-liste">' + nouveau.etapes.map(function (x) { return '<li' + (r.etapes.indexOf(x) === -1 ? ' class="cu-nouveau"' : '') + '>' + e(x) + '</li>'; }).join('') + '</ol>' +
            '<div class="modal-actions"><button type="button" class="btn-primary" id="cu-garder">Garder cette version</button></div></div>';
          document.getElementById('cu-garder').onclick = async function () {
            ctx.closeModal();
            await enregistrerContenu(r, Object.assign({ notes: r.notes }, nouveau), 'Ta version est enregistrée');
          };
        } catch (err) {
          zone.innerHTML = '<p class="sub-note">' + e(err && err.code === 'rate_limited' ? 'Trop de demandes pour l\'instant, réessaie dans une minute.' : 'La proposition n\'a pas marché (' + ((err && (err.message || err.code)) || 'erreur') + '). Tu peux réessayer ou modifier à la main.') + '</p>';
        }
      };
    }

    /* ------------------------------------------------------ liste : ingrédients par recette */
    /** Quantité d'un ingrédient dans une recette, si la ligne la donne. */
    function quantiteDans(r, k) {
      const it = r.items.find(function (x) { return x.cle === k; });
      return it && it.q ? it.q : null;
    }
    /** Estimation de la quantité totale pour un ingrédient présent dans plusieurs recettes. */
    function estimerQuantite(recs, k) {
      const qs = recs.map(function (r) { return quantiteDans(r, k); });
      const connues = qs.filter(Boolean);
      if (!connues.length) return recs.length > 1 ? 'pour ' + recs.length + ' recettes' : '';
      const parU = {};
      connues.forEach(function (q) { parU[q.u] = (parU[q.u] || 0) + q.n; });
      const txt = Object.keys(parU).map(function (u) { return joliNombre(parU[u]) + (u ? ' ' + pluriel(u, parU[u]) : ''); }).join(' + ');
      const sans = qs.length - connues.length;
      return '≈ ' + txt + (sans ? ' + ' + sans + ' sans quantité' : '');
    }

    function ouvrirFaireListe() {
      const d = donnees();
      if (!d.sel.length) return;
      const gc = d.gm.map(function (g) { return g.cle; });
      // État partagé par clé : coché = à acheter. Les bases et le garde-manger partent décochés.
      const achat = {};
      const nomDe = {};
      d.sel.forEach(function (r) { r.items.forEach(function (it) {
        if (achat[it.cle] == null) achat[it.cle] = !(it.base || gc.indexOf(it.cle) !== -1);
        if (!nomDe[it.cle]) nomDe[it.cle] = it.nom;
      }); });
      const recDe = {};
      d.sel.forEach(function (r) { r.items.forEach(function (it) { (recDe[it.cle] = recDe[it.cle] || []).push(r); }); });
      const extras = [];
      const avant = lireEpicerie(S.raw || {}).filter(function (a) { return !a.coche; }).length;

      function ligneIng(it) {
        const k = it.cle;
        const n = recDe[k].length;
        const note = gc.indexOf(k) !== -1 ? 'garde-manger' : it.base ? 'de base' : '';
        return '<label class="cu-ing-l"><input type="checkbox" data-cu-ing-cle="' + e(k) + '"' + (achat[k] ? ' checked' : '') + '> ' +
          '<span>' + e(it.nom) + (n > 1 ? ' <span class="cu-ing-comm">aussi dans ' + (n - 1) + ' autre' + (n > 2 ? 's' : '') + '</span>' : '') +
          (note ? ' <span class="muted">(' + note + ')</span>' : '') + '</span></label>';
      }
      function compte() {
        return Object.keys(achat).filter(function (k) { return achat[k]; }).length + extras.length;
      }
      function corps() {
        return '<h3 style="margin:0 0 6px;">Faire la liste</h3>' +
          '<p class="sub-note" style="margin:0 0 8px;">Décoche ce que tu ne veux pas acheter. Un ingrédient décoché l\'est dans toutes les recettes.</p>' +
          d.sel.map(function (r) {
            return '<div class="cu-ing-rec"><div class="cu-ing-titre">' + e(r.nom) + '</div>' +
              (r.items.length ? r.items.map(ligneIng).join('') : '<p class="sub-note">Aucun ingrédient lu.</p>') + '</div>';
          }).join('') +
          '<div class="cu-ing-rec"><div class="cu-ing-titre">Autres articles</div>' +
            extras.map(function (x, i) { return '<div class="cu-ing-l"><span>' + e(x.nom) + '</span> <button type="button" class="btn-ghost btn-mini" data-cu-extra-ret="' + i + '" aria-label="Retirer ' + e(x.nom) + '">' + ICO('fermer') + '</button></div>'; }).join('') +
            '<form id="cu-extra-f" class="cu-extra"><input type="text" id="cu-extra-in" placeholder="Ex. : café, papier essuie-tout" autocomplete="off">' +
            '<button type="submit" class="btn-secondary">Ajouter</button></form></div>' +
          (avant ? '<p class="sub-note">La liste actuelle a encore ' + avant + ' article' + (avant > 1 ? 's' : '') + ' pas coché' + (avant > 1 ? 's' : '') + '.</p>' : '') +
          '<div class="modal-actions">' +
            '<button type="button" class="btn-primary" id="cu-liste-remp">' + (avant ? 'Remplacer la liste' : 'Créer la liste') + ' (' + compte() + ')</button>' +
            (avant ? '<button type="button" class="btn-secondary" id="cu-liste-ajout">Ajouter à la liste</button>' : '') +
            '<button type="button" class="btn-ghost" id="mod-close">Annuler</button>' +
          '</div>';
      }
      function lier() {
        document.getElementById('mod-close').onclick = ctx.closeModal;
        document.querySelectorAll('[data-cu-ing-cle]').forEach(function (c) {
          c.onchange = function () {
            const k = c.getAttribute('data-cu-ing-cle');
            achat[k] = c.checked;
            document.querySelectorAll('[data-cu-ing-cle]').forEach(function (o) { if (o.getAttribute('data-cu-ing-cle') === k) o.checked = c.checked; });
            const b = document.getElementById('cu-liste-remp');
            if (b) b.textContent = (avant ? 'Remplacer la liste' : 'Créer la liste') + ' (' + compte() + ')';
          };
        });
        document.querySelectorAll('[data-cu-extra-ret]').forEach(function (b) {
          b.onclick = function () { extras.splice(Number(b.getAttribute('data-cu-extra-ret')), 1); redessiner(); };
        });
        document.getElementById('cu-extra-f').onsubmit = function (ev) {
          ev.preventDefault();
          const v = document.getElementById('cu-extra-in').value;
          morceaux(v).forEach(function (mc) { const n = mc.nom;
            const k = cle(n);
            if (!k) return;
            if (achat[k] != null) { achat[k] = true; return; }
            if (!extras.some(function (x) { return x.cle === k; })) extras.push({ cle: k, nom: maj1(n), rayon: rayonDe(k), pour: [] });
          });
          redessiner();
          const i = document.getElementById('cu-extra-in'); if (i) i.focus();
        };
        document.getElementById('cu-liste-remp').onclick = function () { go('remplacer'); };
        const aj = document.getElementById('cu-liste-ajout');
        if (aj) aj.onclick = function () { go('ajouter'); };
      }
      function redessiner() {
        const box = document.querySelector('.cu-faire-liste');
        if (box) { box.innerHTML = corps(); lier(); }
      }
      const go = async function (mode) {
        const articles = Object.keys(achat).filter(function (k) { return achat[k]; }).map(function (k) {
          const q = estimerQuantite(recDe[k], k);
          return { cle: k, nom: nomDe[k] + (q && (recDe[k].length > 1 || q.indexOf('≈') === 0) ? ' (' + q + ')' : ''), rayon: rayonDe(k), pour: recDe[k].map(function (r) { return r.nom; }) };
        }).concat(extras).sort(function (a, b) {
          return ORDRE_RAYONS.indexOf(a.rayon) - ORDRE_RAYONS.indexOf(b.rayon) || a.nom.localeCompare(b.nom, 'fr');
        });
        ctx.closeModal();
        await ecrireListe(articles, mode);
        C.prix = null;
      };
      ctx.openModal('<div class="cu-faire-liste">' + corps() + '</div>');
      lier();
    }

    async function mettreAuPlan() {
      const d = donnees();
      const t = ongletOuVide('Plan semaine', ['Date', 'Moment', 'Repas', 'Notes']);
      const h = t[0];
      const cD = h.indexOf('Date'), cR = h.indexOf('Repas'), cM = h.indexOf('Moment');
      const pris = {};
      t.slice(1).forEach(function (r) { if (String(r[cM] || 'Souper') === 'Souper') pris[String(r[cD]).slice(0, 10)] = 1; });
      const deja = t.slice(1).map(function (r) { return r[cR]; });
      const aPlacer = d.sel.filter(function (r) { return deja.indexOf(r.nom) === -1; });
      let j = new Date(); let n = 0;
      for (let i = 0; i < 14 && n < aPlacer.length; i++) {
        const iso = isoJour(j);
        if (!pris[iso]) {
          const l = h.map(function (k) { return k === 'Date' ? iso : k === 'Moment' ? 'Souper' : k === 'Repas' ? aPlacer[n].nom : ''; });
          t.push(l); n++;
        }
        j = new Date(j.getTime() + 86400000);
      }
      if (!n) { ctx.showToast('Ces recettes sont déjà au plan.'); return; }
      await ecrireOnglet('Plan semaine', t, n + ' souper' + (n > 1 ? 's' : '') + ' au plan');
    }

    async function rangerCoches() {
      const ep = lireEpicerie(S.raw || {});
      const coches = ep.filter(function (a) { return a.coche; });
      if (!coches.length) return;
      const g = ongletOuVide('Garde-manger', ['ID', 'Article', 'Rayon', 'Ajouté le']);
      const deja = g.slice(1).map(function (r) { return cle(r[1]); });
      let n = 1; g.slice(1).forEach(function (r) { const m = /GM-(\d+)/.exec(r[0] || ''); if (m) n = Math.max(n, Number(m[1]) + 1); });
      coches.forEach(function (a) {
        const nom = a.article.replace(/\([^)]*\)/g, '').trim();
        if (deja.indexOf(cle(nom)) === -1) { g.push(['GM-' + n++, nom, a.rayon, isoJour()]); deja.push(cle(nom)); }
      });
      await ctx.runMutation('remplacerOnglet', { onglet: 'Garde-manger', lignes: g }, 'Rangés au garde-manger');
      const t = ongletOuVide('Épicerie', ['ID', 'Article', 'Rayon', 'Magasin', 'Coché', 'Nouveauté']);
      const cC = t[0].indexOf('Coché');
      await ecrireOnglet('Épicerie', [t[0]].concat(t.slice(1).filter(function (r) { return String(r[cC]).toLowerCase() !== 'oui'; })), 'Liste allégée');
    }

    async function mettreMagasin() {
      if (!C.prix || !C.prix.moinsCher) return;
      const t = ongletOuVide('Épicerie', ['ID', 'Article', 'Rayon', 'Magasin', 'Coché', 'Nouveauté']);
      const h = t[0];
      if (h.indexOf('Prix') === -1) { h.push('Prix'); t.slice(1).forEach(function (r) { r.push(''); }); }
      const cM = h.indexOf('Magasin'), cA = h.indexOf('Article'), cP = h.indexOf('Prix');
      t.slice(1).forEach(function (r) {
        r[cM] = C.prix.moinsCher;
        const lp = C.prix.articles[String(r[cA]).replace(/\([^)]*\)/g, '').trim()];
        if (lp && lp[C.prix.moinsCher]) r[cP] = lp[C.prix.moinsCher].prix;
      });
      await ecrireOnglet('Épicerie', t, 'Liste réglée sur ' + C.prix.moinsCher);
    }

    /* ------------------------------------------------------------- mode cuisine */
    const MC = { r: null, etape: 0, coches: {}, minuteurs: [], verrou: null, tic: null, onVis: null };
    function minutesDans(texte) {
      const m = /(\d+)\s*(?:à\s*(\d+)\s*)?min/i.exec(texte || '');
      return m ? Number(m[2] || m[1]) : 0;
    }
    async function acquerirVerrou() {
      try { if (navigator.wakeLock && !document.hidden) MC.verrou = await navigator.wakeLock.request('screen'); }
      catch (_) { MC.verrou = null; }
    }
    async function ouvrirCuisine(id) {
      const d = donnees();
      const r = d.recettes.find(function (x) { return x.id === id; });
      if (!r) return;
      MC.r = r; MC.etape = 0; MC.coches = {};
      await acquerirVerrou();
      if (!MC.onVis) {
        MC.onVis = function () {
          if (!document.hidden && document.body.classList.contains('cu-mode-cuisine')) acquerirVerrou();
        };
        document.addEventListener('visibilitychange', MC.onVis);
      }
      document.body.classList.add('cu-mode-cuisine');
      dessinerCuisine();
      clearInterval(MC.tic);
      MC.tic = setInterval(majMinuteurs, 1000);
    }
    function fermerCuisine() {
      if (MC.onVis) { document.removeEventListener('visibilitychange', MC.onVis); MC.onVis = null; }
      try { if (MC.verrou) MC.verrou.release(); } catch (_) {}
      MC.verrou = null;
      clearInterval(MC.tic);
      MC.minuteurs = [];
      const z = document.getElementById('cu-cuisine');
      if (z) z.remove();
      document.body.classList.remove('cu-mode-cuisine');
    }
    function bip() {
      try {
        const A = global.AudioContext || global.webkitAudioContext;
        const a = new A();
        [0, 0.35, 0.7].forEach(function (t) {
          const o = a.createOscillator(); const g = a.createGain();
          o.frequency.value = 660; o.connect(g); g.connect(a.destination);
          g.gain.setValueAtTime(0.25, a.currentTime + t); g.gain.exponentialRampToValueAtTime(0.001, a.currentTime + t + 0.3);
          o.start(a.currentTime + t); o.stop(a.currentTime + t + 0.3);
        });
      } catch (_) {}
      try { if (navigator.vibrate) navigator.vibrate([300, 150, 300]); } catch (_) {}
    }
    function majMinuteurs() {
      const z = document.getElementById('cu-minuteurs');
      if (!z) return;
      const now = Date.now();
      MC.minuteurs.forEach(function (m) { if (!m.fini && now >= m.fin) { m.fini = true; bip(); } });
      z.innerHTML = MC.minuteurs.map(function (m, i) {
        const s = Math.max(0, Math.round((m.fin - now) / 1000));
        return '<div class="cu-minuteur ' + (m.fini ? 'fini' : '') + '"><span>' + e(m.nom) + '</span><strong>' + (m.fini ? 'Terminé' : Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')) + '</strong>' +
          '<button type="button" class="btn-icon" data-mc-stop="' + i + '" aria-label="Arrêter">' + ICO('fermer') + '</button></div>';
      }).join('');
      z.querySelectorAll('[data-mc-stop]').forEach(function (b) { b.onclick = function () { MC.minuteurs.splice(Number(b.getAttribute('data-mc-stop')), 1); majMinuteurs(); }; });
    }
    function dessinerCuisine() {
      const r = MC.r;
      let z = document.getElementById('cu-cuisine');
      if (!z) { z = document.createElement('div'); z.id = 'cu-cuisine'; z.className = 'cu-cuisine'; z.setAttribute('role', 'dialog'); z.setAttribute('aria-label', 'Mode cuisine'); document.body.appendChild(z); }
      const n = r.etapes.length;
      const i = MC.etape;
      const dernier = i >= n;
      const txt = dernier ? '' : r.etapes[i];
      const min = minutesDans(txt);
      z.innerHTML =
        '<div class="cu-c-tete"><button type="button" class="btn-ghost" data-mc="fermer">' + ICO('fermer') + ' Quitter</button><span class="cu-c-titre">' + e(r.nom) + '</span></div>' +
        '<details class="cu-c-ing"' + (i === 0 ? ' open' : '') + '><summary>Ingrédients (' + Object.keys(MC.coches).length + ' / ' + r.ingredients.length + ' prêts)</summary>' +
          r.ingredients.map(function (x, k) { return '<button type="button" class="epicerie-item ' + (MC.coches[k] ? 'coche' : '') + '" data-mc-ing="' + k + '">' + (MC.coches[k] ? ICO('cochee') : ICO('case')) + ' ' + e(x) + '</button>'; }).join('') +
        '</details>' +
        '<div class="cu-c-etape">' +
          (dernier
            ? '<p class="cu-c-num">C\'est prêt</p><p class="cu-c-texte">Bon appétit.</p>' +
              '<button type="button" class="btn-primary" data-mc="fait">Noter dans l\'historique et quitter</button>'
            : (n ? '<p class="cu-c-num">Étape ' + (i + 1) + ' sur ' + n + '</p><p class="cu-c-texte">' + e(txt) + '</p>' : '<p class="cu-c-texte">Pas d\'étapes notées pour cette recette.</p>') +
              (min ? '<button type="button" class="btn-secondary" data-mc-min="' + min + '">' + ICO('orbite') + ' Minuteur ' + min + ' min</button>' : '')) +
        '</div>' +
        '<div id="cu-minuteurs" class="cu-minuteurs"></div>' +
        '<div class="cu-c-nav">' +
          '<button type="button" class="btn-secondary" data-mc="prec"' + (i === 0 ? ' disabled' : '') + '>‹ Précédente</button>' +
          (dernier ? '' : '<button type="button" class="btn-primary" data-mc="suiv">' + (i + 1 >= n ? 'Terminer' : 'Suivante ›') + '</button>') +
        '</div>' +
        (MC.verrou ? '' : '<p class="sub-note cu-c-note">L\'écran peut s\'éteindre ici : touche-le de temps en temps.</p>');
      z.querySelector('[data-mc="fermer"]').onclick = fermerCuisine;
      const p = z.querySelector('[data-mc="prec"]'); if (p) p.onclick = function () { MC.etape = Math.max(0, MC.etape - 1); dessinerCuisine(); };
      const s = z.querySelector('[data-mc="suiv"]'); if (s) s.onclick = function () { MC.etape = Math.min(n, MC.etape + 1); dessinerCuisine(); };
      const f = z.querySelector('[data-mc="fait"]'); if (f) f.onclick = async function () { const rr = MC.r; fermerCuisine(); await noterFait(rr, 'Mode cuisine'); };
      z.querySelectorAll('[data-mc-ing]').forEach(function (b) { b.onclick = function () { const k = b.getAttribute('data-mc-ing'); if (MC.coches[k]) delete MC.coches[k]; else MC.coches[k] = 1; dessinerCuisine(); z.querySelector('.cu-c-ing').open = true; }; });
      z.querySelectorAll('[data-mc-min]').forEach(function (b) {
        b.onclick = function () { const m = Number(b.getAttribute('data-mc-min')); MC.minuteurs.push({ nom: 'Étape ' + (i + 1), fin: Date.now() + m * 60000, fini: false }); majMinuteurs(); };
      });
      majMinuteurs();
    }

    /* ------------------------------------------------------------- liaisons */
    function lier() {
      const q = document.getElementById('cu-q');
      if (q) {
        q.oninput = function () {
          clearTimeout(lier._t);
          lier._t = setTimeout(function () {
            C.f.q = q.value; const pos = q.selectionStart;
            ctx.render();
            const n = document.getElementById('cu-q'); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (_) {} }
          }, 350);
        };
      }
      document.querySelectorAll('[data-cu-vue]').forEach(function (b) { b.onclick = function () { const v = b.getAttribute('data-cu-vue'); if (v !== C.vue && global.memoriserVue) global.memoriserVue(); C.vue = v; global.scrollTo(0, 0); ctx.render(); }; });
      document.querySelectorAll('[data-cu-fsel]').forEach(function (b) {
        b.onchange = function () { C.f[b.getAttribute('data-cu-fsel')] = b.value; ctx.render(); };
      });
      document.querySelectorAll('[data-cu-f]').forEach(function (b) {
        b.onclick = function () { const k = b.getAttribute('data-cu-f'); const v = b.getAttribute('data-v'); C.f[k] = C.f[k] === v ? '' : v; ctx.render(); };
      });
      document.querySelectorAll('[data-cu-q]').forEach(function (b) { b.onclick = function () { C.f.q = b.getAttribute('data-cu-q'); C.vue = 'recettes'; ctx.render(); }; });
      document.querySelectorAll('[data-cu-choisir]').forEach(function (b) { b.onclick = function () { basculerSelection(b.getAttribute('data-cu-choisir')); }; });
      document.querySelectorAll('[data-cu-note]').forEach(function (b) {
        b.onclick = function () {
          const id = b.getAttribute('data-cu-note'); const n = Number(b.getAttribute('data-n'));
          const r = donnees().recettes.find(function (x) { return x.id === id; });
          majRecette(id, { 'Étoiles': r && r.etoiles === n ? '' : n }, 'Note enregistrée');
        };
      });
      document.querySelectorAll('[data-cu-fait]').forEach(function (b) {
        b.onclick = function () { const r = donnees().recettes.find(function (x) { return x.id === b.getAttribute('data-cu-fait'); }); if (r) noterFait(r, ''); };
      });
      document.querySelectorAll('[data-cu-cuisine]').forEach(function (b) { b.onclick = function () { ouvrirCuisine(b.getAttribute('data-cu-cuisine')); }; });
      document.querySelectorAll('[data-cu-modif-mots]').forEach(function (b) { b.onclick = function () { ouvrirModifMots(b.getAttribute('data-cu-modif-mots')); }; });
      document.querySelectorAll('[data-edit-repas]').forEach(function (b) { b.onclick = function () { ouvrirModif(b.getAttribute('data-edit-repas')); }; });
      document.querySelectorAll('[data-cu-remplacer]').forEach(function (b) {
        b.onclick = function () {
          const d = donnees(); const id = b.getAttribute('data-cu-remplacer');
          const garde = C.suggestion.filter(function (x) { return x !== id; }).map(function (x) { return d.recettes.find(function (r) { return r.id === x; }); }).filter(Boolean);
          C.exclus = (C.exclus || []).concat([id]);
          const neuf = suggerer(filtrer(d.recettes, C.f, d.gm), 1, garde, C.exclus.concat(C.suggestion), d.gm, speciauxPourRecettes(d.recettes).map(function (s) { return s.cle; }));
          if (!neuf.length) { ctx.showToast('Plus d\'autre idée avec ces filtres.'); return; }
          C.suggestion = C.suggestion.map(function (x) { return x === id ? neuf[0].id : x; });
          ctx.render();
        };
      });
      document.querySelectorAll('[data-cu-gm-rapide]').forEach(function (b) { b.onclick = function () { ajouterGarde(b.getAttribute('data-cu-gm-rapide')); }; });
      document.querySelectorAll('[data-cu-gm-retirer]').forEach(function (b) { b.onclick = function () { retirerGarde(b.getAttribute('data-cu-gm-retirer')); }; });
      const nb = document.getElementById('cu-nb'); if (nb) nb.onchange = function () { C.nbSuggestion = Number(nb.value) || 5; };
      const gmIn = document.getElementById('cu-gm');
      if (gmIn) gmIn.onkeydown = function (ev) { if (ev.key === 'Enter' && gmIn.value.trim()) ajouterGarde(gmIn.value.trim()); };
      document.querySelectorAll('[data-cu-action]').forEach(function (b) {
        b.onclick = function () {
          const a = b.getAttribute('data-cu-action');
          const d = donnees();
          if (a === 'filtres') { C.filtresOuverts = !C.filtresOuverts; ctx.render(); }
          else if (a === 'effacer-filtres') { C.f = { q: C.f.q, diff: '', temps: '', eto: '', source: '', cat: '', tri: '' }; ctx.render(); }
          else if (a === 'relire-speciaux') lireSpeciaux(true);
          else if (a === 'original') { C.voirOriginal = !C.voirOriginal; ctx.render(); }
          else if (a === 'suggerer') {
            C.exclus = [];
            C.suggestion = suggerer(filtrer(d.recettes, C.f, d.gm), C.nbSuggestion, [], d.sel.map(function (r) { return r.id; }), d.gm, speciauxPourRecettes(d.recettes).map(function (s) { return s.cle; })).map(function (r) { return r.id; });
            ctx.render();
          } else if (a === 'garder-sug') {
            const ids = d.sel.map(function (r) { return r.id; }).concat(C.suggestion.filter(function (x) { return !d.sel.some(function (r) { return r.id === x; }); }));
            C.suggestion = null;
            setSelection(ids, 'Ajoutées à ma semaine');
          } else if (a === 'oublier-sug') { C.suggestion = null; ctx.render(); }
          else if (a === 'vider-sel') setSelection([], 'Sélection vidée');
          else if (a === 'faire-liste') ouvrirFaireListe();
          else if (a === 'au-plan') mettreAuPlan();
          else if (a === 'prix') comparerPrix(d.epicerie.filter(function (x) { return !x.coche; }), d.sel.reduce(function (s, r) { return s + (r.portions || 4); }, 0));
          else if (a === 'prix-assistant') {
            const articles = d.epicerie.filter(function (x) { return !x.coche; }).map(function (x) { return x.article; });
            if (!articles.length) { ctx.showToast('La liste est vide.'); return; }
            const demande = 'Compare les prix et spéciaux de la semaine pour ma liste d\'épicerie : ' + articles.join(', ') + '.';
            if (ctx.ouvrirAssistant) ctx.ouvrirAssistant(null, demande);
          }
          else if (a === 'magasin') mettreMagasin();
          else if (a === 'ranger') rangerCoches();
          else if (a === 'ajout-gm') { const v = (document.getElementById('cu-gm') || {}).value; if (v && v.trim()) ajouterGarde(v.trim()); }
        };
      });
    }

    return { rendre: rendre, rendreFiche: rendreFiche, lier: lier, ouvrirModif: ouvrirModif, fermerCuisine: fermerCuisine };
  }

  const api = { creer: creer, _test: { decouper: decouper, cle: cle, rayonDe: rayonDe, estBase: estBase, lireRecettes: lireRecettes, fusionner: fusionner, suggerer: suggerer, distincts: distincts } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.Cuisine = api;
})(typeof window !== 'undefined' ? window : globalThis);
