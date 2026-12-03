#!/usr/bin/env python3
"""Verwachte waterstand (incl. wind) van het RWS-model DCSM7 (noos.matroos.rws.nl, open data)
op de plek van elke dieptestaat-geul en elk wantij -> data/matroos.json.
Het getij-advies gebruikt dit voor die plekken; elders de stationsverwachting (data/verwachting.json)."""
import json, sys, time, urllib.request, urllib.parse
from datetime import datetime, timedelta, timezone

BRON = 'dcsm7_harmonie_bf_f2w'
URL = 'https://noos.matroos.rws.nl/direct/get_map2series.php'

def punten():
    p = []
    try:
        for g in json.load(open('data/dieptestaat.json'))['geulen']:
            if g.get('lat') is not None: p.append((round(g['lat'], 4), round(g['lon'], 4), 'ds:' + g['n'].strip()))
    except Exception as e: print('dieptestaat', e)
    try:
        d = json.load(open('data/wantijen.json'))
        for w in (d if isinstance(d, list) else d.get('wantijen', [])):
            p.append((round(w['lat'], 4), round(w['lon'], 4), 'wt:' + str(w.get('naam') or w.get('n') or '')))
    except Exception as e: print('wantijen', e)
    return p

def haal(pts, t0, t1):
    loc = ';'.join(f'{lo},{la}' for la, lo, _ in pts)
    q = urllib.parse.urlencode({'source': BRON, 'unit': 'sep', 'coordsys': 'WGS84', 'loc': loc,
                                'tstart': t0.strftime('%Y%m%d%H%M'), 'tstop': t1.strftime('%Y%m%d%H%M'), 'tinc': 10})
    with urllib.request.urlopen(URL + '?' + q, timeout=300) as r: return r.read().decode('utf-8', 'replace')

def ontleed(tekst):
    """Blokken per locatie: header met x/y-coordinate, dan regels 'YYYYMMDDhhmm waarde'."""
    uit, cur, x, y = [], None, None, None
    for r in tekst.splitlines():
        if r.startswith('#'):
            if 'x-coordinate' in r: x = float(r.split(':')[1])
            elif 'y-coordinate' in r: y = float(r.split(':')[1])
            if 'Timeseries created' in r: cur = None
            continue
        a = r.split()
        if len(a) >= 2 and a[0].isdigit() and len(a[0]) == 12 and a[0] != '000000000000':
            if cur is None: cur = {'x': x, 'y': y, 'reeks': []}; uit.append(cur)
            v = float(a[1])
            if v > -900:
                t = datetime.strptime(a[0], '%Y%m%d%H%M').replace(tzinfo=timezone.utc)
                cur['reeks'].append([int(t.timestamp() // 60), round(v * 100)])
    return uit

def main():
    nu = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
    t0, t1 = nu - timedelta(hours=1), nu + timedelta(hours=48)
    pts = punten(); print(len(pts), 'punten')
    res = []
    for i in range(0, len(pts), 12):
        print('  stuk', i, datetime.now().strftime('%H:%M:%S'), flush=True)
        stuk = pts[i:i + 12]
        for poging in range(2):
            try:
                blokken = ontleed(haal(stuk, t0, t1)); break
            except Exception as e:
                print('  fout', i, e); time.sleep(10); blokken = []
        for (la, lo, naam) in stuk:
            b = min(blokken, key=lambda b: abs(b['x'] - lo) + abs(b['y'] - la)) if blokken else None
            if b and abs(b['x'] - lo) + abs(b['y'] - la) < 1e-3 and len(b['reeks']) > 24:
                res.append({'lat': la, 'lon': lo, 'n': naam, 'reeks': b['reeks']})
            else:
                print('  geen reeks', naam)
    if not res: sys.exit('Niets opgehaald; bestaand bestand blijft staan.')
    json.dump({'gemaakt': nu.strftime('%Y-%m-%dT%H:%M:%SZ'), 'bron': 'Rijkswaterstaat Matroos, model ' + BRON + ' (waterstand cm NAP, incl. wind)',
               'punten': res}, open('data/matroos.json', 'w'), separators=(',', ':'))
    print(len(res), 'reeksen')
    f = next((r for r in res if 'Friesche' in r['n']), None)
    if f:
        for t, v in f['reeks'][::6][:30]: print('  Frieschewad', datetime.fromtimestamp(t * 60, timezone.utc).strftime('%d %H:%M'), v)

if __name__ == '__main__':
    main()
