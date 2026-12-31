package org.hyvault.today;

import android.content.SharedPreferences;
import java.util.*;
import org.json.*;

/**
 * The settings of this phone's widget. They stay on the phone: the server
 * learns only what changes the text it sends (shared/phone.ts). On the first
 * sync they start from what was once chosen on the dashboard.
 */
final class Choices {
    /** Pictures, in the order of the dashboard (shared/widget.ts). */
    static final Map<String,String> PICTURES = new LinkedHashMap<>();
    static {
        String[] all = {"zen","Zen horizon","garden","Zen garden","tree","Knowledge growth","graph","Nodes graph",
            "universe","Knowledge universe","orbits","Project orbits","week","Week comparison","heatmap","Activity heatmap",
            "tide","Workload tide","idea","Idea resurfacing"};
        for (int i=0;i<all.length;i+=2) PICTURES.put(all[i],all[i+1]);
    }
    static final int MOST_HIDDEN = 50, MOST_TASKS = 10;

    boolean light, compact, heading=true, notes=true, names=true;
    int limit=3, minutes;
    /** Never empty. */
    final Set<String> pictures = new LinkedHashSet<>(PICTURES.keySet());
    /** Reference to title, for the tasks kept off this phone. */
    final Map<String,String> hidden = new LinkedHashMap<>();
    /** False until the first sync or the first change. */
    boolean chosen;

    static Choices of(SharedPreferences p) {
        Choices c = new Choices();
        try {
            JSONObject saved = new JSONObject(p.getString("choices",""));
            c.read(saved);
            JSONObject hidden = saved.optJSONObject("hidden");
            for (Iterator<String> refs = hidden==null ? Collections.emptyIterator() : hidden.keys(); refs.hasNext();) {
                String ref = refs.next();
                c.hidden.put(ref,hidden.optString(ref));
            }
            c.chosen = true;
        } catch (JSONException none) { /* what a new phone starts with */ }
        return c;
    }

    private void read(JSONObject from) {
        light = "light".equals(from.optString("theme"));
        compact = from.optBoolean("compact");
        heading = from.optBoolean("heading",true);
        notes = from.optBoolean("notes",true);
        names = from.optBoolean("names",true);
        limit = Math.max(1,Math.min(MOST_TASKS,from.optInt("limit",3)));
        minutes = Math.max(0,Math.min(1440,from.optInt("minutes")));
        JSONArray views = from.optJSONArray("views");
        Set<String> known = new LinkedHashSet<>();
        for (int i=0; views!=null && i<views.length(); i++)
            if (PICTURES.containsKey(views.optString(i))) known.add(views.optString(i));
        if (!known.isEmpty()) pictures.retainAll(known);
    }

    void save(SharedPreferences p) {
        try {
            p.edit().putString("choices",new JSONObject().put("theme",light ? "light" : "dark").put("compact",compact)
                .put("heading",heading).put("notes",notes).put("names",names).put("limit",limit).put("minutes",minutes)
                .put("views",new JSONArray(pictures)).put("hidden",new JSONObject(hidden)).toString()).apply();
            chosen = true;
        } catch (JSONException impossible) { /* only plain values */ }
    }

    /** The first answer of a server that knows this version holds the settings once chosen there. */
    static void adopt(SharedPreferences p, JSONObject settings) {
        Choices c = of(p);
        JSONObject first = settings.optJSONObject("first");
        if (c.chosen || first==null) return;
        c.read(first);
        c.save(p);
    }

    /** What the server needs. An older server ignores all of it. */
    static String query(SharedPreferences p) {
        Choices c = of(p);
        if (!c.chosen) return "&own=1";
        return "&own=1&limit="+c.limit+"&notes="+(c.notes ? 1 : 0)+"&names="+(c.names ? 1 : 0)+"&hide="+String.join(",",c.hidden.keySet());
    }

    /** The feed as this phone wants to show it. */
    static JSONObject apply(SharedPreferences p, JSONObject settings) throws JSONException {
        Choices c = of(p);
        settings.put("light",c.chosen ? c.light : "paper".equals(settings.optString("theme")));
        if (!c.chosen) return settings;
        settings.put("layout",c.compact ? "compact" : "comfortable").put("showHeader",c.heading).put("minutes",c.minutes);
        JSONArray all = settings.optJSONArray("gallery");
        if (all==null) return settings;
        Map<String,JSONObject> sent = new HashMap<>();
        for (int i=0;i<all.length();i++) {
            JSONObject view = all.optJSONObject(i);
            if (view!=null) sent.put(view.optString("id"),view);
        }
        JSONArray kept = new JSONArray();
        for (String id : c.pictures) if (sent.containsKey(id)) kept.put(sent.get(id));
        return settings.put("gallery",kept.length()==0 ? all : kept);
    }
}
