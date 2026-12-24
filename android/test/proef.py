"""Proefvaart op een virtuele telefoon: opnemen met het scherm uit, app weggooien, GPX bewaren."""
import json, re, subprocess, sys, time, urllib.request, os
import websocket
PK = 'com.wpgps.vaarkaart'; fout = []
def adb(*a): return subprocess.run(['adb', *a], capture_output=True, text=True).stdout.strip()
def ok(naam, goed, extra=''):
    print(('GOED ' if goed else 'FOUT ') + naam, extra, flush=True)
    if not goed: fout.append(naam)
def foto(n):
    with open(f'shots/{n}.png', 'wb') as f: f.write(subprocess.run(['adb', 'exec-out', 'screencap', '-p'], capture_output=True).stdout)
class Pagina:
    def __init__(s, zoek='/vaarkaart/'):
        for _ in range(40):
            pid = adb('shell', 'pidof', PK)
            if pid:
                adb('forward', 'tcp:9222', f'localabstract:webview_devtools_remote_{pid}')
                try:
                    t = [x for x in json.load(urllib.request.urlopen('http://127.0.0.1:9222/json', timeout=5)) if zoek in x['url']]
                    if t: s.ws = websocket.create_connection(t[0]['webSocketDebuggerUrl'], timeout=60, suppress_origin=True); s.n = 0; return
                except Exception as e: pass
            time.sleep(2)
        raise SystemExit('geen verbinding met de app')
    def js(s, code):
        s.n += 1; s.ws.send(json.dumps({'id': s.n, 'method': 'Runtime.evaluate', 'params': {'expression': code, 'awaitPromise': True, 'returnByValue': True, 'userGesture': True}}))
        while True:
            m = json.loads(s.ws.recv())
            if m.get('id') == s.n:
                r = m.get('result') or {'result': m.get('error')}; return r['exceptionDetails']['exception'].get('description') if 'exceptionDetails' in r else r['result'].get('value', r['result'].get('message'))
plek = [5.4060, 53.1720]
def vaar(n):
    for _ in range(n):
        plek[0] += 0.0006; adb('emu', 'geo', 'fix', f'{plek[0]:.6f}', f'{plek[1]:.6f}'); time.sleep(2.2)
os.makedirs('shots', exist_ok=True)
H = re.search(r'[0-9a-f]{64}', open('index.html').read()).group(0)
for p in ('ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION', 'POST_NOTIFICATIONS'): adb('shell', 'pm', 'grant', PK, 'android.permission.' + p)
adb('logcat', '-c')
adb('shell', 'am', 'start', '-n', PK + '/.MainActivity'); time.sleep(12); foto('1-wachtwoord')
P = Pagina(); print('WebView', P.js('navigator.userAgent'))
for _ in range(30):
    if P.js("!!document.getElementById('vkgate')") is True: break
    time.sleep(1)
ok('toegangsscherm', P.js("!!document.getElementById('vkgate')"))
P.js(f"localStorage.setItem('vk-toegang','{H}');localStorage.setItem('vaarkaart_welkom','1');location.reload()"); time.sleep(20); P = Pagina()
ok('koppeling met de app', P.js("typeof window._appOpname") == 'boolean')
vaar(4)
ok('positie op de kaart', P.js("!!posMarker"), P.js("document.getElementById('gps-text').textContent")); foto('2-kaart')
ok('kaart geladen', P.js("document.querySelectorAll('.leaflet-tile-loaded').length") > 0)
P.js("startRecording()"); time.sleep(3)
ok('opname loopt in de app', P.js("_appOpname && recording"))
ok('dienst op de voorgrond', 'isForeground=true' in adb('shell', 'dumpsys', 'activity', 'services', PK))
vaar(8); a = P.js("currentTrack.length"); ok('punten met scherm aan', a >= 6, a)
P.ws.close(); adb('shell', 'input', 'keyevent', '26'); time.sleep(3)
adb('shell', 'dumpsys', 'battery', 'unplug'); print('slaapstand:', adb('shell', 'dumpsys', 'deviceidle', 'force-idle'))
ok('scherm is uit', 'mWakefulness=Awake' not in adb('shell', 'dumpsys', 'power'))
vaar(25)
adb('shell', 'dumpsys', 'deviceidle', 'unforce'); adb('shell', 'dumpsys', 'battery', 'reset')
adb('shell', 'input', 'keyevent', '224'); adb('shell', 'wm', 'dismiss-keyguard'); time.sleep(6)
P = Pagina(); b = P.js("currentTrack.length"); ok('punten met scherm uit', b - a >= 18, f'{b - a} van 25')
gat = P.js("Math.max(...currentTrack.slice(1).map((q,i)=>haversine(currentTrack[i][0],currentTrack[i][1],q[0],q[1])))"); ok('geen gat in de lijn', gat < 130, f'grootste stap {gat:.0f} m')
P.js("map.fitBounds(L.latLngBounds(currentTrack),{padding:[60,60]});0"); time.sleep(4); foto('3-na-scherm-uit')
# app wegvegen: de opname loopt door en komt terug
P.ws.close(); adb('shell', 'input', 'keyevent', '3'); time.sleep(1)
t = re.search(r'taskId=(\d+)[^\n]*' + PK, adb('shell', 'am', 'stack', 'list')) or re.search(r'#(\d+)[^\n]*' + PK, adb('shell', 'dumpsys', 'activity', 'recents'))
if t: adb('shell', 'am', 'stack', 'remove', t.group(1))
vaar(8); adb('shell', 'am', 'start', '-n', PK + '/.MainActivity'); time.sleep(20); P = Pagina()
c = P.js("currentTrack.length"); ok('opname terug na wegvegen', c - b >= 6, f'{b} -> {c}, weggeveegd: {bool(t)}')
P.js("stopRecording()"); time.sleep(3)
r = P.js("JSON.stringify([savedRoutes[0]&&savedRoutes[0].points.length,savedRoutes[0]&&savedRoutes[0].distKm,recording,_appOpname])"); ok('route bewaard', json.loads(r)[0] >= c and not json.loads(r)[2], r)
ok('dienst gestopt', 'OpnameService' not in adb('shell', 'dumpsys', 'activity', 'services', PK).replace('Last ANR', ''))
P.js("(()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['<gpx/>'],{type:'application/gpx+xml'}));a.download='proef.gpx';a.click()})()"); time.sleep(3)
ok('GPX in Downloads', 'proef.gpx' in adb('shell', 'ls', '/sdcard/Download'), adb('shell', 'ls', '/sdcard/Download'))
P.js("toggleWakeLock();0"); time.sleep(1); ok('scherm wakker houden', 'KEEP_SCREEN_ON' in adb('shell', 'dumpsys', 'window', 'windows') , P.js("document.getElementById('wakelock-status').textContent"))
P.js("window.open('handleiding.html','_blank');0"); time.sleep(6); ok('handleiding apart open', 'LeesActivity' in adb('shell', 'dumpsys', 'activity', 'activities')); foto('4-handleiding')
adb('shell', 'input', 'keyevent', '4'); time.sleep(3)
crash = [x for x in adb('logcat', '-d', '-b', 'crash').splitlines() if PK in x]; ok('geen crash', not crash, crash[:5])
print('JS-fouten:', [x[:200] for x in adb('logcat', '-d', '-s', 'chromium:E').splitlines()[:8]])
print('UITSLAG', 'alles goed' if not fout else fout); sys.exit(bool(fout))
