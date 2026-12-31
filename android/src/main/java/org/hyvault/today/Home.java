package org.hyvault.today;

import android.app.NotificationManager;
import android.app.job.JobScheduler;
import android.content.*;
import android.net.Uri;

/** Where the vault is: a repository on GitHub, kept in `host` as github.com/owner/repo. */
final class Home {
    private static final String GITHUB = "github.com/";

    static String host(String repo) { return GITHUB+repo; }
    static String repo(String host) { return host.startsWith(GITHUB) ? host.substring(GITHUB.length()) : ""; }

    static GitHub github(String host, String sealed) throws Exception {
        return new GitHub(BuildConfig.GITHUB_API,repo(host),Refresh.unseal(host,sealed));
    }

    /** Open a page of the app, such as `today`. */
    static Intent open(Context c, String page) {
        if (!Today.prefs(c).contains("host")) return new Intent(c,Setup.class);
        return new Intent(c,Vault.class).setData(Uri.parse("hyvault:/"+page));
    }

    /**
     * Until 1.0.0 the app could be connected to a dashboard online instead. Those keys are of no use here: they are
     * erased, and the owner connects to GitHub. The choices made for the widget stay.
     */
    static void leaveDashboard(Context c, SharedPreferences p) {
        String host = p.getString("host","");
        if (host.isEmpty() || !repo(host).isEmpty()) return;
        p.edit().remove("host").remove("sealed").remove("checks").remove("synced").remove("latest").remove("offered")
            .remove("looked").remove("release").remove("asset").putBoolean("left",true).putString("status","Open hyvault to connect").commit();
        Copy.clear(c);
        c.getSystemService(JobScheduler.class).cancelAll();
        c.getSystemService(NotificationManager.class).cancel(3); // an update, on the dashboard
        try { Refresh.store().deleteEntry("widget"); } catch (Exception gone) { /* the key was already lost */ }
    }
}
