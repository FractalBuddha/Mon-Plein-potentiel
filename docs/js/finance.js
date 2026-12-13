/**
 * Moteur de calcul financier pur (testable en Node et dans le navigateur).
 * Gère les taxes du Québec (0 %, 9 %, 14,975 %), le mois budgétaire,
 * l'anti-double comptage, les détails de factures et le seuil de prudence du coussin,
 * ainsi que les données de l'écran Aujourd'hui (intentions, prochaine action, points saillants).
 */
(function (global) {
  function parseNumber(val) {
    if (typeof val === 'number') return isFinite(val) ? val : 0;
    if (val === null || val === undefined || val === '') return 0;
    const cleaned = String(val)
      .replace(/\u00A0|\s/g, '')
      .replace(/\$/g, '')
      .replace(/,/g, '.');
    const num = parseFloat(cleaned);
    return isFinite(num) ? num : 0;
  }

  function round2(n) {
    return Math.round((n + Number.EPSILON) * 100) / 100;
  }

  /** Nombre de versements comptés par mois selon la fréquence (autres fréquences : non comptées). */
  function facteurMensuel(frequence) {
    const f = String(frequence || '').toLowerCase().trim();
    if (f === 'mensuel') return 1;
    if (f === 'aux deux semaines' || f === 'deux semaines' || f === 'bimensuel') return 2;
    return 0;
  }

  function formatMoney(n, withDecimals) {
    const val = isFinite(n) ? n : 0;
    const abs = Math.abs(val);
    const opts = withDecimals
      ? { minimumFractionDigits: 2, maximumFractionDigits: 2 }
      : { minimumFractionDigits: 0, maximumFractionDigits: 0 };
    const formatted = abs.toLocaleString('fr-CA', opts).replace(/\s/g, '\u00A0');
    return (val < -0.004 ? '\u2212' : '') + formatted + '\u00A0$';
  }

  function sheetToObjects(rows) {
    if (!Array.isArray(rows) || rows.length < 2) return [];
    const headers = rows[0].map(function (h) { return String(h || '').trim(); });
    const out = [];
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      if (!row || row.every(function (c) { return c === '' || c === null || c === undefined; })) continue;
      const obj = { _row: i + 1 };
      headers.forEach(function (h, idx) {
        if (h) obj[h] = row[idx];
      });
      out.push(obj);
    }
    return out;
  }

  function parseIsoDate(str) {
    if (!str) return null;
    const s = String(str).trim().slice(0, 10);
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }

  function toYearMonth(dateObj) {
    return dateObj.getFullYear() + '-' + String(dateObj.getMonth() + 1).padStart(2, '0');
  }

  function isoOf(dateObj) {
    return toYearMonth(dateObj) + '-' + String(dateObj.getDate()).padStart(2, '0');
  }

  function parseReglages(rows) {
    const map = {};
    sheetToObjects(rows).forEach(function (r) {
      const k = String(r['Clé'] || r['Cle'] || '').trim();
      if (k) map[k] = String(r['Valeur'] !== undefined ? r['Valeur'] : '').trim();
    });
    return map;
  }

  function computeFixeItem(row) {
    const montantHT = parseNumber(row['Montant'] !== undefined ? row['Montant'] : row['Montant avant taxes']);
    let taux = 0;
    if (row['Taux taxe (%)'] !== undefined && row['Taux taxe (%)'] !== '') {
      taux = parseNumber(row['Taux taxe (%)']);
    } else if (row['Taxable (Oui/Non)'] !== undefined) {
      const tx = String(row['Taxable (Oui/Non)']).trim().toLowerCase();
      taux = (tx === 'oui' || tx === 'true' || tx === '1') ? 14.975 : 0;
    }
    const montantTTC = round2(montantHT * (1 + taux / 100));
    return {
      id: String(row['ID'] || '').trim(),
      nom: String(row['Nom'] || row['Description'] || '').trim(),
      montantHT: round2(montantHT),
      tauxTaxe: taux,
      montantTTC: montantTTC,
      jourPaiement: row['Jour paiement'] || '',
      notes: String(row['Notes'] || '').trim()
    };
  }

  function parseDetails(detailsStr) {
    if (!detailsStr) return [];
    return String(detailsStr)
      .split(/\s*\|\s*|\n+/)
      .map(function (s) { return s.trim(); })
      .filter(Boolean);
  }

  function detectDuplicates(depenses) {
    const seen = {};
    const warnings = [];
    depenses.forEach(function (d) {
      const key = d.date + '|' + round2(d.montant).toFixed(2);
      if (seen[key]) {
        // Deux articles d'une même facture ne sont pas un doublon
        if (!d.noFacture || d.noFacture !== seen[key].noFacture) {
          warnings.push({
            date: d.date,
            montant: d.montant,
            a: seen[key].marchand,
            b: d.marchand
          });
        }
      } else {
        seen[key] = d;
      }
    });
    return warnings;
  }

  function computeDashboard(rawData, nowDate) {
    const now = nowDate instanceof Date ? nowDate : new Date();
    const currentYM = toYearMonth(now);
    const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const joursRestants = Math.max(1, daysInMonth - now.getDate() + 1);

    const reglages = parseReglages(rawData['Réglages'] || []);

    // 1. Revenus
    const revenus = sheetToObjects(rawData['Revenus'] || []).map(function (r) {
      return {
        id: String(r['ID'] || '').trim(),
        nom: String(r['Nom'] || '').trim(),
        montant: round2(parseNumber(r['Montant'])),
        frequence: String(r['Fréquence'] || r['Frequence'] || 'Mensuel').trim(),
        jourDepot: r['Jour dépôt'] || r['Jour depot'] || '',
        notes: String(r['Notes'] || '').trim()
      };
    });
    // Paye aux deux semaines : le budget se calcule sur deux payes par mois (cahier, section 7).
    // Les mois à trois payes, la troisième n'est pas comptée ici (elle peut aller à l'épargne).
    const revenusMensuels = round2(
      revenus.reduce(function (acc, r) { return acc + r.montant * facteurMensuel(r.frequence); }, 0)
    );

    // 2. Fixes (avec taxes QC 0%, 9%, 14,975%)
    const fixes = sheetToObjects(rawData['Fixes'] || []).map(computeFixeItem);
    const totalFixesTTC = round2(fixes.reduce(function (acc, f) { return acc + f.montantTTC; }, 0));
    const disponibleApresFixes = round2(revenusMensuels - totalFixesTTC);

    // 3. Comptes (séparer Courant vs Secours)
    const comptes = sheetToObjects(rawData['Comptes'] || []).map(function (c) {
      return {
        id: String(c['ID'] || '').trim(),
        nom: String(c['Nom'] || '').trim(),
        type: String(c['Type'] || 'Courant').trim(),
        solde: round2(parseNumber(c['Solde'])),
        dateReleve: String(c['Date relevé'] || '').trim()
      };
    });
    // Compte courant = seulement les comptes bancaires ; les cartes de crédit sont montrées à part (montant à payer).
    function estCarte(c) { const t = c.type.toLowerCase(); return t === 'carte' || t.indexOf('crédit') !== -1 || t.indexOf('credit') !== -1; }
    const soldeCourant = round2(
      comptes
        .filter(function (c) { return c.type.toLowerCase() !== 'secours' && !estCarte(c); })
        .reduce(function (acc, c) { return acc + c.solde; }, 0)
    );
    const cartesPerso = comptes.filter(estCarte).map(function (c) { return { nom: c.nom, aPayer: round2(Math.abs(c.solde)), date: c.dateReleve }; });
    const soldeSecours = round2(
      comptes
        .filter(function (c) { return c.type.toLowerCase() === 'secours'; })
        .reduce(function (acc, c) { return acc + c.solde; }, 0)
    );

    // 4. Budgets & icônes
    const budgets = sheetToObjects(rawData['Budgets'] || []).map(function (b) {
      const rawBud = b['Budget mensuel'];
      const hasBudget = rawBud !== '' && rawBud !== null && rawBud !== undefined && parseNumber(rawBud) > 0;
      return {
        categorie: String(b['Catégorie'] || b['Categorie'] || '').trim(),
        icone: String(b['Icône'] || b['Icone'] || '•').trim(),
        budget: hasBudget ? round2(parseNumber(rawBud)) : null
      };
    });
    const iconByCat = {};
    budgets.forEach(function (b) { iconByCat[b.categorie.toLowerCase()] = b.icone; });

    // 5. Dépenses
    const allDepenses = sheetToObjects(rawData['Dépenses'] || []).map(function (d) {
      const cat = String(d['Catégorie'] || d['Categorie'] || 'Autre').trim();
      return {
        id: String(d['ID'] || '').trim(),
        date: String(d['Date'] || '').trim().slice(0, 10),
        dateObj: parseIsoDate(d['Date']),
        marchand: String(d['Marchand'] || d['Description'] || '').trim(),
        categorie: cat,
        icone: iconByCat[cat.toLowerCase()] || '🧾',
        montant: round2(parseNumber(d['Montant'])),
        type: String(d['Type'] || 'Courant').trim(),
        noFacture: String(d['No facture'] || '').trim(),
        details: parseDetails(d['Détails'] || d['Details'] || '')
      };
    }).sort(function (a, b) {
      return (b.date || '').localeCompare(a.date || '');
    });

    // Exclure Type === 'Fixe' des dépenses variables (anti-double comptage)
    // Les prêts aux amis (Type « Prêt ») ne sont pas des dépenses : ils sont suivis à part.
    function estPret(d) {
      const t = d.type.toLowerCase();
      return t === 'prêt' || t === 'pret';
    }
    // L'épicerie est toujours une dépense commune : elle ne réduit jamais le budget perso.
    function estEpicerie(d) {
      return d.categorie.toLowerCase().indexOf('épicerie') !== -1 || d.categorie.toLowerCase().indexOf('epicerie') !== -1;
    }
    const depensesVariables = allDepenses.filter(function (d) {
      return d.type.toLowerCase() !== 'fixe' && !estPret(d) && !estEpicerie(d);
    });

    // Prêts : montant positif = prêté, négatif = remboursé. Regroupés par personne (colonne Marchand).
    const pretsParPersonne = {};
    allDepenses.filter(estPret).forEach(function (d) {
      const nom = d.marchand || 'Sans nom';
      const k = nom.toLowerCase();
      if (!pretsParPersonne[k]) pretsParPersonne[k] = { nom: nom, prete: 0, rembourse: 0, depuis: d.date };
      const p = pretsParPersonne[k];
      if (d.montant >= 0) p.prete = round2(p.prete + d.montant);
      else p.rembourse = round2(p.rembourse - d.montant);
      if (d.date && (!p.depuis || d.date < p.depuis)) p.depuis = d.date;
    });
    const prets = Object.keys(pretsParPersonne).map(function (k) {
      const p = pretsParPersonne[k];
      p.solde = round2(p.prete - p.rembourse);
      return p;
    }).sort(function (a, b) { return a.nom.localeCompare(b.nom, 'fr'); });
    const depensesMoisListe = depensesVariables.filter(function (d) {
      return d.dateObj && toYearMonth(d.dateObj) === currentYM;
    });
    const totalDepensesMois = round2(
      depensesMoisListe.reduce(function (acc, d) { return acc + d.montant; }, 0)
    );

    const doublons = detectDuplicates(depensesMoisListe);

    // 6. Prévus (dépenses à venir = borne haute ; entrées extras = seulement si Fait)
    const prevus = sheetToObjects(rawData['Prévus'] || []).map(function (p) {
      const min = round2(parseNumber(p['Montant min']));
      const maxRaw = p['Montant max'];
      const max = (maxRaw === '' || maxRaw === null || maxRaw === undefined) ? min : round2(parseNumber(maxRaw));
      return {
        id: String(p['ID'] || '').trim(),
        date: String(p['Date'] || '').trim().slice(0, 10),
        dateObj: parseIsoDate(p['Date']),
        type: String(p['Type'] || 'Dépense').trim(),
        description: String(p['Description'] || '').trim(),
        min: min,
        max: Math.max(min, max),
        statut: String(p['Statut'] || 'Prévu').trim()
      };
    });

    const depensesPrevuesMois = prevus.filter(function (p) {
      return p.type.toLowerCase().indexOf('dépense') !== -1 &&
        p.statut.toLowerCase() === 'prévu' &&
        p.dateObj && toYearMonth(p.dateObj) === currentYM;
    });
    const totalPrevusMoisMax = round2(
      depensesPrevuesMois.reduce(function (acc, p) { return acc + p.max; }, 0)
    );

    const entreesExtrasMois = prevus.filter(function (p) {
      return p.type.toLowerCase().indexOf('entrée') !== -1 &&
        p.statut.toLowerCase() === 'fait' &&
        p.dateObj && toYearMonth(p.dateObj) === currentYM;
    });
    const totalExtrasRecus = round2(
      entreesExtrasMois.reduce(function (acc, p) { return acc + p.min; }, 0)
    );

    const aVenir = prevus
      .filter(function (p) { return p.statut.toLowerCase() === 'prévu'; })
      .sort(function (a, b) { return (a.date || '').localeCompare(b.date || ''); });

    // 7. Chiffre clé : Il te reste ce mois-ci
    const resteCeMois = round2(
      revenusMensuels + totalExtrasRecus - totalFixesTTC - totalDepensesMois - totalPrevusMoisMax
    );
    const resteParJour = round2(resteCeMois / joursRestants);

    // 8. Budgets par catégorie ce mois-ci
    const depParCat = {};
    depensesMoisListe.forEach(function (d) {
      const k = d.categorie.toLowerCase();
      depParCat[k] = round2((depParCat[k] || 0) + d.montant);
    });
    const budgetsAvecSuivi = budgets.map(function (b) {
      const depense = depParCat[b.categorie.toLowerCase()] || 0;
      const pct = b.budget ? Math.min(100, Math.round((depense / b.budget) * 100)) : null;
      return {
        categorie: b.categorie,
        icone: b.icone,
        budget: b.budget,
        depense: depense,
        reste: b.budget !== null ? round2(b.budget - depense) : null,
        pct: pct,
        depasse: b.budget !== null && depense > b.budget
      };
    });
    const totalBudgetsAlloues = round2(
      budgetsAvecSuivi.reduce(function (acc, b) { return acc + (b.budget || 0); }, 0)
    );
    const nonAttribue = round2(disponibleApresFixes - totalBudgetsAlloues);

    // 9. Coussin de secours (jamais le montant brut affiché ; garde-fou 30 jours minimum)
    const seuilJours = Math.max(7, parseNumber(reglages['seuil_jours_coussin'] || 30));
    const depensesCourantes = depensesVariables.filter(function (d) {
      return d.type.toLowerCase() === 'courant' && d.dateObj;
    });
    let oldestDate = null;
    depensesCourantes.forEach(function (d) {
      if (!oldestDate || d.dateObj < oldestDate) oldestDate = d.dateObj;
    });
    const joursHistorique = oldestDate
      ? Math.floor((now.getTime() - oldestDate.getTime()) / (1000 * 60 * 60 * 24)) + 1
      : 0;

    let coussin = {
      disponible: soldeSecours > 0,
      statut: 'historique_insuffisant',
      message: 'L\'estimation s\'affinera automatiquement après ' + seuilJours + ' jours de suivi.',
      ecartMensuel: 0,
      dureeTexte: ''
    };

    if (soldeSecours > 0 && joursHistorique >= seuilJours) {
      const fenetreJours = Math.min(90, joursHistorique);
      const debutFenetre = new Date(now.getFullYear(), now.getMonth(), now.getDate() - fenetreJours);
      const depFenetre = depensesCourantes
        .filter(function (d) { return d.dateObj >= debutFenetre && d.dateObj <= now; })
        .reduce(function (acc, d) { return acc + d.montant; }, 0);
      const moyenneVariableMensuelle = (depFenetre / fenetreJours) * 30.44;
      const ecartMensuel = round2((totalFixesTTC + moyenneVariableMensuelle) - revenusMensuels);

      if (ecartMensuel <= 5) {
        coussin = {
          disponible: true,
          statut: 'stable',
          ecartMensuel: 0,
          message: 'Au rythme actuel, tes revenus couvrent tes dépenses courantes. Ton coussin reste intact.'
        };
      } else {
        const moisCouverts = Math.floor(soldeSecours / ecartMensuel);
        const ans = Math.floor(moisCouverts / 12);
        const moisReste = moisCouverts % 12;
        const dureeTexte = ans >= 1
          ? (ans + ' an' + (ans > 1 ? 's' : '') + (moisReste > 0 ? ' et ' + moisReste + ' mois' : ''))
          : (Math.max(1, moisCouverts) + ' mois');
        coussin = {
          disponible: true,
          statut: 'couverture',
          ecartMensuel: ecartMensuel,
          dureeTexte: dureeTexte,
          message: 'Au rythme des ' + fenetreJours + ' derniers jours, il manque environ ' +
            formatMoney(ecartMensuel, false) + ' par mois. Ton coussin te couvre pour environ ' + dureeTexte + '.'
        };
      }
    }

    // 10. Agenda, Pensées, Bons coups
    const agenda = sheetToObjects(rawData['Agenda'] || []).map(function (a) {
      return {
        id: String(a['ID'] || '').trim(),
        date: String(a['Date'] || '').trim().slice(0, 10),
        dateObj: parseIsoDate(a['Date']),
        heure: String(a['Heure'] || '').trim(),
        titre: String(a['Titre'] || a['Événement'] || '').trim(),
        statut: String(a['Statut'] || 'À faire').trim(),
        notes: String(a['Notes'] || '').trim(),
        domaine: String(a['Domaine'] || '').trim(),
        fin: String(a['Fin'] || '').trim(),
        calendrier: String(a['Calendrier'] || '').trim()
      };
    }).sort(function (a, b) {
      return ((a.date || '') + (a.heure || '')).localeCompare((b.date || '') + (b.heure || ''));
    });

    // 11. Aujourd'hui : intentions du jour, prochaine action
    const todayIso = isoOf(now);
    const intentions = sheetToObjects(rawData['Intentions'] || []).map(function (it) {
      return {
        id: String(it['ID'] || '').trim(),
        date: String(it['Date'] || '').trim().slice(0, 10),
        texte: String(it['Intention'] || it['Texte'] || '').trim(),
        raison: String(it['Raison'] || '').trim(),
        minimale: String(it['Version minimale'] || '').trim(),
        pleine: String(it['Version pleine'] || '').trim(),
        faite: String(it['Faite'] || '').trim().toLowerCase()
      };
    }).filter(function (it) { return it.texte && it.date === todayIso; });

    const actions = sheetToObjects(rawData['Actions'] || []).map(function (ac) {
      return {
        id: String(ac['ID'] || '').trim(),
        ordre: parseNumber(ac['Ordre']) || 999,
        texte: String(ac['Action'] || ac['Texte'] || '').trim(),
        detail: String(ac['Détail'] || ac['Detail'] || '').trim(),
        domaine: String(ac['Domaine'] || '').trim(),
        statut: String(ac['Statut'] || 'À faire').trim()
      };
    }).filter(function (ac) { return ac.texte; })
      .sort(function (a, b) { return a.ordre - b.ordre; });
    const actionsAFaire = actions.filter(function (ac) { const st = ac.statut.toLowerCase(); return st !== 'fait' && st.indexOf('retir') !== 0; });
    const actionsFaites = actions.filter(function (ac) { return ac.statut.toLowerCase() === 'fait'; });

    const agendaAujourdhui = agenda.filter(function (a) {
      return a.date === todayIso && a.statut.toLowerCase() !== 'annulé';
    });

    const pensees = sheetToObjects(rawData['Pensées'] || []).map(function (p) {
      return {
        id: String(p['ID'] || '').trim(),
        ordre: parseNumber(p['Ordre']) || 999,
        texte: String(p['Texte'] || p['Pensée'] || '').trim(),
        date: String(p['Date ajout'] || '').trim(),
        pourLe: String(p['Pour le'] || '').trim().slice(0, 10),
        moment: String(p['Moment'] || '').trim().toLowerCase(),
        source: String(p['Source'] || '').trim()
      };
    }).filter(function (p) { return p.texte; })
      .sort(function (a, b) { return a.ordre - b.ordre; });

    const bonsCoups = sheetToObjects(rawData['Bons coups'] || []).map(function (b) {
      return {
        id: String(b['ID'] || '').trim(),
        date: String(b['Date'] || '').trim().slice(0, 10),
        texte: String(b['Texte'] || '').trim(),
        categorie: String(b['Catégorie'] || '').trim()
      };
    }).filter(function (b) { return b.texte; })
      .sort(function (a, b) { return (b.date || '').localeCompare(a.date || ''); });

    return {
      now: now,
      currentYM: currentYM,
      joursRestants: joursRestants,
      reglages: reglages,
      revenus: revenus,
      revenusMensuels: revenusMensuels,
      fixes: fixes,
      totalFixesTTC: totalFixesTTC,
      disponibleApresFixes: disponibleApresFixes,
      soldeCourant: soldeCourant,
      cartesPerso: cartesPerso,
      budgets: budgetsAvecSuivi,
      totalBudgetsAlloues: totalBudgetsAlloues,
      nonAttribue: nonAttribue,
      allDepenses: depensesVariables,
      prets: prets,
      depensesMois: depensesMoisListe,
      totalDepensesMois: totalDepensesMois,
      doublons: doublons,
      prevus: prevus,
      aVenir: aVenir,
      totalPrevusMoisMax: totalPrevusMoisMax,
      totalExtrasRecus: totalExtrasRecus,
      resteCeMois: resteCeMois,
      resteParJour: resteParJour,
      coussin: coussin,
      agenda: agenda,
      pensees: pensees,
      bonsCoups: bonsCoups,
      intentions: intentions,
      actionsAFaire: actionsAFaire,
      actionsFaites: actionsFaites,
      agendaAujourdhui: agendaAujourdhui
    };
  }

  const api = {
    parseNumber: parseNumber,
    round2: round2,
    formatMoney: formatMoney,
    sheetToObjects: sheetToObjects,
    parseIsoDate: parseIsoDate,
    isoOf: isoOf,
    facteurMensuel: facteurMensuel,
    computeFixeItem: computeFixeItem,
    parseDetails: parseDetails,
    detectDuplicates: detectDuplicates,
    computeDashboard: computeDashboard
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.Finance = api;
})(typeof window !== 'undefined' ? window : globalThis);
