package org.hyvault.today;

import android.app.job.*;
import android.content.*;
import android.security.keystore.*;
import android.util.Base64;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.*;
import java.util.concurrent.*;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import javax.net.ssl.HttpsURLConnection;
import org.json.*;

public class Refresh extends JobService {
    private static final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final Map<Integer,Future<?>> jobs = new HashMap<>();

    static void schedule(Context c, boolean periodic) {
        JobInfo.Builder job = new JobInfo.Builder(periodic ? 1 : 2, new ComponentName(c, Refresh.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY);
        if (periodic) job.setPeriodic(20 * 60_000L).setPersisted(true);
        c.getSystemService(JobScheduler.class).schedule(job.build());
    }

    static KeyStore store() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        return ks;
    }

    static String seal(String host, String id, String secret) throws Exception {
        KeyGenerator gen = KeyGenerator.getInstance("AES","AndroidKeyStore");
        gen.init(new KeyGenParameterSpec.Builder("widget", KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes("GCM").setEncryptionPaddings("NoPadding").build());
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, gen.generateKey());
        cipher.updateAAD(host.getBytes(StandardCharsets.UTF_8));
        byte[] bytes = cipher.doFinal((id+"\n"+secret).getBytes(StandardCharsets.UTF_8));
        return Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP)+"."+Base64.encodeToString(bytes, Base64.NO_WRAP);
    }

    /** The two keys of a dashboard. When the app works alone, the second one is GitHub's. */
    static String[] unseal(String host, String sealed) throws Exception {
        String[] parts = sealed.split("[.]");
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, store().getKey("widget", null),
            new GCMParameterSpec(128,Base64.decode(parts[0],0)));
        cipher.updateAAD(host.getBytes(StandardCharsets.UTF_8));
        return new String(cipher.doFinal(Base64.decode(parts[1],0)), StandardCharsets.UTF_8).split("\n");
    }

    private static HttpsURLConnection open(String host, String sealed, String query) throws Exception {
        String[] auth = unseal(host,sealed);
        HttpsURLConnection conn = (HttpsURLConnection)new URL("https://"+host+"/widget"+query).openConnection();
        conn.setInstanceFollowRedirects(false);
        conn.setUseCaches(false);
        conn.setConnectTimeout(12000);
        conn.setReadTimeout(20000);
        conn.setRequestProperty("CF-Access-Client-Id",auth[0]);
        conn.setRequestProperty("CF-Access-Client-Secret",auth[1]);
        return conn;
    }

    /** Finish a task. True when saved, false when the server no longer offers it, null to try again later. */
    static Boolean check(Context c, String host, String sealed, String ref, String day) throws Exception {
        String asked = new JSONObject().put("id",ref).put("day",day).toString();
        if (Home.alone(host)) return saved(Engine.ask(c,host,sealed,"",asked,0,60000).status);
        HttpsURLConnection conn = open(host,sealed,"");
        try {
            conn.setRequestMethod("POST");
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type","application/json");
            try (OutputStream body = conn.getOutputStream()) {
                body.write(asked.getBytes(StandardCharsets.UTF_8));
            }
            return saved(conn.getResponseCode());
        } finally { conn.disconnect(); }
    }

    private static Boolean saved(int code) {
        return code==200 ? Boolean.TRUE : code==400 || code==404 || code==405 ? Boolean.FALSE : null;
    }

    static Result fetch(Context c, String host, String sealed, String since, String choices) throws Exception {
        // A server that does not know own=1, check=1 or sticky=1 leaves out what they add.
        String query = "?v=7&sticky=1&check=1"+choices+(since.isEmpty() ? "" : "&since="+android.net.Uri.encode(since));
        if (Home.alone(host)) {
            int newest = Update.look(c,Home.github(host,sealed));
            Engine.Answer answer = Engine.ask(c,host,sealed,query,null,newest,since.isEmpty() ? 60000 : 115000);
            if (!since.isEmpty() && answer.status==204) return null;
            if (answer.status==503) throw new java.io.IOException();
            if (answer.status!=200) throw new SecurityException();
            return read(answer.text,choices);
        }
        HttpsURLConnection conn = open(host,sealed,query);
        try {
            if (!since.isEmpty()) conn.setReadTimeout(115000);
            if (!since.isEmpty() && conn.getResponseCode()==204) return null;
            if (!since.isEmpty() && conn.getResponseCode()==503) throw new LiveDisabled();
            if (conn.getResponseCode()!=200 || conn.getContentType()==null ||
                !conn.getContentType().startsWith("application/json")) throw new SecurityException();
            byte[] data;
            try (InputStream input = conn.getInputStream()) {
                data = input.readNBytes(192 * 1024 + 1);
            }
            if (data.length > 192 * 1024) throw new SecurityException();
            return read(new String(data, StandardCharsets.UTF_8),choices);
        } finally { conn.disconnect(); }
    }

    private static Result read(String text, String choices) throws JSONException {
        JSONObject payload = new JSONObject(text);
        JSONArray titles = payload.getJSONArray("titles");
        List<String> rows = new ArrayList<>();
        for (int i=0;i<Math.min(Choices.MOST_TASKS,titles.length());i++) rows.add(titles.getString(i));
        return new Result(rows,payload,choices);
    }

    /** Save the vault to a file. Its commit, null when it has not changed, empty when the vault does not allow it. */
    static String copy(String host, String sealed, String since, java.io.File to, long most) throws Exception {
        HttpsURLConnection conn = open(host,sealed,"?copy=1"+(since.isEmpty() ? "" : "&since="+since));
        try {
            int code = conn.getResponseCode();
            if (code==204) return null;
            String type = conn.getContentType();
            if (code==403 && type!=null && type.startsWith("application/json")) {
                try (InputStream error = conn.getErrorStream()) {
                    if (new String(error.readNBytes(200),StandardCharsets.UTF_8).contains("phone_search_off")) return "";
                }
            }
            String commit = conn.getHeaderField("X-Vault-Commit");
            // A dashboard before 0.21 answers with the feed.
            if (code==200 && commit==null && type!=null && type.startsWith("application/json")) return "";
            if (code!=200 || commit==null || !commit.matches("[0-9a-f]{40}")) throw new SecurityException();
            try (InputStream in = conn.getInputStream(); OutputStream out = new java.io.FileOutputStream(to)) {
                byte[] part = new byte[1<<16];
                long total = 0;
                for (int n; (n = in.read(part))>=0; ) {
                    if ((total += n)>most) throw new SecurityException();
                    out.write(part,0,n);
                }
            }
            return commit;
        } finally { conn.disconnect(); }
    }

    static class LiveDisabled extends Exception {}

    static final class Result {
        final List<String> rows;
        final JSONObject settings;
        final int version;
        final String revision;
        /** The settings it was asked with. */
        final String choices;

        Result(List<String> rows, JSONObject data, String choices) {
            this.rows = rows;
            this.choices = choices;
            JSONObject options = data.optJSONObject("settings");
            settings = options == null ? new JSONObject() : options;
            version = data.optInt("versionCode",0);
            revision = data.optString("revision","");
        }
    }

    @Override public boolean onStartJob(JobParameters params) {
        SharedPreferences p = Today.prefs(this);
        String host = p.getString("host",""), sealed = p.getString("sealed","");
        if (host.isEmpty()) return false;
        String choices = Choices.query(p);
        FutureTask<Result> task = new FutureTask<Result>(() -> fetch(this, host, sealed, "", choices)) {
            @Override protected void done() {
                // Serialize publication with disconnect and changes to lock-screen privacy.
                getMainExecutor().execute(() -> {
                    if (!jobs.remove(params.getJobId(), this) || isCancelled()) return;
                    try {
                        Result result = get();
                        if (sealed.equals(p.getString("sealed","")))
                            Today.publish(Refresh.this, result);
                    } catch (ExecutionException e) {
                        // Without a connection, what the widget shows stays.
                        boolean lost = e.getCause() instanceof java.io.IOException || e.getCause() instanceof TimeoutException;
                        if (sealed.equals(p.getString("sealed","")) && !(lost && p.getString("status","").isEmpty()))
                            Today.show(Refresh.this, List.of(), "Sync unavailable");
                    } catch (InterruptedException e) {
                        Thread.currentThread().interrupt();
                    } finally {
                        jobFinished(params,false);
                    }
                });
            }
        };
        jobs.put(params.getJobId(),task);
        worker.execute(task);
        return true;
    }

    @Override public boolean onStopJob(JobParameters params) {
        Future<?> task = jobs.remove(params.getJobId());
        if (task != null) task.cancel(true);
        return true;
    }
}
