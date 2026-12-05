package com.tvhome.app;

import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Ring doorbells and cameras: the camera list and snapshots. Sign-in: RingWeb.java. Live video
 * isn't here (yet).
 *
 * Adapted from Mantel by Felix Jimenez (github.com/fjimenez77/mantel-tv-dashboard, Apache 2.0),
 * HomeScreen/js/cams.js and android/src/com/mantel/tv/Overlay.java. See NOTICE.
 */
final class ProviderRing extends Provider {

    @Override
    List<Brand> brands() {
        return Collections.singletonList(new Brand("ring", "Ring", new String[] { "cameras" },
            "Your Ring email and password are used once to sign in. Ale TV keeps only the sign-in Ring gives back, never your password.",
            EMAIL_PASSWORD, true));
    }

    @Override
    Step connect(String brand, String step, JSONObject fields, String code, Pending pending) throws Exception {
        if ("start".equals(step)) {
            String email = fields.optString("email").trim();
            String password = fields.optString("password");
            if (email.isEmpty() || password.isEmpty()) throw new ProviderError("Enter your Ring email and password.");
            RingWeb session = new RingWeb(fields.optString("_hwid"));
            JSONObject r = signIn(session, email, password);
            if (r.optBoolean("needsCode")) {
                pending.session = session;
                pending.label = email;
                String phone = r.optString("phone");
                return Step.code("Ring sent you a code" + (phone.isEmpty() ? "" : " (" + phone + ")") + ". Enter it here.");
            }
            return Step.done(email, secret(token(session), session.hwid));
        }
        RingWeb session = (RingWeb) pending.session;
        if (session == null) throw new ProviderError("Start again with your email and password.");
        try {
            session.verify(code.replaceAll("\\s", ""));
        } catch (RingWeb.RingError e) {
            throw new ProviderError(e.getMessage(), e.badCode, false);
        }
        JSONObject token = token(session);
        pending.session = null;
        return Step.done(pending.label, secret(token, session.hwid));
    }

    private static JSONObject signIn(RingWeb session, String email, String password) throws Exception {
        try {
            return session.signIn(email, password);
        } catch (RingWeb.RingError e) {
            throw new ProviderError(e.getMessage());
        }
    }

    private static JSONObject token(RingWeb session) throws Exception {
        try {
            return session.token();
        } catch (RingWeb.RingError e) {
            throw new ProviderError(e.getMessage());
        }
    }

    static JSONObject secret(JSONObject token, String hwid) throws Exception {
        return new JSONObject()
            .put("refresh", token.optString("refresh_token"))
            .put("access", token.optString("access_token"))
            .put("accessExp", System.currentTimeMillis() + (token.optLong("expires_in", 3600) - 60) * 1000)
            .put("hwid", hwid);
    }

    // ---- reading: adapted from Mantel's HomeScreen/js/cams.js (ringToken, ringApi, ringLoadDevices, ringSnapshot)
    // and android/src/com/mantel/tv/Server.java (ringAccessToken) / Overlay.java (snapshot fetch).

    static final String API = "https://api.ring.com/clients_api";
    static final String SNAPS = "https://app-snaps.ring.com/snapshots";
    private static final int TIMEOUT = 15000;
    /** One token refresh at a time: Ring rotates refresh tokens, so two at once would sign the TV out. */
    private static final Object TOKEN_LOCK = new Object();
    /** Access tokens Ring already knows this TV for (POST /session, once per token, like Mantel). */
    private static final Set<String> SESSIONS = Collections.synchronizedSet(new HashSet<String>());

    /** A valid access token from account.secret; refreshes (and stores the rotated tokens) when it ran out. */
    private static String accessToken(Account account, boolean force, boolean[] changed) throws Exception {
        synchronized (TOKEN_LOCK) {
            JSONObject s = account.secret;
            String access = s.optString("access");
            if (!force && !access.isEmpty() && System.currentTimeMillis() < s.optLong("accessExp")) return access;
            String refresh = s.optString("refresh");
            if (refresh.isEmpty()) throw new ProviderError("Ring isn't signed in. Connect Ring again from your phone.", false, true);
            String hwid = s.optString("hwid");
            if (hwid.isEmpty()) hwid = account.hwid;
            JSONObject tok;
            try {
                tok = RingWeb.refresh(refresh, hwid);
            } catch (RingWeb.RingError e) {
                throw new ProviderError("Ring sign-in has run out. Connect Ring again from your phone.", false, true);
            }
            s.put("access", tok.optString("access_token"));
            s.put("accessExp", System.currentTimeMillis() + (tok.optLong("expires_in", 3600) - 60) * 1000);
            if (!tok.optString("refresh_token").isEmpty()) s.put("refresh", tok.optString("refresh_token"));
            if (s.optString("hwid").isEmpty()) s.put("hwid", hwid);
            changed[0] = true;
            return s.optString("access");
        }
    }

    private static Map<String, String> headers(String token) {
        Map<String, String> h = new LinkedHashMap<>();
        h.put("Authorization", "Bearer " + token);
        h.put("User-Agent", RingWeb.UA);
        h.put("Accept", "application/json");
        return h;
    }

    /** One call to Ring's API; on 401 gets a fresh token once and tries again. */
    private static Http.Resp api(Account account, String method, String path, JSONObject body, boolean[] changed) throws Exception {
        String token = accessToken(account, false, changed);
        for (int attempt = 0; ; attempt++) {
            Map<String, String> h = headers(token);
            byte[] b = null;
            if (body != null) {
                h.put("Content-Type", "application/json");
                b = body.toString().getBytes("UTF-8");
            }
            Http.Resp r = Http.request(method, path.startsWith("http") ? path : API + path, h, b, TIMEOUT);
            if (r.status == 401 && attempt == 0) {
                token = accessToken(account, true, changed);
                continue;
            }
            if (r.status == 401) throw new ProviderError("Ring sign-in has run out. Connect Ring again from your phone.", false, true);
            if (r.status == 429) throw new ProviderError("Ring is busy with too many requests. It will try again in a minute.");
            return r;
        }
    }

    /** Tells Ring which device is calling, once per access token (Mantel does this before listing cameras). */
    private static void session(Account account, boolean[] changed) throws Exception {
        String token = accessToken(account, false, changed);
        if (SESSIONS.contains(token)) return;
        String hwid = account.secret.optString("hwid");
        if (hwid.isEmpty()) hwid = account.hwid;
        JSONObject body = new JSONObject().put("device", new JSONObject()
            .put("hardware_id", hwid)
            .put("metadata", new JSONObject().put("api_version", 11).put("device_model", "Ale TV"))
            .put("os", "android"));
        try {
            Http.Resp r = api(account, "POST", "/session", body, changed);
            if (r.status < 400) SESSIONS.add(account.secret.optString("access"));
        } catch (ProviderError e) {
            throw e;
        } catch (Exception ignored) {
            // Mantel goes on to the camera list even when this fails
        }
    }

    @Override
    boolean read(Account account, Devices out) throws Exception {
        boolean[] changed = { false };
        session(account, changed);
        Http.Resp r = api(account, "GET", "/ring_devices", null, changed);
        if (r.status >= 400) throw new ProviderError("Ring didn't send the camera list (error " + r.status + "). It will try again in a minute.");
        if (r.json == null) throw new ProviderError("Ring sent something unexpected. It will try again in a minute.");
        add(out, r.json.optJSONArray("doorbots"), "Doorbell");
        add(out, r.json.optJSONArray("authorized_doorbots"), "Shared doorbell");
        add(out, r.json.optJSONArray("stickup_cams"), "Camera");
        return changed[0];
    }

    private static void add(Devices out, JSONArray list, String kind) throws Exception {
        for (int i = 0; list != null && i < list.length(); i++) {
            JSONObject d = list.optJSONObject(i);
            if (d == null || !d.has("id")) continue;
            String id = d.optString("id");
            JSONObject cam = new JSONObject()
                .put("id", id)
                .put("name", d.optString("description", "").trim().isEmpty() ? "Ring " + id : d.optString("description").trim())
                .put("snapshot", true)
                .put("live", false);
            int battery = battery(d.opt("battery_life"));
            if (battery >= 0) cam.put("battery", battery);
            JSONObject alerts = d.optJSONObject("alerts");
            boolean online = alerts == null || !"offline".equalsIgnoreCase(alerts.optString("connection"));
            cam.put("online", online);
            String detail = kind;
            if (!online) detail += " · offline";
            else if (battery >= 0) detail += " · battery " + battery + "%";
            cam.put("detail", detail);
            out.cameras.add(cam);
        }
    }

    /** Ring sends battery_life as a number, a string, or nothing (wired cameras). */
    private static int battery(Object v) {
        if (v == null || v == JSONObject.NULL) return -1;
        try {
            int b = (int) Math.round(Double.parseDouble(String.valueOf(v).trim()));
            return b < 0 ? -1 : Math.min(b, 100);
        } catch (Exception e) {
            return -1;
        }
    }

    @Override
    JSONObject act(Account account, JSONObject req) throws Exception {
        if (!"snapshot".equals(req.optString("action"))) throw new ProviderError("That can't be done from the TV.");
        String id = req.optString("id");
        if (!id.matches("\\d+")) throw new ProviderError("That camera isn't on this Ring account any more.");
        boolean[] changed = { false };
        // Like Mantel: the newest picture ("next"), else the last stored one ("image").
        byte[] jpeg = image(account, SNAPS + "/next/" + id, changed);
        if (jpeg == null) jpeg = image(account, SNAPS + "/image/" + id, changed);
        if (jpeg == null) throw new ProviderError("This Ring camera has no picture yet. Try again in a minute.");
        return new JSONObject().put("jpeg", Base64.encodeToString(jpeg, Base64.NO_WRAP));
    }

    /** One snapshot, or null when Ring has none (Mantel treats anything under 500 bytes as none). */
    private static byte[] image(Account account, String url, boolean[] changed) throws Exception {
        String token = accessToken(account, false, changed);
        for (int attempt = 0; ; attempt++) {
            Bytes b = bytes(url, headers(token), TIMEOUT);
            if (b.status == 401 && attempt == 0) {
                token = accessToken(account, true, changed);
                continue;
            }
            if (b.status == 401) throw new ProviderError("Ring sign-in has run out. Connect Ring again from your phone.", false, true);
            if (b.status == 429) throw new ProviderError("Ring is busy with too many requests. Try again in a minute.");
            if (b.status >= 400 || b.data == null || b.data.length < 500) return null;
            return b.data;
        }
    }

    static final class Bytes {
        int status;
        byte[] data;
    }

    /**
     * A GET for a picture (Http.request reads text, which would spoil a JPEG). Follows up to 3
     * redirects, sending the sign-in only to the same host. At most 4 MB, like Mantel.
     */
    static Bytes bytes(String url, Map<String, String> headers, int timeoutMs) throws Exception {
        String host = new URL(url).getHost();
        for (int hops = 0; ; hops++) {
            HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
            try {
                c.setInstanceFollowRedirects(false);
                c.setConnectTimeout(timeoutMs);
                c.setReadTimeout(timeoutMs);
                c.setUseCaches(false);
                boolean sameHost = host.equalsIgnoreCase(c.getURL().getHost());
                if (headers != null) for (Map.Entry<String, String> h : headers.entrySet()) {
                    if (sameHost || !h.getKey().equalsIgnoreCase("Authorization")) c.setRequestProperty(h.getKey(), h.getValue());
                }
                Bytes b = new Bytes();
                b.status = c.getResponseCode();
                String loc = c.getHeaderField("Location");
                if (b.status >= 300 && b.status < 400 && loc != null && hops < 3) {
                    url = new URL(c.getURL(), loc).toString();
                    continue;
                }
                if (b.status >= 400) return b;
                try (InputStream in = c.getInputStream()) {
                    ByteArrayOutputStream bo = new ByteArrayOutputStream();
                    byte[] buf = new byte[16384];
                    int n, total = 0;
                    while ((n = in.read(buf)) > 0) {
                        total += n;
                        if (total > 4_000_000) throw new ProviderError("The picture was too big to show.");
                        bo.write(buf, 0, n);
                    }
                    b.data = bo.toByteArray();
                }
                return b;
            } finally {
                c.disconnect();
            }
        }
    }
}
