// VaarKaart — routeplanner over het vaarwegennet (binnenvaart-ENC, route/vaarnet.json)
// Zoekt de kortste route langs vaarweg-hartlijnen, met bruggen (doorvaarthoogte), kabels en sluizen.
(function () {
  'use strict';
  var NET = null, laden = null;
  var STRAF_BRUG = 800;    // m extra voor een brug die open moet (wachttijd)
  var STRAF_SLUIS = 1500;  // m extra voor een sluis
  var MAX_AANLOOP = 3000;  // m: verder van een vaarweg = geen route

  function boot() {
    var b = { diepgang: 1.10, hoogte: 2.70, kn: 5, lengte: 9.6, soort: 2 };
    try { var o = JSON.parse(localStorage.getItem('vaarkaart_boot') || '{}'); for (var k in o) if (o[k] > 0) b[k] = +o[k]; } catch (e) {}
    return b;
  }
  window.vrBoot = boot;
  window.vrZetBoot = function (k, v) {
    var b = boot(); v = parseFloat(String(v).replace(',', '.'));
    if (!(v > 0)) return;
    b[k] = v;
    try { localStorage.setItem('vaarkaart_boot', JSON.stringify(b)); } catch (e) {}
    if (typeof rpBootSamenvatting === 'function') rpBootSamenvatting();
    if (k === 'diepgang' && typeof iencKleurBij === 'function') iencKleurBij();
    if ((k === 'lengte' || k === 'soort') && typeof waddenhavensAan !== 'undefined' && waddenhavensAan && typeof tekenWaddenhavens === 'function') tekenWaddenhavens();
    if (typeof rpStart !== 'undefined' && rpStart && rpEind && typeof rpBerekenRoute === 'function') rpBerekenRoute();
  };

  // ---- net laden en uitpakken
  function laad() {
    if (NET) return Promise.resolve(NET);
    if (laden) return laden;
    laden = fetch('route/vaarnet.json?v=7').then(function (r) { if (!r.ok) throw new Error('vaarnet ' + r.status); return r.json(); }).then(function (d) {
      var kn = d.k, e = d.e, adj = new Array(kn.length);
      for (var i = 0; i < kn.length; i++) adj[i] = [];
      var kanten = e.map(function (x, i) {
        var g = x[4], pts = [], lo = 0, la = 0;
        for (var j = 0; j < g.length; j += 2) { lo += g[j]; la += g[j + 1]; pts.push([la / 1e5, lo / 1e5]); }
        // eind- en beginpunt exact op de knoop
        pts[0] = [kn[x[0]][1], kn[x[0]][0]]; pts[pts.length - 1] = [kn[x[1]][1], kn[x[1]][0]];
        var b0 = 1e9, b1 = 1e9, b2 = -1e9, b3 = -1e9;
        pts.forEach(function (p) { if (p[0] < b0) b0 = p[0]; if (p[1] < b1) b1 = p[1]; if (p[0] > b2) b2 = p[0]; if (p[1] > b3) b3 = p[1]; });
        var k = { i: i, a: x[0], b: x[1], len: x[2], naam: d.namen[x[3]], pts: pts, br: x[5] || [], sl: x[6] || [], rechts: x[7] || 0, md: x[8] || 0, osm: x[9] || 0, fac: x[10] || 1, bb: [b0, b1, b2, b3] };
        // Dyksfeart Makkum - Workum: klein sloepenwater, volgens Waterland van Friesland diepgang tot 0,80 m
        if (k.naam === 'Dyksfeart' && !k.md && b0 > 52.97 && b2 < 53.052) k.md = 0.8;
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
    var van = Math.min(vanF, totF), tot = Math.max(vanF, totF), c = (tot - van) * k.len * (k.fac || 1);
    if (AFGESLOTEN && AFGESLOTEN[k.i] && AFGESLOTEN[k.i].some(function (f) { return f >= van - 1e-6 && f <= tot + 1e-6; })) return Infinity;   // gestremd
    for (var i = 0; i < k.br.length; i++) {
      var br = k.br[i], pos = br[0] / k.len;
      if (pos < van - 1e-6 || pos > tot + 1e-6) continue;
      var h = br[2];
      if (br[1] === 1) { if (h == null || h < b.hoogte) c += STRAF_BRUG; }          // beweegbaar
      else if (h != null && h < b.hoogte && !negeerHoogte) return Infinity;          // vaste brug/kabel te laag
      else if (h == null && k.osm) c += AFGESLOTEN ? 20000 : 300;                                          // vaste brug met onbekende hoogte (OSM): liever niet
    }
    if (k.md && k.md < b.diepgang && !negeerHoogte) return Infinity;            // te ondiep volgens OSM (maxdiepgang)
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

  // Dijkstra vanaf een netpunt naar alle knopen (voor overstap naar zee)
  function zoekAlle(s, b) {
    var N = NET.kn.length, g = new Float64Array(N).fill(Infinity), vorig = new Array(N), dicht = new Uint8Array(N), h = new Heap();
    [[s.k.a, 0], [s.k.b, 1]].forEach(function (x) {
      var c = kosten(s.k, b, s.f, x[1], false);
      if (c < g[x[0]]) { g[x[0]] = c; vorig[x[0]] = { n: -1, k: s.k, van: s.f, tot: x[1] }; h.push(x[0], c); }
    });
    while (h.a.length) {
      var n = h.pop()[1]; if (dicht[n]) continue; dicht[n] = 1;
      var lijst = NET.adj[n];
      for (var i = 0; i < lijst.length; i++) {
        var k = lijst[i], m = k.a === n ? k.b : k.a; if (dicht[m]) continue;
        var kc = kosten(k, b, k.a === n ? 0 : 1, k.a === n ? 1 : 0, false); if (kc === Infinity) continue;
        if (g[n] + kc < g[m]) { g[m] = g[n] + kc; vorig[m] = { n: n, k: k, van: k.a === n ? 0 : 1, tot: k.a === n ? 1 : 0 }; h.push(m, g[m]); }
      }
    }
    return { g: g, pad: function (n) { var st = []; while (n !== -1 && vorig[n]) { var v = vorig[n]; st.unshift({ k: v.k, van: v.van, tot: v.tot }); n = v.n; } return st; } };
  }

  var POORTEN = null;
  function poorten() {
    if (POORTEN) return Promise.resolve(POORTEN);
    return fetch('route/zee/poorten.json?v=3').then(function (r) { return r.ok ? r.json() : []; }).catch(function () { return []; }).then(function (p) { POORTEN = p; return p; });
  }

  // lijn evenwijdig naar stuurboord verschuiven (m), in rijrichting
  function naarRechts(pts, m) {
    if (!m || pts.length < 2) return pts;
    var f = mpl(pts[0][0]), uit = [];
    for (var i = 0; i < pts.length; i++) {
      var a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      var dx = (b[1] - a[1]) * f, dy = (b[0] - a[0]) * 111320, L = Math.sqrt(dx * dx + dy * dy);
      if (L < 0.01) { uit.push(pts[i]); continue; }
      var nx = dy / L, ny = -dx / L;      // rechts van de vaarrichting
      uit.push([pts[i][0] + ny * m / 111320, pts[i][1] + nx * m / f]);
    }
    return uit;
  }
  window.vrRechtsHouden = function () { try { return localStorage.getItem('vaarkaart_rechts') !== '0'; } catch (e) { return true; } };

  // verwerk binnenwater-stukken tot lijn + bruggen/sluizen/namen
  function binnenDeel(stukken, uit, b) {
    var lijn = [];
    stukken.forEach(function (st) {
      var sp = stukPunten(st.k, st.van, st.tot);
      if (vrRechtsHouden() && st.k.rechts) sp = naarRechts(sp, st.k.rechts);
      lijn = lijn.concat(sp);
      uit.kanten.push([st.k.i, st.van, st.tot, uit.afstand]);
      uit.afstand += Math.abs(st.tot - st.van) * st.k.len;
      if (st.k.naam && uit.namen[uit.namen.length - 1] !== st.k.naam) uit.namen.push(st.k.naam);
      var a = Math.min(st.van, st.tot), z = Math.max(st.van, st.tot);
      st.k.br.forEach(function (br) {
        var f = br[0] / st.k.len; if (f < a - 1e-6 || f > z + 1e-6) return;
        var pos = stukPunten(st.k, f, f)[0];
        var h = br[2], soort = br[1] === 2 ? 'kabel' : br[1] === 1 ? 'beweegbaar' : 'vast';
        var status = soort === 'beweegbaar' ? (h != null && h >= b.hoogte ? 'ok' : 'open') : (h == null ? 'onbekend' : h >= b.hoogte ? 'ok' : 'te laag');
        if (uit.bruggen.some(function (x) { return dist(x.p, pos) < 60; })) return;
        uit.bruggen.push({ p: pos, naam: br[3] || (soort === 'kabel' ? 'Hoogspanningskabel' : 'Brug'), h: h, soort: soort, status: status, vaarweg: st.k.naam });
      });
      if (st.k.sl.length && a <= 0.01 && z >= 0.99) st.k.sl.forEach(function (n) { if (uit.sluizen.indexOf(n) < 0) uit.sluizen.push(n); });
    });
    return lijn;
  }
  function zeeDeel(r, uit) {
    (r.kritiek || []).forEach(function (k) { uit.kritiek.push({ s: uit.afstand + k.s, tekort: k.tekort, diepte: k.diepte, p: k.p, s0: uit.afstand + k.s0, s1: uit.afstand + k.s1, p0: k.p0, p1: k.p1 }); });
    uit.zeeStuk.push({ s: uit.afstand, l: r.lijn, sl: r.sluizen || [] });
    uit.afstand += r.afstand;
    if (uit.namen[uit.namen.length - 1] !== 'open water') uit.namen.push('open water');
    uit.zee = true;
    (r.sluizen || []).forEach(function (n) { if (uit.sluizen.indexOf(n) < 0) uit.sluizen.push(n); });
    uit.zeeM = (uit.zeeM || 0) + r.afstand; uit.betondM = (uit.betondM || 0) + r.afstand * (r.betond || 0);
    uit.getij = Math.max(uit.getij || 0, r.getij);
    if (r.ondiepst < (uit.ondiepst == null ? 99 : uit.ondiepst)) { uit.ondiepst = r.ondiepst; uit.ondiepP = r.ondiepP; }
    if (r.alternatief) uit.waarsch.push('Deze route gaat over het wad en heeft ' + r.getij.toFixed(1).replace('.', ',') + ' m getij nodig (zie de tijvensters). ' + (r.alternatief.sluis
      ? 'Over het IJsselmeer, door de sluizen in de Afsluitdijk en zonder getij, is ' + (r.alternatief.afstand / 1000).toFixed(1).replace('.', ',') + ' km; die kun je kiezen met een tussenpunt op het IJsselmeer.'
      : 'Buitenom, zonder getij, is ' + (r.alternatief.afstand / 1000).toFixed(1).replace('.', ',') + ' km; die kun je kiezen met een tussenpunt op zee.'));
    (r.dammen || []).forEach(function (p) { uit.waarsch.push('De route gaat bij ' + p[0].toFixed(4) + ', ' + p[1].toFixed(4) + ' over een dam, kade of havenhoofd uit de kaart. Mogelijk is daar een doorgang, maar controleer het.'); });
    return r.lijn;
  }
  function naam(P, i, n) { return P.naam || (i === 0 ? 'start' : i === n - 1 ? 'eindpunt' : 'tussenpunt ' + i); }

  // bij het omvaren: niet overstappen op open water vlak bij de gestremde sluis, en er niet in een rechte lijn overheen
  function bijDicht(p, m) { return (window.vrZeeDicht || []).some(function (q) { return dist(p, q) < m; }); }
  function langsDicht(l) {
    return (window.vrZeeDicht || []).some(function (q) { return l.some(function (p, i) { return i && opKant({ pts: [l[i - 1], p] }, q)[0] < 60; }); });
  }

  // één stuk van A naar B
  function deel(A, B, b, uit, ia, n) {
    var zd = typeof zeeDiepte === 'function';
    return Promise.all([zd ? zeeDiepte(A.lat, A.lon).catch(function () { return null; }) : null, zd ? zeeDiepte(B.lat, B.lon).catch(function () { return null; }) : null]).then(function (zz) {
      var zA = zz[0] && zz[0].afstand < 500, zB = zz[1] && zz[1].afstand < 500;
      var sA = dichtstbij(A.lat, A.lon), sB = dichtstbij(B.lat, B.lon);
      var bA = sA && sA.d <= MAX_AANLOOP, bB = sB && sB.d <= MAX_AANLOOP;
      function binnen() {
        var r = zoek(sA, sB, b, false);
        if (!r) { r = zoek(sA, sB, b, true); if (r) uit.geblokkeerd = true; }
        if (!r) return null;
        var l = [[A.lat, A.lon]];
        if (sA.d > 15) { uit.afstand += sA.d; if (sA.d > 300) uit.waarsch.push('Van ' + naam(A, ia, n) + ' tot de vaarweg is ' + Math.round(sA.d) + ' m zonder vaarweggegevens (rechte lijn).'); }
        l = l.concat(binnenDeel(r.stukken, uit, b));
        if (sB.d > 15) { uit.afstand += sB.d; if (sB.d > 300) uit.waarsch.push('Van de vaarweg tot ' + naam(B, ia + 1, n) + ' is ' + Math.round(sB.d) + ' m zonder vaarweggegevens (rechte lijn).'); }
        return l.concat([[B.lat, B.lon]]);
      }
      // overstap: binnenpunt P (netpunt s) -> zeepunt Z; omgekeerd = lijn omdraaien
      function gemengd(P, s, Z, omgekeerd) {
        return poorten().then(function (pp) {
          var all = zoekAlle(s, b);
          var kand = pp.filter(function (k) { return all.g[k] < Infinity && !bijDicht([NET.kn[k][1], NET.kn[k][0]], 600); }).map(function (k) {
            var q = NET.kn[k]; return { k: k, sc: all.g[k] + 1.3 * dist([q[1], q[0]], [Z.lat, Z.lon]) };
          }).sort(function (x, y) { return x.sc - y.sc; }).slice(0, 4);
          if (!kand.length) return null;
          return Promise.all(kand.map(function (c) {
            var q = NET.kn[c.k], G = { lat: q[1], lon: q[0] };
            return zeeRoute(omgekeerd ? Z : G, omgekeerd ? G : Z, b).then(function (r) { return r.fout || langsDicht(r.lijn) ? null : { c: c, r: r }; }).catch(function () { return null; });
          })).then(function (res) {
            var best = null;
            res.forEach(function (x) { if (x && (!best || all.g[x.c.k] + x.r.afstand < all.g[best.c.k] + best.r.afstand)) best = x; });
            if (!best) return null;
            var bl = [[P.lat, P.lon]];
            if (s.d > 15) uit.afstand += s.d;
            var zl, bd;
            if (omgekeerd) { zl = zeeDeel(best.r, uit); var n0 = uit.namen.length; bd = binnenDeel(all.pad(best.c.k), uit, b); uit.namen = uit.namen.slice(0, n0).concat(uit.namen.slice(n0).reverse()); }
            else { bd = binnenDeel(all.pad(best.c.k), uit, b); zl = zeeDeel(best.r, uit); }
            bl = bl.concat(bd);
            if (omgekeerd) { bl.reverse(); return zl.concat(bl); }
            return bl.concat(zl);
          });
        });
      }
      if (zA && zB) {
        return zeeRoute(A, B, b).then(function (r) {
          if (!r.fout && langsDicht(r.lijn)) r = { fout: 'Geen route om de stremming heen' };
          if (!r.fout) return zeeDeel(r, uit);
          if (bA && bB) { var l = binnen(); if (l) return l; }
          throw new Error(r.fout + ' (' + naam(A, ia, n) + ' → ' + naam(B, ia + 1, n) + ')');
        });
      }
      if (bA && bB) {
        // ligt een van beide punten ook aan open water, vergelijk dan met een route deels over open water
        if (!(zA || zB)) { var l = binnen(); if (l) return l; }
        else {
          var kopie = function (u) { return JSON.parse(JSON.stringify(u, function (k, v) { return k === 'boot' ? undefined : v; })); };
          var voor = kopie(uit), lb = binnen(), naB = kopie(uit), blok = !!uit.geblokkeerd, afB = uit.afstand - voor.afstand;
          var zet = function (st) { Object.keys(uit).forEach(function (k) { if (k !== 'boot') delete uit[k]; }); Object.keys(st).forEach(function (k) { uit[k] = st[k]; }); };
          zet(kopie(voor));
          var mix = zA ? gemengd(B, sB, A, true) : gemengd(A, sA, B, false);
          return mix.catch(function () { return null; }).then(function (lm) {
            var afM = uit.afstand - voor.afstand;
            if (lm && (!lb || blok || afM < afB * 0.75)) return lm;
            if (lb) { zet(naB); return lb; }
            if (lm) return lm;
            throw new Error('Geen route gevonden (' + naam(A, ia, n) + ' → ' + naam(B, ia + 1, n) + ').');
          });
        }
      }
      if (bA && zB) return gemengd(A, sA, B, false).then(function (l) { if (!l) throw new Error('Geen verbinding gevonden van ' + naam(A, ia, n) + ' naar open water.'); return l; });
      if (zA && bB) return gemengd(B, sB, A, true).then(function (l) { if (!l) throw new Error('Geen verbinding gevonden van open water naar ' + naam(B, ia + 1, n) + '.'); return l; });
      var ver = (!bA && !zA) ? naam(A, ia, n) : naam(B, ia + 1, n);
      var fw = new Error(ver.charAt(0).toUpperCase() + ver.slice(1) + ' ligt niet aan een vaarweg of open water uit de ENC.');
      fw.punt = (!bA && !zA) ? ia : ia + 1;
      throw fw;
    });
  }

  // ---- Wadvaarders dieptestaat: actuele minste diepten in geulen langs de route
  var DS = null;
  function laadDS() {
    if (DS) return Promise.resolve(DS);
    return fetch('data/dieptestaat.json?d=' + new Date().toISOString().slice(0, 10)).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { DS = d || { geulen: [] }; return DS; }).catch(function () { DS = { geulen: [] }; return DS; });
  }
  window.vrDieptestaat = laadDS;
  function dieptestaatLangs(uit, b) {
    if (!uit.zee || uit.lijn.length < 2) return Promise.resolve();
    return laadDS().then(function (ds) {
      var L_ = uit.lijn, cum = [0];
      for (var i = 1; i < L_.length; i++) cum.push(cum[i - 1] + dist(L_[i - 1], L_[i]));
      var schaal = cum[cum.length - 1] ? uit.afstand / cum[cum.length - 1] : 1;
      uit.dieptestaat = [];
      ds.geulen.forEach(function (g) {
        if (g.lat == null) return;
        var q = [g.lat, g.lon], best = 1e9, bs = 0, bp = null;
        for (var i = 1; i < L_.length; i++) {
          var a = L_[i - 1], c = L_[i], m = mpl((a[0] + c[0]) / 2);
          var ax = (c[1] - a[1]) * m, ay = (c[0] - a[0]) * 111320, px = (q[1] - a[1]) * m, py = (q[0] - a[0]) * 111320;
          var l2 = ax * ax + ay * ay, t = l2 ? Math.max(0, Math.min(1, (px * ax + py * ay) / l2)) : 0;
          var d = Math.hypot(px - t * ax, py - t * ay);
          if (d < best) { best = d; bs = cum[i - 1] + t * Math.sqrt(l2); bp = [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t]; }
        }
        if (best > 600) return;                                   // geul ligt niet op de route
        if (bp && window.vrOverDijk && window.vrOverDijk(q, bp)) return;   // andere kant van de Afsluitdijk
        var tekort = b.diepgang + 0.3 - g.d;
        uit.dieptestaat.push({ n: g.n, d: g.d, datum: g.datum, loc: g.loc, p: q, s: bs * schaal });
        if (tekort > 0) uit.kritiek.push({ s: bs * schaal, tekort: tekort, diepte: g.d, p: q, naam: g.n, alat: g.a });
        if (uit.ondiepst == null || g.d < uit.ondiepst) { uit.ondiepst = g.d; uit.ondiepP = q; }
      });
      uit.dieptestaat.sort(function (x, y) { return x.s - y.s; });
      uit.dsBron = ds.bron; uit.dsDatum = ds.bijgewerkt;
    });
  }

  // ---- route langs alle punten (start, tussenpunten, eind)
  // Ligt een punt op het land (een plaatsnaam als Vlissingen of Terneuzen), neem dan de dichtstbijzijnde jachthaven of haven
  // binnen 5 km die wel aan het water ligt, in plaats van een rechte lijn te tekenen.
  function havensBij(P, niet) {
    var L = []; try { L = HAVENS; } catch (e) {}
    return L.filter(function (h) { return /haven/i.test(h.type || '') && niet.indexOf(h.naam) < 0; })
      .map(function (h) { return { h: h, d: dist([P.lat, P.lon], [h.lat, h.lon]) }; })
      .filter(function (x) { return x.d < 5000; }).sort(function (a, b) { return a.d - b.d; });
  }
  // ---- gestremde bruggen en sluizen: eromheen varen
  // Alleen berichten die de hele doorvaart afsluiten én een einddatum hebben. Zonder einddatum, of als het om één kolk of
  // doorvaartopening gaat, is er vaak nog een doorgang; daarvoor blijft het bij de waarschuwing onder de route.
  var AFGESLOTEN = null, NIET_HEEL = /kolk|doorvaartopening|zijde|jachtensluis/i;
  function opKant(k, p) {   // afstand van p tot de kant en de plek erop (fractie)
    var f = mpl(p[0]), best = [Infinity, 0], cum = 0;
    for (var i = 1; i < k.pts.length; i++) {
      var a = k.pts[i - 1], c = k.pts[i], ax = (a[1] - p[1]) * f, ay = (a[0] - p[0]) * 111320, dx = (c[1] - a[1]) * f, dy = (c[0] - a[0]) * 111320;
      var l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0, d = Math.hypot(ax + t * dx, ay + t * dy), l = Math.sqrt(l2);
      if (d < best[0]) best = [d, cum + t * l];
      cum += l;
    }
    return [best[0], cum ? best[1] / cum : 0];
  }
  function afsluitingen() {
    if (typeof laadStremmingen !== 'function') return Promise.resolve([]);
    return Promise.all([laad(), laadStremmingen()]).then(function (x) {
      var nu = Date.now() / 60000;
      return ((x[1] && x[1].berichten) || []).filter(function (b) { return b.blok && b.code === 'OBSTRU' && b.tot && b.tot > nu && !NIET_HEEL.test(b.loc || ''); }).map(function (b) {
        var kant = {}, traject = b.p.length > 1, sluis = null;
        if (traject) NET.k.forEach(function (k) {   // een traject: alleen kanten die er echt langs lopen, niet een kruisende vaarweg
          var op = [];
          b.p.forEach(function (p) { if (p[0] > k.bb[0] - 0.0004 && p[0] < k.bb[2] + 0.0004 && p[1] > k.bb[1] - 0.0006 && p[1] < k.bb[3] + 0.0006) { var q = opKant(k, p); if (q[0] <= 25) op.push(q[1]); } });
          if (op.length > 1 && (Math.max.apply(null, op) - Math.min.apply(null, op)) * k.len > Math.min(50, k.len * 0.6)) kant[k.i] = [(Math.max.apply(null, op) + Math.min.apply(null, op)) / 2];
        });
        else {
          var p = b.p[0], bij = [];
          NET.k.forEach(function (k) { if (p[0] > k.bb[0] - 0.0004 && p[0] < k.bb[2] + 0.0004 && p[1] > k.bb[1] - 0.0006 && p[1] < k.bb[3] + 0.0006) { var q = opKant(k, p); if (q[0] <= 25) bij.push([q[0], k.i, q[1]]); } });
          bij.sort(function (a, c) { return a[0] - c[0]; });
          bij.forEach(function (q) { if (q[0] <= bij[0][0] + 5) kant[q[1]] = [q[2]]; });
          // een hele sluis dicht: alle kolken van die sluis
          var kaal = function (t) { return String(t || '').replace(/\(.*?\)/g, '').replace(/[^a-z0-9]/gi, '').toLowerCase(); }, nb = kaal(b.loc);
          if (/sluis|sluizen|verlaat/.test(nb)) NET.k.forEach(function (k) {
            if (!kant[k.i] && k.sl.some(function (n) { return kaal(n).indexOf(nb) >= 0; }) && opKant(k, p)[0] < 250) kant[k.i] = [0.5];
          });
          (window.vrSchut || []).forEach(function (q) { if (dist(p, q) < 400) sluis = q; });
        }
        return { b: b, kant: kant, sluis: sluis };
      });
    }).catch(function () { return []; });
  }
  // welke afsluitingen gelden op het moment dat deze route er langs komt?
  function geraakt(r, dicht, t0) {
    var mpm = (r.boot && r.boot.kn || 5) * 1852 / 60;
    return dicht.map(function (a) {
      var s = null;
      r.kanten.forEach(function (q) {
        var f = a.kant[q[0]]; if (!f || s != null) return;
        if (f[0] >= Math.min(q[1], q[2]) - 1e-6 && f[0] <= Math.max(q[1], q[2]) + 1e-6) s = q[3] + Math.abs(f[0] - q[1]) * NET.k[q[0]].len;
      });
      if (s == null && a.b.p.length === 1) r.zeeStuk.forEach(function (z) {
        var cum = 0, P = a.sluis && z.sl.indexOf(a.sluis[2]) >= 0 ? [a.sluis, 130] : [a.b.p[0], 35];
        for (var i = 1; i < z.l.length && s == null; i++) {
          var l = dist(z.l[i - 1], z.l[i]), q = opKant({ pts: [z.l[i - 1], z.l[i]] }, P[0]);
          if (q[0] <= P[1]) s = z.s + cum + q[1] * l;
          cum += l;
        }
      });
      if (s == null) return null;
      var t = t0 + s / mpm;
      return a.b.van <= t && a.b.tot >= t ? { a: a, t: t } : null;
    }).filter(Boolean);
  }
  function sluitAf(lijst) {
    if (!lijst.length) { AFGESLOTEN = null; window.vrZeeDicht = null; return; }
    AFGESLOTEN = {}; window.vrZeeDicht = [];
    lijst.forEach(function (a) {
      Object.keys(a.kant).forEach(function (i) { AFGESLOTEN[i] = (AFGESLOTEN[i] || []).concat(a.kant[i]); });
      if (a.b.p.length === 1) { window.vrZeeDicht.push(a.b.p[0]); if (a.sluis) window.vrZeeDicht.push(a.sluis); }
    });
  }
  // andere vertrektijd: moet de route opnieuw omdat een stremming dan wel of juist niet geldt?
  window.vrStremAnders = function (r, vertrek) {
    if (!r || !r.kanten) return Promise.resolve(false);
    if (r.strem) return Promise.resolve(true);
    return afsluitingen().then(function (a) { return geraakt(r, a, vertrek.getTime() / 60000).length > 0; });
  };
  // Tussenpunt op het land (geen open water binnen 500 m, geen vaarweg binnen 300 m): overslaan als de route daardoor onder te lage
  // bruggen door moet of een flinke omweg maakt. Start en bestemming blijven altijd staan.
  window.vaarRoute = function (punten, vertrek) {
    if (punten.length < 3) return vaarRouteStrem(punten, vertrek);
    return laad().then(function () {
      return Promise.all(punten.map(function (p, i) {
        if (!i || i === punten.length - 1) return false;
        var s = dichtstbij(p.lat, p.lon); if (s && s.d <= 300) return false;
        return typeof zeeDiepte !== 'function' ? !s || s.d > 300 : zeeDiepte(p.lat, p.lon).then(function (z) { return !(z && z.afstand < 500); }).catch(function () { return false; });
      }));
    }).then(function (land) {
      if (land.indexOf(true) < 0) return vaarRouteStrem(punten, vertrek);
      var zonder = punten.filter(function (p, i) { return !land[i]; }), nrs = land.map(function (l, i) { return l ? i : 0; }).filter(Boolean);
      return vaarRouteStrem(punten, vertrek).then(function (r) {
        return vaarRouteStrem(zonder, vertrek).then(function (r2) {
          if (r2.fout) return r;
          if (!(r.fout || (r.geblokkeerd && !r2.geblokkeerd) || (r.afstand > r2.afstand * 1.25 && r.afstand - r2.afstand > 3000))) return r;
          r2.waarsch.unshift((nrs.length > 1 ? 'Tussenpunten ' + nrs.join(', ').replace(/, (\d+)$/, ' en $1') + ' liggen' : 'Tussenpunt ' + nrs[0] + ' ligt') + ' op het land en ' + (nrs.length > 1 ? 'zijn' : 'is') + ' overgeslagen. Versleep het punt naar het water of verwijder het in de lijst.');
          r2.overgeslagen = nrs;
          return r2;
        });
      });
    });
  };
  function vaarRouteStrem(punten, vertrek) {
    var t0 = (vertrek instanceof Date ? vertrek.getTime() : Date.now()) / 60000;
    var datum = function (m) { return new Date(m * 60000).toLocaleString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' }); };
    var km = function (m) { return (m / 1000).toFixed(1).replace('.', ',') + ' km'; };
    return Promise.all([vaarRouteHaven(punten), afsluitingen()]).then(function (x) {
      var eerste = x[0], alle = x[1]; if (eerste.fout || !alle.length) return eerste;
      var hit = geraakt(eerste, alle, t0); if (!hit.length) return eerste;
      eerste.strem = true;
      var weg = [], beurt = 0;
      var lijst = function (hh) { return hh.map(function (h) { return String(h.a.b.loc).replace(/[<>&]/g, '') + ' (gestremd t/m ' + datum(h.a.b.tot) + ')'; }).join(' en '); };
      function verder(hh) {
        hh.forEach(function (h) { if (weg.indexOf(h.a) < 0) weg.push(h.a); });
        sluitAf(weg);
        return vaarRouteHaven(punten).then(function (r) {
          if (r.fout || (r.geblokkeerd && !eerste.geblokkeerd)) return null;
          var h2 = geraakt(r, alle, t0); if (!h2.length) return r;
          if (h2.some(function (h) { return weg.indexOf(h.a) >= 0; }) || ++beurt > 6) return null;
          return verder(h2);
        });
      }
      return verder(hit).catch(function () { return null; }).then(function (om) {
        sluitAf([]);
        if (!om) {
          eerste.waarsch.unshift('⛔ Deze route kan nu niet: hij gaat door ' + lijst(hit) + '. Een route eromheen is niet gevonden.');
          return eerste;
        }
        var wacht = Math.max.apply(null, hit.map(function (h) { return h.a.b.tot - h.t; }));
        var extra = (om.afstand - eerste.afstand) / ((eerste.boot.kn || 5) * 1852 / 60);
        if (wacht < extra) {
          eerste.waarsch.unshift('⛔ Je komt langs ' + lijst(hit) + '. Omvaren is ' + km(om.afstand) + ' in plaats van ' + km(eerste.afstand) + '; wachten of later vertrekken is hier sneller.');
          return eerste;
        }
        var onb = function (r) { return r.bruggen.filter(function (q) { return q.status === 'onbekend'; }).length; };
        if (onb(om) > onb(eerste)) om.waarsch.unshift('Deze omweg gaat onder vaste bruggen door waarvan de hoogte niet bekend is. Controleer die eerst.');
        om.waarsch.unshift('⛔ Omgevaren: de kortste route (' + km(eerste.afstand) + ') gaat door ' + lijst(hit) + '. Deze route is ' + km(om.afstand) + '.');
        om.strem = true; om.omgevaren = hit.map(function (h) { return h.a.b.loc; });
        return om;
      });
    });
  }
  function vaarRouteHaven(punten) {
    var pt = punten.slice(), orig = punten.slice(), niet = punten.map(function () { return []; }), beurt = 0;
    function probeer() {
      return vaarRouteVast(pt).then(function (r) {
        if (r.fout && r.punt != null && ++beurt < 14) {
          var i = r.punt; if (pt[i] !== orig[i]) niet[i].push(pt[i].naam);
          var k = havensBij(orig[i], niet[i])[0];
          if (k) { pt[i] = { lat: k.h.lat, lon: k.h.lon, naam: k.h.naam }; return probeer(); }
        }
        if (!r.fout) pt.forEach(function (p, i) {
          if (p === orig[i]) return;
          var nm = naam(orig[i], i, pt.length);
          r.waarsch.push(nm.charAt(0).toUpperCase() + nm.slice(1) + ' ligt niet aan het water. De route ' + (i === 0 ? 'begint' : i === pt.length - 1 ? 'eindigt' : 'gaat') + ' daarom bij ' + p.naam + ' (' + (dist([orig[i].lat, orig[i].lon], [p.lat, p.lon]) / 1000).toFixed(1).replace('.', ',') + ' km verderop).');
        });
        return r;
      });
    }
    return probeer();
  };
  function vaarRouteVast(punten) {
    return laad().then(function () {
      var b = boot(), uit = { lijn: [], afstand: 0, bruggen: [], sluizen: [], namen: [], waarsch: [], boot: b, getij: 0, ondiepst: null, kritiek: [], kanten: [], zeeStuk: [] };
      var n = punten.length, p = Promise.resolve();
      for (var i = 0; i < n - 1; i++) (function (i) {
        p = p.then(function () { return deel(punten[i], punten[i + 1], b, uit, i, n); }).then(function (l) { uit.lijn = uit.lijn.concat(i ? l.slice(1) : l); });
      })(i);
      return p.then(function () { return dieptestaatLangs(uit, b); }).then(function () {
        if (uit.geblokkeerd) uit.waarsch.unshift('Er is geen route zonder te lage vaste brug of kabel. Deze route gaat onder een doorvaart door die lager is dan ' + b.hoogte.toFixed(2) + ' m!');
        return uit;
      }, function (e) { return { fout: e.message, punt: e.punt }; });
    });
  }
  // ---- getij-advies: wanneer staat er genoeg water op de ondiepe stukken?
  var IJSSELMEER = [[52.93, 5.03], [53.083, 5.345], [53.0, 5.46], [52.75, 5.92], [52.25, 5.62], [52.3, 4.98], [52.45, 4.98]];
  function inPoly(lat, lon, P) {
    var c = false;
    for (var i = 0, j = P.length - 1; i < P.length; j = i++) {
      if (((P[i][0] > lat) !== (P[j][0] > lat)) && (lon < (P[j][1] - P[i][1]) * (lat - P[i][0]) / (P[j][0] - P[i][0]) + P[i][1])) c = !c;
    }
    return c;
  }
  // Getij per geul zoals QuickTide (Nautin) het afleidt, afgelezen op 26-12-2026: station -> geul (naam in de dieptestaat) ->
  // minuten later (+) of eerder (-) dan dat station; [hoogwater, laagwater] als die verschillen
  var AFLEIDING = {
    OUDSD: { 'Binnen Breesem': 50, 'Eierlandsche Gat-Dam': -30, 'Vaarwater over de Bollen': 0 },
    NES: { 'Ballumerbocht': -10, 'Blauwe Balg': -30, 'Kikkertgat': -5, 'Kromme Balg': 20, 'Molengat onder Ameland': -15, 'Pinkegat': 20, 'Reegeul Ameland t/m jachthaven': 0, 'Vaarwater v.d. Zwarte Haan': 30, 'Zuider Spruit': 30 },
    HARVT: { 'Boontjes': -5, 'Kimstergat': [30, 20], 'Vingegat': 35 },
    VLIELHVN: { 'Fransche Gaatje': 10, 'Vlielanderbalg': 0, 'Vliesloot': 0 },
    KORNWDZBTN: { 'Inschot': -10, 'Molenrak': -10, 'Scheurrak/Omdraai': -20, 'Verversgat': -10, 'Zuidoostrak': -10, 'Zuidoostrak tot Molenrak': -10 },
    WESTTSLG: { 'Oosterom (wantij)': [35, 55], 'Oosterom bij O20': [40, 50], 'Riepel': 10, 'Schuitengat': -30 },
    DENOVBTN: { 'Vaarwater langs Afsluitdijk': 10, 'Vlieter': 15, 'Wierbalg': -10 },
    LAUWOG: { 'Boschwad': 15, 'Frieschewad': -15, 'Gat van Schiermonnikoog': -25, 'Geul van Brakzand': -5, 'Glinder': -25, 'Groningerbalg': 20, 'Holwerderbalg': -20, 'Lutjewad (Hornhuizerwad)': 30, 'Lutjewad (LW30-LW32)': 30, 'Oort': 10, 'Paesensrede': -10, 'Smeriggat': -30, 'Spruit (SP1-SP12)': [10, 30], 'Wierumerwad (van PR naar SG)': -10, 'Wierumerwad (van SG naar FW)': -15 },
    SCHIERMNOG: { 'Groote Siege (rode zijde)': 0, 'Reegeul Schiermonnikoog': 0 },
    EEMSHVN: { 'Ra (Eemswadje)': -10, 'Zuid Oost Lauwers (Uithuizerwad)': -15 },
    NIEUWSTZL: { 'Dollard': 0 } };
  var AFGELEID = {};
  Object.keys(AFLEIDING).forEach(function (c) { Object.keys(AFLEIDING[c]).forEach(function (n) { var m = AFLEIDING[c][n]; AFGELEID[n] = [c].concat(m.length ? m : [m, m]); }); });
  function afleidingVan(naam) {
    naam = (naam || '').trim(); if (!naam) return null;
    if (AFGELEID[naam]) return AFGELEID[naam];
    var n = Object.keys(AFGELEID).filter(function (k) { return naam.indexOf(k) === 0; }).sort(function (a, b) { return b.length - a.length; })[0];
    return n ? AFGELEID[n] : null;
  }
  function minTekst(af) {
    var f = function (m) { return (m > 0 ? '+' : '') + m; };
    return af[1] === af[2] ? (af[1] ? ' (' + f(af[1]) + ' min)' : '') : ' (HW ' + f(af[1]) + ', LW ' + f(af[2]) + ' min)';
  }
  // welk tijdstip bij het station hoort bij tijd t in de geul? Tussen hoog- en laagwater loopt het verschil geleidelijk over
  function stationTijd(rk, t, hw, lw) {
    if (hw === lw) return hw ? new Date(t.getTime() - hw * 60000) : t;
    var v = (hw + lw) / 2, lo = 0, hi = rk.length - 1, u;
    for (var n = 0; n < 4; n++) {
      u = t.getTime() - v * 60000; lo = 0; hi = rk.length - 1;
      if (u < +rk[0].tijd || u > +rk[hi].tijd) break;
      while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (+rk[mid].tijd <= u) lo = mid; else hi = mid; }
      var a = rk[lo], b = rk[hi], va = a.type === 'hoog' ? hw : lw, vb = b.type === 'hoog' ? hw : lw;
      v = va + (vb - va) * (u - a.tijd) / Math.max(1, b.tijd - a.tijd);
    }
    return new Date(t.getTime() - v * 60000);
  }
  var OS_STATIONS = ['ROOMPBNN', 'STAVNSE', 'YERSKE', 'KRAMMSZWT', 'BERGSDSWT'];
  var GETIJ_GEBRUIK = OS_STATIONS.concat(['TERNZN', 'HANSWT', 'BAALHK', 'CADZD', 'WESTKPLE', 'BROUWHVSGT08', 'ROOMPBTN', 'VLISSGN', 'HOEKVHLD', 'SCHEVNGN', 'IJMDBTHVN', 'DENHDR', 'OUDSD', 'WESTTSLG', 'HARVT', 'KORNWDZBTN', 'LAUWOG', 'HUIBGT', 'DELFZL', 'VLIELHVN', 'NES', 'SCHIERMNOG', 'DENOVBTN', 'EEMSHVN', 'NIEUWSTZL']);
  // Zeeland en Zuid-Holland: water zonder getij, en de Oosterschelde (achter de kering, met een eigen getij)
  var STIL = [
    [[51.583, 3.625], [51.575, 3.70], [51.56, 3.78], [51.555, 3.865], [51.53, 3.872], [51.51, 3.75], [51.53, 3.63], [51.56, 3.60]],                 // Veerse Meer
    [[51.785, 3.87], [51.75, 3.835], [51.72, 3.88], [51.69, 4.0], [51.664, 4.11], [51.68, 4.165], [51.72, 4.13], [51.76, 4.02]],                  // Grevelingen
    [[51.665, 4.172], [51.70, 4.17], [51.71, 4.42], [51.50, 4.32], [51.48, 4.255], [51.60, 4.245]]];                                             // Volkerak, Zoommeer
  var OOSTERSCHELDE = [[51.585, 3.69], [51.685, 3.70], [51.685, 3.80], [51.655, 3.90], [51.66, 4.08], [51.685, 4.17], [51.60, 4.24], [51.44, 4.25], [51.425, 4.20], [51.47, 4.02], [51.53, 3.885], [51.585, 3.76]];
  // ligt een plek (of station) op de Oosterschelde?
  window.vrOosterschelde = function (lat, lon, code) { return code ? OS_STATIONS.indexOf(code) >= 0 : inPoly(lat, lon, OOSTERSCHELDE); };
  // welke getijstations gelden op plek p? [{x, w}], 'stil' = geen getij, null = geen station dat hier iets zegt
  function getijBij(st, p) {
    if (inPoly(p[0], p[1], IJSSELMEER)) return 'stil';
    var af = st.map(function (x) { return { x: x, d: dist([x.s.lat, x.s.lon], p) }; }).sort(function (a, b) { return a.d - b.d; });
    if (p[0] < 52.2) {
      if (STIL.some(function (v) { return inPoly(p[0], p[1], v); })) return 'stil';
      var os = inPoly(p[0], p[1], OOSTERSCHELDE);
      af = af.filter(function (a) { return a.d < 22000 && (OS_STATIONS.indexOf(a.x.s.code) >= 0) === os; });   // verder weg is het getij hier te anders (tijd en hoogte)
    }
    af = af.slice(0, 2); if (!af.length) return null;
    var w = af.map(function (a) { return 1 / Math.pow(Math.max(500, a.d), 2); }), ws = w.reduce(function (a, b) { return a + b; }, 0);
    return af.map(function (a, i) { return { x: a.x, w: w[i] / ws }; });
  }
  // waterstandsverwachting van RWS (incl. wind), ~2 dagen vooruit, elk uur bijgewerkt
  var VERW = null, verwLaden = null;
  function laadVerw() {
    if (VERW && Date.now() - VERW._geladen < 30 * 60000) return Promise.resolve(VERW);
    if (verwLaden) return verwLaden;
    verwLaden = fetch('data/verwachting.json?u=' + Math.floor(Date.now() / 1800000)).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      var uit = { _geladen: Date.now(), _tot: null };
      if (d && d.stations) Object.keys(d.stations).forEach(function (c) {
        var rk = d.stations[c].reeks; if (!rk || rk.length < 2) return;
        uit[c] = rk; var eind = new Date(rk[rk.length - 1][0] * 60000); if (!uit._tot || eind < uit._tot) uit._tot = eind;
      });
      VERW = uit; verwLaden = null; return uit;
    }).catch(function () { verwLaden = null; return null; });
    return verwLaden;
  }
  function verwOp(rk, t) {
    var m = t.getTime() / 60000;
    if (m < rk[0][0] || m > rk[rk.length - 1][0]) return null;
    var lo = 0, hi = rk.length - 1;
    while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (rk[mid][0] <= m) lo = mid; else hi = mid; }
    var a = rk[lo], b = rk[hi];
    if (b[0] - a[0] > 60) return null;                     // gat in de reeks: dan astronomisch
    return a[1] + (b[1] - a[1]) * (m - a[0]) / Math.max(1, b[0] - a[0]);
  }
  window.vrVerwachting = laadVerw;
  // waterstand (m boven ALAT) op een plek en tijd: de twee dichtstbijzijnde getijstations, gewogen naar afstand;
  // verwachting met wind als die er is, anders astronomisch. ALAT per station: de officiële LAT, anders de laagste voorspelde stand (voorzichtig)
  function nulpunt(rk) {
    if (rk.alat != null) return -rk.alat;
    var l = Infinity; rk.forEach(function (e) { if (e.hoogte < l) l = e.hoogte; }); return l;
  }
  window.vrWaterstand = function (lat, lon, t) {
    t = t || new Date();
    if (typeof getijReeks !== 'function' || typeof GETIJ_STATIONS === 'undefined') return Promise.resolve(null);
    var stations = GETIJ_STATIONS.filter(function (s) { return GETIJ_GEBRUIK.indexOf(s.code) >= 0; });
    return Promise.all([laadVerw()].concat(stations.map(function (s) { return getijReeks(s.code); }))).then(function (alles) {
      var verw = alles[0], st = [];
      stations.forEach(function (s, i) {
        var rk = alles[i + 1]; if (!rk || !rk.length) return;
        st.push({ s: s, rk: rk, laag: nulpunt(rk) });
      });
      if (!st.length) return null;
      var bij = getijBij(st, [lat, lon]);
      if (bij === 'stil') return { stil: true, h: 0, t: t };
      if (!bij) return null;
      var h = 0, wind = false;
      for (var i = 0; i < bij.length; i++) {
        var x = bij[i].x, v = null, vr = verw && verw[x.s.code];
        if (vr) { v = verwOp(vr, t); if (v != null) wind = true; }
        if (v == null) v = getijHoogteOp(x.rk, t);
        if (v == null) return null;
        h += bij[i].w * (v - x.laag) / 100;
      }
      return { h: Math.max(0, h), wind: wind, station: bij[0].x.s.naam, afgeleid: !!(bij[0].x.rk.afgeleid && t >= bij[0].x.rk.afgeleid), t: t };
    });
  };
  // r.uren: hoeveel uur vooruit (standaard 36)
  window.vrGetijAdvies = function (r, vertrek) {
    var UREN = r && r.uren || 36;
    if (!r || !r.kritiek || !r.kritiek.length || typeof getijReeks !== 'function' || typeof GETIJ_STATIONS === 'undefined') return Promise.resolve(null);
    var stations = GETIJ_STATIONS.filter(function (s) { return GETIJ_GEBRUIK.indexOf(s.code) >= 0; });
    return Promise.all([laadVerw()].concat(stations.map(function (s) { return getijReeks(s.code); }))).then(function (alles) {
      var verw = alles[0], reeksen = alles.slice(1);
      var st = [];
      stations.forEach(function (s, i) {
        var rk = reeksen[i]; if (!rk || !rk.length) return;
        st.push({ s: s, rk: rk, lat: nulpunt(rk) });
      });
      if (!st.length) return null;
      var vMs = (r.boot.kn || 5) * 1852 / 3600;   // m/s
      var getij = [], nietGetij = [], geenStation = [];
      r.kritiek.forEach(function (k) {
        // zoals Nautin: de meeste geulen zijn afgeleid van één station, met een tijdverschil
        var af = afleidingVan(k.naam), afSt = af && st.find(function (x) { return x.s.code === af[0]; });
        if (afSt) { getij.push({ k: k, st: [{ x: afSt, w: 1, hw: af[1], lw: af[2] }], stNamen: afSt.s.naam + minTekst(af) }); return; }
        var bij = getijBij(st, k.p);
        if (bij === 'stil') { nietGetij.push(k); return; }
        if (!bij) { geenStation.push(k); return; }
        getij.push({ k: k, st: bij, stNamen: bij[0].x.s.naam });
      });
      var metWind = false, metModel = false;
      function stand(x, t) {   // cm NAP: verwachting met wind als die er is, anders astronomisch getij
        var vr = verw && verw[x.s.code];
        if (vr) { var v = verwOp(vr, t); if (v != null) { metWind = true; return v; } }
        return getijHoogteOp(x.rk, t);
      }
      function niveau(g, t) {   // m boven ALAT
        var h = 0, nap = 0;
        for (var i = 0; i < g.st.length; i++) { var q = g.st[i], v = stand(q.x, q.hw || q.lw ? stationTijd(q.x.rk, t, q.hw, q.lw) : t); if (v == null) return null; h += g.st[i].w * (v - g.st[i].x.lat) / 100; nap += g.st[i].w * v / 100; }
        // met de ALAT-NAP van de dieptestaat zelf (zelfde referentie als de gelode diepte); anders de LAT van het getijstation
        return g.k.alat != null ? nap + g.k.alat : h;
      }
      function kan(v0) {
        if (geenStation.length) return false;
        for (var i = 0; i < getij.length; i++) {
          var g = getij[i], t = r.tijdOp ? r.tijdOp(v0, g.k.s) : new Date(v0.getTime() + g.k.s / vMs * 1000), n = niveau(g, t);
          if (n == null || n < g.k.tekort) return false;
        }
        return true;
      }
      // vensters in de 36 uur (of r.uren) vanaf het gekozen vertrek (stap 5 min)
      var vensters = [], open = null, start = new Date(Math.floor(vertrek.getTime() / 300000) * 300000);
      for (var m = 0; m <= UREN * 60; m += 5) {
        var t0 = new Date(start.getTime() + m * 60000), ok = getij.length || geenStation.length ? kan(t0) : true;
        if (ok && !open) open = t0;
        if (!ok && open) { vensters.push([open, new Date(t0.getTime() - 300000)]); open = null; }
      }
      if (open) vensters.push([open, new Date(start.getTime() + UREN * 3600000)]);
      // detail bij het gekozen vertrek
      var detail = getij.map(function (g) {
        var t = r.tijdOp ? r.tijdOp(vertrek, g.k.s) : new Date(vertrek.getTime() + g.k.s / vMs * 1000), n = niveau(g, t);
        return { k: g.k, p: g.k.p, diepte: g.k.diepte, nodig: g.k.tekort, tijd: t, water: n, ok: n != null && n >= g.k.tekort, station: g.stNamen,
          nuOk: r.nu ? (function (q) { return q == null || q >= g.k.tekort; })(niveau(g, r.nu)) : true };   // r.nu: het moment van de dieptes op de kaart
      }).sort(function (a, b) { return (a.water - a.nodig) - (b.water - b.nodig); });
      // hoog- en laagwater bij de eerste plek, met het tijdverschil van die geul: [{type, tijd, water (m boven ALAT)}]
      function tij(van, tot) {
        var g = getij[0]; if (!g) return [];
        var q = g.st[0];
        return q.x.rk.map(function (e) { var t = new Date(+e.tijd + ((e.type === 'hoog' ? q.hw : q.lw) || 0) * 60000); return { type: e.type, tijd: t, water: null }; })
          .filter(function (e) { return e.tijd >= van && e.tijd < tot; })
          .map(function (e) { e.water = niveau(g, e.tijd); return e; });
      }
      return { water: function (t) { return getij[0] ? niveau(getij[0], t) : null; }, tij: tij, kan: function (v0) { return getij.length || geenStation.length ? kan(v0) : true; }, vensters: vensters, detail: detail, nietGetij: nietGetij, geenStation: geenStation, okNu: getij.length || geenStation.length ? kan(vertrek) : true, metWind: metWind, metModel: metModel, verwTot: verw && verw._tot };
    });
  };

  window._vrTest = { laad: laad, dichtstbij: function (a, b) { return laad().then(function () { return dichtstbij(a, b); }); } };
})();
