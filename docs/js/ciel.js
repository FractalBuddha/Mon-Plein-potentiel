/* Le ciel de maintenant, vu vers le sud depuis Trois-Rivières (latitude et longitude des Réglages).
   Soleil et lune à leur vraie place (hauteur et azimut, formules de type SunCalc), phase de la lune
   orientée vers le soleil, lumière du paysage selon la hauteur du soleil, et météo du moment
   (nuages, pluie, neige, brouillard) et saison (neige au sol, feuillage). */
(function () {
  const RAD = Math.PI / 180, J2000 = 2451545, EPS = 23.4397 * RAD;
  const jours = (d) => d.valueOf() / 864e5 - 0.5 + 2440588 - J2000;
  const ra = (l, b) => Math.atan2(Math.sin(l) * Math.cos(EPS) - Math.tan(b) * Math.sin(EPS), Math.cos(l));
  const dec = (l, b) => Math.asin(Math.sin(b) * Math.cos(EPS) + Math.cos(b) * Math.sin(EPS) * Math.sin(l));
  const sid = (d, lw) => RAD * (280.16 + 360.9856235 * d) - lw;
  function horizon(H, phi, de) {
    return {
      az: Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(de) * Math.cos(phi)) + Math.PI, // depuis le nord, vers l'est
      alt: Math.asin(Math.sin(phi) * Math.sin(de) + Math.cos(phi) * Math.cos(de) * Math.cos(H))
    };
  }
  function coordSoleil(d) {
    const M = RAD * (357.5291 + 0.98560028 * d);
    const C = RAD * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
    const L = M + C + RAD * 102.9372 + Math.PI;
    return { ra: ra(L, 0), dec: dec(L, 0) };
  }
  function coordLune(d) {
    const L = RAD * (218.316 + 13.176396 * d), M = RAD * (134.963 + 13.064993 * d), F = RAD * (93.272 + 13.22935 * d);
    const l = L + RAD * 6.289 * Math.sin(M), b = RAD * 5.128 * Math.sin(F);
    return { ra: ra(l, b), dec: dec(l, b) };
  }
  function position(date, lat, lon, astre) {
    const lw = RAD * -lon, phi = RAD * lat, d = jours(date);
    const c = astre === 'lune' ? coordLune(d) : coordSoleil(d);
    const p = horizon(sid(d, lw) - c.ra, phi, c.dec);
    let alt = p.alt;
    if (astre === 'lune') alt += RAD * 0.017 / Math.tan(alt + RAD * 10.26 / (alt + RAD * 5.1)) - RAD * 0.95 * Math.cos(alt); // réfraction et parallaxe
    return { alt: alt / RAD, az: p.az / RAD };
  }
  /** Lever et coucher du jour (balayage par pas de 5 min, mis en cache par date et position). */
  const cacheSoleil = {};
  function soleil(jour, lat, lon) {
    const cle = jour.getFullYear() + '-' + (jour.getMonth() + 1) + '-' + jour.getDate() + '|' + Number(lat).toFixed(2) + '|' + Number(lon).toFixed(2);
    if (cacheSoleil[cle]) return cacheSoleil[cle];
    const debut = new Date(jour.getFullYear(), jour.getMonth(), jour.getDate());
    let lever = null, coucher = null, max = -90, prec = position(debut, lat, lon).alt;
    for (let m = 5; m <= 1440; m += 5) {
      const t = new Date(debut.getTime() + m * 6e4);
      const a = position(t, lat, lon).alt;
      if (prec < -0.833 && a >= -0.833 && !lever) lever = t;
      if (prec >= -0.833 && a < -0.833) coucher = t;
      max = Math.max(max, a);
      prec = a;
    }
    const res = { lever: lever || debut, coucher: coucher || debut, hauteurMidi: max };
    const ks = Object.keys(cacheSoleil);
    if (ks.length > 8) delete cacheSoleil[ks[0]];
    cacheSoleil[cle] = res;
    return res;
  }
  function lune(now) {
    const mois = 29.530588853;
    const age = (((now - Date.UTC(2000, 0, 6, 18, 14)) / 864e5) % mois + mois) % mois;
    return { age: age, eclairee: (1 - Math.cos(2 * Math.PI * age / mois)) / 2, croissante: age < mois / 2 };
  }
  let compteur = 0;
  function hm(d) { return d.getHours() + ' h ' + String(d.getMinutes()).padStart(2, '0'); }

  /* ---- couleurs ---- */
  function hex(c) { const n = parseInt(c.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
  function mix(a, b, t) { t = Math.max(0, Math.min(1, t)); const x = hex(a), y = hex(b); return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join(''); }
  // Ciel selon la hauteur du soleil : [hauteur, haut, bas]
  const CLES = [
    [-18, '#080C0B', '#0E1412'], [-10, '#0B1220', '#18202C'], [-4, '#18243A', '#6A4A44'],
    [0, '#2C3E58', '#C9774A'], [5, '#4A6A86', '#D9A070'], [14, '#5F8098', '#B9C3BC'], [40, '#5A84A3', '#C6D0CC']
  ];
  function couleursCiel(h) {
    if (h <= CLES[0][0]) return [CLES[0][1], CLES[0][2]];
    for (let i = 1; i < CLES.length; i++) {
      if (h <= CLES[i][0]) { const a = CLES[i - 1], b = CLES[i], t = (h - a[0]) / (b[0] - a[0]); return [mix(a[1], b[1], t), mix(a[2], b[2], t)]; }
    }
    return [CLES[CLES.length - 1][1], CLES[CLES.length - 1][2]];
  }
  /** Code météo WMO → nuages (0 à 1), précipitation, brouillard, orage. */
  function meteoDe(code) {
    const c = Number(code);
    if (!isFinite(c)) return { nuages: 0.15, type: '', brouillard: false, orage: false };
    if (c <= 0) return { nuages: 0, type: '' };
    if (c === 1) return { nuages: 0.2, type: '' };
    if (c === 2) return { nuages: 0.5, type: '' };
    if (c === 3) return { nuages: 0.95, type: '' };
    if (c === 45 || c === 48) return { nuages: 0.8, type: '', brouillard: true };
    if (c >= 51 && c <= 57) return { nuages: 0.9, type: 'bruine' };
    if ((c >= 61 && c <= 67) || (c >= 80 && c <= 82)) return { nuages: 0.95, type: c === 66 || c === 67 ? 'verglas' : 'pluie', fort: c === 65 || c === 82 };
    if ((c >= 71 && c <= 77) || c === 85 || c === 86) return { nuages: 0.95, type: 'neige', fort: c === 75 || c === 86 };
    if (c >= 95) return { nuages: 1, type: 'pluie', orage: true, fort: true };
    return { nuages: 0.4, type: '' };
  }
  function saisonDe(now, met, temp) {
    const m = now.getMonth() + 1;
    if (m === 12 || m <= 3 || (m === 11 && (met.type === 'neige' || (temp !== null && temp <= -2))) || (m === 4 && now.getDate() < 10)) return 'hiver';
    if (m <= 5) return 'printemps';
    if (m <= 8) return 'ete';
    return 'automne';
  }

  /**
   * now : maintenant ; lat, lon ; largeur en px ; meteo : { code, temp } (facultatif).
   */
  function dessiner(now, lat, lon, largeur, meteo) {
    const W = Math.max(300, Math.round(largeur)), H = 168, hor = H - 60, pad = 18;
    const u = 'c' + (++compteur);
    let s = 7;
    const rnd = function () { s = s * 16807 % 2147483647; return (s - 1) / 2147483646; };
    const met = meteoDe(meteo && meteo.code);
    const temp = meteo && isFinite(meteo.temp) ? Number(meteo.temp) : null;
    const saison = saisonDe(now, met, temp);
    const sol = position(now, lat, lon, 'soleil');
    const lun = position(now, lat, lon, 'lune');
    const L = lune(now);
    const jourInfo = soleil(now, lat, lon);
    const nb = met.nuages;
    // Vue vers le sud : azimut 50° (nord-est) à gauche, 310° (nord-ouest) à droite
    const AZ0 = 50, AZ1 = 310, ALTMAX = 72;
    const px = (az) => pad + (az - AZ0) / (AZ1 - AZ0) * (W - 2 * pad);
    const py = (alt) => hor - (alt / ALTMAX) * (hor - 14);
    const visible = (p) => p.alt > -1 && p.az > AZ0 - 5 && p.az < AZ1 + 5;

    // Lumière : 0 la nuit, 1 en plein jour, atténuée par les nuages
    const jourF = Math.max(0, Math.min(1, (sol.alt + 6) / 20));
    const lumiere = jourF * (1 - 0.35 * nb);
    let [cHaut, cBas] = couleursCiel(sol.alt);
    const gris = jourF > 0.3 ? '#7A8286' : mix('#0F1315', '#5D6468', jourF / 0.3);
    cHaut = mix(cHaut, gris, nb * 0.75);
    cBas = mix(cBas, mix(gris, '#9AA1A3', jourF), nb * 0.7);
    if (met.orage) { cHaut = mix(cHaut, '#1C2226', 0.5); cBas = mix(cBas, '#2A3034', 0.4); }

    let svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + decrire(now, sol, lun, L, met, saison, jourInfo) + '">';
    svg += '<defs><linearGradient id="ciel-g-' + u + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + cHaut + '"/><stop offset="1" stop-color="' + cBas + '"/></linearGradient>' +
      '<radialGradient id="halo-s-' + u + '"><stop offset="0" stop-color="#F4C27A" stop-opacity="' + (0.7 * (1 - nb * 0.8)).toFixed(2) + '"/><stop offset="1" stop-color="#F4C27A" stop-opacity="0"/></radialGradient>' +
      '<radialGradient id="halo-l-' + u + '"><stop offset="0" stop-color="#E9E6D8" stop-opacity="' + (0.35 * L.eclairee * (1 - nb * 0.8) * (1 - jourF)).toFixed(2) + '"/><stop offset="1" stop-color="#E9E6D8" stop-opacity="0"/></radialGradient>' +
      '<filter id="flou-n-' + u + '" x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur stdDeviation="3.2"/></filter></defs>';
    svg += '<rect width="' + W + '" height="' + hor + '" fill="url(#ciel-g-' + u + ')"/>';

    // Étoiles : seulement dans le noir, cachées par les nuages
    const etoilesOp = (1 - Math.max(0, Math.min(1, (sol.alt + 14) / 9))) * (1 - nb);
    for (let i = 0; i < Math.round(W / 8); i++) {
      const x = rnd() * W, y = rnd() * (hor - 24), r = rnd() < 0.15 ? 1.1 : 0.6, o = (0.3 + rnd() * 0.6) * etoilesOp;
      if (o > 0.04) svg += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + r + '" fill="#E8EDE6" opacity="' + o.toFixed(2) + '"/>';
    }

    // Course du soleil aujourd'hui (hauteur réelle toutes les 10 minutes) et partie déjà faite
    const debut = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    let arc = '', fait = '';
    for (let m = 0; m <= 1440; m += 10) {
      const t = new Date(debut.getTime() + m * 6e4), p = position(t, lat, lon);
      if (p.alt < -0.8) continue;
      const seg = px(p.az).toFixed(1) + ' ' + py(p.alt).toFixed(1);
      arc += (arc ? 'L' : 'M') + seg;
      if (t <= now) fait += (fait ? 'L' : 'M') + seg;
    }
    const trait = mix('#9AA79B', '#E9E2CF', lumiere);
    if (arc) svg += '<path d="' + arc + '" fill="none" stroke="' + trait + '" stroke-width="1" stroke-dasharray="2 4" opacity="0.5"/>';
    if (fait) svg += '<path d="' + fait + '" fill="none" stroke="#D38B5D" stroke-width="1.4" opacity="' + ((0.85 - nb * 0.4) * (0.3 + 0.7 * jourF)).toFixed(2) + '"/>';

    // Soleil
    if (visible(sol)) {
      const x = px(sol.az), y = py(Math.max(sol.alt, 0));
      svg += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="26" fill="url(#halo-s-' + u + ')"/>';
      svg += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="7.5" fill="' + mix('#F2B65E', '#E58A4E', 1 - Math.min(1, sol.alt / 8)) + '" opacity="' + (1 - nb * 0.75).toFixed(2) + '"/>';
    }
    // Lune : à sa place, phase réelle, côté éclairé tourné vers le soleil
    if (visible(lun)) {
      const x = px(lun.az), y = py(Math.max(lun.alt, 0)), r = 7.5;
      const dAz = (sol.az - lun.az) * RAD, a1 = lun.alt * RAD, a2 = sol.alt * RAD;
      const cap = Math.atan2(Math.sin(dAz) * Math.cos(a2), Math.cos(a1) * Math.sin(a2) - Math.sin(a1) * Math.cos(a2) * Math.cos(dAz));
      const rot = Math.atan2(-Math.cos(cap), Math.sin(cap)) / RAD;
      const k = Math.cos(2 * Math.PI * L.age / 29.530588853) * r;
      const opac = (1 - nb * 0.8) * (jourF > 0.5 ? 0.75 : 1);
      svg += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="22" fill="url(#halo-l-' + u + ')"/>';
      svg += '<g transform="translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ') rotate(' + rot.toFixed(1) + ')" opacity="' + opac.toFixed(2) + '">' +
        '<circle r="' + r + '" fill="' + mix('#1E2624', cHaut, 0.5) + '" opacity="' + (0.85 * Math.pow(1 - jourF, 2)).toFixed(2) + '"/>' +
        '<path d="M0 ' + (-r) + 'A' + r + ' ' + r + ' 0 0 1 0 ' + r + 'A' + Math.abs(k).toFixed(2) + ' ' + r + ' 0 0 ' + (k > 0 ? 0 : 1) + ' 0 ' + (-r) + 'Z" fill="#ECE8DA"/></g>';
    }

    // Nuages : bancs flous, plus nombreux et plus bas quand c'est couvert
    if (nb > 0.1) {
      const nNu = Math.round(2 + nb * 7);
      const cNu = mix(mix('#20282B', '#D9DDDA', lumiere), cHaut, 0.25);
      const cNu2 = mix(cNu, '#000000', 0.18 + (met.orage ? 0.3 : 0));
      for (let i = 0; i < nNu; i++) {
        const cx = rnd() * W, cy = 12 + rnd() * (hor * (0.35 + nb * 0.35)), w = 40 + rnd() * 70 + nb * 50, h = 9 + rnd() * 8;
        const fond = i % 2 ? cNu2 : cNu;
        svg += '<g filter="url(#flou-n-' + u + ')" opacity="' + (0.45 + nb * 0.45).toFixed(2) + '">' +
          '<ellipse cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" rx="' + (w / 2).toFixed(1) + '" ry="' + h.toFixed(1) + '" fill="' + fond + '"/>' +
          '<ellipse cx="' + (cx - w * 0.18).toFixed(1) + '" cy="' + (cy - h * 0.6).toFixed(1) + '" rx="' + (w * 0.22).toFixed(1) + '" ry="' + (h * 0.8).toFixed(1) + '" fill="' + fond + '"/>' +
          '<ellipse cx="' + (cx + w * 0.15).toFixed(1) + '" cy="' + (cy - h * 0.5).toFixed(1) + '" rx="' + (w * 0.18).toFixed(1) + '" ry="' + (h * 0.7).toFixed(1) + '" fill="' + fond + '"/></g>';
      }
      if (nb >= 0.9) svg += '<rect width="' + W + '" height="' + (hor * 0.45).toFixed(0) + '" fill="' + cNu2 + '" opacity="0.35" filter="url(#flou-n-' + u + ')"/>';
    }

    // ---------------- Paysage : Laurentides au loin, Trois-Rivières et le pont Laviolette, le fleuve, la rive boisée
    let sp = 11;
    const rp = function () { sp = sp * 16807 % 2147483647; return (sp - 1) / 2147483646; }; // tirage fixe : le paysage ne bouge pas
    const pal = {
      hiver: { loin: '#AEB9C1', sol: '#E6ECEE', feuille: null, herbe: '#DCE3E6' },
      printemps: { loin: '#6F8A76', sol: '#6E8F5C', feuille: '#8DB86A', herbe: '#7FA765' },
      ete: { loin: '#56705E', sol: '#3F6448', feuille: '#3E6E3C', herbe: '#4C7A45' },
      automne: { loin: '#7C7468', sol: '#6E5A3C', feuille: '#C0692F', herbe: '#7C6A3E' }
    }[saison];
    const nuitC = '#0E1513';
    const lumP = saison === 'hiver' ? lumiere * 0.85 + 0.06 : lumiere * 0.8;
    const teinte = (c, extra) => mix(mix(nuitC, c, lumP), brume, extra || 0);
    const brume = mix(cBas, '#8C969A', 0.35);
    // Ombres : du côté opposé au soleil, plus longues quand il est bas, effacées par les nuages
    const solHaut = sol.alt > 0.5 && visible(sol);
    const forceOmbre = solHaut ? (1 - nb * 0.9) * Math.min(1, sol.alt / 4) : 0;
    const sensOmbre = solHaut ? (px(sol.az) < W / 2 ? 1 : -1) * Math.min(1, Math.abs(px(sol.az) - W / 2) / (W / 3) + 0.25) : 0;
    const longOmbre = solHaut ? Math.min(5, 1 / Math.tan(Math.max(3, sol.alt) * RAD)) : 0;
    const ombre = (x, y, h) => forceOmbre > 0.05
      ? '<path d="M' + (x - 1.5).toFixed(1) + ' ' + y.toFixed(1) + 'L' + (x + sensOmbre * h * longOmbre * 0.55 - 1).toFixed(1) + ' ' + (y + 2.2).toFixed(1) + 'L' + (x + sensOmbre * h * longOmbre * 0.55 + 2).toFixed(1) + ' ' + (y + 3.2).toFixed(1) + 'L' + (x + 1.5).toFixed(1) + ' ' + y.toFixed(1) + 'Z" fill="#05090A" opacity="' + (0.32 * forceOmbre).toFixed(2) + '"/>' : '';
    const ombreCote = 0.38 * forceOmbre; // face d'un objet tournée à l'opposé du soleil

    // 1. Laurentides au loin
    const crete = (base, amp, f1, f2) => { const a = rp() * 6, b = rp() * 6; return (x) => base - amp * (0.6 * Math.sin(x / W * Math.PI * f1 + a) + 0.4 * Math.sin(x / W * Math.PI * f2 + b)); };
    const yLoin = crete(hor - 6, 7, 2.5, 7);
    let dL = 'M0 ' + (hor + 14);
    for (let x = 0; x <= W + 5; x += 6) dL += 'L' + Math.min(x, W) + ' ' + yLoin(Math.min(x, W)).toFixed(1);
    svg += '<path d="' + dL + 'L' + W + ' ' + (hor + 14) + 'Z" fill="' + teinte(pal.loin, 0.45 + (met.brouillard ? 0.3 : 0)) + '"/>';

    // 2. Rive nord : la ville à gauche, la cathédrale, des tours
    const yRive = hor + 8, yEau = hor + 12;
    svg += '<rect x="0" y="' + (yRive - 2) + '" width="' + W + '" height="6" fill="' + teinte(pal.herbe, 0.3) + '"/>';
    const murJour = teinte(saison === 'hiver' ? '#A9AFB3' : '#9A958B', 0.2), murOmbre = mix(murJour, '#05090A', 0.35 + ombreCote);
    const toit = teinte(saison === 'hiver' ? '#E3E8EA' : '#5E5852', 0.2);
    const fenetres = jourF < 0.35;
    const batiments = [];
    for (let x = 6; x < W * 0.5; ) {
      const w = 6 + rp() * 12, h = 5 + rp() * (x > W * 0.12 && x < W * 0.35 ? 20 : 10);
      batiments.push([x, w, h]); x += w + 1 + rp() * 4;
    }
    batiments.forEach(function (b) {
      const x = b[0], w = b[1], h = b[2], y = yRive - h;
      svg += '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + h.toFixed(1) + '" fill="' + murJour + '"/>';
      if (forceOmbre > 0.05) { const cw = Math.min(w * 0.4, 3); svg += '<rect x="' + (sensOmbre > 0 ? x + w - cw : x).toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + cw.toFixed(1) + '" height="' + h.toFixed(1) + '" fill="#05090A" opacity="' + ombreCote.toFixed(2) + '"/>'; }
      if (saison === 'hiver') svg += '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + w.toFixed(1) + '" height="1.2" fill="' + toit + '"/>';
      if (fenetres) for (let k = 0; k < Math.floor(w * h / 14); k++) { if (rp() < 0.55) svg += '<rect x="' + (x + 1 + rp() * (w - 2.5)).toFixed(1) + '" y="' + (y + 1.5 + rp() * (h - 3)).toFixed(1) + '" width="1.2" height="1.2" fill="#F2C46B" opacity="' + (0.5 + rp() * 0.5).toFixed(2) + '"/>'; } else { rp(); rp(); rp(); }
    });
    // Cathédrale de l'Assomption : nef et flèche
    const cx0 = W * 0.27;
    svg += '<rect x="' + (cx0 - 7).toFixed(1) + '" y="' + (yRive - 12) + '" width="14" height="12" fill="' + murJour + '"/>' +
      '<rect x="' + (cx0 - 2.5).toFixed(1) + '" y="' + (yRive - 22) + '" width="5" height="10" fill="' + murJour + '"/>' +
      '<path d="M' + (cx0 - 2.8).toFixed(1) + ' ' + (yRive - 22) + 'L' + cx0.toFixed(1) + ' ' + (yRive - 36) + 'L' + (cx0 + 2.8).toFixed(1) + ' ' + (yRive - 22) + 'Z" fill="' + mix(toit, '#5C6B66', 0.3) + '"/>';
    if (forceOmbre > 0.05) svg += '<path d="M' + cx0.toFixed(1) + ' ' + (yRive - 36) + 'L' + (cx0 + 2.8 * sensOmbre).toFixed(1) + ' ' + (yRive - 22) + 'L' + cx0.toFixed(1) + ' ' + (yRive - 22) + 'Z" fill="#05090A" opacity="' + ombreCote.toFixed(2) + '"/>';
    if (fenetres) svg += '<circle cx="' + cx0.toFixed(1) + '" cy="' + (yRive - 17) + '" r="1.3" fill="#F2C46B" opacity="0.8"/>';

    // 3. Le fleuve : reflet du ciel, du soleil ou de la lune, glaces l'hiver
    const eauH = mix(cHaut, '#0A1012', 0.35), eauB = mix(cBas, '#0A1012', 0.45);
    svg += '<defs><linearGradient id="eau-' + u + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + eauB + '"/><stop offset="1" stop-color="' + eauH + '"/></linearGradient></defs>';
    svg += '<rect x="0" y="' + yEau + '" width="' + W + '" height="16" fill="url(#eau-' + u + ')"/>';
    const reflet = (p, coul, op) => { if (!visible(p) || op < 0.05) return; const x = px(p.az); for (let k = 0; k < 6; k++) svg += '<rect x="' + (x - 6 + rp() * 4).toFixed(1) + '" y="' + (yEau + 1.5 + k * 2.4).toFixed(1) + '" width="' + (5 + rp() * 6).toFixed(1) + '" height="0.9" fill="' + coul + '" opacity="' + (op * (1 - k * 0.12)).toFixed(2) + '"/>'; };
    reflet(sol, '#F2C27A', 0.8 * (1 - nb * 0.8));
    reflet(lun, '#ECE8DA', 0.6 * L.eclairee * (1 - nb * 0.8) * (1 - jourF));
    for (let k = 0; k < 10; k++) svg += '<rect x="' + (rp() * W).toFixed(1) + '" y="' + (yEau + 2 + rp() * 12).toFixed(1) + '" width="' + (6 + rp() * 14).toFixed(1) + '" height="0.7" fill="' + mix(eauH, '#FFFFFF', 0.3) + '" opacity="0.35"/>';
    if (saison === 'hiver') for (let k = 0; k < 7; k++) svg += '<ellipse cx="' + (rp() * W).toFixed(1) + '" cy="' + (yEau + 4 + rp() * 10).toFixed(1) + '" rx="' + (3 + rp() * 7).toFixed(1) + '" ry="0.9" fill="' + mix('#5E6A70', '#F2F5F4', lumiere) + '" opacity="0.7"/>';

    // 4. Pont Laviolette : long tablier sur une trentaine de piliers, qui monte vers le centre
    //    (55 m de dégagement pour les navires), et grande arche d'acier au-dessus du tablier (pont à arche à tablier inférieur).
    const pX0 = W * 0.47, pX1 = W + 6, acier = teinte('#5F7A80', 0.12), beton = teinte('#9AA19E', 0.25);
    const cA = W * 0.79, demi = W * 0.11; // centre et demi-portée de la travée principale
    const yHaut = yEau - 19; // tablier au sommet, au centre
    const tablier = (x) => { // profil en dos d'âne : bas aux rives, haut à la travée principale
      const d = Math.abs(x - cA), plat = demi * 0.9, rampe = Math.max(cA - pX0, pX1 - cA) - plat;
      if (d <= plat) return yHaut + 1.5 * (d / plat) * (d / plat);
      const t = Math.min(1, (d - plat) / rampe);
      return yHaut + 1.5 + (yEau - 2 - yHaut - 1.5) * Math.pow(t, 0.85);
    };
    // Piliers de béton, plus hauts vers le centre
    for (let x = pX0 + 5; x < pX1; x += 11) {
      if (Math.abs(x - cA) < demi - 3) continue; // pas de pilier sous la travée principale
      const yt = tablier(x);
      svg += '<rect x="' + (x - 0.8).toFixed(1) + '" y="' + yt.toFixed(1) + '" width="1.6" height="' + (yEau + 2 - yt).toFixed(1) + '" fill="' + beton + '"/>';
    }
    // Deux piliers principaux, plus massifs
    [cA - demi, cA + demi].forEach(function (x) {
      const yt = tablier(x);
      svg += '<rect x="' + (x - 1.8).toFixed(1) + '" y="' + yt.toFixed(1) + '" width="3.6" height="' + (yEau + 2 - yt).toFixed(1) + '" fill="' + beton + '"/>';
    });
    // Tablier
    let dT = '';
    for (let x = pX0; x <= pX1; x += 3) dT += (x === pX0 ? 'M' : 'L') + x.toFixed(1) + ' ' + tablier(x).toFixed(1);
    svg += '<path d="' + dT + '" fill="none" stroke="' + acier + '" stroke-width="2"/>';
    // Arche principale au-dessus du tablier, avec ses suspentes verticales et un contreventement en treillis
    const aH = 17;
    const arcY = (t) => tablier(cA - demi + t * 2 * demi) - 1 - Math.sin(Math.PI * t) * aH;
    const arcY2 = (t) => arcY(t) + 2.6 * Math.sin(Math.PI * t) + 0.4; // membrure inférieure de l'arche
    let dA = '', dB = '', dS = '', dX = '';
    for (let i = 0; i <= 24; i++) {
      const t = i / 24, x = cA - demi + t * 2 * demi;
      dA += (i ? 'L' : 'M') + x.toFixed(1) + ' ' + arcY(t).toFixed(1);
      dB += (i ? 'L' : 'M') + x.toFixed(1) + ' ' + arcY2(t).toFixed(1);
      if (i > 1 && i < 23) dS += 'M' + x.toFixed(1) + ' ' + arcY2(t).toFixed(1) + 'L' + x.toFixed(1) + ' ' + (tablier(x) - 1).toFixed(1);
      if (i < 24) { const t2 = (i + 1) / 24, x2 = cA - demi + t2 * 2 * demi; dX += 'M' + x.toFixed(1) + ' ' + (i % 2 ? arcY(t) : arcY2(t)).toFixed(1) + 'L' + x2.toFixed(1) + ' ' + (i % 2 ? arcY2(t2) : arcY(t2)).toFixed(1); }
    }
    svg += '<path d="' + dA + '" fill="none" stroke="' + acier + '" stroke-width="1.5"/>' +
      '<path d="' + dB + '" fill="none" stroke="' + acier + '" stroke-width="0.9"/>' +
      '<path d="' + dX + '" fill="none" stroke="' + acier + '" stroke-width="0.5"/>' +
      '<path d="' + dS + '" fill="none" stroke="' + acier + '" stroke-width="0.45" opacity="0.85"/>';
    if (fenetres) for (let x = pX0 + 3; x < pX1; x += 9) svg += '<circle cx="' + x.toFixed(1) + '" cy="' + (tablier(x) - 1.6).toFixed(1) + '" r="0.8" fill="#F2C46B" opacity="0.85"/>';

    // 5. Rive sud, au premier plan : sol, sentier et arbres variés (épinettes, pins, érables, bouleaux)
    const yProche = crete(yEau + 18, 4, 2, 6);
    let dP = 'M0 ' + H;
    for (let x = 0; x <= W + 5; x += 6) dP += 'L' + Math.min(x, W) + ' ' + yProche(Math.min(x, W)).toFixed(1);
    const solC = teinte(pal.sol);
    svg += '<path d="' + dP + 'L' + W + ' ' + H + 'Z" fill="' + solC + '"/>';
    if (forceOmbre > 0.05) svg += '<path d="' + dP + 'L' + W + ' ' + H + 'Z" fill="#05090A" opacity="' + (0.12 * forceOmbre).toFixed(2) + '" transform="translate(0 4)"/>';
    const sombre = teinte('#22382B'), tronc = teinte('#4A3B2E'), blanc = teinte('#E4E0D6');
    const arbres = [];
    for (let x = 4 + rp() * 10; x < W; x += 9 + rp() * 22) arbres.push([x, rp(), 10 + rp() * 16, rp()]);
    arbres.forEach(function (a) {
      const x = a[0], kind = a[1], h = a[2], y0 = yProche(x) + 3;
      svg += ombre(x, y0, h);
      const shade = (d) => forceOmbre > 0.05 ? '<path d="' + d + '" fill="#05090A" opacity="' + ombreCote.toFixed(2) + '"/>' : '';
      if (kind < 0.38) { // épinette
        const w = h * 0.32;
        svg += '<path d="M' + x.toFixed(1) + ' ' + (y0 - h).toFixed(1) + 'L' + (x + w).toFixed(1) + ' ' + y0.toFixed(1) + 'L' + (x - w).toFixed(1) + ' ' + y0.toFixed(1) + 'Z" fill="' + sombre + '"/>';
        svg += shade('M' + x.toFixed(1) + ' ' + (y0 - h).toFixed(1) + 'L' + (x + w * sensOmbre).toFixed(1) + ' ' + y0.toFixed(1) + 'L' + x.toFixed(1) + ' ' + y0.toFixed(1) + 'Z');
        if (saison === 'hiver') svg += '<path d="M' + x.toFixed(1) + ' ' + (y0 - h).toFixed(1) + 'L' + (x + w * 0.42).toFixed(1) + ' ' + (y0 - h * 0.58).toFixed(1) + 'L' + (x - w * 0.42).toFixed(1) + ' ' + (y0 - h * 0.58).toFixed(1) + 'Z" fill="' + mix('#5E6A70', '#F2F5F4', lumiere) + '" opacity="0.9"/>';
      } else if (kind < 0.52) { // pin : tronc et houppier en étages
        svg += '<rect x="' + (x - 0.7).toFixed(1) + '" y="' + (y0 - h).toFixed(1) + '" width="1.4" height="' + h.toFixed(1) + '" fill="' + tronc + '"/>';
        for (let k = 0; k < 3; k++) svg += '<ellipse cx="' + (x + (k - 1) * 1.5).toFixed(1) + '" cy="' + (y0 - h + 2 + k * 3.2).toFixed(1) + '" rx="' + (h * 0.22 - k * 0.4).toFixed(1) + '" ry="2.2" fill="' + sombre + '"/>';
      } else { // feuillu (érable) ou bouleau
        const bouleau = kind > 0.84, r = h * 0.3;
        const tr = bouleau ? blanc : tronc;
        svg += '<path d="M' + x.toFixed(1) + ' ' + y0.toFixed(1) + 'L' + x.toFixed(1) + ' ' + (y0 - h * 0.62).toFixed(1) + '" stroke="' + tr + '" stroke-width="' + (bouleau ? 1.2 : 1.5) + '"/>';
        if (!pal.feuille) { // hiver : branches nues
          let br = '';
          for (let k = 0; k < 5; k++) { const yy = y0 - h * (0.35 + k * 0.12), s = k % 2 ? 1 : -1, l = r * (1 - k * 0.12); br += 'M' + x.toFixed(1) + ' ' + yy.toFixed(1) + 'l' + (s * l).toFixed(1) + ' ' + (-l * 0.9).toFixed(1); br += 'M' + (x + s * l * 0.5).toFixed(1) + ' ' + (yy - l * 0.45).toFixed(1) + 'l' + (s * l * 0.1).toFixed(1) + ' ' + (-l * 0.5).toFixed(1); }
          svg += '<path d="' + br + '" stroke="' + tr + '" stroke-width="0.7" fill="none" opacity="0.9"/>';
        } else {
          const feu = teinte(bouleau && saison === 'automne' ? '#D9A83A' : pal.feuille);
          svg += '<ellipse cx="' + x.toFixed(1) + '" cy="' + (y0 - h * 0.68).toFixed(1) + '" rx="' + r.toFixed(1) + '" ry="' + (r * 1.05).toFixed(1) + '" fill="' + feu + '"/>' +
            '<ellipse cx="' + (x - r * 0.45).toFixed(1) + '" cy="' + (y0 - h * 0.58).toFixed(1) + '" rx="' + (r * 0.6).toFixed(1) + '" ry="' + (r * 0.6).toFixed(1) + '" fill="' + feu + '"/>' +
            '<ellipse cx="' + (x + r * 0.5).toFixed(1) + '" cy="' + (y0 - h * 0.6).toFixed(1) + '" rx="' + (r * 0.55).toFixed(1) + '" ry="' + (r * 0.6).toFixed(1) + '" fill="' + feu + '"/>';
          if (forceOmbre > 0.05) svg += '<ellipse cx="' + (x + sensOmbre * r * 0.45).toFixed(1) + '" cy="' + (y0 - h * 0.62).toFixed(1) + '" rx="' + (r * 0.6).toFixed(1) + '" ry="' + (r * 0.9).toFixed(1) + '" fill="#05090A" opacity="' + ombreCote.toFixed(2) + '"/>';
        }
      }
    });

    // Brouillard
    if (met.brouillard) {
      for (let i = 0; i < 4; i++) svg += '<rect x="-20" y="' + (hor - 40 + i * 12) + '" width="' + (W + 40) + '" height="10" rx="5" fill="' + mix('#5A6266', '#C9CFD1', lumiere) + '" opacity="0.28" filter="url(#flou-n-' + u + ')"/>';
    }
    // Pluie, bruine, neige (animées doucement ; immobiles si l'appareil demande moins de mouvement)
    if (met.type) {
      const n = met.type === 'bruine' ? 40 : met.fort ? 110 : 70;
      svg += '<g class="ciel-precip ciel-' + (met.type === 'neige' ? 'neige' : 'pluie') + '">';
      for (let i = 0; i < n; i++) {
        const x = rnd() * W, y = rnd() * H;
        if (met.type === 'neige') svg += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + (0.8 + rnd() * 1.2).toFixed(1) + '" fill="#F2F5F4" opacity="' + (0.55 + rnd() * 0.4).toFixed(2) + '"/>';
        else svg += '<path d="M' + x.toFixed(1) + ' ' + y.toFixed(1) + 'l-2 ' + (met.type === 'bruine' ? 4 : 8) + '" stroke="' + mix('#6E7C84', '#C7D2D8', lumiere) + '" stroke-width="1" opacity="0.55"/>';
      }
      svg += '</g>';
    }
    if (met.orage && rnd() < 0.6) svg += '<path d="M' + (W * 0.7).toFixed(0) + ' 18l-8 22h7l-6 20 16-28h-8l6-14z" fill="#F4E3A1" opacity="0.8"/>';

    return svg + '</svg>';
  }
  function decrire(now, sol, lun, L, met, saison, j) {
    const p = [];
    p.push(sol.alt > 0 ? 'Soleil à ' + Math.round(sol.alt) + ' degrés' : 'Soleil couché');
    p.push(lun.alt > 0 ? 'lune levée, éclairée à ' + Math.round(L.eclairee * 100) + ' %' : 'lune couchée');
    p.push(met.type ? met.type : met.nuages > 0.7 ? 'ciel couvert' : met.nuages > 0.3 ? 'quelques nuages' : 'ciel dégagé');
    p.push('lever ' + hm(j.lever) + ', coucher ' + hm(j.coucher));
    return p.join(', ');
  }
  function infos(now, lat, lon) {
    const j = soleil(now, lat, lon), L = lune(now), p = position(now, lat, lon, 'lune');
    return { lever: j.lever, coucher: j.coucher, luneTexte: Math.round(L.eclairee * 100) + ' %' + (p.alt > 0 ? ', levée' : ', couchée') };
  }
  window.CIEL = { dessiner: dessiner, infos: infos, soleil: soleil, lune: lune, position: position };
})();
