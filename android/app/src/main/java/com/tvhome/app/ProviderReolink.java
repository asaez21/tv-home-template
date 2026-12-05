package com.tvhome.app;

import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.net.URLEncoder;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Reolink cameras and doorbells on the home network, straight from the camera's own HTTP API
 * (http://<address>/cgi-bin/api.cgi) with its own login. No cloud account.
 *
 * Reolink locks its login after a few wrong tries, so every connect, read or snapshot makes at most
 * one login attempt, and after 3 failures in a row the TV waits (1, 2, 4… up to 10 minutes) before
 * trying again. A new address, username or password starts over.
 *
 * Adapted from Mantel by Felix Jimenez (github.com/fjimenez77/mantel-tv-dashboard, Apache 2.0),
 * HomeScreen/js/cams.js (snapshot URL and back-off) and android/src/com/mantel/tv/Overlay.java. See NOTICE.
 */
final class ProviderReolink extends Provider {

    private static final int TIMEOUT = 8000; // Mantel gives the camera 6-8 s

    @Override
    List<Brand> brands() {
        return Collections.singletonList(new Brand("reolink", "Reolink", new String[] { "cameras" },
            "Uses the camera's own login on your Wi-Fi. It's kept only on this TV, because the camera asks for it every time.",
            new String[][] {
                { "address", "Camera address, like 192.168.1.50", "text" },
                { "username", "Camera username (usually admin)", "text" },
                { "password", "Camera password", "password" },
            }, true));
    }

    // ---- back-off after failed logins (Mantel's REO_BACK, kept per camera and login) ----

    private static final class Backoff {
        int fails;
        long until;
    }

    private static final Map<String, Backoff> BACKOFF = new HashMap<>();

    private static String sig(String address, String user, String pass) {
        return address + "|" + user + "|" + pass.hashCode();
    }

    private static void checkBackoff(String sig) throws ProviderError {
        synchronized (BACKOFF) {
            Backoff b = BACKOFF.get(sig);
            if (b != null && b.until > System.currentTimeMillis()) {
                long min = Math.max(1, (b.until - System.currentTimeMillis() + 59999) / 60000);
                throw new ProviderError("The camera didn't answer the last few tries, so the TV is waiting " + min
                    + " min before trying again. Check its address, username and password.");
            }
        }
    }

    private static void result(String sig, boolean ok) {
        synchronized (BACKOFF) {
            if (ok) {
                BACKOFF.remove(sig);
                return;
            }
            Backoff b = BACKOFF.get(sig);
            if (b == null) BACKOFF.put(sig, b = new Backoff());
            if (++b.fails >= 3) b.until = System.currentTimeMillis() + Math.min(600000L, 60000L << Math.min(4, b.fails - 3));
        }
    }

    // ---- the camera's API ----

    /** "192.168.1.50" from "http://192.168.1.50/anything" (keeps a :port). */
    static String host(String address) {
        return address == null ? "" : address.trim().replaceAll("^(?i)https?://", "").replaceAll("/.*$", "");
    }

    private static String url(String host, String cmd, String user, String pass) throws Exception {
        return "http://" + host + "/cgi-bin/api.cgi?cmd=" + cmd + "&channel=0&rs=" + System.currentTimeMillis()
            + "&user=" + URLEncoder.encode(user, "UTF-8") + "&password=" + URLEncoder.encode(pass, "UTF-8");
    }

    /** What went wrong, from the JSON Reolink sends instead of a picture. Null if it isn't about the login. */
    private static String loginProblem(String text) {
        String t = text == null ? "" : text.toLowerCase();
        if (t.contains("lock")) return "The camera has locked its login after wrong tries. Wait a few minutes, then check the password.";
        if (t.contains("login") || t.contains("password") || t.contains("user")) return "The camera didn't accept that username and password.";
        return null;
    }

    /** One snapshot (one login attempt). Counts toward the back-off when it fails. */
    private static byte[] snap(String host, String user, String pass) throws Exception {
        String sig = sig(host, user, pass);
        checkBackoff(sig);
        ProviderRing.Bytes b;
        try {
            b = LocalHttp.request("GET", url(host, "Snap", user, pass), null, null, TIMEOUT); // plain http, home network only
        } catch (java.io.IOException e) {
            result(sig, false);
            throw new ProviderError("Can't reach the camera at " + host + ". Check that it's on and on the same Wi-Fi as the TV.");
        }
        byte[] d = b.data;
        boolean jpeg = d != null && d.length > 500 && (d[0] & 0xff) == 0xff && (d[1] & 0xff) == 0xd8;
        if (b.status < 400 && jpeg) {
            result(sig, true);
            return d;
        }
        result(sig, false);
        String problem = loginProblem(d == null ? "" : new String(d, 0, Math.min(d.length, 2000), "UTF-8"));
        if (problem != null) throw new ProviderError(problem);
        if (b.status == 401) throw new ProviderError("The camera didn't accept that username and password.");
        throw new ProviderError("The camera at " + host + " didn't send a picture (error " + b.status
            + "). Check that HTTP is turned on in the camera's network settings.");
    }

    /**
     * The camera's name and model (GetDevInfo), or null. Only called with a login that just worked or
     * was saved, and a failure is just treated as "no name": it never blocks anything.
     */
    private static JSONObject info(String host, String user, String pass) {
        try {
            String body = new JSONArray().put(new JSONObject().put("cmd", "GetDevInfo").put("action", 0).put("param", new JSONObject())).toString();
            Map<String, String> h = new HashMap<>();
            h.put("Content-Type", "application/json");
            ProviderRing.Bytes r = LocalHttp.request("POST", url(host, "GetDevInfo", user, pass), h, body.getBytes("UTF-8"), TIMEOUT);
            String t = new String(r.data, "UTF-8").trim();
            if (r.status >= 400 || !t.startsWith("[")) return null;
            JSONObject first = new JSONArray(t).optJSONObject(0);
            if (first == null || first.optInt("code", -1) != 0) return null;
            JSONObject value = first.optJSONObject("value");
            return value == null ? null : value.optJSONObject("DevInfo");
        } catch (Exception e) {
            return null;
        }
    }

    // ---- Provider ----

    @Override
    Step connect(String brand, String step, JSONObject fields, String code, Pending pending) throws Exception {
        String host = host(fields.optString("address"));
        String user = fields.optString("username").trim();
        String pass = fields.optString("password");
        if (host.isEmpty()) throw new ProviderError("Enter the camera's address, like 192.168.1.50.");
        if (!host.matches("[A-Za-z0-9.\\-]+(:\\d{1,5})?|\\[[0-9A-Fa-f:]+\\](:\\d{1,5})?")) {
            throw new ProviderError("That address doesn't look right. Enter just the camera's address, like 192.168.1.50.");
        }
        if (user.isEmpty()) user = "admin";
        if (pass.isEmpty()) throw new ProviderError("Enter the camera's password.");
        snap(host, user, pass); // the one login attempt: throws if it didn't work
        JSONObject dev = info(host, user, pass);
        String name = dev == null ? "" : dev.optString("name").trim();
        JSONObject secret = new JSONObject()
            .put("address", host)
            .put("username", user)
            .put("password", pass)
            .put("name", name)
            .put("model", dev == null ? "" : dev.optString("model").trim());
        return Step.done(name.isEmpty() ? host : name, secret);
    }

    @Override
    boolean read(Account account, Devices out) throws Exception {
        JSONObject s = account.secret;
        String host = host(s.optString("address"));
        String user = s.optString("username", "admin");
        String pass = s.optString("password");
        if (host.isEmpty()) throw new ProviderError("This camera has no address. Connect it again from your phone.");
        String name = s.optString("name").trim();
        String model = s.optString("model").trim();
        JSONObject cam = new JSONObject()
            .put("id", "0")
            .put("name", name.isEmpty() ? (account.label == null || account.label.isEmpty() ? "Reolink camera" : account.label) : name)
            .put("snapshot", true)
            .put("live", false);
        // No login check here (that's one more login every read): the snapshot shows whether it works.
        String sig = sig(host, user, pass);
        boolean paused;
        synchronized (BACKOFF) {
            Backoff b = BACKOFF.get(sig);
            paused = b != null && b.until > System.currentTimeMillis();
        }
        cam.put("online", !paused);
        cam.put("detail", paused ? "Paused after failed logins · check its password"
            : (model.isEmpty() ? "Reolink" : "Reolink " + model) + " · " + host);
        out.cameras.add(cam);
        return false;
    }

    @Override
    JSONObject act(Account account, JSONObject req) throws Exception {
        if (!"snapshot".equals(req.optString("action"))) throw new ProviderError("That can't be done from the TV.");
        JSONObject s = account.secret;
        String host = host(s.optString("address"));
        if (host.isEmpty()) throw new ProviderError("This camera has no address. Connect it again from your phone.");
        byte[] jpeg = snap(host, s.optString("username", "admin"), s.optString("password"));
        return new JSONObject().put("jpeg", Base64.encodeToString(jpeg, Base64.NO_WRAP));
    }
}
