package org.hyvault.today;

import android.app.Activity;
import android.content.*;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.*;
import android.webkit.*;
import android.widget.FrameLayout;
import android.widget.Toast;
import java.util.Set;

/** The whole vault in the app: the pages of the dashboard, talking to GitHub without anything in between. */
public class Vault extends Activity {
    private static final Set<String> OUTSIDE = Set.of("https","http","mailto","tel","zotero");
    private FrameLayout frame;
    private WebView web;
    private String opened = "";

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        frame = new FrameLayout(this);
        frame.setOnApplyWindowInsetsListener((v,insets) -> {
            android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime() | WindowInsets.Type.displayCutout());
            v.setPadding(bars.left,bars.top,bars.right,bars.bottom);
            return WindowInsets.CONSUMED;
        });
        setContentView(frame);
        colour(getPreferences(0).getInt("colour",0xFF100E12));
        load(page(getIntent()));
    }

    /** The page asked for by the widget or the search, such as `#/today`. */
    private static String page(Intent intent) {
        Uri data = intent.getData();
        return data==null ? "" : "#"+data.getEncodedSchemeSpecificPart();
    }

    private void load(String page) {
        SharedPreferences p = Today.prefs(this);
        String host = p.getString("host",""), sealed = p.getString("sealed","");
        if (!Home.alone(host) || sealed.isEmpty()) {
            startActivity(new Intent(this,Setup.class));
            finish();
            return;
        }
        if (web!=null) { frame.removeAllViews(); web.destroy(); web = null; }
        try {
            Pages pages = new Pages(this,host,sealed) {
                @JavascriptInterface @Override public void colour(String value) {
                    if (value.matches("#[0-9a-fA-F]{6}")) runOnUiThread(() -> Vault.this.colour(Color.parseColor(value)));
                }

                @JavascriptInterface @Override public void settings() {
                    runOnUiThread(() -> startActivity(new Intent(Vault.this,Setup.class)));
                }

                @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    outside(request.getUrl());
                    return true;
                }

                @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                    if (view==web) load("");
                    return true;
                }
            };
            web = new WebView(this);
            web.setBackgroundColor(Color.TRANSPARENT);
            frame.addView(web,new FrameLayout.LayoutParams(-1,-1));
            opened = host+sealed;
            pages.open(web,"index.html"+page);
        } catch (Exception unreadable) { // the phone's keys were reset
            Toast.makeText(this,"The key could not be read. Connect again.",Toast.LENGTH_LONG).show();
            startActivity(new Intent(this,Setup.class));
            finish();
        }
    }

    private void outside(Uri url) {
        if (url.getScheme()==null || !OUTSIDE.contains(url.getScheme())) return;
        try { startActivity(new Intent(Intent.ACTION_VIEW,url)); }
        catch (ActivityNotFoundException none) { Toast.makeText(this,"No app opens this link.",Toast.LENGTH_SHORT).show(); }
    }

    private void colour(int page) {
        getPreferences(0).edit().putInt("colour",page).apply();
        frame.setBackgroundColor(page);
        int light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
        WindowInsetsController bars = getWindow().getInsetsController();
        if (bars!=null) bars.setSystemBarsAppearance(Color.luminance(page)>.5f ? light : 0,light);
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String page = page(intent);
        if (web!=null && !page.isEmpty()) web.evaluateJavascript("location.hash="+org.json.JSONObject.quote(page),null);
    }

    @Override protected void onResume() {
        super.onResume();
        SharedPreferences p = Today.prefs(this);
        // Connected again, or elsewhere, in the settings.
        if (isFinishing()) return;
        if (!opened.equals(p.getString("host","")+p.getString("sealed",""))) load("");
        else if (web!=null) web.onResume();
    }

    @Override protected void onPause() {
        if (web!=null) web.onPause();
        super.onPause();
    }

    @Override protected void onDestroy() {
        if (web!=null) { frame.removeAllViews(); web.destroy(); }
        web = null;
        super.onDestroy();
    }

    /** Close what is open on the page, then go back through the pages, then leave. */
    @Override public void onBackPressed() {
        if (web==null) { super.onBackPressed(); return; }
        web.evaluateJavascript("globalThis.hyvaultBack ? hyvaultBack() : false",closed -> {
            if ("true".equals(closed) || web==null) return;
            if (web.canGoBack()) web.goBack(); else moveTaskToBack(true);
        });
    }
}
