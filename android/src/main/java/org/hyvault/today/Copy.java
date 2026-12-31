package org.hyvault.today;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.*;
import java.nio.file.*;

/** The vault kept on this phone for its search, in the app's private storage. Only when config.yaml has `phone_search: true`. */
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
        } catch (IOException | RuntimeException broken) { clear(c); return null; }
    }

    static synchronized void clear(Context c) {
        read = null;
        readAt = "";
        Today.prefs(c).edit().remove("copy").apply();
        file(c).delete();
    }

    enum Answer { SAME, NEW, OFF }

    /** Ask the dashboard for a newer copy. */
    static Answer update(Context c) throws Exception {
        SharedPreferences p = Today.prefs(c);
        String sealed = p.getString("sealed",""), since = p.getString("copy","");
        File part = File.createTempFile("vault",".part",c.getCacheDir());
        try {
            String commit = Refresh.copy(p.getString("host",""),sealed,since,part,MOST);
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
