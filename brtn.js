/* VaarKaart – Basisrecreatietoervaartnet (BRTN), Rijkswaterstaat / Nationaal Water Programma (CC-0).
   Kaartlaag met de BRTN-vaarwegen per klasse en de staande-mastroute. De routeplanner volgt deze vaarwegen liever (zee.js). */
(function () {
  'use strict';
  let laag = null, data = null;
  // klasse: letter = maatvoering (A ruimst … D krapst), Z = ook zeilboten met staande mast, M = motorboten
  const KLEUR = { AZM: '#c0392b', BZM: '#e67e22', CZM: '#d4ac0d', AM: '#8e44ad', BM: '#2e86c1', CM: '#17a589', DM: '#7f8c8d' };
  const UITLEG = {
    AZM: 'zeil- en motorboten, ruimste maten (doorgaande vaarweg)', BZM: 'zeil- en motorboten, ruime maten', CZM: 'zeil- en motorboten, kleinere maten',
    AM: 'motorboten, ruimste maten', BM: 'motorboten, ruime maten', CM: 'motorboten, kleinere maten', DM: 'motorboten, kleine maten'
  };
  function laad() {
    if (data) return Promise.resolve(data);
    return fetch('data/brtn.json?m=' + new Date().toISOString().slice(0, 7)).then(r => r.json()).then(d => (data = d));
  }
  function punten(c) { const p = []; for (let i = 0; i < c.length; i += 2) p.push([c[i + 1], c[i]]); return p; }
  window.toggleBrtn = async function (aan) {
    if (!aan) { if (laag) { map.removeLayer(laag); laag = null; } map.off('zoomend', zichtbaar); return; }
    try { await laad(); } catch (e) { if (typeof notify === 'function') notify('BRTN kon niet laden'); return; }
    if (laag) return;
    laag = L.layerGroup();
    data.m.forEach(c => L.polyline(punten(c), { color: '#111', weight: 7, opacity: 0.18, interactive: false }).addTo(laag));
    data.v.forEach(([kl, naam, c]) => {
      L.polyline(punten(c), { color: KLEUR[kl] || '#555', weight: 3, opacity: 0.85 })
        .bindPopup(`<b>BRTN-vaarweg ${kl}</b>${naam ? '<br>' + naam : ''}<br><span style="font-size:12px">${UITLEG[kl] || ''}</span>` +
          `<br><small style="color:#5b6573">Basisrecreatietoervaartnet, Rijkswaterstaat (${data.t})</small>`)
        .addTo(laag);
    });
    zichtbaar();
    map.on('zoomend', zichtbaar);
  };
  // de BRTN-lijnen zijn schematisch (getekend voor een overzichtskaart): ingezoomd liggen ze naast het water,
  // daarom alleen tonen tot en met zoom 12; daarna volg je de echte vaarweg op de kaart
  const MAXZOOM = 12;
  let gemeld = false;
  function zichtbaar() {
    if (!laag) return;
    const z = map.getZoom();
    if (z <= MAXZOOM) { if (!map.hasLayer(laag)) laag.addTo(map); }
    else if (map.hasLayer(laag)) {
      map.removeLayer(laag);
      if (!gemeld && typeof notify === 'function') { notify('BRTN is een overzichtskaart: zichtbaar tot zoom 12'); gemeld = true; }
    }
  }
})();
