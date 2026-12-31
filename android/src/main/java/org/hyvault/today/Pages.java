package org.hyvault.today;

import android.content.Context;
import android.net.Uri;
import android.webkit.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import org.json.*;

/**
 * The pages kept in the app (app/src/alone/, `npm run app`) and what they may ask of it. They reach nothing else:
 * every request is answered here, from the app's files or from the vault's repository, and they never see the key.
 */
class Pages extends WebViewClient {
    /** An address that Google keeps for this use: nothing is served there. */
    static final String HOME = "https://appassets.androidplatform.net/";
    private static final Map<String,String> TYPES = Map.of("html","text/html","js","text/javascript","css","text/css",
        "svg","image/svg+xml","png","image/png","woff2","font/woff2");
    private static final String POLICY = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; "
        +"img-src 'self' data: blob:; connect-src 'self'; worker-src 'self' blob:; base-uri 'none'; form-action 'none'";

    final Context app;
    final String host, sealed;
    private final GitHub github;
    private final Map<String,String[]> held = new ConcurrentHashMap<>();
    private final AtomicInteger last = new AtomicInteger();

    Pages(Context c, String host, String sealed) throws Exception {
        app = c.getApplicationContext();
        this.host = host;
        this.sealed = sealed;
        github = Home.github(host,sealed);
    }

    /** Set up a web view for these pages. */
    void open(WebView web, String page) {
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setGeolocationEnabled(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setWebViewClient(this);
        web.addJavascriptInterface(this,"hyvault");
        web.loadUrl(HOME+page);
    }

    // ---------------------------------------------------------------- what the pages can call (app/src/alone/shell.ts)

    @JavascriptInterface public String about() {
        try {
            return new JSONObject().put("repo",Home.repo(host)).put("ref",Today.prefs(app).getString("ref","main"))
                .put("sha",Today.prefs(app).getString("copy","")).toString();
        } catch (JSONException impossible) { return "{}"; }
    }

    @JavascriptInterface public String hold(String method, String path, String body) {
        String id = String.valueOf(last.incrementAndGet());
        held.put(id,new String[]{method,path,body});
        return id;
    }

    @JavascriptInterface public void changed() { app.getMainExecutor().execute(() -> Refresh.schedule(app,false)); }
    @JavascriptInterface public void colour(String value) {}
    @JavascriptInterface public void settings() {}
    @JavascriptInterface public void ready() {}
    @JavascriptInterface public void answer(int id, int status, String text) {}

    // ---------------------------------------------------------------- answers

    @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        Uri url = request.getUrl();
        if (!url.toString().startsWith(HOME)) return empty(403,Map.of());
        String path = url.getEncodedPath();
        try {
            if (path.startsWith("/github/")) return github(url,request);
            return file(path.equals("/") ? "index.html" : path.substring(1));
        } catch (SecurityException refused) {
            return empty(403,Map.of());
        } catch (IOException offline) {
            return empty(503,Map.of("X-Offline","1"));
        }
    }

    private WebResourceResponse github(Uri url, WebResourceRequest request) throws IOException {
        String path = url.getEncodedPath().substring("/github".length()), method = "GET", body = null;
        if (url.getEncodedQuery()!=null) path += "?"+url.getEncodedQuery();
        if (path.startsWith("/held/")) {
            String[] kept = held.remove(path.substring("/held/".length()));
            if (kept==null) throw new SecurityException();
            method = kept[0];
            path = kept[1];
            body = kept[2];
        }
        String archive = "/repos/"+Home.repo(host)+"/tarball/";
        if (method.equals("GET") && path.startsWith(archive))
            return new WebResourceResponse("application/gzip",null,200,"OK",Map.of("Cache-Control","no-store"),
                Copy.archive(app,host,sealed,github,path.substring(archive.length())));
        String accept = request.getRequestHeaders().getOrDefault("Accept","*/*");
        GitHub.Answer answer = github.send(method,path,accept,body);
        // A web view takes no redirect here. One would mean that the repository was renamed.
        int status = answer.status>=300 && answer.status<400 ? 404 : answer.status;
        return new WebResourceResponse(answer.type.split(";")[0],"utf-8",status,"Answer",Map.of("Cache-Control","no-store"),answer.body);
    }

    private WebResourceResponse file(String path) {
        String type = TYPES.get(path.substring(path.lastIndexOf('.')+1));
        try {
            if (type==null) throw new IOException();
            return new WebResourceResponse(type,"utf-8",200,"OK",Map.of("Content-Security-Policy",POLICY,"X-Content-Type-Options","nosniff"),
                app.getAssets().open(path));
        } catch (IOException missing) { return empty(404,Map.of()); }
    }

    private static WebResourceResponse empty(int status, Map<String,String> headers) {
        return new WebResourceResponse("text/plain","utf-8",status,"Answer",headers,new ByteArrayInputStream(new byte[0]));
    }

    @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) { return true; }
}
