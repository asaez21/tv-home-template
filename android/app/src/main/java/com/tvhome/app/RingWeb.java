package com.tvhome.app;

import android.util.Base64;

import org.json.JSONObject;

import java.net.URI;
import java.net.URLDecoder;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Signing in to Ring, the way Ring's own Android app does (Ring has no public API, so Ring may
 * change this). Email and password go to Ring once; Ring texts or emails a code; then Ring gives a
 * sign-in token, which is all Ale TV keeps. The password is never saved.
 *
 * Adapted from Mantel by Felix Jimenez (github.com/fjimenez77/mantel-tv-dashboard, Apache 2.0),
 * android/src/com/mantel/tv/RingWeb.java, itself based on dgreif/ring (MIT). See NOTICE.
 */
final class RingWeb {

    static final String HOST = "oauth.ring.com";
    static final String REDIRECT = "https://ring.com/signin/callback";
    static final String CLIENT = "ring_official_android";
    static final String UA = "android:com.ringapp";
    private static final SecureRandom RNG = new SecureRandom();

    /** Something went wrong; the message is shown on the phone as it is. */
    static final class RingError extends Exception {
        final boolean badCode;

        RingError(String message) {
            this(message, false);
        }

        RingError(String message, boolean badCode) {
            super(message);
            this.badCode = badCode;
        }
    }

    final String hwid;
    private final String state;
    private final String verifier;
    private final Map<String, String> cookies = new LinkedHashMap<>();
    private String csrf;
    private String authQuery;
    private String next;

    RingWeb(String hwid) {
        this.hwid = hwid;
        this.state = hex(16);
        this.verifier = b64url(rand(32));
    }

    static String hex(int n) {
        StringBuilder sb = new StringBuilder();
        for (byte x : rand(n)) sb.append(String.format("%02x", x));
        return sb.toString();
    }

    private static byte[] rand(int n) {
        byte[] b = new byte[n];
        RNG.nextBytes(b);
        return b;
    }

    private static String b64url(byte[] b) {
        return Base64.encodeToString(b, Base64.NO_WRAP | Base64.NO_PADDING | Base64.URL_SAFE);
    }

    private Http.Resp req(String pathOrUrl, String method, Map<String, String> extra, String formBody, String jsonBody, boolean sendCookies) throws Exception {
        URI u = new URI("https://" + HOST + "/").resolve(pathOrUrl);
        Map<String, String> h = new LinkedHashMap<>();
        h.put("User-Agent", UA);
        h.put("Accept", "text/html,application/json;q=0.9,*/*;q=0.8");
        if (extra != null) h.putAll(extra);
        byte[] body = null;
        if (formBody != null) {
            body = formBody.getBytes("UTF-8");
            h.put("Content-Type", "application/x-www-form-urlencoded");
        }
        if (jsonBody != null) {
            body = jsonBody.getBytes("UTF-8");
            h.put("Content-Type", "application/json");
        }
        if (sendCookies && HOST.equals(u.getHost()) && !cookies.isEmpty()) {
            StringBuilder c = new StringBuilder();
            for (Map.Entry<String, String> e : cookies.entrySet()) {
                if (c.length() > 0) c.append("; ");
                c.append(e.getKey()).append('=').append(e.getValue());
            }
            h.put("Cookie", c.toString());
        }
        Http.Resp r = Http.request(method, u.toString(), h, body, 20000);
        for (String ck : r.setCookies) {
            String pair = ck.split(";")[0];
            int i = pair.indexOf('=');
            if (i <= 0) continue;
            String name = pair.substring(0, i).trim();
            String value = pair.substring(i + 1).trim();
            if (value.isEmpty() || ck.toLowerCase().contains("max-age=0")) cookies.remove(name);
            else cookies.put(name, value);
        }
        return r;
    }

    private static boolean isRedirect(Http.Resp r) {
        return r.status >= 300 && r.status < 400 && r.location != null;
    }

    /** 1. Opens Ring's sign-in page (following its redirects) and reads its CSRF token. */
    private void open() throws Exception {
        String challenge = b64url(MessageDigest.getInstance("SHA-256").digest(verifier.getBytes("UTF-8")));
        authQuery = Http.form("client_id", CLIENT, "response_type", "code", "scope", "client", "redirect_uri", REDIRECT, "state", state,
            "prompt", "login", "code_challenge", challenge, "code_challenge_method", "S256", "hardware_id", hwid,
            "app_brand", "ring", "device_model", "Ale TV");
        Http.Resp r = req("/oauth/v2/authorize?" + authQuery, "GET", null, null, null, true);
        for (int hops = 0; isRedirect(r) && hops < 5; hops++) r = req(r.location, "GET", null, null, null, true);
        if (r.status >= 400) throw new RingError("Couldn't open Ring's sign-in page (error " + r.status + "). Try again in a minute.");
        Matcher m = Pattern.compile("[\"']csrf[-_]?token[\"']\\s*[:=]\\s*[\"']([^\"']+)[\"']", Pattern.CASE_INSENSITIVE).matcher(r.text);
        csrf = cookies.containsKey("csrf-token") ? cookies.get("csrf-token") : (m.find() ? m.group(1) : null);
        if (csrf == null) throw new RingError("Ring's sign-in page has changed, so Ale TV can't sign in right now.");
    }

    /**
     * 2. Email and password. Returns { needsCode, phone } when Ring sends a code (it nearly always
     * does), or { needsCode: false } when it doesn't; then call {@link #token()}.
     */
    JSONObject signIn(String email, String password) throws Exception {
        open();
        Http.Resp r = req("/oauth/v2/signin", "POST", null, Http.form("username", email, "password", password, "csrf-token", csrf), null, true);
        JSONObject b = r.json != null ? r.json : new JSONObject();
        if (r.status == 412 || b.has("tsv_state") || b.has("next_time_in_secs") || (r.location != null && r.location.contains("/2fa"))) {
            return new JSONObject().put("needsCode", true).put("phone", b.optString("phone", ""));
        }
        if (r.status == 401 || r.status == 400) throw new RingError("Ring didn't accept that email and password.");
        if (r.status == 429) throw new RingError("Ring has had too many sign-in tries. Wait a few minutes, then try again.");
        if (r.status >= 400) throw new RingError("Ring sign-in didn't work (error " + r.status + ").");
        return new JSONObject().put("needsCode", false);
    }

    /** 3. The code Ring texted or emailed. */
    void verify(String code) throws Exception {
        Http.Resp r = req("/oauth/v2/2fa/verify", "POST", null, Http.form("2fa_code", code, "csrf-token", csrf, "remember_me", "false"), null, true);
        if (r.status == 400 || r.status == 401) throw new RingError("That code is wrong or has run out. Check it and try again.", true);
        if (r.status >= 400) throw new RingError("Ring couldn't check the code (error " + r.status + ").");
        JSONObject b = r.json != null ? r.json : new JSONObject();
        next = r.location != null ? r.location
            : b.has("redirect_uri") ? b.optString("redirect_uri")
            : b.has("redirect") ? b.optString("redirect")
            : b.has("next") ? b.optString("next")
            : b.has("location") ? b.optString("location") : null;
    }

    private static Map<String, String> query(String url) throws Exception {
        Map<String, String> q = new LinkedHashMap<>();
        int i = url.indexOf('?');
        if (i < 0) return q;
        for (String kv : url.substring(i + 1).split("&")) {
            int e = kv.indexOf('=');
            if (e > 0) q.put(URLDecoder.decode(kv.substring(0, e), "UTF-8"), URLDecoder.decode(kv.substring(e + 1), "UTF-8"));
        }
        return q;
    }

    /** 4. Follows Ring back to its callback for the one-time ?code=, then 5. trades it for tokens. */
    JSONObject token() throws Exception {
        List<String> starts = new ArrayList<>();
        if (next != null) starts.add(next);
        starts.add("/oauth/v2/authorize");
        starts.add("/oauth/v2/authorize?" + authQuery);
        int last = 0;
        for (String start : starts) {
            String url = start;
            for (int hops = 0; hops <= 5; hops++) {
                Http.Resp r = req(url, "GET", null, null, null, true);
                last = r.status;
                if (!isRedirect(r)) {
                    Matcher m = Pattern.compile("signin/callback\\?[^\"'\\s<>]*").matcher(r.text);
                    if (m.find()) {
                        Map<String, String> q = query("https://ring.com/" + m.group().replace("&amp;", "&"));
                        if (q.containsKey("code")) return exchange(q);
                    }
                    break;
                }
                Map<String, String> q = query(new URI("https://" + HOST + "/").resolve(r.location).toString());
                if (q.containsKey("code")) return exchange(q);
                url = r.location;
            }
        }
        throw new RingError("Ring didn't finish signing in (error " + last + "). Try again.");
    }

    private JSONObject exchange(Map<String, String> q) throws Exception {
        if (q.containsKey("state") && !state.equals(q.get("state"))) throw new RingError("Ring's answer didn't match. Try again.");
        Map<String, String> h = new LinkedHashMap<>();
        h.put("Accept", "application/json");
        h.put("hardware_id", hwid);
        Http.Resp t = req("/oauth/token", "POST", h, Http.form("client_id", CLIENT, "grant_type", "authorization_code", "code", q.get("code"),
            "code_verifier", verifier, "redirect_uri", REDIRECT), null, false);
        if (t.status >= 400 || t.json == null || !t.json.has("refresh_token")) throw new RingError("Ring didn't hand over a sign-in (error " + t.status + ").");
        return t.json;
    }

    /** A fresh access token from the saved refresh token. Ring usually sends a new refresh token too: keep it. */
    static JSONObject refresh(String refreshToken, String hwid) throws Exception {
        Map<String, String> h = new LinkedHashMap<>();
        h.put("Accept", "application/json");
        h.put("hardware_id", hwid);
        h.put("2fa-support", "true");
        String body = new JSONObject().put("client_id", CLIENT).put("scope", "client").put("grant_type", "refresh_token")
            .put("refresh_token", refreshToken).toString();
        Http.Resp r = new RingWeb(hwid).req("/oauth/token", "POST", h, null, body, false);
        if (r.status >= 400 || r.json == null || !r.json.has("access_token")) throw new RingError("Ring sign-in has run out. Connect Ring again.");
        return r.json;
    }
}
