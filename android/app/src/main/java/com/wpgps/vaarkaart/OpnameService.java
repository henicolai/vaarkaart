package com.wpgps.vaarkaart;

import android.app.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.location.*;
import android.os.*;
import java.io.*;
import java.util.*;

/** Neemt de tocht op, ook met het scherm uit. Elke positie gaat meteen naar een bestand, zodat niets verloren gaat. */
public class OpnameService extends Service implements LocationListener {
    static final String BEZIG = "bezig";
    static volatile boolean draait = false;
    private LocationManager lm;
    private PowerManager.WakeLock slot;
    private static final Object GRENDEL = new Object();

    static File bestand(Context c) { return new File(c.getFilesDir(), "opname.csv"); }
    static SharedPreferences stand(Context c) { return c.getSharedPreferences("opname", MODE_PRIVATE); }

    /** Punten vanaf nummer n, hoogstens max: "lat,lon" per regel. */
    static List<String> lees(Context c, int vanaf, int max) {
        List<String> uit = new ArrayList<>();
        synchronized (GRENDEL) {
            try (BufferedReader r = new BufferedReader(new FileReader(bestand(c)))) {
                String s; int i = 0;
                while ((s = r.readLine()) != null && uit.size() < max) {
                    String[] d = s.split(",");
                    if (d.length < 5) continue;      // half geschreven regel
                    if (i++ >= vanaf) uit.add(d[1] + "," + d[2]);
                }
            } catch (IOException e) { /* nog geen opname */ }
        }
        return uit;
    }
    static void wis(Context c) { synchronized (GRENDEL) { bestand(c).delete(); } }

    @Override public IBinder onBind(Intent i) { return null; }

    @Override public int onStartCommand(Intent i, int vlag, int id) {
        if (!stand(this).getBoolean(BEZIG, false)) { stopSelf(); return START_NOT_STICKY; }
        NotificationManager nm = getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel("opname", "Tocht opnemen", NotificationManager.IMPORTANCE_LOW));
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        Notification n = new Notification.Builder(this, "opname").setSmallIcon(R.drawable.ic_melding)
            .setContentTitle("VaarKaart neemt je tocht op").setContentText("Tik om de kaart te openen")
            .setOngoing(true).setContentIntent(open).build();
        try {
            startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            if (!draait) {
                lm = getSystemService(LocationManager.class);
                lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 2000, 5, this, Looper.getMainLooper());
                slot = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "vaarkaart:opname");
                slot.acquire(24 * 3600 * 1000L);
                draait = true;
            }
        } catch (Exception e) {                       // geen toestemming, of herstart op de achtergrond niet toegestaan
            stopSelf(); return START_NOT_STICKY;
        }
        return START_STICKY;
    }

    @Override public void onLocationChanged(Location l) {
        if (l.hasAccuracy() && l.getAccuracy() > 50) return;
        String r = String.format(Locale.US, "%d,%.6f,%.6f,%.0f,%.1f\n", l.getTime(), l.getLatitude(), l.getLongitude(), l.getAccuracy(), l.getSpeed());
        synchronized (GRENDEL) {
            try (FileWriter w = new FileWriter(bestand(this), true)) { w.write(r); } catch (IOException e) { /* schijf vol */ }
        }
    }
    @Override public void onProviderEnabled(String p) { }
    @Override public void onProviderDisabled(String p) { }
    @Override public void onStatusChanged(String p, int s, Bundle b) { }

    @Override public void onDestroy() {
        if (lm != null) lm.removeUpdates(this);
        if (slot != null && slot.isHeld()) slot.release();
        draait = false;
        super.onDestroy();
    }
}
