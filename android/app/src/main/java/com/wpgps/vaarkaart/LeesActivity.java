package com.wpgps.vaarkaart;

import android.app.Activity;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.*;
import android.widget.FrameLayout;

/** Leest een pagina van VaarKaart zelf, zoals de handleiding. Met Terug sta je weer op de kaart. */
public class LeesActivity extends Activity {
    private WebView w;
    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        Uri u = getIntent().getData();
        if (u == null || !Web.eigen(u)) { finish(); return; }
        w = new WebView(this); Web.stelIn(w);
        FrameLayout f = new FrameLayout(this); f.setBackgroundColor(0xff0a1628); f.addView(w); setContentView(f); Web.randen(f);
        w.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (Web.kaart(r.getUrl())) { finish(); return true; }
                if (Web.eigen(r.getUrl())) return false;
                Web.buiten(LeesActivity.this, r.getUrl()); return true;
            }
        });
        w.loadUrl(u.toString());
    }
    @Override public void onBackPressed() { if (w != null && w.canGoBack()) w.goBack(); else super.onBackPressed(); }
    @Override protected void onDestroy() { if (w != null) w.destroy(); super.onDestroy(); }
}
