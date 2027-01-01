package org.hyvault.today;

import android.app.job.*;
import android.content.*;
import android.os.*;
import android.widget.Toast;
import java.time.LocalDate;
import java.util.*;
import java.util.concurrent.*;
import org.json.*;

/**
 * A circle ticked on the widget shows at once and is saved a few seconds later,
 * so that a second tap takes it back. Without a network, the job waits.
 * Everything but the requests runs on the main thread.
 */
public class Check extends JobService {
    private static final int JOB = 3;
    private static final Handler timer = new Handler(Looper.getMainLooper());
    private static final ExecutorService worker = Executors.newSingleThreadExecutor();
    private Future<?> running;

    private static Checks read(SharedPreferences p) { return new Checks(p.getString("checks","")); }
    private static void write(SharedPreferences p, Checks checks) { p.edit().putString("checks",checks.toString()).apply(); }

    static Checks shown(Context c) { return read(Today.prefs(c)); }

    static void toggle(Context c, String ref, boolean on) {
        SharedPreferences p = Today.prefs(c);
        if (!p.contains("sealed")) return;
        Checks checks = read(p);
        try {
            if (!checks.set(ref,on,LocalDate.now().toString(),System.currentTimeMillis()))
                Toast.makeText(c.getApplicationContext(),"Already saved. Open the task to restore it.",Toast.LENGTH_SHORT).show();
        } catch (JSONException impossible) { return; }
        write(p,checks);
        // The delayed job covers a process stopped during the pause.
        Context app = c.getApplicationContext();
        timer.removeCallbacksAndMessages(null);
        if (checks.waiting().isEmpty()) app.getSystemService(JobScheduler.class).cancel(JOB);
        else {
            schedule(app,false);
            timer.postDelayed(() -> {
                if (shown(app).waiting().isEmpty()) return;
                schedule(app,true);
                Gallery.redraw(app);
            },Checks.PAUSE+100);
        }
        Gallery.redraw(c);
    }

    /** Send what waits without delay, when the owner asks for a refresh. */
    static void send(Context c) { if (!shown(c).waiting().isEmpty()) schedule(c.getApplicationContext(),true); }

    private static void schedule(Context c, boolean now) {
        JobInfo.Builder job = new JobInfo.Builder(JOB,new ComponentName(c,Check.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true)
                .setBackoffCriteria(30_000,JobInfo.BACKOFF_POLICY_EXPONENTIAL);
        if (now) job.setExpedited(true); else job.setMinimumLatency(3*Checks.PAUSE);
        JobScheduler jobs = c.getSystemService(JobScheduler.class);
        // Android limits how often a job may be urgent.
        if (jobs.schedule(job.build())==JobScheduler.RESULT_FAILURE && now) jobs.schedule(job.setExpedited(false).build());
    }

    static void settle(Context c, JSONObject settings) {
        SharedPreferences p = Today.prefs(c);
        if (!p.contains("checks")) return;
        Set<String> listed = new HashSet<>();
        add(listed,settings.optJSONArray("refs"));
        JSONObject note = settings.optJSONObject("sticky");
        JSONArray groups = note == null ? null : note.optJSONArray("groups");
        for (int i=0; groups != null && i<groups.length(); i++) {
            JSONObject group = groups.optJSONObject(i);
            if (group == null) continue;
            add(listed,group.optJSONArray("refs"));
            add(listed,group.optJSONArray("read"));
        }
        Checks checks = read(p);
        checks.settle(listed,System.currentTimeMillis());
        write(p,checks);
    }

    private static void add(Set<String> to, JSONArray refs) {
        for (int i=0; refs != null && i<refs.length(); i++) to.add(refs.optString(i));
    }

    @Override public boolean onStartJob(JobParameters params) {
        SharedPreferences p = Today.prefs(this);
        String host = p.getString("host",""), sealed = p.getString("sealed","");
        Map<String,String> waiting = read(p).waiting();
        if (host.isEmpty() || sealed.isEmpty() || waiting.isEmpty()) return false;
        String choices = Choices.query(p);
        running = worker.submit(() -> {
            Map<String,Boolean> answers = new HashMap<>();
            Refresh.Result next = null;
            try {
                for (Map.Entry<String,String> tick : waiting.entrySet()) {
                    Boolean saved = Refresh.check(this,host,sealed,tick.getKey(),tick.getValue());
                    if (saved != null) answers.put(tick.getKey(),saved);
                }
                if (!answers.isEmpty()) next = Refresh.fetch(this,host,sealed,"",choices);
            } catch (InterruptedException stopped) { return; }
            catch (Exception offline) { /* what is left is sent again */ }
            if (Thread.currentThread().isInterrupted()) return;
            Refresh.Result feed = next;
            getMainExecutor().execute(() -> finish(params,sealed,answers,feed));
        });
        return true;
    }

    private void finish(JobParameters params, String sealed, Map<String,Boolean> answers, Refresh.Result next) {
        SharedPreferences p = Today.prefs(this);
        if (!sealed.equals(p.getString("sealed",""))) { jobFinished(params,false); return; }
        Checks checks = read(p);
        try {
            for (Map.Entry<String,Boolean> answer : answers.entrySet())
                checks.answered(answer.getKey(),answer.getValue(),System.currentTimeMillis());
        } catch (JSONException impossible) { /* the tick is sent again */ }
        write(p,checks);
        boolean lost = false;
        for (Map.Entry<String,Boolean> answer : answers.entrySet()) lost |= Checks.isTask(answer.getKey()) && !answer.getValue();
        if (lost)
            Toast.makeText(getApplicationContext(),"This task has changed, so the tick was not saved.",Toast.LENGTH_LONG).show();
        if (next != null) Today.publish(this,next);
        else if (!answers.isEmpty()) { Gallery.redraw(this); Refresh.schedule(this,false); }
        jobFinished(params,!checks.waiting().isEmpty());
    }

    @Override public boolean onStopJob(JobParameters params) {
        if (running != null) running.cancel(true);
        return true;
    }
}
