#!/usr/bin/env python3
"""Haalt de nieuwste Inland ENC 'Waddenzee met Diepte' van Rijkswaterstaat (vaarweginformatie.nl, wekelijks) op,
zet de cellen (1R7WAD*, 1R7EMS*) om naar enc/*.json en werkt enc/index.json bij.
De download-link staat in de NL-catalogus van chartcatalogs (dezelfde als OpenCPN gebruikt).
Schrijft 'nieuw=1' naar $GITHUB_OUTPUT als er een nieuwe editie was."""
import os, sys, json, re, glob, shutil, subprocess, urllib.request, zipfile, tempfile, xml.etree.ElementTree as ET

CATALOGUS = 'https://raw.githubusercontent.com/chartcatalogs/catalogs/master/NL_IENC_Catalog.xml'
STEMPEL = 'enc/ienc-wadden.json'
PREFIX = ('1R7WAD', '1R7EMS')

def haal(url, pad=None):
    req = urllib.request.Request(url, headers={'User-Agent': 'VaarKaart (github.com/henicolai/vaarkaart)'})
    with urllib.request.urlopen(req, timeout=300) as r:
        data = r.read()
    if pad:
        open(pad, 'wb').write(data)
    return data

def uit(k, v):
    f = os.environ.get('GITHUB_OUTPUT')
    if f:
        open(f, 'a').write(f'{k}={v}\n')
    print(k, '=', v)

cat = ET.fromstring(haal(CATALOGUS))
kaart = None
for c in cat.iter('chart'):
    t = (c.findtext('title') or '')
    if t.lower().startswith('waddenzee met diepte'):
        kaart = c; break
if kaart is None:
    print('Waddenzee niet gevonden in de catalogus'); uit('nieuw', 0); sys.exit(0)
url = kaart.findtext('zipfile_location'); stamp = kaart.findtext('zipfile_datetime'); titel = kaart.findtext('title')
oud = {}
if os.path.exists(STEMPEL):
    oud = json.load(open(STEMPEL))
if oud.get('stamp') == stamp and '--forceer' not in sys.argv:
    print('al bijgewerkt:', titel); uit('nieuw', 0); sys.exit(0)

tmp = tempfile.mkdtemp()
zp = os.path.join(tmp, 'w.zip')
print('downloaden', titel, url)
haal(url, zp)
with zipfile.ZipFile(zp) as z:
    z.extractall(tmp)
wortels = [d for d in glob.glob(os.path.join(tmp, '**', 'ENC_ROOT'), recursive=True)]
if not wortels:
    print('geen ENC_ROOT in de zip'); uit('nieuw', 0); sys.exit(1)
bron = None
for w in wortels:
    for d in glob.glob(os.path.join(w, '**', '1R7WAD01'), recursive=True):
        bron = os.path.dirname(d)
if not bron:
    print('geen 1R7WAD-cellen gevonden'); uit('nieuw', 0); sys.exit(1)

out = os.path.join(tmp, 'out')
subprocess.run([sys.executable, 'scripts/enc_conv.py', bron, out], check=True, cwd=os.getcwd())
nieuw = json.load(open(os.path.join(out, 'index.json')))
nieuw = [dict(c, mz=12) for c in nieuw if c['n'].startswith(PREFIX)]
for c in nieuw:
    shutil.copy(os.path.join(out, c['n'] + '.json'), os.path.join('enc', c['n'] + '.json'))
idx = json.load(open('enc/index.json'))
namen = {c['n'] for c in nieuw}
idx = [c for c in idx if c['n'] not in namen] + nieuw
json.dump(idx, open('enc/index.json', 'w'), separators=(',', ':'), ensure_ascii=False)
json.dump({'stamp': stamp, 'titel': titel, 'url': url, 'cellen': {c['n']: c['d'] for c in nieuw}},
          open(STEMPEL, 'w'), ensure_ascii=False, indent=1)
shutil.rmtree('src', ignore_errors=True)   # werkmap van enc_conv
print(len(nieuw), 'cellen bijgewerkt')
uit('nieuw', 1)
