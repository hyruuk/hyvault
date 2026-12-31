package org.hyvault.today;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

/**
 * The only requests that leave the app: the vault's own repository, with its key, and the public releases of hyvault,
 * without any key.
 * Plain Java, so that checks/GitHubCheck.java runs without a phone.
 */
final class GitHub {
    static final String API = "https://api.github.com";
    private final String api, repo, key;

    /** `key` is null for a public repository. */
    GitHub(String api, String repo, String key) {
        this.api = api;
        this.repo = repo;
        this.key = key;
    }

    static final class Answer implements Closeable {
        final int status;
        final String type;
        final InputStream body;
        private final HttpURLConnection conn;

        Answer(int status, String type, InputStream body, HttpURLConnection conn) {
            this.status = status;
            this.type = type==null ? "application/octet-stream" : type;
            this.body = body==null ? new ByteArrayInputStream(new byte[0]) : body;
            this.conn = conn;
        }

        String text(int most) throws IOException { return new String(body.readNBytes(most),StandardCharsets.UTF_8); }

        @Override public void close() {
            try { body.close(); } catch (IOException ignored) { /* already read */ }
            conn.disconnect();
        }
    }

    static boolean isRepo(String name) {
        return name.matches("[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9_.-]{1,100}") && !name.matches(".*/[.]{1,2}");
    }

    /** What the pages may ask: to read this repository, and to commit to it. Nothing about the account or its other repositories. */
    boolean allowed(String method, String path) {
        String home = "/repos/"+repo;
        if (!path.startsWith(home)) return false;
        String rest = path.substring(home.length());
        for (String part : rest.split("[?]",2)[0].split("/"))
            if (part.replaceAll("(?i)%2e",".").matches("[.]{1,2}")) return false;
        if (!rest.matches("[!-~]*") || rest.contains("#") || rest.contains("\\")) return false;
        switch (method) {
            case "GET": return rest.isEmpty() || rest.matches("/(commits|contents|git)([/?].*)?");
            case "POST": return rest.matches("/git/(trees|commits|blobs)");
            case "PATCH": return rest.matches("/git/refs/heads/[^?]+");
            case "PUT": return rest.matches("/contents/[^?]+");
            default: return false;
        }
    }

    private static final java.util.regex.Pattern FILE = java.util.regex.Pattern.compile(
        "(inbox|tasks|projects|notes|admin|journal|watches|handoff|briefs|archive)/((?![.])[^/\\\\\\x00]+/)*(?![.])[^/\\\\\\x00]+[.]md|knowledge/refused[.]json");

    /** What the pages may change: tasks, notes and messages (app/shared/paths.ts). Never the rules, the skills or the settings of an assistant. */
    static boolean writable(String path) { return FILE.matcher(path).matches(); }

    /** A new photo, and the file that keeps photos out of the archive (app/shared/paths.ts). */
    static boolean photo(String path) { return path.matches("attachments/\\d{4}/\\d{8}-\\d{6}-[a-z0-9]{4}[.]jpg"); }
    static boolean photoRule(String path, String content) { return path.equals("attachments/.gitattributes") && content.equals("* export-ignore\n"); }

    Answer send(String method, String path, String accept, String body) throws IOException {
        if (!allowed(method,path)) throw new SecurityException("Not a request for this vault");
        HttpURLConnection conn = open(new URL(api+path));
        conn.setRequestMethod(method);
        conn.setRequestProperty("Authorization","Bearer "+key);
        conn.setRequestProperty("X-GitHub-Api-Version","2022-11-28");
        conn.setRequestProperty("Accept",accept);
        if (body!=null) {
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type","application/json");
            byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            conn.setFixedLengthStreamingMode(bytes.length);
            try (OutputStream out = conn.getOutputStream()) { out.write(bytes); }
        }
        return answer(conn);
    }

    /** The files of a commit, as GitHub packs them. */
    Answer archive(String sha) throws IOException {
        if (!sha.matches("[0-9a-f]{40}")) throw new SecurityException("Not a commit");
        return follow("/repos/"+repo+"/tarball/"+sha,"application/vnd.github+json","codeload.github.com");
    }

    /** The latest release of hyvault. */
    Answer release() throws IOException {
        return follow("/repos/"+repo+"/releases/latest","application/vnd.github+json");
    }

    /** A file attached to it. */
    Answer asset(long id) throws IOException {
        return follow("/repos/"+repo+"/releases/assets/"+id,"application/octet-stream","release-assets.githubusercontent.com","objects.githubusercontent.com");
    }

    /** Large files are kept elsewhere: go there once, without the key. */
    private Answer follow(String path, String accept, String... hosts) throws IOException {
        HttpURLConnection conn = open(new URL(api+path));
        if (key!=null) conn.setRequestProperty("Authorization","Bearer "+key);
        conn.setRequestProperty("X-GitHub-Api-Version","2022-11-28");
        conn.setRequestProperty("Accept",accept);
        int status = conn.getResponseCode();
        if (status!=301 && status!=302 && status!=307) return answer(conn);
        String location = conn.getHeaderField("Location");
        conn.disconnect();
        URL to = new URL(new URL(api+path),location==null ? "" : location);
        boolean known = "https".equals(to.getProtocol()) && Arrays.asList(hosts).contains(to.getHost()) && to.getPort()==-1;
        // A server used for tests keeps everything at one address.
        boolean test = !api.equals(API) && to.getAuthority().equals(new URL(api).getAuthority());
        if (to.getUserInfo()!=null || !known && !test) throw new IOException("Unexpected address for a file");
        return answer(open(to));
    }

    private static HttpURLConnection open(URL url) throws IOException {
        HttpURLConnection conn = (HttpURLConnection)url.openConnection();
        conn.setInstanceFollowRedirects(false);
        conn.setUseCaches(false);
        conn.setConnectTimeout(12000);
        conn.setReadTimeout(30000);
        conn.setRequestProperty("User-Agent","hyvault-app");
        return conn;
    }

    private static Answer answer(HttpURLConnection conn) throws IOException {
        int status = conn.getResponseCode();
        return new Answer(status,conn.getContentType(),status>=400 ? conn.getErrorStream() : conn.getInputStream(),conn);
    }
}
