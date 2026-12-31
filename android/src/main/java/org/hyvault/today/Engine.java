package org.hyvault.today;

import android.content.*;
import android.os.*;
import android.webkit.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import org.json.JSONObject;

/**
 * Prepares the widget on the phone, as a dashboard does online: the same code (app/src/alone/feed.ts), in a page that
 * is never shown. Ask from a background thread. The page is closed when nothing was asked for a while.
 */
final class Engine {
    private static final long IDLE = 20_000;
    private static final Handler main = new Handler(Looper.getMainLooper());
    private static final Map<Integer,CompletableFuture<Answer>> waiting = new ConcurrentHashMap<>();
    private static final AtomicInteger last = new AtomicInteger();
    /** Only on the main thread. */
    private static final List<String> queue = new ArrayList<>();
    private static WebView web;
    private static String opened = "";
    private static boolean ready;
    private static final Runnable rest = Engine::rest;

    static final class Answer {
        final int status;
        final String text;
        Answer(int status, String text) { this.status = status; this.text = text; }
    }

    static Answer ask(Context c, String host, String sealed, String query, String body, int newest, long most) throws Exception {
        int id = last.incrementAndGet();
        CompletableFuture<Answer> answer = new CompletableFuture<>();
        waiting.put(id,answer);
        String script = "hyvaultAsk("+id+","+JSONObject.quote(query)+","+(body==null ? "null" : JSONObject.quote(body))+","+newest+")";
        main.post(() -> run(c.getApplicationContext(),host,sealed,id,script));
        try { return answer.get(most,TimeUnit.MILLISECONDS); }
        catch (TimeoutException stuck) { main.post(Engine::close); throw stuck; }
        finally {
            waiting.remove(id);
            main.post(() -> { main.removeCallbacks(rest); main.postDelayed(rest,IDLE); });
        }
    }

    private static void run(Context c, String host, String sealed, int id, String script) {
        main.removeCallbacks(rest);
        if (web!=null && !opened.equals(host+sealed)) close(id);
        if (web!=null && ready) { web.evaluateJavascript(script,null); return; }
        queue.add(script);
        if (web!=null) return;
        try {
            Pages pages = new Pages(c,host,sealed) {
                @JavascriptInterface @Override public void ready() {
                    main.post(() -> {
                        if (web==null) return;
                        ready = true;
                        for (String each : queue) web.evaluateJavascript(each,null);
                        queue.clear();
                    });
                }

                @JavascriptInterface @Override public void answer(int id, int status, String text) {
                    CompletableFuture<Answer> asked = waiting.get(id);
                    if (asked!=null) asked.complete(new Answer(status,text));
                }

                @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                    close();
                    return true;
                }
            };
            web = new WebView(c);
            opened = host+sealed;
            pages.open(web,"src/alone/feed.html");
        } catch (Exception unavailable) { // the web view is being updated, or the key is gone
            close();
        }
    }

    private static void rest() { if (waiting.isEmpty()) close(); }

    private static void close() { close(-1); }

    /** What was asked fails, except for one that is only starting. */
    private static void close(int starting) {
        if (web!=null) web.destroy();
        web = null;
        ready = false;
        opened = "";
        queue.clear();
        waiting.forEach((id,each) -> { if (id!=starting) each.completeExceptionally(new java.io.IOException("closed")); });
    }
}
