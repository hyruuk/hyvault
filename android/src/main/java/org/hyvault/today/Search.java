package org.hyvault.today;

import android.app.Activity;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.text.*;
import android.text.style.ForegroundColorSpan;
import android.util.TypedValue;
import android.view.*;
import android.view.inputmethod.EditorInfo;
import android.widget.*;
import java.util.*;
import java.util.concurrent.*;

/**
 * A field with the keyboard open, over the home screen, and what it finds below, as it is typed. The keyboard's
 * search key goes on with the dashboard, the only place to search when the vault is not copied to this phone.
 */
public class Search extends Activity {
    private static final int MOST = 40, RECENT = 12;
    private final ExecutorService worker = Executors.newSingleThreadExecutor(), network = Executors.newSingleThreadExecutor();
    private final Rows rows = new Rows();
    private Look look;
    private EditText field;
    private TextView state;
    private ListView list;
    /** The last search asked for: an older one that ends later is dropped. */
    private int asked;

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        look = Look.of(Choices.of(Today.prefs(this)).light);
        LinearLayout page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);

        field = new EditText(this);
        field.setHint("Search the vault");
        field.setSingleLine(true);
        field.setInputType(InputType.TYPE_CLASS_TEXT);
        field.setImeOptions(EditorInfo.IME_ACTION_SEARCH);
        field.setTextSize(17);
        field.setTextColor(look.ink);
        field.setHintTextColor(look.muted);
        field.setBackground(box(26));
        field.setPadding(dp(18),dp(14),dp(20),dp(14));
        field.setCompoundDrawablesRelativeWithIntrinsicBounds(R.drawable.search,0,0,0);
        field.setCompoundDrawableTintList(ColorStateList.valueOf(look.accent));
        field.setCompoundDrawablePadding(dp(12));
        field.setOnEditorActionListener((v,action,key) -> {
            if (key==null || key.getAction()==KeyEvent.ACTION_DOWN) dashboard(field.getText().toString().trim());
            return true;
        });
        field.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int a, int b, int c) {}
            @Override public void onTextChanged(CharSequence s, int a, int b, int c) {}
            @Override public void afterTextChanged(Editable s) { find(); }
        });
        page.addView(field,new LinearLayout.LayoutParams(-1,-2));

        LinearLayout below = new LinearLayout(this);
        below.setOrientation(LinearLayout.VERTICAL);
        below.setBackground(box(20));
        below.setClipToOutline(true);
        state = text(13,look.muted);
        state.setPadding(dp(18),dp(14),dp(18),dp(10));
        state.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        below.addView(state);
        // Room for the keyboard on most phones: the list scrolls.
        int most = Math.round(getResources().getDisplayMetrics().heightPixels*.42f);
        list = new ListView(this) {
            @Override protected void onMeasure(int width, int height) {
                super.onMeasure(width,MeasureSpec.makeMeasureSpec(most,MeasureSpec.AT_MOST));
            }
        };
        list.setDivider(null);
        list.setSelector(new ColorDrawable(look.soft));
        list.setAdapter(rows);
        list.setOnItemClickListener((parent,view,at,id) -> open(rows.hits.get(at).doc.path));
        below.addView(list,new LinearLayout.LayoutParams(-1,-2));
        LinearLayout.LayoutParams gap = new LinearLayout.LayoutParams(-1,-2);
        gap.topMargin = dp(8);
        page.addView(below,gap);
        setContentView(page);

        Window window = getWindow();
        window.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
        WindowManager.LayoutParams at = window.getAttributes();
        at.width = getResources().getDisplayMetrics().widthPixels-dp(32);
        at.height = WindowManager.LayoutParams.WRAP_CONTENT;
        at.gravity = Gravity.TOP;
        at.y = dp(48);
        window.setAttributes(at);
        setFinishOnTouchOutside(true);
        field.requestFocus();

        state.setText("Opening your vault…");
        find();
        network.execute(() -> {
            try {
                Copy.Answer answer = Copy.update(this);
                runOnUiThread(() -> {
                    if (answer==Copy.Answer.OFF) nothing("Press the search key to look on your dashboard.");
                    else if (answer==Copy.Answer.NEW) find();
                });
            } catch (Exception unreachable) {
                runOnUiThread(() -> { if (!Today.prefs(this).contains("copy")) nothing("Your dashboard did not answer."); });
            }
        });
    }

    @Override protected void onDestroy() {
        worker.shutdownNow();
        network.shutdown();
        super.onDestroy();
    }

    private void nothing(String why) {
        asked++;
        rows.show(List.of(),false);
        state.setText(why);
    }

    /** Search what is on the phone for what is typed now. */
    private void find() {
        if (isDestroyed()) return;
        String words = field.getText().toString();
        int turn = ++asked;
        worker.execute(() -> {
            Finder vault = Copy.saved(this);
            if (vault==null) return; // on its way
            boolean typed = !Finder.terms(words).isEmpty();
            List<Finder.Hit> hits = typed ? vault.search(words) : vault.recent(RECENT);
            int exact = 0;
            for (Finder.Hit hit : hits) if (!hit.close) exact++;
            String said = !typed ? "Recent" : hits.isEmpty() ? "Nothing found" : exact==0 ? "No exact match. Close matches:"
                : exact==1 ? "1 result" : exact+" results";
            List<Finder.Hit> shown = new ArrayList<>(hits.subList(0,Math.min(MOST,hits.size())));
            boolean mixed = exact>0;
            for (Finder.Hit hit : shown) hit.excerpt(); // not while scrolling
            runOnUiThread(() -> {
                if (turn!=asked || isDestroyed()) return;
                state.setText(said);
                rows.show(shown,mixed);
                list.setSelection(0);
            });
        });
    }

    private void open(String path) { go("today/open?path="+Uri.encode(path)); }

    private void dashboard(String words) { go("search"+(words.isEmpty() ? "" : "?q="+Uri.encode(words))); }

    private void go(String page) {
        String host = Today.prefs(this).getString("host","");
        if (host.isEmpty() || isFinishing()) return;
        startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse("https://"+host+"/#/"+page)));
        finish();
    }

    // ---------------------------------------------------------------- pieces

    private final class Rows extends BaseAdapter {
        List<Finder.Hit> hits = List.of();
        private boolean mixed;

        void show(List<Finder.Hit> hits, boolean mixed) {
            this.hits = hits;
            this.mixed = mixed;
            notifyDataSetChanged();
        }

        @Override public int getCount() { return hits.size(); }
        @Override public Object getItem(int at) { return hits.get(at); }
        @Override public long getItemId(int at) { return at; }

        @Override public View getView(int at, View old, ViewGroup parent) {
            LinearLayout row = (LinearLayout)old;
            if (row==null) {
                row = new LinearLayout(Search.this);
                row.setOrientation(LinearLayout.VERTICAL);
                row.setPadding(dp(18),dp(9),dp(18),dp(9));
                TextView heading = text(13,look.muted), title = text(16,look.ink), about = text(13,look.muted);
                heading.setPadding(0,dp(6),0,dp(12));
                title.setMaxLines(2);
                about.setMaxLines(2);
                title.setEllipsize(TextUtils.TruncateAt.END);
                about.setEllipsize(TextUtils.TruncateAt.END);
                row.addView(heading);
                row.addView(title);
                row.addView(about);
            }
            Finder.Hit hit = hits.get(at);
            boolean first = mixed && hit.close && (at==0 || !hits.get(at-1).close);
            TextView heading = (TextView)row.getChildAt(0);
            heading.setText("Close matches");
            heading.setVisibility(first ? View.VISIBLE : View.GONE);
            ((TextView)row.getChildAt(1)).setText(hit.doc.title);
            SpannableStringBuilder about = new SpannableStringBuilder(hit.doc.kind);
            Finder.Excerpt excerpt = hit.excerpt();
            if (excerpt!=null) {
                int from = about.append("  ·  ").length();
                about.append(excerpt.text);
                about.setSpan(new ForegroundColorSpan(look.accent),from+excerpt.start,from+excerpt.end,0);
            }
            ((TextView)row.getChildAt(2)).setText(about);
            return row;
        }
    }

    private TextView text(int size, int color) {
        TextView view = new TextView(this);
        view.setTextSize(TypedValue.COMPLEX_UNIT_SP,size);
        view.setTextColor(color);
        return view;
    }

    private GradientDrawable box(int radius) {
        GradientDrawable box = new GradientDrawable();
        box.setColor(look.surface);
        box.setStroke(dp(1),look.line);
        box.setCornerRadius(dp(radius));
        return box;
    }

    private int dp(int value) { return Math.round(value*getResources().getDisplayMetrics().density); }
}
