// VaarKaart — routeplanner op zee, Wadden en IJsselmeer over een dieptegrid uit de zeekaart-ENC (route/zee/*.png)
(function () {
  'use strict';
  var IDX = null, tegels = {}, idxLaden = null;
  var MARGE = 0.0;     // m extra onder de kiel bovenop VEILIG
  var VEILIG = 0.3;    // m kielspeling
  var MAXCEL = 6e6;

  var BOEIEN = null, boeienLaden = null, VOORKEUR = [];
  // Aanbevolen vaarwater voor jachten: de route volgt deze boeienreeks liever dan het hoofdvaarwater van de beroepsvaart.
  // Westerschelde: "onderlangs" door het Vaarwater langs Hoofdplaat (VH-boeien) tussen Breskens en Terneuzen.
  var AANBEVOLEN = [
    { serie: 'VH', bb: [51.35, 3.50, 51.45, 3.75], naam: 'Vaarwater langs Hoofdplaat' }
  ];
  // Hoofdvaarwater van de beroepsvaart dat jachten liever alleen kruisen: daar telt diep water (> 10 m) zwaarder
  var MIJD_DIEP = [];
  // vaste aanbevolen lijnen (lat, lon), bijv. de oversteek van de hoofdgeul: kort en haaks
  var AANBEVOLEN_LIJN = [
    { naam: 'Oversteek Vlissingen – Vaarwater langs Hoofdplaat (ingang bij VH 2)', p: [[51.4385, 3.6005], [51.4220, 3.5820], [51.4069, 3.5640]] }
  ];
  // Betonde wadgeulen die de route precies volgt: lijn ~55 m aan de vaarwaterkant van de rode (even) tonnen, in volgorde van
  // nummer. De tonnen komen uit het dagelijkse boeienbestand, dus de lijn schuift mee als Rijkswaterstaat ze verlegt.
  var WADGEUL = [
    { serie: 'O', naam: 'Oosterom', bb: [53.33, 5.23, 53.43, 5.60], aanloop: ['SG 31', 'SG 33'] },
    { serie: 'BB', naam: 'Blauwe Balg', bb: [53.40, 5.58, 53.43, 5.62] },
    { serie: 'MG', naam: 'Molengat', bb: [53.40, 5.66, 53.44, 5.77] },
    { serie: 'VH', naam: 'Vaarwater van de Zwarte Haan', bb: [53.33, 5.57, 53.395, 5.705] },
    { serie: 'AD', naam: 'Vaarwater langs de Afsluitdijk', bb: [52.94, 5.04, 53.05, 5.25] },
    { serie: 'R', naam: 'Reegeul Ameland', bb: [53.428, 5.762, 53.436, 5.778], af: 35, altijd: true, plaat: [[53.4283, 5.7672, 53.4345, 5.7830], [53.4298, 5.7600, 53.4345, 5.7672]], uitloop: ['R 11', 'R 13', 'R 15', 'R 17', 'R 19', 'R 21'] }
  ], GEULLIJN = [];
  function geulLijn(g, B) {
    var t = {}, groen = [], af = g.af || 55, afG = Math.min(45, af);
    B.forEach(function (b) {
      if (b[0] < g.bb[0] || b[1] < g.bb[1] || b[0] > g.bb[2] || b[1] > g.bb[3]) return;
      String(b[2] || '').split('-').forEach(function (d) {
        var m = d.trim().match(/^([A-Z]+)\s*(\d+)\s*([A-Z]?)$/);
        if (!m || m[1] !== g.serie) return;
        if (+m[2] % 2 === 0) t[('000' + m[2]).slice(-3) + m[3]] = [b[0], b[1]];
        else if (g.uitloop && g.uitloop.indexOf(b[2]) >= 0) return;
        else if (b[4] === '4' || /-/.test(b[2])) groen.push([b[0], b[1]]);
      });
    });
    var L = Object.keys(t).sort().map(function (k) { return t[k]; });
    var K = 111320 * Math.cos(g.bb[0] * Math.PI / 180);
    var P = L.map(function (b, i) {
      var a = L[Math.max(0, i - 1)], c = L[Math.min(L.length - 1, i + 1)];
      var ux = (c[1] - a[1]) * K, uy = (c[0] - a[0]) * 111320, l = Math.hypot(ux, uy) || 1;
      return [b[0] - ux / l * af / 111320, b[1] + uy / l * af / K];
    });
    // groene (oneven) tonnen moeten aan de andere kant liggen: anders een punt 45 m aan de vaarwaterkant invoegen
    groen.forEach(function (q) {
      var best = 1e9, bi = -1, bt = 0, bz = 0, ex = 0, ey = 0;
      for (var i = 0; i < P.length - 1; i++) {
        var vx = (P[i + 1][1] - P[i][1]) * K, vy = (P[i + 1][0] - P[i][0]) * 111320, wx = (q[1] - P[i][1]) * K, wy = (q[0] - P[i][0]) * 111320;
        var l2 = vx * vx + vy * vy || 1, t0 = (vx * wx + vy * wy) / l2, t = Math.max(i ? 0 : -1e9, Math.min(1, t0)), e = Math.hypot(wx - t * vx, wy - t * vy);
        if (e < best) { best = e; bi = i; bt = t; bz = vx * wy - vy * wx; ex = vx / Math.sqrt(l2); ey = vy / Math.sqrt(l2); }
      }
      if (bi < 0 || best > (bi === 0 && bt < -0.05 ? 700 : 200)) return;
      var n = [q[0] + ex * afG / 111320, q[1] - ey * afG / K];
      if (bi === 0 && bt < -0.05) { P.unshift(n); return; }          // groene ton vóór de eerste rode: lijn verlengen
      if (bz < 0 && best >= 20) return;
      if (bt < 0.05) P[bi] = n; else if (bt > 0.95) P[bi + 1] = n; else P.splice(bi + 1, 0, n);
    });
    // groene tonnen van de uitloop (havengeul) erachter
    if (g.uitloop) {
      var U = [P[P.length - 1]].concat(g.uitloop.map(function (n) { return B.filter(function (b) { return b[2] === n && b[0] > g.bb[0] && b[1] > g.bb[1] && b[0] < g.bb[2] && b[1] < g.bb[3]; })[0]; }).filter(Boolean).map(function (b) { return [b[0], b[1]]; }));
      for (var u = 1; u < U.length; u++) {
        var va = U[Math.max(1, u - 1)], vb = U[Math.min(U.length - 1, u + 1)], wx2 = (vb[1] - va[1]) * K, wy2 = (vb[0] - va[0]) * 111320, wl = Math.hypot(wx2, wy2) || 1;
        P.push([U[u][0] + wx2 / wl * 25 / 111320, U[u][1] - wy2 / wl * 25 / K]);
      }
    }
    // groene tonnen van de aanloop (havenmond) ervoor
    if (g.aanloop) {
      var V = g.aanloop.map(function (n) { return B.filter(function (b) { return b[2] === n; })[0]; }).filter(Boolean).map(function (b) { return [b[0], b[1]]; });
      V.push(P[0]);
      P = V.slice(0, -1).map(function (b, i) {
        var c = V[i + 1], ux = (c[1] - b[1]) * K, uy = (c[0] - b[0]) * 111320, l = Math.hypot(ux, uy) || 1;
        return [b[0] + ux / l * 45 / 111320, b[1] - uy / l * 45 / K];
      }).concat(P);
    }
    return P;
  }
  // BRTN (basisrecreatietoervaartnet, Rijkswaterstaat): de route volgt deze vaarwegen liever
  var BRTN = null, brtnLaden = null;
  function brtn() {
    if (BRTN) return Promise.resolve(BRTN);
    if (!brtnLaden) brtnLaden = fetch('data/brtn.json?m=' + new Date().toISOString().slice(0, 7)).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        BRTN = (d && d.v || []).map(function (x) { var c = x[2], p = []; for (var i = 0; i < c.length; i += 2) p.push([c[i + 1], c[i]]); p.naam = x[1]; return p; });
        return BRTN;
      }).catch(function () { BRTN = []; return BRTN; });
    return brtnLaden;
  }
  function boeien() {
    if (BOEIEN) return Promise.resolve(BOEIEN);
    if (!boeienLaden) boeienLaden = fetch('data/betonning.json?d=' + new Date().toISOString().slice(0, 10)).then(function (r) { return r.ok ? r.json() : { boeien: [] }; })
      .then(function (d) {   // alleen effen rode en groene lateraalboeien/-bakens
        BOEIEN = d.boeien.filter(function (b) { return b[4] === '3' || b[4] === '4'; }).map(function (b) { return [b[0], b[1], b[4] === '3' ? 'R' : 'G']; });
        // aanbevolen routes voor de recreatievaart: lijn door de boeien van die serie (west naar oost)
        VOORKEUR = AANBEVOLEN.map(function (a) {
          var p = d.boeien.filter(function (b) { return b[2] && b[2].split(' ')[0] === a.serie && b[0] > a.bb[0] && b[1] > a.bb[1] && b[0] < a.bb[2] && b[1] < a.bb[3]; })
            .map(function (b) { return [b[0], b[1]]; }).sort(function (x, y) { return x[1] - y[1]; });
          return p;
        }).filter(function (p) { return p.length > 1; }).concat(AANBEVOLEN_LIJN.map(function (a) { return a.p; }));
        GEULLIJN = WADGEUL.map(function (g) { var l = geulLijn(g, d.boeien); l.altijd = g.altijd; l.plaat = g.plaat; return l; }).filter(function (p) { return p.length > 1; });
        return BOEIEN;
      }).catch(function () { BOEIEN = []; return BOEIEN; });
    return boeienLaden;
  }

  // Stuurboord houden langs de echte boeien: blijf ~70 m binnen de boeienlijn aan stuurboord
  // (rood of groen, afhankelijk van de vaarrichting; aan bakboord moet de andere kleur liggen).
  function langsBoeien(R, P, min, kx, ky, x0, y0, B) {
    if (P.length < 2 || !B.length) return P;
    // verdelen in stukken van hooguit ~700 m
    var Q = [P[0]];
    for (var k = 1; k < P.length; k++) {
      var a = P[k - 1], b = P[k], L = Math.hypot((b[0] - a[0]) * kx, (b[1] - a[1]) * ky), n = Math.max(1, Math.ceil(L / 700));
      for (var m = 1; m <= n; m++) Q.push([a[0] + (b[0] - a[0]) * m / n, a[1] + (b[1] - a[1]) * m / n]);
    }
    // boeien in celcoördinaten binnen het raster
    var bc = [];
    B.forEach(function (b) {
      var x = (b[1] - IDX.lon0) / IDX.dx - x0, y = (IDX.lat1 - b[0]) / IDX.dy - y0;
      if (x > -20 && y > -20 && x < R.w + 20 && y < R.h + 20) bc.push([x, y, b[2]]);
    });
    if (!bc.length) return P;
    var BINNEN = 70, ZOEK = 700;
    var schuif = [];   // per stuk: verschuiving in meters naar stuurboord
    for (var i = 0; i < Q.length - 1; i++) {
      var a = Q[i], b = Q[i + 1];
      var ux = (b[0] - a[0]) * kx, uy = (a[1] - b[1]) * ky, L = Math.hypot(ux, uy);   // oost, noord
      if (L < 20) { schuif.push(null); continue; }
      ux /= L; uy /= L;
      var rx = uy, ry = -ux;                       // stuurboord (oost, noord)
      var mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      var rechts = [], links = [];
      bc.forEach(function (q) {
        var ex = (q[0] - mx) * kx, ny = (my - q[1]) * ky;
        var t = ex * ux + ny * uy, sd = ex * rx + ny * ry;
        if (Math.abs(t) > L / 2 + 400 || Math.abs(sd) > ZOEK) return;
        (sd > 0 ? rechts : links).push([sd, q[2], Math.abs(t)]);
      });
      if (!rechts.length) { schuif.push(null); continue; }
      rechts.sort(function (p, q) { return p[0] - q[0]; }); links.sort(function (p, q) { return q[0] - p[0]; });
      var kl = rechts[0][1];                        // kleur van de dichtstbijzijnde boei aan stuurboord
      var sR = Math.min.apply(null, rechts.filter(function (p) { return p[1] === kl; }).map(function (p) { return p[0]; }));
      var lk = links.filter(function (p) { return p[1] !== kl; });
      if (links.length && links[0][1] === kl && (!lk.length || lk[0][0] < links[0][0])) { schuif.push(null); continue; }   // zelfde kleur aan beide kanten: geen geul
      var sL = lk.length ? lk[0][0] : -Infinity;
      var doel = sR - BINNEN;
      if (sL > -Infinity) doel = Math.max(doel, Math.min(sL + BINNEN, (sL + sR) / 2));
      schuif.push({ s: doel, cx: rx / kx, cy: -ry / ky });
    }
    function verschuif(k) {   // punt k: gemiddelde van de aangrenzende stukken
      if (k === 0 || k === Q.length - 1) return Q[k];
      var A = schuif[k - 1], C = schuif[k], sx = 0, sy = 0, n = 0;
      [A, C].forEach(function (q) { if (q) { sx += q.cx * q.s; sy += q.cy * q.s; n++; } });
      return n ? [Q[k][0] + sx / n, Q[k][1] + sy / n] : Q[k];
    }
    var U = Q.map(function (q, k) { return verschuif(k); });
    // waar het verschoven stuk niet bevaarbaar is: terug naar het oorspronkelijke punt
    for (var z = 0; z < 3; z++) {
      for (var k2 = 1; k2 < U.length - 1; k2++) {
        if (!zichtF(R, U[k2 - 1][0], U[k2 - 1][1], U[k2][0], U[k2][1], min) || !zichtF(R, U[k2][0], U[k2][1], U[k2 + 1][0], U[k2 + 1][1], min))
          U[k2] = [(U[k2][0] + Q[k2][0]) / 2, (U[k2][1] + Q[k2][1]) / 2];
      }
    }
    for (var k3 = 1; k3 < U.length - 1; k3++) {
      if (!zichtF(R, U[k3 - 1][0], U[k3 - 1][1], U[k3][0], U[k3][1], min)) U[k3] = Q[k3];
    }
    // overbodige tussenpunten weg (vrijwel rechte lijn)
    var V = [U[0]];
    for (var k4 = 1; k4 < U.length - 1; k4++) {
      var p0 = V[V.length - 1], p1 = U[k4], p2 = U[k4 + 1];
      var ax2 = (p1[0] - p0[0]) * kx, ay2 = (p1[1] - p0[1]) * ky, bx2 = (p2[0] - p0[0]) * kx, by2 = (p2[1] - p0[1]) * ky;
      var lb = Math.hypot(bx2, by2), afw = lb ? Math.abs(ax2 * by2 - ay2 * bx2) / lb : 0;
      if (afw > 15 || !zichtF(R, p0[0], p0[1], p2[0], p2[1], min)) V.push(p1);
    }
    V.push(U[U.length - 1]);
    return V;
  }

  function index() {
    if (IDX) return Promise.resolve(IDX);
    if (!idxLaden) idxLaden = fetch('route/zee/index.json?v=5').then(function (r) { if (!r.ok) throw new Error('dieptegrid ' + r.status); return r.json(); })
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
      img.src = 'route/zee/' + key + '.png?v=5';
    });
    return tegels[key];
  }
  function gx(lon) { return Math.floor((lon - IDX.lon0) / IDX.dx); }
  function gy(lat) { return Math.floor((IDX.lat1 - lat) / IDX.dy); }
  function lonOf(x) { return IDX.lon0 + (x + 0.5) * IDX.dx; }
  function latOf(y) { return IDX.lat1 - (y + 0.5) * IDX.dy; }
  function diepte(code) { return (code - 1) / 10 - 5; }

  // raster voor een gebied laden: {x0,y0,w,h,D,F}
  // Afsluitdijk: op deze lijnen is geen doorvaart, ook al lopen de havens of spuikommen in het raster in elkaar over.
  // Alleen de Stevinsluis (Den Oever) en de Lorentzsluizen (Kornwerderzand) blijven open.
  var DICHT = [
    // Breezanddijk: Waddenhaven en IJsselmeerhaven liggen rug aan rug, zonder sluis
    [[53.0140, 5.1935], [53.0165, 5.1985], [53.0183, 5.2022], [53.0195, 5.2046], [53.0212, 5.2085], [53.0235, 5.2130], [53.0262, 5.2175]],
    // Den Oever: uitwateringssluizen en de dam tussen spuikom en Stevinsluis
    [[52.9384, 5.0500], [52.9373, 5.0478], [52.9364, 5.0460], [52.9354, 5.0441], [52.9345, 5.0446], [52.9331, 5.0458], [52.9318, 5.0482], [52.9306, 5.0493]],
    // Den Oever: het land ten westen van de Stevinsluis
    [[52.9336, 5.0370], [52.9325, 5.0415], [52.9312, 5.0438], [52.9300, 5.0453], [52.9285, 5.0465]],
    // Kornwerderzand: uitwateringssluizen en de dam tussen spuikom en Lorentzsluizen
    [[53.0727, 5.3235], [53.0733, 5.3300], [53.0741, 5.3322], [53.0720, 5.3332], [53.0699, 5.3342], [53.0680, 5.3350], [53.0662, 5.3356]]
  ];
  // hartlijn van de Afsluitdijk: punten aan weerszijden horen niet bij elkaar
  var DIJK = [[52.9345, 5.0418], [52.9487, 5.0700], [52.9943, 5.1570], [53.0140, 5.1935], [53.0262, 5.2175], [53.0333, 5.2306], [53.0465, 5.2567], [53.0606, 5.2828], [53.0702, 5.3089], [53.0725, 5.3220], [53.0741, 5.3349], [53.0752, 5.3430], [53.0790, 5.3600]];
  function overDijk(a, b) {
    var z = function (p, q, r) { return (q[1] - p[1]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[1] - p[1]); };
    for (var i = 0; i < DIJK.length - 1; i++) {
      var c = DIJK[i], d = DIJK[i + 1];
      if (z(a, b, c) * z(a, b, d) < 0 && z(c, d, a) * z(c, d, b) < 0) return true;
    }
    return false;
  }
  window.vrOverDijk = overDijk;
  // vaarlijn door buitenhaven, bruggen en kolk van de schutsluizen in de Afsluitdijk (hartlijn uit het vaarwegennet)
  var SLUISLIJN = [
    [[52.9406, 5.0408], [52.9390, 5.0387], [52.9373, 5.0379], [52.9355, 5.0405], [52.9345, 5.0418], [52.9331, 5.0434], [52.9320, 5.0452], [52.9314, 5.0461], [52.9303, 5.0475], [52.9275, 5.0504], [52.9259, 5.0505]],
    [[53.0836, 5.3361], [53.0796, 5.3348], [53.0780, 5.3335], [53.0754, 5.3344], [53.0741, 5.3349], [53.0699, 5.3367], [53.0683, 5.3373], [53.0660, 5.3382], [53.0650, 5.3389], [53.0643, 5.3402], [53.0640, 5.3429]]
  ];
  // schutsluizen in de Afsluitdijk: een schutting telt bij het vergelijken van routes als 8 km omvaren (wachten, schutten, brug)
  var SCHUT = [[52.9314, 5.0461, 'Stevinsluis (Den Oever)'], [53.0692, 5.3370, 'Lorentzsluizen (Kornwerderzand)'], [51.6185, 3.6850, 'Roompotsluis'],
    [51.5440, 3.8640, 'Zandkreeksluis'], [51.6670, 4.0948, 'Grevelingensluis (Bruinisse)'], [51.6650, 4.1602, 'Krammerjachtensluis'], [51.4558, 4.0106, 'Sluis Hansweert'],
    [51.5102, 4.1738, 'Bergsediepsluis'], [51.4429, 3.5950, 'Sluis Vlissingen'], [51.5420, 3.6673, 'Sluis Veere'], [51.8239, 4.0390, 'Goereesesluis (Stellendam)'], [51.6940, 4.4010, 'Volkeraksluizen'], [52.8786, 5.3628, 'Johan Frisosluis (Stavoren)']];
  window.vrSchut = SCHUT;
  function schuttingen(lijn, namen) {
    var n = 0, vorig = {};
    for (var i = 1; i < lijn.length; i++) SCHUT.forEach(function (s, si) {
      var K = 67000, vx = (lijn[i][1] - lijn[i - 1][1]) * K, vy = (lijn[i][0] - lijn[i - 1][0]) * 111320, wx = (s[1] - lijn[i - 1][1]) * K, wy = (s[0] - lijn[i - 1][0]) * 111320;
      var t = (vx * wx + vy * wy) / (vx * vx + vy * vy || 1);
      if (t >= 0 && t < 1 && Math.hypot(wx - t * vx, wy - t * vy) < 120) { if (vorig[si] == null || i - vorig[si] > 4) { n++; if (namen) namen.push(s[2]); } vorig[si] = i; }   // aansluitende lijnstukjes in dezelfde kolk tellen als één
    });
    return n;
  }
  // Sluizen en smalle kanalen in Zeeland die in het raster (cellen van ~55 m) dicht zitten: hartlijn door de kolk, van water tot water
  var OPEN = [
    [[51.6171, 3.6508], [51.6212, 3.6730], [51.6192, 3.6800], [51.6183, 3.6818], [51.6185, 3.6852], [51.6188, 3.6880]],                       // Roompotsluis
    [[51.5438, 3.8560], [51.5439, 3.8628], [51.5441, 3.8652], [51.5442, 3.8705]],                       // Zandkreeksluis
    [[51.6685, 4.0905], [51.6674, 4.0940], [51.6665, 4.0956], [51.6653, 4.0980], [51.6645, 4.1004]],    // Grevelingensluis
    [[51.6652, 4.1575], [51.6649, 4.1591], [51.6650, 4.1614], [51.6653, 4.1640], [51.6656, 4.1668]],    // Krammerjachtensluis
    [[51.4528, 4.0114], [51.4545, 4.0110], [51.4570, 4.0101], [51.4580, 4.0095]],                       // Hansweert, oostsluis
    [[51.5108, 4.1705], [51.5103, 4.1734], [51.5100, 4.1745], [51.5097, 4.1762]],                       // Bergsediepsluis
    [[51.6300, 3.8905], [51.6373, 3.9020], [51.6418, 3.9092], [51.6433, 3.9132], [51.6457, 3.9164]]     // havenkanaal Zierikzee
  ], OPEN_BRTN = /^(Kanaal door Walcheren|Haven van Goes)$/;      // hele hartlijn uit het vaarwegennet van Rijkswaterstaat
  function openLijnen() {
    if (!openLijnen.l || openLijnen.n !== (BRTN ? BRTN.length : 0)) {
      openLijnen.n = BRTN ? BRTN.length : 0;
      openLijnen.l = OPEN.concat((BRTN || []).filter(function (b) { return OPEN_BRTN.test(b.naam || ''); }));
    }
    return openLijnen.l;
  }
  function sluisOpen(x0, y0, w, h, D, F, Bd) {
    var vol = 81;   // 3 m diep (code: (diepte + 5) * 10 + 1)
    openLijnen().forEach(function (L) {
      for (var i = 0; i < L.length - 1; i++) {
        var ax = (L[i][1] - IDX.lon0) / IDX.dx - x0, ay = (IDX.lat1 - L[i][0]) / IDX.dy - y0;
        var bx = (L[i + 1][1] - IDX.lon0) / IDX.dx - x0, by = (IDX.lat1 - L[i + 1][0]) / IDX.dy - y0;
        if (Math.max(ax, bx) < -2 || Math.max(ay, by) < -2 || Math.min(ax, bx) > w + 2 || Math.min(ay, by) > h + 2) continue;
        var n = Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay)) * 2) + 1;
        for (var k = 0; k <= n; k++) {
          var x = Math.floor(ax + (bx - ax) * k / n), y = Math.floor(ay + (by - ay) * k / n);
          [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
            var i2 = x + d[0], j2 = y + d[1];
            if (i2 < 0 || j2 < 0 || i2 >= w || j2 >= h) return;
            var c = j2 * w + i2; if (D[c] < vol) { D[c] = vol; F[c] |= 16; Bd[c] = 0; }
          });
        }
      }
    });
  }
  function dijkDicht(x0, y0, w, h, D, F, Bd) {
    DICHT.forEach(function (L) {
      for (var i = 0; i < L.length - 1; i++) {
        var ax = (L[i][1] - IDX.lon0) / IDX.dx - x0, ay = (IDX.lat1 - L[i][0]) / IDX.dy - y0;
        var bx = (L[i + 1][1] - IDX.lon0) / IDX.dx - x0, by = (IDX.lat1 - L[i + 1][0]) / IDX.dy - y0;
        var n = Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay)) * 2) + 1;
        for (var k = 0; k <= n; k++) {
          var x = Math.floor(ax + (bx - ax) * k / n), y = Math.floor(ay + (by - ay) * k / n);
          [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
            var i2 = x + d[0], j2 = y + d[1];
            if (i2 < 0 || j2 < 0 || i2 >= w || j2 >= h) return;
            var c = j2 * w + i2; D[c] = 0; F[c] = 0; Bd[c] = 0;
          });
        }
      }
    });
  }
  // gestremde sluizen en bruggen waar de planner omheen moet (gezet door route.js): ruim 100 m rondom geen water
  function stremDicht(x0, y0, w, h, D, F, Bd) {
    (window.vrZeeDicht || []).forEach(function (p) {
      var cx = gx(p[1]) - x0, cy = gy(p[0]) - y0;
      for (var j = Math.max(0, cy - 2); j <= Math.min(h - 1, cy + 2); j++) for (var i = Math.max(0, cx - 2); i <= Math.min(w - 1, cx + 2); i++) { var c = j * w + i; D[c] = 0; F[c] = 0; Bd[c] = 0; }
    });
  }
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
      dijkDicht(x0, y0, w, h, D, F, Bd);
      sluisOpen(x0, y0, w, h, D, F, Bd);
      stremDicht(x0, y0, w, h, D, F, Bd);
      return { x0: x0, y0: y0, w: w, h: h, D: D, F: F, B: Bd };
    });
  }

  // waarde op één punt (laadt de tegel)
  window.zeeDiepte = function (lat, lon) {
    return Promise.all([index(), brtn()]).then(function () {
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
    var w = R.w, h = R.h, N = w * h, lab = new Int32Array(N), q = new Int32Array(N), nl = 0, maat = [0];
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
      maat[nl] = staart;
    }
    function plek(p) { return [IDX.lat1 - (p[1] + R.y0 + 0.5) * IDX.dy, IDX.lon0 + (p[0] + R.x0 + 0.5) * IDX.dx]; }
    function kandidaten(P) {
      var m = {};
      for (var j = Math.max(0, P[1] - r); j <= Math.min(h - 1, P[1] + r); j++) for (var i = Math.max(0, P[0] - r); i <= Math.min(w - 1, P[0] + r); i++) {
        var n = j * w + i; if (R.D[n] < min) continue;
        if (overDijk(plek(P), plek([i, j]))) continue;
        if (!lab[n]) labelVan(n);
        var d = Math.hypot(i - P[0], j - P[1]), L = lab[n];
        if (!m[L] || d < m[L].d) m[L] = { d: d, c: [i, j] };
      }
      // ligt er groot water vlakbij, dan niet naar ander water springen (over een dam of dijk heen)
      var dg = Infinity;
      for (var a in m) if (maat[a] >= 3000 && m[a].d < dg) dg = m[a].d;
      for (var b in m) if (m[b].d > dg + 8) delete m[b];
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
    var hf = R.V ? 0.05 : 0.55;   // nooit meer schatten dan de goedkoopste cel kost, anders worden omwegen via aanbevolen vaarwater niet gevonden
    function heur(i, j) { var a = Math.abs(i - ex) * kx, b = Math.abs(j - ey) * ky; return hf * Math.sqrt(a * a + b * b); }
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
        else if (f & 16) fac = 3;            // ingetekende sluis-/havendoorgang: alleen als het moet, niet als binnendoorweg door een stad
        else if (R.V && R.V[n] === 2) fac = 0.05;   // aanbevolen vaarwater voor jachten (bijv. onderlangs langs Hoofdplaat)
        else if (R.V && R.V[n] === 6) fac = 10;     // plaat naast de havengeul
        else if (R.V && R.V[n] === 5) fac = 0.05;   // smalle havengeul over het wad: altijd volgen
        else if (R.V && R.V[n] === 4) fac = R.GF || 0.35;    // betonde wadgeul
        else if (R.V && R.V[n] === 1) fac = 0.45;   // BRTN-vaarweg (basisrecreatietoervaartnet)
        else if (R.V && R.V[n] === 3) fac = 2;      // hoofdvaarwater beroepsvaart: liever alleen kruisen  // aanbevolen vaarwater voor jachten (bijv. onderlangs langs Hoofdplaat)
        else if (f & 32) fac = 0.55;         // binnen de betonning (tussen rode en groene boeien)
        else if (f & 4) fac = 0.8;           // nabij boei/baken
        else if (f & 3) fac = 0.85;     // vaargeul / gebaggerd
        else if (dc < min + 15) fac = 1.25; // krap onder de kiel
        if (R.MIN0 && R.GF !== 0.6 && dc < R.MIN0 && !dam && !(R.V && (R.V[n] === 4 || R.V[n] === 5))) fac *= 2;   // hier is getij nodig: liever de diepere geul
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
    var n = Math.max(Math.abs(bx - ax), Math.abs(by - ay)) * 2, geul = (R.F[a] & 32) && (R.F[b] & 32), buiten = 0;
    var pas = (R.F[a] & 16) && (R.F[b] & 16), doorgang = 0;
    for (var k = 1; k < n; k++) {
      var x = Math.round(ax + (bx - ax) * k / n), y = Math.round(ay + (by - ay) * k / n);
      if (R.D[y * w + x] < min) return false;
      if (!pas && (R.F[y * w + x] & 16) && ++doorgang > 2) return false;   // niet via een doorgang afsnijden
      if (geul && !(R.F[y * w + x] & 32) && ++buiten > Math.max(2, n * 0.05)) return false;   // niet buiten de boeien afsnijden
    }
    return true;
  }
  // zichtlijn met kommagetallen (celcoördinaten)
  function zichtF(R, x1, y1, x2, y2, min) {
    var n = Math.ceil(Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1)) * 2) + 1, slecht = 0, buiten = 0;
    function g(x, y) { x = Math.floor(x); y = Math.floor(y); return x >= 0 && y >= 0 && x < R.w && y < R.h && (R.F[y * R.w + x] & 32); }
    var geul = g(x1, y1) && g(x2, y2);
    function p16(x, y) { x = Math.floor(x); y = Math.floor(y); return x >= 0 && y >= 0 && x < R.w && y < R.h && (R.F[y * R.w + x] & 16); }
    var pas = p16(x1, y1) && p16(x2, y2), doorgang = 0;
    for (var k = 0; k <= n; k++) {
      var x = Math.floor(x1 + (x2 - x1) * k / n), y = Math.floor(y1 + (y2 - y1) * k / n);
      if (x < 0 || y < 0 || x >= R.w || y >= R.h) return false;
      if (R.D[y * R.w + x] < min && R.B[y * R.w + x] < min) { if (++slecht > 1) return false; }   // één hoekje mag (afronding)
      if (!pas && (R.F[y * R.w + x] & 16) && ++doorgang > 2) return false;
      if (geul && !(R.F[y * R.w + x] & 32) && ++buiten > Math.max(2, n * 0.05)) return false;
    }
    return true;
  }
  // rode en groene boeien in celcoördinaten van dit raster
  function boeiCellen(R, x0, y0, B) {
    var bc = [];
    (B || []).forEach(function (b) {
      var x = (b[1] - IDX.lon0) / IDX.dx - x0, y = (IDX.lat1 - b[0]) / IDX.dy - y0;
      if (x > -5 && y > -5 && x < R.w + 5 && y < R.h + 5) bc.push([x, y]);
    });
    return bc;
  }
  var BOEI_DICHT = 45, BOEI_AFSTAND = 70;
  // kleinste afstand (m) van een boei tot het lijnstuk a-c
  function boeiAfstand(bc, a, c, kx, ky) {
    var vx = (c[0] - a[0]) * kx, vy = (c[1] - a[1]) * ky, L2 = vx * vx + vy * vy, min = Infinity;
    bc.forEach(function (q) {
      var wx = (q[0] - a[0]) * kx, wy = (q[1] - a[1]) * ky, t = L2 ? Math.max(0, Math.min(1, (wx * vx + wy * vy) / L2)) : 0;
      var d = Math.hypot(vx * t - wx, vy * t - wy); if (d < min) min = d;
    });
    return min;
  }
  // niet over of vlak langs een boei: komt de lijn binnen 45 m van een rode of groene boei (vaak waar de route
  // in een bocht van de geul de hoek afsnijdt), dan het dichtstbijzijnde knikpunt (of een nieuw punt) 70 m van de boei leggen
  function wegVanBoeien(R, P, min, kx, ky, bc) {
    if (P.length < 3 || !bc.length) return P;
    var Q = P.slice();
    function past(i, p, q, oud) {   // p als punt i: bevaarbaar, ver genoeg van boei q, en geen andere boei dichterbij dan eerst
      var a = Q[i - 1], c = Q[i + 1];
      if (!zichtGeul(R, a[0], a[1], p[0], p[1], min) || !zichtGeul(R, p[0], p[1], c[0], c[1], min)) return false;
      return bc.every(function (b) {
        var d = Math.min(boeiAfstand([b], a, p, kx, ky), boeiAfstand([b], p, c, kx, ky));
        if (b === q) return d >= BOEI_DICHT - 5;
        return d >= BOEI_DICHT - 5 || d >= oud(b) - 1;
      });
    }
    for (var ronde = 0; ronde < 8; ronde++) {
      var veranderd = false;
      for (var i = 0; i < Q.length - 1; i++) {
        var a = Q[i], c = Q[i + 1], vx = (c[0] - a[0]) * kx, vy = (c[1] - a[1]) * ky, L2 = vx * vx + vy * vy;
        if (L2 < 1) continue;
        var best = null;
        bc.forEach(function (q) {
          var wx = (q[0] - a[0]) * kx, wy = (q[1] - a[1]) * ky, t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / L2));
          var px = vx * t - wx, py = vy * t - wy, d = Math.hypot(px, py);
          if (d < BOEI_DICHT && (!best || d < best.d)) best = { q: q, t: t, d: d, px: px, py: py };
        });
        if (!best) continue;
        var nl = Math.hypot(best.px, best.py), nx, ny;
        if (nl < 1) { nx = -vy; ny = vx; nl = Math.hypot(nx, ny); nx /= nl; ny /= nl; } else { nx = best.px / nl; ny = best.py / nl; }
        var gelukt = false;
        // eerst het dichtstbijzijnde knikpunt verschuiven (geen extra knik), anders een punt invoegen
        var k = best.t < 0.5 ? i : i + 1;
        var oudK = function (b) { var d = boeiAfstand([b], Q[i], Q[i + 1], kx, ky);
          if (k === i && i > 0) d = Math.min(d, boeiAfstand([b], Q[i - 1], Q[i], kx, ky));
          if (k === i + 1 && i + 2 < Q.length) d = Math.min(d, boeiAfstand([b], Q[i + 1], Q[i + 2], kx, ky));
          return d; };
        var oudS = function (b) { return boeiAfstand([b], Q[i], Q[i + 2] || Q[i + 1], kx, ky); };
        if (k > 0 && k < Q.length - 1) {
          [70, 55].forEach(function (af) { [1, -1].forEach(function (s) {
            if (gelukt) return;
            var p = [best.q[0] + s * nx * af / kx, best.q[1] + s * ny * af / ky];
            if (past(k, p, best.q, oudK)) { Q[k] = p; gelukt = true; }
          }); });
        }
        if (!gelukt && best.t > 0.02 && best.t < 0.98) {
          Q.splice(i + 1, 0, null);
          [70, 55].forEach(function (af) { [1, -1].forEach(function (s) {
            if (gelukt) return;
            var p = [best.q[0] + s * nx * af / kx, best.q[1] + s * ny * af / ky];
            if (past(i + 1, p, best.q, oudS)) { Q[i + 1] = p; gelukt = true; }
          }); });
          if (!gelukt) Q.splice(i + 1, 1);
        }
        if (gelukt) veranderd = true;
      }
      if (!veranderd) break;
    }
    return Q;
  }
  // scherpe knikken en heen-en-terug-haakjes weghalen (ontstaan bij het rechts houden en langs de boeien),
  // alleen waar de rechte lijn zonder dat punt bevaarbaar is
  function knikkenWeg(R, P, min, kx, ky, bc) {
    bc = bc || [];
    function vrijB(p, q) { return !bc.length || boeiAfstand(bc, p, q, kx, ky) >= BOEI_DICHT - 5; }
    function hoek(a, b, c) {
      var ux = (b[0] - a[0]) * kx, uy = (b[1] - a[1]) * ky, vx = (c[0] - b[0]) * kx, vy = (c[1] - b[1]) * ky;
      var lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
      if (!lu || !lv) return 180;
      return Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / (lu * lv)))) * 180 / Math.PI;
    }
    var Q = P.slice(), weg = true;
    for (var ronde = 0; ronde < 6 && weg; ronde++) {
      weg = false;
      for (var i = 1; i < Q.length - 1; i++) {
        var h1 = hoek(Q[i - 1], Q[i], Q[i + 1]);
        if (h1 < 65) continue;
        if (zichtF(R, Q[i - 1][0], Q[i - 1][1], Q[i + 1][0], Q[i + 1][1], min) && vrijB(Q[i - 1], Q[i + 1])) { Q.splice(i, 1); i--; weg = true; continue; }
        // twee knikken achter elkaar (een blokje om): allebei weg als dat kan
        if (i < Q.length - 2 && hoek(Q[i], Q[i + 1], Q[i + 2]) >= 65 && zichtF(R, Q[i - 1][0], Q[i - 1][1], Q[i + 2][0], Q[i + 2][1], min) && vrijB(Q[i - 1], Q[i + 2])) { Q.splice(i, 2); i--; weg = true; }
      }
    }
    return Q;
  }
  // als zichtF, maar binnen de betonde geul (tussen de boeien) is "niet droogvallend" genoeg: de dieptevlakken
  // van de kaart (0–2 m, 2–5 m …) zijn grof en lopen achter op de boeien, die de geul volgen als die verplaatst
  function zichtGeul(R, x1, y1, x2, y2, min) {
    var n = Math.ceil(Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1)) * 2) + 1, slecht = 0;
    for (var k = 0; k <= n; k++) {
      var x = Math.floor(x1 + (x2 - x1) * k / n), y = Math.floor(y1 + (y2 - y1) * k / n);
      if (x < 0 || y < 0 || x >= R.w || y >= R.h) return false;
      var c = y * R.w + x, d = Math.max(R.D[c], R.B[c]);
      if (d >= min) continue;
      if ((R.F[c] & 32) && d >= Math.min(min, 51)) continue;   // binnen de boeien: niet droogvallend volgens de kaart is genoeg
      if (++slecht > 1) return false;
    }
    return true;
  }
  // rechts houden in geulen: elk recht stuk naar het midden van de stuurboordhelft schuiven
  function rechtsHouden(R, P, min, kx, ky) {
    if (P.length < 2) return P;
    var MAXP = 650, MARGE = 60;   // m
    function vrijeRuimte(x, y, nx, ny) {   // m tot ondiep/land (of de rand van de betonde geul) in richting (nx,ny)
      var stap = 10, x0i = Math.floor(x), y0i = Math.floor(y);
      var inGeul = x0i >= 0 && y0i >= 0 && x0i < R.w && y0i < R.h && (R.F[y0i * R.w + x0i] & 32);
      for (var s = stap; s * Math.hypot(nx * kx, ny * ky) <= MAXP; s += stap) {
        var xi = Math.floor(x + nx * s), yi = Math.floor(y + ny * s);
        if (xi < 0 || yi < 0 || xi >= R.w || yi >= R.h || R.D[yi * R.w + xi] < min || (inGeul && !(R.F[yi * R.w + xi] & 32))) return s * Math.hypot(nx * kx, ny * ky);
      }
      return Infinity;
    }
    var schuif = [];
    for (var k = 0; k < P.length - 1; k++) {
      var a = P[k], b = P[k + 1], dxm = (b[0] - a[0]) * kx, dym = (a[1] - b[1]) * ky, L = Math.hypot(dxm, dym);
      if (L < 30) { schuif.push(0); continue; }
      // rechts van de vaarrichting in meters (oost, noord) = (dy, -dx); in cellen: x = oost/kx, y = -noord/ky
      var rx = dym / L, ry = -dxm / L, cx = rx / kx, cy = -ry / ky, nrm = Math.hypot(cx * kx, cy * ky);
      cx /= nrm; cy /= nrm;
      var wens = [], hi = Infinity, lo = -Infinity;
      [0.2, 0.5, 0.8].forEach(function (t) {
        var x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
        var dr = vrijeRuimte(x, y, cx, cy), dl = vrijeRuimte(x, y, -cx, -cy);
        if (dr === Infinity && dl === Infinity) { wens.push(0); return; }   // open water: niets doen
        if (dr === Infinity) dr = MAXP; if (dl === Infinity) dl = MAXP;
        wens.push((dr - dl) / 2 + (dl + dr) / 4);
        hi = Math.min(hi, dr - MARGE); lo = Math.max(lo, -(dl - MARGE));
      });
      wens.sort(function (p, q) { return p - q; });
      var s = wens[1];
      if (hi < lo) s = 0; else s = Math.max(lo, Math.min(hi, s));
      schuif.push({ s: s, cx: cx, cy: cy });
    }
    function leg(k) {
      var q = schuif[k], a = P[k], b = P[k + 1];
      if (!q || !q.s) return [a, b];
      var A2 = k === 0 ? a : [a[0] + q.cx * q.s, a[1] + q.cy * q.s];                       // begin- en eindpunt blijven staan
      var B2 = k === P.length - 2 ? b : [b[0] + q.cx * q.s, b[1] + q.cy * q.s];
      return [A2, B2];
    }
    // per stuk controleren; te ver geschoven stukken terugzetten
    for (var k0 = 0; k0 < schuif.length; k0++) {
      for (var z = 0; z < 5 && schuif[k0] && schuif[k0].s; z++) {
        var l0 = leg(k0);
        if (zichtF(R, l0[0][0], l0[0][1], l0[1][0], l0[1][1], min)) break;
        schuif[k0].s = z < 3 ? schuif[k0].s / 2 : 0;
      }
    }
    function bouw() {
      var lijnen = schuif.map(function (q, k) { return leg(k); });
      var uit = [lijnen[0][0]], eig = [];      // eig[i] = legs die segment i (uit[i]->uit[i+1]) bepalen
      for (var k = 0; k < lijnen.length - 1; k++) {
        var p = lijnen[k], q = lijnen[k + 1], hoek = P[k + 1];
        var x1 = p[0][0], y1 = p[0][1], x2 = p[1][0], y2 = p[1][1], x3 = q[0][0], y3 = q[0][1], x4 = q[1][0], y4 = q[1][1];
        var den = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4), pt = null;
        if (Math.abs(den) > 1e-9) {
          var t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / den;
          pt = [x1 + t * (x2 - x1), y1 + t * (y2 - y1)];
          if (Math.hypot((pt[0] - hoek[0]) * kx, (pt[1] - hoek[1]) * ky) > 250) pt = null;
        }
        if (pt) { uit.push(pt); eig.push([k - 1, k, k + 1]); }
        else { uit.push(p[1]); eig.push([k - 1, k]); uit.push(q[0]); eig.push([k, k + 1]); }
      }
      uit.push(lijnen[lijnen.length - 1][1]); eig.push([lijnen.length - 2, lijnen.length - 1]);
      return { U: uit, eig: eig };
    }
    for (var poging = 0; poging < 40; poging++) {
      var bw = bouw(), U = bw.U, fout = false;
      for (var k = 0; k < U.length - 1; k++) {
        if (!zichtF(R, U[k][0], U[k][1], U[k + 1][0], U[k + 1][1], min)) {
          fout = true;
          bw.eig[k].forEach(function (j) { if (schuif[j] && schuif[j].s) schuif[j].s = 0; });
        }
      }
      if (!fout) return U;
    }
    return P;
  }
  function trek(R, pad, min, maxStap) {
    if (pad.length < 3) return pad;
    var uit = [pad[0]], i = 0;
    while (i < pad.length - 1) {
      var j = Math.min(pad.length - 1, i + (maxStap || 400));
      while (j > i + 1 && !zicht(R, pad[i], pad[j], min)) j = Math.max(i + 1, j - Math.max(1, Math.floor((j - i) / 8)));
      uit.push(pad[j]); i = j;
    }
    return uit;
  }

  // route op zee tussen twee punten. Probeert oplopende waterstanden boven ALAT.
  window.zeeRoute = function (A, B, boot) {
    return zeeRouteM(A, B, boot, 0.12).then(function (r) {
      if (!r.fout) return r;
      return zeeRouteM(A, B, boot, 0.4).catch(function () { return r; }).then(function (r2) {
        // omvaren voor een gestremde sluis kan ver zijn (Kornwerderzand -> Den Oever): dan een ruimer gebied
        return r2.fout && window.vrZeeDicht ? zeeRouteM(A, B, boot, 0.8).catch(function () { return r2; }) : r2;
      });
    });
  };
  // cellen binnen ~200 m van een aanbevolen route
  function voorkeurMasker(R, x0, y0, kx, ky) {
    if (!VOORKEUR.length && !GEULLIJN.length && !(BRTN && BRTN.length) && !MIJD_DIEP.length) return null;
    var V = new Uint8Array(R.w * R.h), iets = false;
    function lijn(p, r, waarde) {
      var rx = Math.ceil(r / kx), ry = Math.ceil(r / ky);
      for (var i = 0; i < p.length - 1; i++) {
        var ax = (p[i][1] - IDX.lon0) / IDX.dx - x0, ay = (IDX.lat1 - p[i][0]) / IDX.dy - y0;
        var bx = (p[i + 1][1] - IDX.lon0) / IDX.dx - x0, by = (IDX.lat1 - p[i + 1][0]) / IDX.dy - y0;
        var n = Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay)) * 2) + 1;
        for (var k = 0; k <= n; k++) {
          var cx = Math.round(ax + (bx - ax) * k / n), cy = Math.round(ay + (by - ay) * k / n);
          if (cx < -rx || cy < -ry || cx >= R.w + rx || cy >= R.h + ry) continue;
          for (var dy = -ry; dy <= ry; dy++) for (var dx = -rx; dx <= rx; dx++) {
            var x = cx + dx, y = cy + dy;
            if (x < 0 || y < 0 || x >= R.w || y >= R.h) continue;
            if ((dx * kx) * (dx * kx) + (dy * ky) * (dy * ky) <= r * r && V[y * R.w + x] < waarde) { V[y * R.w + x] = waarde; iets = true; }
          }
        }
      }
    }
    // BRTN-vaarwegen (alleen stukken binnen dit raster)
    var lat0 = IDX.lat1 - (y0 + R.h) * IDX.dy, lat1 = IDX.lat1 - y0 * IDX.dy, lon0 = IDX.lon0 + x0 * IDX.dx, lon1 = IDX.lon0 + (x0 + R.w) * IDX.dx;
    (BRTN || []).forEach(function (p) {
      if (!p.some(function (q) { return q[0] > lat0 && q[0] < lat1 && q[1] > lon0 && q[1] < lon1; })) return;
      lijn(p, 150, 1);
    });
    VOORKEUR.forEach(function (p) { lijn(p, 200, 2); });
    GEULLIJN.forEach(function (p) { lijn(p, 70, p.altijd ? 5 : 4); });
    // droogvallende plaat naast een smalle havengeul: niet afsnijden, ook niet bij hoogwater
    GEULLIJN.forEach(function (p) {
      (p.plaat || []).forEach(function (pl) {
      var j0 = Math.max(0, Math.floor((IDX.lat1 - pl[2]) / IDX.dy - y0)), j1 = Math.min(R.h - 1, Math.ceil((IDX.lat1 - pl[0]) / IDX.dy - y0));
      var i0 = Math.max(0, Math.floor((pl[1] - IDX.lon0) / IDX.dx - x0)), i1 = Math.min(R.w - 1, Math.ceil((pl[3] - IDX.lon0) / IDX.dx - x0));
      for (var j = j0; j <= j1; j++) for (var i = i0; i <= i1; i++) if (!V[j * R.w + i]) { V[j * R.w + i] = 6; iets = true; }
      });
    });
    // hoofdvaarwater: diep water (> 10 m) in deze gebieden markeren met 3 (zwaarder), behalve waar al een voorkeur ligt
    MIJD_DIEP.forEach(function (m) {
      var y0m = Math.max(0, Math.floor((IDX.lat1 - m.bb[2]) / IDX.dy - y0)), y1m = Math.min(R.h - 1, Math.ceil((IDX.lat1 - m.bb[0]) / IDX.dy - y0));
      var x0m = Math.max(0, Math.floor((m.bb[1] - IDX.lon0) / IDX.dx - x0)), x1m = Math.min(R.w - 1, Math.ceil((m.bb[3] - IDX.lon0) / IDX.dx - x0));
      for (var y = y0m; y <= y1m; y++) for (var x = x0m; x <= x1m; x++) {
        var c = y * R.w + x;
        if (!V[c] && R.D[c] > 151) { V[c] = 3; iets = true; }
      }
    });
    return iets ? V : null;
  }
  function padLengte(R, pad, kx, ky) {
    var l = 0;
    for (var i = 1; i < pad.length; i++) { var a = pad[i - 1], b = pad[i]; l += Math.hypot((b % R.w - a % R.w) * kx, (Math.floor(b / R.w) - Math.floor(a / R.w)) * ky); }
    return l;
  }
  // het pad opdelen: in een betonde wadgeul de tonnenlijn zelf nemen, daarbuiten de gewone afwerking
  function metGeulen(R, pad, x0, y0, kx, ky, verwerk) {
    var stuk = [];
    GEULLIJN.concat(SLUISLIJN, openLijnen()).forEach(function (g) {
      var L = g.map(function (p) { return [(p[1] - IDX.lon0) / IDX.dx - x0, (IDX.lat1 - p[0]) / IDX.dy - y0]; });
      var een = null, laat = null;
      pad.forEach(function (c, k) {
        var x = c % R.w + 0.5, y = Math.floor(c / R.w) + 0.5, best = 1e9, pos = 0;
        for (var i = 0; i < L.length - 1; i++) {
          var vx = (L[i + 1][0] - L[i][0]) * kx, vy = (L[i + 1][1] - L[i][1]) * ky, wx = (x - L[i][0]) * kx, wy = (y - L[i][1]) * ky;
          var t = Math.max(0, Math.min(1, (vx * wx + vy * wy) / (vx * vx + vy * vy || 1))), e = Math.hypot(wx - t * vx, wy - t * vy);
          if (e < best) { best = e; pos = i + t; }
        }
        if (best > (SLUISLIJN.indexOf(g) >= 0 || openLijnen().indexOf(g) >= 0 ? 170 : 110)) return;
        if (!een) een = { k: k, pos: pos }; laat = { k: k, pos: pos };
      });
      if (!een || Math.abs(laat.pos - een.pos) < 1.5) return;      // alleen gekruist
      if (SLUISLIJN.indexOf(g) >= 0 || openLijnen().indexOf(g) >= 0) {
        // helemaal door de buitenhaven varen, geen havendam afsnijden (tenzij de route in de haven begint of eindigt)
        var heen = laat.pos > een.pos, bij = function (v) {
          var bk = -1, bd = 1200;
          pad.forEach(function (c, k) { var e = Math.hypot((c % R.w + 0.5 - v[0]) * kx, (Math.floor(c / R.w) + 0.5 - v[1]) * ky); if (e < bd) { bd = e; bk = k; } });
          return bk;
        };
        var v0 = heen ? 0 : L.length - 1, v1 = heen ? L.length - 1 : 0;
        if (een.k > 12) { var ka = bij(L[v0]); if (ka >= 0) een = { k: Math.min(ka, een.k), pos: v0 }; }
        if (laat.k < pad.length - 13) { var kb = bij(L[v1]); if (kb >= 0) laat = { k: Math.max(kb, laat.k), pos: v1 }; }
      }
      if (g.altijd) [een, laat].forEach(function (q) { if (q.pos < 2) q.pos = 0; });   // smalle havengeul: bij de eerste tonnen erin
      var pt = function (p) { var i = Math.min(L.length - 2, Math.floor(p)), t = p - i; return [L[i][0] + (L[i + 1][0] - L[i][0]) * t, L[i][1] + (L[i + 1][1] - L[i][1]) * t]; };
      var P = [pt(een.pos)], op = laat.pos > een.pos;
      if (op) for (var a = Math.floor(een.pos) + 1; a < laat.pos; a++) P.push(L[a]);
      else for (var b = Math.ceil(een.pos) - 1; b > laat.pos; b--) P.push(L[b]);
      P.push(pt(laat.pos));
      stuk.push({ van: een.k, tot: laat.k, P: P });
    });
    if (!stuk.length) return verwerk(pad);
    stuk.sort(function (a, b) { return a.van - b.van; });
    var uit = [], k0 = 0;
    stuk.forEach(function (s) {
      if (s.van < k0) return;
      if (s.van - k0 > 1) uit = uit.concat(verwerk(pad.slice(k0, s.van + 1)).slice(uit.length ? 1 : 0, -1));
      uit = uit.concat(s.P); k0 = s.tot;
    });
    if (pad.length - 1 - k0 > 1) uit = uit.concat(verwerk(pad.slice(k0)).slice(1));
    return uit;
  }
  function zeeRouteM(A, B, boot, marge) {
    return Promise.all([index(), boeien(), brtn()]).then(function () {
      var ax = gx(A.lon), ay = gy(A.lat), bx = gx(B.lon), by = gy(B.lat);
      var mx = Math.round(marge / IDX.dx), my = Math.round(marge / IDX.dy);
      var x0 = Math.min(ax, bx) - mx, x1 = Math.max(ax, bx) + mx, y0 = Math.min(ay, by) - my, y1 = Math.max(ay, by) + my;
      return raster(x0, y0, x1, y1).then(function (R) {
        var kx = IDX.dx * 111320 * Math.cos(((A.lat + B.lat) / 2) * Math.PI / 180), ky = IDX.dy * 111320;
        R.V = voorkeurMasker(R, x0, y0, kx, ky);
        var standen = [0, 0.5, 1, 1.5, 2, 2.25, 2.5, 2.75, 3];
        // Eerst de route met het minste getij. Is er met meer tij een veel kortere route (binnendoor over het wad in plaats
        // van buitenom over zee), dan die nemen: met minder dan 85% van de afstand. De lange route blijft als alternatief bekend.
        var eerste = null;
        for (var t = 0; t < standen.length; t++) {
          var nodig = boot.diepgang + VEILIG + MARGE - standen[t];
          var min = Math.max(1, Math.ceil((nodig + 5) * 10) + 1);
          var se = kies(R, [ax - x0, ay - y0], [bx - x0, by - y0], min, 40);
          if (!se) continue;
          var s = se[0], e = se[1];
          R.MIN0 = Math.max(1, Math.ceil((boot.diepgang + VEILIG + MARGE + 5) * 10) + 1);   // diepte die zonder getij genoeg is
          R.GF = 0.35;
          var pad = astar(R, s, e, min, kx, ky);
          // betonde wadgeul volgen, tenzij dat meer dan 15% omvaren is
          if (pad && pad.some(function (c) { return R.V && R.V[c] === 4; })) {
            R.GF = 0.6;
            var pad2 = astar(R, s, e, min, kx, ky);
            if (pad2 && padLengte(R, pad, kx, ky) > padLengte(R, pad2, kx, ky) * 1.15) pad = pad2;
          }
          if (!pad) continue;
          var bcel = boeiCellen(R, x0, y0, BOEIEN);
          var verwerkStuk = function (deel, min) {
          // in betonde geulen korte stukken (~3 km), zodat de route de geul volgt en rechts kan houden
          var inGeul = 0; deel.forEach(function (c) { if (R.F[c] & 32) inGeul++; });
          var stapM = Math.min(kx, ky) * 1.2;
          var kort = trek(R, deel, min, inGeul > deel.length * 0.2 ? Math.max(8, Math.round(3000 / stapM)) : 400);
          var kortXY = kort.map(function (c) { var i = c % R.w; return [i + 0.5, (c - i) / R.w + 0.5]; });
          if (!window.vrRechtsHouden || window.vrRechtsHouden()) {
            kortXY = rechtsHouden(R, kortXY, min, kx, ky);
            kortXY = langsBoeien(R, kortXY, min, kx, ky, x0, y0, BOEIEN || []);
          }
          // kleine hoekjes en terugstapjes gladstrijken (alleen als de rechte lijn bevaarbaar is)
          for (var gl = 0; gl < 3; gl++) {
            for (var q2 = 1; q2 < kortXY.length - 1; q2++) {
              var p0 = kortXY[q2 - 1], p1 = kortXY[q2], p2 = kortXY[q2 + 1];
              var l1 = Math.hypot((p1[0] - p0[0]) * kx, (p1[1] - p0[1]) * ky), l2 = Math.hypot((p2[0] - p1[0]) * kx, (p2[1] - p1[1]) * ky);
              if (Math.min(l1, l2) < 250 && zichtF(R, p0[0], p0[1], p2[0], p2[1], min)) { kortXY.splice(q2, 1); q2--; }
            }
          }
          kortXY = wegVanBoeien(R, kortXY, min, kx, ky, bcel);
          kortXY = knikkenWeg(R, kortXY, min, kx, ky, bcel);
          return kortXY;
          };
          // stukken waar het zonder getij diep genoeg is apart afwerken, zodat het gladstrijken daar niet over ondieptes snijdt
          var verwerk = function (deel) {
            if (min >= R.MIN0) return verwerkStuk(deel, min);
            var diepG = function (c) { return Math.max(R.D[c], R.B[c]) >= R.MIN0; }, delen = [], a0 = 0;
            while (a0 < deel.length) {
              var dg = diepG(deel[a0]), b0 = a0;
              while (b0 + 1 < deel.length && diepG(deel[b0 + 1]) === dg) b0++;
              if (dg && b0 - a0 < 25) dg = false;                      // kort diep stukje: bij de buren
              var lst = delen[delen.length - 1];
              if (lst && lst.dg === dg) lst.b = b0; else delen.push({ dg: dg, a: a0, b: b0 });
              a0 = b0 + 1;
            }
            if (delen.length < 2) return verwerkStuk(deel, min);
            var uit = [];
            delen.forEach(function (d, i) {
              var st = deel.slice(d.a, Math.min(deel.length, d.b + 2 - (d.dg ? 1 : 0)));
              if (!d.dg && i) st.unshift(deel[d.a - 1]);
              if (st.length < 2) return;
              var k = verwerkStuk(st, d.dg ? R.MIN0 : min);
              uit = uit.concat(uit.length ? k.slice(1) : k);
            });
            return uit.length > 1 ? uit : verwerkStuk(deel, min);
          };
          var kortXY = metGeulen(R, pad, x0, y0, kx, ky, verwerk);
          var lijn = [[A.lat, A.lon]].concat(kortXY.map(function (q) { return [IDX.lat1 - (q[1] + y0) * IDX.dy, IDX.lon0 + (q[0] + x0) * IDX.dx]; })).concat([[B.lat, B.lon]]);
          // ondiepste punt langs het pad
          var ond = 99, ondP = null, betond = 0, dammen = [];
          pad.forEach(function (c) {
            if (R.D[c] < min && R.B[c] >= min) { var i0 = c % R.w, j0 = (c - i0) / R.w, pt = [latOf(j0 + y0), lonOf(i0 + x0)];
              if (haversine(pt[0], pt[1], A.lat, A.lon) > 1500 && haversine(pt[0], pt[1], B.lat, B.lon) > 1500 && !dammen.some(function (q) { return haversine(q[0], q[1], pt[0], pt[1]) < 500; })) dammen.push(pt); } var d = diepte(Math.max(R.D[c], R.B[c])); if (d < ond) { ond = d; var i = c % R.w, j = (c - i) / R.w; ondP = [latOf(j + y0), lonOf(i + x0)]; } if (R.F[c] & 32) betond++; });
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
            var i = c % R.w, j = (c - i) / R.w, s = cum[k] * schaal, laatste = kritiek[kritiek.length - 1], hier = [latOf(j + y0), lonOf(i + x0)];
            if (laatste && s - laatste.s0 < 400) { laatste.s1 = s; laatste.p1 = hier; if (tekort > laatste.tekort) { laatste.tekort = tekort; laatste.diepte = d; laatste.p = [latOf(j + y0), lonOf(i + x0)]; laatste.s = s; } return; }
            kritiek.push({ s0: s, s1: s, p0: hier, p1: hier, s: s, tekort: tekort, diepte: d, p: hier });   // s0-s1, p0-p1: begin en eind van het ondiepe stuk
          });
          var res = { lijn: lijn, afstand: afst, getij: standen[t], ondiepst: ond, ondiepP: ondP, betond: betond / pad.length, dammen: dammen, kritiek: kritiek };
          res.sluizen = [];
          res.telt = afst + schuttingen(lijn, res.sluizen) * 8000;
          if (!eerste) { eerste = res; if (window.vrBinnendoor === false || res.getij >= 2.5) return res; continue; }
          if (standen[t] <= 2.5 && res.telt < eerste.telt * 0.85) {   // boven 2,5 m (alleen bij springtij) niet verkiezen
            res.alternatief = { afstand: eerste.afstand, getij: eerste.getij, lijn: eerste.lijn, sluis: schuttingen(eerste.lijn) };
            return res;
          }
        }
        if (eerste) return eerste;
        return { fout: 'Geen route over water gevonden met voldoende diepte (tot 3 m boven ALAT).' };
      });
    });
  }
  window._zeeIntern = { kies: kies, raster: raster, astar: astar, vrij: vrij, gx: function (l) { return gx(l); }, gy: function (l) { return gy(l); }, index: index };
})();
