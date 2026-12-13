/**
 * Calculs purs pour les modules de vie (testables dans Node et dans le navigateur) :
 * Commun, Long terme, Démarches, Agenda par domaine, Météo, Soir, Spiritualité, Sport,
 * Alimentation, Relation, Sommeil, Programmation.
 * Règle de ton : des faits situés, jamais de pourcentage de réussite ni de série brisée.
 */
(function (global) {
  const F = global.Finance || (typeof require !== 'undefined' ? require('./finance.js') : null);

  function rows(raw, name) { return F.sheetToObjects(raw[name] || []); }
  function str(v) { return String(v === null || v === undefined ? '' : v).trim(); }
  function num(v) { return F.parseNumber(v); }
  function iso(d) { return F.isoOf(d); }
  function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
  function startOfWeek(d) {
    // Semaine du lundi au dimanche
    const day = (d.getDay() + 6) % 7;
    return addDays(d, -day);
  }
  function minutesOf(hhmm) {
    const m = /^(\d{1,2})[:h ]?(\d{2})?/.exec(str(hhmm));
    if (!m) return null;
    return Number(m[1]) * 60 + Number(m[2] || 0);
  }
  function hhmm(min) {
    if (min === null || min === undefined || !isFinite(min)) return '';
    const m = ((Math.round(min) % 1440) + 1440) % 1440;
    return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  }

  const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  function jourNom(isoDate) {
    const d = F.parseIsoDate(isoDate);
    return d ? JOURS[d.getDay()] : '';
  }

  /* ---------- Finances : bilan hebdomadaire en faits ---------- */
  function rythmeEnveloppe(depense, budget, fractionMois) {
    if (!budget) return '';
    const r = depense / budget;
    if (r >= 1) return 'atteinte';
    if (r <= fractionMois + 0.05) return 'dans les temps';
    if (r >= 0.7) return 'aux trois quarts';
    if (r >= 0.45) return 'à la moitié';
    return 'au quart';
  }

  function bilanFinances(dash) {
    const now = dash.now;
    const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const fraction = now.getDate() / daysInMonth;
    const parts = dash.budgets
      .filter(function (b) { return b.budget; })
      .map(function (b) { return b.categorie + ' ' + rythmeEnveloppe(b.depense, b.budget, fraction); });
    if (!parts.length) return '';
    const phrase = parts.join(', ').toLowerCase() + ', on est le ' + now.getDate() + '.';
    return phrase.charAt(0).toUpperCase() + phrase.slice(1);
  }

  /** Mois à trois payes : nombre de dépôts aux deux semaines dans le mois, à partir d'une date de paye connue. */
  function payesDuMois(datePayeConnue, now) {
    const ref = F.parseIsoDate(datePayeConnue);
    if (!ref) return null;
    const debut = new Date(now.getFullYear(), now.getMonth(), 1);
    const fin = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    const jour = 24 * 3600 * 1000;
    let d = new Date(ref.getTime());
    const diff = Math.floor((debut - d) / jour);
    d = addDays(d, Math.ceil(diff / 14) * 14);
    const dates = [];
    while (d <= fin) {
      if (d >= debut) dates.push(iso(d));
      d = addDays(d, 14);
    }
    return dates;
  }

  /* ---------- Commun ---------- */
  function computeCommun(raw, reg, now) {
    const ym = iso(now).slice(0, 7);
    const fixes = rows(raw, 'Commun fixes').map(F.computeFixeItem);
    const totalFixes = F.round2(fixes.reduce(function (a, f) { return a + f.montantTTC; }, 0));
    const depenses = rows(raw, 'Commun dépenses').map(function (d) {
      return {
        id: str(d['ID']), date: str(d['Date']).slice(0, 10), marchand: str(d['Marchand']),
        categorie: str(d['Catégorie']), montant: F.round2(num(d['Montant'])), source: str(d['Source']),
        details: F.parseDetails(d['Détails'])
      };
    }).sort(function (a, b) { return b.date.localeCompare(a.date); });
    const duMois = depenses.filter(function (d) { return d.date.slice(0, 7) === ym; });
    const epicerieMois = duMois.filter(function (d) { return d.categorie.toLowerCase().indexOf('épicerie') !== -1; });
    const comptes = rows(raw, 'Commun comptes').map(function (c) {
      return { id: str(c['ID']), nom: str(c['Nom']), type: str(c['Type']), solde: F.round2(num(c['Solde'])), echeance: str(c['Échéance']).slice(0, 10), notes: str(c['Notes']) };
    });
    const part = Math.min(100, Math.max(0, num(reg.part_moi) || 0));
    const carte = comptes.find(function (c) { return c.type.toLowerCase() === 'carte'; }) || null;
    // Cycle de la carte : relevé le même jour chaque mois, paiement exigé quelques semaines plus tard.
    if (carte) {
      const jourReleve = Math.round(num(reg.carte_jour_releve)) || 0;
      const delai = Math.round(num(reg.carte_delai_paiement_jours)) || 0;
      if (jourReleve >= 1 && jourReleve <= 28 && delai > 0) {
        const auj = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        // Dernier relevé (passé ou aujourd'hui) et prochain relevé
        let dernier = new Date(auj.getFullYear(), auj.getMonth(), jourReleve);
        if (dernier > auj) dernier = new Date(auj.getFullYear(), auj.getMonth() - 1, jourReleve);
        const prochain = new Date(dernier.getFullYear(), dernier.getMonth() + 1, jourReleve);
        let echeance = addDays(dernier, delai);
        if (echeance < auj) echeance = addDays(prochain, delai);
        carte.finPeriode = iso(prochain);
        if (!carte.echeance || F.parseIsoDate(carte.echeance) < auj) carte.echeance = iso(echeance);
      }
    }
    let rappelCarte = '';
    if (carte && carte.echeance) {
      const ech = F.parseIsoDate(carte.echeance);
      const jours = Math.round((ech - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
      if (jours >= 0 && jours <= 5) rappelCarte = 'La carte commune arrive à échéance ' + (jours === 0 ? 'aujourd\'hui' : 'dans ' + jours + ' jour' + (jours > 1 ? 's' : '')) + ' (pas de paiement automatique).';
    }
    return {
      fixes: fixes, totalFixes: totalFixes,
      depensesMois: duMois,
      totalDepensesMois: F.round2(duMois.reduce(function (a, d) { return a + d.montant; }, 0)),
      totalEpicerieMois: F.round2(epicerieMois.reduce(function (a, d) { return a + d.montant; }, 0)),
      comptes: comptes,
      compte: comptes.find(function (c) { return c.type.toLowerCase() === 'compte'; }) || null,
      surplus: comptes.find(function (c) { return c.type.toLowerCase() === 'surplus'; }) || null,
      carte: carte,
      rappelCarte: rappelCarte,
      partMoi: part,
      partAutre: 100 - part,
      nomPartenaire: str(reg.nom_partenaire) || 'l\'autre personne'
    };
  }

  /* ---------- Long terme ---------- */
  function computeLongTerme(raw) {
    const objectifs = rows(raw, 'Objectifs').map(function (o) {
      const cible = num(o['Cible']); const actuel = num(o['Actuel']);
      return { id: str(o['ID']), nom: str(o['Nom']), cible: cible, actuel: actuel, echeance: str(o['Échéance']).slice(0, 10), notes: str(o['Notes']), pct: cible > 0 ? Math.min(100, Math.round(actuel / cible * 100)) : 0 };
    }).filter(function (o) { return o.nom; });
    const placements = rows(raw, 'Placements').map(function (p) {
      return { id: str(p['ID']), nom: str(p['Nom']), type: str(p['Type']), valeur: num(p['Valeur']), date: str(p['Date']).slice(0, 10), notes: str(p['Notes']) };
    }).filter(function (p) { return p.nom; });
    return { objectifs: objectifs, placements: placements, totalPlacements: F.round2(placements.reduce(function (a, p) { return a + p.valeur; }, 0)) };
  }

  /* ---------- Dettes ---------- */
  function computeDettes(raw) {
    const list = rows(raw, 'Dettes').map(function (d) {
      const sens = str(d['Sens']).toLowerCase();
      return {
        id: str(d['ID']), date: str(d['Date']).slice(0, 10), personne: str(d['Personne']),
        onMeDoit: sens.indexOf('me doit') !== -1 || sens.indexOf('à moi') !== -1,
        montant: F.round2(num(d['Montant'])), paye: str(d['État']).toLowerCase().indexOf('pay') === 0, note: str(d['Note'])
      };
    }).filter(function (d) { return d.personne || d.montant; });
    const ouvertes = list.filter(function (d) { return !d.paye; });
    const somme = function (arr) { return F.round2(arr.reduce(function (a, d) { return a + d.montant; }, 0)); };
    return {
      onMeDoit: ouvertes.filter(function (d) { return d.onMeDoit; }),
      jeDois: ouvertes.filter(function (d) { return !d.onMeDoit; }),
      payees: list.filter(function (d) { return d.paye; }),
      totalOnMeDoit: somme(ouvertes.filter(function (d) { return d.onMeDoit; })),
      totalJeDois: somme(ouvertes.filter(function (d) { return !d.onMeDoit; }))
    };
  }

  /* ---------- Démarches ---------- */
  function computeDemarches(raw, now) {
    const today = iso(now);
    const list = rows(raw, 'Démarches').map(function (d) {
      const etat = str(d['État'] || d['Etat']) || 'À faire';
      const relancer = str(d['Relancer le']).slice(0, 10);
      const e = etat.toLowerCase();
      const relanceDue = e.indexOf('attente') !== -1 && (!relancer || relancer <= today);
      return {
        id: str(d['ID']), ordre: num(d['Ordre']) || 999, titre: str(d['Titre']),
        type: str(d['Type']) || 'Personnelle', quoi: str(d['Quoi faire']), qui: str(d['Qui appeler']),
        numero: str(d['Numéro']), dire: str(d['Quoi dire']), etat: etat, relancer: relancer,
        source: str(d['Source']),
        categorie: /financ/i.test(str(d['Type'])) ? 'Finances' : /achat/i.test(str(d['Type'])) ? 'Achat' : 'Perso',
        faisable: e === 'à faire' || e === 'a faire' || relanceDue,
        enAttente: e.indexOf('attente') !== -1 && !relanceDue,
        relanceDue: relanceDue,
        fait: e === 'fait'
      };
    }).filter(function (d) { return d.titre; })
      .sort(function (a, b) { return a.ordre - b.ordre; });
    return {
      toutes: list,
      faisables: list.filter(function (d) { return d.faisable; }),
      enAttente: list.filter(function (d) { return d.enAttente; }),
      faites: list.filter(function (d) { return d.fait; })
    };
  }

  /* ---------- Agenda par domaine ---------- */
  const COULEURS_DEFAUT = {
    'Travail': '#3D7394', 'Finances': '#8C6A4A', 'Spiritualité': '#6E5B9A',
    'Sport': '#3B7A57', 'Alimentation': '#B86B27', 'Démarches': '#5A6E65', 'Personnel': '#5A6E65', 'Gabriel': '#A0527D', 'Commun': '#C0703A'
  };
  function computeCalendriers(raw, agenda) {
    const map = {};
    rows(raw, 'Calendriers').forEach(function (c) {
      const dom = str(c['Domaine']);
      if (dom) map[dom] = str(c['Couleur']) || COULEURS_DEFAUT[dom] || '#5A6E65';
    });
    agenda.forEach(function (a) {
      if (a.domaine && !map[a.domaine]) map[a.domaine] = COULEURS_DEFAUT[a.domaine] || '#5A6E65';
    });
    return Object.keys(map).map(function (k) { return { domaine: k, couleur: map[k] }; });
  }

  /* ---------- Météo, transport, lever et coucher ---------- */
  /**
   * Règle simple, sans intelligence artificielle (aussi codée dans Code.gs) :
   * - charge lourde notée dans l'agenda : voiture ;
   * - pluie ou neige probable (60 % et plus) ou froid sous -15 °C : voiture ;
   * - entre 5 et 28 °C et peu de pluie (30 % et moins) : marche, ou vélo si l'heure presse ;
   * - sinon : vélo s'il fait au moins 2 °C et peu de pluie, sinon voiture.
   */
  function suggererTransport(meteo, opts) {
    // La marche est le choix par défaut : un peu de neige se marche très bien.
    const o = opts || {};
    const max = num(meteo.max); const precip = num(meteo.precip);
    const pluie = num(meteo.pluie); const neige = num(meteo.neige);
    if (o.chargeLourde) return { mode: 'voiture', minutes: 20, raison: 'des choses lourdes à transporter' };
    if (pluie >= 5 || (precip >= 70 && max > 2 && neige < 1)) return { mode: 'voiture', minutes: 20, raison: 'pluie' };
    if (neige >= 10) return { mode: 'voiture', minutes: 20, raison: 'grosse bordée de neige' };
    if (max < -22) return { mode: 'voiture', minutes: 20, raison: 'grand froid' };
    if (o.presse && max >= 5 && precip <= 30) return { mode: 'vélo', minutes: 15, raison: 'beau temps, départ serré' };
    if (neige > 0) return { mode: 'marche', minutes: 30, raison: 'un peu de neige, ça se marche' };
    return { mode: 'marche', minutes: 30, raison: max >= 5 ? 'beau temps' : 'temps sec' };
  }

  function computeMeteo(raw, now) {
    const list = rows(raw, 'Météo').map(function (m) {
      return {
        date: str(m['Date']).slice(0, 10), resume: str(m['Résumé']), max: m['Max'], min: m['Min'],
        precip: m['Précipitations (%)'], transport: str(m['Transport']), raison: str(m['Raison']),
        depart: str(m['Départ']), lever: str(m['Lever']), coucher: str(m['Coucher']),
        matin: str(m['Matin']), soir: str(m['Soir'])
      };
    });
    const t = iso(now); const dm = iso(addDays(now, 1));
    return {
      aujourdhui: list.find(function (m) { return m.date === t; }) || null,
      demain: list.find(function (m) { return m.date === dm; }) || null
    };
  }

  /* ---------- Moment de la journée ---------- */
  function computeMoment(reg, now) {
    const minNow = now.getHours() * 60 + now.getMinutes();
    const soir = minutesOf(reg.heure_routine_soir || '21:00');
    const prep = minutesOf(reg.heure_preparer_demain || '18:00');
    const auto = str(reg.theme_soir || 'auto').toLowerCase() !== 'non';
    const estSoir = soir !== null && (minNow >= soir || minNow < 4 * 60);
    return {
      estSoir: estSoir,
      themeSoir: auto && estSoir,
      preparerDemain: prep !== null && minNow >= prep && !estSoir,
      heureRoutine: hhmm(soir)
    };
  }

  /* ---------- Intentions : journal ---------- */
  function computeJournalIntentions(raw, now) {
    const list = rows(raw, 'Intentions').map(function (it) {
      return {
        id: str(it['ID']), date: str(it['Date']).slice(0, 10), texte: str(it['Intention'] || it['Texte']),
        raison: str(it['Raison']), minimale: str(it['Version minimale']), pleine: str(it['Version pleine']),
        faite: str(it['Faite']).toLowerCase(), notes: str(it['Notes du soir'])
      };
    }).filter(function (i) { return i.texte && i.date; })
      .sort(function (a, b) { return b.date.localeCompare(a.date); });
    const parJour = {};
    list.forEach(function (i) { (parJour[i.date] = parJour[i.date] || []).push(i); });
    const ressentis = rows(raw, 'Ressentis').map(function (r) {
      return { mois: str(r['Mois']), texte: str(r['Texte']) };
    }).filter(function (r) { return r.texte; }).sort(function (a, b) { return b.mois.localeCompare(a.mois); });
    return {
      jours: Object.keys(parJour).sort().reverse().map(function (d) { return { date: d, jour: jourNom(d), items: parJour[d] }; }),
      ressentis: ressentis
    };
  }

  /* ---------- Bilans : un résumé par jour, écrit au bilan du soir ---------- */
  function computeBilans(raw) {
    const list = rows(raw, 'Bilans').map(function (b) {
      return { date: str(b['Date']).slice(0, 10), titre: str(b['Titre']), resume: str(b['Résumé'] || b['Resume']) };
    }).filter(function (b) { return b.date && b.resume; });
    const parDate = {};
    list.forEach(function (b) { parDate[b.date] = b; });
    return { parDate: parDate, total: list.length };
  }

  /* ---------- Spiritualité ---------- */
  function computeSpiritualite(raw, now) {
    const debut = iso(startOfWeek(now));
    const meditations = rows(raw, 'Méditations').map(function (m) {
      return { date: str(m['Date']).slice(0, 10), minutes: num(m['Minutes']), version: str(m['Version']).toLowerCase(), notes: str(m['Notes']) };
    }).filter(function (m) { return m.date; }).sort(function (a, b) { return b.date.localeCompare(a.date); });
    const semaine = meditations.filter(function (m) { return m.date >= debut; });
    const citations = rows(raw, 'Citations').map(function (c) {
      return { id: str(c['ID']), texte: str(c['Texte']), livre: str(c['Livre']), chapitre: str(c['Chapitre']), page: str(c['Page']),
        choisieLe: str(c['Choisie le']).slice(0, 10), pourquoi: str(c['Pourquoi']) };
    }).filter(function (c) { return c.texte && c.livre; }) // jamais de citation sans source
      // La citation choisie par Sélian (bilan du soir) passe en premier ; la plus récente d'abord.
      .sort(function (a, b) { return (b.choisieLe || '').localeCompare(a.choisieLe || ''); });
    // Trois citations au plus : celles choisies par Sélian d'abord, puis les autres à tour de rôle selon le jour.
    const choisies = citations.filter(function (c) { return c.choisieLe; }).slice(0, 3);
    const autres = citations.filter(function (c) { return !c.choisieLe; });
    const jourNum = Math.floor(new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() / 86400000);
    const tour = [];
    for (let i = 0; i < autres.length && choisies.length + tour.length < 3; i++) tour.push(autres[(jourNum + i) % autres.length]);
    const citationsVisibles = choisies.concat(tour);
    // Activités du centre de méditation (onglet Centre, tiré des calendriers mensuels du centre)
    const auj = iso(now);
    const centre = rows(raw, 'Centre').map(function (c) {
      return { id: str(c['ID']), date: str(c['Date']).slice(0, 10), debut: str(c['Début']), fin: str(c['Fin']),
        titre: str(c['Activité']), prix: /^\d+(?:[.,]\d+)?$/.test(str(c['Prix'])) ? str(c['Prix']) + ' $' : str(c['Prix']), notes: str(c['Notes']) };
    }).filter(function (c) { return c.date && c.titre && c.date >= auj; })
      .sort(function (a, b) { return (a.date + a.debut).localeCompare(b.date + b.debut); })
      .map(function (c) { return Object.assign({ jour: jourNom(c.date) }, c); });
    return {
      centre: centre,
      semaine: semaine.map(function (m) { return Object.assign({ jour: jourNom(m.date) }, m); }),
      minutesSemaine: semaine.reduce(function (a, m) { return a + m.minutes; }, 0),
      citations: citationsVisibles
    };
  }

  /* ---------- Sport ---------- */
  function computeSport(raw, reg, now, fixes) {
    const debutSemaine = iso(startOfWeek(now));
    const ym = iso(now).slice(0, 7);
    const list = rows(raw, 'Sport').map(function (s) {
      return { date: str(s['Date']).slice(0, 10), activite: str(s['Activité']), version: str(s['Version']).toLowerCase(), minutes: num(s['Minutes']), notes: str(s['Notes']) };
    }).filter(function (s) { return s.date && s.activite; }).sort(function (a, b) { return b.date.localeCompare(a.date); });
    const estEscalade = function (s) { return s.activite.toLowerCase().indexOf('escalade') !== -1; };
    const semaine = list.filter(function (s) { return s.date >= debutSemaine; });
    const escaladeSemaine = semaine.filter(estEscalade);
    const visitesMois = list.filter(function (s) { return estEscalade(s) && s.date.slice(0, 7) === ym; }).length;
    const abonnement = (fixes || []).find(function (f) { return f.nom.toLowerCase().indexOf('escalade') !== -1; });
    return {
      semaine: semaine.map(function (s) { return Object.assign({ jour: jourNom(s.date) }, s); }),
      escaladeSemaine: escaladeSemaine.map(function (s) { return jourNom(s.date); }),
      objectifEscalade: num(reg.objectif_escalade_semaine) || 2,
      visitesMois: visitesMois,
      coutParVisite: abonnement && visitesMois > 0 ? F.round2(abonnement.montantTTC / visitesMois) : null,
      suggererAmi: escaladeSemaine.length === 0 && now.getDay() >= 3
    };
  }

  /* ---------- Alimentation ---------- */
  function computeAlimentation(raw, now) {
    const t = iso(now); const fin = iso(addDays(now, 6));
    const repas = rows(raw, 'Repas').map(function (r) {
      const lignes = function (v) { return str(v).split(/\n|\s\|\s/).map(function (x) { return x.trim(); }).filter(Boolean); };
      return {
        id: str(r['ID']), nom: str(r['Nom']), description: str(r['Description']), photo: str(r['Photo']),
        ingredients: lignes(r['Ingrédients']), etapes: lignes(r['Étapes']), notes: str(r['Notes']),
        ajoute: str(r['Ajouté le']).slice(0, 10), source: str(r['Source']),
        aAnalyser: str(r['Analysé']).toLowerCase() === 'non'
      };
    }).filter(function (r) { return r.nom; });
    const plan = rows(raw, 'Plan semaine').map(function (p) {
      return { date: str(p['Date']).slice(0, 10), moment: str(p['Moment']) || 'Souper', repas: str(p['Repas']), notes: str(p['Notes']) };
    }).filter(function (p) { return p.date >= t && p.date <= fin && p.repas; })
      .sort(function (a, b) { return a.date.localeCompare(b.date); })
      .map(function (p) { return Object.assign({ jour: jourNom(p.date) }, p); });
    const articles = rows(raw, 'Épicerie').map(function (e) {
      return { id: str(e['ID']), article: str(e['Article']), rayon: str(e['Rayon']) || 'Autre', magasin: str(e['Magasin']), coche: str(e['Coché']).toLowerCase() === 'oui', nouveaute: str(e['Nouveauté']).toLowerCase() === 'oui' };
    }).filter(function (e) { return e.article; });
    const magasins = {};
    articles.forEach(function (a) {
      const m = a.magasin || 'Épicerie';
      magasins[m] = magasins[m] || {};
      (magasins[m][a.rayon] = magasins[m][a.rayon] || []).push(a);
    });
    return { repas: repas, plan: plan, magasins: magasins, restants: articles.filter(function (a) { return !a.coche; }).length };
  }

  /* ---------- Relation ---------- */
  function computeRelation(raw, reg) {
    const nom = str(reg.nom_partenaire) || 'l\'autre personne';
    const list = rows(raw, 'Relation').map(function (r) {
      return { id: str(r['ID']), date: str(r['Date']).slice(0, 10), voix: str(r['Voix']), texte: str(r['Texte']), reformulation: str(r['Reformulation']), statut: str(r['Statut']) };
    }).filter(function (r) { return r.texte; }).sort(function (a, b) { return b.date.localeCompare(a.date); });
    return { nom: nom, notes: list };
  }

  /* ---------- Sommeil et programmation ---------- */
  function computeSante(raw, reg, now) {
    const debut = iso(addDays(now, -6));
    const sommeil = rows(raw, 'Sommeil').map(function (s) {
      return { date: str(s['Date']).slice(0, 10), medicament: str(s['Médicament']).toLowerCase(), coucher: str(s['Coucher']), lever: str(s['Lever']), qualite: str(s['Qualité']), notes: str(s['Notes']) };
    }).filter(function (s) { return s.date >= debut; }).sort(function (a, b) { return b.date.localeCompare(a.date); })
      .map(function (s) { return Object.assign({ jour: jourNom(s.date) }, s); });
    const debutSemaine = iso(startOfWeek(now));
    const prog = rows(raw, 'Programmation').map(function (p) {
      return { date: str(p['Date']).slice(0, 10), minutes: num(p['Minutes']), fin: str(p['Heure de fin']) };
    }).filter(function (p) { return p.date >= debutSemaine; });
    const minutesSemaine = prog.reduce(function (a, p) { return a + p.minutes; }, 0);
    const soirsTard = prog.filter(function (p) { const m = minutesOf(p.fin); return m !== null && (m >= 22 * 60 + 30 || m < 4 * 60); }).length;
    const ecrans = rows(raw, 'Écrans').map(function (e) {
      return { date: str(e['Date']).slice(0, 10), minutes: num(e['Minutes']), deverrouillages: num(e['Déverrouillages']), applis: str(e['Applis principales']), derniere: str(e['Dernière utilisation']) };
    }).filter(function (e) { return e.date >= debut; }).sort(function (a, b) { return b.date.localeCompare(a.date); })
      .map(function (e) { return Object.assign({ jour: jourNom(e.date) }, e); });
    return {
      sommeil: sommeil,
      ecrans: ecrans,
      programmationHeures: Math.round(minutesSemaine / 6) / 10,
      repereHeures: num(reg.repere_programmation_h) || null,
      soirsTard: soirsTard
    };
  }

  function computeVie(raw, dash) {
    const now = dash.now;
    const reg = dash.reglages || {};
    return {
      bilanFinances: bilanFinances(dash),
      payesDuMois: payesDuMois(reg.date_paye_connue, now),
      seuilReflexion: num(reg.seuil_achat_reflexion) || 50,
      commun: computeCommun(raw, reg, now),
      longTerme: computeLongTerme(raw),
      demarches: computeDemarches(raw, now),
      dettes: computeDettes(raw),
      calendriers: computeCalendriers(raw, dash.agenda),
      meteo: computeMeteo(raw, now),
      moment: computeMoment(reg, now),
      journal: computeJournalIntentions(raw, now),
      bilans: computeBilans(raw),
      spiritualite: computeSpiritualite(raw, now),
      sport: computeSport(raw, reg, now, dash.fixes),
      alimentation: computeAlimentation(raw, now),
      relation: computeRelation(raw, reg),
      sante: computeSante(raw, reg, now)
    };
  }

  const api = {
    computeVie: computeVie, suggererTransport: suggererTransport, payesDuMois: payesDuMois,
    rythmeEnveloppe: rythmeEnveloppe, minutesOf: minutesOf, hhmm: hhmm, jourNom: jourNom
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.Vie = api;
})(typeof window !== 'undefined' ? window : globalThis);
