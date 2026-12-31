package org.hyvault.today;

import android.app.*;
import android.content.*;
import android.os.IBinder;
import java.util.List;

/** Explicitly started by Setup, with periodic jobs as fallback after reboot or process death. */
public class Live extends Service {
    static boolean running;
    private Thread listener;

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || "stop".equals(intent.getAction())) {
            stopSelf();
            return START_NOT_STICKY;
        }
        NotificationManager nm = getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel("live","Live sync",NotificationManager.IMPORTANCE_LOW));
        PendingIntent stop = PendingIntent.getService(this,2,new Intent(this,Live.class).setAction("stop"),PendingIntent.FLAG_IMMUTABLE);
        startForeground(2,new Notification.Builder(this,"live").setSmallIcon(R.drawable.sun)
            .setShowWhen(false).setOngoing(true).setContentTitle("hyvault live sync")
            .addAction(new Notification.Action.Builder(null,"Stop",stop).build()).build());
        SharedPreferences p = Today.prefs(this);
        String host = p.getString("host",""), sealed = p.getString("sealed","");
        if (listener != null) listener.interrupt();
        if (host.isEmpty() || sealed.isEmpty()) {
            stopSelf();
            return START_NOT_STICKY;
        }
        running = true;
        listener = new Thread(() -> listen(host,sealed), "hyvault-sync");
        listener.start();
        return START_NOT_STICKY;
    }

    private void listen(String host,String sealed) {
        Thread current = Thread.currentThread();
        long retry = 5000;
        String since = "";
        while (!current.isInterrupted()) {
            long delay = 1000;
            try {
                Refresh.Result next = Refresh.fetch(this,host,sealed,since,Choices.query(Today.prefs(this)));
                if (next != null) {
                    getMainExecutor().execute(() -> {
                        if (current == listener && sealed.equals(Today.prefs(this).getString("sealed","")))
                            Today.publish(this,next);
                    });
                    if (next.revision.isEmpty() || since.equals(next.revision)) delay = 60000;
                    since = next.revision;
                }
                retry = 5000;
            } catch (InterruptedException stopped) { return; }
            catch (Exception e) {
                if (e instanceof SecurityException) {
                    getMainExecutor().execute(() -> {
                        if (current == listener && sealed.equals(Today.prefs(this).getString("sealed","")))
                            Today.show(this,List.of(),"Sync unavailable");
                    });
                }
                delay = e instanceof Refresh.LiveDisabled ? 300000 : retry;
                since = "";
                retry = Math.min(300000,retry*2);
            }
            try { Thread.sleep(delay); } catch (InterruptedException stopped) { return; }
        }
    }

    @Override public void onDestroy() {
        running = false;
        if (listener != null) listener.interrupt();
        listener = null;
        stopForeground(STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }
}
