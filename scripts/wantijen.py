#!/usr/bin/env python3
"""Wantijen op de Wadden bepalen uit het dieptegrid (route/zee): de ondiepste doorgang (zadelpunt) tussen
twee diepe getijdegeulen, gezocht over vaarbaar water en bebakende routes. -> data/wantijen.json"""
import json, os, math
import numpy as np
from PIL import Image

Z = 'route/zee'
ix = json.load(open(os.path.join(Z, 'index.json')))
lon0, lat1, dx, dy, tw, th = ix['lon0'], ix['lat1'], ix['dx'], ix['dy'], ix['tw'], ix['th']
BB = (4.70, 52.90, 7.25, 53.62)       # Waddenzee
x0, x1 = int((BB[0] - lon0) / dx), int((BB[2] - lon0) / dx)
y0, y1 = int((lat1 - BB[3]) / dy), int((lat1 - BB[1]) / dy)
W, H = x1 - x0, y1 - y0
D = np.zeros((H, W), np.uint8); F = np.zeros((H, W), np.uint8)
for t in ix['tegels']:
    tx, ty = map(int, t.split('_')); X, Y = tx * tw, ty * th
    if X + tw <= x0 or X >= x1 or Y + th <= y0 or Y >= y1: continue
    im = np.array(Image.open(os.path.join(Z, t + '.png')))
    sx0, sx1, sy0, sy1 = max(x0, X), min(x1, X + tw), max(y0, Y), min(y1, Y + th)
    D[sy0 - y0:sy1 - y0, sx0 - x0:sx1 - x0] = im[sy0 - Y:sy1 - Y, sx0 - X:sx1 - X, 0]
    F[sy0 - y0:sy1 - y0, sx0 - x0:sx1 - x0] = im[sy0 - Y:sy1 - Y, sx0 - X:sx1 - X, 1]
diep = (D.astype(np.float32) - 1) / 10 - 5
# netwerk: vaarbaar water = diep genoeg (>= 1,5 m) of op een bebakende route (boei/baken nabij of tussen de boeien)
net = (D > 0) & (diep > -4.0)   # water en droogvallende platen (geen kwelders/hoge platen): de laagste doorgang tussen twee bekkens is het wantij
# IJsselmeer (niet getijde) uitsluiten: ruw zuid van de Afsluitdijk
yy, xx = np.mgrid[0:H, 0:W]
lat = lat1 - (yy + y0 + 0.5) * dy; lon = lon0 + (xx + x0 + 0.5) * dx
ijm = (lat < 53.08) & (lon > 5.0) & (lat < 52.93 + (lon - 5.03) * (0.15 / 0.31))
net &= ~ijm
# Noordzee weghalen: alles ten noorden van een lijn over de eilanden (dan hangen de getijdebekkens alleen via wantijen samen)
EIL = [(4.70, 52.95), (4.75, 52.99), (4.85, 53.10), (4.90, 53.18), (5.05, 53.29), (5.20, 53.36), (5.35, 53.40), (5.55, 53.44),
       (5.75, 53.46), (5.95, 53.47), (6.15, 53.49), (6.35, 53.50), (6.55, 53.53), (6.75, 53.50), (6.95, 53.45), (7.25, 53.42)]
grens = np.interp(lon[0], [p[0] for p in EIL], [p[1] for p in EIL])
net &= lat <= grens[None, :]
bet = ndimage_bet = None
from scipy import ndimage
betond = ndimage.binary_dilation((F & (4 | 32)) > 0, iterations=5)   # in of vlak bij (~300 m) de betonning
DIEP = 2.0       # beide kanten minstens zo diep (getijdegeulen)
GROOT = 800      # en minstens zo veel cellen (~2,5 km2)

def zoek_zadels(netw):
    idx = np.flatnonzero(netw)
    # volgorde: dieper eerst; bij gelijke diepte gaan bebakende cellen voor (de route over het wantij)
    sleutel = diep.ravel()[idx] + 0.05 * ((F.ravel()[idx] & (4 | 32)) > 0)
    order = idx[np.argsort(-sleutel, kind='stable')]
    par = np.full(H * W, -1, np.int64); maxd = np.zeros(H * W, np.float32); grootte = np.zeros(H * W, np.int64)
    def vind(a):
        r = a
        while par[r] != r: r = par[r]
        while par[a] != r: par[a], a = r, par[a]
        return r
    z = []
    for c in order:
        par[c] = c; maxd[c] = diep.flat[c]; grootte[c] = 1
        cy, cx = divmod(int(c), W)
        for ny in (cy - 1, cy, cy + 1):
            for nx in (cx - 1, cx, cx + 1):
                if (ny == cy and nx == cx) or ny < 0 or nx < 0 or ny >= H or nx >= W: continue
                n = ny * W + nx
                if par[n] < 0: continue
                a, b = vind(c), vind(n)
                if a == b: continue
                if maxd[a] >= DIEP and maxd[b] >= DIEP and grootte[a] > GROOT and grootte[b] > GROOT and diep.flat[c] <= 1.0:
                    z.append((float(diep.flat[c]), cy, cx))
                if maxd[a] < maxd[b]: a, b = b, a
                par[b] = a; maxd[a] = max(maxd[a], maxd[b]); grootte[a] += grootte[b]
    return z

def m(cy, cx): return (cx * dx * 111320 * math.cos(math.radians(53.2)), cy * dy * 111320)
uit = []
netw = net.copy()
for ronde in range(8):
    nieuw = 0
    for d_, cy, cx in sorted(zoek_zadels(netw)):
        if d_ >= 0: continue                                  # een wantij valt droog
        if ronde > 0 and (not betond[cy, cx] or d_ < -2.5): continue   # alternatieve doorgangen alleen langs de betonning
        p = m(cy, cx)
        if any(math.hypot(p[0] - q[0], p[1] - q[1]) < 3000 for q in [m(u[1], u[2]) for u in uit]): continue
        uit.append((d_, cy, cx)); nieuw += 1
    print('ronde', ronde, 'nieuw', nieuw, 'totaal', len(uit))
    if not nieuw: break
    # gevonden doorgangen afsluiten (straal ~3 km) en opnieuw zoeken: dan komt de volgende doorgang tussen dezelfde geulen boven
    for d_, cy, cx in uit:
        netw[max(0, cy - 56):cy + 57, max(0, cx - 58):cx + 59] = False
# namen: zeegebied uit de ENC waarin het punt ligt
from shapely.geometry import Polygon, Point
gebieden = []
for f in ('enc/' + n for n in os.listdir('enc') if n.startswith('NL') and n.endswith('.json')):
    d = json.load(open(f)); q = d.get('q') or 0
    for c, t, co, p in d['f']:
        if c not in ('SEAARE',) or t != 2 or not (p or {}).get('OBJNAM'): continue
        r = co[0]; pts = []; a = b = 0
        for i in range(0, len(r) - 1, 2):
            if q: a += r[i]; b += r[i + 1]; pts.append((a / q, b / q))
            else: pts.append((r[i], r[i + 1]))
        if len(pts) >= 3:
            try:
                g = Polygon(pts).buffer(0)
                if g.area < 0.5: gebieden.append((g.area, p['OBJNAM'], g))
            except Exception: pass
gebieden.sort(key=lambda x: x[0])
res = []
for d_, cy, cx in uit:
    la = lat1 - (cy + y0 + 0.5) * dy; lo = lon0 + (cx + x0 + 0.5) * dx
    pt = Point(lo, la); naam = next((n for _, n, g in gebieden if g.contains(pt)), '')
    res.append({'lat': round(la, 5), 'lon': round(lo, 5), 'd': round(d_, 1), 'n': naam})
PLAATS = [('Den Oever', 52.94, 5.03), ('Texel', 53.06, 4.85), ('Vlieland', 53.29, 5.07), ('Harlingen', 53.17, 5.42), ('Terschelling', 53.38, 5.35),
          ('Ameland', 53.44, 5.78), ('Holwerd', 53.39, 5.90), ('Schiermonnikoog', 53.47, 6.20), ('Lauwersoog', 53.41, 6.21), ('Rottumerplaat', 53.54, 6.50),
          ('Rottumeroog', 53.53, 6.57), ('Eemshaven', 53.45, 6.83), ('Zoutkamp', 53.34, 6.30), ('Moddergat', 53.41, 6.07)]
res = [r for r in res if r['d'] < 0]                # een wantij valt droog
for r in res:
    p = min(PLAATS, key=lambda q: math.hypot((q[2] - r['lon']) * 0.6, q[1] - r['lat']))
    r['b'] = p[0]
res.sort(key=lambda r: r['lon'])
json.dump(res, open('data/wantijen.json', 'w'), ensure_ascii=False, separators=(',', ':'))
print(len(res), 'wantijen'); [print(r) for r in res]
