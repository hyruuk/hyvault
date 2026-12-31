package org.hyvault.today;

import android.graphics.Color;

/** The two themes of the dashboard (app/src/styles.css), for the widget and its settings. */
enum Look {
    DARK(false,"#100E12","#19161C","#302B33","#FAF5F8","#B6ABB6","#E1BDC9","#21171E","#34262F",R.drawable.card),
    LIGHT(true,"#F8F3EB","#FFFCF7","#E6DBD3","#282128","#645862","#854052","#FFFAF7","#F3DFE0",R.drawable.paper);

    final boolean light;
    final int page, surface, line, ink, muted, accent, onAccent, soft, card;

    Look(boolean light, String page, String surface, String line, String ink, String muted, String accent, String onAccent, String soft, int card) {
        this.light=light;
        this.page=Color.parseColor(page);
        this.surface=Color.parseColor(surface);
        this.line=Color.parseColor(line);
        this.ink=Color.parseColor(ink);
        this.muted=Color.parseColor(muted);
        this.accent=Color.parseColor(accent);
        this.onAccent=Color.parseColor(onAccent);
        this.soft=Color.parseColor(soft);
        this.card=card;
    }

    static Look of(boolean light) { return light ? LIGHT : DARK; }
}
