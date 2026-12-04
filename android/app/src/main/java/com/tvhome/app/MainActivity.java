package com.tvhome.app;

import android.graphics.Bitmap;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.KeyEvent;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(TvAppsPlugin.class); // lists installed TV apps and opens them
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // The Fire TV says each pixel counts double, so the page would be drawn at 4K and then shrunk
        // onto the 1080p screen: 4x the drawing and graphics memory. Let the page's viewport
        // (width=1920 in index.html) set the size instead, so it's drawn at exactly the screen's pixels.
        android.webkit.WebSettings ws = getBridge().getWebView().getSettings();
        ws.setUseWideViewPort(true);
        ws.setLoadWithOverviewMode(true);
    }

    private final Handler ui = new Handler(Looper.getMainLooper());
    private long lastKey = 0;
    /** Drawing the picture takes ~0.3 s on a Fire TV Stick, so only do it while the remote is idle. */
    private final Runnable snap = new Runnable() {
        @Override
        public void run() {
            if (android.os.SystemClock.uptimeMillis() - lastKey < 4000) {
                ui.postDelayed(this, 5000);
                return;
            }
            // once, not on a timer: drawing it freezes the screen for ~0.3-0.5 s, which showed as a
            // hitch every minute (onPause refreshes it if it's old)
            takeSnapshot();
        }
    };
    private long snappedAt = 0;
    private static final long SNAP_MAX_AGE = 30 * 60_000;

    @Override
    public void onResume() {
        super.onResume();
        if (HomeWatcher.takeOverHome(this)) HomeWatcher.ensureOn(this);
        // give the real screen a moment to draw, then drop the picture HomeWatcher put over it
        getWindow().getDecorView().postDelayed(HomeWatcher::tvHomeShown, 150);
        // tell the page it's back in front (e.g. Home was pressed): it closes the screensaver
        if (getBridge() != null) getBridge().getWebView().evaluateJavascript("window.dispatchEvent(new Event('tvhome-resume'));", null);
        // after the real titles have loaded, and only if the last picture is old: drawing it freezes
        // the screen for about a second on a Fire TV Stick, so not every time TV Home comes back
        if (HomeWatcher.snapshot == null || android.os.SystemClock.uptimeMillis() - snappedAt > SNAP_MAX_AGE) ui.postDelayed(snap, 12_000);
    }

    @Override
    public void onPause() {
        // (no picture here: it would hold up the app that's opening)
        ui.removeCallbacks(snap);
        super.onPause();
    }

    /** A picture of the screen while it's showing (PixelCopy gives a black picture on Fire TV), for HomeWatcher to put up the moment Home is pressed. */
    private void takeSnapshot() {
        if (getBridge() == null || TvAppsPlugin.saverShowing) return;
        android.webkit.WebView web = getBridge().getWebView();
        if (web.getWidth() == 0) return;
        try {
            float scale = 960f / web.getWidth();
            Bitmap pic = Bitmap.createBitmap(960, Math.round(web.getHeight() * scale), Bitmap.Config.RGB_565);
            android.graphics.Canvas c = new android.graphics.Canvas(pic);
            c.scale(scale, scale);
            web.draw(c);
            HomeWatcher.snapshot = pic;
            snappedAt = android.os.SystemClock.uptimeMillis();
        } catch (RuntimeException e) {
            // keep the previous picture
        }
    }

    /**
     * The remote's Back button goes to the web app as an Escape key, so the
     * app decides what "back" means (close a panel, leave a settings page...).
     * Leaving the app is done with the remote's Home button.
     */
    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        lastKey = android.os.SystemClock.uptimeMillis();
        if (event.getKeyCode() == KeyEvent.KEYCODE_BACK) {
            if (event.getAction() == KeyEvent.ACTION_DOWN && getBridge() != null) {
                getBridge().getWebView().evaluateJavascript(
                    "window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',keyCode:27,bubbles:true,cancelable:true}));",
                    null);
            }
            return true;
        }
        return super.dispatchKeyEvent(event);
    }
}
