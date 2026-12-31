package org.hyvault.today;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.SystemClock;
import android.widget.RemoteViews;
import android.widget.Toast;
import java.util.Set;

// A mutable collection template accepts only a local scene name and point, or
// the reference of a line or a mark. Never use a fill-in URL. The tap history contains no titles or labels.
public class OpenView extends Activity {
    private static final Set<String> VIEWS = Set.of("zen","week","graph","garden","orbits",
            "heatmap","universe","tree","tide","idea","sticky");
    private static long lastAt;
    private static String lastTarget;
    private static Toast hint;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        String host = Today.prefs(this).getString("host","");
        String view = getIntent().getStringExtra("view");
        String check = getIntent().getStringExtra("check"), ref = getIntent().getStringExtra("ref");
        if (Checks.isTask(check)) {
            Check.toggle(this,check,getIntent().getBooleanExtra(RemoteViews.EXTRA_CHECKED,true));
            finish();
            return;
        }
        // A line, or a mark of a picture, opens on one tap. Its name shows while the page loads.
        if (Checks.isRef(ref) && !host.isEmpty()) {
            if (hint!=null) hint.cancel();
            String name = getIntent().getStringExtra("label");
            if (name!=null && !name.isBlank()) {
                hint = Toast.makeText(getApplicationContext(),name,Toast.LENGTH_SHORT);
                hint.show();
            }
            startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse("https://" + host + "/#/today/open?id=" + ref)));
            finish();
            return;
        }
        boolean visual = view != null && VIEWS.contains(view);
        int point = getIntent().getIntExtra("point",-1);
        String suffix = visual ? "/" + view + (point>=0 && point<200 ? "?point=" + point : "") : "";
        String revision = getIntent().getStringExtra("r");
        if (suffix.contains("?point=") && revision!=null && revision.matches("[0-9a-f]{16}")) suffix += "&r="+revision;
        String target = visual ? suffix : "today/" + point;
        long now = SystemClock.elapsedRealtime();
        if (hint!=null) hint.cancel();
        if (!host.isEmpty() && target.equals(lastTarget) && now-lastAt<=550) {
            lastTarget = null;
            startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse("https://" + host + "/#/today" + suffix)));
        } else {
            lastAt = now;
            lastTarget = target;
            String label = getIntent().getStringExtra("label");
            if (label==null || label.isBlank()) label = "Double tap to open Today";
            hint = Toast.makeText(getApplicationContext(),label,Toast.LENGTH_SHORT);
            hint.show();
        }
        finish();
    }
}
