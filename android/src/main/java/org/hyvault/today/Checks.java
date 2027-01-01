package org.hyvault.today;

import java.util.*;
import org.json.*;

/**
 * The ticks waiting to be saved, or saved and still shown. A tick is kept by
 * reference, with the day it was made: the server ignores a second copy.
 */
final class Checks {
    /** For as long, a second tap takes it back. */
    static final long PAUSE = 4000;
    private static final long SHOWN = 120_000;
    private final JSONObject all;

    Checks(String stored) {
        JSONObject read;
        try { read = new JSONObject(stored); } catch (JSONException none) { read = new JSONObject(); }
        all = read;
    }

    static boolean isTask(String ref) { return ref != null && ref.matches("t[0-9a-f]{16}"); }
    /** A line to read, put away with its cross. */
    static boolean isLine(String ref) { return ref != null && ref.matches("l[0-9a-f]{16}"); }
    static boolean isRef(String ref) { return ref != null && ref.matches("[tn][0-9a-f]{16}"); }

    boolean has(String ref) { return all.has(ref); }

    /** A line that was put away leaves the widget before it is saved: there is nothing more to see. */
    boolean away(String ref, long now) {
        JSONObject tick = isLine(ref) ? all.optJSONObject(ref) : null;
        return tick != null && (tick.has("sent") || Math.abs(now-tick.optLong("at")) >= PAUSE);
    }

    /** False when it is too late to take a tick back. */
    boolean set(String ref, boolean on, String day, long now) throws JSONException {
        JSONObject tick = all.optJSONObject(ref);
        if (on) {
            if (tick == null) all.put(ref,new JSONObject().put("day",day).put("at",now));
            return true;
        }
        if (tick != null && tick.has("sent")) return false;
        all.remove(ref);
        return true;
    }

    /** Reference to day, for the ticks not saved yet. */
    Map<String,String> waiting() {
        Map<String,String> out = new LinkedHashMap<>();
        for (Iterator<String> refs = all.keys(); refs.hasNext();) {
            String ref = refs.next();
            JSONObject tick = all.optJSONObject(ref);
            if (tick != null && !tick.has("sent")) out.put(ref,tick.optString("day"));
        }
        return out;
    }

    /** `saved` is false when the server no longer knows the task: the circle goes back to empty. */
    void answered(String ref, boolean saved, long now) throws JSONException {
        JSONObject tick = all.optJSONObject(ref);
        if (tick == null) return;
        if (saved) tick.put("sent",now); else all.remove(ref);
    }

    /** After a refresh, a saved tick goes with its line. A slow answer may still list it for a moment. */
    void settle(Set<String> listed, long now) {
        for (Iterator<String> refs = all.keys(); refs.hasNext();) {
            String ref = refs.next();
            JSONObject tick = all.optJSONObject(ref);
            if (tick == null || tick.has("sent") && (!listed.contains(ref) || now-tick.optLong("sent") > SHOWN)) refs.remove();
        }
    }

    @Override public String toString() { return all.toString(); }
}
