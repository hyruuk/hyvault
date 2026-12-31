package org.hyvault.today;

import android.content.*;
import android.net.Uri;

/** Where the vault is: straight on GitHub, or behind a dashboard online. The connection is kept in one `host`, github.com/owner/repo or an address. */
final class Home {
    private static final String GITHUB = "github.com/";

    static String host(String repo) { return GITHUB+repo; }
    static boolean alone(String host) { return host.startsWith(GITHUB); }
    static boolean alone(Context c) { return alone(Today.prefs(c).getString("host","")); }
    static String repo(String host) { return host.substring(GITHUB.length()); }

    static GitHub github(String host, String sealed) throws Exception {
        return new GitHub(BuildConfig.GITHUB_API,repo(host),Refresh.unseal(host,sealed)[1]);
    }

    /** Open a page, such as `today`: in the app, or on the dashboard in the browser. */
    static Intent open(Context c, String page) {
        String host = Today.prefs(c).getString("host","");
        if (host.isEmpty()) return new Intent(c,Setup.class);
        if (alone(host)) return new Intent(c,Vault.class).setData(Uri.parse("hyvault:/"+page));
        return new Intent(Intent.ACTION_VIEW,Uri.parse("https://"+host+"/#/"+page));
    }
}
