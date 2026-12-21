package org.hyvault.today;

import android.graphics.*;
import org.json.*;

final class Drawing {
    // Match shared/scene.ts. Unknown primitives fall back to the task list.
    static Bitmap render(JSONObject drawing, boolean paper, boolean forest, int width) {
        if (drawing == null) return null;
        JSONArray shapes = drawing.optJSONArray("shapes");
        if (shapes == null || shapes.length() > 200) return null;
        int[] colors = paper ? new int[]{0xffee9d40,0xffa64762,0xffd39791,0xfff1d7bc,0xff515489}
            : forest ? new int[]{0xffffe19a,0xff93deba,0xff427f78,0xff23534d,0xffb0c9fc}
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
        } catch (JSONException invalid) { return null; }
        return bitmap;
    }

    // This small overlay fades locally in the launcher. No service or polling
    // is needed for animation, and the drawing stays readable without it.
    static Bitmap light(JSONObject drawing, int tint) {
        Bitmap layer = Bitmap.createBitmap(180,54,Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(layer);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        int color = (tint & 0x00ffffff) | 0x50_000000;
        int count = 0;
        JSONArray shapes = drawing.optJSONArray("shapes");
        for (int i=0; i<shapes.length() && count<8; i++) {
            JSONArray shape = shapes.optJSONArray(i);
            if (shape.length()!=4 || shape.optInt(0)>4 || shape.optDouble(3)<1.5) continue;
            float x=(float)shape.optDouble(1)/2, y=(float)shape.optDouble(2)/2;
            float radius=5+(float)shape.optDouble(3);
            paint.setShader(new RadialGradient(x,y,radius,color,color & 0x00ffffff,Shader.TileMode.CLAMP));
            canvas.drawCircle(x,y,radius,paint);
            count++;
        }
        return count==0 ? null : layer;
    }
}
