#!/usr/bin/env python3
"""Leest het jaarbestand 'RWS_Getij_JJJJ.xlsx' (getij.rws.nl) en schrijft scripts/getij_extra.json:
- de officiële LAT per station (cm onder NAP);
- voor Zeeuwse stations de hoog- en laagwaters uit het bestand, en een formule om ze uit Vlissingen af te leiden
  voor de tijd die het bestand niet dekt.
Gebruik: python3 scripts/getij_xlsx.py RWS_Getij_2027.xlsx   en daarna: python3 scripts/getij.py --aanvullen
Vereist: openpyxl, numpy (alleen hier; getij.py zelf heeft niets nodig)."""
import json, os, re, sys, time
from datetime import datetime
from zoneinfo import ZoneInfo
import numpy as np, openpyxl
from getij import kenmerken

UIT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'getij_extra.json')
LAT = {'VLISSGN': 'Vlissingen', 'HOEKVHLD': 'Hoek van Holland', 'SCHEVNGN': 'Scheveningen', 'IJMDBTHVN': 'IJmuiden buitenhaven',
       'DENHDR': 'Den Helder', 'WESTTSLG': 'West-Terschelling', 'HUIBGT': 'Huibertgat', 'DELFZL': 'Delfzijl', 'HARVT': 'Harlingen',
       'KORNWDZBTN': 'Kornwerderzand buiten', 'OUDSD': 'Oudeschild', 'LAUWOG': 'Lauwersoog', 'VLIELHVN': 'Vlieland haven',
       'DENOVBTN': 'Den Oever buiten', 'EEMSHVN': 'Eemshaven', 'HOLWD': 'Holwerd', 'NES': 'Nes', 'SCHIERMNOG': 'Schiermonnikoog'}
ZEELAND = {'TERNZN': 'Terneuzen', 'HANSWT': 'Hansweert', 'BAALHK': 'Baalhoek', 'CADZD': 'Cadzand', 'WESTKPLE': 'Westkapelle',
           'BROUWHVSGT08': 'Brouwershavensche Gat 08', 'ROOMPBTN': 'Roompot buiten', 'ROOMPBNN': 'Roompot binnen',
           'STAVNSE': 'Stavenisse', 'YERSKE': 'Yerseke', 'KRAMMSZWT': 'Krammersluizen west', 'BERGSDSWT': 'Bergse Diepsluis west'}

def main(pad):
    wb = openpyxl.load_workbook(pad, data_only=True, read_only=True); tz = ZoneInfo('Europe/Amsterdam')
    def lees(naam):
        rij = list(wb[naam].iter_rows(values_only=True)); m = re.search(r'LAT=NAP\+(\d+)', str(rij[1][1]))
        ext = [[round(r[0].replace(tzinfo=tz).timestamp() / 60), int(r[3]), 1 if r[2] == 'HW' else 0] for r in rij[5:] if isinstance(r[0], datetime) and r[3] is not None]
        return (int(m[1]) if m else None), sorted(ext)
    oud = json.load(open(UIT)) if os.path.exists(UIT) else {'lat': {}, 'stations': {}}
    lat = dict(oud['lat'])
    for c, n in {**LAT, **ZEELAND}.items():
        l = lees(n)[0]
        if l is not None: lat[c] = l
    V = lees('Vlissingen')[1]; st = {}; nu = time.time() / 60 - 3 * 1440
    for c, n in ZEELAND.items():
        T = lees(n)[1]; B = {}
        for soort in (1, 0):
            X, Y = [], []
            for i in range(2, len(V) - 2):
                if V[i][2] != soort: continue
                k = [q for q in T if q[2] == soort and abs(q[0] - V[i][0] - 40) < 200]
                if k: q = min(k, key=lambda q: abs(q[0] - V[i][0] - 40)); X.append(kenmerken(V, i)); Y.append((q[0] - V[i][0], q[1]))
            X, Y = np.array(X), np.array(Y, float); b = np.linalg.lstsq(X, Y, rcond=None)[0]; r = Y - X @ b
            print(f"{n:26s} {'HW' if soort else 'LW'}  tijd ±{r[:,0].std():.0f} min  hoogte ±{r[:,1].std():.1f} cm (max {abs(r[:,1]).max():.0f})")
            B[str(soort)] = [[round(float(z), 4) for z in b[:, j]] for j in (0, 1)]
        eerder = [e for e in oud['stations'].get(c, {}).get('extremen', []) if nu <= e[0] < T[0][0] - 60]
        st[c] = {'naam': n, 'formule': B, 'extremen': eerder + [e for e in T if e[0] >= nu]}
    json.dump({'bron': os.path.basename(pad).split('-')[-1] + ' (getij.rws.nl)', 'lat': lat, 'stations': st}, open(UIT, 'w'), separators=(',', ':'), ensure_ascii=False)
    print('LAT:', len(lat), 'stations; Zeeland:', len(st))

if __name__ == '__main__':
    main(sys.argv[1])
