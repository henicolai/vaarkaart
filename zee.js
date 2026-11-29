// VaarKaart — routeplanner op zee, Wadden en IJsselmeer over een dieptegrid uit de zeekaart-ENC (route/zee/*.png)
(function () {
  'use strict';
  var IDX = null, tegels = {}, idxLaden = null;
  var MARGE = 0.0;     // m extra onder de kiel bovenop VEILIG
  var VEILIG = 0.3;    // m kielspeling
  var MAXCEL = 6e6;

  function index() {
    if (IDX) return Promise.resolve(IDX);
    if (!idxLaden) idxLaden = fetch('route/zee/index.json?v=1').then(function (r) { if (!r.ok) throw new Error('dieptegrid ' + r.status); return r.json(); })
      .then(function (d) { IDX = d; IDX.set = {}; d.tegels.forEach(function (t) { IDX.set[t] = 1; }); return d; });
    idxLaden.catch(function () { idxLaden = null; });
    return idxLaden;
  }
  function tegel(key) {
    if (tegels[key]) return tegels[key];
    if (!IDX.set[key]) return (tegels[key] = Promise.resolve(null));
    tegels[key] = new Promise(function (ok, fout) {
      var img = new Image();
      img.onload = function () {
        var c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
        var x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0);
        ok(x.getImageData(0, 0, img.width, img.height).data);
      };
      img.onerror = function () { ok(null); };
      img.src = 'route/zee/' + key + '.png?v=1';
    });
    return tegels[key];
  }
  function gx(lon) { return Math.floor((lon - IDX.lon0) / IDX.dx); }
  function gy(lat) { return Math.floor((IDX.lat1 - lat) / IDX.dy); }
  function lonOf(x) { return IDX.lon0 + (x + 0.5) * IDX.dx; }
  function latOf(y) { return IDX.lat1 - (y + 0.5) * IDX.dy; }
  function diepte(code) { return (code - 1) / 10 - 5; }

  // raster voor een gebied laden: {x0,y0,w,h,D,F}
  function raster(x0, y0, x1, y1) {
    var w = x1 - x0 + 1, h = y1 - y0 + 1;
    if (w * h > MAXCEL) return Promise.reject(new Error('te groot gebied'));
    var tw = IDX.tw, th = IDX.th, keys = [];
    for (var ty = Math.floor(y0 / th); ty <= Math.floor(y1 / th); ty++)
      for (var tx = Math.floor(x0 / tw); tx <= Math.floor(x1 / tw); tx++) keys.push([tx, ty]);
    return Promise.all(keys.map(function (k) { return tegel(k[0] + '_' + k[1]); })).then(function (data) {
      var D = new Uint8Array(w * h), F = new Uint8Array(w * h), Bd = new Uint8Array(w * h);
      keys.forEach(function (k, i) {
        var px = data[i]; if (!px) return;
        var X = k[0] * tw, Y = k[1] * th;
        var ax = Math.max(x0, X), bx = Math.min(x1, X + tw - 1), ay = Math.max(y0, Y), by = Math.min(y1, Y + th - 1);
        for (var y = ay; y <= by; y++) {
          var src = ((y - Y) * tw + (ax - X)) * 4, dst = (y - y0) * w + (ax - x0);
          for (var x = ax; x <= bx; x++, src += 4, dst++) { D[dst] = px[src]; F[dst] = px[src + 1]; Bd[dst] = px[src + 2]; }
        }
      });
      return { x0: x0, y0: y0, w: w, h: h, D: D, F: F, B: Bd };
    });
  }

  // waarde op één punt (laadt de tegel)
  window.zeeDiepte = function (lat, lon) {
    return index().then(function () {
      var x = gx(lon), y = gy(lat);
      return raster(x - 6, y - 6, x + 6, y + 6).then(function (R) {
        var best = null;
        for (var j = 0; j < R.h; j++) for (var i = 0; i < R.w; i++) {
          var c = R.D[j * R.w + i]; if (!c) continue;
          var d = Math.hypot(i - 6, j - 6); if (!best || d < best.d || (d === best.d && c > best.c)) best = { d: d, c: c };
        }
        return best ? { diepte: diepte(best.c), afstand: best.d * 55 } : null;
      });
    });
  };

  function Heap() { this.n = []; this.p = []; }
  Heap.prototype.push = function (n, p) { var a = this.n, b = this.p; a.push(n); b.push(p); var i = a.length - 1; while (i > 0) { var j = (i - 1) >> 1; if (b[j] <= b[i]) break; var t = a[i]; a[i] = a[j]; a[j] = t; t = b[i]; b[i] = b[j]; b[j] = t; i = j; } };
  Heap.prototype.pop = function () { var a = this.n, b = this.p, top = a[0], la = a.pop(), lb = b.pop(); if (a.length) { a[0] = la; b[0] = lb; var i = 0, L = a.length; for (;;) { var x = 2 * i + 1, y = x + 1, m = i; if (x < L && b[x] < b[m]) m = x; if (y < L && b[y] < b[m]) m = y; if (m === i) break; var t = a[i]; a[i] = a[m]; a[m] = t; t = b[i]; b[i] = b[m]; b[m] = t; i = m; } } return top; };

  // dichtstbijzijnde bevaarbare cel binnen r cellen
  function vrij(R, i, j, min, r) {
    if (i >= 0 && j >= 0 && i < R.w && j < R.h && R.D[j * R.w + i] >= min) return [i, j];
    for (var s = 1; s <= r; s++) for (var dj = -s; dj <= s; dj++) for (var di = -s; di <= s; di++) {
      if (Math.max(Math.abs(di), Math.abs(dj)) !== s) continue;
      var a = i + di, b = j + dj;
      if (a >= 0 && b >= 0 && a < R.w && b < R.h && R.D[b * R.w + a] >= min) return [a, b];
    }
    return null;
  }

  // samenhangende gebieden (zelfde regels als het zoeken) en start/eind in hetzelfde gebied kiezen
  function kies(R, A, B, min, r) {
    var w = R.w, h = R.h, N = w * h, lab = new Int32Array(N), q = new Int32Array(N), nl = 0;
    function ok(n) { return R.D[n] >= min || R.B[n] >= min; }
    function labelVan(st) {
      nl++; var kop = 0, staart = 0; q[staart++] = st; lab[st] = nl;
      while (kop < staart) {
        var c = q[kop++], ci = c % w, cj = (c - ci) / w;
        for (var dj = -1; dj <= 1; dj++) for (var di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          var ni = ci + di, nj = cj + dj; if (ni < 0 || nj < 0 || ni >= w || nj >= h) continue;
          var n = nj * w + ni; if (lab[n] || !ok(n)) continue;
          if (di && dj && (!ok(cj * w + ni) || !ok(nj * w + ci))) continue;
          lab[n] = nl; q[staart++] = n;
        }
      }
    }
    function kandidaten(P) {
      var m = {};
      for (var j = Math.max(0, P[1] - r); j <= Math.min(h - 1, P[1] + r); j++) for (var i = Math.max(0, P[0] - r); i <= Math.min(w - 1, P[0] + r); i++) {
        var n = j * w + i; if (R.D[n] < min) continue;
        if (!lab[n]) labelVan(n);
        var d = Math.hypot(i - P[0], j - P[1]), L = lab[n];
        if (!m[L] || d < m[L].d) m[L] = { d: d, c: [i, j] };
      }
      return m;
    }
    var mA = kandidaten(A), mB = kandidaten(B), best = null;
    for (var L in mA) if (mB[L]) { var sc = mA[L].d + mB[L].d; if (!best || sc < best.sc) best = { sc: sc, s: mA[L].c, e: mB[L].c }; }
    return best ? [best.s, best.e] : null;
  }

  function astar(R, s, e, min, kx, ky) {
    var w = R.w, h = R.h, N = w * h, g = new Float32Array(N).fill(Infinity), van = new Int32Array(N).fill(-1), dicht = new Uint8Array(N);
    var S = s[1] * w + s[0], E = e[1] * w + e[0], ex = e[0], ey = e[1], H = new Heap();
    var dg = Math.sqrt(kx * kx + ky * ky);
    var di = [1, -1, 0, 0, 1, 1, -1, -1], dj = [0, 0, 1, -1, 1, -1, 1, -1], dl = [kx, kx, ky, ky, dg, dg, dg, dg];
    function heur(i, j) { var a = Math.abs(i - ex) * kx, b = Math.abs(j - ey) * ky; return 0.75 * Math.sqrt(a * a + b * b); }
    g[S] = 0; H.push(S, heur(s[0], s[1]));
    var stappen = 0;
    while (H.n.length) {
      var c = H.pop(); if (dicht[c]) continue; dicht[c] = 1;
      if (c === E) break;
      if (++stappen > 4e6) return null;
      var ci = c % w, cj = (c - ci) / w;
      for (var k = 0; k < 8; k++) {
        var ni = ci + di[k], nj = cj + dj[k];
        if (ni < 0 || nj < 0 || ni >= w || nj >= h) continue;
        var n = nj * w + ni;
        if (dicht[n]) continue;
        var dc = R.D[n], dam = false;
        if (dc < min) { if (R.B[n] >= min) { dc = R.B[n]; dam = true; } else continue; }   // dunne dam/kade: alleen als het niet anders kan
        if (k >= 4 && (Math.max(R.D[cj * w + ni], R.B[cj * w + ni]) < min || Math.max(R.D[nj * w + ci], R.B[nj * w + ci]) < min)) continue; // geen hoek afsnijden
        var f = R.F[n], fac = 1;
        if (dam) fac = 40;
        else if (f & 4) fac = 0.75;          // betonde geul
        else if (f & 3) fac = 0.85;     // vaargeul / gebaggerd
        else if (dc < min + 15) fac = 1.25; // krap onder de kiel
        var ng = g[c] + dl[k] * fac;
        if (ng < g[n]) { g[n] = ng; van[n] = c; H.push(n, ng + heur(ni, nj)); }
      }
    }
    if (van[E] < 0 && S !== E) return null;
    var pad = [], c2 = E; while (c2 !== -1) { pad.push(c2); if (c2 === S) break; c2 = van[c2]; }
    return pad.reverse();
  }

  // zichtlijn: alle cellen op de lijn bevaarbaar
  function zicht(R, a, b, min) {
    var w = R.w, ax = a % w, ay = (a - ax) / w, bx = b % w, by = (b - bx) / w;
    var n = Math.max(Math.abs(bx - ax), Math.abs(by - ay)) * 2;
    for (var k = 1; k < n; k++) {
      var x = Math.round(ax + (bx - ax) * k / n), y = Math.round(ay + (by - ay) * k / n);
      if (R.D[y * w + x] < min) return false;
    }
    return true;
  }
  function trek(R, pad, min) {
    if (pad.length < 3) return pad;
    var uit = [pad[0]], i = 0;
    while (i < pad.length - 1) {
      var j = Math.min(pad.length - 1, i + 400);
      while (j > i + 1 && !zicht(R, pad[i], pad[j], min)) j = Math.max(i + 1, j - Math.max(1, Math.floor((j - i) / 8)));
      uit.push(pad[j]); i = j;
    }
    return uit;
  }

  // route op zee tussen twee punten. Probeert oplopende waterstanden boven LAT.
  window.zeeRoute = function (A, B, boot) {
    return zeeRouteM(A, B, boot, 0.12).then(function (r) {
      if (!r.fout) return r;
      return zeeRouteM(A, B, boot, 0.4).catch(function () { return r; });
    });
  };
  function zeeRouteM(A, B, boot, marge) {
    return index().then(function () {
      var ax = gx(A.lon), ay = gy(A.lat), bx = gx(B.lon), by = gy(B.lat);
      var mx = Math.round(marge / IDX.dx), my = Math.round(marge / IDX.dy);
      var x0 = Math.min(ax, bx) - mx, x1 = Math.max(ax, bx) + mx, y0 = Math.min(ay, by) - my, y1 = Math.max(ay, by) + my;
      return raster(x0, y0, x1, y1).then(function (R) {
        var kx = IDX.dx * 111320 * Math.cos(((A.lat + B.lat) / 2) * Math.PI / 180), ky = IDX.dy * 111320;
        var standen = [0, 0.5, 1, 1.5, 2, 2.5, 3];
        for (var t = 0; t < standen.length; t++) {
          var nodig = boot.diepgang + VEILIG + MARGE - standen[t];
          var min = Math.max(1, Math.ceil((nodig + 5) * 10) + 1);
          var se = kies(R, [ax - x0, ay - y0], [bx - x0, by - y0], min, 40);
          if (!se) continue;
          var s = se[0], e = se[1];
          var pad = astar(R, s, e, min, kx, ky);
          if (!pad) continue;
          var kort = trek(R, pad, min);
          var lijn = [[A.lat, A.lon]].concat(kort.map(function (c) { var i = c % R.w, j = (c - i) / R.w; return [latOf(j + y0), lonOf(i + x0)]; })).concat([[B.lat, B.lon]]);
          // ondiepste punt langs het pad
          var ond = 99, ondP = null, betond = 0, dammen = [];
          pad.forEach(function (c) {
            if (R.D[c] < min && R.B[c] >= min) { var i0 = c % R.w, j0 = (c - i0) / R.w, pt = [latOf(j0 + y0), lonOf(i0 + x0)];
              if (haversine(pt[0], pt[1], A.lat, A.lon) > 1500 && haversine(pt[0], pt[1], B.lat, B.lon) > 1500 && !dammen.some(function (q) { return haversine(q[0], q[1], pt[0], pt[1]) < 500; })) dammen.push(pt); } var d = diepte(Math.max(R.D[c], R.B[c])); if (d < ond) { ond = d; var i = c % R.w, j = (c - i) / R.w; ondP = [latOf(j + y0), lonOf(i + x0)]; } if (R.F[c] & 4) betond++; });
          var afst = 0; for (var q = 1; q < lijn.length; q++) afst += haversine(lijn[q - 1][0], lijn[q - 1][1], lijn[q][0], lijn[q][1]);
          // kritieke punten: waar de kaartdiepte minder is dan diepgang + kielspeling (getij nodig)
          var kritiek = [], padLen = 0, vorige = null, nodigK = boot.diepgang + VEILIG;
          var cum = pad.map(function (c) {
            var i = c % R.w, j = (c - i) / R.w;
            if (vorige) { var di2 = (i - vorige[0]) * kx, dj2 = (j - vorige[1]) * ky; padLen += Math.sqrt(di2 * di2 + dj2 * dj2); }
            vorige = [i, j]; return padLen;
          });
          var schaal = padLen > 0 ? afst / padLen : 1;
          pad.forEach(function (c, k) {
            var d = diepte(Math.max(R.D[c], R.B[c])), tekort = nodigK - d;
            if (tekort <= 0) return;
            var i = c % R.w, j = (c - i) / R.w, s = cum[k] * schaal, laatste = kritiek[kritiek.length - 1];
            if (laatste && s - laatste.s0 < 400) { if (tekort > laatste.tekort) { laatste.tekort = tekort; laatste.diepte = d; laatste.p = [latOf(j + y0), lonOf(i + x0)]; laatste.s = s; } return; }
            kritiek.push({ s0: s, s: s, tekort: tekort, diepte: d, p: [latOf(j + y0), lonOf(i + x0)] });
          });
          return { lijn: lijn, afstand: afst, getij: standen[t], ondiepst: ond, ondiepP: ondP, betond: betond / pad.length, dammen: dammen, kritiek: kritiek };
        }
        return { fout: 'Geen route over water gevonden met voldoende diepte (tot 3 m boven LAT).' };
      });
    });
  }
  window._zeeIntern = { kies: kies, raster: raster, astar: astar, vrij: vrij, gx: function (l) { return gx(l); }, gy: function (l) { return gy(l); }, index: index };
})();
