#!/usr/bin/env python3
"""Bouwt het vaarwegennet (route/vaarnet.json) uit de binnenvaart-ENC-cellen in enc/.
Knopen = kruisingen en eindpunten van vaarweg-hartlijnen (WTWAXS); kanten = stukken hartlijn,
met bruggen (doorvaarthoogte), hoogspanningskabels en sluizen erop."""
import json, glob, math, sys, os, re
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import osm_hoogte
from collections import defaultdict
from shapely.geometry import LineString, Polygon, Point
from shapely.strtree import STRtree
from shapely.ops import unary_union

ENC = sys.argv[1] if len(sys.argv) > 1 else 'enc'
UIT = sys.argv[2] if len(sys.argv) > 2 else 'route/vaarnet.json'
SNAP = 30.0      # meter: eindpunten samenvoegen / aan lijn hangen
KM_LAT = 111320.0

def dec(co, q):
    pts = []; lo = la = 0
    for i in range(0, len(co) - 1, 2):
        if q: lo += co[i]; la += co[i + 1]; pts.append((lo / q, la / q))
        else: pts.append((co[i], co[i + 1]))
    return pts

lijnen = []        # (coords lon/lat, naam)
bruggen = []       # (Polygon, attrs)
kabels = []        # (LineString, attrs)
sluizen = []       # (Polygon, attrs)
oevers = []        # LineString: oevers, kades, land
# de Waddenzee/Zeeland-cellen 'met diepte' (ienc_wadden.py) zijn voor het dieptegrid; het vaarwegennet staat al in de gewone cellen
IENC_DIEPTE = re.compile(r'^(1R7(WAD|EMS)|1R7[5-7][0-9A-Z]{3}I\.)')
for f in sorted(glob.glob(os.path.join(ENC, '1R*.json'))):
    if IENC_DIEPTE.match(os.path.basename(f)): continue
    d = json.load(open(f)); q = d.get('q') or 0
    for c, t, co, p in d['f']:
        p = p or {}
        if c == 'WTWAXS' and t == 1:
            pts = dec(co, q)
            if len(pts) >= 2: lijnen.append((pts, p.get('OBJNAM', '')))
        elif c == 'BRIDGE':
            if t == 2:
                for r in co:
                    pts = dec(r, q)
                    if len(pts) >= 3:
                        try: bruggen.append((Polygon(pts).buffer(0), p))
                        except Exception: pass
            elif t == 1:
                pts = dec(co, q)
                if len(pts) >= 2: bruggen.append((LineString(pts).buffer(0.00008), p))
            elif t == 0:
                bruggen.append((Point(co[0], co[1]).buffer(0.0002), p))
        elif c == 'CBLOHD' and t == 1:
            pts = dec(co, q)
            if len(pts) >= 2 and p.get('VERCLR') is not None: kabels.append((LineString(pts), p))
        elif c in ('COALNE', 'SLCONS') and t in (1, 2):
            rings = [co] if t == 1 else co
            for r in rings:
                pts = dec(r, q)
                if len(pts) >= 2: oevers.append(LineString(pts))
        elif c == 'LNDARE' and t == 2:
            for r in co:
                pts = dec(r, q)
                if len(pts) >= 2: oevers.append(LineString(pts))
        elif c == 'LOKBSN' and t == 2:
            for r in co:
                pts = dec(r, q)
                if len(pts) >= 3:
                    try: sluizen.append((Polygon(pts).buffer(0), p))
                    except Exception: pass
print('hartlijnen', len(lijnen), 'bruggen', len(bruggen), 'kabels', len(kabels), 'sluizen', len(sluizen))

# --- OpenStreetMap: vaarwegen die niet in de binnenvaart-ENC staan (o.a. Friesland)
COS0 = math.cos(math.radians(52.5))
def mm(pt): return (pt[0] * 111320.0 * COS0, pt[1] * 111320.0)
info = [{} for _ in lijnen]          # per lijn: bron, maxdiepgang, maxhoogte, sluis, breedte
OSMV = 'data/osm/vaarwegen.json'
if os.path.exists(OSMV):
    from shapely.ops import unary_union
    encm = [LineString([mm(p) for p in pts]) for pts, _ in lijnen]
    encbuf = unary_union([g.buffer(60) for g in encm])
    def num(v):
        try: return float(str(v).replace(',', '.').split()[0].rstrip('m'))
        except Exception: return None
    staarten = []
    def voeg(pts, w):
        lijnen.append((pts, w.get('n', '')))
        cemt = str(w.get('c', '')).strip().upper()
        fac = 1.05 if cemt and cemt not in ('0', 'NO') else (1.3 if cemt == '0' else 1.5)   # kleine vaarten/grachten minder gunstig
        info.append({'osm': 1, 'md': num(w.get('md')), 'mh': num(w.get('mh')), 'sl': 1 if w.get('l') else 0, 'mb': num(w.get('mb')), 'f': fac})
    for w in json.load(open(OSMV)):
        pts = [tuple(p) for p in w['p']]
        g = LineString([mm(p) for p in pts])
        if g.length < 1: continue
        if g.intersection(encbuf).length / g.length > 0.6:                   # ENC dekt dit (grotendeels) al
            # wel de uiteinden houden die buiten de ENC vallen, anders ontstaat er een gat (Jeltesleat bij Heeg: ENC houdt halverwege op)
            rest = g.difference(encbuf)
            for r_ in getattr(rest, 'geoms', [rest]):
                if r_.is_empty or r_.length < 60: continue
                e0, e1 = Point(g.coords[0]), Point(g.coords[-1])
                if min(r_.distance(e0), r_.distance(e1)) > 1: continue
                staarten.append(([(x / (111320.0 * COS0), y / 111320.0) for x, y in r_.coords], w))
            continue
        voeg(pts, w)
    n_osm = len(lijnen) - len(encm)
    for pts, w in staarten: voeg(pts, w)
    print('OSM-vaarwegen toegevoegd', n_osm, 'losse eindstukken', len(staarten))
    # losse OSM-uiteinden met een kort verbindingsstuk aan de dichtstbijzijnde ENC-hartlijn hangen (tot 120 m)
    encboom = STRtree(encm); n_ver = 0
    alle = [LineString([mm(p) for p in pts]) for pts, _ in lijnen]; alleboom = STRtree(alle)
    for i in range(len(encm), len(lijnen)):
        g = alle[i]
        for eind in (Point(g.coords[0]), Point(g.coords[-1])):
            buren = [j for j in alleboom.query(eind.buffer(30)) if j != i and alle[j].distance(eind) <= 30]
            if buren: continue
            best = None
            for j in encboom.query(eind.buffer(120)):
                d = encm[j].distance(eind)
                if d <= 120 and (best is None or d < best[0]): best = (d, j)
            if best:
                q = encm[best[1]].interpolate(encm[best[1]].project(eind))
                a_ = (eind.x / (111320.0 * COS0), eind.y / 111320.0); b_ = (q.x / (111320.0 * COS0), q.y / 111320.0)
                lijnen.append(([a_, b_], lijnen[i][1])); info.append({'osm': 1}); n_ver += 1
    print('verbindingsstukken', n_ver)


# --- lokale meter-projectie (equirectangulair rond 52.5°)
COS = math.cos(math.radians(52.5))
def m(pt): return (pt[0] * KM_LAT * COS, pt[1] * KM_LAT)
def ll(xy): return (xy[0] / (KM_LAT * COS), xy[1] / KM_LAT)

geoms = [LineString([m(p) for p in pts]) for pts, _ in lijnen]
boom = STRtree(geoms)

# --- splitsingspunten per lijn: eindpunten van andere lijnen die dichtbij liggen
splits = defaultdict(list)   # lijn-index -> lijst afstanden langs lijn
for i, g in enumerate(geoms):
    for eind in (Point(g.coords[0]), Point(g.coords[-1])):
        for j in boom.query(eind.buffer(SNAP)):
            if j == i: continue
            h = geoms[j]
            if h.distance(eind) <= SNAP:
                s = h.project(eind)
                if SNAP < s < h.length - SNAP: splits[j].append(s)
# kruisingen van lijnen (zonder gedeeld eindpunt)
for i, g in enumerate(geoms):
    for j in boom.query(g):
        if j <= i: continue
        x = g.intersection(geoms[j])
        if x.is_empty: continue
        for pt in getattr(x, 'geoms', [x]):
            if pt.geom_type != 'Point': continue
            for k in (i, j):
                s = geoms[k].project(pt)
                if SNAP < s < geoms[k].length - SNAP: splits[k].append(s)

# --- knopen: geclusterd op raster met SNAP-tolerantie
knopen = []; raster = defaultdict(list)
def knoop(xy):
    cx, cy = int(xy[0] // SNAP), int(xy[1] // SNAP)
    best = None; bd = SNAP
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for k in raster[(cx + dx, cy + dy)]:
                dd = math.hypot(knopen[k][0] - xy[0], knopen[k][1] - xy[1])
                if dd < bd: bd = dd; best = k
    if best is not None: return best
    knopen.append(xy); raster[(cx, cy)].append(len(knopen) - 1); return len(knopen) - 1

def stuk(g, a, b):
    """deel van lijn g van afstand a tot b"""
    pts = [g.interpolate(a).coords[0]]
    acc = 0.0; c = list(g.coords)
    for k in range(1, len(c)):
        seg = math.hypot(c[k][0] - c[k-1][0], c[k][1] - c[k-1][1]); acc += seg
        if a < acc < b: pts.append(c[k])
    pts.append(g.interpolate(b).coords[0])
    return LineString(pts)

kanten = []
for i, g in enumerate(geoms):
    ss = sorted(set(round(s, 1) for s in splits[i]))
    grenzen = [0.0] + [s for s in ss] + [g.length]
    # te dicht opeenvolgende splitsingen samenvoegen
    gz = [grenzen[0]]
    for s in grenzen[1:]:
        if s - gz[-1] > 5: gz.append(s)
    gz[-1] = g.length
    for a, b in zip(gz, gz[1:]):
        if b - a < 1: continue
        st = stuk(g, a, b).simplify(4)
        ka = knoop(st.coords[0]); kb = knoop(st.coords[-1])
        if ka == kb and st.length < 2 * SNAP: continue
        kanten.append([ka, kb, st, lijnen[i][1], info[i] if i < len(info) else {}])
print('knopen', len(knopen), 'kanten', len(kanten))

# --- bruggen, kabels, sluizen op kanten zetten
def pm(poly):
    from shapely.ops import transform
    return transform(lambda x, y, z=None: (x * KM_LAT * COS, y * KM_LAT), poly)
bg = [pm(b) for b, _ in bruggen]; bb = STRtree(bg)
kg = [pm(k) for k, _ in kabels]; kb_ = STRtree(kg) if kg else None
sg = [pm(s) for s, _ in sluizen]; sb = STRtree(sg) if sg else None
OPEN = {'2', '3', '4', '5', '7', '8'}   # beweegbaar: draai, hef, bascule, ophaal, ...
og = [pm(o) for o in oevers]; ob = STRtree(og)
# OSM-bruggen (alleen gebruikt op OSM-vaarwegen)
osmbr = []
if os.path.exists('data/osm/bruggen.json'):
    def num2(v):
        try: return float(str(v).replace(',', '.').split()[0].rstrip('m'))
        except Exception: return None
    for b_ in json.load(open('data/osm/bruggen.json')):
        if len(b_['p']) < 2: continue
        hh = num2(b_.get('h'))
        if hh is None:
            mid = b_['p'][len(b_['p']) // 2]; z = osm_hoogte.zoek(mid[1], mid[0])
            if z and z[0] is not None: hh = float(z[0])
        osmbr.append((LineString([(p[0] * KM_LAT * COS, p[1] * KM_LAT) for p in b_['p']]), b_, hh))
osmbb = STRtree([x[0] for x in osmbr]) if osmbr else None
print('OSM-bruggen', len(osmbr))
print('oeverlijnen', len(og))
namen = {}; naamlijst = []
uit_k = []
for ka, kb, st, naam, inf in kanten:
    br = []
    for j in bb.query(st):
        if not bg[j].intersects(st): continue
        p = bruggen[j][1]; cat = str(p.get('CATBRG', '1')).split(',')[0]
        vast = p.get('VERCLR'); dicht = p.get('VERCCL'); open_ = p.get('VERCOP')
        beweeg = cat in OPEN or dicht is not None or open_ is not None
        h = dicht if dicht is not None else vast
        pos = st.project(bg[j].centroid)
        br.append([round(pos), 1 if beweeg else 0, None if h is None else round(float(h), 2), p.get('OBJNAM', '')])
    if inf.get('osm') and osmbb is not None:
        for j in osmbb.query(st):
            lg, bt, hh = osmbr[j]
            if not lg.intersects(st): continue
            x = st.intersection(lg)
            pos = st.project(x.representative_point() if not x.is_empty else lg.centroid)
            beweeg = bool(bt.get('mv'))
            br.append([round(pos), 1 if beweeg else 0, hh, bt.get('n', '')])
    if inf.get('mh'):
        br.append([round(st.length / 2), 0, inf['mh'], 'Maximale doorvaarthoogte (OSM)'])
    if kb_:
        for j in kb_.query(st):
            if kg[j].intersects(st):
                pos = st.project(st.intersection(kg[j]).representative_point())
                br.append([round(pos), 2, round(float(kabels[j][1]['VERCLR']), 2), 'hoogspanningskabel'])
    sl = ['Sluis' + (' ' + naam if naam else '')] if inf.get('sl') else []
    if sb:
        for j in sb.query(st):
            if sg[j].intersects(st): sl.append(sluizen[j][1].get('OBJNAM', 'sluis'))
    # dubbele bruggen (zelfde brug in overlappende cellen) samenvoegen
    br.sort(key=lambda x: x[0]); bs = []
    for b in br:
        if bs and abs(bs[-1][0] - b[0]) < 40 and bs[-1][1] == b[1]:
            if b[2] is not None and (bs[-1][2] is None or b[2] < bs[-1][2]): bs[-1][2] = b[2]
            if not bs[-1][3] and b[3]: bs[-1][3] = b[3]
            continue
        bs.append(b)
    # rechts houden: verschuiving naar het midden van de stuurboordhelft (halve afstand tot de dichtste oever)
    afst = []
    L = st.length; n = max(2, int(L // 80) + 1)
    for kk in range(n):
        pt = st.interpolate(L * (kk + 0.5) / n)
        best = None
        for j in ob.query(pt.buffer(400)):
            dd = og[j].distance(pt)
            if best is None or dd < best: best = dd
        if best is not None: afst.append(best)
    if len(afst) >= max(1, n // 2):
        afst.sort(); hw = afst[len(afst) // 4]          # voorzichtig: 25%-kwantiel
        schuif = int(max(0, min(45, 0.5 * hw)))
        if hw < 6: schuif = 0
    else:
        schuif = 0                                       # geen oevers in de buurt (meer, open water)
    if inf.get('osm') and not schuif and inf.get('mb'): schuif = int(max(0, min(45, inf['mb'] / 4)))
    if naam not in namen: namen[naam] = len(naamlijst); naamlijst.append(naam)
    # geometrie als gehele verschillen (×1e5, ~1 m)
    pts = [ll(c) for c in st.coords]; g = []; px = py = 0
    for lo, la in pts:
        x = round(lo * 1e5); y = round(la * 1e5); g += [x - px, y - py]; px, py = x, y
    uit_k.append([ka, kb, round(st.length), namen[naam], g, bs, sorted(set(sl)), schuif, round(inf['md'], 2) if inf.get('md') else 0, 1 if inf.get('osm') else 0, inf.get('f', 1)])
uit = {'v': 1, 'snap': SNAP, 'k': [[round(ll(n)[0], 6), round(ll(n)[1], 6)] for n in knopen], 'e': uit_k, 'namen': naamlijst}
os.makedirs(os.path.dirname(UIT) or '.', exist_ok=True)
json.dump(uit, open(UIT, 'w'), separators=(',', ':'))
nb = sum(len(e[5]) for e in uit_k)
print('geschreven', UIT, os.path.getsize(UIT) // 1024, 'kB; bruggen/kabels op route', nb, 'sluizen', sum(1 for e in uit_k if e[6]))
