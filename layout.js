// layout.js — indeling van VaarKaart
// Fase 1: statusbalk op de kaart, kaartknoppen rechts (lagen, volgen), lagen in groepen met voorkeuzes
// Fase 2: tabbladen Kaart · Route · Getij · Opnemen · Meer (telefoon: onderbalk + uitschuifpaneel,
//         tablet/computer: vast zijpaneel met dezelfde tabbladen), één tijdschuif voor getij, stroom en wind
// Fase 3: navigatiebalk tijdens een actieve route (volgende brug, resterende afstand, ETA)
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const sidebar = $('sidebar'), kaartEl = $('map');
  if (!sidebar || !kaartEl || typeof map === 'undefined') return;
  const opslaan = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
  const lees = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } };
  const telefoon = window.matchMedia('(max-width: 760px)');
  const eenheidAfstand = () => (instellingen.afstand === 'nm' ? 'NM' : 'km');
  const eenheidSnelheid = () => (instellingen.snelheid === 'kmh' ? 'km/h' : 'kn');
  const tijd = d => d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
  const duur = min => { min = Math.max(0, Math.round(min)); const u = Math.floor(min / 60); return (u ? u + 'u ' : '') + (min % 60) + 'm'; };
  const komma = s => String(s).replace('.', ',');

  // ── FASE 2: TABBLADEN ─────────────────────────────────────
  const TABS = [
    ['kaart', '🗺', 'Kaart'], ['route', '🧭', 'Route'], ['getij', '🌊', 'Getij'],
    ['opnemen', '⏺', 'Opnemen'], ['meer', '☰', 'Meer'],
  ];
  const TAB_VAN = {
    'Kaartlagen': 'kaart',
    'Route plannen': 'route',
    'Stroom en getij': 'getij', 'Wind': 'getij', 'Weerbericht': 'getij',
    'Mijn positie': 'opnemen', 'Tocht opnemen': 'opnemen', 'Bewaarde tochten': 'opnemen',
  };
  const VOLGORDE_MEER = ['Havens', 'Bruggen en sluizen', 'Stremmingen', 'Wadplanner', 'GPX-bestand laden', 'Mijn zeekaarten'];
  const secNaam = sec => {
    const n = sec.querySelector(':scope > .sidebar-title .menu-naam');
    return n ? n.textContent.replace(/^[^\p{L}\p{N}]+/u, '').trim() : '';
  };
  const secties = Array.from(sidebar.querySelectorAll(':scope > .sidebar-section'));
  secties.forEach(sec => {
    const n = secNaam(sec);
    sec.dataset.tab = TAB_VAN[n] || 'meer';
    if (!n) sec.classList.add('vk-meer-knoppen');   // Instellingen / Handleiding / Doneer
  });
  // Meer: knoppen bovenaan, daarna in vaste volgorde
  const meer = secties.filter(s => s.dataset.tab === 'meer');
  meer.sort((a, b) => {
    const r = s => s.classList.contains('vk-meer-knoppen') ? -1 : (VOLGORDE_MEER.indexOf(secNaam(s)) + 1 || 99);
    return r(a) - r(b);
  });
  meer.forEach(s => sidebar.appendChild(s));

  // Externe GPS (Web Serial) alleen tonen waar het werkt (niet op iPhone/iPad)
  const ser = $('btn-serial-gps');
  if (ser && !('serial' in navigator)) ser.style.display = 'none';

  // Tabrij bovenin het zijpaneel (tablet/computer) en onderbalk (telefoon)
  const greep = document.createElement('div');
  greep.id = 'vk-greep';
  greep.innerHTML = '<span></span><button type="button" id="vk-greep-x">✕ Sluiten</button>';
  greep.title = 'Sleep om het paneel groter of kleiner te maken';
  const tabrij = document.createElement('div');
  tabrij.id = 'vk-tabrij';
  const tabbalk = document.createElement('nav');
  tabbalk.id = 'vk-tabbalk';
  TABS.forEach(([id, ic, naam]) => {
    [tabrij, tabbalk].forEach(doel => {
      const b = document.createElement('button');
      b.type = 'button'; b.dataset.tab = id;
      b.innerHTML = '<span class="vk-ic">' + ic + '</span><span class="vk-tn">' + naam + '</span>';
      b.addEventListener('click', () => kiesTab(id, doel === tabbalk));
      doel.appendChild(b);
    });
  });
  sidebar.insertBefore(tabrij, sidebar.firstChild);
  sidebar.insertBefore(greep, sidebar.firstChild);
  document.body.appendChild(tabbalk);

  let actieveTab = lees('vaarkaart_tab', 'kaart');
  if (!TABS.some(t => t[0] === actieveTab)) actieveTab = 'kaart';
  let paneelOpen = false;

  function openSectie(sec) {
    if (!sec.classList.contains('menu-dicht')) return false;
    const kop = sec.querySelector(':scope > .menu-kop');
    if (kop) kop.click();
    return true;
  }
  function toonTab(id) {
    actieveTab = id;
    opslaan('vaarkaart_tab', id);
    let geopend = false;
    sidebar.querySelectorAll(':scope > .sidebar-section').forEach(sec => {
      const hier = sec.dataset.tab === id;
      sec.classList.toggle('vk-verborgen', !hier);
      if (hier && id !== 'meer' && sec.querySelector(':scope > .menu-kop') && openSectie(sec)) geopend = true;
    });
    document.querySelectorAll('#vk-tabrij button, #vk-tabbalk button').forEach(b =>
      b.classList.toggle('actief', b.dataset.tab === id && (!telefoon.matches || paneelOpen)));
    sidebar.scrollTop = 0;
    if (geopend) setTimeout(() => { sidebar.scrollTop = 0; }, 450);
    if (id === 'getij') synchroniseerTijdschuif();
  }
  function zetPaneel(open) {
    paneelOpen = open;
    document.body.classList.toggle('vk-paneel-open', open);
    toonTab(actieveTab);
  }
  function kiesTab(id, vanOnderbalk) {
    if (telefoon.matches && vanOnderbalk) {
      if (paneelOpen && actieveTab === id) { zetPaneel(false); return; }
      actieveTab = id; zetPaneel(true); return;
    }
    if (telefoon.matches) zetPaneel(true);
    if (sidebar.classList.contains('collapsed') && typeof toggleSidebar === 'function') toggleSidebar();
    toonTab(id);
  }
  window.vkOpenTab = id => kiesTab(id, false);
  window.vkSluitPaneel = () => { if (telefoon.matches && paneelOpen) zetPaneel(false); };

  // Paneel slepen (telefoon): hoogte aanpassen, naar beneden vegen = sluiten
  (function () {
    let startY = 0, startH = 0, bezig = false;
    const hoogte = () => sidebar.getBoundingClientRect().height;
    greep.querySelector('#vk-greep-x').addEventListener('click', e => { e.stopPropagation(); zetPaneel(false); sidebar.style.height = ''; });
    greep.addEventListener('pointerdown', e => {
      if (!telefoon.matches || e.target.id === 'vk-greep-x') return;
      bezig = true; startY = e.clientY; startH = hoogte();
      sidebar.style.transition = 'none';
      greep.setPointerCapture(e.pointerId);
    });
    greep.addEventListener('pointermove', e => {
      if (!bezig) return;
      const h = Math.max(80, Math.min(window.innerHeight * 0.9, startH - (e.clientY - startY)));
      sidebar.style.height = h + 'px';
    });
    const los = e => {
      if (!bezig) return;
      bezig = false;
      sidebar.style.transition = '';
      const h = hoogte(), vh = window.innerHeight, dy = e.clientY - startY;
      if (Math.abs(dy) < 6) { zetPaneel(false); sidebar.style.height = ''; return; }   // tikken = sluiten
      if (h < vh * 0.25) { zetPaneel(false); sidebar.style.height = ''; return; }
      sidebar.style.height = (h > vh * 0.62 ? 88 : 48) + 'vh';
    };
    greep.addEventListener('pointerup', los);
    greep.addEventListener('pointercancel', los);
  })();

  // Werkelijke schermhoogte bijhouden (adresbalk van de browser telt niet mee)
  function zetHoogte() {
    const h = window.visualViewport ? window.visualViewport.height : window.innerHeight;
    document.documentElement.style.setProperty('--vk-hoogte', Math.round(h) + 'px');
    if (map && map.invalidateSize) map.invalidateSize();
  }
  window.addEventListener('resize', zetHoogte);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', zetHoogte);
  window.addEventListener('orientationchange', () => setTimeout(zetHoogte, 300));
  zetHoogte();

  function pasModusToe() {
    document.body.classList.toggle('vk-telefoon', telefoon.matches);
    if (telefoon.matches) { sidebar.classList.remove('collapsed'); zetPaneel(false); }
    else { sidebar.style.height = ''; zetPaneel(true); }
    setTimeout(() => map.invalidateSize(), 300);
  }
  if (telefoon.addEventListener) telefoon.addEventListener('change', pasModusToe);
  else if (telefoon.addListener) telefoon.addListener(pasModusToe);

  // ── FASE 2: ÉÉN TIJDSCHUIF VOOR GETIJ, STROOM EN WIND ─────
  const tijdSec = document.createElement('div');
  tijdSec.className = 'sidebar-section vk-tijd';
  tijdSec.dataset.tab = 'getij';
  tijdSec.innerHTML =
    '<div class="vk-tijd-kop"><span>⏱ Tijdstip</span><b id="vk-tijd-label">Nu</b>' +
    '<button type="button" class="btn btn-ghost" id="vk-tijd-nu">Nu</button></div>' +
    '<input type="range" id="vk-tijd" min="-12" max="48" step="1" value="0">' +
    '<div class="vk-tijd-schaal"><span>−12 u</span><span>nu</span><span>+24 u</span><span>+48 u</span></div>' +
    '<div id="vk-tijd-noot" class="vk-tijd-noot">Geldt voor stroom, getij, wind en de dieptes op de Waddenkaart.</div>';
  const eersteGetij = sidebar.querySelector(':scope > .sidebar-section[data-tab="getij"]');
  sidebar.insertBefore(tijdSec, eersteGetij || null);
  // Oude losse ◀ ▶ knoppen van wind en stroom verbergen
  ['windUurStap(-1)', 'stroomUurStap(-1)'].forEach(f => {
    const b = sidebar.querySelector('button[onclick="' + f + '"]');
    if (b && b.parentElement) b.parentElement.style.display = 'none';
  });
  const schuif = $('vk-tijd');
  function tijdTekst(u) {
    if (!u) return 'Nu';
    const d = new Date(Date.now() + u * 3600000);
    d.setMinutes(0);
    return (u > 0 ? '+' : '−') + Math.abs(u) + ' u · ' + d.toLocaleDateString('nl-NL', { weekday: 'short' }) + ' ' + tijd(d);
  }
  function synchroniseerTijdschuif() {
    if (typeof windUurOffset === 'undefined') return;
    const u = windUurOffset;
    schuif.value = u;
    $('vk-tijd-label').textContent = tijdTekst(u);
  }
  function zetTijd(u) {
    u = Math.max(-12, Math.min(48, Math.round(u)));
    $('vk-tijd-label').textContent = tijdTekst(u);
    try {
      const w = Math.max(-6, Math.min(72, u));
      if (typeof windUurStap === 'function' && w !== windUurOffset) windUurStap(w - windUurOffset);
      const s = Math.max(-12, Math.min(48, u));
      if (typeof stroomUurStap === 'function' && s !== stroomUurOffset) stroomUurStap(s - stroomUurOffset);
    } catch (e) {}
    const noot = [];
    if (u < -6) noot.push('wind toont −6 u');
    $('vk-tijd-noot').textContent = noot.length ? 'Let op: ' + noot.join('; ') + '.' : 'Geldt voor stroom, getij, wind en de dieptes op de Waddenkaart.';
  }
  schuif.addEventListener('input', () => { $('vk-tijd-label').textContent = tijdTekst(+schuif.value); });
  schuif.addEventListener('change', () => zetTijd(+schuif.value));
  $('vk-tijd-nu').addEventListener('click', () => { schuif.value = 0; zetTijd(0); });

  // ── FASE 1: LAGEN IN GROEPEN + VOORKEUZES ─────────────────
  const lagenSec = secties.find(s => secNaam(s) === 'Kaartlagen');
  const lagenInhoud = lagenSec && lagenSec.querySelector(':scope > .menu-inhoud');
  const GROEPEN = [
    ['Ondergrond', ['toggle-overzicht', 'toggle-enc', 'toggle-enc-binnen', 'toggle-ienc', 'toggle-iencgetij', 'toggle-pdok', 'toggle-sat', 'toggle-sea', 'toggle-bathy']],
    ['Navigatie', ['toggle-boeinamen', 'toggle-boeinaamtekst', 'toggle-vastebakens', 'toggle-brtn', 'toggle-ais', 'toggle-ais-varend']],
    ['Wad, getij en weer', ['toggle-dieptestaat', 'toggle-wantijen', 'toggle-stroom', 'toggle-wind', 'toggle-weerbericht']],
    ['Voorzieningen', ['toggle-havens', 'toggle-marrekrite', 'toggle-overijssel', 'toggle-zuidholland', 'toggle-waddenhavens', 'toggle-tank']],
    ['Amsterdam', ['toggle-amsbruggen', 'toggle-amslaag', 'toggle-amsroutes', 'toggle-amsvertel', 'toggle-amsspraak']],
    ['Waarschuwingen', ['toggle-stremmingen', 'toggle-hinder']],
  ];
  const VOORKEUZES = {
    'Wadden':       { 'toggle-overzicht': 0, 'toggle-enc': 0, 'toggle-enc-binnen': 0, 'toggle-sat': 0, 'toggle-sea': 0, 'toggle-ienc': 1, 'toggle-pdok': 0, 'toggle-bathy': 0, 'toggle-boeinamen': 1, 'toggle-vastebakens': 1, 'toggle-dieptestaat': 1, 'toggle-wantijen': 1, 'toggle-stroom': 1, 'toggle-wind': 1, 'toggle-havens': 0, 'toggle-marrekrite': 0, 'toggle-overijssel': 0, 'toggle-zuidholland': 0 , 'toggle-waddenhavens': 1 , 'toggle-ais': 1 , 'toggle-stremmingen': 0 , 'toggle-amsroutes': 0, 'toggle-amsbruggen': 0, 'toggle-amslaag': 0, 'toggle-amsvertel': 0, 'toggle-amsspraak': 0 },
    'Friese meren': { 'toggle-ienc': 0, 'toggle-overzicht': 0, 'toggle-enc': 0, 'toggle-pdok': 1, 'toggle-bathy': 1, 'toggle-boeinamen': 1, 'toggle-vastebakens': 1, 'toggle-dieptestaat': 0, 'toggle-wantijen': 0, 'toggle-stroom': 0, 'toggle-havens': 1, 'toggle-marrekrite': 1, 'toggle-overijssel': 1, 'toggle-tank': 1, 'toggle-stremmingen': 1, 'toggle-zuidholland': 0 , 'toggle-waddenhavens': 0 , 'toggle-ais': 1 , 'toggle-amsroutes': 0, 'toggle-amsbruggen': 0 },
    'IJsselmeer':   { 'toggle-ienc': 0, 'toggle-overzicht': 1, 'toggle-enc': 0, 'toggle-pdok': 0, 'toggle-bathy': 0, 'toggle-boeinamen': 1, 'toggle-vastebakens': 1, 'toggle-dieptestaat': 0, 'toggle-wantijen': 0, 'toggle-stroom': 0, 'toggle-wind': 1, 'toggle-havens': 0, 'toggle-marrekrite': 0, 'toggle-overijssel': 0, 'toggle-tank': 1, 'toggle-zuidholland': 0 , 'toggle-waddenhavens': 0 , 'toggle-ais': 1 , 'toggle-stremmingen': 1 , 'toggle-amsroutes': 0, 'toggle-amsbruggen': 0 },
    'Binnenwateren': { 'toggle-ienc': 0, 'toggle-enc': 0, 'toggle-enc-binnen': 0, 'toggle-pdok': 0, 'toggle-sat': 0, 'toggle-sea': 1, 'toggle-bathy': 1, 'toggle-boeinamen': 0, 'toggle-vastebakens': 0, 'toggle-ais': 1, 'toggle-dieptestaat': 0, 'toggle-wantijen': 0, 'toggle-stroom': 0, 'toggle-wind': 0, 'toggle-havens': 0, 'toggle-marrekrite': 0, 'toggle-overijssel': 0, 'toggle-zuidholland': 1, 'toggle-tank': 1, 'toggle-stremmingen': 1 , 'toggle-waddenhavens': 0 , 'toggle-amsroutes': 0, 'toggle-amsbruggen': 0 },
    'Zee(land)':    { 'toggle-ienc': 1, 'toggle-overzicht': 0, 'toggle-enc': 0, 'toggle-enc-binnen': 0, 'toggle-sat': 0, 'toggle-sea': 0, 'toggle-pdok': 0, 'toggle-bathy': 0, 'toggle-boeinamen': 1, 'toggle-vastebakens': 0, 'toggle-dieptestaat': 1, 'toggle-wantijen': 0, 'toggle-stroom': 1, 'toggle-wind': 1, 'toggle-havens': 0, 'toggle-marrekrite': 0, 'toggle-overijssel': 0, 'toggle-zuidholland': 0 , 'toggle-waddenhavens': 0 , 'toggle-ais': 1 , 'toggle-stremmingen': 1 , 'toggle-amsroutes': 0, 'toggle-amsbruggen': 0 },
    'Amsterdam':    { 'toggle-ienc': 0, 'toggle-overzicht': 0, 'toggle-enc': 0, 'toggle-enc-binnen': 0, 'toggle-pdok': 0, 'toggle-sat': 0, 'toggle-sea': 0, 'toggle-bathy': 0, 'toggle-boeinamen': 0, 'toggle-vastebakens': 0, 'toggle-dieptestaat': 0, 'toggle-wantijen': 0, 'toggle-stroom': 0, 'toggle-wind': 0, 'toggle-havens': 1, 'toggle-marrekrite': 0, 'toggle-overijssel': 0, 'toggle-zuidholland': 0, 'toggle-waddenhavens': 0, 'toggle-tank': 1, 'toggle-ais': 1, 'toggle-stremmingen': 1, 'toggle-amsroutes': 1, 'toggle-amsbruggen': 1, 'toggle-amsvertel': 1 },
  };
  // Bij deze voorkeuzes ook de kaart naar het gebied verplaatsen
  const GEBIED = {
    'Wadden':     [[52.92, 4.72], [53.58, 7.05]],
    'IJsselmeer': [[52.45, 5.02], [53.08, 5.95]],
    'Friese meren': [[52.84, 5.40], [53.22, 6.10]],
    'Binnenwateren': [[51.83, 4.34], [52.22, 5.10]],
    'Zee(land)':  [[51.25, 3.35], [51.80, 4.30]],
    'Amsterdam':  [[52.355, 4.86], [52.385, 4.93]],
  };
  function zetLaag(id, aan) {
    const cb = $(id);
    if (!cb || cb.checked === !!aan) return;
    cb.checked = !!aan;
    cb.dispatchEvent(new Event('change', { bubbles: true }));
  }
  if (lagenInhoud) {
    const rijVan = id => { const cb = $(id); return cb ? cb.closest('.toggle-row') : null; };
    // Elk los element (legenda, status) hoort bij de schakelaar ervoor
    const kinderen = Array.from(lagenInhoud.children);
    const bijRij = new Map();
    let vorige = null;
    kinderen.forEach(k => {
      if (k.classList.contains('toggle-row')) { vorige = k; bijRij.set(k, []); }
      else if (vorige) bijRij.get(vorige).push(k);
    });
    // Voorkeuzes
    const vk = document.createElement('div');
    vk.className = 'vk-voorkeuzes';
    vk.innerHTML = '<div class="vk-groepkop">Snel kiezen</div>';
    const rij = document.createElement('div'); rij.className = 'vk-voorkeuze-knoppen';
    Object.keys(VOORKEUZES).forEach(naam => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn btn-ghost'; b.textContent = naam;
      b.addEventListener('click', () => {
        Object.entries(VOORKEUZES[naam]).forEach(([id, aan]) => zetLaag(id, aan));
        opslaan('vaarkaart_voorkeuze', naam);
        if (typeof sgKeuze === 'function' && sgKeuze() !== 'auto') sgKies('auto');   // getijstation gaat mee naar het nieuwe gebied
        if (GEBIED[naam]) {
          if (volgModus !== 'vrij') zetVolg('vrij', false);
          if (naam === 'Amsterdam') map.setView(L.latLngBounds(GEBIED[naam]).getCenter(), 15);
          else if (naam === 'Friese meren') map.setView(L.latLngBounds(GEBIED[naam]).getCenter(), 12);
          else if (naam === 'Wadden') map.setView([53.18, 5.37], 12);   // Harlingen, zoom 12
          else map.fitBounds(GEBIED[naam]);
          if (telefoon.matches) zetPaneel(false);
        }
        rij.querySelectorAll('button').forEach(x => x.classList.toggle('actief', x === b));
        if (typeof notify === 'function') notify('Kaartlagen voor ' + naam);
      });
      if ((lees('vaarkaart_voorkeuze', '') === 'Zee' ? 'Zee(land)' : lees('vaarkaart_voorkeuze', '')) === naam) b.classList.add('actief');
      rij.appendChild(b);
    });
    vk.appendChild(rij);
    lagenInhoud.insertBefore(vk, lagenInhoud.firstChild);
    GROEPEN.forEach(([titel, ids]) => {
      const g = document.createElement('div');
      g.className = 'vk-lagengroep';
      g.innerHTML = '<div class="vk-groepkop">' + titel + '</div>';
      ids.forEach(id => {
        const r = rijVan(id); if (!r) return;
        g.appendChild(r);
        (bijRij.get(r) || []).forEach(x => g.appendChild(x));
      });
      // Onder Amsterdam: link naar de bestellijst van de Vaarwijzer
      if (titel === 'Amsterdam') {
        const bestel = document.createElement('a');
        bestel.href = 'bestellijst.html';
        bestel.target = '_blank';
        bestel.rel = 'noopener';
        bestel.className = 'btn btn-ghost';
        bestel.style.cssText = 'display:block;margin-top:8px;padding:8px 4px;font-size:12px;text-decoration:none;text-align:center;';
        bestel.textContent = '🛒 Bestel de vaarwijzer';
        g.appendChild(bestel);
      }
      if (g.children.length > 1) lagenInhoud.appendChild(g);
    });
    // Wat overblijft (onbekende schakelaars) achteraan houden
    kinderen.forEach(k => { if (k.parentElement === lagenInhoud && k.classList.contains('toggle-row')) lagenInhoud.appendChild(k); });
    // Handmatig wijzigen = geen voorkeuze meer actief
    lagenInhoud.addEventListener('change', e => {
      if (!e.isTrusted) return;
      opslaan('vaarkaart_voorkeuze', '');
      rij.querySelectorAll('button').forEach(x => x.classList.remove('actief'));
    });
  }

  // ── FASE 1: STATUSBALK OP DE KAART ────────────────────────
  const balk = document.createElement('div');
  balk.id = 'vk-status';
  balk.innerHTML =
    '<span class="vk-s" id="vk-s-snel" title="Snelheid over de grond">-- kn</span>' +
    '<span class="vk-s" id="vk-s-koers" title="Koers over de grond (COG)">COG ---°</span>' +
    '<span class="vk-s vk-klik" id="vk-s-getij" title="Volgend hoog- of laagwater — tik voor getij">HW --:--</span>' +
    '<span class="vk-s vk-waarsch vk-klik" id="vk-s-waarsch" style="display:none"></span>';
  kaartEl.appendChild(balk);
  L.DomEvent.disableClickPropagation(balk);
  $('vk-s-getij').addEventListener('click', () => kiesTab('getij', true));
  $('vk-s-waarsch').addEventListener('click', () => {
    kiesTab('route', true);
    if (_waarschTekst && typeof notify === 'function') notify(_waarschTekst);
  });

  let _extremen = [];
  const _oudToonExtremen = window.toonExtremen;
  if (typeof _oudToonExtremen === 'function') {
    window.toonExtremen = function (ext, nu) {
      try { _extremen = (ext || []).filter(e => e && e.tijd instanceof Date); } catch (e) {}
      werkGetijBij();
      return _oudToonExtremen.apply(this, arguments);
    };
  }
  // volgende hoog- of laagwater vanaf nu: uit de hele getijreeks van het station, dus ook na middernacht (de lijst bij Getij is maar één dag)
  let _hwNr = 0;
  async function werkGetijBij() {
    const el = $('vk-s-getij'), nr = ++_hwNr;
    let ext = _extremen, st = null;
    try {
      const p = sgPositie(); st = p && dichtstbijzijndStation(p.lat, p.lon);
      const rk = st && await getijReeks(st.code);
      if (rk && rk.length) ext = rk;
    } catch (e) {}
    if (nr !== _hwNr) return;
    el.title = 'Volgend hoog- of laagwater' + (st ? ' in ' + st.naam : '') + ' — tik voor getij';
    const nu = Date.now();
    const v = ext.filter(e => e.tijd.getTime() > nu).sort((a, b) => a.tijd - b.tijd)[0];
    if (!v) { el.textContent = 'HW --:--'; return; }
    el.innerHTML = (v.type === 'hoog' ? '▲ HW ' : '▼ LW ') + tijd(v.tijd) + ' <small>over ' + duur((v.tijd - nu) / 60000) + '</small>';
  }
  setInterval(werkGetijBij, 60000);
  setTimeout(werkGetijBij, 1500);
  let _hwWacht = null;
  map.on('moveend', () => { clearTimeout(_hwWacht); _hwWacht = setTimeout(werkGetijBij, 400); });

  // Waarschuwingen langs de route: te lage bruggen en stremmingen
  let _waarschRoute = null, _waarschTekst = '';
  function afstandTotLijn(p, lijn) {
    const kx = 111320 * Math.cos(p[0] * Math.PI / 180), ky = 110540;
    let best = Infinity;
    for (let i = 1; i < lijn.length; i++) {
      const ax = (lijn[i - 1][1] - p[1]) * kx, ay = (lijn[i - 1][0] - p[0]) * ky;
      const bx = (lijn[i][1] - p[1]) * kx, by = (lijn[i][0] - p[0]) * ky;
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
      const x = ax + t * dx, y = ay + t * dy, d = Math.sqrt(x * x + y * y);
      if (d < best) best = d;
    }
    return best;
  }
  async function werkWaarschuwingenBij(r) {
    const el = $('vk-s-waarsch');
    const items = [];
    (r.bruggen || []).filter(b => b.status === 'te laag').forEach(b =>
      items.push('⛔ ' + b.naam + ' te laag (' + (b.h != null ? komma(b.h.toFixed(2)) + ' m' : '?') + ')'));
    try {
      if (typeof laadStremmingen === 'function') {
        const d = await laadStremmingen();
        const nuMin = Date.now() / 60000;
        if (d && d.berichten) d.berichten.forEach(b => {
          if (!b.blok || b.code === 'NOLIM' || (b.tot && b.tot < nuMin) || !b.p || !b.p.length) return;
          if (b.p.some(p => afstandTotLijn(p, r.lijn) < 250))
            items.push('⛔ Stremming ' + (b.loc || b.vw || '') + (b.van > nuMin ? ' (vanaf ' + new Date(b.van * 60000).toLocaleDateString('nl-NL') + ')' : ''));
        });
      }
    } catch (e) {}
    if (r !== _waarschRoute) return;
    _waarschTekst = items.join(' · ');
    el.style.display = items.length ? '' : 'none';
    el.textContent = '⚠ ' + items.length;
    el.title = items.join('\n');
  }

  // ── FASE 1: KAARTKNOPPEN RECHTS (lagen, volgen) ───────────
  const VOLG = ['vrij', 'volgen', 'koers'];
  let volgModus = lees('vaarkaart_volgen', instellingen.orientatie === 'course' ? 'koers' : 'vrij');
  if (!VOLG.includes(volgModus)) volgModus = 'vrij';
  let volgKnop = null;
  const KnoppenCtl = L.Control.extend({
    options: { position: 'topright' },
    onAdd: function () {
      const d = L.DomUtil.create('div', 'leaflet-bar vk-knoppen');
      const lagen = L.DomUtil.create('a', 'vk-knop', d);
      lagen.href = '#'; lagen.title = 'Kaartlagen'; lagen.innerHTML = '🗂';
      const zoek = L.DomUtil.create('a', 'vk-knop', d);
      zoek.href = '#'; zoek.title = 'Zoek plaats, adres, water of haven'; zoek.innerHTML = '🔍';
      L.DomEvent.on(zoek, 'click', e => { L.DomEvent.preventDefault(e); vkZoekOpen(); });
      volgKnop = L.DomUtil.create('a', 'vk-knop', d);
      volgKnop.href = '#';
      // Schermvullend (computer, tablet, Android); op de iPhone kan een webapp dat niet
      const de = document.documentElement;
      if (document.fullscreenEnabled || document.webkitFullscreenEnabled) {
        const vol = L.DomUtil.create('a', 'vk-knop', d);
        vol.href = '#';
        const zet = () => { const aan = !!(document.fullscreenElement || document.webkitFullscreenElement); vol.innerHTML = aan ? '🗗' : '⛶'; vol.title = aan ? 'Schermvullend uit (Esc)' : 'Schermvullend (F11)'; };
        zet();
        L.DomEvent.on(vol, 'click', e => {
          L.DomEvent.preventDefault(e);
          if (document.fullscreenElement || document.webkitFullscreenElement) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
          else { const r = (de.requestFullscreen || de.webkitRequestFullscreen).call(de); if (r && r.catch) r.catch(() => {}); }
        });
        ['fullscreenchange', 'webkitfullscreenchange'].forEach(ev => document.addEventListener(ev, () => { zet(); setTimeout(() => map.invalidateSize(), 200); }));
      }
      L.DomEvent.on(lagen, 'click', e => { L.DomEvent.preventDefault(e); kiesTab('kaart', true); });
      L.DomEvent.on(volgKnop, 'click', e => { L.DomEvent.preventDefault(e); zetVolg(VOLG[(VOLG.indexOf(volgModus) + 1) % 3], true); });
      L.DomEvent.disableClickPropagation(d);
      return d;
    }
  });
  new KnoppenCtl().addTo(map);

  // ── ZOEKEN OP PLAATS, ADRES, WATER OF HAVEN ───────────────
  // Plaatsen en adressen: PDOK Locatieserver; meren en wateren: OpenStreetMap (Nominatim); havens: eigen lijst.
  let zoekPaneel = null, zoekTimer = null, zoekVolg = 0, zoekMarker = null;
  const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function vkZoekOpen() {
    if (!zoekPaneel) {
      zoekPaneel = document.createElement('div');
      zoekPaneel.id = 'vk-zoek';
      zoekPaneel.innerHTML = '<div class="vk-zoek-rij"><input type="search" id="vk-zoek-in" placeholder="Plaats, adres, meer of haven…" autocomplete="off" enterkeyhint="search"><button type="button" id="vk-zoek-dicht" title="Sluiten">✕</button></div><div id="vk-zoek-lijst"></div>';
      document.body.appendChild(zoekPaneel);
      L.DomEvent.disableClickPropagation(zoekPaneel); L.DomEvent.disableScrollPropagation(zoekPaneel);
      const inp = zoekPaneel.querySelector('#vk-zoek-in');
      inp.addEventListener('input', () => { clearTimeout(zoekTimer); zoekTimer = setTimeout(() => vkZoek(inp.value), 300); });
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') { const eerste = zoekPaneel.querySelector('.vk-zoek-item'); if (eerste) eerste.click(); } if (e.key === 'Escape') vkZoekDicht(); });
      zoekPaneel.querySelector('#vk-zoek-dicht').addEventListener('click', vkZoekDicht);
    }
    zoekPaneel.style.display = 'block';
    const inp = zoekPaneel.querySelector('#vk-zoek-in'); inp.focus(); inp.select();
  }
  function vkZoekDicht() { if (zoekPaneel) zoekPaneel.style.display = 'none'; }
  window.vkZoekOpen = vkZoekOpen;
  // havens uit de eigen lijst: alle woorden moeten voorkomen ("oudeschild jachthaven", "jachthaven den oever")
  function zoekHavens(q, max) {
    const w = q.toLowerCase().split(/\s+/).filter(Boolean), uit = [];
    try { (typeof HAVENS !== 'undefined' ? HAVENS : []).filter(h => {
        const t = (h.naam + ' ' + (h.type || '') + ' ' + (h.vaarweg || '')).toLowerCase(); return h.naam && w.every(x => t.includes(x)); })
      .sort((a, b) => (a.naam.toLowerCase().startsWith(w[0]) ? 0 : 1) - (b.naam.toLowerCase().startsWith(w[0]) ? 0 : 1))
      .slice(0, max || 5).forEach(h => uit.push({ naam: h.naam, soort: h.type ? String(h.type).toLowerCase() : 'haven', lat: h.lat, lon: h.lon, z: 15, haven: 1 })); } catch (e) {}
    return uit;
  }
  // plaatsen en wateren (PDOK en OpenStreetMap); ook gebruikt door de routeplanner
  async function zoekBuiten(q, ql, gezien) {
    const pdok = fetch('https://api.pdok.nl/bzk/locatieserver/search/v3_1/free?q=' + encodeURIComponent(q) +
      '&fq=type:(woonplaats OR gemeente OR weg OR adres OR postcode)&fl=weergavenaam,type,centroide_ll&rows=7')
      .then(r => r.json()).then(j => (j.response && j.response.docs || []).map(d => {
        const m = /POINT\(([-\d.]+) ([-\d.]+)\)/.exec(d.centroide_ll || ''); if (!m) return null;
        return { naam: d.weergavenaam, soort: { woonplaats: 'plaats', gemeente: 'gemeente', weg: 'straat', adres: 'adres', postcode: 'postcode' }[d.type] || d.type,
          lat: +m[2], lon: +m[1], z: d.type === 'gemeente' ? 12 : d.type === 'woonplaats' ? 13 : 16 }; }).filter(Boolean)).catch(() => []);
    const osm = fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=nl,be,de&limit=6&accept-language=nl&q=' + encodeURIComponent(q))
      .then(r => r.json()).then(a => a.filter(x => ['natural', 'waterway', 'water', 'leisure', 'place', 'harbour'].includes(x.category) || /water|bay|strait|lake|river|canal|marina|harbour|island|islet/.test(x.type))
        .map(x => ({ naam: x.display_name.split(',').slice(0, 3).join(','), soort: { lake: 'meer', water: 'water', river: 'rivier', canal: 'kanaal', bay: 'baai', strait: 'zeegat', marina: 'jachthaven', island: 'eiland', islet: 'eiland', harbour: 'haven' }[x.type] || 'water',
          lat: +x.lat, lon: +x.lon, z: ['lake', 'water', 'bay', 'island'].includes(x.type) ? 12 : 14 }))).catch(() => []);
    const [a, b] = await Promise.all([pdok, osm]), uit = [];
    [...b, ...a].forEach(x => { const k = x.naam.toLowerCase(); if (!gezien.has(k)) { gezien.add(k); uit.push(x); } });
    const rang = x => (x.naam.toLowerCase() === ql ? 0 : x.naam.toLowerCase().startsWith(ql) ? 1 : 2) * 2 + (['plaats', 'gemeente', 'meer', 'water', 'jachthaven', 'haven'].includes(x.soort) ? 0 : 1);
    uit.sort((x, y) => rang(x) - rang(y));
    return uit;
  }
  window.vkZoekHavens = zoekHavens;
  window.vkZoekBuiten = q => { q = q.trim(); return zoekBuiten(q, q.toLowerCase(), new Set()); };
  async function vkZoek(q) {
    q = q.trim(); const lijst = zoekPaneel.querySelector('#vk-zoek-lijst'); const volg = ++zoekVolg;
    if (q.length < 2) { lijst.innerHTML = ''; return; }
    const ql = q.toLowerCase(), uit = zoekHavens(q, 5);
    lijst.innerHTML = vkZoekHtml(uit) + '<div class="vk-zoek-leeg">Zoeken…</div>';
    const buiten = await zoekBuiten(q, ql, new Set(uit.map(x => x.naam.toLowerCase())));
    if (volg !== zoekVolg) return;
    uit.push(...buiten);
    lijst.innerHTML = uit.length ? vkZoekHtml(uit) : '<div class="vk-zoek-leeg">Niets gevonden</div>';
  }
  function vkZoekHtml(uit) {
    window._vkZoekUit = uit;
    return uit.map((x, i) => `<div class="vk-zoek-item" onclick="vkZoekGa(${i})"><span>${esc(x.naam)}</span><small>${esc(x.soort)}</small></div>`).join('');
  }
  window.vkZoekGa = function (i) {
    const x = (window._vkZoekUit || [])[i]; if (!x) return;
    if (volgModus !== 'vrij') zetVolg('vrij', false);
    map.setView([x.lat, x.lon], x.z || 14);
    if (zoekMarker) map.removeLayer(zoekMarker);
    const naam = esc(x.naam).replace(/'/g, '');
    zoekMarker = L.marker([x.lat, x.lon], { zIndexOffset: 900 }).addTo(map)
      .bindPopup(`<b>${esc(x.naam)}</b><br><small>${esc(x.soort)}</small><br><button onclick="rpRouteHierheen(${x.lat},${x.lon},'${naam}')" style="margin-top:6px;padding:4px 10px;border:none;border-radius:6px;background:#1d7fa8;color:#fff;font-weight:600;cursor:pointer">Route hierheen</button> <button onclick="vkZoekWeg()" style="margin-top:6px;padding:4px 10px;border:1px solid #ccc;border-radius:6px;background:#fff;cursor:pointer">Weghalen</button>`).openPopup();
    vkZoekDicht();
    if (telefoon.matches && paneelOpen) zetPaneel(false);
  };
  window.vkZoekWeg = function () { if (zoekMarker) { map.removeLayer(zoekMarker); zoekMarker = null; } };
  function zetOrientatie(w) {
    if (instellingen.orientatie === w) return;
    const el = document.querySelector('input[name="orientatie"][value="' + w + '"]');
    if (el) { el.checked = true; if (typeof slaInstellingenOp === 'function') slaInstellingenOp(); }
    else { instellingen.orientatie = w; if (typeof pasOrientatieToe === 'function') pasOrientatieToe(); }
  }
  function zetVolg(m, doorKlik) {
    volgModus = m;
    opslaan('vaarkaart_volgen', m);
    const info = { vrij: ['◎', 'Kaart vrij — tik om je positie te volgen'], volgen: ['⦿', 'Volgt je positie (noord boven) — tik voor koers boven'], koers: ['⮝', 'Volgt je positie, koers boven — tik voor vrij'] }[m];
    if (volgKnop) { volgKnop.innerHTML = info[0]; volgKnop.title = info[1]; volgKnop.classList.toggle('aan', m !== 'vrij'); }
    zetOrientatie(m === 'koers' ? 'course' : 'north');
    if (doorKlik) {
      if (m !== 'vrij' && typeof posMarker !== 'undefined' && posMarker) map.setView(posMarker.getLatLng(), Math.max(map.getZoom(), 14));
      else if (m !== 'vrij' && typeof notify === 'function') notify('Nog geen GPS-positie — de kaart volgt zodra die er is');
      if (typeof notify === 'function') notify({ vrij: 'Kaart vrij', volgen: 'Positie volgen', koers: 'Positie volgen, koers boven' }[m]);
    }
  }
  zetVolg(volgModus, false);
  map.on('dragstart', () => { if (volgModus !== 'vrij') zetVolg('vrij', false); });
  // Instelling "oriëntatie" gewijzigd in Instellingen → knop meenemen
  document.querySelectorAll('input[name="orientatie"]').forEach(el => el.addEventListener('change', () => {
    if (instellingen.orientatie === 'course' && volgModus !== 'koers') { volgModus = 'koers'; zetVolg('koers', false); }
    if (instellingen.orientatie !== 'course' && volgModus === 'koers') zetVolg('volgen', false);
  }));

  // ── FASE 3: NAVIGATIEBALK TIJDENS EEN ROUTE ───────────────
  const nav = document.createElement('div');
  nav.id = 'vk-nav';
  nav.style.display = 'none';
  nav.innerHTML = '<div class="vk-nav-hoofd" id="vk-nav-hoofd"></div><div class="vk-nav-sub" id="vk-nav-sub"></div><button type="button" id="vk-nav-x" title="Navigatiebalk verbergen">×</button>';
  kaartEl.appendChild(nav);
  L.DomEvent.disableClickPropagation(nav);
  let _route = null, _cum = null, _bruggenS = [], _navVerborgen = false, _pos = null, _navInfo = null;
  $('vk-nav-x').addEventListener('click', () => { _navVerborgen = true; nav.style.display = 'none'; });
  nav.addEventListener('click', e => { if (e.target.id !== 'vk-nav-x') kiesTab('route', true); });

  function projecteer(p, lijn, cum) {
    const kx = 111320 * Math.cos(p[0] * Math.PI / 180), ky = 110540;
    let best = { d: Infinity, s: 0 };
    for (let i = 1; i < lijn.length; i++) {
      const ax = (lijn[i - 1][1] - p[1]) * kx, ay = (lijn[i - 1][0] - p[0]) * ky;
      const bx = (lijn[i][1] - p[1]) * kx, by = (lijn[i][0] - p[0]) * ky;
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
      const x = ax + t * dx, y = ay + t * dy, d = Math.sqrt(x * x + y * y);
      if (d < best.d) best = { d, s: cum[i - 1] + t * (cum[i] - cum[i - 1]) };
    }
    return best;
  }
  function nieuweRoute(r) {
    _route = r; _navVerborgen = false;
    const l = r.lijn; _cum = [0];
    for (let i = 1; i < l.length; i++) {
      const kx = 111320 * Math.cos(l[i][0] * Math.PI / 180);
      _cum.push(_cum[i - 1] + Math.hypot((l[i][1] - l[i - 1][1]) * kx, (l[i][0] - l[i - 1][0]) * 110540));
    }
    _bruggenS = (r.bruggen || []).map(b => ({ b, s: projecteer(b.p, l, _cum).s })).sort((a, b) => a.s - b.s);
    _waarschRoute = r;
    werkWaarschuwingenBij(r);
    werkNavBij();
  }
  function routeActief() {
    return typeof rpLaatsteRoute !== 'undefined' && rpLaatsteRoute && rpLaatsteRoute.lijn &&
      typeof rpRouteGeom !== 'undefined' && rpRouteGeom === rpLaatsteRoute.lijn;
  }
  function werkNavBij() {
    if (!routeActief()) {
      _navInfo = null;
      if (_route) { _route = null; _waarschRoute = null; $('vk-s-waarsch').style.display = 'none'; }
      nav.style.display = 'none'; return;
    }
    if (rpLaatsteRoute !== _route) { nieuweRoute(rpLaatsteRoute); return; }
    if (!_pos || _navVerborgen) { nav.style.display = 'none'; return; }
    const pr = projecteer([_pos.lat, _pos.lon], _route.lijn, _cum);
    if (pr.d > 2000) { nav.style.display = 'none'; _navInfo = null; return; }
    const totaal = _cum[_cum.length - 1], rest = Math.max(0, totaal - pr.s);
    const boot = _route.boot || { kn: 5 };
    const v = _pos.speed > 0.5 ? _pos.speed : boot.kn * 0.514444;
    const eta = new Date(Date.now() + rest / v * 1000);
    const volgende = _bruggenS.find(x => x.s > pr.s + 30);
    let hoofd;
    if (volgende) {
      const b = volgende.b;
      const st = { 'ok': '<span class="ok">past</span>', 'open': '<span class="let">moet open</span>', 'te laag': '<span class="nee">te laag!</span>', 'onbekend': '<span class="let">hoogte onbekend</span>' }[b.status] || '';
      hoofd = 'Volgende: <b>' + b.naam + '</b> ' + formatAfstand(volgende.s - pr.s) + ' ' + eenheidAfstand() +
        (b.h != null ? ' · H ' + komma(b.h.toFixed(1)) + ' m' : '') + ' · ' + st;
    } else {
      hoofd = 'Geen bruggen meer tot de bestemming';
    }
    _navInfo = { volgende: volgende ? volgende.b : null, afst: volgende ? volgende.s - pr.s : null, rest, eta, naast: pr.d };
    $('vk-nav-hoofd').innerHTML = hoofd;
    $('vk-nav-sub').innerHTML = 'Nog <b>' + formatAfstand(rest) + ' ' + eenheidAfstand() + '</b> · ETA <b>' + tijd(eta) + '</b> (' + duur(rest / v / 60) + ')' +
      (pr.d > 150 ? ' · <span class="nee">' + Math.round(pr.d) + ' m naast de route</span>' : '');
    nav.style.display = '';
  }
  setInterval(werkNavBij, 3000);

  // ── HORLOGE: MELDING OP DE TELEFOON, GESPIEGELD NAAR GALAXY WATCH / WEAR OS ──
  let horlogeAan = lees('vaarkaart_horloge', '') === '1', _laatsteMelding = 0, _laatsteWaarsch = '';
  (function instellingHorloge() {
    const groep = document.getElementById('inst-naamzoom') && document.getElementById('inst-naamzoom').closest('.setting-group');
    if (!groep) return;
    const g = document.createElement('div');
    g.className = 'setting-group';
    g.innerHTML = '<div class="setting-group-title">Horloge</div>' +
      '<div class="setting-option" style="display:grid;grid-template-columns:1fr auto;gap:8px 10px;align-items:center;">' +
      '<div><div class="setting-label">Melding voor je horloge</div><div class="setting-sublabel">Toont snelheid, COG, volgende brug, ETA en getij in een melding op de telefoon; die verschijnt vanzelf op een gekoppeld horloge (Galaxy Watch, Wear OS). Werkt zolang VaarKaart op de telefoon open staat.</div></div>' +
      '<label class="toggle"><input type="checkbox" id="inst-horloge"' + (horlogeAan ? ' checked' : '') + '><span class="slider"></span></label></div>';
    groep.parentNode.insertBefore(g, groep.nextSibling);
    $('inst-horloge').addEventListener('change', async e => {
      if (e.target.checked) {
        if (!('Notification' in window) || !navigator.serviceWorker) { e.target.checked = false; notify('Meldingen worden op dit apparaat niet ondersteund'); return; }
        const p = await Notification.requestPermission();
        if (p !== 'granted') { e.target.checked = false; notify('Geen toestemming voor meldingen — zet die aan in de instellingen van je telefoon'); return; }
        horlogeAan = true; opslaan('vaarkaart_horloge', '1');
        _laatsteMelding = 0; werkHorlogeBij(true);
        notify('Horlogemelding aan');
      } else {
        horlogeAan = false; opslaan('vaarkaart_horloge', '');
        try { const reg = await navigator.serviceWorker.ready; (await reg.getNotifications({ tag: 'vaarkaart-horloge' })).forEach(n => n.close()); } catch (err) {}
      }
    });
  })();
  async function werkHorlogeBij(direct) {
    if (!horlogeAan || !('Notification' in window) || Notification.permission !== 'granted') return;
    const nu = Date.now();
    if (!direct && nu - _laatsteMelding < 15000) return;
    _laatsteMelding = nu;
    const snel = $('vk-s-snel').textContent, koers = $('vk-s-koers').textContent;
    const regels = [];
    let waarsch = '';
    if (_navInfo) {
      const v = _navInfo.volgende;
      if (v) {
        const st = { 'ok': 'past', 'open': 'moet open', 'te laag': 'TE LAAG', 'onbekend': 'hoogte ?' }[v.status] || '';
        regels.push(v.naam + ' ' + formatAfstand(_navInfo.afst) + ' ' + eenheidAfstand() + (v.h != null ? ' · H ' + komma(v.h.toFixed(1)) : '') + ' · ' + st);
        if ((v.status === 'te laag' || v.status === 'open') && _navInfo.afst < 1500) waarsch = v.naam + ' ' + st;
      }
      regels.push('Nog ' + formatAfstand(_navInfo.rest) + ' ' + eenheidAfstand() + ' · ETA ' + tijd(_navInfo.eta));
      if (_navInfo.naast > 150) { regels.push('⚠ ' + Math.round(_navInfo.naast) + ' m naast de route'); waarsch = waarsch || 'naast de route'; }
    }
    const getij = $('vk-s-getij').textContent.replace(/\s+/g, ' ').trim();
    if (getij && !/--:--/.test(getij)) regels.push(getij);
    const nieuweWaarsch = waarsch && waarsch !== _laatsteWaarsch;
    _laatsteWaarsch = waarsch;
    try {
      const reg = await navigator.serviceWorker.ready;
      await reg.showNotification((waarsch ? '⚠ ' : '') + snel + ' · ' + koers, {
        body: regels.join('\n') || 'VaarKaart',
        tag: 'vaarkaart-horloge', renotify: !!nieuweWaarsch, silent: !nieuweWaarsch,
        vibrate: nieuweWaarsch ? [300, 150, 300] : undefined,
        icon: 'icon-192.png', badge: 'icon-192.png', requireInteraction: true, data: { url: location.href }
      });
    } catch (err) {}
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') werkHorlogeBij(true); });

  // Aangeroepen vanuit onPosition
  window.layoutPositie = function (lat, lon, speed, heading) {
    _pos = { lat, lon, speed: speed == null ? NaN : speed, heading };
    $('vk-s-snel').textContent = (typeof formatSnelheid === 'function' ? formatSnelheid(speed) : '--') + ' ' + eenheidSnelheid();
    $('vk-s-koers').textContent = 'COG ' + (heading != null && !isNaN(heading) && speed > 0.3 ? Math.round(heading).toString().padStart(3, '0') + '°' : '---°');
    if (volgModus !== 'vrij') map.panTo([lat, lon], { animate: true });
    werkNavBij();
    werkHorlogeBij(false);
  };

  // ── EERSTE KEER: WELKOM MET INSTELLINGEN EN HANDLEIDING ──
  function welkom() {
    if (lees('vaarkaart_welkom', '')) return;
    const w = document.createElement('div');
    w.id = 'vk-welkom';
    w.innerHTML =
      '<div class="vk-welkom-kaart">' +
      '<div class="vk-welkom-titel">⚓ Welkom bij VaarKaart</div>' +
      '<p>Stel eerst je boot (diepgang, hoogte, snelheid) en eenheden in en kijk even in de handleiding. Je vindt ze later altijd terug onder <b>☰ Meer</b>.</p>' +
      '<button type="button" class="btn" data-a="inst">⚙ Instellingen</button>' +
      '<button type="button" class="btn" data-a="hand">📖 Handleiding</button>' +
      '<button type="button" class="btn btn-ghost" data-a="lagen">🗂 Kaartlagen kiezen (Wadden, Friese meren, IJsselmeer, Binnenwateren, Zee(land), Amsterdam)</button>' +
      '<button type="button" class="btn btn-ghost vk-welkom-later" data-a="later">Later</button>' +
      '</div>';
    document.body.appendChild(w);
    const sluit = () => { opslaan('vaarkaart_welkom', '1'); w.remove(); };
    w.addEventListener('click', e => {
      const a = e.target.closest('button') ? e.target.closest('button').dataset.a : (e.target === w ? 'later' : '');
      if (!a) return;
      sluit();
      if (a === 'inst' && typeof toggleInstellingen === 'function') toggleInstellingen();
      if (a === 'hand') window.open('handleiding.html', '_blank');
      if (a === 'lagen') kiesTab('kaart', true);
    });
  }

  pasModusToe();
  toonTab(actieveTab);
  setTimeout(welkom, 800);
  werkGetijBij();
})();
