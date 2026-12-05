package com.tvhome.app;

import org.json.JSONArray;
import org.json.JSONObject;

import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Collections;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Kwikset Halo smart locks: signs in like the Kwikset app (email, password and the code Kwikset
 * sends), shows each lock locked or unlocked with its battery, and may only lock from the TV.
 * Ale TV never unlocks a door.
 *
 * Adapted from Mantel by Felix Jimenez (github.com/fjimenez77/mantel-tv-dashboard, Apache 2.0),
 * HomeScreen/js/kwikset.js, whose Kwikset Halo API details come from aiokwikset by explosivo22
 * (github.com/explosivo22/aiokwikset). See NOTICE.
 */
final class ProviderKwikset extends Provider {

    private static final String BASE = "https://app-endpoint.prod.kwikset.com/";
    private static final int TIMEOUT = 20000;

    /** Id tokens live only in memory, per account. */
    private static final Map<String, Tokens> TOKENS = new ConcurrentHashMap<>();
    /** deviceid -> serial number (lock commands go to the serial), filled by read. */
    private static final Map<String, String> SERIALS = new ConcurrentHashMap<>();

    private static final class Tokens {
        String id;
        String id2; // us-west-2 region, when Kwikset hands one back
        long exp;
    }

    /** A sign-in waiting for the code (held in memory only for that step). */
    private static final class Waiting {
        String email;
        String password;
        String session;
        String medium;
    }

    @Override
    List<Brand> brands() {
        return Collections.singletonList(new Brand("kwikset", "Kwikset", new String[] { "locks" },
            "For Halo Wi-Fi locks. Your Kwikset email and password are used once to sign in; Ale TV keeps only the sign-in Kwikset gives back. The TV can lock a door, never unlock it.",
            EMAIL_PASSWORD, true));
    }

    // ---- sign-in ----

    @Override
    Step connect(String brand, String step, JSONObject fields, String code, Pending pending) throws Exception {
        if ("start".equals(step)) {
            pending.session = null;
            String email = fields.optString("email").trim();
            String password = fields.optString("password");
            if (email.isEmpty() || password.isEmpty()) throw new ProviderError("Enter your Kwikset email and password.");
            Http.Resp r = post("auth/login", new JSONObject().put("username", email).put("password", password), null);
            JSONObject j = r.json;
            if (r.status >= 400 || j == null) throw new ProviderError(error(j, "Kwikset didn't accept that email and password."));
            if (!j.optString("challengename").isEmpty()) {
                List<String> media = new ArrayList<>();
                Object med = j.opt("medium");
                if (med instanceof String) media.add((String) med);
                else if (med instanceof JSONArray) for (int i = 0; i < ((JSONArray) med).length(); i++) media.add(((JSONArray) med).optString(i));
                boolean phoneVerified = "true".equalsIgnoreCase(String.valueOf(j.opt("isphoneverified")));
                String medium = media.contains("phone") && (phoneVerified || media.size() == 1) ? "phone" : "email";
                Waiting w = new Waiting();
                w.email = email;
                w.password = password;
                w.session = j.optString("session");
                w.medium = medium;
                pending.session = w;
                pending.label = email;
                String suffix = j.optString("phonenumbersuffix");
                return Step.code("Kwikset sent you a code by " + ("phone".equals(medium)
                    ? "text" + (suffix.isEmpty() ? "" : " (to the number ending " + suffix + ")")
                    : "email") + ". Enter it here.");
            }
            JSONObject secret = new JSONObject().put("email", email);
            if (applyTokens(null, secret, j) == null) throw new ProviderError("Kwikset didn't finish the sign-in. Try again.");
            return Step.done(email, secret);
        }
        if (!(pending.session instanceof Waiting)) throw new ProviderError("Start again with your email and password.");
        Waiting w = (Waiting) pending.session;
        Http.Resp r = post("auth/mfa/verify", new JSONObject()
            .put("code", code == null ? "" : code.replaceAll("\\s", ""))
            .put("session", w.session)
            .put("username", w.email)
            .put("password", w.password)
            .put("medium", w.medium), null);
        JSONObject j = r.json;
        if (r.status >= 400 || j == null) throw new ProviderError(error(j, "That code didn't work. Check it and try again."), true, false);
        if (!j.optString("challengename").isEmpty()) {
            if (!j.optString("session").isEmpty()) w.session = j.optString("session");
            throw new ProviderError("That code was wrong or ran out. Try again.", true, false);
        }
        JSONObject secret = new JSONObject().put("email", w.email);
        if (applyTokens(null, secret, j) == null) throw new ProviderError("Kwikset didn't finish the sign-in. Start again.");
        pending.session = null;
        return Step.done(w.email, secret);
    }

    /**
     * Takes Kwikset's { region: { idtoken, refreshtoken } } answer: the id tokens go to memory (for
     * accountId, when known), the refresh tokens to the secret. Returns null when there are no tokens.
     */
    private static Tokens applyTokens(String accountId, JSONObject secret, JSONObject j) throws Exception {
        JSONObject m = unwrap(j);
        if (m == null) return null;
        JSONObject p = m.optJSONObject("us-east-1"), b = m.optJSONObject("us-west-2");
        if (p == null || p.optString("idtoken").isEmpty()) return null;
        Tokens t = new Tokens();
        t.id = p.optString("idtoken");
        t.exp = jwtExp(t.id) - 120000;
        t.id2 = b == null || b.optString("idtoken").isEmpty() ? null : b.optString("idtoken");
        if (!p.optString("refreshtoken").isEmpty()) secret.put("refresh", p.optString("refreshtoken"));
        if (b != null && !b.optString("refreshtoken").isEmpty()) secret.put("refresh2", b.optString("refreshtoken"));
        if (accountId != null) TOKENS.put(accountId, t);
        return t;
    }

    // ---- reading ----

    @Override
    boolean read(Account account, Devices out) throws Exception {
        boolean[] changed = { false };
        List<JSONObject> locks = locks(account, changed);
        for (int i = 0; i < locks.size(); i++) {
            JSONObject l = locks.get(i);
            String deviceId = l.optString("deviceid");
            Http.Resp r = api(account, "GET", "devices_v2/" + URLEncoder.encode(deviceId, "UTF-8"), null, changed);
            JSONObject d = r.status < 400 ? unwrap(r.json) : null;
            if (d == null) d = new JSONObject();
            String status = String.valueOf(field(d, "doorstatus", "lockstatus", "devicestatus") == null ? "Unknown" : field(d, "doorstatus", "lockstatus", "devicestatus"));
            String lower = status.toLowerCase();
            String state = lower.startsWith("locked") ? "locked" : lower.startsWith("unlocked") ? "unlocked" : "unknown";
            String name = d.optString("devicename", l.optString("devicename", ""));
            JSONObject c = new JSONObject()
                .put("id", deviceId)
                .put("name", friendlyName(name, i, locks.size()))
                .put("type", "lock")
                .put("state", state)
                .put("label", r.status >= 400 ? "Not answering" : label(status));
            Object battery = field(d, "batterypercentage", "battery");
            if (battery instanceof Number) c.put("battery", ((Number) battery).intValue());
            else if (battery != null) {
                try {
                    c.put("battery", (int) Double.parseDouble(String.valueOf(battery)));
                } catch (NumberFormatException ignored) {
                    // no battery reading
                }
            }
            JSONArray actions = new JSONArray();
            if ("unlocked".equals(state)) actions.put("lock");
            c.put("actions", actions);
            out.controls.add(c);
        }
        return changed[0];
    }

    /** Every lock in every home on the account: { deviceid, serialnumber, devicename }. */
    private static List<JSONObject> locks(Account account, boolean[] changed) throws Exception {
        Http.Resp r = api(account, "GET", "users/me/homes?top=200", null, changed);
        if (r.status >= 400 || r.json == null) throw new ProviderError("Kwikset isn't answering right now (HTTP " + r.status + ").");
        JSONArray homes = r.json.optJSONArray("data");
        List<JSONObject> list = new ArrayList<>();
        if (homes != null) for (int i = 0; i < homes.length(); i++) {
            JSONObject h = homes.optJSONObject(i);
            if (h == null || h.optString("homeid").isEmpty()) continue;
            Http.Resp r2 = api(account, "GET", "homes/" + URLEncoder.encode(h.optString("homeid"), "UTF-8") + "/devices", null, changed);
            if (r2.status >= 400 || r2.json == null) continue;
            JSONArray devs = r2.json.optJSONArray("data");
            if (devs != null) for (int k = 0; k < devs.length(); k++) {
                JSONObject d = devs.optJSONObject(k);
                if (d == null || d.optString("deviceid").isEmpty()) continue;
                String serial = d.optString("serialnumber", "");
                SERIALS.put(d.optString("deviceid"), serial.isEmpty() ? d.optString("deviceid") : serial);
                list.add(d);
            }
        }
        return list;
    }

    // ---- doing ----

    @Override
    JSONObject act(Account account, JSONObject req) throws Exception {
        // Only ever "lock": Ale TV doesn't unlock doors from the TV.
        if (!"lock".equals(req.optString("action"))) throw new ProviderError("That can't be done from the TV.");
        boolean[] changed = { false };
        String deviceId = req.optString("id");
        String serial = SERIALS.get(deviceId);
        if (serial == null) {
            locks(account, changed);
            serial = SERIALS.get(deviceId);
        }
        if (serial == null) throw new ProviderError("That lock isn't on this Kwikset account any more.");
        JSONObject body = new JSONObject()
            .put("action", "lock")
            .put("source", new JSONObject().put("name", "Ale TV").put("device", "aletv").toString());
        Http.Resp r = api(account, "PATCH", "devices/" + URLEncoder.encode(serial, "UTF-8") + "/status", body, changed);
        if (r.status >= 400) throw new ProviderError("Kwikset didn't take the command (HTTP " + r.status + "). Try again.");
        return new JSONObject();
    }

    // ---- API ----

    private static Http.Resp post(String path, JSONObject body, Map<String, String> extra) throws Exception {
        Map<String, String> h = new HashMap<>();
        h.put("Content-Type", "application/json");
        h.put("Accept", "application/json");
        if (extra != null) h.putAll(extra);
        return Http.request("POST", BASE + path, h, body.toString().getBytes("UTF-8"), TIMEOUT);
    }

    /** One API call with a fresh id token; on 401 gets a new token and tries once more. */
    private static Http.Resp api(Account account, String method, String path, JSONObject body, boolean[] changed) throws Exception {
        for (int attempt = 0; ; attempt++) {
            Tokens t = token(account, changed);
            Map<String, String> h = new HashMap<>();
            h.put("Authorization", "Bearer " + t.id);
            if (t.id2 != null) h.put("AuthorizationSecondary", "Bearer " + t.id2);
            h.put("Accept", "application/json");
            if (body != null) h.put("Content-Type", "application/json");
            Http.Resp r = Http.request(method, BASE + path, h, body == null ? null : body.toString().getBytes("UTF-8"), TIMEOUT);
            if (r.status == 401 && attempt == 0) {
                TOKENS.remove(account.id);
                continue;
            }
            if (r.status == 401) throw new ProviderError("Kwikset signed Ale TV out. Connect it again.", false, true);
            return r;
        }
    }

    private static Tokens token(Account account, boolean[] changed) throws Exception {
        Tokens t = TOKENS.get(account.id);
        if (t != null && System.currentTimeMillis() < t.exp) return t;
        JSONObject s = account.secret;
        String refresh = s.optString("refresh");
        if (refresh.isEmpty()) throw new ProviderError("Kwikset isn't signed in. Connect it again.", false, true);
        Map<String, String> extra = new HashMap<>();
        if (!s.optString("email").isEmpty()) extra.put("email", s.optString("email"));
        JSONObject body = new JSONObject().put("refreshtoken", refresh)
            .put("refreshtokensecondary", s.optString("refresh2").isEmpty() ? JSONObject.NULL : s.optString("refresh2"));
        Http.Resp r = post("auth/token/refresh", body, extra);
        if (r.status == 400 || r.status == 401 || r.status == 403) {
            throw new ProviderError("The Kwikset sign-in ran out. Connect it again.", false, true);
        }
        String before = s.optString("refresh") + "|" + s.optString("refresh2");
        Tokens fresh = r.status >= 400 || r.json == null || !r.json.optString("challengename").isEmpty()
            ? null : applyTokens(account.id, s, r.json);
        if (fresh == null) throw new ProviderError("Kwikset isn't answering right now (HTTP " + r.status + ").");
        if (!before.equals(s.optString("refresh") + "|" + s.optString("refresh2"))) changed[0] = true;
        return fresh;
    }

    // ---- helpers ----

    /** Kwikset wraps answers in { data: … } (an object or a one-item array). */
    private static JSONObject unwrap(JSONObject j) {
        if (j == null) return null;
        if (!j.has("data")) return j;
        Object d = j.opt("data");
        if (d instanceof JSONArray) return ((JSONArray) d).optJSONObject(0);
        if (d instanceof JSONObject) return (JSONObject) d;
        return null;
    }

    /** The first of these keys present in o, ignoring case. */
    private static Object field(JSONObject o, String... names) {
        if (o == null) return null;
        for (Iterator<String> it = o.keys(); it.hasNext(); ) {
            String k = it.next();
            for (String n : names) if (k.equalsIgnoreCase(n) && !o.isNull(k)) return o.opt(k);
        }
        return null;
    }

    private static String error(JSONObject j, String fallback) {
        if (j == null) return fallback;
        Object e = j.has("error") ? j.opt("error") : j;
        if (e instanceof String && !((String) e).isEmpty()) return (String) e;
        if (e instanceof JSONObject) {
            String m = ((JSONObject) e).optString("message", ((JSONObject) e).optString("Message", ""));
            if (!m.isEmpty()) return m;
        }
        return fallback;
    }

    /** When the id token runs out (the JWT's exp), or in 50 minutes if it can't be read. */
    private static long jwtExp(String jwt) {
        try {
            String[] parts = jwt.split("\\.");
            JSONObject claims = new JSONObject(new String(Base64.getUrlDecoder().decode(parts[1]), "UTF-8"));
            return claims.getLong("exp") * 1000;
        } catch (Exception e) {
            return System.currentTimeMillis() + 50 * 60000;
        }
    }

    /** Kwikset's name, unless it's a code like "8900FRONT". */
    private static String friendlyName(String name, int index, int count) {
        if (!name.isEmpty() && !(name.matches("^[A-Z0-9_\\-]+$") && name.matches(".*\\d.*"))) return name;
        return count == 1 ? "Front door" : "Lock " + (index + 1);
    }

    private static String label(String status) {
        if (status.isEmpty()) return "Unknown";
        return status.substring(0, 1).toUpperCase() + status.substring(1).toLowerCase();
    }
}
