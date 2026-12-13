/* Lecture d'un export StayFree (CSV, ou tableur rendu en texte par Google Drive).
   Le format exact peut varier selon la version : on reconnaît trois dispositions.
   A : une ligne par appli, une colonne par jour ; B : une ligne par (jour, appli, durée) ; C : une ligne par jour avec le total. */
(function (global) {
  const MOIS = { jan: 1, janv: 1, feb: 2, fev: 2, 'fév': 2, mar: 3, mars: 3, apr: 4, avr: 4, may: 5, mai: 5, jun: 6, juin: 6, jul: 7, juil: 7, aug: 8, aout: 8, 'août': 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12, 'déc': 12 };
  const z = (n) => String(n).padStart(2, '0');
  let ordre = 'jm'; // jour/mois ou mois/jour pour les dates ambiguës, décidé pour tout le fichier
  function date(t) {
    const s = String(t || '').trim().toLowerCase().replace(/\./g, '');
    if (!s) return '';
    let m = /^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})/.exec(s);
    if (m) return m[1] + '-' + z(m[2]) + '-' + z(m[3]);
    m = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/.exec(s);
    if (m) {
      let a = Number(m[1]), b = Number(m[2]); const y = m[3].length === 2 ? '20' + m[3] : m[3];
      const mj = a > 12 ? false : (b > 12 ? true : ordre === 'mj');
      const jour = mj ? b : a, mois = mj ? a : b;
      return y + '-' + z(mois) + '-' + z(jour);
    }
    m = /(\d{1,2})\s+([a-zéû]+)\s+(\d{4})/.exec(s) || null;
    if (m && MOIS[m[2]]) return m[3] + '-' + z(MOIS[m[2]]) + '-' + z(m[1]);
    m = /([a-zéû]+)\s+(\d{1,2}),?\s+(\d{4})/.exec(s);
    if (m && MOIS[m[1].slice(0, 3)]) return m[3] + '-' + z(MOIS[m[1].slice(0, 3)]) + '-' + z(m[2]);
    return '';
  }
  /** Durée en minutes. unite : indice tiré de l'en-tête (ms, s, min, h). */
  function duree(t, unite) {
    const s = String(t == null ? '' : t).trim().toLowerCase().replace(',', '.');
    if (!s) return null;
    let m = /^(\d+):(\d{2}):(\d{2})$/.exec(s);
    if (m) return Number(m[1]) * 60 + Number(m[2]) + Number(m[3]) / 60;
    m = /^(\d+):(\d{2})$/.exec(s);
    if (m) return Number(m[1]) > 23 ? Number(m[1]) + Number(m[2]) / 60 : Number(m[1]) * 60 + Number(m[2]);
    if (/[a-z]/.test(s)) {
      const h = /(\d+(?:\.\d+)?)\s*h/.exec(s), mi = /(\d+(?:\.\d+)?)\s*m(?!s)/.exec(s), se = /(\d+(?:\.\d+)?)\s*s/.exec(s);
      if (h || mi || se) return (h ? Number(h[1]) * 60 : 0) + (mi ? Number(mi[1]) : 0) + (se ? Number(se[1]) / 60 : 0);
      return null;
    }
    const n = Number(s);
    if (!isFinite(n)) return null;
    if (unite === 'ms') return n / 60000;
    if (unite === 's') return n / 60;
    if (unite === 'h') return n * 60;
    if (unite === 'min') return n;
    return n > 86400 ? n / 60000 : (n > 1440 ? n / 60 : n);
  }
  function uniteDe(entete) {
    const e = String(entete || '').toLowerCase();
    if (/\bms\b|millis/.test(e)) return 'ms';
    if (/\(s\)|sec/.test(e)) return 's';
    if (/min/.test(e)) return 'min';
    if (/\(h\)|heure|hour/.test(e)) return 'h';
    return '';
  }
  function cellules(ligne) {
    const l = ligne.replace(/^\s*\|/, '').replace(/\|\s*$/, '');
    const sep = l.indexOf('\t') !== -1 ? '\t' : (l.indexOf('|') !== -1 ? '|' : (l.split(';').length > l.split(',').length ? ';' : ','));
    const out = []; let cur = '', q = false;
    for (let i = 0; i < l.length; i++) {
      const c = l[i];
      if (c === '"') { if (q && l[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
      else if (c === sep && !q) { out.push(cur.trim()); cur = ''; }
      else cur += c;
    }
    out.push(cur.trim());
    return out;
  }
  function choisirOrdre(texte) {
    const re = /\b(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})\b/g; let m, jm = 0, mj = 0;
    const auj = new Date(), proche = { jm: 0, mj: 0 };
    while ((m = re.exec(texte))) {
      const a = Number(m[1]), b = Number(m[2]), y = Number(m[3].length === 2 ? '20' + m[3] : m[3]);
      if (a > 12) jm++; else if (b > 12) mj++;
      else {
        proche.jm += Math.abs(new Date(y, b - 1, a) - auj) < Math.abs(new Date(y, a - 1, b) - auj) ? 1 : 0;
        proche.mj += Math.abs(new Date(y, a - 1, b) - auj) < Math.abs(new Date(y, b - 1, a) - auj) ? 1 : 0;
      }
    }
    return jm || mj ? (mj > jm ? 'mj' : 'jm') : (proche.mj > proche.jm ? 'mj' : 'jm');
  }
  function lire(texte) {
    ordre = choisirOrdre(String(texte || ''));
    const lignes = String(texte || '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !/^\|?\s*:?-{3,}/.test(l)).map(cellules)
      .filter((r) => r.filter(Boolean).length >= 2);
    if (lignes.length < 2) return [];
    const jours = {};
    const ajouter = (d, app, min, deverr) => {
      if (!d) return;
      const j = jours[d] = jours[d] || { date: d, total: null, apps: {}, deverrouillages: null };
      if (deverr !== undefined && deverr !== null) { j.deverrouillages = deverr; return; }
      if (min === null || !isFinite(min)) return;
      if (!app || /^total|^tous|^all|^appareil|^device/i.test(app)) j.total = (j.total || 0) + min;
      else j.apps[app] = (j.apps[app] || 0) + min;
    };
    // A : en-têtes de dates
    let iTete = -1;
    for (let i = 0; i < Math.min(lignes.length, 6); i++) if (lignes[i].filter((c) => date(c)).length >= 2) { iTete = i; break; }
    if (iTete !== -1) {
      const tete = lignes[iTete], unite = uniteDe(tete[0]);
      lignes.slice(iTete + 1).forEach((r) => {
        const nom = r[0];
        const deverr = /unlock|déverrouill|deverrouill|ouverture/i.test(nom);
        tete.forEach((h, k) => {
          const d = date(h);
          if (!d || k === 0) return;
          if (deverr) ajouter(d, '', null, Number(String(r[k]).replace(/\D/g, '')) || 0);
          else ajouter(d, nom, duree(r[k], unite));
        });
      });
    } else {
      const tete = lignes[0].map((h) => h.toLowerCase());
      const col = (re) => tete.findIndex((h) => re.test(h));
      const cD = col(/date|jour|day/), cA = col(/app|appli|nom|name|package/), cT = col(/usage|durée|duree|time|temps|duration|total/), cU = col(/unlock|déverrouill|deverrouill/);
      const corps = lignes.slice(1);
      if (cD !== -1 && cT !== -1) {
        corps.forEach((r) => {
          const d = date(r[cD]);
          ajouter(d, cA !== -1 ? r[cA] : '', duree(r[cT], uniteDe(lignes[0][cT])));
          if (cU !== -1 && r[cU]) ajouter(d, '', null, Number(String(r[cU]).replace(/\D/g, '')) || 0);
        });
      } else {
        // C : première colonne = date, deuxième = durée
        lignes.forEach((r) => { const d = date(r[0]); if (d) ajouter(d, '', duree(r[1], '')); });
      }
    }
    return Object.keys(jours).sort().map((d) => {
      const j = jours[d];
      const apps = Object.keys(j.apps).map((n) => ({ nom: n, min: j.apps[n] })).sort((a, b) => b.min - a.min);
      const somme = apps.reduce((a, x) => a + x.min, 0);
      const total = j.total !== null ? j.total : somme;
      const hm = (m) => (m >= 60 ? Math.floor(m / 60) + ' h ' + z(Math.round(m % 60)) : Math.round(m) + ' min');
      return { date: d, minutes: Math.round(total), deverrouillages: j.deverrouillages, applis: apps.slice(0, 3).map((a) => a.nom + ' ' + hm(a.min)).join(', ') };
    }).filter((j) => j.minutes > 0 || j.deverrouillages);
  }
  const api = { lire: lire, date: date, duree: duree };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.StayFree = api;
})(typeof window !== 'undefined' ? window : globalThis);
