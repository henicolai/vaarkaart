package com.wpgps.vaarkaart;

import android.Manifest;
import android.app.Activity;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.*;
import android.provider.MediaStore;
import android.speech.tts.TextToSpeech;
import android.util.Base64;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import androidx.webkit.*;
import java.io.OutputStream;
import java.util.*;
import org.json.*;

public class MainActivity extends Activity {
    private static final int V_KAART = 1, V_OPNAME = 2, V_BESTAND = 3;
    private WebView web;
    private FrameLayout doos;
    private View volledig;
    private WebChromeClient.CustomViewCallback volledigKlaar;
    private ValueCallback<Uri[]> kiesBestand;
    private GeolocationPermissions.Callback plekVraag; private String plekBron;
    private Runnable naToestemming;
    private TextToSpeech spraak; private boolean spraakKlaar; private String nogZeggen;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        doos = new FrameLayout(this); doos.setBackgroundColor(0xff0a1628);
        setContentView(doos); Web.randen(doos);
        maakWeb();
    }

    private void maakWeb() {
        web = new WebView(this); Web.stelIn(web);
        web.getSettings().setSupportMultipleWindows(true);
        web.getSettings().setJavaScriptCanOpenWindowsAutomatically(true);
        doos.addView(web, 0);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (!r.isForMainFrame()) return false;
                Uri u = r.getUrl();
                if (Web.kaart(u)) return false;
                open(u); return true;
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (!r.isForMainFrame()) return;
                v.loadDataWithBaseURL(null, "<meta name=viewport content='width=device-width'><body style='background:#0a1628;color:#fff;font:18px sans-serif;text-align:center;padding:30vh 24px 0'>"
                    + "<p><b>Geen verbinding</b></p><p>VaarKaart heeft de eerste keer internet nodig.</p><p><a style='color:#00c8c8' href='" + Web.BEGIN + "'>Opnieuw proberen</a></p><script>setTimeout(function(){location.href='" + Web.BEGIN + "'},8000)</script>", "text/html", "utf-8", null);
            }
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
                doos.removeView(v); v.destroy(); maakWeb();    // te weinig geheugen: opnieuw openen; de opname loopt door
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onGeolocationPermissionsShowPrompt(String bron, GeolocationPermissions.Callback c) {
                if (!bron.startsWith("https://" + Web.HOST)) { c.invoke(bron, false, false); return; }
                if (mag(Manifest.permission.ACCESS_COARSE_LOCATION)) { c.invoke(bron, true, false); return; }
                plekVraag = c; plekBron = bron;
                requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, V_KAART);
            }
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> c, FileChooserParams p) {
                if (kiesBestand != null) kiesBestand.onReceiveValue(null);
                kiesBestand = c;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                try { startActivityForResult(i, V_BESTAND); } catch (ActivityNotFoundException e) { kiesBestand = null; return false; }
                return true;
            }
            @Override public boolean onCreateWindow(WebView v, boolean dialoog, boolean gebaar, Message m) {
                if (!gebaar) return false;
                final WebView t = new WebView(MainActivity.this);
                t.setWebViewClient(new WebViewClient() {
                    @Override public boolean shouldOverrideUrlLoading(WebView x, WebResourceRequest r) {
                        open(r.getUrl()); x.post(x::destroy); return true;
                    }
                });
                ((WebView.WebViewTransport) m.obj).setWebView(t); m.sendToTarget();
                return true;
            }
            @Override public void onShowCustomView(View v, CustomViewCallback c) {
                if (volledig != null) { c.onCustomViewHidden(); return; }
                volledig = v; volledigKlaar = c; doos.addView(v); balken(false);
            }
            @Override public void onHideCustomView() {
                if (volledig == null) return;
                doos.removeView(volledig); volledig = null; volledigKlaar.onCustomViewHidden(); balken(true);
            }
            @Override public Bitmap getDefaultVideoPoster() { return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888); }
        });
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER))
            WebViewCompat.addWebMessageListener(web, "VaarKaartApp", Collections.singleton("https://" + Web.HOST), (v, m, bron, hoofd, terug) -> {
                if (!hoofd || m.getData() == null) return;     // alleen VaarKaart zelf, geen ingesloten pagina's
                try { bericht(new JSONObject(m.getData()), terug); } catch (JSONException e) { /* onbekend bericht */ }
            });
        web.loadUrl(Web.BEGIN);
    }

    private void open(Uri u) {
        if (Web.eigen(u)) startActivity(new Intent(this, LeesActivity.class).setData(u)); else Web.buiten(this, u);
    }

    private void bericht(JSONObject m, JavaScriptReplyProxy terug) throws JSONException {
        final JSONObject r = new JSONObject().put("id", m.optInt("id"));
        switch (m.getString("type")) {
            case "stand":
                if (OpnameService.stand(this).getBoolean(OpnameService.BEZIG, false) && !OpnameService.draait) startDienst();
                r.put("bezig", OpnameService.stand(this).getBoolean(OpnameService.BEZIG, false));
                r.put("punten", OpnameService.lees(this, 0, 1).size() > 0);
                break;
            case "start":
                naToestemming = () -> {
                    boolean ok = mag(Manifest.permission.ACCESS_FINE_LOCATION);
                    if (ok) {
                        OpnameService.wis(this);
                        OpnameService.stand(this).edit().putBoolean(OpnameService.BEZIG, true).commit();
                        ok = startDienst();
                    }
                    try { r.put("ok", ok); } catch (JSONException e) { }
                    terug.postMessage(r.toString());
                };
                List<String> p = new ArrayList<>();
                if (!mag(Manifest.permission.ACCESS_FINE_LOCATION)) { p.add(Manifest.permission.ACCESS_FINE_LOCATION); p.add(Manifest.permission.ACCESS_COARSE_LOCATION); }
                if (Build.VERSION.SDK_INT >= 33 && !mag(Manifest.permission.POST_NOTIFICATIONS)) p.add(Manifest.permission.POST_NOTIFICATIONS);
                if (p.isEmpty()) { Runnable n = naToestemming; naToestemming = null; n.run(); }
                else requestPermissions(p.toArray(new String[0]), V_OPNAME);
                return;
            case "punten":
                JSONArray a = new JSONArray();
                for (String s : OpnameService.lees(this, m.optInt("vanaf"), 4000)) { int k = s.indexOf(','); a.put(new JSONArray().put(Double.parseDouble(s.substring(0, k))).put(Double.parseDouble(s.substring(k + 1)))); }
                r.put("punten", a);
                break;
            case "stop":
                OpnameService.stand(this).edit().putBoolean(OpnameService.BEZIG, false).commit();
                stopService(new Intent(this, OpnameService.class));
                break;
            case "wis":
                OpnameService.stand(this).edit().putBoolean(OpnameService.BEZIG, false).commit();
                stopService(new Intent(this, OpnameService.class));
                OpnameService.wis(this);
                break;
            case "wakker":
                if (m.optBoolean("aan")) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                break;
            case "zeg": zeg(m.optString("tekst")); break;
            case "stil": if (spraak != null) spraak.stop(); break;
            case "bewaar": r.put("ok", bewaar(m.optString("naam"), m.optString("soort"), m.optString("inhoud"))); break;
            default: return;
        }
        terug.postMessage(r.toString());
    }

    private boolean startDienst() {
        try { startForegroundService(new Intent(this, OpnameService.class)); return true; }
        catch (Exception e) { OpnameService.stand(this).edit().putBoolean(OpnameService.BEZIG, false).commit(); return false; }
    }

    private boolean bewaar(String naam, String soort, String inhoud) {
        naam = naam.replaceAll("[\\\\/:*?\"<>|]", "_");
        ContentValues w = new ContentValues();
        w.put(MediaStore.Downloads.DISPLAY_NAME, naam.isEmpty() ? "vaarkaart" : naam);
        w.put(MediaStore.Downloads.MIME_TYPE, naam.endsWith(".gpx") || soort.isEmpty() ? "application/octet-stream" : soort);
        Uri u = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, w);
        if (u == null) return false;
        try (OutputStream o = getContentResolver().openOutputStream(u)) { o.write(Base64.decode(inhoud, Base64.DEFAULT)); }
        catch (Exception e) { getContentResolver().delete(u, null, null); return false; }
        Toast.makeText(this, naam + " staat in Downloads", Toast.LENGTH_LONG).show();
        return true;
    }

    private void zeg(String t) {
        if (spraak == null) {
            nogZeggen = t;
            spraak = new TextToSpeech(this, s -> {
                spraakKlaar = s == TextToSpeech.SUCCESS;
                if (spraakKlaar) { spraak.setLanguage(new Locale("nl", "NL")); if (nogZeggen != null) zeg(nogZeggen); }
                nogZeggen = null;
            });
        } else if (spraakKlaar) spraak.speak(t, TextToSpeech.QUEUE_ADD, null, "vk");
        else nogZeggen = t;
    }

    private void balken(boolean aan) {
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController c = getWindow().getInsetsController();
            if (c == null) return;
            c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            if (aan) c.show(WindowInsets.Type.systemBars()); else c.hide(WindowInsets.Type.systemBars());
        } else getWindow().getDecorView().setSystemUiVisibility(aan ? 0 : View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
    }

    private boolean mag(String p) { return checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED; }

    @Override public void onRequestPermissionsResult(int v, String[] p, int[] g) {
        if (v == V_KAART && plekVraag != null) { plekVraag.invoke(plekBron, mag(Manifest.permission.ACCESS_COARSE_LOCATION), false); plekVraag = null; }
        if (v == V_OPNAME && naToestemming != null) { Runnable n = naToestemming; naToestemming = null; n.run(); }
    }
    @Override protected void onActivityResult(int v, int uitkomst, Intent d) {
        if (v == V_BESTAND && kiesBestand != null) {
            kiesBestand.onReceiveValue(uitkomst == RESULT_OK && d != null && d.getData() != null ? new Uri[]{d.getData()} : null); kiesBestand = null;
        }
    }
    @Override public void onBackPressed() {
        if (volledig != null) { web.getWebChromeClient().onHideCustomView(); return; }
        moveTaskToBack(true);                                  // kaart blijft open staan
    }
    @Override protected void onDestroy() {
        if (spraak != null) spraak.shutdown();
        if (web != null) web.destroy();
        super.onDestroy();
    }
}
