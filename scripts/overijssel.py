#!/usr/bin/env python3
"""Vaarwaterkaart provincie Overijssel (CC-0, services.geodataoverijssel.nl) -> data/overijssel.json
- snelheid: maximale vaarsnelheid Noordwest-Overijssel   [[lijn], km/h]
- diepgang: vaarwegen beroepsvaart met max diepgang/breedte/lengte  [[lijn], diepgang, breedte, lengte, naam]
- routes:   assen van de provinciale vaarwegen            [[lijn], naam, nummer]
- afmeer:   ligplaatsen/wachtplaatsen/loswallen           [[lijn], type, naam, doel, vaarweg, besluit-url]
"""
import json, os, sys, time, urllib.request
from datetime import datetime, timezone

WFS = ('https://services.geodataoverijssel.nl/geoserver/B23_waterwegen/wfs?service=WFS&version=2.0.0'
       '&request=GetFeature&typeNames=B23_waterwegen:{}&outputFormat=application/json&srsName=EPSG:4326')


def haal(laag):
    for poging in range(4):
        try:
            req = urllib.request.Request(WFS.format(laag), headers={'User-Agent': 'VaarKaart (github.com/henicolai/vaarkaart)'})
            with urllib.request.urlopen(req, timeout=120) as r:
                return json.load(r).get('features', [])
        except Exception as e:  # noqa
            print('mislukt', laag, e, file=sys.stderr); time.sleep(15)
    return None


def vereenvoudig(pts, tol=0.00004):
    if len(pts) < 3:
        return pts
    a, b = pts[0], pts[-1]
    dx, dy = b[0] - a[0], b[1] - a[1]
    l2 = dx * dx + dy * dy
    best, bi = -1, 0
    for i in range(1, len(pts) - 1):
        p = pts[i]
        if l2 == 0:
            d = (p[0] - a[0]) ** 2 + (p[1] - a[1]) ** 2
        else:
            t = max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2))
            d = (p[0] - a[0] - t * dx) ** 2 + (p[1] - a[1] - t * dy) ** 2
        if d > best:
            best, bi = d, i
    if best ** 0.5 <= tol:
        return [a, b]
    return vereenvoudig(pts[:bi + 1], tol)[:-1] + vereenvoudig(pts[bi:], tol)


def lijnen(f):
    g = f.get('geometry') or {}
    c = g.get('coordinates') or []
    delen = [c] if g.get('type') == 'LineString' else c if g.get('type') == 'MultiLineString' else []
    uit = []
    for d in delen:
        pts = [[round(p[1], 5), round(p[0], 5)] for p in d]   # [lat, lon]
        pts = vereenvoudig(pts)
        if len(pts) >= 2:
            uit.append(pts)
    return uit


def tekst(v):
    v = '' if v is None else str(v).strip()
    return '' if v in ('None', 'null') else v


def getal(v):
    try:
        x = float(v)
        return x if x > 0 else None
    except (TypeError, ValueError):
        return None


def main():
    lagen = {k: haal(v) for k, v in {
        'snelheid': 'B23_Maximaal_toegestaande_vaarsnelheid_Noordwest_Overijssel',
        'diepgang': 'B23_Vaarwegen_beroepsvaart',
        'routes': 'B2_As_vaarroutes_van_provinciale_vaarwegen',
        'afmeer': 'B23_Locatie_van_afmeervoorzieningen_langs_provinciale_vaarwegen'}.items()}
    if any(v is None for v in lagen.values()):
        print('::warning::Geoserver Overijssel niet (helemaal) bereikbaar; bestaand bestand blijft staan.'); return
    uit = {'gemaakt': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
           'bron': 'Provincie Overijssel, vaarwaterkaart / waterwegen (CC-0)',
           'snelheid': [], 'diepgang': [], 'routes': [], 'afmeer': []}
    for f in lagen['snelheid']:
        v = getal(f['properties'].get('VAARSNELHEID'))
        for l in lijnen(f):
            uit['snelheid'].append([l, v])
    for f in lagen['diepgang']:
        p = f['properties']
        for l in lijnen(f):
            uit['diepgang'].append([l, getal(p.get('MAX_DIEPG')), getal(p.get('MAX_BREED')), getal(p.get('MAX_LENGTE')), tekst(p.get('VWG_NAAM'))])
    for f in lagen['routes']:
        p = f['properties']
        for l in lijnen(f):
            uit['routes'].append([l, tekst(p.get('NAAM')), tekst(p.get('VAARWEGNUMMER'))])
    for f in lagen['afmeer']:
        p = f['properties']
        if tekst(p.get('STATUS')) == 'Buiten gebruik':
            continue
        url = tekst(p.get('GERELATEERDBESLUIT'))
        for l in lijnen(f):
            uit['afmeer'].append([l, tekst(p.get('TYPE')), tekst(p.get('NAAM')), tekst(p.get('DOEL')), tekst(p.get('VAARWEG')),
                                  url if url.startswith('http') else ''])
    if len(uit['afmeer']) < 30 or len(uit['snelheid']) < 30:
        print('::warning::Te weinig gegevens; bestaand bestand blijft staan.'); return
    os.makedirs('data', exist_ok=True)
    json.dump(uit, open('data/overijssel.json', 'w'), ensure_ascii=False, separators=(',', ':'))
    print({k: len(v) for k, v in uit.items() if isinstance(v, list)})


if __name__ == '__main__':
    main()
