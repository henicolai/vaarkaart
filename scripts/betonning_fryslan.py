#!/usr/bin/env python3
"""Provinciale betonning van Fryslân (publiek domein) -> data/betonning-fryslan.json.
Zelfde rij-indeling als data/betonning.json (zie scripts/betonning.py):
[lat, lon, naam, vorm, kleur, patroon, topteken, toptekenkleur, licht, vaarwater-index, functie, sectoren]
Positie uit X/Y (RD, in cm of mm); de WGS84-geometrie van de dienst ligt ~100 m verschoven.
Seizoensbetonning (vogelrustgebieden 1 okt-1 apr, snelvaargebieden 30 apr-1 okt) alleen in het seizoen.
Marboeien (meerboei) staan al in de Marrekrite-laag en worden overgeslagen."""
import json, os, re, sys, time, urllib.request
from datetime import datetime, timezone, date

URL = ('https://geoportaal.fryslan.nl/arcgis/services/ProvinciaalGeoRegister/PGR2/MapServer/WFSServer'
       '?service=WFS&version=2.0.0&request=GetFeature&typeNames=PGR:Vaarwegmarkeringen&outputFormat=GEOJSON')
UIT = 'data/betonning-fryslan.json'


def rd2wgs(x, y):
    dX = (x - 155000) * 1e-5; dY = (y - 463000) * 1e-5
    N = (3235.65389 * dY - 32.58297 * dX**2 - 0.2475 * dY**2 - 0.84978 * dX**2 * dY - 0.0655 * dY**3
         - 0.01709 * dX**2 * dY**2 - 0.00738 * dX + 0.0053 * dX**4 - 0.00039 * dX**2 * dY**3 + 0.00033 * dX**4 * dY - 0.00012 * dX * dY)
    E = (5260.52916 * dX + 105.94684 * dX * dY + 2.45656 * dX * dY**2 - 0.81885 * dX**3 + 0.05594 * dX * dY**3
         - 0.05607 * dX**3 * dY + 0.01199 * dY - 0.00256 * dX**3 * dY**2 + 0.00128 * dX * dY**4 + 0.00022 * dY**2
         - 0.00022 * dX**2 + 0.00026 * dX**5)
    return 52.15517440 + N / 3600, 5.38720621 + E / 3600


def leeg(v):
    return v is None or str(v).strip() == ''


KLR = {'groen': 'G', 'rood': 'R', 'wit': 'W', 'geel': 'Y'}


def licht(t):
    """'groen Iso 4s Lamp VLB 5X' -> 'Iso G 4s'; 'groen vast' -> 'F G'; 'wit Oc 6s' -> 'Oc 6s'."""
    t = re.sub(r'\s*Lamp.*$', '', (t or '').strip(), flags=re.I)
    if not t:
        return ''
    w = t.split()
    kl = KLR.get(w[0].lower(), '') if w else ''
    rest = w[1:] if kl or w[0].lower() in KLR else w
    if rest and rest[0].lower() == 'vast':
        rest = ['F']
    kar, per = (rest[0] if rest else 'F'), ' '.join(rest[1:])
    s = kar + (' ' + kl if kl and kl != 'W' else '')
    return (s + (' ' + per if per else '')).strip()


TOP = {'spits': 1, 'cilinder': 5, 'bol': 3, 'noord': 13, 'oost': 11, 'zuid': 14, 'west': 10}
KARD = {'noord': ('2,6', 13), 'oost': ('2,6,2', 11), 'zuid': ('6,2', 14), 'west': ('6,2,6', 10)}


def in_seizoen(periode, vandaag):
    p = (periode or '').lower()
    if '1 oktober tot 1 april' in p:
        return vandaag.month >= 10 or vandaag.month < 4
    if '30 april tot 1 oktober' in p:
        return (vandaag.month, vandaag.day) >= (4, 30) and vandaag.month < 10
    return True


def rij(p):
    """Vorm, kleur, patroon, topteken, toptekenkleur, functie uit de provinciale omschrijving."""
    t = (p.get('Type_omschrijving') or '').strip().lower()
    model = (p.get('Model') or '').lower()
    spar = model.startswith('spar')
    tt = TOP.get((p.get('Topteken') or '').strip().lower(), 0)
    if t.startswith('cardinaal boei'):
        k, code = KARD.get(t.split()[-1], ('2,6', 0))
        return 5 if spar else 4, k, 'h', code, '2', ''
    if t in ('boei rood', 'lichtboei rood'):
        return 5 if spar else 2, '3', '', tt, '3' if tt else '', ''
    if t in ('boei groen', 'lichtboei groen'):
        return 5 if spar else 1, '4', '', tt, '4' if tt else '', ''
    if t == 'scheidingsboei rood-groen':
        return 5 if spar else 2, '3,4,3', 'h', tt, '3' if tt else '', ''
    if t == 'scheidingsboei groen-rood':
        return 5 if spar else 1, '4,3,4', 'h', tt, '4' if tt else '', ''
    if t == 'scheidingsboei gelijke vaarwaters':
        return 5 if spar else 3, '3,4,3,4', 'h', tt, '3' if tt else '', ''
    if t == 'aanvullende markering rood-wit':
        return 5 if spar else 2, '3,1,3,1', 'h', tt, '3' if tt else '', ''
    if t == 'aanvullende markering groen-wit':
        return 5 if spar else 1, '4,1,4,1', 'h', tt, '4' if tt else '', ''
    if t.startswith('bijzondere markering'):
        vorm = 2 if t.endswith('stomp') else 1 if t.endswith('spits') else 5
        return vorm, '6', '', tt, '6' if tt else '', ''
    if t.startswith('landbaken'):
        return 11, '4' if 'groen' in t else '3', '', tt, '', 'Landbaken'
    if t.startswith('lichtopstand'):
        return 10, '4' if 'groen' in t else '3', '', tt, '', 'Lichtopstand'
    if t.startswith('havenlicht'):
        return 10, '4' if 'groen' in t else '3', '', tt, '', 'Havenlicht'
    if t.startswith('geleidelicht'):
        return 10, '1', '', tt, '', 'Geleidelicht'
    if t.startswith('staak'):
        return 11, '', '', tt, '', 'Staak'
    return None


def main():
    d = None
    for poging in range(4):
        try:
            req = urllib.request.Request(URL, headers={'User-Agent': 'VaarKaart (github.com/henicolai/vaarkaart)'})
            with urllib.request.urlopen(req, timeout=180) as r:
                d = json.load(r); break
        except Exception as e:  # noqa
            print('mislukt', e, file=sys.stderr); time.sleep(20)
    if not d:
        print('::warning::Geoportaal Fryslân niet bereikbaar; bestaand bestand blijft staan.'); return
    vandaag = date.today()
    vaarwateren, idx, rijen, overgeslagen = [], {}, [], {}
    for f in d.get('features', []):
        p = f.get('properties') or {}
        t = (p.get('Type_omschrijving') or '').strip().lower()
        if t == 'meerboei' or not in_seizoen(p.get('Periode_VM'), vandaag):
            continue
        r = rij(p)
        if not r:
            overgeslagen[t] = overgeslagen.get(t, 0) + 1
            continue
        try:
            x, y = float(p['X']), float(p['Y'])
            while x > 300000: x /= 10            # X/Y staan in de dienst met wisselende schaal (cm of mm)
            while y > 650000: y /= 10
            lat, lon = rd2wgs(x, y)
        except (KeyError, TypeError, ValueError):
            continue
        if not (52.7 < lat < 53.6 and 4.8 < lon < 6.5):
            continue
        naam = (p.get('Naam') or '').strip()
        naam = re.sub(r'^Lichtboei\s+', '', naam, flags=re.I)
        if naam.lower() in ('geen', '-'):
            naam = ''
        vw = (p.get('VAARWEGNAAM') or '').strip() or (p.get('GEBIED') or '').strip()
        if vw not in idx:
            idx[vw] = len(vaarwateren); vaarwateren.append(vw)
        vorm, kleur, pat, tt, ttk, functie = r
        rijen.append([round(lat, 6), round(lon, 6), naam[:40], vorm, kleur, pat, tt, ttk,
                      licht(p.get('Licht')), idx[vw], functie, ''])
    if overgeslagen:
        print('niet herkend:', overgeslagen)
    if len(rijen) < 500:
        print('::warning::Te weinig provinciale boeien (%d); bestaand bestand blijft staan.' % len(rijen)); return
    os.makedirs('data', exist_ok=True)
    json.dump({'gemaakt': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
               'bron': 'Provincie Fryslân, vaarwegmarkeringen (publiek domein)',
               'vaarwateren': vaarwateren, 'boeien': rijen},
              open(UIT, 'w'), ensure_ascii=False, separators=(',', ':'))
    print(len(rijen), 'provinciale boeien en bakens')


if __name__ == '__main__':
    main()
