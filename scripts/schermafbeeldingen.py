"""Schermafbeeldingen van de live VaarKaart voor de presentatie (draait in GitHub Actions, met netwerk)."""
import asyncio
from playwright.async_api import async_playwright
URL = 'https://henicolai.github.io/vaarkaart/'
SCENES = [
  ('1-wad-route', {'width': 1400, 'height': 900}, """
     vkOpenTab('route');
     ['toggle-overzicht','toggle-boeinamen','toggle-dieptestaat'].forEach(id=>{const c=document.getElementById(id); if(!c.checked){c.checked=true;c.dispatchEvent(new Event('change'))}});
     document.getElementById('rp-vaarweg').checked=true;
     rpZetPunt('start',53.175,5.405,'Harlingen'); rpZetPunt('eind',53.361,5.222,'West-Terschelling');""",
   "map.fitBounds([[53.15,5.15],[53.38,5.45]]);", 'rp-vertrek-advies'),
  ('2-boeien-verlegd', {'width': 1400, 'height': 900}, """
     vkOpenTab('kaart');
     ['toggle-overzicht','toggle-boeinamen','toggle-vastebakens'].forEach(id=>{const c=document.getElementById(id); if(!c.checked){c.checked=true;c.dispatchEvent(new Event('change'))}});
     map.setView([53.3275,5.1745],15);""", "const d=document.querySelector('#beton-wijz details'); if(d) d.open=true; const s=document.getElementById('sidebar'); const b=document.getElementById('beton-wijz'); if(s&&b) s.scrollTop=b.offsetTop-200;", None),
  ('3-friese-meren', {'width': 1400, 'height': 900}, """
     vkOpenTab('kaart');
     document.querySelectorAll('.vk-voorkeuze-knoppen button')[1].click();""", "map.setView([53.01,5.70],13);", None),
  ('4-enc-zeekaart', {'width': 1400, 'height': 900}, """
     vkOpenTab('kaart');
     ['toggle-enc','toggle-boeinamen'].forEach(id=>{const c=document.getElementById(id); if(!c.checked){c.checked=true;c.dispatchEvent(new Event('change'))}});
     map.setView([53.30,5.10],12);""", "", None),
  ('5-telefoon-navigatie', {'width': 390, 'height': 844}, """
     ['toggle-overzicht','toggle-boeinamen'].forEach(id=>{const c=document.getElementById(id); if(!c.checked){c.checked=true;c.dispatchEvent(new Event('change'))}});
     document.getElementById('rp-vaarweg').checked=true;
     rpZetPunt('start',53.175,5.42,'Harlingen'); rpZetPunt('eind',53.205,5.79,'Leeuwarden');""",
   "const q=rpLaatsteRoute.lijn[Math.floor(rpLaatsteRoute.lijn.length*0.3)]; layoutPositie(q[0],q[1],2.6,80); map.setView(q,14);", None),
]
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        import os
        alleen = os.environ.get('ALLEEN', '')
        for naam, vp, js, js2, el in SCENES:
            if alleen and not naam.startswith(alleen): continue
            ctx = await b.new_context(viewport=vp, device_scale_factor=2, is_mobile=vp['width'] < 500, has_touch=vp['width'] < 500,
                                      locale='nl-NL', timezone_id='Europe/Amsterdam')
            await ctx.add_init_script("localStorage.setItem('vaarkaart_welkom','1');")
            pg = await ctx.new_page()
            await pg.goto(URL, wait_until='networkidle'); await pg.wait_for_timeout(3000)
            await pg.evaluate(js); await pg.wait_for_timeout(12000)
            if js2: await pg.evaluate(js2)
            await pg.wait_for_timeout(9000)
            await pg.evaluate("document.querySelectorAll('.notify').forEach(n=>n.style.display='none')")
            await pg.screenshot(path=f'shots/{naam}.png')
            if el:
                e = await pg.query_selector('#' + el)
                if e: await e.screenshot(path=f'shots/{naam}-advies.png')
            await ctx.close()
        await b.close()
asyncio.run(main())
