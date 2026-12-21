package org.hyvault.today;

import android.app.Activity;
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
            stopService(new Intent(this,Live.class));
            p.edit().putBoolean("updates",updates.isChecked()).putString("host",h).putString("sealed",sealed).putBoolean("lock",lock.isChecked())
                .putBoolean("reveal",reveal.isChecked()).apply();
            id.setText(""); secret.setText("");
            Today.show(this,java.util.List.of(),"Refreshing");
            Refresh.schedule(this,true);
            Refresh.schedule(this,false);
            if (!updates.isChecked()) getSystemService(android.app.NotificationManager.class).cancel(3);
            if (live.isChecked()) startForegroundService(new Intent(this,Live.class));
            if ((lock.isChecked() || updates.isChecked() || live.isChecked()) && checkSelfPermission(POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)
                requestPermissions(new String[]{POST_NOTIFICATIONS},1);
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
        if (code==1 && results.length>0 && results[0]==PackageManager.PERMISSION_GRANTED) Refresh.schedule(this,false);
    }
}
