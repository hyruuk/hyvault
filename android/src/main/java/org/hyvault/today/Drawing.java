package org.hyvault.today;

import android.graphics.*;
import org.json.*;

final class Drawing {
    // Match shared/scene.ts. Unknown primitives fall back to the task list.
    static Bitmap render(JSONObject drawing, boolean light, int width) {
        return render(drawing,light,width,0);
    }

    static boolean hasPlants(JSONObject drawing) {
        JSONArray shapes=drawing.optJSONArray("shapes");
        return shapes!=null && shapes.length()>6 && "garden".equals(drawing.optString("id"));
    }

    // Garden commands 0..5 are sky and soil. Keep shadows fixed at the roots.
    static Bitmap render(JSONObject drawing, boolean light, int width, int layer) {
        if (drawing == null) return null;
        JSONArray shapes = drawing.optJSONArray("shapes");
        if (shapes == null || shapes.length() > 200) return null;
        int[] colors = light ? new int[]{0xffee9d40,0xffa64762,0xffd39791,0xfff1d7bc,0xff515489}
            : new int[]{0xffffda9d,0xffeca6b9,0xff855e79,0xff49364f,0xffb8c5ed};
        Bitmap bitmap = Bitmap.createBitmap(width,width*3/10,Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bitmap);
        canvas.scale(width/360f,width/360f);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setStrokeWidth(1);
        paint.setStrokeCap(Paint.Cap.ROUND);
        try {
            for (int i=0; i<shapes.length(); i++) {
                JSONArray shape = shapes.getJSONArray(i);
                boolean plant=i>=6 && shape.length()!=6;
                if ((layer==1 && plant) || (layer==2 && !plant)) continue;
                int color = shape.getInt(0);
                if (color<0 || color>=15) return null;
                paint.setColor(colors[color%5]);
                paint.setAlpha(color<5 ? 255 : color<10 ? 122 : 56);
                paint.setStyle(Paint.Style.FILL);
                int n=shape.length();
                if (n<4 || n>160) return null;
                float[] p = new float[n];
                for (int j=1; j<n; j++) {
                    p[j]=(float)shape.getDouble(j);
                    if (!Float.isFinite(p[j]) || Math.abs(p[j])>720) return null;
                }
                if (n==4) canvas.drawCircle(p[1],p[2],p[3],paint);
                else if (n==5) canvas.drawLine(p[1],p[2],p[3],p[4],paint);
                else if (n==6) {
                    paint.setStyle(Paint.Style.STROKE);
                    canvas.save();
                    canvas.rotate(p[5],p[1],p[2]);
                    canvas.drawOval(p[1]-p[3],p[2]-p[4],p[1]+p[3],p[2]+p[4],paint);
                    canvas.restore();
                } else if (n==10 && p[9]==1) {
                    paint.setStyle(Paint.Style.STROKE);
                    Path path = new Path();
                    path.moveTo(p[1],p[2]);
                    path.cubicTo(p[3],p[4],p[5],p[6],p[7],p[8]);
                    canvas.drawPath(path,paint);
                } else if ((n-3)%6==0) {
                    Path path = new Path();
                    path.moveTo(p[1],p[2]);
                    for (int j=3;j<n;j+=6) path.cubicTo(p[j],p[j+1],p[j+2],p[j+3],p[j+4],p[j+5]);
                    path.close();
                    canvas.drawPath(path,paint);
                } else return null;
            }
            JSONArray lines = drawing.optJSONArray("bubble");
            for (int i=0; lines!=null && layer==0 && i<shapes.length(); i++) {
                JSONArray s = shapes.getJSONArray(i);
                if (s.length()==6) { write(canvas,lines,(float)s.getDouble(1),(float)s.getDouble(2),Look.of(light).muted); break; }
            }
        } catch (JSONException invalid) { return null; }
        return bitmap;
    }

    /** The name of the note, below the small bubble that the boat has caught. */
    private static void write(Canvas canvas, JSONArray lines, float x, float y, int ink) {
        Paint text = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG);
        text.setColor(ink);
        text.setTextAlign(Paint.Align.CENTER);
        text.setTypeface(Typeface.create("sans-serif-light",Typeface.NORMAL));
        text.setLetterSpacing(.02f);
        int count = Math.min(2,lines.length());
        for (int i=0;i<count;i++) {
            String line = lines.optString(i);
            text.setTextSize(10);
            float wide = text.measureText(line);
            if (wide>112) text.setTextSize(10*112/wide);
            canvas.drawText(line,x,y+15.5f+i*11,text);
        }
    }

    // Pivot coordinates match the waterline in shared/art.ts. Skip unknown layouts.
    static float boat(JSONObject drawing) {
        if (!"idea".equals(drawing.optString("id"))) return 0;
        JSONArray shapes=drawing.optJSONArray("shapes");
        for (int i=0;i<shapes.length();i++) {
            JSONArray shape=shapes.optJSONArray(i);
            if (shape.length()==6 && shape.optInt(2)==87) {
                int x=shape.optInt(1);
                if (x==108 || x==252) return x;
            }
        }
        return 0;
    }

    static Bitmap wave(float x,int tint) {
        Bitmap layer=Bitmap.createBitmap(720,216,Bitmap.Config.ARGB_8888);
        Canvas canvas=new Canvas(layer);
        canvas.scale(2,2);
        Paint ink=new Paint(Paint.ANTI_ALIAS_FLAG);
        ink.setColor(tint);
        ink.setStyle(Paint.Style.STROKE);
        ink.setStrokeWidth(1);
        ink.setAlpha(195);
        canvas.drawOval(x-56,78,x+56,96,ink);
        return layer;
    }

    // Only the accent layer fades. Data and tap targets never move on the phone.
    static Bitmap light(JSONObject drawing, int tint) {
        Bitmap layer=Bitmap.createBitmap(540,162,Bitmap.Config.ARGB_8888);
        Canvas canvas=new Canvas(layer);
        canvas.scale(1.5f,1.5f);
        Paint ink=new Paint(Paint.ANTI_ALIAS_FLAG);
        ink.setColor(tint);
        ink.setStyle(Paint.Style.STROKE);
        ink.setStrokeCap(Paint.Cap.ROUND);
        ink.setStrokeWidth(1.25f);
        String id=drawing.optString("id");
        JSONArray shapes=drawing.optJSONArray("shapes");
        int count=0;
        for (int i=0;i<shapes.length();i++) {
            JSONArray s=shapes.optJSONArray(i);
            int n=s.length(), color=s.optInt(0);
            float x=(float)s.optDouble(1),y=(float)s.optDouble(2),r=(float)s.optDouble(3);
            ink.setAlpha(174);
            if (id.equals("zen") && n==4 && color==0) {
                for (int k=0;k<12;k++) {
                    canvas.save();
                    canvas.rotate(k*15,x,y);
                    canvas.drawLine(x-19,y,x-31,y,ink);
                    canvas.restore();
                }
            } else if (id.equals("orbits") && n==6 && s.optInt(5)==0) {
                float ry=(float)s.optDouble(4);
                canvas.drawArc(x-r,y-ry,x+r,y+ry,i*37,38,false,ink);
            } else if (id.equals("idea") && n==5) {
                canvas.drawLine(x,y,r,(float)s.optDouble(4),ink);
            } else if (id.equals("heatmap") && n==6) {
                canvas.drawCircle(x,y,r+2,ink);
            } else if (id.equals("tide") && n==10 && color==6) {
                Path line=new Path();
                line.moveTo(x,y);
                line.cubicTo(r,(float)s.optDouble(4),(float)s.optDouble(5),(float)s.optDouble(6),
                        (float)s.optDouble(7),(float)s.optDouble(8));
                canvas.drawPath(line,ink);
            } else if ((id.equals("garden") || id.equals("tree")) && n==15 && i>5) {
                Path leaf=new Path();
                leaf.moveTo(x,y);
                leaf.cubicTo(r,(float)s.optDouble(4),(float)s.optDouble(5),(float)s.optDouble(6),
                        (float)s.optDouble(7),(float)s.optDouble(8));
                ink.setAlpha(140);
                canvas.drawPath(leaf,ink);
            } else if (id.equals("universe") && n==4 && r==1 && i%4==0) {
                canvas.drawLine(x-2,y,x+2,y,ink);
                canvas.drawLine(x,y-2,x,y+2,ink);
            } else if ((id.equals("graph") || id.equals("week")) && n==4 && (id.equals("week") || i%2==0 || color==0)) {
                canvas.drawCircle(x,y,r+2,ink);
            } else continue;
            count++;
        }
        return count==0 ? null : layer;
    }
}
