#!/usr/bin/env python3
"""docs/handleiding.md -> handleiding.html (inhoudsopgave, tussenkoppen en zoekfunctie).
Pas de tekst aan in docs/handleiding.md en draai: python3 scripts/handleiding.py   (vereist: pip install markdown)"""
import html, os, re, unicodedata
import markdown

HIER = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
bron = open(os.path.join(HIER, 'docs/handleiding.md'), encoding='utf-8').read()

def slug(t):
    t = unicodedata.normalize('NFD', t.lower())
    return re.sub(r'[^a-z0-9]+', '-', ''.join(c for c in t if not unicodedata.combining(c))).strip('-')

def md(t):
    h = markdown.markdown(t, extensions=['tables', 'sane_lists'])
    h = h.replace('<table>', '<div class="tabel"><table>').replace('</table>', '</table></div>')
    return re.sub(r'<a href="http', '<a target="_blank" rel="noopener" href="http', h)

hoofdstukken, inhoud, nr, gebruikt = [], [], 0, set()
def uniek(s):
    u, n = s, 2
    while u in gebruikt: u, n = '%s-%d' % (s, n), n + 1
    gebruikt.add(u); return u

for stuk in re.split(r'^## ', bron, flags=re.M)[1:]:
    titel, _, tekst = stuk.partition('\n')
    delen = re.split(r'^### ', tekst, flags=re.M)
    hid = uniek(slug(titel)); kaal = html.escape(titel)
    if titel.startswith('Functies'):
        rijen = [[c.strip() for c in r.strip('| ').split(' | ')] for r in tekst.strip().split('\n')[2:]]
        kaarten = ''.join('<div class="functie deel"><span class="icoon">%s</span><h3>%s</h3><p>%s</p></div>' % (*[html.escape(x) for x in n.split(' ', 1)], html.escape(o)) for n, o in rijen)
        hoofdstukken.append('<section class="hoofdstuk functies" id="%s" data-titel="%s"><h2>%s</h2><div class="raster">%s</div></section>' % (hid, kaal, kaal, kaarten))
        inhoud.append((hid, '', kaal, [])); continue
    nr += 1; blok, subs = '', []
    if delen[0].strip(): blok += '<div class="deel">%s</div>' % md(delen[0])
    for d in delen[1:]:
        kop, _, t = d.partition('\n'); sid = uniek(hid + '-' + slug(kop)); subs.append((sid, html.escape(kop)))
        blok += '<div class="deel" id="%s"><h3>%s</h3>%s</div>' % (sid, html.escape(kop), md(t))
    hoofdstukken.append('<section class="hoofdstuk" id="%s" data-titel="%s"><h2><span class="nr">%d</span>%s</h2>%s</section>' % (hid, kaal, nr, kaal, blok))
    inhoud.append((hid, str(nr), kaal, subs))

toc = ''.join('<li><a href="#%s"><span class="nr">%s</span>%s</a>%s</li>' % (h, n or '·', t,
      '<ul>%s</ul>' % ''.join('<li><a href="#%s">%s</a></li>' % s for s in subs) if subs else '') for h, n, t, subs in inhoud)
sjabloon = open(os.path.join(HIER, 'scripts/handleiding_sjabloon.html'), encoding='utf-8').read()
uit = sjabloon.replace('{{INHOUD}}', toc).replace('{{HOOFDSTUKKEN}}', '\n\n'.join(hoofdstukken))
open(os.path.join(HIER, 'handleiding.html'), 'w', encoding='utf-8').write(uit)
print(nr, 'hoofdstukken,', sum(len(i[3]) for i in inhoud), 'onderdelen,', len(uit), 'tekens')
