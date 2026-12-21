package org.hyvault.today;

import android.app.*;
import android.appwidget.*;
import android.content.*;
import android.net.Uri;
import android.graphics.*;
import android.graphics.drawable.Drawable;
import android.util.TypedValue;
import android.view.View;
import org.json.*;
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
        Intent refresh = new Intent(c,Today.class).setAction(REFRESH);
        card.setOnClickPendingIntent(R.id.refresh,host.isEmpty() ? open :
            PendingIntent.getBroadcast(c,5,refresh,PendingIntent.FLAG_IMMUTABLE));
        PendingIntent header = PendingIntent.getActivity(c,7,new Intent(c,OpenView.class),PendingIntent.FLAG_IMMUTABLE);
        card.setOnClickPendingIntent(R.id.card,host.isEmpty() ? open : header);
        boolean compact = settings.optString("layout").equals("compact");
        card.setInt(R.id.card,"setBackgroundResource",paper ? R.drawable.paper : forest ? R.drawable.forest : R.drawable.card);
        int accent = Color.parseColor(paper ? "#854052" : forest ? "#93DEBA" : "#E1BDC9");
        card.setTextColor(R.id.header,accent);
        card.setImageViewBitmap(R.id.logo,icon(c,R.drawable.sun,accent));
        card.setImageViewBitmap(R.id.refresh,icon(c,R.drawable.refresh,accent));
        boolean heading = settings.optBoolean("showHeader",true);
        card.setViewVisibility(R.id.header,heading || rows.isEmpty() ? View.VISIBLE : View.INVISIBLE);
        card.setTextViewText(R.id.header,status.isEmpty() ? "TODAY" : "TODAY   ·   "+status);

        RemoteViews.RemoteCollectionItems.Builder tasks = new RemoteViews.RemoteCollectionItems.Builder()
                .setViewTypeCount(1);
        for (int i=0; i<rows.size(); i++) {
            RemoteViews task = new RemoteViews(c.getPackageName(),R.layout.task);
            task.setTextColor(R.id.title,Color.parseColor(paper ? "#282128" : forest ? "#E4FFF0" : "#FAF5F8"));
            task.setTextViewTextSize(R.id.title,TypedValue.COMPLEX_UNIT_SP,compact ? 14 : 16);
            task.setTextViewText(R.id.title,"○  "+rows.get(i));
            task.setOnClickFillInIntent(R.id.title,new Intent().putExtra("view","tasks").putExtra("point",i)
                    .putExtra("label","Task "+(i+1)+" · Double tap to open Today"));
            tasks.addItem(i,task);
        }
        PendingIntent template = PendingIntent.getActivity(c,6,new Intent(c,OpenView.class),PendingIntent.FLAG_MUTABLE);
        card.setPendingIntentTemplate(R.id.tasks,template);
        card.setRemoteAdapter(R.id.tasks,tasks.build());
        card.setViewVisibility(R.id.tasks,rows.isEmpty() ? View.GONE : View.VISIBLE);

        JSONArray gallery = settings.optJSONArray("gallery");
        if (gallery==null) {
            gallery = new JSONArray();
            if (settings.has("drawing")) gallery.put(settings.optJSONObject("drawing"));
        }
        RemoteViews.RemoteCollectionItems.Builder scenes = new RemoteViews.RemoteCollectionItems.Builder()
                .setViewTypeCount(1);
        // Keep all gallery bitmaps together well under the launcher's screen
        // area budget, including the small highlight layers and header icons.
        android.util.DisplayMetrics metrics = c.getResources().getDisplayMetrics();
        int n = Math.min(10,gallery.length());
        double budget = 3.0*metrics.widthPixels*metrics.heightPixels/Math.max(1,n);
        int width = Math.min(540, Math.max(180,(int)Math.sqrt(Math.max(0,budget-40000)/1.2)/10*10));
        boolean animate = android.animation.ValueAnimator.areAnimatorsEnabled()
                && !c.getSystemService(android.os.PowerManager.class).isPowerSaveMode();
        int count = 0;
        for (int i=0; i<n; i++) {
            JSONObject drawing = gallery.optJSONObject(i);
            Bitmap image = Drawing.render(drawing,paper,forest,width);
            if (image==null) continue;
            // Preserve the artwork aspect ratio with a large intrinsic size.
            image.setDensity(72);
            RemoteViews panel = new RemoteViews(c.getPackageName(),R.layout.scene);
            panel.setInt(R.id.scene,"setBackgroundColor",Color.parseColor(paper ? "#F8F3EB" : forest ? "#0C2E28" : "#100E12"));
            panel.setTextColor(R.id.label,accent);
            panel.setViewVisibility(R.id.label,heading || drawing.optJSONArray("shapes").length()==0 ? View.VISIBLE : View.GONE);
            panel.setTextViewText(R.id.label,drawing.optString("label"));
            panel.setImageViewBitmap(R.id.drawing,image);
            panel.setContentDescription(R.id.drawing,drawing.optString("label"));
            Bitmap glow = animate ? Drawing.light(drawing,accent) : null;
            panel.setImageViewBitmap(R.id.glow,glow);
            panel.setViewVisibility(R.id.breathe,glow==null ? View.GONE : View.VISIBLE);
            HitGrid.bind(panel,drawing);
            scenes.addItem(count++,panel);
        }
        card.setPendingIntentTemplate(R.id.gallery,template);
        card.setRemoteAdapter(R.id.gallery,scenes.build());
        if (count>0) card.setDisplayedChild(R.id.gallery,0);
        card.setViewVisibility(R.id.gallery,count>0 ? View.VISIBLE : View.GONE);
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
