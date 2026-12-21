'use strict';
const assert = require('assert');
const Finance = require('../docs/js/finance.js');
const Vie = require('../docs/js/vie.js');
const DemoData = require('../docs/js/demo-data.js');
const StayFree = require('../docs/js/stayfree.js');
const Cuisine = require('../docs/js/cuisine.js');
const Meditation = require('../docs/js/meditation.js');

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log('✓ ' + name);
}

test('Taxes du Québec sur les dépenses fixes (0 %, 9 %, 14,975 %)', () => {
  const f0 = Finance.computeFixeItem({ Nom: 'Loyer', Montant: 1000, 'Taux taxe (%)': 0 });
  const f9 = Finance.computeFixeItem({ Nom: 'Assurance', Montant: 100, 'Taux taxe (%)': 9 });
  const f15 = Finance.computeFixeItem({ Nom: 'Téléphone', Montant: 50, 'Taux taxe (%)': 14.975 });
  assert.strictEqual(f0.montantTTC, 1000);
  assert.strictEqual(f9.montantTTC, 109);
  assert.strictEqual(f15.montantTTC, 57.49);
});

test('Facteur mensuel des revenus (Mensuel = 1, Aux deux semaines = 2, autre = 0)', () => {
  assert.strictEqual(Finance.facteurMensuel('Mensuel'), 1);
  assert.strictEqual(Finance.facteurMensuel('Aux deux semaines'), 2);
  assert.strictEqual(Finance.facteurMensuel('Annuel'), 0);
});

test('Calcul du tableau de bord sur les données démo : exclut Fixe, Prêt et Épicerie', () => {
  const now = new Date(2026, 11, 13); // 13 décembre 2026
  const raw = DemoData.createDemoData(now);
  raw['Dépenses'].push(['D-999', '2026-12-05', 'Super C', 'Épicerie', 95.00, 'Courant', '', '', '']);
  raw['Dépenses'].push(['D-998', '2026-12-05', 'Assurance', 'Maison', 90.00, 'Fixe', '', '', '']);
  const dash = Finance.computeDashboard(raw, now);
  assert.strictEqual(dash.revenusMensuels, 3300);
  // Aucune épicerie ni Fixe ni Prêt ne doit compter dans depensesMois
  assert.strictEqual(dash.depensesMois.some((d) => d.id === 'D-999' || d.id === 'D-998' || d.id === 'D-106'), false);
  // Prévus max de 120 $ déduit du reste du mois
  assert.strictEqual(dash.totalPrevusMoisMax, 120);
  assert.ok(isFinite(dash.resteCeMois));
});

test('Détection des doublons : tolère une même facture multi-catégories', () => {
  const sameInvoice = Finance.detectDuplicates([
    { date: '2026-12-01', montant: 20, marchand: 'Pharmacie', noFacture: 'F1' },
    { date: '2026-12-01', montant: 20, marchand: 'Pharmacie', noFacture: 'F1' }
  ]);
  assert.strictEqual(sameInvoice.length, 0);
  const dup = Finance.detectDuplicates([
    { date: '2026-12-01', montant: 20, marchand: 'Café A', noFacture: '' },
    { date: '2026-12-01', montant: 20, marchand: 'Café B', noFacture: '' }
  ]);
  assert.strictEqual(dup.length, 1);
});

test('Modules de vie : rappel carte commune, payes du mois et suggestion de transport', () => {
  const now = new Date(2026, 11, 13);
  const raw = DemoData.createDemoData(now);
  const dash = Finance.computeDashboard(raw, now);
  const vie = Vie.computeVie(raw, dash);
  assert.ok(vie.commun.rappelCarte.indexOf('carte commune') !== -1);
  assert.strictEqual(Vie.suggererTransport({ max: 10, precip: 10 }).mode, 'marche');
  assert.strictEqual(Vie.suggererTransport({ max: 10, precip: 10 }, { chargeLourde: true }).mode, 'voiture');
  assert.strictEqual(Vie.suggererTransport({ max: -25, precip: 0 }).mode, 'voiture');
  assert.strictEqual(Vie.suggererTransport({ max: -4, precip: 40, neige: 3 }).mode, 'marche');
  const payes = Vie.payesDuMois('2026-12-04', now);
  assert.deepStrictEqual(payes, ['2026-12-04', '2026-12-18']);
});

test('Lecture StayFree (CSV jour/appli/durée)', () => {
  const csv = [
    'Date,App,Usage (min),Unlocks',
    '2026-12-12,Chrome,45,12',
    '2026-12-12,Messages,15,8',
    '2026-12-11,Chrome,30,10'
  ].join('\n');
  const res = StayFree.lire(csv);
  assert.strictEqual(res.length, 2);
  assert.strictEqual(res[1].date, '2026-12-12');
  assert.strictEqual(res[1].minutes, 60);
});

test('Cuisine : normalisation des ingrédients, rayons et fusion de liste', () => {
  const T = Cuisine._test;
  assert.strictEqual(T.cle('Pois chiches en conserve'), 'pois chiche conserve');
  assert.strictEqual(T.rayonDe(T.cle('Tofu ferme')), 'Protéines végé');
  assert.strictEqual(T.estBase(T.cle('Huile d\'olive')), true);
  const raw = DemoData.createDemoData(new Date(2026, 11, 13));
  const recettes = T.lireRecettes(raw);
  assert.ok(recettes.length >= 3);
  const liste = T.fusionner(recettes.slice(0, 2));
  assert.ok(liste.length > 0);
});

test('Méditations guidées : regroupement, ordre des temps et position dans la minuterie', () => {
  assert.deepStrictEqual(Meditation.lire({}), []);
  const liste = Meditation.lire({ 'Méditations guidées': [
    ['ID', 'Méditation', 'Ordre', 'Minutes', 'Titre', 'Texte'],
    ['1', 'A', 2, 2, 'Deux', ''], ['2', 'A', 1, 5, 'Un', ''], ['3', 'B', 1, 10, 'Seul', ''], ['4', 'B', 2, '', 'Sans durée', '']
  ] });
  assert.deepStrictEqual(liste.map((m) => [m.nom, m.minutes, m.temps.map((b) => b.titre)]), [['A', 7, ['Un', 'Deux']], ['B', 10, ['Seul']]]);
  const temps = liste[0].temps;
  assert.deepStrictEqual(Meditation.position(temps, 0), { index: 0, reste: 300000 });
  assert.deepStrictEqual(Meditation.position(temps, 300000), { index: 1, reste: 120000 });
  assert.strictEqual(Meditation.position(temps, 999999).index, 2);
  assert.deepStrictEqual([5, 14, 40].map(Meditation.version), ['', 'minimale', 'pleine']);
});

console.log('\nTous les tests ont réussi (' + passed + ' suites).');
