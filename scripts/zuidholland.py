#!/usr/bin/env python3
"""Vaarwegen provincie Zuid-Holland (geodata.zuid-holland.nl, WFS verkeer) -> data/zuidholland.json
- plaatsen: openbare lig-/wachtplaatsen en loswallen  [lat, lon, object, doelgroep, locatie, beperking, capaciteit]
- steigers: overnachtings- en aanlegsteigers           [lat, lon, type, gebruik]
- snelheid: max snelheid per traject                   [[lijn], km/u, vaarweg, van, tot]
- vaarweg:  vaarstrook-as met profiel                  [[lijn], naam, leggerdiepte, max diepgang, CEMT, maatgevend schip]
"""
import json, os, re, sys, time, urllib.request
from datetime import datetime, timezone
sys.path.insert(0, os.path.dirname(__file__))
from overijssel import vereenvoudig, lijnen, tekst  # noqa: E402

WFS = ('https://geodata.zuid-holland.nl/geoserver/verkeer/wfs?service=WFS&version=2.0.0'
       '&request=GetFeature&typeNames=verkeer:{}&outputFormat=application/json&srsName=EPSG:4326')


def haal(laag):
    for _ in range(4):
        try:
            req = urllib.request.Request(WFS.format(laag), headers={'User-Agent': 'VaarKaart (github.com/henicolai/vaarkaart)'})
            with urllib.request.urlopen(req, timeout=120) as r:
                return json.load(r).get('features', [])
        except Exception as e:  # noqa
            print('mislukt', laag, e, file=sys.stderr); time.sleep(15)
    return None


def t(v):
    v = tekst(v)
    return '' if v in ('<Null>', '?') or v.startswith('http') else v


def getal(v):
    try:
        x = float(v)
        return round(x, 2) if x > 0 else None
    except (TypeError, ValueError):
        return None


def midden(f):
    """Zwaartepunt van de buitenring (ruwweg) van een (multi)polygoon -> [lat, lon]."""
    g = f.get('geometry') or {}
    c = g.get('coordinates') or []
    ringen = [c[0]] if g.get('type') == 'Polygon' else [p[0] for p in c] if g.get('type') == 'MultiPolygon' else []
    pts = [p for r in ringen for p in r]
    if not pts:
        return None
    return [round(sum(p[1] for p in pts) / len(pts), 5), round(sum(p[0] for p in pts) / len(pts), 5)]


def main():
    lagen = {k: haal(v) for k, v in {
        'plaatsen': 'ABS_VW_LB_LIGPLAATSEN_OPENBAAR', 'steigers': 'ABS_VW_STEIGERS',
        'snelheid': 'DBI_TRAJECT_VAARWEGEN', 'vaarweg': 'ABS_VW_LB_VAARSTROOK_AS'}.items()}
    if any(v is None for v in lagen.values()):
        print('::warning::Geoserver Zuid-Holland niet (helemaal) bereikbaar; bestaand bestand blijft staan.'); return
    uit = {'gemaakt': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
           'bron': 'Provincie Zuid-Holland, vaarwegen (geodata.zuid-holland.nl)',
           'plaatsen': [], 'steigers': [], 'snelheid': [], 'vaarweg': []}
    for f in lagen['plaatsen']:
        p = f['properties']
        obj = t(p.get('OBJECT'))
        if not obj or obj in ('Niet-openbare loswal', 'Ligplaats bedrijf'):
            continue
        m = midden(f)
        if not m:
            continue
        beperking = t(p.get('BEPERKING')) or t(p.get('OPMERKING'))
        cap = t(p.get('CAPACITEIT'))
        uit['plaatsen'].append(m + [obj, t(p.get('TYPE')), t(p.get('LOCATIE')), beperking, cap if cap.isdigit() else ''])
    for f in lagen['steigers']:
        p = f['properties']
        typ = t(p.get('Constructietype'))
        if typ not in ('Overnachtingssteiger', 'Aanlegsteiger'):
            continue
        m = midden(f)
        if m:
            uit['steigers'].append(m + [typ, t(p.get('Gebruik'))])
    for f in lagen['snelheid']:
        p = f['properties']
        km = re.search(r'(\d+)', t(p.get('MAX_SNEL')))
        for l in lijnen(f):
            uit['snelheid'].append([l, int(km.group(1)) if km else None, t(p.get('VAARWEG')), t(p.get('VAN')), t(p.get('TOT'))])
    for f in lagen['vaarweg']:
        p = f['properties']
        naam = t(p.get('VAARWEGNAAM'))
        if naam.lower().startswith('bocht'):
            naam = ''
        cemt = t(p.get('CEMT'))
        for l in lijnen(f):
            uit['vaarweg'].append([l, naam, getal(p.get('D_LEGGER')), getal(p.get('T')),
                                   cemt if cemt.startswith('CEMT') else '', t(p.get('MAATGEVEND_SCHIP'))])
    if len(uit['plaatsen']) < 100 or len(uit['snelheid']) < 10:
        print('::warning::Te weinig gegevens; bestaand bestand blijft staan.'); return
    os.makedirs('data', exist_ok=True)
    json.dump(uit, open('data/zuidholland.json', 'w'), ensure_ascii=False, separators=(',', ':'))
    print({k: len(v) for k, v in uit.items() if isinstance(v, list)})


if __name__ == '__main__':
    main()
