package org.hyvault.today;

import android.app.*;
import android.appwidget.*;
import android.content.*;
import android.net.Uri;
import android.graphics.*;
import android.graphics.drawable.Drawable;
import android.util.TypedValue;
import android.view.View;
import org.json.JSONObject;
import android.widget.RemoteViews;
import java.util.*;

public class Today extends AppWidgetProvider {
    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("today", 0); }

    private static final String REFRESH = "hyvault.widget.REFRESH";

    @Override public void onReceive(Context c, Intent intent) {
        if (REFRESH.equals(intent.getAction())) {
            if (prefs(c).contains("host")) Refresh.schedule(c, false);
            return;
        }
        super.onReceive(c,intent);
    }

    private static Bitmap icon(Context context, int resource, int tint) {
        Drawable vector = context.getDrawable(resource).mutate();
        vector.setTint(tint);
        Bitmap result = Bitmap.createBitmap(vector.getIntrinsicWidth(),vector.getIntrinsicHeight(),Bitmap.Config.ARGB_8888);
        vector.setBounds(0,0,result.getWidth(),result.getHeight());
        vector.draw(new Canvas(result));
        return result;
    }

    @Override public void onUpdate(Context c, AppWidgetManager manager, int[] ids) {
        if (prefs(c).contains("host")) Refresh.schedule(c, false);
        else show(c, List.of(), "Open hyvault Today to connect");
    }

    static void show(Context c, List<String> rows, String status) {
        render(c,rows,status,new JSONObject());
    }

    static void publish(Context c, Refresh.Result data) {
        render(c,data.rows,data.rows.isEmpty() ? "Nothing picked" : "",data.settings);
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        SharedPreferences p = prefs(c);
        if (data.version <= BuildConfig.VERSION_CODE || !p.getBoolean("updates",true)) {
            nm.cancel(3);
            return;
        }
        if (!nm.areNotificationsEnabled() || p.getInt("offered",0)>=data.version) return;
        nm.createNotificationChannel(new NotificationChannel("updates","Widget updates",NotificationManager.IMPORTANCE_DEFAULT));
        Intent update = new Intent(Intent.ACTION_VIEW,Uri.parse("https://"+p.getString("host","")+"/hyvault.apk"));
        nm.notify(3,new Notification.Builder(c,"updates").setSmallIcon(R.drawable.sun)
            .setContentTitle("hyvault update available").setContentText("Tap to download the new APK from your dashboard.")
            .setAutoCancel(true).setContentIntent(PendingIntent.getActivity(c,3,update,PendingIntent.FLAG_IMMUTABLE)).build());
        p.edit().putInt("offered",data.version).apply();
    }

    static void render(Context c, List<String> rows, String status, JSONObject settings) {
        SharedPreferences p = prefs(c);
        String host = p.getString("host", "");
        Intent intent = host.isEmpty() ? new Intent(c, Setup.class)
            : new Intent(Intent.ACTION_VIEW, Uri.parse("https://" + host + "/#/today"));
        PendingIntent open = PendingIntent.getActivity(c, 0, intent, PendingIntent.FLAG_IMMUTABLE);
        RemoteViews card = new RemoteViews(c.getPackageName(), R.layout.today);

        String theme = settings.optString("theme");
        boolean paper = theme.equals("paper"), forest = theme.equals("forest");
        JSONObject drawing = settings.optJSONObject("drawing");
        android.graphics.Bitmap image = Drawing.render(drawing,paper,forest);
        boolean visual = image != null;
        PendingIntent tap = open;
        if (visual && !host.isEmpty()) {
            String route = drawing.optString("route",drawing.optBoolean("graph") ? "graph" : "today");
            if (Set.of("graph","themes","notes","projects","tasks","idea").contains(route)) {
                if (route.equals("idea")) route = "today/idea";
                Intent detail = new Intent(Intent.ACTION_VIEW, Uri.parse("https://" + host + "/#/" + route));
                tap = PendingIntent.getActivity(c,4,detail,PendingIntent.FLAG_IMMUTABLE);
            }
        }
        Intent refresh = new Intent(c,Today.class).setAction(REFRESH);
        card.setOnClickPendingIntent(R.id.refresh,host.isEmpty() ? open :
            PendingIntent.getBroadcast(c,5,refresh,PendingIntent.FLAG_IMMUTABLE));
        card.setOnClickPendingIntent(R.id.card,tap);
        card.setViewVisibility(R.id.drawing,visual ? View.VISIBLE : View.GONE);
        card.setImageViewBitmap(R.id.drawing,image);
        if (visual) card.setContentDescription(R.id.drawing,drawing.optString("label"));
        boolean compact = settings.optString("layout").equals("compact");
        card.setInt(R.id.card,"setBackgroundResource",paper ? R.drawable.paper : forest ? R.drawable.forest : R.drawable.card);
        int accent = Color.parseColor(paper ? "#854052" : forest ? "#93DEBA" : "#E1BDC9");
        card.setTextColor(R.id.header,accent);
        card.setImageViewBitmap(R.id.logo,icon(c,R.drawable.sun,accent));
        card.setImageViewBitmap(R.id.refresh,icon(c,R.drawable.refresh,accent));
        card.setViewVisibility(R.id.header,settings.optBoolean("showHeader",true) || (visual ? drawing.optJSONArray("shapes").length()==0 : rows.isEmpty()) ? View.VISIBLE : View.INVISIBLE);
        card.setTextViewText(R.id.header,visual ? drawing.optString("label") : status.isEmpty() ? "TODAY" : "TODAY   ·   "+status);
        int[] ids = {R.id.first, R.id.second, R.id.third};
        for (int i=0; i<ids.length; i++) {
            card.setTextColor(ids[i],Color.parseColor(paper ? "#282128" : forest ? "#E4FFF0" : "#FAF5F8"));
            card.setTextViewTextSize(ids[i],TypedValue.COMPLEX_UNIT_SP,compact ? 14 : 16);
            card.setViewVisibility(ids[i],!visual && i<rows.size() ? View.VISIBLE : View.GONE);
            card.setTextViewText(ids[i], !visual && i<rows.size() ? "○  " + rows.get(i) : "");
        }
        AppWidgetManager.getInstance(c).updateAppWidget(new ComponentName(c, Today.class), card);

        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (rows.isEmpty() || !p.getBoolean("lock", false) || !nm.areNotificationsEnabled()) {
            nm.cancel(1);
            return;
        }
        NotificationChannel channel = new NotificationChannel("today", "Today", NotificationManager.IMPORTANCE_LOW);
        channel.setShowBadge(false);
        nm.createNotificationChannel(channel);
        String summary = String.join("  ·  ", rows);
        boolean reveal = p.getBoolean("reveal", false);
        String text = reveal ? summary : "Unlock to open your dashboard";
        nm.notify(1, new Notification.Builder(c, "today").setSmallIcon(R.drawable.sun)
            .setContentTitle("hyvault  ·  Today").setContentText(text)
            .setStyle(new Notification.BigTextStyle().bigText(reveal ? String.join("\n", rows) : text))
            .setVisibility(reveal ? Notification.VISIBILITY_PUBLIC : Notification.VISIBILITY_PRIVATE)
            .setShowWhen(false).setOnlyAlertOnce(true).setOngoing(true).setContentIntent(open).build());
    }
}
