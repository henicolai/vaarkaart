// Koppeling met de Android-app van VaarKaart (map android/). In een gewone browser doet dit bestand niets.
(function () {
  const app = window.VaarKaartApp; if (!app) return;
  let nr = 0; const wacht = {};
  app.onmessage = e => { try { const m = JSON.parse(e.data); if (wacht[m.id]) { wacht[m.id](m); delete wacht[m.id]; } } catch (x) {} };
  const vraag = o => new Promise(ok => { o.id = ++nr; wacht[o.id] = ok; app.postMessage(JSON.stringify(o)); });

  // ── Opnemen: de app legt de punten vast, ook met het scherm uit; hier komen ze op de kaart ──
  window._appOpname = false;
  const begin = startRecording, eind = stopRecording, wis = clearCurrent;
  let bezigMetHalen = null;
  async function haal() {
    for (;;) {
      const p = (await vraag({ type: 'punten', vanaf: currentTrack.length })).punten;
      if (!window._appOpname) return;
      for (const q of p) {
        if (lastPos) totalDist += haversine(lastPos[0], lastPos[1], q[0], q[1]);
        lastPos = q; currentTrack.push(q);
      }
      if (p.length) {
        if (currentPolyline) currentPolyline.setLatLngs(currentTrack);
        else currentPolyline = L.polyline(currentTrack, { color: '#f5a623', weight: 7, opacity: 1, lineCap: 'round', lineJoin: 'round' }).addTo(map);
        document.getElementById('hdr-dist').textContent = formatAfstand(totalDist);
        document.getElementById('hdr-pts').textContent = currentTrack.length;
      }
      if (p.length < 4000) return;
    }
  }
  // nooit twee keer tegelijk halen, anders komen punten dubbel
  const bijwerken = () => bezigMetHalen || (bezigMetHalen = haal().finally(() => { bezigMetHalen = null; }));
  setInterval(() => { if (window._appOpname && recording && document.visibilityState === 'visible') bijwerken(); }, 2000);
  document.addEventListener('visibilitychange', () => { if (window._appOpname && document.visibilityState === 'visible') bijwerken(); });

  window.startRecording = async function () {
    const r = await vraag({ type: 'start' });
    window._appOpname = !!r.ok; begin();
    if (!r.ok) notify('Geef VaarKaart toegang tot je precieze locatie. Nu stopt de opname als het scherm uitgaat.');
  };
  window.stopRecording = async function () {
    if (!window._appOpname) return eind();
    if (bezigMetHalen) await bezigMetHalen;
    await vraag({ type: 'stop' }); await bijwerken();
    try { eind(); } catch (e) { notify('Opslaan lukt niet: het geheugen is vol. Verwijder een oude route en druk weer op Stop.'); return; }
    window._appOpname = false; vraag({ type: 'wis' });     // pas weg als de route echt bewaard is
  };
  window.clearCurrent = function () { if (window._appOpname) { window._appOpname = false; vraag({ type: 'wis' }); } wis(); };
  // app opnieuw geopend terwijl er nog een opname loopt of niet bewaard is
  vraag({ type: 'stand' }).then(s => { if (s.bezig || s.punten) { window._appOpname = true; begin(); bijwerken(); } });

  // ── Scherm wakker houden ──
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => {
    await vraag({ type: 'wakker', aan: true });
    const s = new EventTarget(); s.release = async () => { await vraag({ type: 'wakker', aan: false }); s.dispatchEvent(new Event('release')); };
    return s;
  } } });

  // ── Voorlezen met de stem van de telefoon ──
  if (!('speechSynthesis' in window)) {
    window.SpeechSynthesisUtterance = function (t) { this.text = t; };
    window.speechSynthesis = { getVoices: () => [], cancel: () => vraag({ type: 'stil' }), speak: u => vraag({ type: 'zeg', tekst: u.text }) };
  }

  // ── Bestanden (GPX) bewaren in Downloads ──
  async function bewaar(a) {
    const b = await (await fetch(a.href)).blob();
    const l = new FileReader(); l.onload = () => vraag({ type: 'bewaar', naam: a.download, soort: b.type, inhoud: l.result.split(',')[1] || '' }); l.readAsDataURL(b);
  }
  const isBlob = a => a && a.download && a.href.startsWith('blob:');
  const klik = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () { if (isBlob(this)) bewaar(this); else klik.call(this); };
  document.addEventListener('click', e => { const a = e.target.closest && e.target.closest('a'); if (isBlob(a)) { e.preventDefault(); bewaar(a); } }, true);

  // ── USB-GPS kan alleen in Chrome of Edge ──
  const usb = document.getElementById('btn-serial-gps'); if (usb) usb.style.display = 'none';
})();
