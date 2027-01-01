package org.hyvault.today;

import android.app.*;
import android.appwidget.*;
import android.content.*;
import android.content.res.ColorStateList;
import android.text.SpannableString;
import android.text.style.StrikethroughSpan;
import android.graphics.*;
import android.graphics.drawable.Drawable;
import android.util.TypedValue;
import android.view.View;
import org.json.*;
import android.widget.RemoteViews;
import java.util.*;

public class Today extends AppWidgetProvider {
    static SharedPreferences prefs(Context c) {
        SharedPreferences p = c.getSharedPreferences("today", 0);
        Home.leaveDashboard(c,p);
        return p;
    }

    private static final String REFRESH = "hyvault.widget.REFRESH";

    @Override public void onReceive(Context c, Intent intent) {
        if (REFRESH.equals(intent.getAction())) {
            if (prefs(c).contains("host")) { turn(c); Refresh.schedule(c, false); Check.send(c); }
            return;
        }
        if (Gallery.handle(c,intent.getAction())) return;
        super.onReceive(c,intent);
    }

    /** The arrow turns at once: the answer may take a few seconds, and often changes nothing to see. */
    private static void turn(Context c) {
        // Asked of the system: this process may have no window, and then does not know the setting.
        if (android.provider.Settings.Global.getFloat(c.getContentResolver(),android.provider.Settings.Global.ANIMATOR_DURATION_SCALE,1)==0) return;
        AppWidgetManager manager = AppWidgetManager.getInstance(c);
        for (int id : manager.getAppWidgetIds(new ComponentName(c,Today.class))) {
            if (isKeyguard(manager.getAppWidgetOptions(id))) continue;
            // Another layout than the one shown would replace it, empty.
            RemoteViews arrow = new RemoteViews(c.getPackageName(),prefs(c).getBoolean("sticky",false) ? R.layout.sticky : R.layout.today);
            arrow.showNext(R.id.refresh);
            manager.partiallyUpdateAppWidget(id,arrow);
        }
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
        else show(c, List.of(), "Open hyvault to connect");
    }

    private static boolean isKeyguard(android.os.Bundle options) {
        return (options.getInt(AppWidgetManager.OPTION_APPWIDGET_HOST_CATEGORY,0)
                & AppWidgetProviderInfo.WIDGET_CATEGORY_KEYGUARD) != 0;
    }

    @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager manager, int id, android.os.Bundle options) {
        // Clear any previous card before fetching data for a lock-screen host.
        if (isKeyguard(options)) manager.updateAppWidget(id,new RemoteViews(c.getPackageName(),R.layout.locked));
        if (prefs(c).contains("host")) Refresh.schedule(c,false);
    }

    static void show(Context c, List<String> rows, String status) {
        Gallery.clear(c);
        prefs(c).edit().putString("status",status).apply();
        try { render(c,rows,status,Choices.apply(prefs(c),new JSONObject())); }
        catch (JSONException impossible) { render(c,rows,status,new JSONObject()); }
    }

    /** The open settings screen, which shows the widget as it is. */
    static java.util.function.Consumer<RemoteViews> watcher;

    /** A newer app was published. */
    static boolean outdated(SharedPreferences p) { return p.getInt("latest",0) > BuildConfig.VERSION_CODE; }

    static Intent download(Context c) { return new Intent(c,Update.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); }

    static void publish(Context c, Refresh.Result data) {
        // Asked before a setting changed: ask again rather than show it.
        if (!data.choices.equals(Choices.query(prefs(c)))) { Refresh.schedule(c,false); return; }
        Choices.adopt(prefs(c),data.settings);
        prefs(c).edit().remove("status").putLong("synced",System.currentTimeMillis()).putInt("latest",data.version).apply();
        Check.settle(c,data.settings);
        Gallery.save(c,data.rows,data.settings);
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        SharedPreferences p = prefs(c);
        if (!outdated(p) || !p.getBoolean("updates",true)) {
            nm.cancel(3);
            return;
        }
        if (!nm.areNotificationsEnabled() || p.getInt("offered",0)>=data.version) return;
        nm.createNotificationChannel(new NotificationChannel("updates","Widget updates",NotificationManager.IMPORTANCE_DEFAULT));
        nm.notify(3,new Notification.Builder(c,"updates").setSmallIcon(R.drawable.sun)
            .setContentTitle("hyvault update available").setContentText("Tap to install it.")
            .setAutoCancel(true).setContentIntent(PendingIntent.getActivity(c,3,download(c),PendingIntent.FLAG_IMMUTABLE)).build());
        p.edit().putInt("offered",data.version).apply();
    }

    /** A line that opens on one tap. Only a task has a circle, and only what is there to be read has a cross: `read`. */
    private static RemoteViews line(Context c, String text, String ref, String read, boolean ticked, int ink, int accent, int size) {
        RemoteViews line = new RemoteViews(c.getPackageName(),R.layout.line);
        boolean task = Checks.isTask(ref);
        SpannableString title = new SpannableString(task ? text : "–  "+text);
        if (ticked) title.setSpan(new StrikethroughSpan(),0,title.length(),0);
        line.setTextViewText(R.id.title,title);
        line.setTextColor(R.id.title,ticked ? ink & 0x99FFFFFF : ink);
        line.setTextViewTextSize(R.id.title,TypedValue.COMPLEX_UNIT_SP,size);
        line.setOnClickFillInIntent(R.id.title,new Intent().putExtra("ref",ref));
        line.setViewVisibility(R.id.box,task ? View.VISIBLE : View.GONE);
        if (task) {
            line.setCompoundButtonChecked(R.id.box,ticked);
            line.setColorStateList(R.id.box,"setButtonTintList",ColorStateList.valueOf(accent));
            line.setContentDescription(R.id.box,"Done: "+text);
            line.setOnCheckedChangeResponse(R.id.box,
                    RemoteViews.RemoteResponse.fromFillInIntent(new Intent().putExtra("check",ref)));
        }
        boolean away = !task && Checks.isLine(read);
        line.setViewVisibility(R.id.away,away ? View.VISIBLE : View.GONE);
        if (away) {
            line.setCompoundButtonChecked(R.id.away,ticked);
            line.setColorStateList(R.id.away,"setButtonTintList",ColorStateList.valueOf(ink & 0x99FFFFFF));
            line.setContentDescription(R.id.away,(ticked ? "Keep: " : "Put away: ")+text);
            line.setOnCheckedChangeResponse(R.id.away,
                    RemoteViews.RemoteResponse.fromFillInIntent(new Intent().putExtra("check",read)));
        }
        return line;
    }

    /** Something is left in this group of reminders. */
    private static boolean shows(JSONObject group, Checks checks, long now) {
        JSONArray lines = group==null ? null : group.optJSONArray("lines"), reads = group==null ? null : group.optJSONArray("read");
        for (int i=0; lines!=null && i<lines.length(); i++)
            if (reads==null || !checks.away(reads.optString(i),now)) return true;
        return false;
    }

    /** The hour for today, else the day, as this phone writes them. */
    private static String when(Context c, String at) {
        long then;
        try { then = java.time.Instant.parse(at).toEpochMilli(); }
        catch (java.time.format.DateTimeParseException unknown) { return ""; }
        return android.text.format.DateUtils.formatDateTime(c,then,android.text.format.DateUtils.isToday(then)
                ? android.text.format.DateUtils.FORMAT_SHOW_TIME
                : android.text.format.DateUtils.FORMAT_SHOW_DATE | android.text.format.DateUtils.FORMAT_ABBREV_MONTH | android.text.format.DateUtils.FORMAT_NO_YEAR);
    }

    static void render(Context c, List<String> rows, String status, JSONObject settings) {
        SharedPreferences p = prefs(c);
        String host = p.getString("host", "");
        PendingIntent open = PendingIntent.getActivity(c, 0, Home.open(c,"today"), PendingIntent.FLAG_IMMUTABLE);
        // Reminders stay out of the lock screen and the notification below,
        // which keep to the tasks picked for today.
        JSONObject note = settings.optJSONObject("sticky");
        JSONArray groups = note==null ? null : note.optJSONArray("groups");
        Checks checks = Check.shown(c);
        long now = System.currentTimeMillis();
        boolean sticky = false;
        for (int i=0; groups!=null && i<groups.length(); i++) sticky |= shows(groups.optJSONObject(i),checks,now);
        RemoteViews card = new RemoteViews(c.getPackageName(), sticky ? R.layout.sticky : R.layout.today);
        p.edit().putBoolean("sticky",sticky).apply();

        Look look = Look.of(settings.optBoolean("light"));
        Intent refresh = new Intent(c,Today.class).setAction(REFRESH);
        card.setOnClickPendingIntent(R.id.refresh,host.isEmpty() ? open :
            PendingIntent.getBroadcast(c,5,refresh,PendingIntent.FLAG_IMMUTABLE));
        PendingIntent header = PendingIntent.getActivity(c,7,new Intent(c,OpenView.class),PendingIntent.FLAG_IMMUTABLE);
        card.setOnClickPendingIntent(R.id.card,host.isEmpty() ? open : header);
        boolean compact = settings.optString("layout").equals("compact");
        card.setInt(R.id.card,"setBackgroundResource",look.card);
        int accent = look.accent;
        card.setTextColor(R.id.header,accent);
        card.setImageViewBitmap(R.id.logo,icon(c,R.drawable.sun,accent));
        Bitmap arrow = icon(c,R.drawable.refresh,accent);
        card.setImageViewBitmap(R.id.arrow_a,arrow);
        card.setImageViewBitmap(R.id.arrow_b,arrow);
        card.setImageViewBitmap(R.id.search,icon(c,R.drawable.search,accent));
        card.setViewVisibility(R.id.search,host.isEmpty() ? View.GONE : View.VISIBLE);
        card.setOnClickPendingIntent(R.id.search,PendingIntent.getActivity(c,10,new Intent(c,Search.class),PendingIntent.FLAG_IMMUTABLE));
        boolean update = !host.isEmpty() && outdated(p) && p.getBoolean("updates",true);
        card.setViewVisibility(R.id.update,update ? View.VISIBLE : View.GONE);
        if (update) {
            card.setTextColor(R.id.update,look.onAccent);
            card.setInt(R.id.update,"setBackgroundResource",look.light ? R.drawable.pill_light : R.drawable.pill);
            int side = Math.round(12*c.getResources().getDisplayMetrics().density);
            card.setViewPadding(R.id.update,side,0,side,0); // a new background takes the padding away
            card.setOnClickPendingIntent(R.id.update,PendingIntent.getActivity(c,3,download(c),PendingIntent.FLAG_IMMUTABLE));
        }
        card.setTextViewText(R.id.header,sticky ? "" : status);
        JSONObject last = settings.optJSONObject("last");
        card.setViewVisibility(R.id.last,last==null ? View.GONE : View.VISIBLE);
        if (last!=null) {
            card.setTextColor(R.id.last,look.muted);
            card.setTextViewText(R.id.last,last.optString("by")+", "+when(c,last.optString("at"))+"  ·  "+last.optString("text"));
            card.setOnClickPendingIntent(R.id.last,PendingIntent.getActivity(c,11,Home.open(c,"assistant"),PendingIntent.FLAG_IMMUTABLE));
        }

        RemoteViews.RemoteCollectionItems.Builder tasks = new RemoteViews.RemoteCollectionItems.Builder()
                .setViewTypeCount(3);
        JSONArray picked = settings.optJSONArray("refs");
        int ink = look.ink;
        for (int i=0; i<rows.size(); i++) {
            String ref = picked==null ? "" : picked.optString(i);
            if (Checks.isRef(ref)) {
                tasks.addItem(i,line(c,rows.get(i),ref,"",checks.has(ref),ink,accent,compact ? 14 : 16));
                continue;
            }
            RemoteViews task = new RemoteViews(c.getPackageName(),R.layout.task);
            task.setTextColor(R.id.title,ink);
            task.setTextViewTextSize(R.id.title,TypedValue.COMPLEX_UNIT_SP,compact ? 14 : 16);
            task.setTextViewText(R.id.title,"○  "+rows.get(i));
            task.setOnClickFillInIntent(R.id.title,new Intent().putExtra("view","tasks").putExtra("point",i)
                    .putExtra("label","Task "+(i+1)+" · Double tap to open Today"));
            tasks.addItem(i,task);
        }
        // Lines are numbered across groups, as in shared/sticky.ts.
        for (int i=0, id=rows.size(), line=0; sticky && i<groups.length(); i++) {
            JSONObject group = groups.optJSONObject(i);
            JSONArray lines = group==null ? null : group.optJSONArray("lines");
            if (lines==null || lines.length()==0) continue;
            if (!shows(group,checks,now)) { line += lines.length(); continue; }
            RemoteViews title = new RemoteViews(c.getPackageName(),R.layout.group);
            title.setTextColor(R.id.group,accent);
            title.setTextViewText(R.id.group,group.optString("label"));
            tasks.addItem(id++,title);
            JSONArray refs = group.optJSONArray("refs"), reads = group.optJSONArray("read");
            for (int j=0; j<lines.length() && line<30; j++, line++) {
                String ref = refs==null ? "" : refs.optString(j), read = reads==null ? "" : reads.optString(j);
                if (checks.away(read,now)) continue;
                RemoteViews text = line(c,lines.optString(j),ref,read,checks.has(ref) || checks.has(read),ink,accent,compact ? 13 : 15);
                if (!Checks.isRef(ref)) text.setOnClickFillInIntent(R.id.title,new Intent().putExtra("view","sticky").putExtra("point",line)
                        .putExtra("r",note.optString("r")).putExtra("label","Double tap to open"));
                tasks.addItem(id++,text);
            }
        }
        PendingIntent template = PendingIntent.getActivity(c,6,new Intent(c,OpenView.class),PendingIntent.FLAG_MUTABLE);
        card.setPendingIntentTemplate(R.id.tasks,template);
        card.setRemoteAdapter(R.id.tasks,tasks.build());
        card.setViewVisibility(R.id.tasks,rows.isEmpty() && !sticky ? View.GONE : View.VISIBLE);

        JSONArray gallery = settings.optJSONArray("gallery");
        if (gallery==null) {
            gallery = new JSONArray();
            if (settings.has("drawing")) gallery.put(settings.optJSONObject("drawing"));
        }
        Gallery.controls(c,card,gallery.length(),accent);
        if (update) card.setViewVisibility(R.id.previous,View.GONE); // room for the button on a narrow widget
        JSONObject drawing = gallery.optJSONObject(p.getInt("position",0));
        boolean animate = android.animation.ValueAnimator.areAnimatorsEnabled()
                && !c.getSystemService(android.os.PowerManager.class).isPowerSaveMode();
        boolean wind = animate && drawing!=null && Drawing.hasPlants(drawing);
        // Words need more pixels than lines.
        int width = drawing!=null && drawing.has("bubble") ? 1200 : 600;
        Bitmap image = Drawing.render(drawing,look.light,width,wind ? 1 : 0);
        card.setViewVisibility(R.id.scene,image==null ? View.GONE : View.VISIBLE);
        if (image!=null) {
            RemoteViews panel = card;

            image.setDensity(72*width/600);
            panel.setImageViewBitmap(R.id.drawing,image);
            panel.setContentDescription(R.id.drawing,drawing.optString("label"));
            Bitmap plants = wind ? Drawing.render(drawing,look.light,600,2) : null;
            panel.setViewVisibility(R.id.wind,plants==null ? View.GONE : View.VISIBLE);
            if (plants!=null) {
                plants.setDensity(72);
                panel.setImageViewBitmap(R.id.plants_a,plants);
                panel.setImageViewBitmap(R.id.plants_b,plants);
            }
            Bitmap glow = animate && !wind ? Drawing.light(drawing,accent) : null;
            // Keep the entire static illustration when the launcher suspends animation.
            float boat = animate ? Drawing.boat(drawing) : 0;
            panel.setViewVisibility(R.id.waves_west,boat==108 ? View.VISIBLE : View.GONE);
            panel.setViewVisibility(R.id.waves_east,boat==252 ? View.VISIBLE : View.GONE);
            if (boat!=0) panel.setImageViewBitmap(boat==108 ? R.id.ring_west : R.id.ring_east,
                    Drawing.wave(boat,accent));
            panel.setImageViewBitmap(R.id.glow,glow);
            panel.setViewVisibility(R.id.breathe,glow==null ? View.GONE : View.VISIBLE);
            HitGrid.bind(c,panel,drawing);
        }
        if (watcher!=null) watcher.accept(card);
        // Each instance has its own host. Keep artwork, point hints and task
        // adapters out of the keyguard RemoteViews entirely.
        boolean reveal = p.getBoolean("reveal",false);
        AppWidgetManager manager = AppWidgetManager.getInstance(c);
        for (int id : manager.getAppWidgetIds(new ComponentName(c, Today.class))) {
            if (isKeyguard(manager.getAppWidgetOptions(id))) {
                RemoteViews locked = new RemoteViews(c.getPackageName(), R.layout.locked);
                String message = reveal && !status.isEmpty() ? status : TaskLines.format(rows,reveal,true);
                locked.setTextViewText(R.id.locked_tasks,message);
                locked.setOnClickPendingIntent(R.id.locked,open);
                manager.updateAppWidget(id,locked);
            } else {
                manager.updateAppWidget(id,card);
            }
        }

        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (rows.isEmpty() || !p.getBoolean("lock", false) || !nm.areNotificationsEnabled()) {
            nm.cancel(1);
            return;
        }
        ensureChannel(nm);
        // Use both collapsed text lines. Never include a title without opt-in.
        String first = reveal ? rows.get(0) : "hyvault  ·  Today";
        String text = reveal && rows.size()>1 ? TaskLines.format(rows.subList(1,rows.size()),true,false)
                : reveal ? "Today" : TaskLines.format(rows,false,false);
        nm.notify(1, new Notification.Builder(c, "today").setSmallIcon(R.drawable.sun)
            .setContentTitle(first).setContentText(text)
            .setStyle(new Notification.BigTextStyle().setBigContentTitle("hyvault  ·  Today").bigText(TaskLines.format(rows,reveal,true)))
            .setVisibility(reveal ? Notification.VISIBILITY_PUBLIC : Notification.VISIBILITY_PRIVATE)
            .setShowWhen(false).setOnlyAlertOnce(true).setOngoing(true).setContentIntent(open).build());
    }

    static void ensureChannel(NotificationManager nm) {
        NotificationChannel channel = new NotificationChannel("today", "Today", NotificationManager.IMPORTANCE_LOW);
        channel.setShowBadge(false);
        nm.createNotificationChannel(channel);
    }
}
