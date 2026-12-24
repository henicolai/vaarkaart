/* VaarKaart – Inland ENC Waddenzee en Eems (Rijkswaterstaat, wekelijks bijgewerkt) als MapLibre GL-laag in Leaflet.
   De cellen (enc/1R7WAD*.json, enc/1R7EMS*.json) worden pas geladen als de laag aan staat en ze in beeld zijn (vanaf zoom 11).
   Dieptevlakken per 0,5 m, kleur afhankelijk van de diepgang van je boot (Mijn boot): rood = te ondiep bij ALAT. */
(function () {
  'use strict';
  const ML_CSS = 'https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.css';
  const ML_JS = 'https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.js';
  const MLL_JS = 'https://cdn.jsdelivr.net/npm/@maplibre/maplibre-gl-leaflet@0.1.3/leaflet-maplibre-gl.js';
  const IENC_RE = /^1R7(WAD|EMS|[5-7][0-9A-Z]{3}I$)/;   // Inland ENC met diepte: Waddenzee, Eems en Zeeland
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
  // ── boeien, bakens, lichten, wrakken en obstakels: zelfde symbolen als de gewone ENC-laag (enc.js) ──
  const PUNT = /^(BOY|BCN|LIGHTS$|LITFLT$|LITVES$|WRECKS$|OBSTRN$|UWTROC$)/;
  const ICOON = {};
  function icoonNaam(f) {
    const p = f.p, n = 'ienc|' + [f.c, p.COLOUR, p.COLPAT, p.BOYSHP, p.CATCAM, p.CATWRK, f.c === 'WRECKS' && p.VALSOU < 10 ? 1 : 0].join('|');
    if (!ICOON[n]) ICOON[n] = f;
    return n;
  }
  function iconenBij(gl, pt) {
    const T = window.EncTeken; if (!T) return;
    for (const n of new Set(pt.map(x => x.properties.ic))) {
      if (gl.hasImage(n)) continue;
      const f = ICOON[n], c = f.c, k = document.createElement('canvas'), B = 72;   // vak van 72 px, het punt in het midden
      k.width = k.height = B * 2;
      const g = k.getContext('2d'); g.scale(2, 2);
      const teken = c.startsWith('BOY') ? T.boei : c.startsWith('BCN') ? T.baken : c === 'WRECKS' ? T.wrak : c === 'OBSTRN' || c === 'UWTROC' ? T.obstakel : T.licht;
      teken(g, f, B / 2, B / 2);
      // lege rand eraf (symmetrisch), zodat een symbool niet te veel dieptecijfers verdringt
      const a = g.getImageData(0, 0, B * 2, B * 2).data; let rx = 2, ry = 2;
      for (let y = 0; y < B * 2; y++) for (let x = 0; x < B * 2; x++) if (a[(y * B * 2 + x) * 4 + 3]) { rx = Math.max(rx, Math.abs(x - B) + 1); ry = Math.max(ry, Math.abs(y - B) + 1); }
      gl.addImage(n, g.getImageData(B - rx, B - ry, rx * 2, ry * 2), { pixelRatio: 2 });
    }
  }
  function omzetten(o) {
    const q = o.q || 0, vl = [], ln = [], snd = [], pt = [];
    for (const x of o.f) {
      const c = x[0], t = x[1], p = x[3] || {}, pr = { c };
      if (p.DRVAL1 != null) pr.d1 = +p.DRVAL1;
      if (p.DRVAL2 != null) pr.d2 = +p.DRVAL2;
      if (p.VALDCO != null) pr.v = +p.VALDCO;
      if (p.OBJNAM) pr.naam = p.OBJNAM;
      if (t === 0) {
        if (!PUNT.test(c)) continue;
        const f = { c, p, lon: x[2][0], lat: x[2][1] }, i = pt.length;
        pt.push({ type: 'Feature', properties: { c, i, cel: o.n, ic: icoonNaam(f), naam: /^(BOY|BCN)/.test(c) ? p.OBJNAM || '' : '' }, geometry: { type: 'Point', coordinates: x[2] }, f });
      } else if (t === 1 && LIJN.has(c)) ln.push({ type: 'Feature', properties: pr, geometry: { type: 'LineString', coordinates: ringen(x[2], q, true)[0] } });
      else if (t === 2 && VLAK.has(c)) vl.push({ type: 'Feature', properties: pr, geometry: { type: 'Polygon', coordinates: ringen(x[2], q, false) } });
    }
    const a = o.snd || [];
    for (let i = 0; i < a.length; i += 3) {
      const d = a[i + 2]; if (d == null) continue;
      const heel = Math.floor(Math.abs(d)), dec = Math.round((Math.abs(d) - heel) * 10);
      snd.push({ type: 'Feature', properties: { d, t: (d < 0 ? '-' : '') + heel + (dec && heel < 31 ? ',' + dec : '') }, geometry: { type: 'Point', coordinates: [a[i], a[i + 1]] } });
    }
    return { vl, ln, snd, pt, d: o.d, n: o.n, ed: o.ed, up: o.up };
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
      .then(c => (CAT = c.filter(e => IENC_RE.test(e.n))));
  }

  // ── kleuren: dieptevlakken t.o.v. de diepgang van je boot ──
  function grens() {
    let dg = 1.1; try { if (typeof vrBoot === 'function') dg = +vrBoot().diepgang || dg; } catch (e) {}
    return Math.round((dg + 0.3) * 10) / 10;   // diepgang + 0,30 m kielspeling
  }
  // h = waterstand boven ALAT (m) als "met actuele waterstand" aan staat, anders 0
  let H = 0;
  function dieptekleur(g, h) {
    h = h || 0;
    return ['case', ['!', ['has', 'd1']], 'rgba(0,0,0,0)',
      ['<', ['get', 'd1'], -h], '#b9cf98',         // droogvallend (nu)
      ['<', ['get', 'd1'], g - h], '#f2b8b0',      // te ondiep voor je boot (bij ALAT, of bij de huidige waterstand)
      ['<', ['get', 'd1'], 2 - h], '#7fbde8',
      ['<', ['get', 'd1'], 5 - h], '#aed8f1',
      ['<', ['get', 'd1'], 10 - h], '#d0e9f8', '#eef7fd'];
  }
  function cijferTekst(h) {
    if (!h) return ['get', 't'];
    return ['number-format', ['+', ['get', 'd'], h], { 'locale': 'nl-NL', 'min-fraction-digits': 1, 'max-fraction-digits': 1 }];
  }
  function cijferKleur(g, h) {
    h = h || 0;
    return ['case', ['<', ['get', 'd'], -h], '#2f3d0c', ['<', ['get', 'd'], g - h], '#8a1208', '#04121f'];
  }
  const isC = (...c) => ['in', ['get', 'c'], ['literal', c]];
  function stijl() {
    const leeg = { type: 'FeatureCollection', features: [] }, g = grens();
    return {
      version: 8, glyphs: location.href.replace(/[?#].*$/, '').replace(/[^/]*$/, '') + 'fonts/{fontstack}/{range}.pbf',   // eigen lettertype (Open Sans, OpenMapTiles), werkt ook zonder internet
      sources: {
        vlak: { type: 'geojson', data: leeg, attribution: 'Inland ENC © Rijkswaterstaat' },
        lijn: { type: 'geojson', data: leeg },
        snd: { type: 'geojson', data: leeg },
        pt: { type: 'geojson', data: leeg }
      },
      layers: [
        { id: 'diepte', type: 'fill', source: 'vlak', filter: isC('DEPARE', 'DRGARE'), paint: { 'fill-color': dieptekleur(g, H), 'fill-opacity': 0.88, 'fill-antialias': false } },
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
        // minder cijfers: vanaf zoom 14 in de app (MapLibre 13), ruime tussenafstand die bij inzoomen kleiner wordt; de ondiepste krijgen voorrang
        { id: 'dieptecijfers', type: 'symbol', source: 'snd', minzoom: 13,
          layout: { 'text-field': cijferTekst(H), 'text-size': ['interpolate', ['linear'], ['zoom'], 13, 13, 14, 14, 17, 17], 'text-font': ['Open Sans Regular'],
                    'text-padding': ['interpolate', ['linear'], ['zoom'], 13, 24, 14, 14, 15, 7, 16, 2], 'symbol-sort-key': ['get', 'd'] },
          paint: { 'text-color': cijferKleur(g, H), 'text-halo-color': 'rgba(255,255,255,0.95)', 'text-halo-width': 1.8 } },
        { id: 'punt-overig', type: 'symbol', source: 'pt', minzoom: 11, filter: ['!', ['in', ['slice', ['get', 'c'], 0, 3], ['literal', ['BOY', 'BCN']]]],
          layout: { 'icon-image': ['get', 'ic'], 'icon-allow-overlap': true, 'icon-padding': 0 } },
        { id: 'boeinaam', type: 'symbol', source: 'pt', minzoom: 13, filter: ['!=', ['get', 'naam'], ''],
          layout: { 'text-field': ['get', 'naam'], 'text-size': 11, 'text-font': ['Open Sans Regular'], 'text-anchor': 'left', 'text-offset': [0.8, -0.4] },
          paint: { 'text-color': '#111', 'text-halo-color': 'rgba(255,255,255,0.9)', 'text-halo-width': 1.5 } },
        { id: 'boei', type: 'symbol', source: 'pt', minzoom: 10, filter: ['in', ['slice', ['get', 'c'], 0, 3], ['literal', ['BOY', 'BCN']]],
          layout: { 'icon-image': ['get', 'ic'], 'icon-allow-overlap': true, 'icon-padding': 0, 'icon-size': ['interpolate', ['linear'], ['zoom'], 10, 0.55, 13, 1] } }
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
    const vl = [], ln = [], snd = [], pt = [];
    cellen.forEach(c => { if (c) { for (const f of c.vl) vl.push(f); for (const f of c.ln) ln.push(f); for (const f of c.snd) snd.push(f); for (const f of c.pt) pt.push(f); } });
    gl.getSource('vlak').setData({ type: 'FeatureCollection', features: vl });
    gl.getSource('lijn').setData({ type: 'FeatureCollection', features: ln });
    gl.getSource('snd').setData({ type: 'FeatureCollection', features: snd });
    iconenBij(gl, pt);
    gl.getSource('pt').setData({ type: 'FeatureCollection', features: pt.map(x => ({ type: 'Feature', properties: x.properties, geometry: x.geometry })) });
    boeienSync();
    window._iencCellen = cellen.filter(Boolean).map(c => c.n + ' (' + c.d + ')');
  }
  function plan() { clearTimeout(wacht); wacht = setTimeout(() => { ververs(); if (getijAan) getijBij(false); }, 200); }

  // diepgang veranderd: kleuren bijwerken
  window.iencKleurBij = function () {
    if (!laag || !laag.getMaplibreMap) return;
    const gl = laag.getMaplibreMap(), g = grens();
    try {
      gl.setPaintProperty('diepte', 'fill-color', dieptekleur(g, H));
      gl.setLayoutProperty('dieptecijfers', 'text-field', cijferTekst(H));
      gl.setPaintProperty('dieptecijfers', 'text-color', cijferKleur(g, H));
    } catch (e) {}
  };

  // ── dieptecijfers en kleuren met de actuele waterstand (getij, met wind als de RWS-verwachting er is) ──
  let getijAan = false, getijKlok = null, getijPlek = null, getijNr = 0;
  try { getijAan = localStorage.getItem('vk-ienc-getij') === '1'; } catch (e) {}
  const zetVinkje = () => { const cb = document.getElementById('toggle-iencgetij'); if (cb) cb.checked = getijAan; };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', zetVinkje); else zetVinkje();
  function getijChip(tekst) {
    let el = document.getElementById('ienc-getij');
    if (!tekst) { if (el) el.remove(); return; }
    if (!el) {
      el = document.createElement('div'); el.id = 'ienc-getij';
      el.style.cssText = 'position:absolute;left:10px;bottom:34px;z-index:800;background:rgba(10,22,40,.88);color:#fff;border:1px solid rgba(0,200,200,.45);border-radius:8px;padding:5px 9px;font-size:12px;line-height:1.35;pointer-events:none;max-width:70%';
      map.getContainer().appendChild(el);
    }
    el.innerHTML = tekst;
  }
  async function getijBij(dwing) {
    if (!aan || !getijAan || !laag || typeof vrWaterstand !== 'function') { H = 0; getijChip(null); window.iencKleurBij(); return; }
    const c = map.getCenter();
    if (!dwing && getijPlek && map.distance(c, getijPlek.c) < 8000 && Date.now() - getijPlek.t < 4 * 60000) return;
    // tijd volgt de uurknoppen van het tabblad Getij (◀ ▶): daar kun je het getij laten oplopen
    let uren = 0; try { if (typeof stroomUurOffset === 'number') uren = stroomUurOffset; } catch (e) {}
    const nr = ++getijNr;
    const w = await vrWaterstand(c.lat, c.lng, new Date(Date.now() + uren * 3600000)).catch(() => null);
    if (nr !== getijNr || !aan || !getijAan) return;                 // de kaart is intussen alweer verschoven
    if (w && w.stil) { H = 0; getijPlek = null; getijChip('Geen getij op dit water: dieptes volgens de kaart'); window.iencKleurBij(); return; }
    if (!w) { H = 0; getijPlek = null; getijChip('Geen getijstation dichtbij: dieptes bij laagwater (ALAT)'); window.iencKleurBij(); return; }
    getijPlek = { c, t: Date.now() };
    H = Math.round(w.h * 10) / 10;
    const k = v => v.toFixed(1).replace('.', ',');
    const uur = w.t.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
    const wanneer = uren ? `${uren > 0 ? 'over ' + uren : Math.abs(uren) + ' uur geleden'}${uren > 0 ? ' uur' : ''}, ${w.t.toLocaleDateString('nl-NL', { weekday: 'short' })} ${uur}` : uur;
    getijChip(`🌊 Dieptes${uren ? '' : ' nu'}: ALAT <b>+${k(H)} m</b> · ${wanneer}<br><span style="opacity:.8">${w.station}, ${w.wind ? 'verwachting RWS met wind' : w.afgeleid ? 'getij afgeleid uit Vlissingen, zonder wind' : 'astronomisch getij, zonder wind'}</span>`);
    window.iencKleurBij();
  }
  window.iencGetijTijd = function () { if (getijAan && aan) getijBij(true); };
  window.toggleIencGetij = function (zet) {
    getijAan = !!zet;
    try { localStorage.setItem('vk-ienc-getij', getijAan ? '1' : '0'); } catch (e) {}
    clearInterval(getijKlok); getijKlok = null;
    if (getijAan && aan) getijKlok = setInterval(() => getijBij(true), 5 * 60000);
    getijBij(true);
  };

  // tik op de kaart: diepte van het vlak onder de vinger (alleen als er niets anders onder zit)
  function klik(e) {
    if (!aan || !laag || !laag.getMaplibreMap || window._routeKlik > Date.now() - 400) return;
    const gl = laag.getMaplibreMap(); if (!gl) return;
    // eerst een boei, baken, licht of wrak onder de vinger
    if (window.EncTeken && map.getZoom() >= MINZOOM) {
      let beste = null, bd = 18;
      const tik = map.latLngToContainerPoint(e.latlng);
      cellenNu(map).forEach(c => { const cel = CEL[c.n]; if (cel) cel.pt.forEach(x => {
        const d = tik.distanceTo(map.latLngToContainerPoint([x.f.lat, x.f.lon])) + (/^(BOY|BCN)/.test(x.f.c) ? 0 : 0.5);
        if (d < bd) { bd = d; beste = [x.f, cel]; } }); });
      if (beste) { L.popup({ maxWidth: 260 }).setLatLng([beste[0].lat, beste[0].lon]).setContent(window.EncTeken.info(beste[0], beste[1])).openOn(map); return; }
    }
    const pt = map.latLngToContainerPoint(e.latlng);
    const f = gl.queryRenderedFeatures([pt.x, pt.y], { layers: ['diepte'] })[0];
    if (!f || f.properties.d1 == null) return;
    const p = f.properties, k = v => String(v).replace('.', ',');
    const t = p.d1 < 0 ? 'droogvallend ' + k(-p.d1) + (p.d2 != null && p.d2 <= 0 ? '–' + k(-p.d2) : '') + ' m' : k(p.d1) + (p.d2 != null ? '–' + k(p.d2) : '+') + ' m';
    const g = grens(), ok = p.d1 >= g;
    L.popup({ maxWidth: 240 }).setLatLng(e.latlng).setContent(
      `<b>${p.c === 'DRGARE' ? 'Gebaggerd gebied' : 'Dieptevlak'}</b><br>${t} t.o.v. ALAT<br>` +
      `<span style="color:${ok ? '#1aa37a' : '#c0392b'}">${ok ? 'Diep genoeg bij laagwater' : 'Bij laagwater te ondiep'} voor ${k(g)} m (diepgang + 0,30 m)</span>` +
      (H ? `<br>Nu (waterstand ALAT +${k(H.toFixed(1))} m): <b>${k((p.d1 + H).toFixed(1))} m</b> water · ` +
        `<span style="color:${p.d1 + H >= g ? '#1aa37a' : '#c0392b'}">${p.d1 + H >= g ? 'nu diep genoeg' : 'nu te ondiep'}</span>` : '') +
      `<br><small style="color:#5b6573">Inland ENC, Rijkswaterstaat</small>`).openOn(map);
  }

  // MapLibre-laag die ook klopt als de kaart meedraait (leaflet-rotate): een vierkant canvas zo groot als de diagonaal,
  // noord-boven en gecentreerd in het (gedraaide) laagvlak, zodat het na het draaien het hele beeld vult
  let Klasse = null;
  function maakLaag() {
    if (!Klasse) Klasse = L.MaplibreGL.extend({
      getSize: function () { const s = this._map.getSize(), d = Math.ceil(Math.hypot(s.x, s.y)) + 2; return L.point(d, d); },
      // Eigen plaatsing in plaats van die van de bibliotheek: die gaat uit van een canvas zo groot als de kaart. Met ons grotere
      // vierkant bleef de laag na zoomen met twee vingers een halve rand verschoven staan (boeien en dieptes op de verkeerde plek).
      getEvents: function () {
        return { move: this._throttledUpdate, zoomanim: this._animateZoom, zoom: this._zetNeer, zoomend: this._zetNeer, moveend: this._zetNeer, resize: this._resize };
      },
      _hoek: function () { return L.point(this._roundPoint(this._map.latLngToLayerPoint(this._map.getCenter()).subtract(this.getSize().divideBy(2)))); },
      _zetNeer: function () {
        if (!this._map || !this._glMap) return;
        this._animatie = false; this._zooming = false;
        this._offset = this._map.containerPointToLayerPoint([0, 0]);
        L.DomUtil.setTransform(this._glMap._actualCanvas, null, 1);
        L.DomUtil.setPosition(this._container, this._hoek());
        this._transformGL(this._glMap);
      },
      _update: function () { if (!this._animatie) this._zetNeer(); },
      _animateZoom: function (e) {   // vloeiende zoom: de linkerbovenhoek van het canvas meebewegen en schalen
        if (!this._map || !this._glMap) return;
        this._animatie = true;
        const p0 = L.DomUtil.getPosition(this._container) || this._hoek(), ll = this._map.layerPointToLatLng(p0);
        L.DomUtil.setTransform(this._glMap._actualCanvas, this._map._latLngToNewLayerPoint(ll, e.zoom, e.center).subtract(p0), this._map.getZoomScale(e.zoom));
      },
      _pinchZoom: function () { this._zetNeer(); },
      _zoomStart: function () {},
      _zoomEnd: function () { this._zetNeer(); },
      _transitionEnd: function () {},
      _resize: function () { if (!this._map || !this._glMap) return; this._resizeContainer(); this._glMap.resize(); this._zetNeer(); }
    });
    return new Klasse({ style: stijl(), interactive: false, attributionControl: false, padding: 0 });
  }
  function draai() { if (laag && laag._update) { laag._resizeContainer && laag._resizeContainer(); laag._update(); } }

  // dubbele boeien voorkomen: staat de RWS-boeienlaag aan (dagelijks bijgewerkt, met namen en verlegde boeien),
  // dan tekent deze laag zijn eigen (wekelijkse) boeien niet; die lagen zouden net naast elkaar komen te liggen
  function boeienSync() {
    if (!laag || !laag.getMaplibreMap) return;
    const gl = laag.getMaplibreMap(), cb = document.getElementById('toggle-boeinamen');
    const zicht = cb && cb.checked ? 'none' : 'visible';
    ['boei', 'boeinaam'].forEach(id => { try { if (gl.getLayer(id)) gl.setLayoutProperty(id, 'visibility', zicht); } catch (e) {} });
  }
  document.addEventListener('change', e => { if (e.target && e.target.id === 'toggle-boeinamen') boeienSync(); });

  window.toggleIenc = async function (zet) {
    aan = !!zet;
    if (typeof _slaLaagOp === 'function') _slaLaagOp('toggle-ienc', aan);   // stand onthouden na herstart
    if (!aan) {
      if (laag) { map.removeLayer(laag); laag = null; }
      map.off('moveend zoomend', plan); map.off('click', klik); map.off('rotate', draai);
      clearInterval(getijKlok); getijKlok = null; H = 0; getijChip(null);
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
    try { laag = maakLaag().addTo(map); }
    catch (e) {   // geen WebGL: niet stil een lege kaart tonen
      try { if (laag) map.removeLayer(laag); } catch (_) {}
      laag = null; aan = false; const cb = document.getElementById('toggle-ienc'); if (cb) cb.checked = false;
      if (typeof notify === 'function') notify('Inland ENC-laag kan niet starten op dit apparaat (WebGL niet beschikbaar)');
      return;
    }
    laag.getContainer().style.zIndex = 260;   // boven de ondergrond (1), Basiskaart (150) en PDOK (200); anders dekt die de ENC af
    laag._update();   // meteen goed neerzetten (anders pas na de eerste verschuiving)
    const gl = laag.getMaplibreMap();
    const start = () => { ververs(); boeienSync(); if (getijAan) window.toggleIencGetij(true); };
    if (gl.loaded()) start(); else gl.once('load', start);
    map.on('moveend zoomend', plan); map.on('click', klik); map.on('rotate', draai);
    if (map.getZoom() < MINZOOM && typeof notify === 'function') notify('Inland ENC Waddenzee: zoom verder in (vanaf zoom 11)');
  };

  // stand van de vorige keer herstellen
  try {
    if (typeof _lagenStaten !== 'undefined' && _lagenStaten['toggle-ienc']) {
      const cb = document.getElementById('toggle-ienc'); if (cb) cb.checked = true;
      setTimeout(() => { if (!cb || cb.checked) window.toggleIenc(true); }, 1300);
    }
  } catch (e) {}
})();
