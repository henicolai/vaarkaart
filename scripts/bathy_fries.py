#!/usr/bin/env python3
"""RWS bodemhoogte (1 m, t.o.v. NAP) van de rijksvaarwegen in Friesland -> waterdiepte bij Fries boezempeil.
Bron: Rijkswaterstaat, Bathymetrie Nederland - vaargeulen 1 mtr (NN_lemmer_delfzijl), CC-0. Niet voor navigatie.
Uitvoer: data/bathy/fries.png (dieptekleuren, EPSG:3857) + data/bathy/fries.json (grenzen, dieptecijfers)."""
import json, math, os, sys, urllib.request, urllib.parse, urllib.error
import numpy as np, rasterio
from rasterio.warp import calculate_default_transform, reproject, Resampling
from PIL import Image

WCS = 'https://geo.rijkswaterstaat.nl/services/ogc/gdr/bodemhoogte_1mtr/ows'
COV = 'bodemhoogte_1mtr__NN_lemmer_delfzijl_NAP'
PEIL = -0.52                     # Fries boezempeil (m NAP)
X0, X1, Y0, Y1 = 173706, 213000, 540251, 594198   # RD: Friese deel (tot ongeveer de grens met Groningen)
STAP = 10                        # m

def assen():
    with urllib.request.urlopen(WCS + '?service=WCS&version=2.0.1&request=DescribeCoverage&coverageId=' + COV, timeout=120) as r:
        t = r.read().decode()
    import re
    m = re.search(r'axisLabels="([^"]+)"', t)
    return m.group(1).split() if m else ['x', 'y']

def haal(x0, x1, y0, y1, uit):
    ax = assen(); print('assen', ax)
    for cov in (COV, COV.replace('bodemhoogte_1mtr__', 'bodemhoogte_1mtr:')):
        q = [('service', 'WCS'), ('version', '2.0.1'), ('request', 'GetCoverage'), ('coverageId', cov), ('format', 'image/tiff'),
             ('subset', f'{ax[0]}({x0},{x1})'), ('subset', f'{ax[1]}({y0},{y1})'), ('scalefactor', str(1 / STAP))]
        url = WCS + '?' + urllib.parse.urlencode(q)
        try:
            with urllib.request.urlopen(url, timeout=600) as r, open(uit, 'wb') as f: f.write(r.read())
            break
        except urllib.error.HTTPError as e:
            print('HTTP', e.code, cov, e.read()[:800])
    else:
        sys.exit('GetCoverage mislukt')
    with open(uit, 'rb') as f:
        if f.read(2) not in (b'II', b'MM'):
            f.seek(0); sys.exit('Geen GeoTIFF: ' + f.read(600).decode('utf-8', 'replace'))

os.makedirs('/tmp/bathy', exist_ok=True); os.makedirs('data/bathy', exist_ok=True)
src_f = '/tmp/bathy/rd.tif'
haal(X0, X1, Y0, Y1, src_f)
with rasterio.open(src_f) as src:
    print('bron', src.width, src.height, src.crs, src.res, src.nodata, src.dtypes)
    dst_crs = 'EPSG:3857'
    tr, w, h = calculate_default_transform(src.crs or 'EPSG:28992', dst_crs, src.width, src.height, *src.bounds, resolution=STAP * 1.6)
    a = src.read(1).astype('float32')
    nd = src.nodata
    if nd is not None: a[a == nd] = np.nan
    a[(a < -40) | (a > 20)] = np.nan
    d = np.full((h, w), np.nan, 'float32')
    reproject(a, d, src_transform=src.transform, src_crs=src.crs or 'EPSG:28992', dst_transform=tr, dst_crs=dst_crs,
              resampling=Resampling.max, src_nodata=np.nan, dst_nodata=np.nan)   # hoogste bodem in de cel = minste diepte (voorzichtig)
print('doel', w, h, 'cellen met data', int(np.isfinite(d).sum()))
diepte = PEIL - d          # m water bij boezempeil
# kleuren (zoals ENC-achtig): ondiep warm, diep blauw
kl = [(1.0, (230, 80, 60)), (1.5, (245, 166, 35)), (2.0, (250, 225, 110)), (3.0, (150, 210, 235)), (5.0, (80, 160, 220)), (99, (30, 90, 170))]
img = np.zeros((h, w, 4), 'uint8')
ok = np.isfinite(diepte)
vorige = -99
for grens, rgb in kl:
    m = ok & (diepte >= vorige) & (diepte < grens)
    img[m, :3] = rgb; img[m, 3] = 200; vorige = grens
Image.fromarray(img, 'RGBA').save('data/bathy/fries.png', optimize=True)

def merc2ll(x, y):
    return math.degrees(2 * math.atan(math.exp(y / 6378137)) - math.pi / 2), math.degrees(x / 6378137)
la1, lo0 = merc2ll(tr.c, tr.f); la0, lo1 = merc2ll(tr.c + tr.a * w, tr.f + tr.e * h)
# dieptecijfers: mediane diepte per blok van ~150 m
B = 10
cijfers = []
for i in range(0, h - B + 1, B):
    for j in range(0, w - B + 1, B):
        blok = diepte[i:i + B, j:j + B]
        if np.isfinite(blok).sum() < 8: continue
        med = float(np.nanmedian(blok))                      # typische diepte in het vaarwater (de randen/oevers zijn altijd ondiep)
        k = int(np.nanargmin(np.abs(blok - med))); bi, bj = divmod(k, B)
        x = tr.c + tr.a * (j + bj + 0.5); y = tr.f + tr.e * (i + bi + 0.5)
        la, lo = merc2ll(x, y)
        cijfers.append([round(la, 5), round(lo, 5), round(float(blok.flat[k]), 1)])
json.dump({'bron': 'Rijkswaterstaat, Bathymetrie Nederland - vaargeulen 1 mtr (' + COV + '), CC-0. Niet geschikt voor navigatie.',
           'peil': PEIL, 'grenzen': [[round(la0, 6), round(lo0, 6)], [round(la1, 6), round(lo1, 6)]],
           'cijfers': cijfers}, open('data/bathy/fries.json', 'w'), separators=(',', ':'))
print('png', os.path.getsize('data/bathy/fries.png') // 1024, 'kB; cijfers', len(cijfers), 'grenzen', la0, lo0, la1, lo1)
print('diepte percentielen', np.nanpercentile(diepte, [1, 5, 50, 95]))
