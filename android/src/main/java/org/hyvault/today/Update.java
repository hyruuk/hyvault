package org.hyvault.today;

import android.app.*;
import android.content.*;
import android.content.pm.*;
import android.os.Bundle;
import android.view.WindowManager;
import android.widget.Toast;
import java.io.*;
import java.util.Arrays;
import java.util.regex.*;
import org.json.*;

/**
 * A newer app, from the latest public release of hyvault, where it is named hyvault-1.2.3.apk. The request says nothing
 * about the owner or the vault. Android installs it only when it is signed with the same key as this one. An app that
 * someone built for themselves has another key: it looks for nothing.
 */
public class Update extends Activity {
    private static final long PAUSE = 6*3600_000L, MOST = 100L << 20;
    private static final Pattern NAME = Pattern.compile("hyvault-(\\d{1,3})[.](\\d{1,2})[.](\\d{1,2})[.]apk");
    private static final String DONE = "hyvault.update.DONE";

    /** This app was published by hyvault, and is updated by it. */
    static final boolean OFFERED = !BuildConfig.RELEASES.isEmpty();

    private static GitHub releases() { return new GitHub(BuildConfig.GITHUB_API,BuildConfig.RELEASES,null); }

    /** The version offered, from a background thread. At most a few requests a day. */
    static int look(Context c) {
        if (!OFFERED) return BuildConfig.VERSION_CODE;
        SharedPreferences p = Today.prefs(c);
        int known = Math.max(BuildConfig.VERSION_CODE,p.getInt("release",0));
        long now = System.currentTimeMillis(), looked = p.getLong("looked",0);
        if (now>=looked && now-looked<PAUSE) return known;
        try (GitHub.Answer answer = releases().release()) {
            int found = 0;
            long asset = 0;
            if (answer.status==200) {
                JSONArray files = new JSONObject(answer.text(1<<20)).getJSONArray("assets");
                for (int i=0;i<files.length();i++) {
                    JSONObject file = files.getJSONObject(i);
                    int version = version(file.optString("name"));
                    if (version>found && "uploaded".equals(file.optString("state"))) { found = version; asset = file.getLong("id"); }
                }
            } else if (answer.status!=404) return known;
            p.edit().putLong("looked",now).putInt("release",found).putLong("asset",asset).apply();
            return Math.max(BuildConfig.VERSION_CODE,found);
        } catch (IOException | JSONException later) { return known; }
    }

    /** As in build.gradle: 1.2.3 gives 10203. */
    static int version(String file) {
        Matcher m = NAME.matcher(file);
        return m.matches() ? Integer.parseInt(m.group(1))*10000+Integer.parseInt(m.group(2))*100+Integer.parseInt(m.group(3)) : 0;
    }

    private AlertDialog shown;

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        if (DONE.equals(getIntent().getAction())) { answered(getIntent()); return; }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        shown = new AlertDialog.Builder(this).setTitle("hyvault").setMessage("Downloading the update…")
            .setNegativeButton("Cancel",(d,w) -> finish()).setOnCancelListener(d -> finish()).show();
        Context app = getApplicationContext();
        new Thread(() -> {
            String wrong = install(app);
            runOnUiThread(() -> { if (wrong!=null && !isDestroyed()) end(wrong); });
        },"hyvault-update").start();
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (DONE.equals(intent.getAction())) answered(intent);
    }

    @Override protected void onDestroy() {
        if (shown!=null) shown.dismiss();
        shown = null;
        super.onDestroy();
    }

    /** What went wrong, or null when Android goes on. */
    private String install(Context c) {
        SharedPreferences p = Today.prefs(c);
        PackageInstaller installer = c.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(c.getPackageName());
        int id = -1;
        File apk = new File(c.getCacheDir(),"update.apk");
        try {
            try (GitHub.Answer file = releases().asset(p.getLong("asset",0)); OutputStream out = new FileOutputStream(apk)) {
                if (file.status!=200) { p.edit().remove("looked").apply(); return "GitHub did not give the update. Try again later."; }
                byte[] part = new byte[1<<16];
                long total = 0;
                for (int n; (n = file.body.read(part))>=0; ) {
                    if ((total += n)>MOST || isDestroyed()) throw new IOException();
                    out.write(part,0,n);
                }
            }
            String wrong = refused(c,apk);
            if (wrong!=null) return wrong;
            id = installer.createSession(params);
            try (PackageInstaller.Session session = installer.openSession(id)) {
                try (InputStream in = new FileInputStream(apk); OutputStream out = session.openWrite("app",0,apk.length())) {
                    in.transferTo(out);
                    session.fsync(out);
                }
                Intent done = new Intent(c,Update.class).setAction(DONE);
                // From Android 14, the question of the installer opens only if this is said.
                Bundle open = null;
                if (android.os.Build.VERSION.SDK_INT>=34) open = ActivityOptions.makeBasic()
                    .setPendingIntentCreatorBackgroundActivityStartMode(ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED).toBundle();
                session.commit(PendingIntent.getActivity(c,8,done,PendingIntent.FLAG_MUTABLE | PendingIntent.FLAG_UPDATE_CURRENT,open).getIntentSender());
            }
            return null;
        } catch (Exception failed) {
            if (id>=0) try { installer.abandonSession(id); } catch (RuntimeException ended) { /* already closed */ }
            return "The update did not download. Check your connection.";
        } finally { apk.delete(); }
    }

    private static final String STRANGER = "This update is not signed by the maker of your app, so it was not installed.";

    /** Why this file is not installed, or null. Android checks the signature too, but would ask the owner first. */
    private static String refused(Context c, File apk) throws PackageManager.NameNotFoundException {
        PackageManager all = c.getPackageManager();
        PackageManager.PackageInfoFlags signed = PackageManager.PackageInfoFlags.of(PackageManager.GET_SIGNING_CERTIFICATES);
        PackageInfo next = all.getPackageArchiveInfo(apk.getPath(),signed), now = all.getPackageInfo(c.getPackageName(),signed);
        if (next==null) return "The update is damaged. Try again later.";
        if (!next.packageName.equals(now.packageName)) return "This update is for another app, so it was not installed.";
        if (next.signingInfo==null || now.signingInfo==null) return STRANGER;
        // A new key says which one it follows.
        Signature[] known = next.signingInfo.hasMultipleSigners() ? next.signingInfo.getApkContentsSigners() : next.signingInfo.getSigningCertificateHistory();
        return known!=null && Arrays.asList(known).containsAll(Arrays.asList(now.signingInfo.getApkContentsSigners())) ? null : STRANGER;
    }

    private void answered(Intent intent) {
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS,PackageInstaller.STATUS_FAILURE);
        if (status==PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent ask = intent.getParcelableExtra(Intent.EXTRA_INTENT,Intent.class);
            if (ask!=null) startActivity(ask);
            finish();
        } else if (status==PackageInstaller.STATUS_SUCCESS) end("hyvault is up to date.");
        else if (status==PackageInstaller.STATUS_FAILURE_ABORTED) finish();
        else if (status==PackageInstaller.STATUS_FAILURE_CONFLICT || status==PackageInstaller.STATUS_FAILURE_INCOMPATIBLE)
            end(STRANGER);
        else end("Android did not install the update.");
    }

    private void end(String message) {
        Toast.makeText(getApplicationContext(),message,Toast.LENGTH_LONG).show();
        finish();
    }
}
