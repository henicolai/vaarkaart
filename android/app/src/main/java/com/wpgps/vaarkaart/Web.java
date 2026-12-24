package com.wpgps.vaarkaart;

import android.app.Activity;
import android.content.*;
import android.net.Uri;
import android.view.*;
import android.webkit.*;

/** Wat beide schermen delen: instellingen van de webweergave, adressen en randen. */
final class Web {
    static final String HOST = "henicolai.github.io", PAD = "/vaarkaart/", BEGIN = "https://" + HOST + PAD;

    static boolean eigen(Uri u) { return "https".equals(u.getScheme()) && HOST.equals(u.getHost()) && u.getPath() != null && u.getPath().startsWith(PAD); }
    static boolean kaart(Uri u) { return eigen(u) && (u.getPath().equals(PAD) || u.getPath().equals(PAD + "index.html")); }

    static void buiten(Activity a, Uri u) {
        String s = u.getScheme();
        if (s == null || !s.matches("https?|tel|mailto|geo")) return;
        try { a.startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (ActivityNotFoundException e) { /* niets om het mee te openen */ }
    }
    static void stelIn(WebView w) {
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setGeolocationEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false); s.setAllowContentAccess(true);
        s.setTextZoom(100);
        w.setBackgroundColor(0xff0a1628);
    }
    static void randen(View v) {
        v.setOnApplyWindowInsetsListener((x, in) -> {
            if (android.os.Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                x.setPadding(i.left, i.top, i.right, i.bottom);
                return WindowInsets.CONSUMED;
            }
            x.setPadding(in.getSystemWindowInsetLeft(), in.getSystemWindowInsetTop(), in.getSystemWindowInsetRight(), in.getSystemWindowInsetBottom());
            return in.consumeSystemWindowInsets();
        });
    }
}
