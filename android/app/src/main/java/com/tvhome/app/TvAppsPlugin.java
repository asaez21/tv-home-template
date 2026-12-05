package com.tvhome.app;

import android.app.Notification;
import android.app.PendingIntent;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.drawable.Icon;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import android.service.notification.StatusBarNotification;
import android.graphics.Canvas;
import android.graphics.drawable.BitmapDrawable;
import android.graphics.drawable.Drawable;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Lists the TV apps installed on this device with their own banner and icon
 * (the real logos, straight from each app), and opens an app by package name.
 */
@CapacitorPlugin(name = "TvApps")
public class TvAppsPlugin extends Plugin {

    // Logos already drawn, by package and install time (drawing them all takes ~9 s on a Fire TV Stick).
    private static final Map<String, String[]> LOGOS = new ConcurrentHashMap<>();

    @PluginMethod
    public void list(PluginCall call) {
        // Off the plugin thread, so the other calls (recommendations, inputs) don't wait behind it.
        new Thread(() -> {
            try {
                call.resolve(listApps());
            } catch (RuntimeException e) {
                call.reject("Couldn't list apps", e);
            }
        }, "tvhome-list").start();
    }

    private JSObject listApps() {
        PackageManager pm = getContext().getPackageManager();
        String self = getContext().getPackageName();
        Set<String> seen = new HashSet<>();
        JSArray apps = new JSArray();
        java.io.File dir = new java.io.File(getContext().getCacheDir(), "logos");
        dir.mkdirs();
        for (String category : new String[] { Intent.CATEGORY_LEANBACK_LAUNCHER, Intent.CATEGORY_LAUNCHER }) {
            Intent query = new Intent(Intent.ACTION_MAIN).addCategory(category);
            List<ResolveInfo> found = pm.queryIntentActivities(query, 0);
            for (ResolveInfo info : found) {
                ActivityInfo a = info.activityInfo;
                if (a == null || self.equals(a.packageName) || !seen.add(a.packageName)) continue;
                JSObject app = new JSObject();
                app.put("packageName", a.packageName);
                app.put("label", String.valueOf(info.loadLabel(pm)));
                app.put("tv", Intent.CATEGORY_LEANBACK_LAUNCHER.equals(category));
                String[] logo = logosFor(pm, info, dir);
                if (!logo[0].isEmpty()) app.put("banner", logo[0]);
                app.put("icon", logo[1]);
                apps.put(app);
            }
        }
        JSObject result = new JSObject();
        result.put("apps", apps);
        return result;
    }

    /** [banner or "", icon] as data URLs: from memory, then from the disk cache, else drawn and saved. */
    private String[] logosFor(PackageManager pm, ResolveInfo info, java.io.File dir) {
        ActivityInfo a = info.activityInfo;
        long stamp = a.applicationInfo != null ? new java.io.File(a.applicationInfo.sourceDir).lastModified() : 0;
        String key = a.packageName + "-" + a.name.hashCode() + "-" + stamp;
        String[] hit = LOGOS.get(key);
        if (hit != null) return hit;
        java.io.File file = new java.io.File(dir, key + ".txt");
        if (file.exists()) {
            try {
                String text = new String(java.nio.file.Files.readAllBytes(file.toPath()), java.nio.charset.StandardCharsets.UTF_8);
                int cut = text.indexOf('\n');
                if (cut >= 0) {
                    String[] read = { text.substring(0, cut), text.substring(cut + 1) };
                    LOGOS.put(key, read);
                    return read;
                }
            } catch (java.io.IOException e) {
                // draw it again below
            }
        }
        Drawable banner = a.loadBanner(pm);
        if (banner == null) banner = a.applicationInfo.loadBanner(pm);
        String[] drawn = { banner != null ? toPng(banner, 320, 180) : "", toPng(info.loadIcon(pm), 128, 128) };
        LOGOS.put(key, drawn);
        try {
            // drop older copies of this app's logos, then save these
            java.io.File[] old = dir.listFiles((d, n) -> n.startsWith(a.packageName + "-"));
            if (old != null) for (java.io.File f : old) f.delete();
            java.nio.file.Files.write(file.toPath(), (drawn[0] + "\n" + drawn[1]).getBytes(java.nio.charset.StandardCharsets.UTF_8));
        } catch (java.io.IOException e) {
            // fine: drawn again next time
        }
        return drawn;
    }

    @PluginMethod
    public void launch(PluginCall call) {
        String pkg = call.getString("packageName");
        if (pkg == null) {
            call.reject("packageName is required");
            return;
        }
        PackageManager pm = getContext().getPackageManager();
        Intent intent = pm.getLeanbackLaunchIntentForPackage(pkg);
        if (intent == null) intent = pm.getLaunchIntentForPackage(pkg);
        if (intent == null) {
            call.reject("App not installed: " + pkg);
            return;
        }
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    /** Keeps the screen awake while Ale TV is in front, so the page's own screensaver runs instead of Fire TV's. */
    @PluginMethod
    public void keepScreenOn(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getActivity().runOnUiThread(() -> {
            if (on) getActivity().getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getActivity().getWindow().clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            call.resolve();
        });
    }

    /** How this TV is connected: Wi-Fi or wired, and for Wi-Fi the signal, link speed and band. */
    @PluginMethod
    public void networkInfo(PluginCall call) {
        JSObject r = new JSObject();
        try {
            android.net.ConnectivityManager cm = (android.net.ConnectivityManager) getContext().getSystemService(android.content.Context.CONNECTIVITY_SERVICE);
            android.net.Network net = cm.getActiveNetwork();
            android.net.NetworkCapabilities caps = net != null ? cm.getNetworkCapabilities(net) : null;
            boolean online = caps != null && caps.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_INTERNET);
            r.put("online", online);
            if (caps != null && caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_ETHERNET)) {
                r.put("type", "ethernet");
            } else if (caps != null && caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI)) {
                r.put("type", "wifi");
                android.net.wifi.WifiManager wm = (android.net.wifi.WifiManager) getContext().getApplicationContext().getSystemService(android.content.Context.WIFI_SERVICE);
                android.net.wifi.WifiInfo info = wm.getConnectionInfo();
                if (info != null) {
                    r.put("linkMbps", info.getLinkSpeed());
                    r.put("rssi", info.getRssi());
                    r.put("bars", android.net.wifi.WifiManager.calculateSignalLevel(info.getRssi(), 5)); // 0-4
                    r.put("ghz", info.getFrequency() >= 5000 ? 5 : 2.4);
                }
            } else {
                r.put("type", online ? "other" : "none");
            }
        } catch (RuntimeException e) {
            r.put("type", "unknown");
        }
        call.resolve(r);
    }

    /**
     * Internet speed test against Cloudflare's speed test servers, done here rather than in the
     * web view (which can't move data fast enough on a TV stick to measure a fast connection).
     * Downloads for up to ~8 s, uploads for up to ~5 s.
     */
    @PluginMethod
    public void speedTest(PluginCall call) {
        new Thread(() -> {
            try {
                String base = "https://speed.cloudflare.com";
                long best = Long.MAX_VALUE;
                for (int i = 0; i < 4; i++) {
                    long t = System.nanoTime();
                    java.net.HttpURLConnection c = (java.net.HttpURLConnection) new java.net.URL(base + "/__down?bytes=0").openConnection();
                    c.getInputStream().close();
                    c.disconnect();
                    if (i > 0) best = Math.min(best, System.nanoTime() - t); // the first one includes setting up the connection
                }
                // download
                java.net.HttpURLConnection d = (java.net.HttpURLConnection) new java.net.URL(base + "/__down?bytes=50000000").openConnection();
                InputStream in = d.getInputStream();
                byte[] buf = new byte[64 * 1024];
                long got = 0;
                long start = System.nanoTime();
                long limit = start + 8_000_000_000L;
                int n;
                while ((n = in.read(buf)) > 0) {
                    got += n;
                    if (System.nanoTime() > limit) break;
                }
                double down = got * 8 / ((System.nanoTime() - start) / 1e9) / 1e6;
                in.close();
                d.disconnect();
                // upload
                java.net.HttpURLConnection u = (java.net.HttpURLConnection) new java.net.URL(base + "/__up").openConnection();
                u.setDoOutput(true);
                u.setRequestMethod("POST");
                u.setFixedLengthStreamingMode(25_000_000);
                long sent = 0;
                start = System.nanoTime();
                limit = start + 5_000_000_000L;
                java.io.OutputStream out = u.getOutputStream();
                byte[] zeros = new byte[64 * 1024];
                try {
                    while (sent < 25_000_000) {
                        int chunk = (int) Math.min(zeros.length, 25_000_000 - sent);
                        out.write(zeros, 0, chunk);
                        sent += chunk;
                        if (System.nanoTime() > limit) break;
                    }
                    out.flush();
                } catch (java.io.IOException e) {
                    // stopping early cuts the upload short; the timing so far is what counts
                }
                double up = sent * 8 / ((System.nanoTime() - start) / 1e9) / 1e6;
                u.disconnect();
                JSObject r = new JSObject();
                r.put("down", Math.round(down));
                r.put("up", Math.round(up));
                r.put("ping", Math.round(best / 1e6));
                call.resolve(r);
            } catch (Exception e) {
                call.reject("Speed test failed", e);
            }
        }, "tvhome-speed").start();
    }

    /** True while the page's screensaver is up (no snapshots of it for the Home button cover). */
    static volatile boolean saverShowing = false;

    @PluginMethod
    public void setSaverShowing(PluginCall call) {
        saverShowing = Boolean.TRUE.equals(call.getBoolean("on", false));
        call.resolve();
    }

    /** Opens the TV's own settings menu. */
    @PluginMethod
    public void openTvSettings(PluginCall call) {
        try {
            // Fire TV answers the standard settings action with a blank placeholder page,
            // so open Amazon's real menu (the launcher's Settings) when it's there
            Intent intent = new Intent(Settings.ACTION_SETTINGS);
            intent.setClassName("com.amazon.tv.launcher", "com.amazon.tv.launcher.ui.SettingsActivity");
            if (intent.resolveActivity(getContext().getPackageManager()) == null) intent.setComponent(null);
            else HomeWatcher.openingTvSettings();
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (RuntimeException e) {
            call.reject("Can't open the TV's settings", e);
        }
    }

    /** Opens the system page for an app (storage, force stop, uninstall). */
    @PluginMethod
    public void openAppSettings(PluginCall call) {
        String pkg = call.getString("packageName");
        if (pkg == null) {
            call.reject("packageName is required");
            return;
        }
        try {
            Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + pkg));
            // a fresh settings task, so Back from the app's page comes straight back here
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (RuntimeException e) {
            call.reject("Can't open the app's settings", e);
        }
    }

    // ---- Live TV & inputs (Inputs button) ----

    // Amazon's own background inputs that aren't something to watch
    private static final Set<String> HIDDEN_INPUT_PACKAGES = new HashSet<>(java.util.Arrays.asList(
        "com.amazon.hedwig", "com.amazon.franktvinput", "com.amazon.tv.devicecontrol"));

    /** The TV's inputs: HDMI ports (on TVs with Fire TV / Android TV built in) and apps' live channels. */
    @PluginMethod
    public void inputs(PluginCall call) {
        JSArray list = new JSArray();
        android.media.tv.TvInputManager tim = (android.media.tv.TvInputManager) getContext().getSystemService(android.content.Context.TV_INPUT_SERVICE);
        if (tim != null) {
            for (android.media.tv.TvInputInfo info : tim.getTvInputList()) {
                String pkg = info.getServiceInfo().packageName;
                if (HIDDEN_INPUT_PACKAGES.contains(pkg) || info.isHidden(getContext())) continue;
                JSObject o = new JSObject();
                o.put("id", info.getId());
                o.put("packageName", pkg);
                o.put("label", String.valueOf(info.loadLabel(getContext())));
                o.put("passthrough", info.isPassthroughInput());
                o.put("hdmi", info.getType() == android.media.tv.TvInputInfo.TYPE_HDMI);
                list.put(o);
            }
        }
        JSObject r = new JSObject();
        r.put("inputs", list);
        call.resolve(r);
    }

    @PluginMethod
    public void openInput(PluginCall call) {
        String id = call.getString("id");
        String pkg = call.getString("packageName");
        boolean passthrough = Boolean.TRUE.equals(call.getBoolean("passthrough", false));
        Intent intent;
        if (passthrough && id != null) {
            intent = new Intent(Intent.ACTION_VIEW, android.media.tv.TvContract.buildChannelUriForPassthroughInput(id));
        } else {
            PackageManager pm = getContext().getPackageManager();
            intent = pkg == null ? null : pm.getLeanbackLaunchIntentForPackage(pkg);
            if (intent == null && pkg != null) intent = pm.getLaunchIntentForPackage(pkg);
        }
        if (intent == null) {
            call.reject("Can't open this input");
            return;
        }
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Can't open this input");
        }
    }

    /** Opens a link in a given app (e.g. a YouTube search). */
    @PluginMethod
    public void openUrl(PluginCall call) {
        String url = call.getString("url");
        if (url == null) {
            call.reject("url is required");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        String pkg = call.getString("packageName");
        if (pkg != null) intent.setPackage(pkg);
        try {
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("No app opens this link");
        }
    }

    /** Opens the TV's on-screen keyboard for the focused text box (OK alone doesn't, inside a web view). */
    @PluginMethod
    public void showKeyboard(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            android.view.View web = getBridge().getWebView();
            web.requestFocus();
            android.view.inputmethod.InputMethodManager imm =
                (android.view.inputmethod.InputMethodManager) getContext().getSystemService(android.content.Context.INPUT_METHOD_SERVICE);
            if (imm != null) imm.showSoftInput(web, android.view.inputmethod.InputMethodManager.SHOW_FORCED);
            call.resolve();
        });
    }

    // ---- Home button (HomeWatcher) ----

    @PluginMethod
    public void homeStatus(PluginCall call) {
        JSObject r = new JSObject();
        boolean takeOver = HomeWatcher.takeOverHome(getContext());
        String enabled = Settings.Secure.getString(getContext().getContentResolver(), Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES);
        ComponentName me = new ComponentName(getContext(), HomeWatcher.class);
        // (switches it back on first, if it was turned off and we're allowed to)
        r.put("helperOn", takeOver ? HomeWatcher.ensureOn(getContext()) : enabled != null && enabled.contains(me.flattenToString()));
        r.put("takeOver", takeOver);
        call.resolve(r);
    }

    @PluginMethod
    public void setTakeOverHome(PluginCall call) {
        HomeWatcher.setTakeOverHome(getContext(), Boolean.TRUE.equals(call.getBoolean("on", true)));
        call.resolve();
    }

    // ---- Recommendations (from RecsListener) ----

    /** Posters already converted, by notification key + post time. */
    private final Map<String, String> imageCache = new ConcurrentHashMap<>();

    @PluginMethod
    public void recommendations(PluginCall call) {
        // off the plugin thread: the first time, web posters are downloaded and shrunk (see poster)
        new Thread(() -> {
            try {
                call.resolve(listRecommendations());
            } catch (RuntimeException e) {
                call.reject("Couldn't read recommendations", e);
            }
        }, "tvhome-recs").start();
    }

    private JSObject listRecommendations() {
        JSObject result = new JSObject();
        result.put("access", hasNotificationAccess());
        JSArray list = new JSArray();
        for (StatusBarNotification sbn : RecsListener.current()) {
            Notification n = sbn.getNotification();
            Bundle x = n.extras;
            CharSequence title = x.getCharSequence(Notification.EXTRA_TITLE);
            if (title == null || title.length() == 0) continue;
            JSObject r = new JSObject();
            r.put("key", sbn.getKey());
            r.put("packageName", sbn.getPackageName());
            r.put("title", title.toString());
            CharSequence text = x.getCharSequence(Notification.EXTRA_TEXT);
            if (text != null) r.put("text", text.toString());
            String rating = x.getString("com.amazon.extra.MATURITY_RATING");
            if (rating != null) r.put("rating", rating);
            r.put("rank", x.getInt("com.amazon.extra.RANK", 999));
            r.put("progress", x.getInt(Notification.EXTRA_PROGRESS, 0));
            r.put("progressMax", x.getInt(Notification.EXTRA_PROGRESS_MAX, 0));
            r.put("posted", sbn.getPostTime());
            String image = poster(sbn);
            if (image != null) r.put("image", image);
            list.put(r);
        }
        result.put("items", list);
        return result;
    }

    /**
     * The pictures for the Photo reel (files/photos: <name>.bg.jpg plus <name>.subject.png, the
     * people on their own layer) and for Wallpaper (files/wallpaper: <name>.bg.jpg, full screen),
     * put on the stick by scripts/photos.sh into the app's own folder (Android/data/com.tvhome.app).
     */
    @PluginMethod
    public void photos(PluginCall call) {
        JSObject result = new JSObject();
        result.put("photos", listPhotos("photos"));
        result.put("wallpapers", listPhotos("wallpaper"));
        call.resolve(result);
    }

    /**
     * Your own "My house" pictures (files/house: home-sunny.webp, home-rain.webp, home-snow.webp),
     * put on the stick by scripts/house.sh. They live outside the app, so an update downloaded
     * from GitHub (which only carries the sample house) still shows your house.
     */
    @PluginMethod
    public void housePictures(PluginCall call) {
        JSObject result = new JSObject();
        java.io.File dir = getContext().getExternalFilesDir("house");
        for (String mood : new String[] { "sunny", "rain", "snow" }) {
            java.io.File f = dir == null ? null : new java.io.File(dir, "home-" + mood + ".webp");
            if (f != null && f.isFile()) result.put(mood, f.getAbsolutePath());
        }
        call.resolve(result);
    }

    // ---- Updates (Settings > About), see src/native/update.ts ----

    /**
     * Downloads a newer Ale TV from its GitHub release and hands it to Android's installer, which
     * asks "Install update?" on the TV. The first time, Android asks to allow Ale TV to install
     * apps: that opens the right settings page and resolves { needsPermission: true }.
     */
    @PluginMethod
    public void installUpdate(PluginCall call) {
        String url = call.getString("url");
        if (url == null || !url.startsWith("https://")) {
            call.reject("No download address");
            return;
        }
        android.content.Context ctx = getContext();
        if (android.os.Build.VERSION.SDK_INT >= 26 && !ctx.getPackageManager().canRequestPackageInstalls()) {
            Intent allow = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + ctx.getPackageName()));
            allow.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            try {
                ctx.startActivity(allow);
            } catch (Exception e) {
                // some TVs have no such page; the installer then asks by itself
            }
            JSObject r = new JSObject();
            r.put("needsPermission", true);
            call.resolve(r);
            return;
        }
        new Thread(() -> {
            try {
                java.io.File dir = new java.io.File(ctx.getCacheDir(), "update");
                dir.mkdirs();
                java.io.File apk = new java.io.File(dir, "tvhome.apk");
                download(url, apk, call.getInt("size", 0));
                Uri uri = androidx.core.content.FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", apk);
                Intent install = new Intent(Intent.ACTION_VIEW);
                install.setDataAndType(uri, "application/vnd.android.package-archive");
                install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(install);
                call.resolve(new JSObject());
            } catch (Exception e) {
                call.reject("Couldn't download the update", e);
            }
        }).start();
    }

    /** Follows GitHub's redirect to the file and saves it, telling the page how far along it is. */
    private void download(String address, java.io.File to, int size) throws java.io.IOException {
        java.net.HttpURLConnection c = (java.net.HttpURLConnection) new java.net.URL(address).openConnection();
        c.setInstanceFollowRedirects(true);
        c.setConnectTimeout(15000);
        c.setReadTimeout(30000);
        c.setRequestProperty("Accept", "application/octet-stream");
        if (c.getResponseCode() != 200) throw new java.io.IOException("HTTP " + c.getResponseCode());
        long total = c.getContentLengthLong() > 0 ? c.getContentLengthLong() : size;
        try (InputStream in = c.getInputStream(); java.io.OutputStream out = new java.io.FileOutputStream(to)) {
            byte[] buf = new byte[64 * 1024];
            long done = 0;
            int lastPct = -1;
            for (int n; (n = in.read(buf)) > 0; ) {
                out.write(buf, 0, n);
                done += n;
                int pct = total > 0 ? (int) (done * 100 / total) : -1;
                if (pct != lastPct) {
                    lastPct = pct;
                    JSObject e = new JSObject();
                    e.put("percent", pct);
                    notifyListeners("updateProgress", e);
                }
            }
        } finally {
            c.disconnect();
        }
    }

    // ---- Photos from a phone (Settings > Appearance > Add photos), see PhotoInbox ----

    private PhotoInbox inbox;

    /** Starts the upload page on the home Wi-Fi and returns its address (for the QR code). */
    @PluginMethod
    public void startPhotoUpload(PluginCall call) {
        try {
            if (inbox == null) {
                inbox = newInbox();
            }
            String url = inbox.start();
            if (url == null) {
                call.reject("Not on Wi-Fi");
                return;
            }
            JSObject r = new JSObject();
            r.put("url", url);
            call.resolve(r);
        } catch (java.io.IOException e) {
            call.reject("Couldn't start the upload page", e);
        }
    }

    private PhotoInbox newInbox() {
        return new PhotoInbox(getContext(), (kind) -> {
            if ("connections".equals(kind)) {
                notifyListeners("connectionsChanged", new JSObject());
                return;
            }
            JSObject e = new JSObject();
            e.put("kind", kind);
            notifyListeners("photosChanged", e);
        });
    }

    // ---- Accounts connected from a phone (Settings > Widgets > Connect), see Connections ----

    /** Starts the phone page for connecting one kind of device: { kind } -> { url } (for the QR code). */
    @PluginMethod
    public void startConnect(PluginCall call) {
        try {
            if (inbox == null) inbox = newInbox();
            String url = inbox.start();
            if (url == null) {
                call.reject("Not on Wi-Fi");
                return;
            }
            String kind = call.getString("kind", "");
            JSObject r = new JSObject();
            r.put("url", url.replace("/?c=", "/connect?c=") + "&k=" + java.net.URLEncoder.encode(kind, "UTF-8"));
            call.resolve(r);
        } catch (java.io.IOException e) {
            call.reject("Couldn't start the connect page", e);
        }
    }

    /** The connected accounts, without their sign-ins: { accounts: [{ id, brand, brandName, kinds, label, added }] }. */
    @PluginMethod
    public void connections(PluginCall call) {
        try {
            JSObject r = new JSObject();
            r.put("accounts", new JSArray(Connections.get(getContext()).accounts().toString()));
            call.resolve(r);
        } catch (org.json.JSONException e) {
            call.reject("Couldn't read the connections", e);
        }
    }

    /**
     * The devices behind the widgets, from every connected account: { cameras, controls,
     * thermostats, cars, events, energy, network, errors } (see Provider.Devices). { fresh: true }
     * skips the short cache. Runs on its own thread: brands can take seconds to answer.
     */
    @PluginMethod
    public void devices(PluginCall call) {
        boolean fresh = Boolean.TRUE.equals(call.getBoolean("fresh", false));
        new Thread(() -> {
            try {
                call.resolve(new JSObject(Connections.get(getContext()).devices(fresh).toString()));
            } catch (Exception e) {
                call.reject("Couldn't read the devices", e);
            }
        }, "tvhome-devices").start();
    }

    /** One safe action on one device: { account, action, id, value } -> the brand's answer (a snapshot: { jpeg }). */
    @PluginMethod
    public void deviceAction(PluginCall call) {
        JSObject req = call.getData();
        new Thread(() -> {
            try {
                call.resolve(new JSObject(Connections.get(getContext()).act(req).toString()));
            } catch (Provider.ProviderError e) {
                call.reject(e.getMessage());
            } catch (Exception e) {
                call.reject("That didn't work. Try again.", e);
            }
        }, "tvhome-device-action").start();
    }

    /** Forgets one account: { id }. */
    @PluginMethod
    public void disconnect(PluginCall call) {
        if (Connections.get(getContext()).remove(call.getString("id", ""))) notifyListeners("connectionsChanged", new JSObject());
        call.resolve();
    }

    @PluginMethod
    public void stopPhotoUpload(PluginCall call) {
        if (inbox != null) inbox.stop();
        call.resolve();
    }

    /** Removes one photo: { kind: 'reel' | 'wallpaper', name }. */
    @PluginMethod
    public void removePhoto(PluginCall call) {
        String kind = call.getString("kind", "reel");
        boolean gone = PhotoInbox.remove(PhotoInbox.folder(getContext(), kind), call.getString("name"));
        if (gone) {
            JSObject e = new JSObject();
            e.put("kind", kind);
            notifyListeners("photosChanged", e);
        }
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        if (inbox != null) inbox.stop();
        super.handleOnDestroy();
    }

    /** The <name>.bg.jpg pictures (and <name>.subject.png, if any) in one of the app's folders, by name, at most 10. */
    private JSArray listPhotos(String folder) {
        JSArray list = new JSArray();
        java.io.File dir = getContext().getExternalFilesDir(folder);
        java.io.File[] files = dir == null ? null : dir.listFiles();
        if (files == null) return list;
        java.util.Arrays.sort(files);
        for (java.io.File f : files) {
            String n = f.getName();
            if (!n.endsWith(".bg.jpg")) continue;
            String name = n.substring(0, n.length() - ".bg.jpg".length());
            JSObject o = new JSObject();
            o.put("name", name);
            o.put("bg", f.getAbsolutePath());
            java.io.File subj = new java.io.File(dir, name + ".subject.png");
            if (subj.exists()) o.put("subject", subj.getAbsolutePath());
            list.put(o);
            if (list.length() == 10) break;
        }
        return list;
    }

    @PluginMethod
    public void openRecommendation(PluginCall call) {
        String key = call.getString("key");
        StatusBarNotification sbn = key == null ? null : RecsListener.RECS.get(key);
        PendingIntent intent = sbn == null ? null : sbn.getNotification().contentIntent;
        if (intent == null) {
            call.reject("Recommendation not found");
            return;
        }
        try {
            intent.send();
            call.resolve();
        } catch (PendingIntent.CanceledException e) {
            call.reject("Recommendation expired");
        }
    }

    private boolean hasNotificationAccess() {
        String enabled = Settings.Secure.getString(getContext().getContentResolver(), "enabled_notification_listeners");
        ComponentName me = new ComponentName(getContext(), RecsListener.class);
        return enabled != null && enabled.contains(me.flattenToString());
    }

    /** The title's picture: its background image if we may read it, else the notification's own image. */
    private String poster(StatusBarNotification sbn) {
        String cacheKey = sbn.getKey() + "@" + sbn.getPostTime();
        String cached = imageCache.get(cacheKey);
        if (cached != null) return cached;
        Notification n = sbn.getNotification();
        Bitmap bmp = null;
        String uri = n.extras.getString("android.backgroundImageUri");
        // web pictures (Amazon, Tubi) come at full TV size (up to 1920 x 1080) for a 240 x 135 card:
        // shrinking them while the row scrolls froze the Fire TV, so fetch and shrink them once here
        if (uri != null && (uri.startsWith("https://") || uri.startsWith("http://"))) {
            String small = imageCache.get(uri);
            if (small == null) {
                small = downloadSmall(uri);
                if (small == null) return uri; // couldn't: the screen loads the big one itself
                imageCache.put(uri, small);
            }
            return small;
        }
        if (uri != null) {
            try (InputStream in = getContext().getContentResolver().openInputStream(Uri.parse(uri))) {
                BitmapFactory.Options o = new BitmapFactory.Options();
                o.inSampleSize = 2;
                bmp = BitmapFactory.decodeStream(in, null, o);
            } catch (Exception ignored) {
                // the app doesn't share it with us
            }
        }
        if (bmp == null) {
            Object big = n.extras.get(Notification.EXTRA_PICTURE);
            if (big instanceof Bitmap) bmp = (Bitmap) big;
        }
        if (bmp == null) {
            Icon large = n.getLargeIcon();
            Drawable d = large == null ? null : large.loadDrawable(getContext());
            if (d != null) bmp = toBitmap(d);
        }
        if (bmp == null) return null;
        String data = toJpeg(bmp, POSTER_W, POSTER_H);
        imageCache.put(cacheKey, data);
        return data;
    }

    // twice the card's size on screen (240 x 135), so it stays sharp when the focused card grows
    private static final int POSTER_W = 400, POSTER_H = 225;

    /** A web poster as a small JPEG data URL, or null. Decodes at a fraction of its size. */
    private static String downloadSmall(String url) {
        java.net.HttpURLConnection c = null;
        try {
            c = (java.net.HttpURLConnection) new java.net.URL(url).openConnection();
            c.setConnectTimeout(4000);
            c.setReadTimeout(6000);
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            try (InputStream in = c.getInputStream()) {
                byte[] b = new byte[16384];
                for (int r; (r = in.read(b)) > 0; ) buf.write(b, 0, r);
            }
            byte[] bytes = buf.toByteArray();
            BitmapFactory.Options o = new BitmapFactory.Options();
            o.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(bytes, 0, bytes.length, o);
            int sample = 1;
            while (o.outWidth / (sample * 2) >= POSTER_W && o.outHeight / (sample * 2) >= POSTER_H) sample *= 2;
            o = new BitmapFactory.Options();
            o.inSampleSize = sample;
            Bitmap bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.length, o);
            return bmp == null ? null : toJpeg(bmp, POSTER_W, POSTER_H);
        } catch (Exception e) {
            return null;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private static Bitmap toBitmap(Drawable d) {
        if (d instanceof BitmapDrawable && ((BitmapDrawable) d).getBitmap() != null) return ((BitmapDrawable) d).getBitmap();
        int w = d.getIntrinsicWidth() > 0 ? d.getIntrinsicWidth() : 480;
        int h = d.getIntrinsicHeight() > 0 ? d.getIntrinsicHeight() : 270;
        Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(bmp);
        d.setBounds(0, 0, w, h);
        d.draw(c);
        return bmp;
    }

    private static String toJpeg(Bitmap bmp, int maxW, int maxH) {
        float scale = Math.min(1f, Math.min((float) maxW / bmp.getWidth(), (float) maxH / bmp.getHeight()));
        if (scale < 1f) bmp = Bitmap.createScaledBitmap(bmp, Math.round(bmp.getWidth() * scale), Math.round(bmp.getHeight() * scale), true);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        bmp.compress(Bitmap.CompressFormat.JPEG, 82, out);
        return "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
    }

    private static String toPng(Drawable d, int maxW, int maxH) {
        Bitmap bmp;
        if (d instanceof BitmapDrawable && ((BitmapDrawable) d).getBitmap() != null) {
            bmp = ((BitmapDrawable) d).getBitmap();
        } else {
            int w = d.getIntrinsicWidth() > 0 ? d.getIntrinsicWidth() : maxW;
            int h = d.getIntrinsicHeight() > 0 ? d.getIntrinsicHeight() : maxH;
            bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
            Canvas c = new Canvas(bmp);
            d.setBounds(0, 0, w, h);
            d.draw(c);
        }
        float scale = Math.min(1f, Math.min((float) maxW / bmp.getWidth(), (float) maxH / bmp.getHeight()));
        if (scale < 1f) {
            bmp = Bitmap.createScaledBitmap(bmp, Math.round(bmp.getWidth() * scale), Math.round(bmp.getHeight() * scale), true);
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        bmp.compress(Bitmap.CompressFormat.PNG, 100, out);
        return "data:image/png;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
    }
}
