package com.tvhome.app;

/*
 * Adapted from Mantel by Felix Jimenez (github.com/fjimenez77/mantel-tv-dashboard, Apache 2.0),
 * HomeScreen/js/thermostat.js (and the Resideo card in HomeScreen-service/setup.html). See NOTICE.
 */

import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.net.URLDecoder;
import java.net.URLEncoder;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Resideo / Honeywell Home thermostats (T-series, Lyric…) through Resideo's official API
 * (api.honeywellhome.com). The owner makes a free app at developer.honeywellhome.com with the
 * callback URL https://127.0.0.1, pastes its Consumer Key and Secret, signs in to Resideo on the
 * phone and pastes back the address the browser ends up on (an error page that carries the code).
 *
 * The secret keeps the app's key and secret (needed to renew the sign-in) and Resideo's tokens.
 * Mantel notes this hasn't been tried on a real thermostat yet.
 */
final class ProviderResideo extends Provider {

    private static final String API = "https://api.honeywellhome.com";
    private static final String REDIRECT = "https://127.0.0.1";
    private static final int TIMEOUT = 15000;

    @Override
    List<Brand> brands() {
        return Collections.singletonList(new Brand("resideo", "Honeywell Home", new String[] { "climate" },
            "Needs a free app from developer.honeywellhome.com with the callback URL https://127.0.0.1. Ale TV keeps the app's key and the sign-in Resideo gives back, never your Resideo password.",
            new String[][] { { "key", "Consumer key", "text" }, { "secret", "Consumer secret", "password" } }, true));
    }

    // ---- sign-in ----

    @Override
    Step connect(String brand, String step, JSONObject fields, String code, Pending pending) throws Exception {
        if ("start".equals(step)) {
            String key = fields.optString("key").trim();
            String secret = fields.optString("secret").trim();
            if (key.isEmpty() || secret.isEmpty()) throw new ProviderError("Enter your Resideo app's consumer key and secret.");
            pending.session = new JSONObject().put("key", key).put("secret", secret);
            pending.label = "Honeywell Home";
            String url = API + "/oauth2/authorize?response_type=code&client_id=" + enc(key) + "&redirect_uri=" + enc(REDIRECT);
            return Step.code("Open " + url + " on your phone, sign in to Resideo and allow your thermostats. "
                + "Your browser then shows an error page: copy its whole address and paste it here.");
        }
        JSONObject app = (JSONObject) pending.session;
        if (app == null) throw new ProviderError("Start again with your Resideo app's key and secret.");
        String c = codeFrom(code);
        if (c.isEmpty()) throw new ProviderError("Paste the address your browser ended up on.", true, false);
        JSONObject secret = new JSONObject().put("key", app.optString("key")).put("secret", app.optString("secret"));
        Http.Resp r = tokenRequest(secret, Http.form("grant_type", "authorization_code", "code", c, "redirect_uri", REDIRECT));
        if (r.status == 400 || r.status == 401) {
            throw new ProviderError("Resideo didn't accept that. Sign in again and paste the new address.", true, false);
        }
        keepToken(secret, r);
        String label = pending.label;
        try {
            JSONArray locs = locations(secret);
            if (locs.length() > 0 && !locs.getJSONObject(0).optString("name").isEmpty()) label = locs.getJSONObject(0).optString("name");
        } catch (Exception ignored) {
            // the name is only for the label
        }
        pending.session = null;
        return Step.done(label, secret);
    }

    /** The code from a pasted address (…?code=…) or the bare code. */
    static String codeFrom(String s) throws Exception {
        String t = s == null ? "" : s.trim();
        Matcher m = Pattern.compile("[?&]code=([^&\\s#]+)").matcher(t);
        String c = m.find() ? m.group(1) : t;
        if (c.matches("(?s).*%[0-9A-Fa-f]{2}.*")) c = URLDecoder.decode(c, "UTF-8");
        return c;
    }

    private static Http.Resp tokenRequest(JSONObject secret, String form) throws Exception {
        String basic = Base64.encodeToString((secret.optString("key") + ":" + secret.optString("secret")).getBytes("UTF-8"), Base64.NO_WRAP);
        Map<String, String> h = new HashMap<>();
        h.put("Content-Type", "application/x-www-form-urlencoded");
        h.put("Authorization", "Basic " + basic);
        h.put("Accept", "application/json");
        return Http.request("POST", API + "/oauth2/token", h, form.getBytes("UTF-8"), TIMEOUT);
    }

    private static void keepToken(JSONObject secret, Http.Resp r) throws Exception {
        if (r.status != 200 || r.json == null || r.json.optString("access_token").isEmpty()) {
            throw new ProviderError("Resideo sign-in didn't work (error " + r.status + "). Try again in a minute.");
        }
        secret.put("access", r.json.optString("access_token"));
        secret.put("accessExp", System.currentTimeMillis() + (r.json.optLong("expires_in", 1799) - 60) * 1000);
        String refresh = r.json.optString("refresh_token");
        if (!refresh.isEmpty()) secret.put("refresh", refresh);
    }

    /** A working access token, renewing it when it has run out (or force). True in [1] when the secret changed. */
    private static String access(JSONObject secret, boolean force, boolean[] changed) throws Exception {
        if (!force && !secret.optString("access").isEmpty() && System.currentTimeMillis() < secret.optLong("accessExp")) {
            return secret.optString("access");
        }
        if (secret.optString("refresh").isEmpty()) throw new ProviderError("Honeywell Home is signed out. Connect it again.", false, true);
        Http.Resp r = tokenRequest(secret, Http.form("grant_type", "refresh_token", "refresh_token", secret.optString("refresh")));
        if (r.status == 400 || r.status == 401) {
            throw new ProviderError("The Honeywell Home sign-in ran out. Connect it again.", false, true);
        }
        keepToken(secret, r);
        changed[0] = true;
        return secret.optString("access");
    }

    /** GET (or POST) with the token, renewing it once on a 401. */
    private static Http.Resp call(JSONObject secret, String method, String url, byte[] body, boolean[] changed) throws Exception {
        for (int attempt = 0; ; attempt++) {
            Map<String, String> h = new HashMap<>();
            h.put("Authorization", "Bearer " + access(secret, attempt > 0, changed));
            h.put("Accept", "application/json");
            if (body != null) h.put("Content-Type", "application/json");
            Http.Resp r = Http.request(method, url, h, body, TIMEOUT);
            if (r.status == 401 && attempt == 0) continue;
            return r;
        }
    }

    private static JSONArray locations(JSONObject secret) throws Exception {
        return locations(secret, new boolean[1]);
    }

    private static JSONArray locations(JSONObject secret, boolean[] changed) throws Exception {
        Http.Resp r = call(secret, "GET", API + "/v2/locations?apikey=" + enc(secret.optString("key")), null, changed);
        if (r.status == 401) throw new ProviderError("The Honeywell Home sign-in ran out. Connect it again.", false, true);
        if (r.status != 200) throw new ProviderError("Honeywell Home didn't answer (error " + r.status + "). Try again in a minute.");
        try {
            return new JSONArray(r.text.trim());
        } catch (Exception e) {
            throw new ProviderError("Honeywell Home sent something unexpected. Try again in a minute.");
        }
    }

    // ---- reading ----

    @Override
    boolean read(Account account, Devices out) throws Exception {
        boolean[] changed = new boolean[1];
        JSONArray locs;
        try {
            locs = locations(account.secret, changed);
        } catch (ProviderError e) {
            if (e.signedOut || !changed[0]) throw e;
            return true; // keep the renewed sign-in; the error shows on the next reading
        } catch (java.io.IOException e) {
            if (!changed[0]) throw e;
            return true;
        }
        for (int i = 0; i < locs.length(); i++) {
            JSONObject loc = locs.optJSONObject(i);
            JSONArray devs = loc == null ? null : loc.optJSONArray("devices");
            for (int j = 0; devs != null && j < devs.length(); j++) {
                JSONObject d = devs.optJSONObject(j);
                if (d == null) continue;
                String cls = d.optString("deviceClass");
                if (!cls.isEmpty() && !"Thermostat".equals(cls)) continue;
                out.thermostats.add(thermostat(d));
            }
        }
        return changed[0];
    }

    private static JSONObject thermostat(JSONObject d) throws Exception {
        JSONObject cv = d.optJSONObject("changeableValues");
        if (cv == null) cv = new JSONObject();
        boolean f = !"Celsius".equalsIgnoreCase(d.optString("units", "Fahrenheit"));
        String unit = f ? "F" : "C";
        String mode = mode(cv.optString("mode"));
        JSONObject t = new JSONObject()
            .put("id", d.optString("deviceID"))
            .put("name", firstOf(d.optString("userDefinedDeviceName"), d.optString("name"), "Thermostat"))
            .put("unit", unit)
            .put("mode", mode);
        if (d.has("indoorTemperature") && !d.isNull("indoorTemperature")) t.put("indoor", n(round(d.optDouble("indoorTemperature"), f)));
        if (d.has("indoorHumidity") && !d.isNull("indoorHumidity")) t.put("humidity", (int) Math.round(d.optDouble("indoorHumidity")));
        Double heat = num(cv, "heatSetpoint"), cool = num(cv, "coolSetpoint");
        if ("heat".equals(mode) && heat != null) {
            double v = round(heat, f);
            t.put("target", n(v)).put("label", "Heating to " + show(v) + "°").put("canSet", true);
        } else if ("cool".equals(mode) && cool != null) {
            double v = round(cool, f);
            t.put("target", n(v)).put("label", "Cooling to " + show(v) + "°").put("canSet", true);
        } else if ("auto".equals(mode) && heat != null && cool != null) {
            t.put("label", "Keeping " + show(round(heat, f)) + "–" + show(round(cool, f)) + "°").put("canSet", false);
        } else {
            t.put("label", "off".equals(mode) ? "Off" : "Auto").put("canSet", false);
        }
        return t;
    }

    private static String mode(String m) {
        switch (m.toLowerCase()) {
            case "heat": return "heat";
            case "cool": return "cool";
            case "auto": return "auto";
            default: return "off";
        }
    }

    // ---- actions ----

    @Override
    JSONObject act(Account account, JSONObject req) throws Exception {
        if (!"setTemp".equals(req.optString("action"))) throw new ProviderError("That can't be done from the TV.");
        if (!req.has("value") || Double.isNaN(req.optDouble("value"))) throw new ProviderError("Choose a temperature.");
        String id = req.optString("id");
        boolean[] changed = new boolean[1];
        JSONArray locs = locations(account.secret, changed);
        JSONObject dev = null;
        String locId = null;
        for (int i = 0; i < locs.length() && dev == null; i++) {
            JSONObject loc = locs.optJSONObject(i);
            JSONArray devs = loc == null ? null : loc.optJSONArray("devices");
            for (int j = 0; devs != null && j < devs.length(); j++) {
                JSONObject d = devs.optJSONObject(j);
                if (d != null && id.equals(d.optString("deviceID"))) {
                    dev = d;
                    locId = loc.optString("locationID");
                    break;
                }
            }
        }
        if (dev == null) throw new ProviderError("That thermostat isn't on your Honeywell Home account any more.");
        JSONObject cv = dev.optJSONObject("changeableValues");
        if (cv == null) throw new ProviderError("Honeywell Home didn't say how that thermostat is set. Try again in a minute.");
        cv = new JSONObject(cv.toString()); // Mantel sends back the whole set of values, changed
        String mode = mode(cv.optString("mode"));
        boolean f = !"Celsius".equalsIgnoreCase(dev.optString("units", "Fahrenheit"));
        double v = req.optDouble("value");
        v = f ? Math.round(v) : Math.round(v * 2) / 2.0;
        v = Math.max(f ? 50 : 10, Math.min(f ? 90 : 32, v));
        if ("heat".equals(mode)) {
            v = clampTo(dev, "minHeatSetpoint", "maxHeatSetpoint", v);
            cv.put("heatSetpoint", n(v));
        } else if ("cool".equals(mode)) {
            v = clampTo(dev, "minCoolSetpoint", "maxCoolSetpoint", v);
            cv.put("coolSetpoint", n(v));
        } else {
            throw new ProviderError("Set the thermostat to heat or cool first, then choose a temperature.");
        }
        cv.put("thermostatSetpointStatus", "TemporaryHold");
        String url = API + "/v2/devices/thermostats/" + enc(id) + "?apikey=" + enc(account.secret.optString("key")) + "&locationId=" + enc(locId);
        Http.Resp r = call(account.secret, "POST", url, cv.toString().getBytes("UTF-8"), changed);
        if (r.status == 401) throw new ProviderError("The Honeywell Home sign-in ran out. Connect it again.", false, true);
        if (r.status >= 300) throw new ProviderError("Honeywell Home didn't take the change (error " + r.status + "). Try again in a minute.");
        return new JSONObject();
    }

    /** Keeps v within the thermostat's own limits, when it gives them. */
    private static double clampTo(JSONObject dev, String min, String max, double v) {
        if (dev.has(min) && !Double.isNaN(dev.optDouble(min))) v = Math.max(dev.optDouble(min), v);
        if (dev.has(max) && !Double.isNaN(dev.optDouble(max))) v = Math.min(dev.optDouble(max), v);
        return v;
    }

    // ---- small helpers ----

    private static Double num(JSONObject o, String k) {
        if (!o.has(k) || o.isNull(k)) return null;
        double v = o.optDouble(k);
        return Double.isNaN(v) ? null : v;
    }

    /** Whole degrees in °F, half degrees in °C. */
    private static double round(double v, boolean f) {
        return f ? Math.round(v) : Math.round(v * 2) / 2.0;
    }

    /** 70 rather than 70.0 in the JSON. */
    private static Number n(double v) {
        return v == Math.rint(v) ? (Number) (long) v : (Number) v;
    }

    private static String show(double v) {
        return v == Math.rint(v) ? String.valueOf((long) v) : String.valueOf(v);
    }

    private static String firstOf(String... s) {
        for (String x : s) if (x != null && !x.trim().isEmpty()) return x.trim();
        return "";
    }

    private static String enc(String s) throws Exception {
        return URLEncoder.encode(s == null ? "" : s, "UTF-8");
    }
}
