/* Icônes au trait (24 × 24), dessinées pour l'app : nature et physique, pas d'émojis. */
(function () {
  const P = {
    soleil: '<path d="M3 17h18"/><path d="M7 17a5 5 0 0 1 10 0"/><path d="M12 6.5V8.5M5.2 10.2l1.4 1.4M18.8 10.2l-1.4 1.4M2.8 14h1.7M19.5 14h1.7"/><path d="M8 20.5h8"/>',
    orbite: '<ellipse cx="12" cy="12" rx="9" ry="4.2" transform="rotate(-24 12 12)"/><circle cx="12" cy="12" r="2.6"/><circle cx="19.4" cy="8.6" r="1.2" fill="currentColor" stroke="none"/>',
    piece: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="8.2" stroke-width="0.6"/><path d="M12 5.6l1.1 2.1 1.3-.6-.5 2.7 2-1.3.5 1.2 1.4-.3-.6 2 .8.5-2.8 2.2.4 1-3.1-.5V17.8h-1v-3.2l-3.1.5.4-1-2.8-2.2.8-.5-.6-2 1.4.3.5-1.2 2 1.3-.5-2.7 1.3.6z"/>',
    balance: '<path d="M12 4v15M7 20h10M5 7h14"/><path d="M5 7l-2.5 6a2.5 2 0 0 0 5 0z"/><path d="M19 7l-2.5 6a2.5 2 0 0 0 5 0z"/><circle cx="12" cy="4" r="1"/>',
    pierres: '<ellipse cx="6" cy="18.5" rx="3.2" ry="1.6"/><ellipse cx="12.5" cy="13" rx="3" ry="1.5"/><ellipse cx="18" cy="7" rx="2.8" ry="1.4"/><path d="M18 3.2v1.2" />',
    pousse: '<path d="M12 21v-9"/><path d="M12 12c0-4 3-6.5 7-6.5 0 4-3 6.5-7 6.5z"/><path d="M12 14.5c0-3-2.4-5-5.5-5 0 3 2.4 5 5.5 5z"/><path d="M8 21h8"/>',
    actualiser: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v4h-4"/>',
    reglages: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/><path d="M4 12h3M11 12h9"/><circle cx="9" cy="12" r="0.01"/>',
    crayon: '<path d="M4 20l1-4.5L15.5 5a2.1 2.1 0 0 1 3 3L8 18.5z"/><path d="M13.5 7l3 3"/>',
    fermer: '<path d="M6 6l12 12M18 6L6 18"/>',
    coche: '<path d="M5 12.5l4.5 4.5L19 7"/>',
    case: '<rect x="4.5" y="4.5" width="15" height="15" rx="3"/>',
    cochee: '<rect x="4.5" y="4.5" width="15" height="15" rx="3"/><path d="M8 12.2l2.8 2.8L16.5 9"/>',
    livre: '<path d="M12 6.5C10 5 7 4.5 4 5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5z"/><path d="M12 6.5v13"/>',
    neige: '<path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9"/><path d="M10 4.5l2 1.5 2-1.5M10 19.5l2-1.5 2 1.5"/>',
    pluie: '<path d="M7 14.5a4 4 0 0 1 .6-8 5.5 5.5 0 0 1 10.3 2A3 3 0 0 1 17.5 14.5z"/><path d="M9 17.5l-1 2.5M13 17.5l-1 2.5M17 17.5l-1 2.5"/>',
    nuage: '<path d="M7 18a4.5 4.5 0 0 1 .5-9 6 6 0 0 1 11.4 2.2A3.4 3.4 0 0 1 18 18z"/>',
    clair: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8"/>',
    eclaircie: '<circle cx="9" cy="9" r="3.2"/><path d="M9 3v1.5M3 9h1.5M4.8 4.8l1 1M13.2 4.8l-1 1"/><path d="M9.5 19a3.6 3.6 0 0 1 .4-7.2 4.8 4.8 0 0 1 9.1 1.8A2.7 2.7 0 0 1 18.3 19z"/>',
    cadenas: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
    etoile: '<path d="M12 3c.8 4.6 4.4 8.2 9 9-4.6.8-8.2 4.4-9 9-.8-4.6-4.4-8.2-9-9 4.6-.8 8.2-4.4 9-9z"/>',
    attention: '<path d="M12 4l9 15.5H3z"/><path d="M12 10v4.5M12 17.2v.01"/>',
    banque: '<path d="M3 9.5L12 4l9 5.5M4.5 20h15M6 10v7.5M10 10v7.5M14 10v7.5M18 10v7.5"/>',
    carte: '<rect x="3" y="6" width="18" height="12.5" rx="2"/><path d="M3 10h18M6.5 15h4"/>',
    repere: '<path d="M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.2"/>',
    horizon: '<path d="M3 15h18M6 19h12"/><path d="M12 11V4M9 7l3-3 3 3"/>',
    bouee: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.8"/><path d="M6 6l3.3 3.3M18 6l-3.3 3.3M6 18l3.3-3.3M18 18l-3.3-3.3"/>',
    liens: '<circle cx="9" cy="12" r="5.5"/><circle cx="15" cy="12" r="5.5"/>',
    pot: '<path d="M8 4.5h8M8.5 4.5v2.5C6 8 5 9.5 5 12v6a2.5 2.5 0 0 0 2.5 2.5h9A2.5 2.5 0 0 0 19 18v-6c0-2.5-1-4-3.5-5V4.5"/><path d="M5 13h14"/>',
    ondes: '<circle cx="12" cy="12" r="1.6"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="8.8" stroke-dasharray="2 2.6"/>',
    montagne: '<path d="M2.5 19.5l6.5-11 4 6.5 2.5-3.5 6 8z"/><path d="M7.2 11.6l1.8 1.4 1.4-1.6"/>',
    carotte: '<path d="M14.5 9.5L4 20c4-1 9.5-4.5 12-8z"/><path d="M14.5 9.5c.5-2.5 2-4 4-5M15.5 10.5c2.5-.5 4-2 5-4M15 10c1-3 .5-5.5-.5-7"/><path d="M8.5 16l1.5 1M11 13.5l1.5 1"/>',
    plume: '<path d="M20 4C11 4 5.5 9.5 5 19"/><path d="M20 4c0 7-4.5 12-11.5 12.5"/><path d="M4 20.5l3-3"/><path d="M11.5 12.5l-3 0M15 9.5l-3.5 0"/>',
    phases: '<circle cx="5" cy="12" r="2.6"/><path d="M12 9.4a2.6 2.6 0 0 1 0 5.2z" fill="currentColor"/><circle cx="12" cy="12" r="2.6"/><circle cx="19" cy="12" r="2.6" fill="currentColor"/>',
    croissant: '<path d="M18.5 15.5A7.5 7.5 0 0 1 8.5 5.5a7.5 7.5 0 1 0 10 10z"/><path d="M16 5.5v2M15 6.5h2"/>',
    photo: '<path d="M4 8h3l1.5-2.5h7L17 8h3v11H4z"/><circle cx="12" cy="13.3" r="3.4"/>',
    bol: '<path d="M3.5 11h17a8.5 7 0 0 1-17 0z"/><path d="M9 20h6"/><path d="M10 8c-1-1.5 1-2.5 0-4M14 8c-1-1.5 1-2.5 0-4"/>',
    velo: '<circle cx="6" cy="16" r="3.6"/><circle cx="18" cy="16" r="3.6"/><path d="M6 16l4-7h5.5L18 16M10 9l2.5 7H6M14 6.5h2.5"/>',
    sac: '<path d="M5 8h14l-1 12.5H6z"/><path d="M9 10V7a3 3 0 0 1 6 0v3"/>',
    sante: '<path d="M12 20.5C6 16.5 3.5 13 3.5 9.5a4.3 4.3 0 0 1 8.5-1 4.3 4.3 0 0 1 8.5 1c0 3.5-2.5 7-8.5 11z"/><path d="M12 10.5v5M9.5 13h5"/>',
    maison: '<path d="M4 11l8-6.5 8 6.5"/><path d="M6 9.5V20h12V9.5"/><path d="M10 20v-5h4v5"/>',
    recu: '<path d="M6 3.5h12v17l-2-1.3-2 1.3-2-1.3-2 1.3-2-1.3-2 1.3z"/><path d="M9 8h6M9 11.5h6M9 15h3.5"/>',
    micro: '<rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5"/>',
    point: '<circle cx="12" cy="12" r="3"/>',
    retour: '<path d="M10 6l-6 6 6 6M4 12h16"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    archive: '<path d="M3.5 5h17v4h-17z"/><path d="M5 9v10.5h14V9M10 13h4"/>'
  };
  const sprite = '<svg xmlns="http://www.w3.org/2000/svg" style="display:none" aria-hidden="true">' +
    Object.keys(P).map(function (k) { return '<symbol id="i-' + k + '" viewBox="0 0 24 24">' + P[k] + '</symbol>'; }).join('') + '</svg>';
  function poser() { if (!document.getElementById('sprite-icones')) { const d = document.createElement('div'); d.id = 'sprite-icones'; d.innerHTML = sprite; document.body.insertBefore(d, document.body.firstChild); } }
  if (document.body) poser(); else document.addEventListener('DOMContentLoaded', poser);

  function ico(nom, cls) {
    const n = Object.prototype.hasOwnProperty.call(P, nom) ? nom : 'point';
    return '<svg class="ic' + (cls ? ' ' + cls : '') + '" aria-hidden="true" focusable="false"><use href="#i-' + n + '"/></svg>';
  }
  /* Les anciennes données (onglet Budgets) gardent des émojis : on les traduit en icônes. */
  const DEPUIS = {
    '🍜': 'bol', '🍲': 'bol', '🚲': 'velo', '🚗': 'velo', '🧗': 'montagne', '🛍️': 'sac', '🛍': 'sac', '💊': 'sante',
    '🏠': 'maison', '🧾': 'recu', '🏦': 'banque', '💳': 'carte', '📌': 'repere', '✨': 'etoile', '🫙': 'pot',
    '🛒': 'sac', '🎁': 'etoile', '📚': 'livre', '🐾': 'pousse', '✈️': 'horizon', '🎓': 'livre', '💡': 'etoile'
  };
  function icoDe(e, cls) {
    const k = String(e || '').trim();
    if (Object.prototype.hasOwnProperty.call(P, k)) return ico(k, cls);
    return ico(DEPUIS[k] || DEPUIS[k.replace(/️/g, '')] || 'recu', cls);
  }
  window.ICO = ico;
  window.ICO_DE = icoDe;
})();
