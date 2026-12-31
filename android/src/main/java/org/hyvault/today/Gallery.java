package org.hyvault.today;

import android.app.*;
import android.content.*;
import android.os.*;
import android.view.*;
import android.widget.*;
import java.util.*;
import org.json.*;

// Cache the current phone feed only in application-private storage. All
// navigation and publication runs on the main thread, including Live sync.
public class Gallery extends Activity {
    private static final String TICK="hyvault.tick", NEXT="hyvault.next", PREV="hyvault.previous";
    private static final Handler timer=new Handler(Looper.getMainLooper());
    private static Runnable pending;
    private static PendingIntent action(Context c,String name) {
        return PendingIntent.getBroadcast(c,8,new Intent(c,Today.class).setAction(name),PendingIntent.FLAG_IMMUTABLE);
    }
    static void controls(Context c,RemoteViews card,int count,int color) {
        for (int id:new int[]{R.id.previous,R.id.next}) {
            card.setTextColor(id,color);
            card.setViewVisibility(id,count>1 ? View.VISIBLE : View.GONE);
            card.setOnClickPendingIntent(id,action(c,id==R.id.next ? NEXT : PREV));
        }
        if (count>0) card.setOnClickPendingIntent(R.id.logo,PendingIntent.getActivity(c,9,
                new Intent(c,Gallery.class),PendingIntent.FLAG_IMMUTABLE));
    }
    private static void schedule(Context c,long due) {
        if (pending!=null) timer.removeCallbacks(pending);
        AlarmManager alarms=c.getSystemService(AlarmManager.class);
        PendingIntent tick=action(c,TICK);
        if (due==0) { alarms.cancel(tick); return; }
        // Keep time while Live is running. An inexact, non-waking alarm
        // covers process death without requiring exact alarm permission.
        Context app=c.getApplicationContext();
        pending=()->handle(app,TICK);
        timer.postDelayed(pending,Math.max(1,due-System.currentTimeMillis()));
        alarms.set(AlarmManager.RTC,due,tick);
    }
    static void clear(Context c) {
        schedule(c,0);
        Today.prefs(c).edit().remove("slides").remove("tasks").remove("cycle")
                .remove("due").remove("position").apply();
    }
    static void save(Context c,List<String> tasks,JSONObject settings) {
        SharedPreferences p=Today.prefs(c);
        JSONObject shown=chosen(p,settings);
        JSONArray slides=shown.optJSONArray("gallery");
        StringBuilder key=new StringBuilder().append(shown.optInt("minutes"));
        if (slides!=null) for(int i=0;i<slides.length();i++) {
            JSONObject view=slides.optJSONObject(i);
            if(view!=null) key.append('/').append(view.optString("id"));
        }
        SharedPreferences.Editor edit=p.edit();
        if (!key.toString().equals(p.getString("cycle",""))) edit.remove("position").remove("due");
        edit.putString("cycle",key.toString()).putString("slides",settings.toString())
                .putString("tasks",new JSONArray(tasks).toString()).apply();
        move(c,0);
    }
    /** A copy of the feed with the choices made on this phone. */
    private static JSONObject chosen(SharedPreferences p,JSONObject feed) {
        try { return Choices.apply(p,new JSONObject(feed.toString())); }
        catch(JSONException impossible) { return feed; }
    }
    /** After a change in the settings. A new set of pictures starts from its first. */
    static void changed(Context c,boolean pictures) {
        if (pictures) Today.prefs(c).edit().remove("position").remove("due").apply();
        redraw(c);
    }
    static boolean handle(Context c,String name) {
        if (!TICK.equals(name) && !NEXT.equals(name) && !PREV.equals(name)) return false;
        move(c,NEXT.equals(name) ? 1 : PREV.equals(name) ? -1 : 0);
        return true;
    }
    /** Draw the last feed again, without moving to another illustration. */
    static void redraw(Context c) { move(c,0); }
    private static void move(Context c,int step) {
        SharedPreferences p=Today.prefs(c);
        if (!p.contains("slides") || !p.contains("sealed")) return;
        try {
            JSONObject settings=chosen(p,new JSONObject(p.getString("slides","")));
            JSONArray slides=settings.optJSONArray("gallery");
            int count=slides==null ? 0 : slides.length();
            List<String> rows=new ArrayList<>();
            JSONArray tasks=new JSONArray(p.getString("tasks","[]"));
            for(int i=0;i<tasks.length();i++) rows.add(tasks.getString(i));
            Cycle cycle=new Cycle(count,settings.optInt("minutes"),p.getInt("position",0),
                    p.getLong("due",0),System.currentTimeMillis(),step);
            p.edit().putInt("position",cycle.index).putLong("due",cycle.due).apply();
            schedule(c,cycle.due);
            Today.render(c,rows,rows.isEmpty() ? "Nothing picked" : "",settings);
        } catch(JSONException invalid) { Today.show(c,List.of(),"Refresh to reload"); }
    }

    private ImageView image;
    private TextView title;
    private GestureDetector gestures;
    private void display() {
        SharedPreferences p=Today.prefs(this);
        try {
            JSONObject data=chosen(p,new JSONObject(p.getString("slides","")));
            JSONObject scene=data.getJSONArray("gallery").getJSONObject(p.getInt("position",0));
            Look look=Look.of(data.optBoolean("light"));
            image.setBackgroundColor(look.page);
            title.setBackgroundColor(look.surface);
            title.setTextColor(look.muted);
            image.setImageBitmap(Drawing.render(scene,look.light,1080));
            title.setText(scene.optString("label")+"\n‹   Swipe to change   ›     ·     Tap to close");
        } catch(JSONException invalid) { finish(); }
    }
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        LinearLayout box=new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        int width=(int)(getResources().getDisplayMetrics().widthPixels*.86);
        image=new ImageView(this);
        box.addView(image,width,width*3/10);
        title=new TextView(this);
        title.setGravity(Gravity.CENTER);
        title.setPadding(12,24,12,24);
        box.addView(title);
        setContentView(box);
        display();
        gestures=new GestureDetector(this,new GestureDetector.SimpleOnGestureListener(){
            @Override public boolean onDown(MotionEvent e){return true;}
            @Override public boolean onSingleTapUp(MotionEvent e){finish();return true;}
        });
    }
    private float startX,startY;
    @Override public boolean onTouchEvent(MotionEvent event) {
        if (event.getActionMasked()==MotionEvent.ACTION_DOWN) {
            startX=event.getX(); startY=event.getY();
        }
        if (event.getActionMasked()==MotionEvent.ACTION_UP) {
            float dx=event.getX()-startX;
            if (Math.abs(dx)>40*getResources().getDisplayMetrics().density && Math.abs(dx)>Math.abs(event.getY()-startY)) {
                move(this,dx<0 ? 1 : -1);
                display();
                return true;
            }
        }
        return gestures.onTouchEvent(event) || super.onTouchEvent(event);
    }
}
