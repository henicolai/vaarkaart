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
    'IJMDBTHVN': 'ijmuiden.buitenhaven', 'DENOVBTN': 'denoever.waddenzee.voorhaven', 'EEMSHVN': 'eemshaven.waddenzee',
    'NIEUWSTZL': ['nieuwestatenzijl.dollard', 'nieuwestatenzijl', 'nieuwe.statenzijl', 'nieuwestatenzijl.buiten'],   # de eerste die werkt telt
}
# De verwachting van RWS zakt hier nooit onder NAP +25 cm (het model valt er droog; laagwater is NAP -1,2 m): eigen verwachting niet
# gebruiken, wel het astronomische getij met de opzet van het genoemde station
EIGEN_NIET = {'NIEUWSTZL': 'DELFZL'}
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

def reeks(w, nu):
    pts = []
    for m in w.get('MetingenLijst', []):
        v = m.get('Meetwaarde', {}).get('Waarde_Numeriek')
        if v is None or abs(v) > 900: continue
        t = datetime.fromisoformat(m['Tijdstip'])
        pts.append((int(t.timestamp() // 60), int(round(v))))
    return sorted(dict(pts).items())

def main():
    nu = datetime.now(timezone.utc).replace(second=0, microsecond=0)
    van, tot = nu - timedelta(hours=3), nu + timedelta(hours=60)
    uit = {'gemaakt': nu.strftime('%Y-%m-%dT%H:%M:%SZ'), 'bron': 'Rijkswaterstaat, waterstandsverwachting t.o.v. NAP (cm), inclusief wind',
           'uitleg': 'reeks: [[minuten sinds 1970 UTC, cm NAP], ...]; opzet_van: station zonder eigen verwachting, opzet (verwachting - astronomisch) overgenomen',
           'stations': {}}
    meta = {'Compartiment': {'Code': 'OW'}, 'Grootheid': {'Code': 'WATHTE'}}
    ruw = {}
    for code, loc in STATIONS.items():
        d = None
        for lc in (loc if isinstance(loc, list) else [loc]):
            try:
                d = haal(lc, meta, van, tot)
                if d.get('WaarnemingenLijst'): STATIONS[code] = lc; break
            except Exception as e:  # noqa
                print('  geen', code, lc, e)
        if not d: continue
        st = {'lat': None, 'lon': None}
        for w in d.get('WaarnemingenLijst', []):
            am = w.get('AquoMetadata', {})
            if am.get('Hoedanigheid', {}).get('Code') != 'NAP': continue
            if (am.get('Groepering', {}) or {}).get('Code') not in (None, '', 'NVT'): continue
            pt = am.get('ProcesType')
            if pt in ('verwachting', 'astronomisch', 'meting'):
                st[pt] = reeks(w, nu)
            lc = w.get('Locatie', {}); st['lat'], st['lon'] = lc.get('Lat'), lc.get('Lon')
        ruw[code] = st
        print(code, {k: len(v) for k, v in st.items() if isinstance(v, list)})
    met = {c: s for c, s in ruw.items() if c not in EIGEN_NIET and len(s.get('verwachting', [])) > 24 and len(s.get('astronomisch', [])) > 24}
    for code, st in ruw.items():
        if code in met:
            pts = [p for p in st['verwachting'] if p[0] >= nu.timestamp() // 60 - 60]
            uit['stations'][code] = {'rws': STATIONS[code], 'reeks': pts}
        elif len(st.get('astronomisch', [])) > 24 and met and st['lat'] is not None:
            # geen eigen verwachting: opzet van het dichtstbijzijnde station erbij optellen
            b = EIGEN_NIET[code] if EIGEN_NIET.get(code) in met else min(met, key=lambda c: (met[c]['lat'] - st['lat']) ** 2 + ((met[c]['lon'] - st['lon']) * 0.6) ** 2)
            astro_b = dict(met[b]['astronomisch']); verw_b = met[b]['verwachting']
            opzet = {t: v - astro_b[t] for t, v in verw_b if t in astro_b}
            pts = [(t, v + opzet[t]) for t, v in st['astronomisch'] if t in opzet and t >= nu.timestamp() // 60 - 60]
            if len(pts) > 24:
                uit['stations'][code] = {'rws': STATIONS[code], 'reeks': pts, 'opzet_van': b}
                print('  ', code, 'opzet van', b)
    if not uit['stations']:
        sys.exit('Geen verwachtingen opgehaald; bestaand bestand blijft staan.')
    json.dump(uit, open('data/verwachting.json', 'w'), separators=(',', ':'))

if __name__ == '__main__':
    main()
