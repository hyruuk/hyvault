package org.hyvault.today;

import android.content.Intent;
import android.view.View;
import android.widget.RemoteViews;
import org.json.*;
import java.util.Set;

final class HitGrid {
    private static final int COLS = 18, FAR = 45;
    private static final int[] ROWS = {R.id.hit_row_0,R.id.hit_row_1,R.id.hit_row_2,R.id.hit_row_3,R.id.hit_row_4};
    private static final int[] CELLS = {
        R.id.hit_0,R.id.hit_1,R.id.hit_2,R.id.hit_3,R.id.hit_4,R.id.hit_5,
        R.id.hit_6,R.id.hit_7,R.id.hit_8,R.id.hit_9,R.id.hit_10,R.id.hit_11,
        R.id.hit_12,R.id.hit_13,R.id.hit_14,R.id.hit_15,R.id.hit_16,R.id.hit_17,
        R.id.hit_18,R.id.hit_19,R.id.hit_20,R.id.hit_21,R.id.hit_22,R.id.hit_23,
        R.id.hit_24,R.id.hit_25,R.id.hit_26,R.id.hit_27,R.id.hit_28,R.id.hit_29,
        R.id.hit_30,R.id.hit_31,R.id.hit_32,R.id.hit_33,R.id.hit_34,R.id.hit_35,
        R.id.hit_36,R.id.hit_37,R.id.hit_38,R.id.hit_39,R.id.hit_40,R.id.hit_41,
        R.id.hit_42,R.id.hit_43,R.id.hit_44,R.id.hit_45,R.id.hit_46,R.id.hit_47,
        R.id.hit_48,R.id.hit_49,R.id.hit_50,R.id.hit_51,R.id.hit_52,R.id.hit_53,
        R.id.hit_54,R.id.hit_55,R.id.hit_56,R.id.hit_57,R.id.hit_58,R.id.hit_59,
        R.id.hit_60,R.id.hit_61,R.id.hit_62,R.id.hit_63,R.id.hit_64,R.id.hit_65,
        R.id.hit_66,R.id.hit_67,R.id.hit_68,R.id.hit_69,R.id.hit_70,R.id.hit_71,
        R.id.hit_72,R.id.hit_73,R.id.hit_74,R.id.hit_75,R.id.hit_76,R.id.hit_77,
        R.id.hit_78,R.id.hit_79,R.id.hit_80,R.id.hit_81,R.id.hit_82,R.id.hit_83,
        R.id.hit_84,R.id.hit_85,R.id.hit_86,R.id.hit_87,R.id.hit_88,R.id.hit_89,
    };
    private static final int[] MARGINS = {R.id.start_y,R.id.end_y,
        R.id.start_x_0,R.id.start_x_1,R.id.start_x_2,R.id.start_x_3,R.id.start_x_4,
        R.id.end_x_0,R.id.end_x_1,R.id.end_x_2,R.id.end_x_3,R.id.end_x_4};

    private static Intent tap(String id,int index,String label) {
        return new Intent().putExtra("view",id).putExtra("point",index)
                .putExtra("label",label.substring(0,Math.min(96,label.length())));
    }

    private static void bindTap(android.content.Context c, RemoteViews panel, int id, Intent tap) {
        tap.setClass(c,OpenView.class);
        panel.setOnClickPendingIntent(id,android.app.PendingIntent.getActivity(c,id,tap,
                android.app.PendingIntent.FLAG_IMMUTABLE | android.app.PendingIntent.FLAG_UPDATE_CURRENT));
    }

    static void bind(android.content.Context c, RemoteViews panel, JSONObject drawing) {
        String id = drawing.optString("id","");
        String revision = drawing.optString("r","");
        String summary = drawing.optString("label","");
        bindTap(c,panel,R.id.scene,tap(id,-1,summary));
        JSONArray points = drawing.optJSONArray("points");
        boolean active = points!=null && points.length()>0;
        panel.setViewVisibility(R.id.hits,active ? View.VISIBLE : View.GONE);
        if (!active) return;

        // A 90-day heatmap has exactly spaced cells with a small inset.
        // Match their centers, including the first and last column.
        boolean inset = id.equals("heatmap");
        for (int margin:MARGINS) panel.setViewVisibility(margin,inset ? View.VISIBLE : View.GONE);
        int rows = inset || id.equals("graph") ? 5 :
                Set.of("tide","week","garden","zen","idea").contains(id) ? 1 : 3;
        for (int i=0;i<ROWS.length;i++) panel.setViewVisibility(ROWS[i],i<rows ? View.VISIBLE : View.GONE);
        for (int i=0;i<rows*COLS;i++) {
            double x = inset ? 27+18*(i%COLS) : 20*(i%COLS)+10;
            double y = inset ? 18+18*(i/COLS) : 108*(i/COLS+.5)/rows;
            double best = Double.POSITIVE_INFINITY;
            int index = -1;
            String label = summary;
            for (int j=0;j<Math.min(points.length(),200);j++) {
                JSONObject point = points.optJSONObject(j);
                if (point==null) continue;
                double dx = point.optDouble("x")-x;
                double dy = rows==1 ? 0 : point.optDouble("y")-y;
                double distance = dx*dx+dy*dy;
                if (distance<best) {
                    best = distance;
                    index = j;
                    label = point.optString("label",summary);
                }
            }
            // Beside the drawing, a tap is not meant for the nearest mark. The boat holds a single one.
            if (!inset && rows>1 && !"idea".equals(id) && best>FAR*FAR) { index = -1; label = summary; }
            Intent tap = tap(id,index,label).putExtra("r",revision.matches("[0-9a-f]{16}") ? revision : "");
            String ref = index<0 ? "" : points.optJSONObject(index).optString("ref");
            if (Checks.isRef(ref)) tap.putExtra("ref",ref);
            bindTap(c,panel,CELLS[i],tap);
        }
    }
}
