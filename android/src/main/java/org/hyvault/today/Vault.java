package org.hyvault.today;

import android.app.Activity;
import android.app.AlertDialog;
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
    private long crashed;
    private boolean shown, ready;
    /** The page that waits for a photo. */
    private ValueCallback<Uri[]> photo;

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        // As Android 15 does by itself: the page's own colour goes under the bars.
        getWindow().setDecorFitsSystemWindows(false);
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
        setRecentsScreenshotEnabled(false);
        frame = new FrameLayout(this);
        frame.setOnApplyWindowInsetsListener((v,insets) -> {
            android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime() | WindowInsets.Type.displayCutout());
            v.setPadding(bars.left,bars.top,bars.right,bars.bottom);
            return WindowInsets.CONSUMED;
        });
        setContentView(frame);
        colour(getPreferences(0).getInt("colour",0xFF100E12));
        String at = saved==null ? null : saved.getString("page");
        load(at==null ? page(getIntent()) : at);
    }

    /** The page asked for by the widget or the search, such as `#/today`. */
    private static String page(Intent intent) {
        Uri data = intent.getData();
        return data==null ? "" : "#"+data.getEncodedSchemeSpecificPart();
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        String at = web==null || web.getUrl()==null ? null : Uri.parse(web.getUrl()).getEncodedFragment();
        if (at!=null) state.putString("page","#"+at);
    }

    private void load(String page) {
        SharedPreferences p = Today.prefs(this);
        String host = p.getString("host",""), sealed = p.getString("sealed","");
        if (sealed.isEmpty()) {
            startActivity(new Intent(this,Setup.class));
            finish();
            return;
        }
        if (web!=null) { frame.removeAllViews(); web.destroy(); web = null; }
        photo = null;
        try {
            Pages pages = new Pages(this,host,sealed) {
                @JavascriptInterface @Override public void colour(String value) {
                    if (value.matches("#[0-9a-fA-F]{6}")) runOnUiThread(() -> Vault.this.colour(Color.parseColor(value)));
                }

                @JavascriptInterface @Override public void settings() {
                    runOnUiThread(() -> startActivity(new Intent(Vault.this,Setup.class)));
                }

                @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    if (request.hasGesture()) outside(request.getUrl());
                    return true;
                }

                @Override public void onPageFinished(WebView view, String url) { if (view==web) ready = true; }

                @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                    if (view!=web) return true;
                    long now = android.os.SystemClock.elapsedRealtime();
                    boolean again = crashed>0 && now-crashed<60_000;
                    crashed = now;
                    frame.removeAllViews();
                    web.destroy();
                    web = null;
                    opened = "";
                    if (again) {
                        Toast.makeText(Vault.this,"The pages stopped twice. Android System WebView may need an update.",Toast.LENGTH_LONG).show();
                        finish();
                    } else if (shown) load(""); // otherwise when the app is opened again
                    return true;
                }
            };
            web = new WebView(this);
            web.setBackgroundColor(Color.TRANSPARENT);
            web.setWebChromeClient(new WebChromeClient() {
                @Override public boolean onJsConfirm(WebView view, String url, String question, JsResult answer) { ask(question,answer); return true; }

                @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> to, FileChooserParams asked) {
                    photo(null);
                    photo = to;
                    try { startActivityForResult(Photo.camera(Vault.this),1); }
                    catch (ActivityNotFoundException | SecurityException none) {
                        photo(null);
                        Toast.makeText(Vault.this,"No camera app opens on this phone.",Toast.LENGTH_LONG).show();
                    }
                    return true;
                }
            });
            frame.addView(web,new FrameLayout.LayoutParams(-1,-1));
            opened = host+sealed;
            ready = false;
            pages.open(web,"index.html"+page);
        } catch (Exception unreadable) { // the phone's keys were reset
            Toast.makeText(this,"The key could not be read. Connect again.",Toast.LENGTH_LONG).show();
            startActivity(new Intent(this,Setup.class));
            finish();
        }
    }

    private void photo(Uri[] taken) {
        ValueCallback<Uri[]> to = photo;
        photo = null;
        if (to!=null) to.onReceiveValue(taken);
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code,result,data);
        if (code!=1) return;
        boolean taken = result==RESULT_OK && Photo.taken(this);
        // Android may close the pages while the camera uses the memory of the phone.
        if (taken && photo==null) Toast.makeText(this,"The phone ran out of memory for this photo. Take it again.",Toast.LENGTH_LONG).show();
        photo(taken && photo!=null ? new Uri[]{Photo.uri(this)} : null);
        if (taken) new android.os.Handler(getMainLooper()).postDelayed(() -> Photo.clear(getApplicationContext()),120_000); // read by then
        else Photo.clear(this);
    }

    /** A question of the page, such as “Discard changes?”, without the address that a web view would put above it. */
    private void ask(String question, JsResult answer) {
        Look look = Look.of(Color.luminance(getPreferences(0).getInt("colour",0))>.5f);
        AlertDialog d = new AlertDialog.Builder(this,look.light ? android.R.style.Theme_DeviceDefault_Light_Dialog_Alert : android.R.style.Theme_DeviceDefault_Dialog_Alert)
            .setMessage(question).setPositiveButton("OK",(x,w) -> answer.confirm()).setNegativeButton("Cancel",(x,w) -> answer.cancel())
            .setOnCancelListener(x -> answer.cancel()).show();
        for (int which : new int[]{AlertDialog.BUTTON_POSITIVE,AlertDialog.BUTTON_NEGATIVE}) d.getButton(which).setTextColor(look.accent);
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
        if (page.isEmpty()) return;
        // Killed meanwhile, or still opening another page: open this one instead.
        if (web==null || !ready) load(page);
        else web.evaluateJavascript("location.hash="+org.json.JSONObject.quote(page),null);
    }

    @Override protected void onResume() {
        super.onResume();
        shown = true;
        SharedPreferences p = Today.prefs(this);
        // Connected again, or elsewhere, in the settings.
        if (isFinishing()) return;
        if (!opened.equals(p.getString("host","")+p.getString("sealed",""))) load("");
        else if (web!=null) web.onResume();
    }

    @Override protected void onPause() {
        if (web!=null) web.onPause();
        super.onPause();
        shown = false;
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
