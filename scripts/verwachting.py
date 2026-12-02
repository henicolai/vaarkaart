#!/usr/bin/env python3
"""Waterstandsverwachting (incl. wind/opzet) van Rijkswaterstaat voor de komende ~2 dagen -> data/verwachting.json.
VaarKaart gebruikt dit in het getij-advies; daarna weer het astronomische getij (data/getij.json)."""
import json, sys, time, urllib.request
from datetime import datetime, timedelta, timezone

BASIS = 'https://ddapi20-waterwebservices.rijkswaterstaat.nl/ONLINEWAARNEMINGENSERVICES/OphalenWaarnemingen'
STATIONS = {   # zelfde codes als data/getij.json
    'DENHDR': 'denhelder.marsdiep', 'OUDSD': 'texel.oudeschild', 'KORNWDZBTN': 'kornwerderzand.waddenzee.buitenhaven',
    'HARVT': 'harlingen.waddenzee', 'VLIELHVN': 'vlieland.haven', 'WESTTSLG': 'terschelling.west',
    'NES': 'ameland.nes', 'HOLWD': 'holwerd.veersteiger', 'LAUWOG': 'lauwersoog.waddenzee',
    'SCHIERMNOG': 'schiermonnikoog.waddenzee', 'HUIBGT': 'huibertgat', 'DELFZL': 'delfzijl',
    'IJMDBTHVN': 'ijmuiden.buitenhaven',
}
VARIANTEN = [  # mogelijke metadata voor de verwachting
    {'Compartiment': {'Code': 'OW'}, 'Grootheid': {'Code': 'WATHTEVERWACHT'}},
    {'Compartiment': {'Code': 'OW'}, 'Grootheid': {'Code': 'WATHTE'}, 'ProcesType': 'verwachting'},
    {'Compartiment': {'Code': 'OW'}, 'Grootheid': {'Code': 'WATHTE'}, 'Hoedanigheid': {'Code': 'NAP'}, 'ProcesType': 'verwachting'},
]
def iso(d): return d.strftime('%Y-%m-%dT%H:%M:%S.000+00:00')

def haal(loc, meta, van, tot):
    m = {k: v for k, v in meta.items() if k != 'ProcesType'}
    body = {'Locatie': {'Code': loc}, 'AquoPlusWaarnemingMetadata': {'AquoMetadata': m},
            'Periode': {'Begindatumtijd': iso(van), 'Einddatumtijd': iso(tot)}}
    if 'ProcesType' in meta: body['ProcesType'] = meta['ProcesType']
    req = urllib.request.Request(BASIS, data=json.dumps(body).encode(), headers={'Content-Type': 'application/json'})
    with urllib.request.urlopen(req, timeout=60) as r: return json.load(r)

def main():
    nu = datetime.now(timezone.utc).replace(second=0, microsecond=0)
    van, tot = nu - timedelta(hours=3), nu + timedelta(hours=60)
    uit = {'gemaakt': nu.strftime('%Y-%m-%dT%H:%M:%SZ'), 'bron': 'Rijkswaterstaat, waterstandsverwachting t.o.v. NAP (cm), inclusief wind',
           'uitleg': 'reeks: [[minuten sinds 1970 UTC, cm NAP], ...]', 'stations': {}}
    goed = None
    for code, loc in STATIONS.items():
        for meta in ([goed] if goed else VARIANTEN):
            try:
                d = haal(loc, meta, van, tot)
            except Exception as e:  # noqa
                print('  geen', code, meta.get('Grootheid', {}).get('Code'), meta.get('ProcesType', ''), e); continue
            pts = []
            if code in ('NES', 'HOLWD', 'HARVT'):
                for w in d.get('WaarnemingenLijst', []):
                    am = w.get('AquoMetadata', {}); ml = w.get('MetingenLijst', [])
                    print('LIJST', code, json.dumps({k: (v.get('Code') if isinstance(v, dict) else v) for k, v in am.items()})[:600], len(ml),
                          ml[0]['Tijdstip'] if ml else '', ml[-1]['Tijdstip'] if ml else '', json.dumps({k: v for k, v in w.items() if k not in ('MetingenLijst', 'AquoMetadata')})[:400])
                    if ml: print('   meting0', json.dumps(ml[0])[:400])
            for w in d.get('WaarnemingenLijst', []):
                am = w.get('AquoMetadata', {})
                if am.get('Hoedanigheid', {}).get('Code') not in (None, 'NAP'): continue
                if am.get('Groepering', {}).get('Code') not in (None, '', 'NVT'): continue      # geen HW/LW-extremen
                for m in w.get('MetingenLijst', []):
                    v = m.get('Meetwaarde', {}).get('Waarde_Numeriek')
                    if v is None or abs(v) > 900: continue
                    t = datetime.fromisoformat(m['Tijdstip'])
                    if t < nu - timedelta(hours=1): continue
                    pts.append((int(t.timestamp() // 60), int(round(v))))
            pts = sorted(set(pts))
            if len(pts) >= 24 and pts[-1][0] - pts[0][0] > 12 * 60:
                uit['stations'][code] = {'rws': loc, 'reeks': pts}
                goed = meta
                print(code, len(pts), datetime.fromtimestamp(pts[-1][0] * 60, timezone.utc).isoformat()); break
            else:
                print('  te weinig', code, len(pts), meta.get('Grootheid', {}).get('Code'), meta.get('ProcesType', ''))
    if not uit['stations']:
        sys.exit('Geen verwachtingen opgehaald; bestaand bestand blijft staan.')
    json.dump(uit, open('data/verwachting.json', 'w'), separators=(',', ':'))

if __name__ == '__main__':
    main()
