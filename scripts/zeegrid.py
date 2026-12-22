#!/usr/bin/env python3
"""Maakt een dieptegrid (route/zee/*.png) uit de zeekaart-ENC-cellen (NL*) voor de routeplanner op zee en Wadden.
Per cel ~55 m. Rood = diepte-code (0 = land/onbekend, anders (diepte+5 m)*10+1, max 250),
groen = vlaggen (1 vaargeul, 2 gebaggerd, 4 nabij boei/baken, 8 obstakel, 16 sluis/havenpassage, 32 binnen de betonning),
blauw = diepte-code onder een dunne havendam/kadelijn (alleen nabij start/eind passeerbaar)."""
import re, json, os, sys, math
import numpy as np
from PIL import Image, ImageDraw

ENC = sys.argv[1] if len(sys.argv) > 1 else 'enc'
UIT = sys.argv[2] if len(sys.argv) > 2 else 'route/zee'
LON0, LAT0, LON1, LAT1 = 2.5, 50.7, 7.4, 54.0
DX, DY = 0.0008, 0.0005
TILE = 0.1
W = int(round((LON1 - LON0) / DX)); H = int(round((LAT1 - LAT0) / DY))
D = np.zeros((H, W), np.uint8)   # rij 0 = noord
F = np.zeros((H, W), np.uint8)
B = np.zeros((H, W), np.uint8)   # diepte onder havendam/kade-lijn (alleen bij start/eind te passeren)

def code(d):
    return int(max(1, min(250, round((d + 5) * 10) + 1)))
def px(lon, lat):
    return ((lon - LON0) / DX, (LAT1 - lat) / DY)
def dec(co, q):
    pts = []; lo = la = 0
    for i in range(0, len(co) - 1, 2):
        if q: lo += co[i]; la += co[i + 1]; pts.append((lo / q, la / q))
        else: pts.append((co[i], co[i + 1]))
    return pts
def oppervlak(pts):
    a = 0
    for i in range(len(pts)):
        x1, y1 = pts[i]; x2, y2 = pts[(i + 1) % len(pts)]; a += x1 * y2 - x2 * y1
    return abs(a) / 2

idx = json.load(open(os.path.join(ENC, 'index.json')))
# zeekaart-cellen (NL*) plus de Inland-ENC van de Waddenzee en Eems (1R7WAD*, 1R7EMS*, Rijkswaterstaat, wekelijks
# bijgewerkt, dieptevlakken per 0,5 m): die laatste komen als fijnste schaal als laatste en overschrijven alleen waar ze dieptevlakken hebben
IENC_WAD = ('1R7WAD', '1R7EMS')
_IENC_RE = re.compile(r'^1R7(WAD|EMS|[5-7][0-9A-Z]{3}I$)')   # Wadden, Eems en Zeeland (met diepte)
def is_ienc(n): return bool(_IENC_RE.match(n))
cellen = sorted([c for c in idx if c['n'].startswith('NL') or is_ienc(c['n'])], key=lambda c: (-c['s'], is_ienc(c['n'])))   # grof eerst, fijn overschrijft
for c in cellen:
    bb = c['bb']
    if bb[2] < LON0 or bb[0] > LON1 or bb[3] < LAT0 or bb[1] > LAT1: continue
    d = json.load(open(os.path.join(ENC, c['n'] + '.json'))); q = d.get('q') or 0
    x0 = max(0, int(px(bb[0], 0)[0]) - 1); x1 = min(W, int(px(bb[2], 0)[0]) + 2)
    y0 = max(0, int(px(0, bb[3])[1]) - 1); y1 = min(H, int(px(0, bb[1])[1]) + 2)
    if x1 <= x0 or y1 <= y0: continue
    w, h = x1 - x0, y1 - y0
    def loc(pts): return [(px(lo, la)[0] - x0, px(lo, la)[1] - y0) for lo, la in pts]
    # dekking
    mask = Image.new('L', (w, h), 0); md = ImageDraw.Draw(mask)
    for poly in (d.get('cov') or []):
        rings = poly if poly and isinstance(poly[0], list) else [poly]
        for k, r in enumerate(rings):
            pts = [(r[i], r[i + 1]) for i in range(0, len(r) - 1, 2)]
            if len(pts) >= 3: md.polygon(loc(pts), fill=255 if k == 0 else 0)
    m = np.array(mask) > 0
    if not m.any(): continue
    dimg = Image.new('L', (w, h), 0); dd = ImageDraw.Draw(dimg)
    fimg = Image.new('L', (w, h), 0); fd = ImageDraw.Draw(fimg)
    vlakken = []
    for f in d['f']:
        cl, t, co, p = f[0], f[1], f[2], f[3] or {}
        if t != 2: continue
        if cl in ('DEPARE', 'DRGARE'):
            v = p.get('DRVAL1')
            if v is None: continue
            rs = [loc(dec(r, q)) for r in co]
            if len(rs[0]) >= 3:   # buitenring plus gaten: een gat is een ander dieptevlak en mag dit vlak niet overschrijven
                vlakken.append((0 if cl == 'DEPARE' else 1, -oppervlak(rs[0]), code(float(v)), rs, cl))
        elif cl in ('FAIRWY', 'DWRTPT'):
            for r in co[:1]:
                pts = dec(r, q)
                if len(pts) >= 3: fd.polygon(loc(pts), fill=1)
    # groot eerst, klein later (gaten zijn meestal kleinere vlakken); gebaggerd na diepte
    vlakken.sort(key=lambda x: (x[0], x[1]))
    da = np.array(dimg); fa = np.array(fimg)
    def vlakmasker(rs):
        xs = [x for r in rs[:1] for x, _ in r]; ys = [y for r in rs[:1] for _, y in r]
        bx0, by0 = max(0, int(min(xs)) - 1), max(0, int(min(ys)) - 1)
        bx1, by1 = min(w, int(max(xs)) + 2), min(h, int(max(ys)) + 2)
        if bx1 <= bx0 or by1 <= by0: return None
        g = Image.new('L', (bx1 - bx0, by1 - by0), 0); gd = ImageDraw.Draw(g)
        for k, r in enumerate(rs):
            if len(r) >= 3: gd.polygon([(x - bx0, y - by0) for x, y in r], fill=1 if k == 0 else 0)
        return (slice(by0, by1), slice(bx0, bx1)), np.array(g) > 0
    for _, _, v, rs, cl in vlakken:
        mk = vlakmasker(rs)
        if mk is None: continue
        sl_, mm = mk
        sub = da[sl_]; sub[mm] = v
        if cl == 'DRGARE': fsub = fa[sl_]; fsub[mm] |= 2
    # land
    limg = Image.new('L', (w, h), 0); ld = ImageDraw.Draw(limg)
    for f in d['f']:
        cl, t, co, p = f[0], f[1], f[2], f[3] or {}
        if cl in ('LNDARE',) and t == 2:
            for k, r in enumerate(co):
                pts = dec(r, q)
                if len(pts) >= 3: ld.polygon(loc(pts), fill=255 if k == 0 else 0)
        elif cl == 'LNDARE' and t == 1:
            pts = dec(co, q)
            if len(pts) >= 2: ld.line(loc(pts), fill=255, width=1)
    la = np.array(limg) > 0
    # dammen, kades, golfbrekers (dunne lijnen): apart, zodat haveningangen bij start/eind te passeren blijven
    simg = Image.new('L', (w, h), 0); sd = ImageDraw.Draw(simg)
    for f in d['f']:
        cl, t, co, p = f[0], f[1], f[2], f[3] or {}
        if cl == 'SLCONS' and t in (1, 2):
            rings = [co] if t == 1 else co
            for r in rings:
                pts = dec(r, q)
                if len(pts) >= 2: sd.line(loc(pts), fill=255, width=1)
    sl = (np.array(simg) > 0) & ~la
    ba = np.where(sl, da, 0).astype(np.uint8)
    da[la] = 0
    da[sl] = 0
    # obstakels (punten)
    for f in d['f']:
        cl, t, co, p = f[0], f[1], f[2], f[3] or {}
        if t != 0 or cl not in ('OBSTRN', 'WRECKS', 'UWTROC'): continue
        x, y = px(co[0], co[1]); x -= x0; y -= y0
        xi, yi = int(x), int(y)
        if not (0 <= xi < w and 0 <= yi < h): continue
        vs = p.get('VALSOU'); wl = str(p.get('WATLEV', ''))
        if vs is None and wl in ('1', '2'): v = 0          # droogvallend/altijd boven water
        else: v = code(float(vs)) if vs is not None else code(0.0)
        sl = (slice(max(0, yi - 1), yi + 2), slice(max(0, xi - 1), xi + 2))
        cur = da[sl]; da[sl] = np.where(cur > 0, np.minimum(cur, v) if v else 0, cur)
        fa[sl] |= 8
    # boeien en bakens: vlag in straal ~150 m
    for f in d['f']:
        cl, t, co, p = f[0], f[1], f[2], f[3] or {}
        if t != 0 or cl not in ('BOYLAT', 'BCNLAT', 'BOYSAW', 'BOYCAR', 'BCNCAR'): continue
        x, y = px(co[0], co[1]); xi, yi = int(x - x0), int(y - y0)
        if 0 <= xi < w and 0 <= yi < h:
            fa[max(0, yi - 3):yi + 4, max(0, xi - 2):xi + 3] |= 4
    # alleen binnen de dekking overschrijven
    Dv = D[y0:y1, x0:x1]; Fv = F[y0:y1, x0:x1]; Bv = B[y0:y1, x0:x1]
    if is_ienc(c['n']):
        m = m & ((da > 0) | la)          # Inland-ENC: alleen waar een dieptevlak (of land) staat; elders blijft de zeekaart
        Dv[m] = da[m]; Fv[m] |= fa[m]; Bv[m] = np.maximum(Bv[m], ba[m])
    else:
        Dv[m] = da[m]; Fv[m] = fa[m]; Bv[m] = ba[m]
    print(c['n'], c['s'], 'klaar', flush=True)

# droogvallende platen verfijnen met de losse dieptecijfers (SOUNDG): de zone "0 tot 5 m droogvallend" is te grof
from scipy.spatial import cKDTree
sx, sy, sd = [], [], []
COSG = math.cos(math.radians(53))
for c in cellen:
    d = json.load(open(os.path.join(ENC, c['n'] + '.json')))
    s_ = d.get('snd') or []
    for i in range(0, len(s_) - 2, 3):
        if s_[i + 2] is None: continue
        sx.append(s_[i] * 111320 * COSG); sy.append(s_[i + 1] * 111320); sd.append(float(s_[i + 2]))
if sd:
    boom = cKDTree(np.c_[sx, sy]); sd = np.array(sd)
    # Inland-ENC: droogvallende vlakken staan als 0..2 m en 2..4 m droogvallend (DRVAL1 -2 / -4). Zonder verfijning
    # liggen alle wantijen op -2 m en vindt de planner geen route binnendoor (bijv. Terschelling - Ameland over het
    # wantij van Oosterom). De dieptecijfers liggen daar ~100 m uit elkaar: neem de hoogste plaat binnen 130 m,
    # begrensd tot het eigen dieptevlak.
    for laag, hoog in ((-2.0, 0.0), (-3.0, -2.0), (-4.0, -2.0)):
        ys, xs = np.nonzero(D == code(laag))
        if not len(ys): continue
        mx = (LON0 + (xs + 0.5) * DX) * 111320 * COSG; my = (LAT1 - (ys + 0.5) * DY) * 111320
        buren = boom.query_ball_point(np.c_[mx, my], r=130)
        n = 0
        for k, b_ in enumerate(buren):
            if not b_: continue
            v = max(laag, min(hoog, sd[b_].min()))
            if code(v) != D[ys[k], xs[k]]: D[ys[k], xs[k]] = code(v); n += 1
        print('droogvalvlak', laag, 'verfijnd', n, 'van', len(ys))
    ys, xs = np.nonzero(D == code(-5.0))               # cellen in de droogvalzone (-5 .. 0 m)
    mx = (LON0 + (xs + 0.5) * DX) * 111320 * COSG; my = (LAT1 - (ys + 0.5) * DY) * 111320
    buren = boom.query_ball_point(np.c_[mx, my], r=700)
    n = 0
    for k, b_ in enumerate(buren):
        if not b_: continue
        v = sd[b_].min()                                # voorzichtig: de hoogste plaat in de buurt
        v = max(-5.0, min(0.0, v))
        D[ys[k], xs[k]] = code(v); n += 1
    print('droogvalcellen verfijnd met dieptecijfers', n, 'van', len(ys))

# betonde geulen: driehoeken tussen rode (bakboord) en groene (stuurboord) lateraalboeien/-bakens -> vlag 32
from scipy.spatial import Delaunay
merk = {}
for c in cellen:
    d = json.load(open(os.path.join(ENC, c['n'] + '.json')))
    for f in d['f']:
        cl, t, co, p = f[0], f[1], f[2], f[3] or {}
        if t != 0 or cl not in ('BOYLAT', 'BCNLAT'): continue
        cat = p.get('CATLAM')
        if cat not in (1, 2, 3, 4): continue
        kant = 0 if cat in (1, 3) else 1          # 0 = bakboord (rood), 1 = stuurboord (groen)
        sleutel = (round(co[0] / 0.0003), round(co[1] / 0.0002))
        merk[sleutel] = (co[0], co[1], kant)
pts = list(merk.values()); print('lateraalmerken', len(pts))
if len(pts) > 3:
    COSM = math.cos(math.radians(53))
    xy = np.array([[p[0] * 111320 * COSM, p[1] * 111320] for p in pts])
    tri = Delaunay(xy); n = 0
    gimg = Image.new('L', (W, H), 0); gd = ImageDraw.Draw(gimg)
    for s3 in tri.simplices:
        kanten = {pts[i][2] for i in s3}
        if len(kanten) < 2: continue                       # alleen driehoeken met rood én groen
        lens = [np.hypot(*(xy[s3[i]] - xy[s3[(i + 1) % 3]])) for i in range(3)]
        if max(lens) > 2200: continue
        poly = [px(pts[i][0], pts[i][1]) for i in s3]
        if max(lens) > 1100:
            # brede geul: alleen als de driehoek grotendeels diep water is (niet over platen tussen twee geulen)
            xs = [q[0] for q in poly]; ys = [q[1] for q in poly]
            bx0, bx1, by0, by1 = int(min(xs)), int(max(xs)) + 1, int(min(ys)), int(max(ys)) + 1
            if bx1 <= bx0 or by1 <= by0: continue
            tm = Image.new('L', (bx1 - bx0, by1 - by0), 0)
            ImageDraw.Draw(tm).polygon([(q[0] - bx0, q[1] - by0) for q in poly], fill=1)
            tm = np.array(tm) > 0
            sub = D[by0:by1, bx0:bx1]
            if tm.sum() == 0 or (sub[tm] >= code(1.0)).mean() < 0.75: continue
        gd.polygon(poly, fill=1); n += 1
    g = np.array(gimg) > 0
    g &= (D > 0) | (B > 0)
    F[g] |= 32
    print('geul-driehoeken', n, 'cellen', int(g.sum()))

# sluis- en havenpassages: korte stukken vaarweg-hartlijn (binnenvaart-ENC) die twee wateren verbinden
VN = os.path.join(os.path.dirname(UIT.rstrip('/')) or '.', 'vaarnet.json')
if os.path.exists(VN):
    vn = json.load(open(VN)); n = 0
    D0 = D.copy()   # alleen echte wateren uit de ENC tellen; anders gaan ingebrande passages als 'water' doorwoekeren door stadsgrachten
    def water(x, y, r=3):
        x, y = int(x), int(y)
        if not (0 <= x < W and 0 <= y < H): return False
        return D0[max(0, y - r):y + r + 1, max(0, x - r):x + r + 1].max() > 0
    for e in vn['e']:
        sluis = bool(e[6])
        if e[2] > (6000 if sluis else 4000): continue
        g = e[4]; pts = []; lo = la = 0
        for i in range(0, len(g), 2): lo += g[i]; la += g[i + 1]; pts.append(px(lo / 1e5, la / 1e5))
        r = 20 if sluis else 6
        if not (water(*pts[0], r) or water(*pts[-1], r)): continue
        if not sluis and not (water(*pts[0], r) and water(*pts[-1], r)): continue
        cel = []
        for (xa, ya), (xb, yb) in zip(pts, pts[1:]):
            st = int(max(abs(xb - xa), abs(yb - ya))) + 1
            for k in range(st + 1):
                x = int(round(xa + (xb - xa) * k / st)); y = int(round(ya + (yb - ya) * k / st))
                if 0 <= x < W and 0 <= y < H: cel.append((y, x))
        # uiteinden in de lijnrichting doortrekken tot open water (haveningang)
        for (pa, pb) in ((pts[1], pts[0]), (pts[-2], pts[-1])):
            vx, vy = pb[0] - pa[0], pb[1] - pa[1]; L = math.hypot(vx, vy)
            if L < 1e-6: continue
            vx, vy = vx / L, vy / L
            for k in range(1, 18):
                xx, yy = int(round(pb[0] + vx * k)), int(round(pb[1] + vy * k))
                if not (2 <= yy < H - 2 and 2 <= xx < W - 2): break
                cel.append((yy, xx))
                if D0[yy - 2:yy + 3, xx - 2:xx + 3].min() > 0: break   # open water bereikt
        droog = [c for c in cel if D0[c] == 0]
        if not droog or len(droog) > (220 if sluis else 120): continue
        for (cy, cx) in cel:      # 3 cellen breed, zodat de doorgang niet door een hoek wordt afgesneden
            for yy in range(cy - 1, cy + 2):
                for xx in range(cx - 1, cx + 2):
                    if 0 <= yy < H and 0 <= xx < W and D[yy, xx] < code(3.0):
                        D[yy, xx] = code(3.0); F[yy, xx] |= 16; B[yy, xx] = 0
        n += 1
    print('passages ingebrand', n)

# tegels wegschrijven
os.makedirs(UIT, exist_ok=True)
tw, th = int(round(TILE / DX)), int(round(TILE / DY))
lijst = []; tot = 0
for ty in range(0, H, th):
    for tx in range(0, W, tw):
        dsub = D[ty:ty + th, tx:tx + tw]
        if not dsub.any(): continue
        fsub = F[ty:ty + th, tx:tx + tw]
        bsub = B[ty:ty + th, tx:tx + tw]
        img = np.zeros((th, tw, 3), np.uint8); img[:dsub.shape[0], :dsub.shape[1], 0] = dsub; img[:dsub.shape[0], :dsub.shape[1], 1] = fsub; img[:dsub.shape[0], :dsub.shape[1], 2] = bsub
        ix, iy = tx // tw, ty // th
        fn = os.path.join(UIT, f'{ix}_{iy}.png')
        Image.fromarray(img, 'RGB').save(fn, optimize=True)
        tot += os.path.getsize(fn); lijst.append(f'{ix}_{iy}')
# poorten: knopen van het vaarwegennet die in het dieptegrid op water liggen (overstap binnen <-> zee)
if os.path.exists(VN):
    poort = []
    for i, (lo, la) in enumerate(vn['k']):
        x, y = px(lo, la); x, y = int(x), int(y)
        if 0 <= x < W and 0 <= y < H and D[max(0, y - 1):y + 2, max(0, x - 1):x + 2].max() >= code(1.5): poort.append(i)
    json.dump(poort, open(os.path.join(UIT, 'poorten.json'), 'w'), separators=(',', ':'))
    print('poorten', len(poort))
json.dump({'v': 1, 'lon0': LON0, 'lat1': LAT1, 'dx': DX, 'dy': DY, 'tw': tw, 'th': th, 'tegels': lijst}, open(os.path.join(UIT, 'index.json'), 'w'), separators=(',', ':'))
print('tegels', len(lijst), 'totaal', tot // 1024, 'kB')
