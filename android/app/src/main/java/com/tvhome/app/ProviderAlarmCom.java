package com.tvhome.app;

import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.net.URLEncoder;
import java.util.Collections;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Alarm.com: alarm systems from the many alarm companies that run on Alarm.com (Guardian
 * Protection, ADT-style dealers…). Alarm.com has no public API and no refresh token, so this signs
 * in the way the alarm.com website does (a cookie session), keeps it alive while the TV reads it,
 * and remembers this TV for the 2-step code ("trusted device" cookie). When the web session runs
 * out anyway (TV off for hours), it signs in again quietly with the username and password kept in
 * the account; only a brand-new 2-step code needs the phone again.
 *
 * The alarm is status only, like in Mantel: no arming or disarming from the TV.
 *
 * Adapted from Mantel by Felix Jimenez (github.com/fjimenez77/mantel-tv-dashboard, Apache 2.0),
 * android/src/com/mantel/tv/Providers.java (the Adc class) and Server.java (keep-alive and quiet
 * sign-in again). See NOTICE.
 */
final class ProviderAlarmCom extends Provider {

    private static final String BRAND = "alarmcom";
    private static final String ADC = "https://www.alarm.com/";
    private static final String UA = "Mozilla/5.0 (Linux; Android 14) AleTV";
    private static final int TIMEOUT = 15000;
    private static final long KEEP_ALIVE_MS = 60_000;     // ping at most this often (Mantel: every minute)
    private static final long RELOGIN_GAP_MS = 120_000;   // quiet sign-in at most this often (as Mantel)

    @Override
    List<Brand> brands() {
        return Collections.singletonList(new Brand(BRAND, "Alarm.com", new String[] { "cameras", "locks" },
            "For alarm companies that run on Alarm.com, like Guardian Protection and ADT dealers (look for \"powered by Alarm.com\" in your app). "
                + "Shows the alarm, open doors, garage doors and your doorbell; the alarm is status only. "
                + "Your password is kept only on this TV so it can stay signed in.",
            new String[][] { { "username", "Alarm.com username", "text" }, { "password", "Password", "password" } }, true));
    }

    // ---- signing in ----

    @Override
    Step connect(String brand, String step, JSONObject fields, String code, Pending pending) throws Exception {
        if ("start".equals(step)) {
            String user = fields.optString("username").trim();
            String pass = fields.optString("password");
            if (user.isEmpty() || pass.isEmpty()) throw new ProviderError("Enter your Alarm.com username and password.");
            Session s = new Session(new JSONObject());
            JSONObject r = s.login(user, pass);
            s.s.put("user", user).put("pass", pass); // kept on this TV only, to sign in again quietly
            if (r.optBoolean("needsCode")) {
                pending.session = s;
                pending.label = user;
                String via = r.optString("via");
                return Step.code("app".equals(via) ? "Enter the code from your authenticator app."
                    : "Alarm.com sent you a code by " + ("sms".equals(via) ? "text" : "email") + ". Enter it here.");
            }
            return Step.done(user, s.secret());
        }
        Session s = pending.session instanceof Session ? (Session) pending.session : null;
        if (s == null) throw new ProviderError("Start again with your username and password.");
        s.verify(code == null ? "" : code.replaceAll("\\s", ""));
        pending.session = null;
        return Step.done(pending.label, s.secret());
    }

    // ---- reading ----

    @Override
    boolean read(Account account, Devices out) throws Exception {
        synchronized (account.secret) {
            String before = account.secret.toString();
            Session s = new Session(account.secret);
            JSONObject st;
            try {
                if (!s.ok()) throw new Expired();
                s.keepAliveIfDue();
                st = s.state();
            } catch (Expired e) {
                s.relogin();
                try {
                    st = s.state();
                } catch (Expired again) {
                    throw new ProviderError("Alarm.com signed this TV out. Trying again in a minute.");
                }
            }
            fill(st, out);
            return !before.equals(account.secret.toString());
        }
    }

    private static final String[] PARTITION = { "unknown", "disarmed", "armed", "armed", "armed" };
    private static final String[] PARTITION_LABEL = { "Unknown", "Off", "Armed (stay)", "Armed (away)", "Armed (night)" };

    private static void fill(JSONObject st, Devices out) throws Exception {
        // open doors and windows go into the alarm's label
        int open = 0;
        JSONArray sensors = st.optJSONArray("sensors");
        for (int i = 0; sensors != null && i < sensors.length(); i++) {
            JSONObject x = sensors.getJSONObject(i);
            if (x.optInt("state", 0) == 2) open++; // 2 = Open
        }
        String openLabel = open == 0 ? "" : " · " + open + (open == 1 ? " door or window open" : " doors or windows open");

        JSONArray parts = st.optJSONArray("partitions");
        for (int i = 0; parts != null && i < parts.length(); i++) {
            JSONObject p = parts.getJSONObject(i);
            int s = p.optInt("state", 0);
            boolean alarming = p.optBoolean("needsClearIssuesPrompt", false) || p.optBoolean("isAlarming", false);
            String label = alarming ? "Alarm!" : (s >= 0 && s < PARTITION_LABEL.length ? PARTITION_LABEL[s] : "Unknown");
            out.controls.add(new JSONObject()
                .put("id", "partition:" + p.optString("id"))
                .put("name", p.optString("description", "Alarm"))
                .put("type", "alarm")
                .put("state", s >= 0 && s < PARTITION.length ? PARTITION[s] : "unknown")
                .put("label", label + openLabel)
                .put("actions", new JSONArray())); // status only (as Mantel): arm and disarm at the keypad or in the app
        }

        JSONArray locks = st.optJSONArray("locks");
        for (int i = 0; locks != null && i < locks.length(); i++) {
            JSONObject l = locks.getJSONObject(i);
            int s = l.optInt("state", 0); // 1 locked, 2 unlocked
            String state = s == 1 ? "locked" : s == 2 ? "unlocked" : "unknown";
            JSONObject c = new JSONObject()
                .put("id", "lock:" + l.optString("id"))
                .put("name", l.optString("description", "Lock"))
                .put("type", "lock")
                .put("state", state)
                .put("label", s == 1 ? "Locked" : s == 2 ? "Unlocked" : "Unknown")
                .put("actions", s == 2 ? new JSONArray().put("lock") : new JSONArray());
            if (l.optBoolean("lowBattery", false) || l.optBoolean("criticalBattery", false)) c.put("label", c.optString("label") + " · battery low");
            out.controls.add(c);
        }

        JSONArray garages = st.optJSONArray("garages");
        for (int i = 0; garages != null && i < garages.length(); i++) {
            JSONObject g = garages.getJSONObject(i);
            int s = g.optInt("state", 0); // 1 open, 2 closed (as Mantel)
            out.controls.add(new JSONObject()
                .put("id", "garage:" + g.optString("id"))
                .put("name", g.optString("description", "Garage"))
                .put("type", "garage")
                .put("state", s == 1 ? "open" : s == 2 ? "closed" : "unknown")
                .put("label", s == 1 ? "Open" : s == 2 ? "Closed" : "Unknown")
                .put("actions", s == 1 ? new JSONArray().put("close") : new JSONArray()));
        }

        JSONArray lights = st.optJSONArray("lights");
        for (int i = 0; lights != null && i < lights.length(); i++) {
            JSONObject l = lights.getJSONObject(i);
            int s = l.optInt("state", 0); // 2 on, 3 off (0 offline)
            String state = s == 2 ? "on" : s == 3 ? "off" : "unknown";
            String label = s == 2 ? "On" : s == 3 ? "Off" : s == 0 ? "Offline" : "Unknown";
            if (s == 2 && l.optBoolean("isDimmer", false) && l.has("lightLevel")) label += " · " + l.optInt("lightLevel") + "%";
            JSONArray actions = new JSONArray();
            if (s == 2) actions.put("off");
            if (s == 3) actions.put("on");
            out.controls.add(new JSONObject()
                .put("id", "light:" + l.optString("id"))
                .put("name", l.optString("description", "Light"))
                .put("type", "light")
                .put("state", state)
                .put("label", label)
                .put("actions", actions));
        }

        JSONArray cams = st.optJSONArray("cameras");
        for (int i = 0; cams != null && i < cams.length(); i++) {
            JSONObject c = cams.getJSONObject(i);
            String name = c.optString("description", "Camera");
            String model = c.optString("deviceModel", c.optString("model", ""));
            boolean doorbell = (name + " " + model).toLowerCase().contains("doorbell");
            out.cameras.add(new JSONObject()
                .put("id", c.optString("id"))
                .put("name", name)
                .put("detail", doorbell ? "Doorbell" : "Camera")
                .put("online", !c.has("isOnline") || c.optBoolean("isOnline", true))
                .put("snapshot", true)
                .put("live", false));
        }
    }

    // ---- actions ----

    @Override
    JSONObject act(Account account, JSONObject req) throws Exception {
        String action = req.optString("action");
        String id = req.optString("id");
        synchronized (account.secret) {
            Session s = new Session(account.secret);
            if (!s.ok()) s.relogin();
            try {
                return actOnce(s, action, id);
            } catch (Expired e) {
                s.relogin();
                try {
                    return actOnce(s, action, id);
                } catch (Expired again) {
                    throw new ProviderError("Alarm.com signed this TV out. Try again in a minute.");
                }
            }
        }
    }

    private static JSONObject actOnce(Session s, String action, String id) throws Exception {
        switch (action) {
            case "snapshot":
                return new JSONObject().put("jpeg", Base64.encodeToString(fetchBytes(s.snapshotUrl(id)), Base64.NO_WRAP));
            case "lock":
                if (!id.startsWith("lock:")) break;
                s.command("web/api/devices/locks/" + enc(id.substring(5)) + "/lock", new JSONObject().put("statePollOnly", false));
                return new JSONObject();
            case "close":
                if (!id.startsWith("garage:")) break;
                s.command("web/api/devices/garageDoors/" + enc(id.substring(7)) + "/close", new JSONObject().put("statePollOnly", false));
                return new JSONObject();
            case "on":
            case "off":
                if (!id.startsWith("light:")) break;
                s.command("web/api/devices/lights/" + enc(id.substring(6)) + ("on".equals(action) ? "/turnOn" : "/turnOff"),
                    new JSONObject().put("statePollOnly", false));
                return new JSONObject();
            default:
                break;
        }
        // never: unlock, open, arm or disarm (the alarm is status only)
        throw new ProviderError("That can't be done from the TV.");
    }

    private static String enc(String s) throws Exception {
        return URLEncoder.encode(s, "UTF-8");
    }

    /** The snapshot link is a token URL that loads without cookies; Http.Resp keeps text, so read bytes here. */
    private static byte[] fetchBytes(String url) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        try {
            c.setConnectTimeout(TIMEOUT);
            c.setReadTimeout(TIMEOUT);
            c.setRequestProperty("User-Agent", UA);
            if (c.getResponseCode() >= 300) throw new ProviderError("Alarm.com didn't send a picture. Try again.");
            try (InputStream is = c.getInputStream()) {
                ByteArrayOutputStream bo = new ByteArrayOutputStream();
                byte[] buf = new byte[8192];
                int n;
                while ((n = is.read(buf)) > 0) {
                    bo.write(buf, 0, n);
                    if (bo.size() > 8 * 1024 * 1024) throw new ProviderError("That picture is too big.");
                }
                return bo.toByteArray();
            }
        } finally {
            c.disconnect();
        }
    }

    // ---- the Alarm.com web session (Mantel's Adc) ----

    /** The web session ran out (HTTP 401/403); sign in again. */
    private static final class Expired extends Exception {
        Expired() {
            super("Alarm.com sign-in ran out.");
        }
    }

    /** Cookies, by name, as the browser would keep them. */
    private static final class Jar {
        final Map<String, String> c = new LinkedHashMap<>();

        String header() {
            StringBuilder sb = new StringBuilder();
            for (Map.Entry<String, String> e : c.entrySet()) {
                if (sb.length() > 0) sb.append("; ");
                sb.append(e.getKey()).append('=').append(e.getValue());
            }
            return sb.toString();
        }

        void take(Iterable<String> list) {
            for (String ck : list) {
                String pair = ck.split(";")[0];
                int i = pair.indexOf('=');
                if (i <= 0) continue;
                String n = pair.substring(0, i).trim(), v = pair.substring(i + 1).trim();
                String low = ck.toLowerCase();
                if (v.isEmpty() || low.contains("max-age=0") || low.contains("01-jan-1970") || low.contains("01 jan 1970")) c.remove(n);
                else c.put(n, v);
            }
        }

        JSONObject toJson() throws Exception {
            JSONObject o = new JSONObject();
            for (Map.Entry<String, String> e : c.entrySet()) o.put(e.getKey(), e.getValue());
            return o;
        }

        static Jar from(JSONObject o) {
            Jar j = new Jar();
            if (o != null) {
                Iterator<String> it = o.keys();
                while (it.hasNext()) {
                    String k = it.next();
                    j.c.put(k, o.optString(k));
                }
            }
            return j;
        }
    }

    private static Http.Resp req(String method, String url, Jar jar, Map<String, String> headers, String contentType, String body) throws Exception {
        Map<String, String> h = new LinkedHashMap<>();
        h.put("User-Agent", UA);
        if (headers != null) for (Map.Entry<String, String> e : headers.entrySet()) if (e.getValue() != null) h.put(e.getKey(), e.getValue());
        if (contentType != null) h.put("Content-Type", contentType);
        if (jar != null && !jar.c.isEmpty()) h.put("Cookie", jar.header());
        Http.Resp r = Http.request(method, url, h, body == null ? null : body.getBytes("UTF-8"), TIMEOUT);
        if (jar != null) jar.take(r.setCookies);
        return r;
    }

    /**
     * One Alarm.com sign-in. `s` is the account's secret, changed in place:
     * { cookies, twoFA (trusted-device cookie), userId, keepAlive (path), provider, ok,
     *   user, pass (to sign in again quietly), keptAliveAt, reloginAt }.
     */
    private static final class Session {
        final JSONObject s;
        Jar jar;
        String via;

        Session(JSONObject store) {
            s = store;
            jar = Jar.from(s.optJSONObject("cookies"));
            String t = s.optString("twoFA", "");
            if (!t.isEmpty()) jar.c.put("twoFactorAuthenticationId", t);
        }

        boolean ok() {
            return s.optBoolean("ok", false);
        }

        void save() {
            try {
                s.put("cookies", jar.toJson());
                String t = jar.c.get("twoFactorAuthenticationId");
                if (t != null) s.put("twoFA", t);
            } catch (Exception ignored) {
                // a JSON put on plain strings doesn't fail
            }
        }

        /** What the account keeps (cookies, trusted-device cookie, user id, username and password). */
        JSONObject secret() {
            save();
            return s;
        }

        Http.Resp api(String method, String path, JSONObject json) throws Exception {
            Map<String, String> h = new LinkedHashMap<>();
            h.put("Accept", "application/vnd.api+json");
            h.put("Referer", ADC + "web/system/home");
            if (jar.c.containsKey("afg")) h.put("ajaxrequestuniquekey", jar.c.get("afg"));
            Http.Resp r = req(method, ADC + path, jar, h, json != null ? "application/json; charset=utf-8" : null, json != null ? json.toString() : null);
            save();
            return r;
        }

        private static String hidden(String html, String name) {
            Matcher m = Pattern.compile("id=\"" + Pattern.quote(name) + "\"[^>]*value=\"([^\"]*)\"").matcher(html);
            if (!m.find()) {
                m = Pattern.compile("name=\"" + Pattern.quote(name) + "\"[^>]*value=\"([^\"]*)\"").matcher(html);
                if (!m.find()) return "";
            }
            return m.group(1).replace("&amp;", "&").replace("&#43;", "+").replace("&#47;", "/").replace("&#61;", "=");
        }

        /** Signs in with the website's form; answers { needsCode, via }. */
        JSONObject login(String user, String pass) throws Exception {
            jar = new Jar();
            String t = s.optString("twoFA", "");
            if (!t.isEmpty()) jar.c.put("twoFactorAuthenticationId", t);
            s.put("ok", false);
            Http.Resp r = req("GET", ADC + "login", jar, null, null, null);
            Map<String, String> f = new LinkedHashMap<>();
            for (String k : new String[] { "__VIEWSTATE", "__VIEWSTATEGENERATOR", "__EVENTVALIDATION", "__PREVIOUSPAGE" }) f.put(k, hidden(r.text, k));
            if (f.get("__VIEWSTATE").isEmpty()) throw new ProviderError("Couldn't open the Alarm.com sign-in page. Try again later.");
            f.put("ctl00$ContentPlaceHolder1$loginform$txtUserName", user);
            f.put("txtPassword", pass);
            f.put("__EVENTTARGET", "");
            f.put("__EVENTARGUMENT", "");
            f.put("__VIEWSTATEENCRYPTED", "");
            f.put("IsFromNewSite", "1");
            StringBuilder body = new StringBuilder();
            for (Map.Entry<String, String> e : f.entrySet()) {
                if (body.length() > 0) body.append('&');
                body.append(Http.form(e.getKey(), e.getValue()));
            }
            Http.Resp r2 = req("POST", ADC + "web/Default.aspx", jar, null, "application/x-www-form-urlencoded", body.toString());
            for (int hops = 0; ; hops++) {
                if (r2.location != null && r2.location.contains("m=login_fail")) throw new ProviderError("Alarm.com didn't accept that username or password.");
                if (r2.status >= 300 && r2.status < 400 && r2.location != null && hops < 5) {
                    r2 = req("GET", new URI(ADC).resolve(r2.location).toString(), jar, null, null, null);
                    continue;
                }
                break;
            }
            return identity();
        }

        JSONObject identity() throws Exception {
            Http.Resp r = api("GET", "web/api/identities/", null);
            JSONArray data = r.json == null ? null : r.json.optJSONArray("data");
            if (data == null || data.length() == 0) throw new ProviderError("Couldn't sign in to Alarm.com. Check your username and password.");
            JSONObject d = data.getJSONObject(0), a = d.optJSONObject("attributes");
            String uid = d.optString("id");
            s.put("userId", uid);
            JSONObject p = a == null ? null : a.optJSONObject("applicationSessionProperties");
            s.put("keepAlive", p == null ? "/web/KeepAlive.aspx" : p.optString("keepAliveUrl", "/web/KeepAlive.aspx"));
            s.put("provider", a == null ? "Alarm.com" : a.optString("logoName", "Alarm.com"));
            Http.Resp r2 = api("GET", "web/api/engines/twoFactorAuthentication/twoFactorAuthentications/" + uid, null);
            JSONObject at = r2.json == null || r2.json.optJSONObject("data") == null ? null : r2.json.getJSONObject("data").optJSONObject("attributes");
            if (at == null) at = new JSONObject();
            int mask = at.optInt("enabledTwoFactorTypes", 0);
            if (mask == 0 || at.optBoolean("isCurrentDeviceTrusted", false)) {
                s.put("ok", true).put("keptAliveAt", System.currentTimeMillis());
                save();
                return new JSONObject().put("needsCode", false);
            }
            via = (mask & 2) != 0 ? "sms" : (mask & 4) != 0 ? "email" : "app";
            if (!"app".equals(via)) {
                api("POST", "web/api/engines/twoFactorAuthentication/twoFactorAuthentications/" + uid
                    + "/sendTwoFactorAuthenticationCodeVia" + ("sms".equals(via) ? "Sms" : "Email"), null);
            }
            return new JSONObject().put("needsCode", true).put("via", via);
        }

        void verify(String code) throws Exception {
            if (code.isEmpty()) throw new ProviderError("Enter the code Alarm.com sent you.", true, false);
            String uid = s.optString("userId");
            int type = "sms".equals(via) ? 2 : "email".equals(via) ? 4 : 1;
            Http.Resp r = api("POST", "web/api/engines/twoFactorAuthentication/twoFactorAuthentications/" + uid + "/verifyTwoFactorCode",
                new JSONObject().put("code", code).put("typeOf2FA", type));
            if (r.status == 422 || r.status == 400) throw new ProviderError("That code didn't work. Check it and try again.", true, false);
            if (r.status >= 400) throw new ProviderError("Alarm.com couldn't check the code. Try again.");
            // remember this TV, so the next sign-in needs no code
            api("POST", "web/api/engines/twoFactorAuthentication/twoFactorAuthentications/" + uid + "/trustTwoFactorDevice",
                new JSONObject().put("deviceName", "Ale TV"));
            s.put("ok", true).put("keptAliveAt", System.currentTimeMillis());
            save();
        }

        /** Alarm.com's web session dies after a while without this (Mantel pings every minute). */
        void keepAliveIfDue() throws Exception {
            if (System.currentTimeMillis() - s.optLong("keptAliveAt", 0) < KEEP_ALIVE_MS) return;
            Map<String, String> h = new LinkedHashMap<>();
            if (jar.c.containsKey("afg")) h.put("ajaxrequestuniquekey", jar.c.get("afg"));
            Http.Resp r = req("GET", "https://www.alarm.com" + s.optString("keepAlive", "/web/KeepAlive.aspx") + "?timestamp=" + System.currentTimeMillis(),
                jar, h, null, null);
            save();
            if (r.status == 401 || r.status == 403) {
                s.put("ok", false);
                throw new Expired();
            }
            s.put("keptAliveAt", System.currentTimeMillis());
        }

        /** Signs in again quietly with the kept username and password (this TV is trusted for the code). */
        void relogin() throws Exception {
            String u = s.optString("user", ""), p = s.optString("pass", "");
            if (u.isEmpty() || p.isEmpty()) throw new ProviderError("Alarm.com signed this TV out. Connect it again from your phone.", false, true);
            if (System.currentTimeMillis() - s.optLong("reloginAt", 0) < RELOGIN_GAP_MS) {
                throw new ProviderError("Alarm.com signed this TV out. Trying again in a minute.");
            }
            s.put("reloginAt", System.currentTimeMillis());
            JSONObject r;
            try {
                r = login(u, p);
            } catch (ProviderError e) {
                if (e.getMessage() != null && e.getMessage().contains("username or password")) {
                    throw new ProviderError("Alarm.com didn't accept the saved password. Connect it again from your phone.", false, true);
                }
                throw e;
            }
            if (r.optBoolean("needsCode")) {
                s.put("ok", false);
                save();
                throw new ProviderError("Alarm.com wants a new code. Connect it again from your phone.", false, true);
            }
        }

        private JSONArray list(String path, boolean optional) throws Exception {
            Http.Resp r = api("GET", path, null);
            if (r.status == 401 || r.status == 403) {
                if (optional && ok() && r.status == 403) return new JSONArray(); // no such devices on this plan
                s.put("ok", false);
                throw new Expired();
            }
            JSONArray out = new JSONArray();
            if (r.status >= 400) {
                if (optional) return out;
                throw new ProviderError("Alarm.com isn't answering right now. Try again later.");
            }
            JSONArray d = r.json == null ? null : r.json.optJSONArray("data");
            if (d != null) for (int i = 0; i < d.length(); i++) {
                JSONObject x = d.getJSONObject(i), a = x.optJSONObject("attributes");
                if (a == null) a = new JSONObject();
                a.put("id", x.optString("id"));
                out.put(a);
            }
            return out;
        }

        /** Alarm state(s), sensors, garage doors, cameras (as Mantel), plus locks and lights. */
        JSONObject state() throws Exception {
            JSONObject st = new JSONObject()
                .put("partitions", list("web/api/devices/partitions/", false))
                .put("sensors", list("web/api/devices/sensors/", true))
                .put("garages", list("web/api/devices/garageDoors/", true))
                .put("cameras", list("web/api/video/devices/cameras/", true))
                .put("locks", list("web/api/devices/locks/", true))
                .put("lights", list("web/api/devices/lights/", true));
            s.put("keptAliveAt", System.currentTimeMillis()); // any answered call keeps the session going
            return st;
        }

        /** A fresh snapshot link (a token URL that loads without cookies). */
        String snapshotUrl(String id) throws Exception {
            Http.Resp r = api("GET", "web/api/video/snapshots/" + enc(id), null);
            if (r.status == 401) {
                s.put("ok", false);
                throw new Expired();
            }
            JSONObject d = r.json == null ? null : r.json.optJSONObject("data"), a = d == null ? null : d.optJSONObject("attributes");
            if (r.status >= 400 || a == null || a.optString("url", "").isEmpty()) throw new ProviderError("Alarm.com didn't send a picture. Try again.");
            return a.optString("url");
        }

        /** One device command (lock, close, lights). Not in Mantel: Alarm.com website's own calls. */
        void command(String path, JSONObject body) throws Exception {
            Http.Resp r = api("POST", path, body);
            if (r.status == 401) {
                s.put("ok", false);
                throw new Expired();
            }
            if (r.status == 403) throw new ProviderError("Your Alarm.com account isn't allowed to do that.");
            if (r.status >= 300) throw new ProviderError("Alarm.com didn't do that. Try again in the Alarm.com app.");
        }
    }
}
