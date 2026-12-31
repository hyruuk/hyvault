package org.hyvault.today;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.NotificationManager;
import android.app.job.JobScheduler;
import android.appwidget.AppWidgetHostView;
import android.appwidget.AppWidgetManager;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.InsetDrawable;
import android.graphics.drawable.RippleDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import android.text.InputType;
import android.text.format.DateFormat;
import android.view.*;
import android.widget.*;
import java.util.*;
import java.util.function.*;
import org.json.*;
import static android.Manifest.permission.POST_NOTIFICATIONS;

/** Everything about the widget is set here. A choice is kept as soon as it is made. */
public class Setup extends Activity {
    private SharedPreferences p;
    private Choices choices;
    private Look look;
    private ScrollView scroll;
    private LinearLayout page, card;
    private FrameLayout preview;
    private TextView state, version;
    /** The widget inside the preview, drawn over rather than replaced. */
    private View shown;
    private int layout;
    private boolean connecting;
    /** The form shown is the one of a dashboard online. */
    private boolean online;
    /** The last connection asked for: an older one that ends later is dropped. */
    private int asked;
    private String drawn = "";
    /** The button of the update is on the page. */
    private boolean offered;

    // ---------------------------------------------------------------- pieces

    private int dp(float n) { return Math.round(n*getResources().getDisplayMetrics().density); }

    private GradientDrawable shape(int fill, int line, int radius) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(fill);
        d.setCornerRadius(dp(radius));
        if (line!=0) d.setStroke(dp(1),line);
        return d;
    }

    private TextView text(String value, float size, int color) {
        TextView t = new TextView(this);
        t.setText(value);
        t.setTextSize(size);
        t.setTextColor(color);
        t.setLineSpacing(0,1.12f);
        return t;
    }

    private static LinearLayout.LayoutParams row(int top) {
        LinearLayout.LayoutParams l = new LinearLayout.LayoutParams(-1,-2);
        l.topMargin = top;
        return l;
    }

    private void section(String title, String about) {
        card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(dp(18),dp(16),dp(18),dp(16));
        card.setBackground(shape(look.surface,look.line,18));
        page.addView(card,row(dp(14)));
        TextView heading = text(title,16,look.ink);
        heading.setTypeface(Typeface.create("sans-serif-medium",Typeface.NORMAL));
        heading.setAccessibilityHeading(true);
        card.addView(heading);
        if (about!=null) card.addView(text(about,13,look.muted),row(dp(3)));
    }

    private void label(String value) { card.addView(text(value,14,look.ink),row(dp(16))); }

    private Button button(ViewGroup to, String value, boolean strong, Runnable action) {
        Button b = new Button(this,null,0);
        b.setText(value);
        b.setAllCaps(false);
        b.setTextSize(14);
        b.setGravity(Gravity.CENTER);
        b.setMinHeight(dp(44));
        b.setPadding(dp(16),dp(8),dp(16),dp(8));
        b.setClickable(true);
        b.setFocusable(true);
        b.setTextColor(strong ? look.onAccent : look.accent);
        b.setBackground(ripple(shape(strong ? look.accent : look.surface,strong ? 0 : look.line,22)));
        b.setOnClickListener(v -> action.run());
        LinearLayout.LayoutParams l = new LinearLayout.LayoutParams(-2,-2);
        l.topMargin = dp(14);
        l.setMarginEnd(dp(10));
        to.addView(b,l);
        return b;
    }

    private RippleDrawable ripple(GradientDrawable on) {
        return new RippleDrawable(ColorStateList.valueOf(look.accent & 0x33FFFFFF),on,null);
    }

    private Switch toggle(String value, String about, boolean on, Consumer<Boolean> change) {
        LinearLayout line = new LinearLayout(this);
        line.setGravity(Gravity.CENTER_VERTICAL);
        line.setMinimumHeight(dp(44));
        LinearLayout words = new LinearLayout(this);
        words.setOrientation(LinearLayout.VERTICAL);
        words.addView(text(value,14,look.ink));
        if (about!=null) words.addView(text(about,12,look.muted));
        line.addView(words,new LinearLayout.LayoutParams(0,-2,1));
        Switch s = new Switch(this);
        int[][] states = {{android.R.attr.state_checked},{}};
        s.setThumbTintList(new ColorStateList(states,new int[]{look.accent,look.muted}));
        s.setTrackTintList(new ColorStateList(states,new int[]{look.accent & 0x66FFFFFF,look.muted & 0x66FFFFFF}));
        s.setChecked(on);
        s.setContentDescription(value);
        s.setOnCheckedChangeListener((v,now) -> change.accept(now));
        s.setPadding(dp(12),0,0,0);
        line.addView(s);
        line.setOnClickListener(v -> s.toggle());
        words.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        card.addView(line,row(dp(10)));
        return s;
    }

    /** One choice among a few. */
    private void pick(String what, String[] names, int at, IntConsumer change) {
        LinearLayout bar = new LinearLayout(this);
        bar.setBackground(shape(look.page,look.line,22));
        bar.setPadding(dp(3),dp(3),dp(3),dp(3));
        for (int i=0;i<names.length;i++) {
            int index = i;
            TextView t = option(names[i],i==at);
            t.setContentDescription(what+": "+names[i]);
            t.setOnClickListener(v -> { if (index!=at) change.accept(index); });
            bar.addView(t,new LinearLayout.LayoutParams(0,dp(40),1));
        }
        card.addView(bar,row(dp(8)));
    }

    /** A number from 1 to `most`. */
    private void count(String what, int from, int most, IntConsumer change) {
        LinearLayout line = new LinearLayout(this);
        line.setGravity(Gravity.CENTER_VERTICAL);
        line.addView(text(what,14,look.ink),new LinearLayout.LayoutParams(0,-2,1));
        TextView value = text(String.valueOf(from),16,look.ink);
        value.setGravity(Gravity.CENTER);
        value.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        int[] now = {from};
        Button[] ends = new Button[2];
        for (int i=0;i<2;i++) {
            int step = i==0 ? -1 : 1;
            ends[i] = button(line,i==0 ? "–" : "+",false,() -> {
                now[0] = Math.max(1,Math.min(most,now[0]+step));
                value.setText(String.valueOf(now[0]));
                ends[0].setEnabled(now[0]>1);
                ends[1].setEnabled(now[0]<most);
                for (Button b : ends) b.setAlpha(b.isEnabled() ? 1 : .35f);
                change.accept(now[0]);
            });
            LinearLayout.LayoutParams size = new LinearLayout.LayoutParams(dp(48),dp(48));
            ends[i].setPadding(0,0,0,0);
            ends[i].setTextSize(18);
            ends[i].setLayoutParams(size);
            ends[i].setContentDescription(what+(i==0 ? ": fewer" : ": more"));
            ends[i].setEnabled(i==0 ? from>1 : from<most);
            ends[i].setAlpha(ends[i].isEnabled() ? 1 : .35f);
            if (i==0) line.addView(value,new LinearLayout.LayoutParams(dp(40),-2));
        }
        card.addView(line,row(dp(12)));
    }

    private TextView option(String name, boolean on) {
        TextView t = text(name,13,on ? look.onAccent : look.ink);
        t.setGravity(Gravity.CENTER);
        t.setSelected(on);
        t.setBackground(ripple(shape(on ? look.accent : 0,0,20)));
        t.setAccessibilityDelegate(new View.AccessibilityDelegate() {
            @Override public void onInitializeAccessibilityNodeInfo(View host, android.view.accessibility.AccessibilityNodeInfo info) {
                super.onInitializeAccessibilityNodeInfo(host,info);
                info.setClassName(RadioButton.class.getName());
                info.setCheckable(true);
                info.setChecked(on);
            }
        });
        return t;
    }

    private EditText field(String hint, boolean secret) {
        EditText f = new EditText(this);
        f.setHint(hint);
        f.setSingleLine(true);
        f.setTextSize(15);
        f.setTextColor(look.ink);
        f.setHintTextColor(look.muted);
        f.setBackground(shape(look.page,look.line,12));
        f.setPadding(dp(14),dp(12),dp(14),dp(12));
        f.setSaveEnabled(false);
        f.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        f.setInputType(secret ? InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD
            : InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        // a hidden field would otherwise show its hint in another typeface
        f.setTypeface(Typeface.DEFAULT);
        card.addView(f,row(dp(10)));
        return f;
    }

    private void message(String value) { Toast.makeText(this,value,Toast.LENGTH_LONG).show(); }

    // ---------------------------------------------------------------- the page

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        p = Today.prefs(this);
        online = !BuildConfig.WIDGET_HOST.isEmpty();
        // The icon of an app that works alone opens the vault. Its settings are reached from there.
        if (saved==null && Intent.ACTION_MAIN.equals(getIntent().getAction()) && p.contains("sealed") && Home.alone(this)) {
            startActivity(new Intent(this,Vault.class));
            finish();
            return;
        }
        draw();
    }

    @Override protected void onResume() {
        super.onResume();
        if (isFinishing()) return;
        Today.watcher = this::updated;
        if (!drawn.equals(p.getString("sealed",""))) draw(); // connected or disconnected in another screen
        if (!p.contains("sealed")) return;
        // Alone, the vault opened at once on the first connection: the question is asked here, once.
        if (Home.alone(this) && p.getBoolean("updates",true) && !p.getBoolean("asked",false)) {
            p.edit().putBoolean("asked",true).apply();
            allowed(1,() -> {});
        }
        Gallery.redraw(this);
        // After an update, fetch the settings once chosen on the dashboard.
        if (!choices.chosen) Refresh.schedule(this,false);
    }

    @Override protected void onPause() {
        Today.watcher = null;
        super.onPause();
    }

    /** The widget was drawn again: show it here too. */
    private void updated(RemoteViews widget) {
        if (!choices.chosen && Choices.of(p).chosen || offered!=Today.outdated(p)) draw();
        state.setText(status());
        version.setText(version());
        if (preview==null) return;
        if (shown!=null && layout==widget.getLayoutId()) {
            try { widget.reapply(this,shown); return; }
            catch (RuntimeException different) { /* start again below */ }
        }
        preview.removeAllViews();
        // Lists of a widget are only filled inside a widget host.
        AppWidgetHostView host = new AppWidgetHostView(this);
        host.setPadding(0,0,0,0);
        shown = widget.apply(this,host);
        layout = widget.getLayoutId();
        host.addView(shown);
        preview.addView(host,new FrameLayout.LayoutParams(-1,-1));
    }

    private String version() {
        return "Version "+BuildConfig.VERSION_NAME+(Today.outdated(p) ? "  ·  an update is ready, see the top"
            : p.getInt("latest",0)>0 ? "  ·  up to date" : "");
    }

    private String status() {
        if (!p.contains("sealed")) return "Not connected yet";
        String status = p.getString("status","");
        if (status.equals("Refreshing")) return "Connecting…";
        if (status.equals("Sync unavailable")) return Home.alone(this) ? "GitHub did not answer, or refused the key. See the connection below." : "Your dashboard did not answer. Check the connection below.";
        long synced = p.getLong("synced",0);
        return synced==0 ? "Connected" : "Connected  ·  synced at "+DateFormat.getTimeFormat(this).format(new Date(synced));
    }

    private void draw() {
        asked++;
        drawn = p.getString("sealed","");
        choices = Choices.of(p);
        look = Look.of(choices.light);
        boolean connected = p.contains("sealed");

        // Only what is inside changes: a new screen would show its top for a moment.
        if (scroll==null) {
            scroll = new ScrollView(this);
            scroll.setOnApplyWindowInsetsListener((v,insets) -> {
                android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime() | WindowInsets.Type.displayCutout());
                // A smaller view, not padding: this is how it brings the field being written above the keyboard.
                FrameLayout.LayoutParams at = (FrameLayout.LayoutParams)v.getLayoutParams();
                at.setMargins(bars.left,bars.top,bars.right,bars.bottom);
                v.setLayoutParams(at);
                return WindowInsets.CONSUMED;
            });
            setContentView(scroll);
        }
        scroll.setBackgroundColor(look.page);
        if (preview!=null) ((ViewGroup)preview.getParent()).removeView(preview);
        scroll.removeAllViews();
        page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setPadding(dp(18),dp(20),dp(18),dp(36));
        scroll.addView(page);

        LinearLayout top = new LinearLayout(this);
        top.setGravity(Gravity.CENTER_VERTICAL);
        ImageView logo = new ImageView(this);
        logo.setImageResource(R.drawable.sun);
        logo.setImageTintList(ColorStateList.valueOf(look.accent));
        top.addView(logo,dp(40),dp(40));
        TextView name = text("hyvault",26,look.ink);
        name.setTypeface(Typeface.create("sans-serif-light",Typeface.NORMAL));
        name.setPadding(dp(10),0,0,0);
        name.setAccessibilityHeading(true);
        top.addView(name);
        page.addView(top);
        state = text(status(),13,look.muted);
        state.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        page.addView(state,row(dp(6)));
        offered = connected && Today.outdated(p);
        if (offered) button(page,"Install the update",true,() -> startActivity(Today.download(this)));

        if (!connected) { preview = null; shown = null; }
        else {
            if (preview==null) preview = new FrameLayout(this);
            LinearLayout.LayoutParams size = row(dp(16));
            size.height = dp(400);
            page.addView(preview,size);
            preview.setForeground(shape(0,look.line,22));
            AppWidgetManager widgets = AppWidgetManager.getInstance(this);
            ComponentName widget = new ComponentName(this,Today.class);
            boolean placed = widgets.getAppWidgetIds(widget).length>0;
            boolean offer = !placed && widgets.isRequestPinAppWidgetSupported();
            page.addView(text(placed ? "This is the widget on your home screen."
                : "This is your widget. To place it, hold your home screen and choose Widgets"+(offer ? ", or use this button." : "."),12,look.muted),row(dp(8)));
            if (offer) button(page,"Place it on the home screen",true,() -> widgets.requestPinAppWidget(widget,null,null));
            appearance();
            pictures();
            tasks();
            lockScreen();
            sync();
        }
        connection(connected);
        version = text(version(),12,look.muted);
        version.setGravity(Gravity.CENTER);
        page.addView(version,row(dp(20)));

        getWindow().getDecorView().setBackgroundColor(look.page);
        // Before Android 15 the bars are black, whatever is behind them.
        getWindow().setStatusBarColor(look.page);
        getWindow().setNavigationBarColor(look.page);
        int light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
        WindowInsetsController bars = getWindow().getInsetsController();
        if (bars!=null) bars.setSystemBarsAppearance(look.light ? light : 0,light);
    }

    /** Keep a choice. `ask` when the server has to send something else. */
    private void keep(Consumer<Choices> change, boolean ask, boolean cycle, boolean again) {
        choices = Choices.of(p);
        change.accept(choices);
        choices.save(p);
        if (again) draw();
        Gallery.changed(this,cycle);
        if (ask) Refresh.schedule(this,false);
    }

    private void appearance() {
        section("Appearance",null);
        pick("Colours",new String[]{"Dark","Light"},choices.light ? 1 : 0,i -> keep(c -> c.light = i==1,false,false,true));
        pick("Spacing",new String[]{"Comfortable","Compact"},choices.compact ? 1 : 0,i -> keep(c -> c.compact = i==1,false,false,true));
        toggle("Titles","The word Today and the name of the picture",choices.heading,on -> keep(c -> c.heading = on,false,false,false));
    }

    private void pictures() {
        section("Pictures","Tap a name to add it or leave it out. The arrows of the widget browse the ones you keep.");
        List<Integer> every = new ArrayList<>(List.of(0,20,60,360,1440));
        if (!every.contains(choices.minutes)) { every.add(choices.minutes); Collections.sort(every); }
        String[] names = new String[every.size()];
        for (int i=0;i<names.length;i++) {
            int m = every.get(i);
            names[i] = m==0 ? "Never" : m==1440 ? "1 day" : m%60==0 ? m/60+" h" : m+" min";
        }
        LinearLayout line = null;
        int i = 0;
        for (Map.Entry<String,String> picture : Choices.PICTURES.entrySet()) {
            if (i++%2==0) {
                line = new LinearLayout(this);
                card.addView(line,row(dp(8)));
            }
            boolean on = choices.pictures.contains(picture.getKey());
            TextView t = text(picture.getValue(),13,on ? look.ink : look.muted);
            t.setGravity(Gravity.CENTER);
            t.setBackground(ripple(shape(on ? look.soft : look.surface,on ? look.accent : look.line,12)));
            t.setContentDescription(picture.getValue()+(on ? ", shown" : ", left out"));
            t.setOnClickListener(v -> {
                if (on && choices.pictures.size()==1) { message("Keep at least one picture."); return; }
                keep(c -> {
                    Set<String> next = new LinkedHashSet<>();
                    for (String id : Choices.PICTURES.keySet())
                        if (id.equals(picture.getKey()) ? !on : c.pictures.contains(id)) next.add(id);
                    c.pictures.clear();
                    c.pictures.addAll(next);
                },false,true,true);
            });
            LinearLayout.LayoutParams size = new LinearLayout.LayoutParams(0,dp(42),1);
            if (i%2==1) size.setMarginEnd(dp(8));
            line.addView(t,size);
        }
        label("Change by itself every");
        pick("Change by itself every",names,every.indexOf(choices.minutes),n -> keep(c -> c.minutes = every.get(n),false,true,true));
    }

    private void tasks() {
        section("Tasks",null);
        count("Tasks picked for today, at most",choices.limit,Choices.MOST_TASKS,n -> keep(c -> c.limit = n,true,false,false));
        toggle("Reminders and ideas","Under today's tasks: your assistant's reminders, what is due, what matters, what you could do",
            choices.notes,on -> keep(c -> c.notes = on,true,false,false));
        toggle("Names in the pictures","Projects, notes and themes, when you tap a picture, and the note that the boat brings back",choices.names,on -> keep(c -> c.names = on,true,false,false));
        button(card,choices.hidden.isEmpty() ? "Hide a task on this phone" : "Tasks hidden on this phone",false,this::hide);
    }

    /** The tasks on the widget now, and the ones already hidden. A task is known by its reference. */
    private void hide() {
        Map<String,String> all = new LinkedHashMap<>(choices.hidden);
        try {
            JSONObject feed = new JSONObject(p.getString("slides","{}"));
            add(all,feed.optJSONArray("refs"),new JSONArray(p.getString("tasks","[]")));
            JSONObject note = feed.optJSONObject("sticky");
            JSONArray groups = note==null ? null : note.optJSONArray("groups");
            for (int i=0; groups!=null && i<groups.length(); i++)
                add(all,groups.getJSONObject(i).optJSONArray("refs"),groups.getJSONObject(i).optJSONArray("lines"));
        } catch (JSONException none) { /* nothing shown yet */ }
        if (all.isEmpty()) { message("There is no task on the widget now."); return; }
        String[] refs = all.keySet().toArray(new String[0]), titles = all.values().toArray(new String[0]);
        boolean[] off = new boolean[refs.length];
        for (int i=0;i<refs.length;i++) off[i] = choices.hidden.containsKey(refs[i]);
        LinearLayout list = new LinearLayout(this);
        list.setOrientation(LinearLayout.VERTICAL);
        list.setPadding(dp(18),dp(8),dp(18),0);
        for (int i=0;i<refs.length;i++) {
            int at = i;
            CheckBox box = new CheckBox(this);
            box.setButtonDrawable(R.drawable.check);
            box.setButtonTintList(ColorStateList.valueOf(look.accent));
            box.setText(titles[i]);
            box.setTextSize(15);
            box.setTextColor(look.ink);
            box.setMinHeight(dp(48));
            box.setPadding(dp(8),dp(4),0,dp(4));
            box.setChecked(off[i]);
            box.setOnCheckedChangeListener((v,on) -> off[at] = on);
            list.addView(box,new LinearLayout.LayoutParams(-1,-2));
        }
        ScrollView rows = new ScrollView(this);
        rows.addView(list);
        show(dialog().setTitle("Hide on this phone").setView(rows)
            .setNegativeButton("Cancel",null)
            .setPositiveButton("Done",(d,w) -> keep(c -> {
                c.hidden.clear();
                for (int i=0;i<refs.length && c.hidden.size()<Choices.MOST_HIDDEN;i++) if (off[i]) c.hidden.put(refs[i],titles[i]);
            },true,false,true)));
    }

    private static void add(Map<String,String> to, JSONArray refs, JSONArray titles) {
        for (int i=0; refs!=null && titles!=null && i<refs.length(); i++)
            if (Checks.isTask(refs.optString(i))) to.putIfAbsent(refs.optString(i),titles.optString(i));
    }

    private AlertDialog.Builder dialog() {
        return new AlertDialog.Builder(this,look.light ? android.R.style.Theme_DeviceDefault_Light_Dialog_Alert : android.R.style.Theme_DeviceDefault_Dialog_Alert);
    }

    private void show(AlertDialog.Builder builder) {
        AlertDialog d = builder.create();
        d.show();
        if (d.getWindow()!=null) d.getWindow().setBackgroundDrawable(new InsetDrawable(shape(look.surface,look.line,22),dp(20)));
        for (int which : new int[]{AlertDialog.BUTTON_POSITIVE,AlertDialog.BUTTON_NEGATIVE})
            if (d.getButton(which)!=null) d.getButton(which).setTextColor(look.accent);
    }

    private void lockScreen() {
        section("Lock screen",null);
        toggle("Today's tasks as a notification",null,p.getBoolean("lock",false),on -> {
            p.edit().putBoolean("lock",on).apply();
            Gallery.redraw(this);
            if (on) allowed(2,this::lockHelp);
        });
        toggle("Show their titles before unlocking","Anyone who holds your phone can read them",p.getBoolean("reveal",false),on -> {
            p.edit().putBoolean("reveal",on).apply();
            Gallery.redraw(this);
            if (on && p.getBoolean("lock",false)) allowed(2,this::lockHelp);
        });
        button(card,"Notification settings",false,() -> allowed(2,() -> notificationSettings(true)));
    }

    private void sync() {
        section("Sync","The widget refreshes about every twenty minutes, and when you tap its arrow.");
        toggle("Live","Follows every change until you stop it or restart the phone. Uses more battery and data.",Live.running,on -> {
            if (!on) { stopService(new Intent(this,Live.class)); return; }
            startForegroundService(new Intent(this,Live.class));
            allowed(1,() -> {});
        });
        toggle("Tell me when an update is ready","A notification, and a button at the top of the widget",p.getBoolean("updates",true),on -> {
            p.edit().putBoolean("updates",on).apply();
            Gallery.redraw(this);
            if (on) allowed(1,() -> {});
            else getSystemService(NotificationManager.class).cancel(3);
        });
        button(card,"Refresh now",false,() -> { p.edit().remove("looked").apply(); Refresh.schedule(this,false); Check.send(this); message("Refreshing."); });
    }

    private void connection(boolean connected) {
        String host = p.getString("host",BuildConfig.WIDGET_HOST);
        if (connected && !connecting) {
            section("Connection",Home.alone(host) ? host+"\nThe app works alone, straight with GitHub." : host+"\nThrough your dashboard online.");
            LinearLayout line = new LinearLayout(this);
            card.addView(line);
            button(line,"Change",false,() -> { online = !Home.alone(host); connecting = true; draw(); });
            button(line,"Disconnect",false,() -> show(dialog().setTitle("Disconnect this phone?")
                .setMessage("The keys, the copy of your vault and the settings of the widget are erased from the phone. Your vault on GitHub does not change. A text you have not saved, or captured without a connection, is lost. To cancel the key itself, delete it on GitHub.")
                .setNegativeButton("Cancel",null).setPositiveButton("Disconnect",(d,w) -> disconnect())));
            return;
        }
        if (online) dashboardForm(connected,host); else githubForm(connected,host);
    }

    private void githubForm(boolean connected, String host) {
        section(connected ? "Connection" : "Open your vault","Your vault is a private repository on GitHub. The app reads it and writes to it directly.");
        EditText repo = field("Repository, like sam/my-vault",false);
        if (Home.alone(host)) repo.setText(Home.repo(host));
        label("A key for this app");
        card.addView(text("GitHub makes it. On the page that opens, choose Only select repositories, pick your vault, then Generate token and copy it.",13,look.muted),row(dp(3)));
        LinearLayout make = new LinearLayout(this);
        card.addView(make);
        button(make,"Make the key on GitHub",false,() -> makeKey(repo.getText().toString()));
        EditText key = field(Home.alone(host) ? "Paste a new key, or leave empty" : "Paste the key",true);
        card.addView(text("It stays on this phone, encrypted. It opens this vault and nothing else.",12,look.muted),row(dp(8)));
        LinearLayout line = new LinearLayout(this);
        card.addView(line);
        Button go = button(line,connected ? "Save" : "Open",true,() -> {});
        go.setOnClickListener(v -> openVault(go,repo,key));
        if (connected) button(line,"Cancel",false,() -> { connecting = false; draw(); });
        other("Use a dashboard online instead");
    }

    /** The other way to connect. */
    private void other(String name) {
        TextView t = text(name,13,look.accent);
        t.setPadding(0,dp(14),0,dp(6));
        t.setMinHeight(dp(44));
        t.setClickable(true);
        t.setFocusable(true);
        t.setOnClickListener(v -> { online = !online; draw(); });
        card.addView(t,row(dp(4)));
    }

    private void dashboardForm(boolean connected, String saved) {
        String host = Home.alone(saved) ? BuildConfig.WIDGET_HOST : saved;
        section(connected ? "Connection" : "Connect to your dashboard",connected && !Home.alone(saved)
            ? "Leave both keys empty to keep the ones you have."
            : "Your dashboard's address, then the two keys made for this phone. They stay on the phone, encrypted.");
        EditText address = field("Address, like vault.example.org",false);
        address.setText(host);
        address.setEnabled(BuildConfig.WIDGET_HOST.isEmpty() || p.contains("host") && !BuildConfig.WIDGET_HOST.equals(p.getString("host","")));
        EditText id = field("Client ID",true), secret = field("Client secret",true);
        LinearLayout line = new LinearLayout(this);
        card.addView(line);
        button(line,connected ? "Save" : "Connect",true,() -> connect(address,id,secret));
        if (connected) button(line,"Cancel",false,() -> { connecting = false; draw(); });
        other("Use the app alone, straight with GitHub");
    }

    // ---------------------------------------------------------------- actions

    /** GitHub's page for a new key, already filled in. Only the choice of the repository is left. */
    private void makeKey(String repo) {
        String name = repository(repo);
        Uri.Builder url = Uri.parse("https://github.com/settings/personal-access-tokens/new").buildUpon()
            .appendQueryParameter("name","hyvault on my phone")
            .appendQueryParameter("description","Reads and writes my vault from the hyvault app.")
            .appendQueryParameter("contents","write").appendQueryParameter("expires_in","366");
        if (GitHub.isRepo(name)) url.appendQueryParameter("target_name",name.split("/")[0]);
        try { startActivity(new Intent(Intent.ACTION_VIEW,url.build())); }
        catch (ActivityNotFoundException none) { message("Open github.com/settings/personal-access-tokens in a browser."); }
    }

    private static String repository(String typed) {
        return typed.trim().replaceFirst("^(https?://)?(www[.])?github[.]com/","").replaceFirst("(/+|[.]git)+$","");
    }

    private void openVault(Button go, EditText repo, EditText key) {
        int turn = ++asked;
        String name = repository(repo.getText().toString()), token = key.getText().toString().trim();
        String old = p.getString("host","");
        if (!GitHub.isRepo(name)) { message("Enter the repository as owner/name, like sam/my-vault."); return; }
        if (token.isEmpty() && Home.alone(old)) {
            try { token = Refresh.unseal(old,p.getString("sealed",""))[1]; }
            catch (Exception lost) { message("Paste a new key."); return; }
        }
        if (token.startsWith("ghp_")) { message("This key opens all your repositories. Make one for your vault only, with the button above."); return; }
        if (!token.matches("github_pat_[A-Za-z0-9_]{20,300}")) { message("Paste the key made by GitHub. It starts with github_pat_."); return; }
        String use = token;
        go.setEnabled(false);
        go.setText("Opening…");
        new Thread(() -> {
            String wrong = null, branch = "main";
            boolean open = false;
            try (GitHub.Answer answer = new GitHub(BuildConfig.GITHUB_API,name,use).send("GET","/repos/"+name,"application/vnd.github+json",null)) {
                if (answer.status==200) {
                    JSONObject found = new JSONObject(answer.text(1<<20));
                    branch = found.optString("default_branch","main");
                    open = !found.optBoolean("private",true);
                } else wrong = answer.status==401 ? "GitHub does not know this key. Copy it again, or make a new one."
                    : answer.status==404 || answer.status==403 ? "This key does not open "+name+". Check the name, and that you picked it when you made the key."
                    : "GitHub answered "+answer.status+". Try again in a moment.";
            } catch (java.io.IOException offline) { wrong = "GitHub did not answer. Check your connection."; }
            catch (JSONException odd) { wrong = "GitHub sent something unexpected. Try again."; }
            String problem = wrong, ref = branch;
            boolean everyone = open;
            runOnUiThread(() -> {
                if (isDestroyed() || turn!=asked) return;
                go.setEnabled(true);
                go.setText(p.contains("sealed") ? "Save" : "Open");
                if (problem!=null) { show(dialog().setMessage(problem).setPositiveButton("OK",null)); return; } // a toast cuts it after two lines
                if (!everyone) { alone(name,ref,use,key); return; }
                show(dialog().setTitle("Anyone can read this repository")
                    .setMessage(name+" is public on GitHub. A vault should be private: you can change it in the settings of the repository.")
                    .setNegativeButton("Cancel",null).setPositiveButton("Open it anyway",(d,w) -> alone(name,ref,use,key)));
            });
        },"hyvault-connect").start();
    }

    private void alone(String repo, String ref, String token, EditText key) {
        String host = Home.host(repo);
        try {
            String sealed = Refresh.seal(host,"github",token);
            key.setText("");
            boolean moved = !ref.equals(p.getString("ref","main"));
            p.edit().putString("ref",ref).apply();
            if (moved) Copy.clear(this);
            connected(host,sealed);
            startActivity(new Intent(this,Vault.class));
        } catch (Exception e) { message("The key could not be saved securely."); }
    }

    private void connect(EditText address, EditText id, EditText secret) {
        String h = address.getText().toString().trim().toLowerCase(Locale.ROOT).replaceFirst("^https://","").replaceFirst("/+$","");
        if (h.length()>253 || !h.matches("(?:[a-z0-9][a-z0-9-]{0,62}[.])+[a-z]{2,63}")) {
            message("Enter only the address, like vault.example.org."); return;
        }
        String client = id.getText().toString().trim(), key = secret.getText().toString().trim();
        String sealed = p.getString("sealed","");
        if (!client.isEmpty() || !key.isEmpty() || !h.equals(p.getString("host","")) || sealed.isEmpty()) {
            if (!client.matches("[A-Za-z0-9_-]+[.]access") || !key.matches("[!-~]{16,512}")) {
                message("Enter both keys. The client ID ends with .access."); return;
            }
            try { sealed = Refresh.seal(h,client,key); }
            catch (Exception e) { message("The keys could not be saved securely."); return; }
        }
        id.setText("");
        secret.setText("");
        connected(h,sealed);
    }

    /** Keep a connection, and start again from there. */
    private void connected(String h, String sealed) {
        boolean first = !p.contains("sealed");
        stopService(new Intent(this,Live.class));
        SharedPreferences.Editor edit = p.edit();
        boolean elsewhere = !h.equals(p.getString("host",""));
        if (elsewhere) edit.remove("checks").remove("synced").remove("latest").remove("looked").remove("release").remove("asset");
        edit.putString("host",h).putString("sealed",sealed).apply();
        if (elsewhere) Copy.clear(this);
        connecting = false;
        scroll.scrollTo(0,0);
        draw();
        Today.show(this,List.of(),"Refreshing");
        Refresh.schedule(this,true);
        Refresh.schedule(this,false);
        // Alone, the vault opens at once and would hide this question.
        if (first && !Home.alone(h) && p.getBoolean("updates",true)) allowed(1,() -> {});
    }

    private void disconnect() {
        stopService(new Intent(this,Live.class));
        getSystemService(NotificationManager.class).cancel(3);
        getSystemService(JobScheduler.class).cancelAll();
        Gallery.clear(this);
        p.edit().clear().apply();
        Copy.clear(this);
        android.webkit.WebStorage.getInstance().deleteAllData();
        try { Refresh.store().deleteEntry("widget"); } catch (Exception ignored) {}
        connecting = false;
        draw();
        Today.show(this,List.of(),"Open hyvault to connect");
    }

    /** Ask for notifications if needed, then go on. */
    private void allowed(int code, Runnable then) {
        if (checkSelfPermission(POST_NOTIFICATIONS)==PackageManager.PERMISSION_GRANTED) then.run();
        else requestPermissions(new String[]{POST_NOTIFICATIONS},code);
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code,permissions,results);
        if (results.length==0) return;
        if (results[0]==PackageManager.PERMISSION_GRANTED) Gallery.redraw(this);
        if (code==2) lockHelp();
    }

    private void notificationSettings(boolean channel) {
        NotificationManager nm = getSystemService(NotificationManager.class);
        Intent intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE,getPackageName());
        if (channel && nm.areNotificationsEnabled()) {
            Today.ensureChannel(nm);
            intent.setAction(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_CHANNEL_ID,"today");
        }
        try { startActivity(intent); }
        catch (ActivityNotFoundException missing) {
            startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.parse("package:"+getPackageName())));
        }
    }

    private void lockHelp() {
        show(dialog().setTitle("Tasks before unlocking")
            .setMessage("Allow the Today notifications and let them show their contents on the lock screen. On Motorola, choose List under Customize lock screen. Swipe down on the notification to see every task.")
            .setPositiveButton("Notification settings",(d,w) -> notificationSettings(true))
            .setNegativeButton("Later",null));
    }
}
