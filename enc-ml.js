/* VaarKaart – Inland ENC Waddenzee en Eems (Rijkswaterstaat, wekelijks bijgewerkt) als MapLibre GL-laag in Leaflet.
   De cellen (enc/1R7WAD*.json, enc/1R7EMS*.json) worden pas geladen als de laag aan staat en ze in beeld zijn (vanaf zoom 11).
   Dieptevlakken per 0,5 m, kleur afhankelijk van de diepgang van je boot (Mijn boot): rood = te ondiep bij ALAT. */
(function () {
  'use strict';
  const ML_CSS = 'https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.css';
  const ML_JS = 'https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.js';
  const MLL_JS = 'https://cdn.jsdelivr.net/npm/@maplibre/maplibre-gl-leaflet@0.1.3/leaflet-maplibre-gl.js';
  const PREFIX = ['1R7WAD', '1R7EMS'];
  const MINZOOM = 11;
  let laag = null, aan = false, CAT = null, volgnr = 0, wacht = null, laden = null;
  const CEL = {}, BEZIG = {};

  function script(src) {
    return new Promise((ok, fout) => {
      if ([...document.scripts].some(s => s.src === src)) return ok();
      const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => fout(new Error('laden mislukt: ' + src));
      document.head.appendChild(s);
    });
  }
  function bibliotheken() {
    if (laden) return laden;
    if (!document.querySelector('link[href="' + ML_CSS + '"]')) {
      const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = ML_CSS; document.head.appendChild(l);
    }
    laden = (window.maplibregl ? Promise.resolve() : script(ML_JS)).then(() => (L.maplibreGL ? null : script(MLL_JS)));
    laden.catch(() => { laden = null; });
    return laden;
  }

  // ── cel-JSON (zelfde formaat als enc.js) naar GeoJSON ──
  function ringen(co, q, enkel) {
    const rs = enkel ? [co] : co;
    return rs.map(r => { const a = []; let lo = 0, la = 0;
      for (let i = 0; i < r.length; i += 2) { if (q) { lo += r[i]; la += r[i + 1]; a.push([lo / q, la / q]); } else a.push([+r[i], +r[i + 1]]); }
      return a; });
  }
  const VLAK = new Set(['DEPARE', 'DRGARE', 'LNDARE', 'UNSARE', 'SLCONS', 'DAMCON', 'PONTON', 'BRIDGE', 'FAIRWY', 'WRECKS', 'OBSTRN']);
  const LIJN = new Set(['DEPCNT', 'COALNE', 'SLCONS', 'DAMCON', 'PONTON', 'BRIDGE', 'NAVLNE', 'RECTRC', 'FERYRT']);
  function omzetten(o) {
    const q = o.q || 0, vl = [], ln = [], snd = [];
    for (const x of o.f) {
      const c = x[0], t = x[1], p = x[3] || {}, pr = { c };
      if (p.DRVAL1 != null) pr.d1 = +p.DRVAL1;
      if (p.DRVAL2 != null) pr.d2 = +p.DRVAL2;
      if (p.VALDCO != null) pr.v = +p.VALDCO;
      if (p.OBJNAM) pr.naam = p.OBJNAM;
      if (t === 1 && LIJN.has(c)) ln.push({ type: 'Feature', properties: pr, geometry: { type: 'LineString', coordinates: ringen(x[2], q, true)[0] } });
      else if (t === 2 && VLAK.has(c)) vl.push({ type: 'Feature', properties: pr, geometry: { type: 'Polygon', coordinates: ringen(x[2], q, false) } });
    }
    const a = o.snd || [];
    for (let i = 0; i < a.length; i += 3) {
      const d = a[i + 2]; if (d == null) continue;
      const heel = Math.floor(Math.abs(d)), dec = Math.round((Math.abs(d) - heel) * 10);
      snd.push({ type: 'Feature', properties: { d, t: (d < 0 ? '-' : '') + heel + (dec && heel < 31 ? ',' + dec : '') }, geometry: { type: 'Point', coordinates: [a[i], a[i + 1]] } });
    }
    return { vl, ln, snd, d: o.d, n: o.n };
  }
  function laadCel(e) {
    if (CEL[e.n]) return Promise.resolve(CEL[e.n]);
    if (!BEZIG[e.n]) BEZIG[e.n] = fetch('enc/' + e.n + '.json?d=' + (e.d || '')).then(r => r.json()).then(o => (CEL[e.n] = omzetten(o)))
      .catch(() => { delete BEZIG[e.n]; return null; });
    return BEZIG[e.n];
  }
  function catalogus() {
    if (CAT) return Promise.resolve(CAT);
    return fetch('enc/index.json?t=' + Math.floor(Date.now() / 36e5)).then(r => r.json())
      .then(c => (CAT = c.filter(e => PREFIX.some(p => e.n.startsWith(p)))));
  }

  // ── kleuren: dieptevlakken t.o.v. de diepgang van je boot ──
  function grens() {
    let dg = 1.1; try { if (typeof vrBoot === 'function') dg = +vrBoot().diepgang || dg; } catch (e) {}
    return Math.round((dg + 0.3) * 10) / 10;   // diepgang + 0,30 m kielspeling
  }
  function dieptekleur(g) {
    return ['case', ['!', ['has', 'd1']], 'rgba(0,0,0,0)',
      ['<', ['get', 'd1'], 0], '#b9cf98',          // droogvallend
      ['<', ['get', 'd1'], g], '#f2b8b0',          // te ondiep voor je boot bij ALAT
      ['<', ['get', 'd1'], 2], '#7fbde8',
      ['<', ['get', 'd1'], 5], '#aed8f1',
      ['<', ['get', 'd1'], 10], '#d0e9f8', '#eef7fd'];
  }
  const isC = (...c) => ['in', ['get', 'c'], ['literal', c]];
  function stijl() {
    const leeg = { type: 'FeatureCollection', features: [] }, g = grens();
    return {
      version: 8, glyphs: location.href.replace(/[?#].*$/, '').replace(/[^/]*$/, '') + 'fonts/{fontstack}/{range}.pbf',   // eigen lettertype (Open Sans, OpenMapTiles), werkt ook zonder internet
      sources: {
        vlak: { type: 'geojson', data: leeg, attribution: 'Inland ENC © Rijkswaterstaat' },
        lijn: { type: 'geojson', data: leeg },
        snd: { type: 'geojson', data: leeg }
      },
      layers: [
        { id: 'diepte', type: 'fill', source: 'vlak', filter: isC('DEPARE', 'DRGARE'), paint: { 'fill-color': dieptekleur(g), 'fill-opacity': 0.88, 'fill-antialias': false } },
        { id: 'land', type: 'fill', source: 'vlak', filter: isC('LNDARE'), paint: { 'fill-color': '#f2e3ad', 'fill-opacity': 0.9 } },
        { id: 'bouwwerk', type: 'fill', source: 'vlak', filter: isC('SLCONS', 'DAMCON', 'PONTON', 'BRIDGE'), paint: { 'fill-color': '#c9b98a', 'fill-outline-color': '#2b2b2b' } },
        { id: 'vaarwater', type: 'line', source: 'vlak', filter: isC('FAIRWY'), paint: { 'line-color': '#7a7a7a', 'line-width': 0.8, 'line-dasharray': [5, 3] } },
        { id: 'gebaggerd', type: 'line', source: 'vlak', filter: isC('DRGARE'), paint: { 'line-color': '#5c84a0', 'line-width': 0.8, 'line-dasharray': [3, 2] } },
        { id: 'dieptelijn', type: 'line', source: 'lijn', filter: isC('DEPCNT'),
          paint: { 'line-color': ['case', ['all', ['has', 'v'], ['==', ['get', 'v'], 0]], '#4d7a3a', ['all', ['has', 'v'], ['>=', ['get', 'v'], g], ['<', ['get', 'v'], g + 0.5]], '#c0392b', '#6f9cbd'],
                   'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.4, 16, 1.3] } },
        { id: 'dieptelijn-label', type: 'symbol', source: 'lijn', filter: ['all', isC('DEPCNT'), ['has', 'v']], minzoom: 14,
          layout: { 'symbol-placement': 'line', 'text-field': ['to-string', ['get', 'v']], 'text-size': 10, 'text-font': ['Open Sans Regular'] },
          paint: { 'text-color': '#3f6a8a', 'text-halo-color': '#fff', 'text-halo-width': 1.2 } },
        { id: 'kust', type: 'line', source: 'lijn', filter: isC('COALNE'), paint: { 'line-color': '#3b3113', 'line-width': 1 } },
        { id: 'dam', type: 'line', source: 'lijn', filter: isC('SLCONS', 'DAMCON', 'PONTON'), paint: { 'line-color': '#1f1f1f', 'line-width': 1.4 } },
        { id: 'lijnen', type: 'line', source: 'lijn', filter: isC('NAVLNE', 'RECTRC', 'FERYRT'), paint: { 'line-color': '#333', 'line-width': 0.9, 'line-dasharray': [6, 3] } },
        { id: 'dieptecijfers', type: 'symbol', source: 'snd', minzoom: 13,
          layout: { 'text-field': ['get', 't'], 'text-size': ['interpolate', ['linear'], ['zoom'], 13, 9, 17, 12], 'text-font': ['Open Sans Regular'], 'text-padding': 2 },
          paint: { 'text-color': ['case', ['<', ['get', 'd'], 0], '#56662a', ['<', ['get', 'd'], g], '#b03a2e', '#1a2a3a'], 'text-halo-color': 'rgba(255,255,255,0.75)', 'text-halo-width': 1 } }
      ]
    };
  }

  function cellenNu(map) {
    const b = map.getBounds(), W = b.getWest(), E = b.getEast(), S = b.getSouth(), N = b.getNorth();
    return (CAT || []).filter(e => e.bb[0] < E && e.bb[2] > W && e.bb[1] < N && e.bb[3] > S);
  }
  async function ververs() {
    if (!aan || !laag || !laag.getMaplibreMap) return;
    const gl = laag.getMaplibreMap(); if (!gl || !gl.getSource || !gl.getSource('vlak')) return;
    const nr = ++volgnr;
    const lijst = map.getZoom() >= MINZOOM ? cellenNu(map).slice(0, 6) : [];
    const cellen = await Promise.all(lijst.map(laadCel));
    if (nr !== volgnr || !aan) return;
    const vl = [], ln = [], snd = [];
    cellen.forEach(c => { if (c) { vl.push(...c.vl); ln.push(...c.ln); snd.push(...c.snd); } });
    gl.getSource('vlak').setData({ type: 'FeatureCollection', features: vl });
    gl.getSource('lijn').setData({ type: 'FeatureCollection', features: ln });
    gl.getSource('snd').setData({ type: 'FeatureCollection', features: snd });
    window._iencCellen = cellen.filter(Boolean).map(c => c.n + ' (' + c.d + ')');
  }
  function plan() { clearTimeout(wacht); wacht = setTimeout(ververs, 200); }

  // diepgang veranderd: kleuren bijwerken
  window.iencKleurBij = function () {
    if (!laag || !laag.getMaplibreMap) return;
    const gl = laag.getMaplibreMap(), g = grens();
    try { gl.setPaintProperty('diepte', 'fill-color', dieptekleur(g)); } catch (e) {}
  };

  // tik op de kaart: diepte van het vlak onder de vinger (alleen als er niets anders onder zit)
  function klik(e) {
    if (!aan || !laag || !laag.getMaplibreMap || window._routeKlik > Date.now() - 400) return;
    const gl = laag.getMaplibreMap(); if (!gl) return;
    const pt = map.latLngToContainerPoint(e.latlng);
    const f = gl.queryRenderedFeatures([pt.x, pt.y], { layers: ['diepte'] })[0];
    if (!f || f.properties.d1 == null) return;
    const p = f.properties, k = v => String(v).replace('.', ',');
    const t = p.d1 < 0 ? 'droogvallend ' + k(-p.d1) + (p.d2 != null && p.d2 <= 0 ? '–' + k(-p.d2) : '') + ' m' : k(p.d1) + (p.d2 != null ? '–' + k(p.d2) : '+') + ' m';
    const g = grens(), ok = p.d1 >= g;
    L.popup({ maxWidth: 240 }).setLatLng(e.latlng).setContent(
      `<b>${p.c === 'DRGARE' ? 'Gebaggerd gebied' : 'Dieptevlak'}</b><br>${t} t.o.v. ALAT<br>` +
      `<span style="color:${ok ? '#1aa37a' : '#c0392b'}">${ok ? 'Diep genoeg bij laagwater' : 'Bij laagwater te ondiep'} voor ${k(g)} m (diepgang + 0,30 m)</span>` +
      `<br><small style="color:#5b6573">Inland ENC Waddenzee, Rijkswaterstaat</small>`).openOn(map);
  }

  // MapLibre-laag die ook klopt als de kaart meedraait (leaflet-rotate): een vierkant canvas zo groot als de diagonaal,
  // noord-boven en gecentreerd in het (gedraaide) laagvlak, zodat het na het draaien het hele beeld vult
  let Klasse = null;
  function maakLaag() {
    if (!Klasse) Klasse = L.MaplibreGL.extend({
      getSize: function () { const s = this._map.getSize(), d = Math.ceil(Math.hypot(s.x, s.y)) + 2; return L.point(d, d); },
      _update: function () {
        if (!this._map) return;
        this._offset = this._map.containerPointToLayerPoint([0, 0]);
        if (this._zooming) return;
        const half = this.getSize().divideBy(2), c = this._map.latLngToLayerPoint(this._map.getCenter());
        L.DomUtil.setPosition(this._container, this._roundPoint(c.subtract(half)));
        this._transformGL(this._glMap);
      }
    });
    return new Klasse({ style: stijl(), interactive: false, attributionControl: false, padding: 0 });
  }
  function draai() { if (laag && laag._update) { laag._resizeContainer && laag._resizeContainer(); laag._update(); } }

  window.toggleIenc = async function (zet) {
    aan = !!zet;
    if (!aan) {
      if (laag) { map.removeLayer(laag); laag = null; }
      map.off('moveend zoomend', plan); map.off('click', klik); map.off('rotate', draai);
      return;
    }
    try {
      await bibliotheken();
      await catalogus();
    } catch (e) {
      aan = false; const cb = document.getElementById('toggle-ienc'); if (cb) cb.checked = false;
      if (typeof notify === 'function') notify('Inland ENC-laag kon niet laden (geen internet?)');
      return;
    }
    if (!aan || laag) return;
    laag = maakLaag().addTo(map);
    laag._update();   // meteen goed neerzetten (anders pas na de eerste verschuiving)
    const gl = laag.getMaplibreMap();
    const start = () => ververs();
    if (gl.loaded()) start(); else gl.once('load', start);
    map.on('moveend zoomend', plan); map.on('click', klik); map.on('rotate', draai);
    if (map.getZoom() < MINZOOM && typeof notify === 'function') notify('Inland ENC Waddenzee: zoom verder in (vanaf zoom 11)');
  };
})();
