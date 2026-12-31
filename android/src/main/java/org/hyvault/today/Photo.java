package org.hyvault.today;

import android.content.*;
import android.database.Cursor;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelFileDescriptor;
import android.provider.MediaStore;
import java.io.*;

/**
 * One photo at a time, taken with the camera app of the phone for a note. The camera writes it here and may touch
 * nothing else. The page makes it lighter, and this file is removed: the vault has the photo, the gallery does not.
 */
public class Photo extends ContentProvider {
    private static final Handler LATER = new Handler(Looper.getMainLooper());

    private static File file(Context c) { return new File(c.getCacheDir(),"photo.jpg"); }
    static Uri uri(Context c) { return Uri.parse("content://"+c.getPackageName()+".photo/photo.jpg"); }
    static void clear(Context c) {
        LATER.removeCallbacksAndMessages(null); // never the next photo
        file(c).delete();
    }
    /** Once the page has read it. */
    static void clearLater(Context c) {
        Context app = c.getApplicationContext();
        LATER.removeCallbacksAndMessages(null);
        LATER.postDelayed(() -> file(app).delete(),120_000);
    }
    static boolean taken(Context c) { return file(c).length()>0; }

    static Intent camera(Context c) {
        clear(c);
        Intent take = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT,uri(c))
            .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        take.setClipData(ClipData.newRawUri("",uri(c)));
        return take;
    }

    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        if (!uri.equals(uri(getContext()))) throw new FileNotFoundException();
        return ParcelFileDescriptor.open(file(getContext()),ParcelFileDescriptor.parseMode(mode));
    }

    @Override public Cursor query(Uri uri, String[] columns, String where, String[] with, String order) {
        android.database.MatrixCursor about = new android.database.MatrixCursor(new String[]{"_display_name","_size"},1);
        about.addRow(new Object[]{"photo.jpg",file(getContext()).length()});
        return about;
    }

    @Override public boolean onCreate() { return true; }
    @Override public String getType(Uri uri) { return "image/jpeg"; }
    @Override public Uri insert(Uri uri, ContentValues values) { throw new UnsupportedOperationException(); }
    @Override public int delete(Uri uri, String where, String[] with) { throw new UnsupportedOperationException(); }
    @Override public int update(Uri uri, ContentValues values, String where, String[] with) { throw new UnsupportedOperationException(); }
}
