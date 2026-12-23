// Bedieningstijden en marifoonkanalen van bruggen en sluizen (Rijkswaterstaat Vaarweginformatie, FIS/VIN).
// Gegevens: data/bediening.json (wekelijks bijgewerkt door scripts/bediening.py).
(function () {
  'use strict';
  let DATA = null, laden = null, rooster = null;
  const DAG = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'];
  const BIT = [64, 1, 2, 4, 8, 16, 32];   // getDay() -> bit (zo=64, ma=1 ... za=32)

  // Berichten aan de Scheepvaart erbij: een gestremde sluis gaat niet volgens het rooster open
  function laad() {
    const st = typeof laadStremmingen === 'function' ? laadStremmingen().then(d => { STREM = d && d.berichten || STREM; }).catch(() => {}).then(() => { stremKlaar = true; }) : Promise.resolve().then(() => { stremKlaar = true; });
    return Promise.all([laadRooster(), st]).then(r => r[0]);
  }
  let STREM = [], stremKlaar = false;
  const kernNaam = t => String(t || '').normalize('NFD').replace(/\(.*?\)/g, '').replace(/[^a-z0-9]/gi, '').toLowerCase();
  // bericht dat op moment d voor dit object geldt: { b, dicht } — dicht = helemaal gestremd; anders alleen een waarschuwing
  function bericht(x, d) {
    const m = d.getTime() / 60000, nx = kernNaam(x[2]); let uit = null;
    for (const b of STREM) {
      if (!b.blok || b.van > m || (b.tot && b.tot < m)) continue;
      if (!b.p.some(p => Math.abs(p[0] - x[0]) < 0.0012 && Math.abs(p[1] - x[1]) < 0.0018 && haversine(p[0], p[1], x[0], x[1]) < 100)) continue;
      const nb = kernNaam(b.loc); if (Math.min(nx.length, nb.length) < 6 || (nb.indexOf(nx) < 0 && nx.indexOf(nb) < 0)) continue;
      // één kolk of doorvaartopening dicht, of 'geen bediening' (vaak alleen op bepaalde uren): niet als volledig gestremd tellen
      const dicht = b.code === 'OBSTRU' && !/kolk|doorvaartopening|zijde/i.test(b.loc);
      if (!uit || (dicht && !uit.dicht) || (dicht === uit.dicht && uit.b.tot && (!b.tot || b.tot > uit.b.tot))) uit = { b, dicht };
    }
    return uit;
  }
  const berichtTot = b => b.tot ? 't/m ' + new Date(b.tot * 60000).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' }) : 'tot nader bericht';
  function laadRooster() {
    if (DATA) return Promise.resolve(DATA);
    if (!laden) laden = fetch('./data/bediening.json?d=' + new Date().toISOString().slice(0, 10)).then(r => r.ok ? r.json() : null).then(d => {
      if (!d) { laden = null; return null; }
      DATA = d; rooster = {};
      d.o.forEach((x, i) => { const k = Math.floor(x[0] * 50) + '_' + Math.floor(x[1] * 30); (rooster[k] = rooster[k] || []).push(i); });
      return d;
    }).catch(() => { laden = null; return null; });
    return laden;
  }

  // dichtstbijzijnde brug of sluis met bedieningsgegevens
  function zoek(lat, lon, soort, max) {
    if (!DATA) return null;
    max = max || 120;
    const kl = Math.floor(lat * 50), ko = Math.floor(lon * 30);
    let beste = null, bd = max, ander = null, ad = max;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) (rooster[(kl + a) + '_' + (ko + b)] || []).forEach(i => {
      const x = DATA.o[i], d = haversine(lat, lon, x[0], x[1]);
      if (!soort || x[3] === soort) { if (d < bd) { bd = d; beste = x; } }
      else if (d < ad) { ad = d; ander = x; }
    });
    return beste || ander;
  }

  // Nederlandse feestdagen (zoals de bediening die kent)
  const feestCache = {};
  function feestdagen(j) {
    if (feestCache[j]) return feestCache[j];
    const a = j % 19, b = Math.floor(j / 100), c = j % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3),
      h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451),
      maand = Math.floor((h + l - 7 * m + 114) / 31), dag = ((h + l - 7 * m + 114) % 31) + 1;
    const pasen = new Date(j, maand - 1, dag), plus = n => { const x = new Date(pasen); x.setDate(x.getDate() + n); return x; };
    const kd = new Date(j, 3, 27); if (kd.getDay() === 0) kd.setDate(26);
    const s = new Set([new Date(j, 0, 1), pasen, plus(1), kd, plus(39), plus(49), plus(50), new Date(j, 11, 25), new Date(j, 11, 26)].map(x => x.toDateString()));
    if (j % 5 === 0) s.add(new Date(j, 4, 5).toDateString());   // Bevrijdingsdag in lustrumjaren
    return (feestCache[j] = s);
  }
  const isFeest = d => feestdagen(d.getFullYear()).has(d.toDateString());

  function mmdd(d) { return String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0'); }
  function inPeriode(p, d) { const x = mmdd(d); return p[0] <= p[1] ? (x >= p[0] && x <= p[1]) : (x >= p[0] || x <= p[1]); }

  // bedieningsvensters [van, tot] in minuten op een dag; null = geen gegevens
  function vensters(x, d) {
    if (!DATA || x[6] < 0) return null;
    const t = DATA.t[x[6]]; if (!t) return null;
    const p = t[1].find(p => inPeriode(p, d)); if (!p) return null;
    const feest = isFeest(d), bit = BIT[d.getDay()];
    let regels = feest ? p[2].filter(r => r[0] & 128) : [];
    if (!regels.length) regels = p[2].filter(r => r[0] & bit);
    if (regels.some(r => r[3])) return [];
    const v = regels.filter(r => !r[3]).map(r => [r[1], r[2]]).sort((a, b) => a[0] - b[0]), uit = [];
    v.forEach(w => { const l = uit[uit.length - 1]; if (l && w[0] <= l[1] + 1) l[1] = Math.max(l[1], w[1]); else uit.push(w.slice()); });
    return uit;
  }
  const hm = m => m >= 1440 ? '24:00' : String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  const vTekst = v => v.length > 8 ? v.length + ' openingen tussen ' + hm(v[0][0]) + ' en ' + hm(v[v.length - 1][1]) : v.map(w => w[0] === 0 && w[1] >= 1440 ? 'hele dag' : hm(w[0]) + '–' + hm(w[1])).join(', ');

  // wordt er bediend op dit moment? true / false / null (onbekend)
  function bediend(x, d) {
    const q = bericht(x, d); if (q && q.dicht) return false;
    const v = vensters(x, d); if (v == null) return null;
    const m = d.getHours() * 60 + d.getMinutes();
    return v.some(w => m >= w[0] && m < w[1]);
  }
  // eerstvolgende bediening vanaf d (binnen 8 dagen)
  function volgende(x, d) {
    for (let k = 0; k < 5; k++) {
      const t = volgendeRooster(x, d); if (!t) return null;
      const q = bericht(x, t); if (!q || !q.dicht) return t;
      if (!q.b.tot) return null;                       // gestremd tot nader bericht
      d = new Date(q.b.tot * 60000 + 60000);
    }
    return null;
  }
  function volgendeRooster(x, d) {
    for (let i = 0; i < 8; i++) {
      const dag = new Date(d.getFullYear(), d.getMonth(), d.getDate() + i), v = vensters(x, dag); if (v == null) return null;
      const m = i ? -1 : d.getHours() * 60 + d.getMinutes();
      const w = v.find(w => w[1] > m); if (w) { const t = new Date(dag); t.setHours(0, Math.max(w[0], m), 0, 0); return t; }
    }
    return null;
  }
  function dagLabel(t, nu) {
    const a = new Date(nu.getFullYear(), nu.getMonth(), nu.getDate()), b = new Date(t.getFullYear(), t.getMonth(), t.getDate()), n = Math.round((b - a) / 864e5);
    return n === 0 ? 'vandaag' : n === 1 ? 'morgen' : DAG[t.getDay()] + ' ' + t.getDate() + '/' + (t.getMonth() + 1) + (t.getFullYear() !== nu.getFullYear() ? '/' + t.getFullYear() : '');
  }
  function dagenTekst(m) {
    const n = { 127: 'dagelijks', 255: 'dagelijks', 31: 'ma–vr', 63: 'ma–za', 96: 'za–zo', 128: 'feestdagen', 192: 'zo en feestdagen', 224: 'za, zo en feestdagen', 159: 'ma–vr en feestdagen' }[m];
    if (n) return n;
    const d = []; [1, 2, 4, 8, 16, 32, 64].forEach((b, i) => { if (m & b) d.push(['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo'][i]); });
    return d.join(', ') + (m & 128 ? ', feestdagen' : '');
  }
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // HTML-blok voor een popup; d = moment (standaard nu)
  function html(x, d) {
    d = d || new Date();
    const r = [];
    if (x[5]) r.push('📻 Marifoon <b>kanaal ' + esc(x[5].split(',').join(' / ')) + '</b>');
    if (x[4]) r.push('☎ <a href="tel:' + esc(x[4].replace(/[^\d+]/g, '')) + '">' + esc(x[4]) + '</a>');
    const v = vensters(x, d), q = bericht(x, d);
    if (q) r.push(q.dicht
      ? '<b style="color:#d32f2f">⛔ Gestremd ' + berichtTot(q.b) + '</b><br>De bedieningstijden hieronder gelden dan niet.'
      : '<b style="color:#e8590c">⚠️ ' + (q.b.code === 'OBSTRU' ? 'Deels gestremd' : 'Geen bediening') + ' ' + berichtTot(q.b) + '</b>: ' + esc(q.b.loc) + '. Dit bericht kan voor bepaalde uren of schepen gelden; kijk het na.');
    if (v != null) {
      const nu = bediend(x, d);
      // met een tijdstip (bijv. passeertijd op de route) niet 'Nu' maar 'Om 09:01 (ma 21/12)'
      const ander = Math.abs(d - new Date()) > 5 * 60000;
      const wanneer = ander ? 'Om ' + hm(d.getHours() * 60 + d.getMinutes()) + ' (' + dagLabel(d, new Date()) + ')' : 'Nu';
      let s = nu ? '<span style="color:#2f9e44">● ' + wanneer + ' bediend</span>' : '<span style="color:#e8590c">○ ' + wanneer + (q && q.dicht ? ' gestremd</span>' : ' niet bediend</span>');
      if (!nu) { const t = volgende(x, d); if (t) s += ', weer vanaf ' + dagLabel(t, d) + ' ' + hm(t.getHours() * 60 + t.getMinutes()); }
      r.push(s);
      if (!(q && q.dicht)) r.push((ander && d.toDateString() !== new Date().toDateString() ? 'Die dag: ' : 'Vandaag: ') + (v.length ? vTekst(v) : 'geen bediening'));
      const t = DATA.t[x[6]], p = t[1].find(p => inPeriode(p, d));
      let det = '';
      t[1].forEach(q => {
        const dd = s2 => s2.slice(2) + '/' + s2.slice(0, 2).replace(/^0/, '');
        const groep = {};
        q[2].forEach(w => { const k = dagenTekst(w[0]); (groep[k] = groep[k] || []).push(w); });
        det += '<div style="margin-top:4px' + (q === p ? ';font-weight:600' : '') + '">' + dd(q[0]).replace(/^0/, '') + ' t/m ' + dd(q[1]).replace(/^0/, '') + ':</div>' +
          Object.entries(groep).map(([k, ws]) => '&nbsp;&nbsp;' + k + ': ' + (ws.some(w => w[3]) ? 'geen bediening' : vTekst(ws.map(w => [w[1], w[2]]).sort((a, b) => a[0] - b[0])))).join('<br>');
      });
      if (t[0]) det += '<div style="margin-top:4px;white-space:pre-line">' + esc(t[0]).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>') + '</div>';
      r.push('<details><summary style="cursor:pointer">Alle bedieningstijden</summary><div style="font-size:11px">' + det + '</div></details>');
    } else if (x[3] === 'b' && !x[7]) {
      r.push('Vaste brug, geen bediening');
    } else r.push('<span style="color:#888">Bedieningstijden niet bekend</span>');
    r.push('<small style="color:#888">Bron: Rijkswaterstaat Vaarweginformatie. Controleer bij twijfel <a href="https://www.vaarweginformatie.nl" target="_blank" rel="noopener">vaarweginformatie.nl</a>.</small>');
    return '<div style="margin-top:6px;padding-top:6px;border-top:1px solid rgba(128,128,128,.3)">' + r.join('<br>') + '</div>';
  }

  window.Bediening = { laad, zoek, bericht, berichtTot, html, bediend, volgende, vensters, hm, dagLabel, klaar: () => !!DATA && stremKlaar };
  // vooraf laden zodra de app rustig is
  setTimeout(() => { if ('requestIdleCallback' in window) requestIdleCallback(() => laad()); else laad(); }, 4000);
})();
