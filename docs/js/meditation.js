/**
 * Méditations guidées (Spiritualité) : une suite de temps, chacun avec sa durée et son texte.
 * Les textes vivent dans l'onglet « Méditations guidées » du Google Sheet privé
 * (ID, Méditation, Ordre, Minutes, Titre, Texte ; une ligne par temps). Le dépôt n'en contient aucun.
 */
(function (global) {
  'use strict';

  /** Regroupe les lignes par méditation, dans l'ordre où elles apparaissent ; temps triés par Ordre. */
  function lire(raw) {
    const t = raw && raw['Méditations guidées'];
    if (!t || t.length < 2) return [];
    const h = t[0].map(String);
    const val = function (r, nom) { const i = h.indexOf(nom); return i === -1 || r[i] == null ? '' : String(r[i]).trim(); };
    const parNom = new Map();
    t.slice(1).forEach(function (r, i) {
      const nom = val(r, 'Méditation');
      const minutes = Number(val(r, 'Minutes').replace(',', '.'));
      if (!nom || !(minutes > 0)) return;
      if (!parNom.has(nom)) parNom.set(nom, []);
      parNom.get(nom).push({ ordre: Number(val(r, 'Ordre')) || i + 1, minutes: minutes, titre: val(r, 'Titre'), texte: val(r, 'Texte') });
    });
    return Array.from(parNom, function (x) {
      const temps = x[1].sort(function (a, b) { return a.ordre - b.ordre; });
      return { nom: x[0], temps: temps, minutes: temps.reduce(function (s, b) { return s + b.minutes; }, 0) };
    });
  }

  /** Où en est-on après « ecoule » ms ? index = temps.length quand tout est fini. */
  function position(temps, ecoule) {
    let reste = ecoule;
    for (let i = 0; i < temps.length; i++) {
      const duree = temps[i].minutes * 60000;
      if (reste < duree) return { index: i, reste: duree - reste };
      reste -= duree;
    }
    return { index: temps.length, reste: 0 };
  }

  /** Repères du cahier : 10 minutes = minimale, 40 minutes = pleine. */
  function version(minutes) { return minutes >= 40 ? 'pleine' : (minutes >= 10 ? 'minimale' : ''); }

  function chrono(ms) {
    const s = Math.ceil(ms / 1000);
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }

  function creer(ctx) {
    const e = ctx.esc, ICO = ctx.ICO;
    // L'heure fait foi (pas un compteur) : la durée reste juste même si le téléphone ralentit l'app.
    const M = { med: null, ecoule: 0, depart: null, index: -1, tic: null, verrou: null, audio: null };

    function rendre(raw, ouverte) {
      const liste = lire(raw);
      if (!liste.length) return '';
      return '<h3 class="section-title">Méditations guidées</h3>' + liste.map(function (m, i) {
        const ouvert = ouverte === m.nom;
        return '<div class="card">' +
          '<button class="accordion-btn" type="button" data-med-voir="' + i + '" aria-expanded="' + ouvert + '"><span>' + e(m.nom) +
            '<span class="med-resume">' + e(m.minutes) + ' minutes : ' + m.temps.map(function (b) { return e(b.minutes); }).join(', ') + '</span></span>' +
            '<span>' + (ouvert ? '▾' : '▸') + '</span></button>' +
          (ouvert ? '<div class="accordion-body">' + m.temps.map(function (b) {
            return '<p class="card-label" style="margin:10px 0 4px;">' + e(b.titre) + ', ' + e(b.minutes) + ' min</p><p class="med-texte">' + e(b.texte) + '</p>';
          }).join('') + '</div>' : '') +
          '<button type="button" class="btn-primary med-commencer" data-med-commencer="' + i + '">Commencer</button>' +
        '</div>';
      }).join('');
    }

    function ecouleMaintenant() { return M.ecoule + (M.depart === null ? 0 : Date.now() - M.depart); }

    async function garderEcran() {
      let verrou;
      try { verrou = await navigator.wakeLock.request('screen'); } catch (_) { return; }
      if (M.med) M.verrou = verrou; else verrou.release(); // fermée pendant l'attente
    }
    function auRetour() { if (!document.hidden && M.med) { garderEcran(); tic(); } }

    /** Un son de bol, doux et long, pour changer de temps les yeux fermés. */
    function cloche() {
      try {
        const a = M.audio, t = a.currentTime;
        [[220, 0.3, 6], [443, 0.14, 4.5], [664, 0.06, 3]].forEach(function (p) {
          const o = a.createOscillator(), g = a.createGain();
          o.frequency.value = p[0]; o.connect(g); g.connect(a.destination);
          g.gain.setValueAtTime(0.0001, t);
          g.gain.exponentialRampToValueAtTime(p[1], t + 0.04);
          g.gain.exponentialRampToValueAtTime(0.0001, t + p[2]);
          o.start(t); o.stop(t + p[2]);
        });
      } catch (_) {}
      try { navigator.vibrate(200); } catch (_) {}
    }

    function commencer(m) {
      M.med = m; M.ecoule = 0; M.depart = Date.now(); M.index = 0;
      try { M.audio = new (global.AudioContext || global.webkitAudioContext)(); } catch (_) { M.audio = null; }
      document.body.classList.add('med-ouverte');
      document.addEventListener('visibilitychange', auRetour);
      garderEcran();
      dessiner();
      cloche();
      M.tic = setInterval(tic, 500);
    }

    function fermer() {
      clearInterval(M.tic);
      document.removeEventListener('visibilitychange', auRetour);
      try { if (M.verrou) M.verrou.release(); } catch (_) {}
      try { if (M.audio) M.audio.close(); } catch (_) {}
      M.med = null; M.verrou = null; M.audio = null;
      const z = document.getElementById('med-ecran');
      if (z) z.remove();
      document.body.classList.remove('med-ouverte');
    }

    function tic() {
      if (!M.med || M.depart === null) return;
      const p = position(M.med.temps, ecouleMaintenant());
      if (p.index !== M.index) {
        M.index = p.index;
        cloche();
        if (p.index >= M.med.temps.length) { M.depart = null; clearInterval(M.tic); }
        dessiner();
        return;
      }
      const c = document.getElementById('med-chrono');
      if (c) c.textContent = chrono(p.reste);
    }

    function pause() {
      if (M.depart === null) M.depart = Date.now();
      else { M.ecoule = ecouleMaintenant(); M.depart = null; }
      dessiner();
    }

    function dessiner() {
      const m = M.med, fini = M.index >= m.temps.length, b = m.temps[M.index];
      let z = document.getElementById('med-ecran');
      if (!z) {
        z = document.createElement('div');
        z.id = 'med-ecran'; z.className = 'cu-cuisine';
        z.setAttribute('role', 'dialog'); z.setAttribute('aria-modal', 'true'); z.setAttribute('aria-label', 'Méditation guidée');
        document.body.appendChild(z);
      }
      z.innerHTML =
        '<div class="cu-c-tete"><button type="button" class="btn-ghost" data-med="fermer">' + ICO('fermer') + ' Quitter</button><span class="cu-c-titre">' + e(m.nom) + '</span></div>' +
        (fini
          ? '<div class="cu-c-etape"><p class="cu-c-num">Terminé</p><p class="cu-c-texte">' + e(m.minutes) + ' minutes de méditation.</p>' +
              '<button type="button" class="btn-primary" data-med="noter">Noter dans mes méditations</button></div>'
          : '<div class="cu-c-etape"><p class="cu-c-num">Temps ' + (M.index + 1) + ' sur ' + m.temps.length + (b.titre ? ' : ' + e(b.titre) : '') + '</p>' +
              '<p class="med-chrono" id="med-chrono" role="timer" aria-live="off">' + chrono(position(m.temps, ecouleMaintenant()).reste) + '</p>' +
              '<p class="med-guide">' + e(b.texte) + '</p></div>' +
            '<div class="cu-c-nav"><button type="button" class="btn-secondary" data-med="pause">' + (M.depart === null ? 'Reprendre' : 'Pause') + '</button></div>' +
            '<p class="sub-note cu-c-note">Un son de bol annonce chaque changement. Laisse l\'écran allumé et le son ouvert.</p>');
      z.querySelector('[data-med="fermer"]').onclick = fermer;
      const p = z.querySelector('[data-med="pause"]'); if (p) p.onclick = pause;
      const n = z.querySelector('[data-med="noter"]');
      if (n) n.onclick = function () {
        fermer();
        ctx.runMutation('ajouterLigne', { onglet: 'Méditations', entetes: ['Date', 'Minutes', 'Version', 'Notes'],
          valeurs: { 'Date': ctx.isoOf(new Date()), 'Minutes': m.minutes, 'Version': version(m.minutes), 'Notes': m.nom } }, 'Méditation notée');
      };
    }

    function lier(raw, basculer) {
      const liste = lire(raw);
      document.querySelectorAll('[data-med-voir]').forEach(function (b) { b.onclick = function () { basculer(liste[Number(b.getAttribute('data-med-voir'))].nom); }; });
      document.querySelectorAll('[data-med-commencer]').forEach(function (b) { b.onclick = function () { commencer(liste[Number(b.getAttribute('data-med-commencer'))]); }; });
    }

    return { rendre: rendre, lier: lier, fermer: fermer };
  }

  const api = { creer: creer, lire: lire, position: position, version: version };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.Meditation = api;
})(typeof window !== 'undefined' ? window : globalThis);
