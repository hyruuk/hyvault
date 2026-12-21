package org.hyvault.today;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import java.util.Set;

// Collection templates must be mutable. Always rebuild the destination with
// the paired host and a known local route, never a URL from a fill-in intent.
public class OpenView extends Activity {
    static final Set<String> VIEWS = Set.of("zen","week","graph","garden","orbits",
            "heatmap","universe","tree","tide","idea");

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        String host = Today.prefs(this).getString("host","");
        String view = getIntent().getStringExtra("view");
        String suffix = view != null && VIEWS.contains(view) ? "/" + view : "";
        if (!host.isEmpty()) startActivity(new Intent(Intent.ACTION_VIEW,
                Uri.parse("https://" + host + "/#/today" + suffix)));
        finish();
    }
}
