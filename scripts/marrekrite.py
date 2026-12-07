#!/usr/bin/env python3
"""Ligplaatsen van de Marrekrite (provincie Fryslân, publiek domein) -> data/marrekrite.json.
Positie uit de RD-coördinaten (XRD/YRD); de WGS84-geometrie van de dienst ligt ~100 m verschoven.
Per ligplaats: [lat, lon, nr, locatie, locatie_fries, soort, code, camperen, container, walverbinding, foto]"""
import json, os, sys, time, urllib.request
from datetime import datetime, timezone
URL = ('https://geoportaal.fryslan.nl/arcgis/services/ProvinciaalGeoRegister/PGR2/MapServer/WFSServer'
       '?service=WFS&version=2.0.0&request=GetFeature&typeNames=PGR:Ligplaatsen&outputFormat=GEOJSON')

def rd2wgs(x, y):
    dX = (x - 155000) * 1e-5; dY = (y - 463000) * 1e-5
    N = (3235.65389 * dY - 32.58297 * dX**2 - 0.2475 * dY**2 - 0.84978 * dX**2 * dY - 0.0655 * dY**3
         - 0.01709 * dX**2 * dY**2 - 0.00738 * dX + 0.0053 * dX**4 - 0.00039 * dX**2 * dY**3 + 0.00033 * dX**4 * dY - 0.00012 * dX * dY)
    E = (5260.52916 * dX + 105.94684 * dX * dY + 2.45656 * dX * dY**2 - 0.81885 * dX**3 + 0.05594 * dX * dY**3
         - 0.05607 * dX**3 * dY + 0.01199 * dY - 0.00256 * dX**3 * dY**2 + 0.00128 * dX * dY**4 + 0.00022 * dY**2
         - 0.00022 * dX**2 + 0.00026 * dX**5)
    return 52.15517440 + N / 3600, 5.38720621 + E / 3600

def main():
    d = None
    for poging in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(URL, headers={'User-Agent': 'VaarKaart'}), timeout=120) as r:
                d = json.load(r); break
        except Exception as e:
            print('mislukt', e, file=sys.stderr); time.sleep(20)
    if not d:
        print('::warning::Geoportaal Fryslân niet bereikbaar; bestaand bestand blijft staan.'); return
    rijen = []
    for f in d.get('features', []):
        p = f.get('properties') or {}
        try:
            lat, lon = rd2wgs(float(p['XRD']), float(p['YRD']))
        except (KeyError, TypeError, ValueError):
            continue
        if not (52.7 < lat < 53.6 and 4.8 < lon < 6.5): continue
        t = lambda k: str(p.get(k) or '').strip()
        foto = t('ASP_FOTO_').replace('http://', 'https://')
        rijen.append([round(lat, 6), round(lon, 6), t('NR'), t('LOCATIE_NL'), t('LOCATIE_FR'), t('SOORT').lower(), t('CODE').lower(),
                      t('CAMPEREN').lower(), t('CONTAINER').lower(), t('WALVERBINDING').lower(), foto])
    if len(rijen) < 300:
        print('::warning::Te weinig ligplaatsen (%d); bestaand bestand blijft staan.' % len(rijen)); return
    os.makedirs('data', exist_ok=True)
    json.dump({'gemaakt': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
               'bron': 'Provincie Fryslân / Recreatieschap Marrekrite (publiek domein)', 'ligplaatsen': rijen},
              open('data/marrekrite.json', 'w'), ensure_ascii=False, separators=(',', ':'))
    print(len(rijen), 'ligplaatsen')

if __name__ == '__main__':
    main()
