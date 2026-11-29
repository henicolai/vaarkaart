// VaarKaart — routeplanner over het vaarwegennet (binnenvaart-ENC, route/vaarnet.json)
// Zoekt de kortste route langs vaarweg-hartlijnen, met bruggen (doorvaarthoogte), kabels en sluizen.
(function () {
  'use strict';
  var NET = null, laden = null;
  var STRAF_BRUG = 800;    // m extra voor een brug die open moet (wachttijd)
  var STRAF_SLUIS = 1500;  // m extra voor een sluis
  var MAX_AANLOOP = 3000;  // m: verder van een vaarweg = geen route

  function boot() {
    var b = { diepgang: 1.10, hoogte: 2.70, kn: 5 };
    try { var o = JSON.parse(localStorage.getItem('vaarkaart_boot') || '{}'); for (var k in o) if (o[k] > 0) b[k] = +o[k]; } catch (e) {}
    return b;
  }
  window.vrBoot = boot;
  window.vrZetBoot = function (k, v) {
    var b = boot(); v = parseFloat(String(v).replace(',', '.'));
    if (!(v > 0)) return;
    b[k] = v;
    try { localStorage.setItem('vaarkaart_boot', JSON.stringify(b)); } catch (e) {}
    if (typeof rpStart !== 'undefined' && rpStart && rpEind && typeof rpBerekenRoute === 'function') rpBerekenRoute();
  };

  // ---- net laden en uitpakken
  function laad() {
    if (NET) return Promise.resolve(NET);
    if (laden) return laden;
    laden = fetch('route/vaarnet.json?v=1').then(function (r) { if (!r.ok) throw new Error('vaarnet ' + r.status); return r.json(); }).then(function (d) {
      var kn = d.k, e = d.e, adj = new Array(kn.length);
      for (var i = 0; i < kn.length; i++) adj[i] = [];
      var kanten = e.map(function (x, i) {
        var g = x[4], pts = [], lo = 0, la = 0;
        for (var j = 0; j < g.length; j += 2) { lo += g[j]; la += g[j + 1]; pts.push([la / 1e5, lo / 1e5]); }
        // eind- en beginpunt exact op de knoop
        pts[0] = [kn[x[0]][1], kn[x[0]][0]]; pts[pts.length - 1] = [kn[x[1]][1], kn[x[1]][0]];
        var b0 = 1e9, b1 = 1e9, b2 = -1e9, b3 = -1e9;
        pts.forEach(function (p) { if (p[0] < b0) b0 = p[0]; if (p[1] < b1) b1 = p[1]; if (p[0] > b2) b2 = p[0]; if (p[1] > b3) b3 = p[1]; });
        var k = { i: i, a: x[0], b: x[1], len: x[2], naam: d.namen[x[3]], pts: pts, br: x[5] || [], sl: x[6] || [], bb: [b0, b1, b2, b3] };
        adj[x[0]].push(k); adj[x[1]].push(k);
        return k;
      });
      NET = { kn: kn, k: kanten, adj: adj };
      return NET;
    });
    laden.catch(function () { laden = null; });
    return laden;
  }

  // ---- meetkunde (lokaal plat, meters)
  function mpl(lat) { return 111320 * Math.cos(lat * Math.PI / 180); }
  function dist(a, b) { var dx = (a[1] - b[1]) * mpl((a[0] + b[0]) / 2), dy = (a[0] - b[0]) * 111320; return Math.sqrt(dx * dx + dy * dy); }

  // dichtstbijzijnde punt op het net: {k, seg, t, p, d, langs}
  function dichtstbij(lat, lon) {
    var best = null, rad = 0.06; // ~6 km
    NET.k.forEach(function (k) {
      if (lat < k.bb[0] - rad || lat > k.bb[2] + rad || lon < k.bb[1] - rad * 1.7 || lon > k.bb[3] + rad * 1.7) return;
      var langs = 0, f = mpl(lat);
      for (var s = 0; s < k.pts.length - 1; s++) {
        var a = k.pts[s], b = k.pts[s + 1];
        var ax = (a[1] - lon) * f, ay = (a[0] - lat) * 111320, bx = (b[1] - lon) * f, by = (b[0] - lat) * 111320;
        var dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
        var px = ax + t * dx, py = ay + t * dy, d = Math.sqrt(px * px + py * py), sl = Math.sqrt(l2);
        if (!best || d < best.d) best = { k: k, seg: s, t: t, d: d, langs: langs + t * sl, p: [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])] };
        langs += sl;
      }
    });
    if (best) {
      // langs-afstand schalen naar de opgeslagen lengte
      var tot = 0; for (var s = 0; s < best.k.pts.length - 1; s++) tot += dist(best.k.pts[s], best.k.pts[s + 1]);
      best.f = tot ? best.langs / tot : 0;
    }
    return best;
  }

  // kosten van een kant, of Infinity als hij niet kan
  function kosten(k, b, vanF, totF, negeerHoogte) {
    var van = Math.min(vanF, totF), tot = Math.max(vanF, totF), c = (tot - van) * k.len;
    for (var i = 0; i < k.br.length; i++) {
      var br = k.br[i], pos = br[0] / k.len;
      if (pos < van - 1e-6 || pos > tot + 1e-6) continue;
      var h = br[2];
      if (br[1] === 1) { if (h == null || h < b.hoogte) c += STRAF_BRUG; }          // beweegbaar
      else if (h != null && h < b.hoogte && !negeerHoogte) return Infinity;          // vaste brug/kabel te laag
    }
    if (k.sl.length && van <= 0.01 && tot >= 0.99) c += STRAF_SLUIS;
    return c;
  }

  // ---- kleine binaire heap
  function Heap() { this.a = []; }
  Heap.prototype.push = function (n, p) { var a = this.a; a.push([p, n]); var i = a.length - 1; while (i > 0) { var j = (i - 1) >> 1; if (a[j][0] <= a[i][0]) break; var t = a[i]; a[i] = a[j]; a[j] = t; i = j; } };
  Heap.prototype.pop = function () { var a = this.a, top = a[0], l = a.pop(); if (a.length) { a[0] = l; var i = 0; for (;;) { var x = 2 * i + 1, y = x + 1, m = i; if (x < a.length && a[x][0] < a[m][0]) m = x; if (y < a.length && a[y][0] < a[m][0]) m = y; if (m === i) break; var t = a[i]; a[i] = a[m]; a[m] = t; i = m; } } return top; };

  // A* tussen twee netpunten; geeft lijst {k, van, tot} (fracties langs de kant)
  function zoek(s, e, b, negeerHoogte) {
    if (s.k === e.k) {
      var c0 = kosten(s.k, b, s.f, e.f, negeerHoogte);
      if (c0 < Infinity) return { stukken: [{ k: s.k, van: s.f, tot: e.f }], kosten: c0 };
    }
    var N = NET.kn.length, START = N, g = new Float64Array(N + 1).fill(Infinity), vorig = new Array(N + 1), dicht = new Uint8Array(N + 1);
    var doel = [e.p[0], e.p[1]], h = new Heap();
    function hh(n) { var p = NET.kn[n]; return dist([p[1], p[0]], doel); }
    g[START] = 0;
    // vanaf startpunt naar beide uiteinden van zijn kant
    [[s.k.a, 0], [s.k.b, 1]].forEach(function (x) {
      var c = kosten(s.k, b, s.f, x[1], negeerHoogte);
      if (c < g[x[0]]) { g[x[0]] = c; vorig[x[0]] = { n: START, k: s.k, van: s.f, tot: x[1] }; h.push(x[0], c + hh(x[0])); }
    });
    var eindKosten = Infinity, eindVia = null;
    while (h.a.length) {
      var top = h.pop(), n = top[1];
      if (dicht[n]) continue; dicht[n] = 1;
      if (g[n] + 0 >= eindKosten) break;
      // eindkant bereikt?
      if (n === e.k.a || n === e.k.b) {
        var c = g[n] + kosten(e.k, b, n === e.k.a ? 0 : 1, e.f, negeerHoogte);
        if (c < eindKosten) { eindKosten = c; eindVia = { n: n, van: n === e.k.a ? 0 : 1 }; }
      }
      var lijst = NET.adj[n];
      for (var i = 0; i < lijst.length; i++) {
        var k = lijst[i], m = k.a === n ? k.b : k.a;
        if (dicht[m]) continue;
        var kc = kosten(k, b, k.a === n ? 0 : 1, k.a === n ? 1 : 0, negeerHoogte);
        if (kc === Infinity) continue;
        var ng = g[n] + kc;
        if (ng < g[m]) { g[m] = ng; vorig[m] = { n: n, k: k, van: k.a === n ? 0 : 1, tot: k.a === n ? 1 : 0 }; h.push(m, ng + hh(m)); }
      }
    }
    if (!eindVia) return null;
    var stukken = [{ k: e.k, van: eindVia.van, tot: e.f }], cur = eindVia.n;
    while (cur !== START) { var v = vorig[cur]; stukken.unshift({ k: v.k, van: v.van, tot: v.tot }); cur = v.n; }
    return { stukken: stukken, kosten: eindKosten };
  }

  // deel van een kant als lijst punten (van -> tot, fracties)
  function stukPunten(k, van, tot) {
    var pts = k.pts, cum = [0];
    for (var i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
    var L = cum[cum.length - 1] || 1;
    function op(f) {
      var d = f * L;
      for (var i = 1; i < pts.length; i++) if (cum[i] >= d) { var t = (d - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1); return [pts[i - 1][0] + t * (pts[i][0] - pts[i - 1][0]), pts[i - 1][1] + t * (pts[i][1] - pts[i - 1][1])]; }
      return pts[pts.length - 1];
    }
    var a = Math.min(van, tot), z = Math.max(van, tot), uit = [op(a)];
    for (var j = 1; j < pts.length - 1; j++) { var f = cum[j] / L; if (f > a && f < z) uit.push(pts[j]); }
    uit.push(op(z));
    if (van > tot) uit.reverse();
    return uit;
  }

  // ---- route langs alle punten (start, tussenpunten, eind)
  window.vaarRoute = function (punten) {
    return laad().then(function () {
      var b = boot(), lijn = [], bruggen = [], sluizen = [], namen = [], afstand = 0, waarsch = [], geblokkeerd = false;
      for (var i = 0; i < punten.length - 1; i++) {
        var A = punten[i], B = punten[i + 1];
        var s = dichtstbij(A.lat, A.lon), e = dichtstbij(B.lat, B.lon);
        if (!s || !e || s.d > MAX_AANLOOP || e.d > MAX_AANLOOP) {
          return { fout: (!s || s.d > MAX_AANLOOP ? (A.naam || 'Startpunt') : (B.naam || 'Eindpunt')) + ' ligt te ver van een vaarweg in de binnenvaart-ENC.' };
        }
        var r = zoek(s, e, b, false);
        if (!r) { r = zoek(s, e, b, true); if (r) geblokkeerd = true; }
        if (!r) return { fout: 'Geen verbinding over het vaarwegennet gevonden tussen ' + (A.naam || 'punt ' + (i + 1)) + ' en ' + (B.naam || 'punt ' + (i + 2)) + '.' };
        // aanloop naar het net
        var deel = [[A.lat, A.lon]];
        if (s.d > 15) { afstand += s.d; if (s.d > 300) waarsch.push('Van ' + (A.naam || 'start') + ' tot de vaarweg is ' + Math.round(s.d) + ' m zonder vaarweggegevens (rechte lijn).'); }
        r.stukken.forEach(function (st) {
          var p = stukPunten(st.k, st.van, st.tot);
          deel = deel.concat(p);
          afstand += Math.abs(st.tot - st.van) * st.k.len;
          if (st.k.naam && namen[namen.length - 1] !== st.k.naam) namen.push(st.k.naam);
          var a = Math.min(st.van, st.tot), z = Math.max(st.van, st.tot);
          st.k.br.forEach(function (br) {
            var f = br[0] / st.k.len; if (f < a - 1e-6 || f > z + 1e-6) return;
            var pos = stukPunten(st.k, f, f)[0];
            var h = br[2], soort = br[1] === 2 ? 'kabel' : br[1] === 1 ? 'beweegbaar' : 'vast';
            var status = soort === 'beweegbaar' ? (h != null && h >= b.hoogte ? 'ok' : 'open') : (h == null ? 'onbekend' : h >= b.hoogte ? 'ok' : 'te laag');
            if (bruggen.some(function (x) { return dist(x.p, pos) < 60; })) return;
            bruggen.push({ p: pos, naam: br[3] || (soort === 'kabel' ? 'Hoogspanningskabel' : 'Brug'), h: h, soort: soort, status: status, vaarweg: st.k.naam });
          });
          if (st.k.sl.length && a <= 0.01 && z >= 0.99) st.k.sl.forEach(function (n) { if (sluizen.indexOf(n) < 0) sluizen.push(n); });
        });
        if (e.d > 15) { afstand += e.d; if (e.d > 300) waarsch.push('Van de vaarweg tot ' + (B.naam || 'eindpunt') + ' is ' + Math.round(e.d) + ' m zonder vaarweggegevens (rechte lijn).'); }
        deel.push([B.lat, B.lon]);
        lijn = lijn.concat(i ? deel.slice(1) : deel);
      }
      if (geblokkeerd) waarsch.unshift('Er is geen route zonder te lage vaste brug of kabel. Deze route gaat onder een doorvaart door die lager is dan ' + b.hoogte.toFixed(2) + ' m!');
      return { lijn: lijn, afstand: afstand, bruggen: bruggen, sluizen: sluizen, namen: namen, waarsch: waarsch, boot: b };
    });
  };
  window._vrTest = { laad: laad, dichtstbij: function (a, b) { return laad().then(function () { return dichtstbij(a, b); }); } };
})();
