package org.hyvault.today;

import android.app.Activity;
import android.app.NotificationManager;
import android.provider.Settings;
import android.app.job.JobScheduler;
import android.content.SharedPreferences;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.text.InputType;
import android.view.*;
import android.widget.*;
import static android.Manifest.permission.POST_NOTIFICATIONS;

public class Setup extends Activity {
    LinearLayout box;
    EditText field(String hint, boolean hidden) {
        EditText f = new EditText(this);
        f.setHint(hint);
        f.setSingleLine(true);
        f.setSaveEnabled(false);
        f.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        if (hidden) f.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        box.addView(f);
        return f;
    }
    void button(String text, View.OnClickListener action) {
        Button b = new Button(this);
        b.setText(text);
        b.setOnClickListener(action);
        box.addView(b);
    }
    CheckBox option(String label, boolean value) {
        CheckBox b = new CheckBox(this);
        b.setText(label);
        b.setChecked(value);
        box.addView(b);
        return b;
    }
    void message(String text) { Toast.makeText(this,text,Toast.LENGTH_LONG).show(); }
    private void notificationSettings(boolean channel) {
        NotificationManager nm=getSystemService(NotificationManager.class);
        Intent intent=new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE,getPackageName());
        if (channel && nm.areNotificationsEnabled()) {
            Today.ensureChannel(nm);
            intent.setAction(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                    .putExtra(Settings.EXTRA_CHANNEL_ID,"today");
        }
        try { startActivity(intent); }
        catch (android.content.ActivityNotFoundException missing) {
            startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    android.net.Uri.parse("package:"+getPackageName())));
        }
    }

    private void lockHelp() {
        new android.app.AlertDialog.Builder(this).setTitle("Tasks before unlocking")
            .setMessage("Allow Today notifications and show their contents on the lock screen. On Motorola, select List under Customize lock screen. Android controls expansion. Swipe down on the notification to see all tasks. Anyone holding your phone can read visible titles.")
            .setPositiveButton("Notification settings",(d,w)->notificationSettings(true))
            .setNegativeButton("Later",null).show();
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        SharedPreferences p = Today.prefs(this);
        ScrollView scroll = new ScrollView(this);
        box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(48,100,48,100);
        scroll.addView(box);
        setContentView(scroll);
        TextView header = new TextView(this);
        header.setText("hyvault  ·  Today");
        header.setTextSize(26);
        box.addView(header);
        EditText destination = field("Dashboard hostname",false);
        destination.setText(p.getString("host", BuildConfig.WIDGET_HOST));
        destination.setEnabled(BuildConfig.WIDGET_HOST.isEmpty() || p.contains("host") &&
            !BuildConfig.WIDGET_HOST.equals(p.getString("host","")));
        if (p.contains("sealed")) {
            TextView note = new TextView(this);
            note.setText("Connected. Leave the two credential fields blank to keep your saved token.");
            box.addView(note);
        }
        EditText id = field("Widget client ID",true);
        EditText secret = field("Widget client secret",true);
        CheckBox lock = option("Show a daily notification", p.getBoolean("lock",false));
        CheckBox reveal = option("Show titles to anyone on the lock screen", p.getBoolean("reveal",false));
        button("Lock screen notification settings",v->{
            if (checkSelfPermission(POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)
                requestPermissions(new String[]{POST_NOTIFICATIONS},2);
            else lockHelp();
        });
        CheckBox updates = option("Notify me when a new APK is available", p.getBoolean("updates",true));
        CheckBox live = option("Live sync until stopped or restarted (uses more battery and data)",Live.running);
        button("Save and refresh", v -> {
            String h = destination.getText().toString().trim().toLowerCase(java.util.Locale.ROOT);
            if (h.length()>253 || !h.matches("(?:[a-z0-9][a-z0-9-]{0,62}[.])+[a-z]{2,63}")) {
                message("Enter the HTTPS hostname only."); return;
            }
            String client = id.getText().toString().trim(), key = secret.getText().toString().trim();
            String sealed = p.getString("sealed","");
            if (!client.isEmpty() || !key.isEmpty() || !h.equals(p.getString("host",""))) {
                if (!client.matches("[A-Za-z0-9_-]+[.]access") || !key.matches("[!-~]{16,512}")) {
                    message("Enter both Cloudflare widget credentials."); return;
                }
                try { sealed = Refresh.seal(h,client,key); }
                catch (Exception e) { message("Could not save credentials securely."); return; }
            }
            boolean guide=lock.isChecked() && (!p.getBoolean("lock",false) ||
                    reveal.isChecked() && !p.getBoolean("reveal",false));
            stopService(new Intent(this,Live.class));
            if (!h.equals(p.getString("host",""))) p.edit().remove("checks").apply();
            p.edit().putBoolean("updates",updates.isChecked()).putString("host",h).putString("sealed",sealed).putBoolean("lock",lock.isChecked())
                .putBoolean("reveal",reveal.isChecked()).apply();
            id.setText(""); secret.setText("");
            Today.show(this,java.util.List.of(),"Refreshing");
            Refresh.schedule(this,true);
            Refresh.schedule(this,false);
            if (!updates.isChecked()) getSystemService(android.app.NotificationManager.class).cancel(3);
            if (live.isChecked()) startForegroundService(new Intent(this,Live.class));
            if ((lock.isChecked() || updates.isChecked() || live.isChecked()) && checkSelfPermission(POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)
                requestPermissions(new String[]{POST_NOTIFICATIONS},lock.isChecked() ? 2 : 1);
            else if (guide || (lock.isChecked() && !getSystemService(NotificationManager.class).areNotificationsEnabled()))
                lockHelp();
            message("Refresh requested. Add hyvault Today from your home screen widgets.");
        });
        button("Disconnect this device", v -> {
            stopService(new Intent(this,Live.class));
            getSystemService(android.app.NotificationManager.class).cancel(3);
            getSystemService(JobScheduler.class).cancelAll();
            p.edit().clear().apply();
            try { Refresh.store().deleteEntry("widget"); } catch (Exception ignored) {}
            Today.show(this,java.util.List.of(),"Disconnected");
            recreate();
        });
    }
    @Override public void onRequestPermissionsResult(int code,String[] permissions,int[] results) {
        super.onRequestPermissionsResult(code,permissions,results);
        if (results.length==0) return;
        if (results[0]==PackageManager.PERMISSION_GRANTED && Today.prefs(this).contains("sealed"))
            Refresh.schedule(this,false);
        if (code==2) lockHelp();
    }
}
