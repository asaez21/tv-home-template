package com.tvhome.app;

import android.accessibilityservice.AccessibilityService;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityEvent;
import android.widget.ImageView;

/**
 * Makes TV Home the home screen on Fire TV, which doesn't let you pick another one.
 *
 * When the remote's Home button is pressed (Amazon broadcasts that right away) or Amazon's
 * own home screen comes up (e.g. when the TV turns on), this opens TV Home.
 *
 * Android holds back app launches for ~5 s after Home is pressed, and only Amazon's own
 * apps are exempt. To hide that wait, a picture of TV Home (taken when it was last on
 * screen) covers the screen at once; the real screen takes over as soon as it opens.
 *
 * It's an accessibility service, turned on once over adb by scripts/firetv.sh. It only
 * listens for "a new screen opened" from Amazon's launcher and reads no content.
 */
public class HomeWatcher extends AccessibilityService {

    static final String PREFS = "tvhome";
    static final String KEY_TAKE_OVER = "takeOverHome";

    private static final String AMAZON_LAUNCHER = "com.amazon.tv.launcher";
    private static final String HOME_PRESSED = "com.amazon.tv.devicecontrol.HOME_PRESSED";
    private static final long COVER_TIMEOUT_MS = 9000;

    /** The last picture of TV Home (set by MainActivity when it leaves the screen). */
    static volatile Bitmap snapshot = null;
    /** TV Home's background colour, for the cover when there's no picture yet. */
    static volatile int backgroundColor = Color.BLACK;

    private static HomeWatcher instance;

    private final Handler main = new Handler(Looper.getMainLooper());
    private long lastLaunch = 0;
    private View cover;

    /**
     * Android stops this helper whenever the app is force-stopped (e.g. from the Fire TV's app
     * settings) and doesn't start it again: sometimes it's even taken off the list of helpers.
     * Turn it back on (taking it off the list and putting it back makes Android start it), if the
     * install script gave us the permission to. Returns whether it's on (or starting) now.
     */
    static boolean ensureOn(Context c) {
        android.content.ContentResolver cr = c.getContentResolver();
        String me = new android.content.ComponentName(c, HomeWatcher.class).flattenToString();
        String on = android.provider.Settings.Secure.getString(cr, android.provider.Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES);
        if (on == null || on.equals("null")) on = "";
        boolean listed = on.contains(me);
        if (listed && instance != null) return true; // running
        if (c.checkSelfPermission(android.Manifest.permission.WRITE_SECURE_SETTINGS) != android.content.pm.PackageManager.PERMISSION_GRANTED) return false;
        StringBuilder others = new StringBuilder();
        for (String part : on.split(":")) {
            if (part.isEmpty() || part.equals(me)) continue;
            if (others.length() > 0) others.append(':');
            others.append(part);
        }
        String with = others.length() == 0 ? me : others + ":" + me;
        try {
            if (!listed) {
                android.provider.Settings.Secure.putString(cr, android.provider.Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES, with);
            } else {
                // listed but not running: off, then on again a moment later (Android ignores an
                // off-and-on in the same instant)
                android.provider.Settings.Secure.putString(cr, android.provider.Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES, others.toString());
                new Handler(Looper.getMainLooper()).postDelayed(() -> {
                    try {
                        android.provider.Settings.Secure.putString(cr, android.provider.Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES, with);
                    } catch (SecurityException ignored) {
                        // permission gone: the notice on the home screen says so
                    }
                }, 1000);
            }
            android.provider.Settings.Secure.putInt(cr, android.provider.Settings.Secure.ACCESSIBILITY_ENABLED, 1);
            return true;
        } catch (SecurityException e) {
            return false;
        }
    }

    static boolean takeOverHome(Context c) {
        return c.getSharedPreferences(PREFS, MODE_PRIVATE).getBoolean(KEY_TAKE_OVER, true);
    }

    static void setTakeOverHome(Context c, boolean on) {
        SharedPreferences.Editor e = c.getSharedPreferences(PREFS, MODE_PRIVATE).edit();
        e.putBoolean(KEY_TAKE_OVER, on);
        e.apply();
    }

    /** Called by MainActivity once the real screen is showing. */
    static void tvHomeShown() {
        HomeWatcher w = instance;
        if (w != null) w.main.post(w::hideCover);
    }

    private final BroadcastReceiver homePressed = new BroadcastReceiver() {
        @Override
        public void onReceive(Context c, Intent i) {
            goHome();
        }
    };

    /** Whether the last full screen that opened was Amazon's home screen. */
    private boolean amazonHomeOnTop;

    /**
     * The screen turning on (TV switched on). Fire OS sometimes puts its home screen up while the
     * TV is off; it's then simply there when the screen comes on, with no "screen opened" event
     * to react to. So look again once the screen is on.
     */
    private final BroadcastReceiver screenOn = new BroadcastReceiver() {
        @Override
        public void onReceive(Context c, Intent i) {
            main.postDelayed(() -> {
                if (amazonHomeOnTop && !inTvSettings) goHome();
            }, 1500);
        }
    };

    @Override
    protected void onServiceConnected() {
        instance = this;
        registerReceiver(homePressed, new IntentFilter(HOME_PRESSED));
        registerReceiver(screenOn, new IntentFilter(Intent.ACTION_SCREEN_ON));
    }

    @Override
    public void onDestroy() {
        instance = null;
        try {
            unregisterReceiver(homePressed);
            unregisterReceiver(screenOn);
        } catch (IllegalArgumentException ignored) {
            // not registered
        }
        hideCover();
        super.onDestroy();
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        if (event.getEventType() != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return;
        String pkg = String.valueOf(event.getPackageName());
        boolean amazon = AMAZON_LAUNCHER.equals(pkg);
        CharSequence cls = event.getClassName();
        // remember what's in front (full screens only: activities, not pop-ups or our own cover)
        if (cls != null && cls.toString().endsWith("Activity") || amazon)
            amazonHomeOnTop = amazon && cls != null && cls.toString().contains(".ui.HomeActivity");
        if (inTvSettings) {
            // the TV's settings are part of Amazon's screen: leave it be until another app opens
            if (amazon || pkg.startsWith("com.amazon.tv.settings") || pkg.equals(getPackageName())) return;
            inTvSettings = false;
        }
        if (!amazon) return;
        // TV off: opening TV Home now doesn't take; the screen-on check above does it
        if (!((android.os.PowerManager) getSystemService(POWER_SERVICE)).isInteractive()) return;
        // only Amazon's home screen itself (e.g. ui.HomeActivity_vNext), not its settings or app library
        if (cls == null || !cls.toString().contains(".ui.HomeActivity")) return;
        goHome();
    }

    /** Set while the TV's own settings are open. They live inside Amazon's home screen, so it isn't
     *  taken back until another app opens (the Home key itself never reaches this service). */
    private static volatile boolean inTvSettings;

    static void openingTvSettings() {
        inTvSettings = true;
    }

    private void goHome() {
        if (!takeOverHome(this)) return;
        long now = SystemClock.elapsedRealtime();
        if (now - lastLaunch < 6000) return; // the launch for this press is already queued
        lastLaunch = now;
        showCover();
        Intent open = new Intent(this, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT | Intent.FLAG_ACTIVITY_NO_ANIMATION);
        startActivity(open);
    }

    // ---- The cover: a picture of TV Home while Android holds the launch back ----

    private void showCover() {
        if (cover != null) return;
        ImageView img = new ImageView(this);
        img.setScaleType(ImageView.ScaleType.FIT_XY);
        img.setBackgroundColor(backgroundColor);
        Bitmap pic = snapshot;
        if (pic != null) img.setImageBitmap(pic);
        // swallow the remote while covered, so presses don't go to Amazon's screen underneath
        img.setFocusable(true);
        img.setFocusableInTouchMode(true);
        img.setOnKeyListener((v, keyCode, e) -> keyCode != KeyEvent.KEYCODE_HOME);

        WindowManager.LayoutParams lp = new WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN | WindowManager.LayoutParams.FLAG_FULLSCREEN,
            PixelFormat.OPAQUE);
        lp.gravity = Gravity.TOP | Gravity.START;
        try {
            ((WindowManager) getSystemService(WINDOW_SERVICE)).addView(img, lp);
            img.requestFocus();
            cover = img;
            main.postDelayed(this::hideCover, COVER_TIMEOUT_MS); // never leave it stuck
        } catch (RuntimeException e) {
            cover = null; // no overlay allowed: just wait for the launch
        }
    }

    private void hideCover() {
        View v = cover;
        if (v == null) return;
        cover = null;
        main.removeCallbacksAndMessages(null);
        try {
            ((WindowManager) getSystemService(WINDOW_SERVICE)).removeView(v);
        } catch (RuntimeException ignored) {
            // already gone
        }
    }

    @Override
    public void onInterrupt() {}
}
