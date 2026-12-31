package org.hyvault.today;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import java.io.*;
import java.nio.file.*;

/**
 * The vault kept on this phone, in the app's private storage: for its search, and for its pages when the app works alone.
 * A dashboard gives it only when config.yaml has `phone_search: true`.
 */
final class Copy {
    private static final long MOST = 64L << 20;
    /** Read once while the app stays in memory. */
    private static Finder read;
    private static String readAt = "";

    private static File file(Context c) { return new File(c.getFilesDir(),"vault.tar.gz"); }

    /** What is on the phone, or null. */
    static synchronized Finder saved(Context c) {
        String at = Today.prefs(c).getString("copy","");
        if (at.isEmpty()) return null;
        if (read!=null && at.equals(readAt)) return read;
        try (InputStream in = new FileInputStream(file(c))) {
            read = Finder.read(in);
            readAt = at;
            return read;
        } catch (IOException | RuntimeException | StackOverflowError | OutOfMemoryError broken) {
            // When the app works alone, its pages read this file too: they say what is wrong with it, or ask for it again.
            if (!Home.alone(c)) clear(c);
            return null;
        }
    }

    static synchronized void clear(Context c) {
        read = null;
        readAt = "";
        Today.prefs(c).edit().remove("copy").apply();
        file(c).delete();
        File[] parts = c.getCacheDir().listFiles((folder,name) -> name.startsWith("vault") && name.endsWith(".part"));
        for (File part : parts==null ? new File[0] : parts) part.delete();
    }

    enum Answer { SAME, NEW, OFF }

    private static final Object ONE = new Object();

    private static synchronized InputStream kept(Context c, String sha) throws IOException {
        return sha.equals(Today.prefs(c).getString("copy","")) && file(c).exists() ? new FileInputStream(file(c)) : null;
    }

    /** The files of a commit: the copy kept here when it is that one, or a new copy from GitHub. */
    static InputStream archive(Context c, String host, String sealed, GitHub github, String sha) throws IOException {
        SharedPreferences p = Today.prefs(c);
        InputStream kept = kept(c,sha);
        if (kept!=null) return kept; // never behind a download
        synchronized (ONE) {
            kept = kept(c,sha);
            if (kept!=null) return kept;
            File part = File.createTempFile("vault",".part",c.getCacheDir());
            try {
                try (GitHub.Answer answer = github.archive(sha); FileOutputStream out = new FileOutputStream(part)) {
                    if (answer.status!=200) throw new IOException("GitHub answered "+answer.status);
                    byte[] bytes = new byte[1<<16];
                    long total = 0;
                    for (int n; (n = answer.body.read(bytes))>=0; ) {
                        if ((total += n)>MOST) throw new SecurityException("This vault is too large");
                        out.write(bytes,0,n);
                    }
                    out.getFD().sync();
                }
                Finder found = null;
                try (InputStream in = new FileInputStream(part)) { found = Finder.read(in); }
                catch (Finder.TooLarge large) { throw new SecurityException("This vault is too large"); }
                catch (RuntimeException | StackOverflowError | OutOfMemoryError odd) { /* No search, but the pages open. */ }
                InputStream open = new FileInputStream(part);
                synchronized (Copy.class) {
                    // Disconnected, or connected elsewhere, meanwhile: nothing is kept.
                    if (!sealed.equals(p.getString("sealed","")) || !host.equals(p.getString("host",""))) return open;
                    Files.move(part.toPath(),file(c).toPath(),StandardCopyOption.REPLACE_EXISTING);
                    p.edit().putString("copy",sha).apply();
                    read = found;
                    readAt = found==null ? "" : sha;
                }
                return open;
            } finally { part.delete(); }
        }
    }

    /** Ask for a newer copy. */
    static Answer update(Context c) throws Exception {
        SharedPreferences p = Today.prefs(c);
        String host = p.getString("host",""), sealed = p.getString("sealed",""), since = p.getString("copy","");
        if (Home.alone(host)) {
            GitHub github = Home.github(host,sealed);
            String sha;
            try (GitHub.Answer head = github.send("GET","/repos/"+Home.repo(host)+"/commits/"+Uri.encode(p.getString("ref","main")),"application/vnd.github.sha",null)) {
                if (head.status!=200) throw new IOException("GitHub answered "+head.status);
                sha = head.text(100).trim();
            }
            if (sha.equals(since)) return Answer.SAME;
            archive(c,host,sealed,github,sha).close();
            return Answer.NEW;
        }
        File part = File.createTempFile("vault",".part",c.getCacheDir());
        try {
            String commit = Refresh.copy(host,sealed,since,part,MOST);
            if (commit==null) return Answer.SAME;
            if (commit.isEmpty()) { clear(c); return Answer.OFF; }
            Finder found;
            try (InputStream in = new FileInputStream(part)) { found = Finder.read(in); }
            synchronized (Copy.class) {
                // Disconnected, or connected elsewhere, meanwhile.
                if (!sealed.equals(p.getString("sealed",""))) return Answer.SAME;
                Files.move(part.toPath(),file(c).toPath(),StandardCopyOption.REPLACE_EXISTING);
                p.edit().putString("copy",commit).apply();
                read = found;
                readAt = commit;
            }
            return Answer.NEW;
        } finally { part.delete(); }
    }
}
