package org.hyvault.today;

import android.app.Activity;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.text.InputType;
import android.view.*;
import android.view.inputmethod.EditorInfo;
import android.widget.EditText;

/** A field with the keyboard open, over the home screen. The dashboard searches: the phone's keys cannot read the vault. */
public class Search extends Activity {
    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        Look look = Look.of(Choices.of(Today.prefs(this)).light);
        EditText field = new EditText(this);
        field.setHint("Search the vault");
        field.setSingleLine(true);
        field.setInputType(InputType.TYPE_CLASS_TEXT);
        field.setImeOptions(EditorInfo.IME_ACTION_SEARCH);
        field.setTextSize(17);
        field.setTextColor(look.ink);
        field.setHintTextColor(look.muted);
        GradientDrawable box = new GradientDrawable();
        box.setColor(look.surface);
        box.setStroke(dp(1),look.line);
        box.setCornerRadius(dp(26));
        field.setBackground(box);
        field.setPadding(dp(18),dp(14),dp(20),dp(14));
        field.setCompoundDrawablesRelativeWithIntrinsicBounds(R.drawable.search,0,0,0);
        field.setCompoundDrawableTintList(ColorStateList.valueOf(look.accent));
        field.setCompoundDrawablePadding(dp(12));
        field.setOnEditorActionListener((v,action,key) -> {
            if (key==null || key.getAction()==KeyEvent.ACTION_DOWN) open(field.getText().toString().trim());
            return true;
        });
        setContentView(field);

        Window window = getWindow();
        window.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
        WindowManager.LayoutParams at = window.getAttributes();
        at.width = getResources().getDisplayMetrics().widthPixels-dp(32);
        at.height = WindowManager.LayoutParams.WRAP_CONTENT;
        at.gravity = Gravity.TOP;
        at.y = dp(72);
        window.setAttributes(at);
        setFinishOnTouchOutside(true);
        field.requestFocus();
    }

    private void open(String words) {
        String host = Today.prefs(this).getString("host","");
        if (host.isEmpty() || isFinishing()) return;
        startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse("https://"+host+"/#/search"+(words.isEmpty() ? "" : "?q="+Uri.encode(words)))));
        finish();
    }

    private int dp(int value) { return Math.round(value*getResources().getDisplayMetrics().density); }
}
