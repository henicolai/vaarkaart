#!/usr/bin/env python3
"""RWS-bathymetrie (bodemhoogte 1 m, NAP; CC-0) voor de rijkswateren in Noord- en Zuid-Holland
-> data/rwsdiepte/<blok>.json in hetzelfde formaat als data/frdiepte (mediaan/minste diepte per vak van 40 m).
Diepte = peil - bodemhoogte. Peil per gebied: kanaal-/meerpeil, of NAP bij getijdewater (dan staat 'ref':'NAP')."""
import json, os, sys, time, urllib.request, urllib.parse, urllib.error
from collections import defaultdict
import numpy as np, rasterio

WCS = 'https://geo.rijkswaterstaat.nl/services/ogc/gdr/bodemhoogte_1mtr/ows'
# coverage: (peil m NAP, omschrijving, clip RD xmin,xmax,ymin,ymax)
GEBIEDEN = {
    'WNN_n':     (-0.40, 'Noordzeekanaal/IJ (kanaalpeil NAP -0,40 m)', None),
    'MN_noord':  (-0.40, 'IJsselmeer/Markermeer/IJmeer (winterpeil NAP -0,40 m)', (110000, 170000, 470000, 567459)),
    'MN_zuid':   (-0.40, 'Amsterdam-Rijnkanaal en Lek (NAP -0,40 m)', None),
    'WNZ_noord': (0.0, 'Nieuwe Waterweg/Nieuwe Maas/Hollandsche IJssel (t.o.v. NAP, getij)', None),
    'WNZ_zuid':  (0.0, 'Oude Maas/Noord/Dordtse wateren (t.o.v. NAP, getij)', None),
}
STAP = 10; VAK = 40; BLOK = 10000; TEGEL = 20000

def assen(cov):
    with urllib.request.urlopen(WCS + '?service=WCS&version=2.0.1&request=DescribeCoverage&coverageId=' + cov, timeout=120) as r:
        t = r.read().decode()
    import re
    ax = re.search(r'axisLabels="([^"]+)"', t).group(1).split()
    lo = [float(v) for v in re.search(r'<gml:lowerCorner>([^<]+)', t).group(1).split()]
    hi = [float(v) for v in re.search(r'<gml:upperCorner>([^<]+)', t).group(1).split()]
    return ax, lo, hi

def haal(cov, ax, x0, x1, y0, y1, uit):
    q = [('service', 'WCS'), ('version', '2.0.1'), ('request', 'GetCoverage'), ('coverageId', cov), ('format', 'image/tiff'),
         ('subset', f'{ax[0]}({x0},{x1})'), ('subset', f'{ax[1]}({y0},{y1})'), ('scalefactor', str(1 / STAP))]
    for poging in range(3):
        try:
            with urllib.request.urlopen(WCS + '?' + urllib.parse.urlencode(q), timeout=600) as r, open(uit, 'wb') as f: f.write(r.read())
            with open(uit, 'rb') as f: kop = f.read(2)
            return kop in (b'II', b'MM')
        except Exception as e:
            print('   fout', e, flush=True); time.sleep(15)
    return False

def rd2wgs(x, y):
    dx = (x - 155000) * 1e-5; dy = (y - 463000) * 1e-5
    Kp = [(0,1,3235.65389),(2,0,-32.58297),(0,2,-0.2475),(2,1,-0.84978),(0,3,-0.0665),(2,2,-0.01709),(1,0,-0.00738),(4,0,0.0053),(2,3,-0.00039),(4,1,0.00033),(1,1,-0.00012)]
    Lp = [(1,0,5260.52916),(1,1,105.94684),(1,2,2.45656),(3,0,-0.81885),(1,3,0.05594),(3,1,-0.05607),(0,1,0.01199),(3,2,-0.00256),(1,4,0.00128),(0,2,0.00022),(2,0,-0.00022),(5,0,0.00026)]
    la = 52.15517440 + sum(c * dx**p * dy**q for p, q, c in Kp) / 3600
    lo = 5.38720621 + sum(c * dx**p * dy**q for p, q, c in Lp) / 3600
    return la, lo

blokken = defaultdict(list)
os.makedirs('/tmp/rws', exist_ok=True)
for naam, (peil, oms, clip) in GEBIEDEN.items():
    cov = f'bodemhoogte_1mtr__{naam}_NAP'
    ax, lo, hi = assen(cov)
    X0, Y0, X1, Y1 = lo[0], lo[1], hi[0], hi[1]
    if clip: X0, X1, Y0, Y1 = max(X0, clip[0]), min(X1, clip[1]), max(Y0, clip[2]), min(Y1, clip[3])
    n0 = sum(len(v) for v in blokken.values())
    x = X0
    while x < X1:
        y = Y0
        while y < Y1:
            f = '/tmp/rws/t.tif'
            if haal(cov, ax, x, min(x + TEGEL, X1), y, min(y + TEGEL, Y1), f):
                with rasterio.open(f) as src:
                    a = src.read(1).astype('float32'); tr = src.transform
                a[(a < -40) | (a > 15)] = np.nan
                d = peil - a
                h, w = d.shape
                k = int(VAK / abs(tr.a)) or 1
                for i in range(0, h - k + 1, k):
                    for j in range(0, w - k + 1, k):
                        blk = d[i:i + k, j:j + k]
                        ok = np.isfinite(blk)
                        if ok.sum() < max(2, k * k // 4): continue
                        med = float(np.nanmedian(blk)); mn = float(np.nanmin(blk))
                        if med < 0.2: continue                                  # droog / oever
                        bi, bj = divmod(int(np.nanargmin(np.abs(blk - med))), k)
                        px, py = tr * (j + bj + 0.5, i + bi + 0.5)
                        la, lo_ = rd2wgs(px, py)
                        blokken[(int(px // BLOK), int(py // BLOK))].append([round(la, 6), round(lo_, 6), round(med, 1), round(max(mn, 0), 1), None, 'NAP' if peil == 0 else round(peil, 2)])
            y += TEGEL
        x += TEGEL
    print(naam, oms, 'vakken', sum(len(v) for v in blokken.values()) - n0, flush=True)

uitmap = 'data/rwsdiepte'; os.makedirs(uitmap, exist_ok=True)
for f in os.listdir(uitmap): os.remove(os.path.join(uitmap, f))
index = {}
for (bx, by), rijen in blokken.items():
    n = f'{bx}_{by}'
    json.dump(rijen, open(f'{uitmap}/{n}.json', 'w'), separators=(',', ':'))
    la0, lo0 = rd2wgs(bx * BLOK, by * BLOK); la1, lo1 = rd2wgs((bx + 1) * BLOK, (by + 1) * BLOK)
    index[n] = [round(min(la0, la1) - 0.01, 3), round(min(lo0, lo1) - 0.01, 3), round(max(la0, la1) + 0.01, 3), round(max(lo0, lo1) + 0.01, 3), len(rijen)]
json.dump({'bron': 'Rijkswaterstaat, Bathymetrie Nederland - vaargeulen 1 m (CC-0). Niet geschikt voor navigatie.',
           'velden': ['lat', 'lon', 'mediaan', 'minste', 'jaar', 'peil'], 'blokken': index}, open(f'{uitmap}/index.json', 'w'), separators=(',', ':'))
print('blokken', len(index), 'kB', sum(os.path.getsize(f'{uitmap}/{f}') for f in os.listdir(uitmap)) // 1024)
