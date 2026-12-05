package com.tvhome.app;

/*
 * Adapted from Mantel by Felix Jimenez (github.com/fjimenez77/mantel-tv-dashboard, Apache 2.0),
 * HomeScreen/js/thermostat.js (and the Google Nest card in HomeScreen-service/setup.html). See NOTICE.
 */

import org.json.JSONArray;
import org.json.JSONObject;

import java.net.URLEncoder;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Google Nest thermostats through Google's Smart Device Management API (Device Access). The owner
 * needs their own setup, once: a Google Cloud project with the Smart Device Management API on and
 * an OAuth client (web application, redirect URI https://www.google.com), and a Device Access
 * project (console.nest.google.com/device-access, a one-time $5 to Google) using that client.
 * They paste the project ID, client ID and secret, sign in with Google on the phone and paste back
 * the address the browser ends up on.
 *
 * The secret keeps the project ID, the OAuth client (needed to renew the sign-in) and Google's
 * tokens. Mantel notes this hasn't been tried on a real thermostat yet.
 */
final class ProviderNest extends Provider {

    private static final String API = "https://smartdevicemanagement.googleapis.com/v1";
    private static final String REDIRECT = "https://www.google.com";
    private static final int TIMEOUT = 15000;

    @Override
    List<Brand> brands() {
        return Collections.singletonList(new Brand("nest", "Google Nest", new String[] { "climate" },
            "Needs your own Google Device Access project (a one-time $5 to Google) and an OAuth client with the redirect URI https://www.google.com. Ale TV keeps the client and the sign-in Google gives back, never your Google password.",
            new String[][] {
                { "projectId", "Device Access project ID", "text" },
                { "clientId", "OAuth client ID", "text" },
                { "clientSecret", "OAuth client secret", "password" },
            }, true));
    }

    // ---- sign-in ----

    @Override
    Step connect(String brand, String step, JSONObject fields, String code, Pending pending) throws Exception {
        if ("start".equals(step)) {
            String project = fields.optString("projectId").trim();
            String client = fields.optString("clientId").trim();
            String secret = fields.optString("clientSecret").trim();
            if (project.isEmpty() || client.isEmpty() || secret.isEmpty()) {
                throw new ProviderError("Enter the Device Access project ID and your OAuth client ID and secret.");
            }
            pending.session = new JSONObject().put("projectId", project).put("clientId", client).put("clientSecret", secret);
            pending.label = "Google Nest";
            String url = "https://nestservices.google.com/partnerconnections/" + enc(project) + "/auth?redirect_uri=" + enc(REDIRECT)
                + "&access_type=offline&prompt=consent&client_id=" + enc(client) + "&response_type=code&scope="
                + enc("https://www.googleapis.com/auth/sdm.service");
            return Step.code("Open " + url + " on your phone, sign in with Google and allow your thermostat. "
                + "You then land on google.com: copy that page's whole address and paste it here.");
        }
        JSONObject app = (JSONObject) pending.session;
        if (app == null) throw new ProviderError("Start again with your project ID and OAuth client.");
        String c = ProviderResideo.codeFrom(code);
        if (c.isEmpty()) throw new ProviderError("Paste the address your browser ended up on.", true, false);
        JSONObject secret = new JSONObject(app.toString());
        Http.Resp r = tokenRequest(secret, "authorization_code", "code", c, "redirect_uri", REDIRECT);
        if (r.status == 400 || r.status == 401) {
            String why = r.json != null ? r.json.optString("error") : "";
            if ("invalid_client".equals(why) || "unauthorized_client".equals(why)) {
                throw new ProviderError("Google didn't accept the OAuth client ID or secret. Check them and start again.");
            }
            throw new ProviderError("Google didn't accept that. Sign in again and paste the new address.", true, false);
        }
        keepToken(secret, r);
        if (secret.optString("refresh").isEmpty()) {
            throw new ProviderError("Google didn't hand back a lasting sign-in. Remove Ale TV's access in your Google account and try again.");
        }
        int found = devices(secret, new boolean[1]).size();
        if (found == 0) throw new ProviderError("Signed in, but Google didn't share a thermostat. Sign in again and allow your thermostat.", true, false);
        pending.session = null;
        return Step.done(pending.label, secret);
    }

    /** POSTs to Google's token endpoint: grant type, then name, value… */
    private static Http.Resp tokenRequest(JSONObject secret, String grant, String... kv) throws Exception {
        String[] form = new String[kv.length + 6];
        form[0] = "grant_type";
        form[1] = grant;
        form[2] = "client_id";
        form[3] = secret.optString("clientId");
        form[4] = "client_secret";
        form[5] = secret.optString("clientSecret");
        System.arraycopy(kv, 0, form, 6, kv.length);
        Map<String, String> h = new HashMap<>();
        h.put("Content-Type", "application/x-www-form-urlencoded");
        h.put("Accept", "application/json");
        return Http.request("POST", "https://oauth2.googleapis.com/token", h, Http.form(form).getBytes("UTF-8"), TIMEOUT);
    }

    private static void keepToken(JSONObject secret, Http.Resp r) throws Exception {
        if (r.status != 200 || r.json == null || r.json.optString("access_token").isEmpty()) {
            throw new ProviderError("Google sign-in didn't work (error " + r.status + "). Try again in a minute.");
        }
        secret.put("access", r.json.optString("access_token"));
        secret.put("accessExp", System.currentTimeMillis() + (r.json.optLong("expires_in", 3599) - 60) * 1000);
        String refresh = r.json.optString("refresh_token");
        if (!refresh.isEmpty()) secret.put("refresh", refresh);
    }

    private static String access(JSONObject secret, boolean force, boolean[] changed) throws Exception {
        if (!force && !secret.optString("access").isEmpty() && System.currentTimeMillis() < secret.optLong("accessExp")) {
            return secret.optString("access");
        }
        if (secret.optString("refresh").isEmpty()) throw new ProviderError("Google Nest is signed out. Connect it again.", false, true);
        Http.Resp r = tokenRequest(secret, "refresh_token", "refresh_token", secret.optString("refresh"));
        if (r.status == 400 || r.status == 401) {
            throw new ProviderError("The Google Nest sign-in ran out. Connect it again.", false, true);
        }
        keepToken(secret, r);
        changed[0] = true;
        return secret.optString("access");
    }

    private static Http.Resp call(JSONObject secret, String method, String url, JSONObject body, boolean[] changed) throws Exception {
        byte[] bytes = body == null ? null : body.toString().getBytes("UTF-8");
        for (int attempt = 0; ; attempt++) {
            Map<String, String> h = new HashMap<>();
            h.put("Authorization", "Bearer " + access(secret, attempt > 0, changed));
            h.put("Accept", "application/json");
            if (bytes != null) h.put("Content-Type", "application/json");
            Http.Resp r = Http.request(method, url, h, bytes, TIMEOUT);
            if (r.status == 401 && attempt == 0) continue;
            return r;
        }
    }

    /** The account's thermostats, as SDM gives them. */
    private static List<JSONObject> devices(JSONObject secret, boolean[] changed) throws Exception {
        Http.Resp r = call(secret, "GET", API + "/enterprises/" + enc(secret.optString("projectId")) + "/devices", null, changed);
        if (r.status == 401) throw new ProviderError("The Google Nest sign-in ran out. Connect it again.", false, true);
        if (r.status == 403 || r.status == 404) throw new ProviderError("Google turned down the Device Access project. Check the project ID and connect again.");
        if (r.status != 200 || r.json == null) throw new ProviderError("Google Nest didn't answer (error " + r.status + "). Try again in a minute.");
        List<JSONObject> list = new java.util.ArrayList<>();
        JSONArray all = r.json.optJSONArray("devices");
        for (int i = 0; all != null && i < all.length(); i++) {
            JSONObject d = all.optJSONObject(i);
            if (d != null && d.optString("type").contains("THERMOSTAT")) list.add(d);
        }
        return list;
    }

    // ---- reading ----

    @Override
    boolean read(Account account, Devices out) throws Exception {
        boolean[] changed = new boolean[1];
        List<JSONObject> list;
        try {
            list = devices(account.secret, changed);
        } catch (ProviderError e) {
            if (e.signedOut || !changed[0]) throw e;
            return true; // keep the renewed sign-in; the error shows on the next reading
        } catch (java.io.IOException e) {
            if (!changed[0]) throw e;
            return true;
        }
        for (JSONObject d : list) out.thermostats.add(thermostat(d));
        return changed[0];
    }

    private static JSONObject trait(JSONObject d, String name) {
        JSONObject traits = d.optJSONObject("traits");
        JSONObject t = traits == null ? null : traits.optJSONObject("sdm.devices.traits." + name);
        return t == null ? new JSONObject() : t;
    }

    /** Fahrenheit unless the thermostat is set to Celsius (Mantel always showed °F). */
    private static boolean fahrenheit(JSONObject d) {
        return !"CELSIUS".equals(trait(d, "Settings").optString("temperatureScale"));
    }

    private static String mode(JSONObject d) {
        switch (trait(d, "ThermostatMode").optString("mode")) {
            case "HEAT": return "heat";
            case "COOL": return "cool";
            case "HEATCOOL": return "auto";
            default: return "off";
        }
    }

    private static boolean eco(JSONObject d) {
        return "MANUAL_ECO".equals(trait(d, "ThermostatEco").optString("mode"));
    }

    private static JSONObject thermostat(JSONObject d) throws Exception {
        boolean f = fahrenheit(d);
        String mode = mode(d);
        String name = trait(d, "Info").optString("customName");
        JSONArray parents = d.optJSONArray("parentRelations");
        if (name.isEmpty() && parents != null && parents.length() > 0) name = parents.optJSONObject(0).optString("displayName");
        if (name.isEmpty()) name = "Nest";
        JSONObject t = new JSONObject()
            .put("id", d.optString("name"))
            .put("name", name)
            .put("unit", f ? "F" : "C")
            .put("mode", mode);
        Double in = num(trait(d, "Temperature"), "ambientTemperatureCelsius");
        if (in != null) t.put("indoor", n(fromC(in, f)));
        Double hum = num(trait(d, "Humidity"), "ambientHumidityPercent");
        if (hum != null) t.put("humidity", (int) Math.round(hum));
        JSONObject sp = trait(d, "ThermostatTemperatureSetpoint");
        Double heat = num(sp, "heatCelsius"), cool = num(sp, "coolCelsius");
        if (eco(d)) {
            t.put("label", "Eco").put("canSet", false);
        } else if ("heat".equals(mode) && heat != null) {
            double v = fromC(heat, f);
            t.put("target", n(v)).put("label", "Heating to " + show(v) + "°").put("canSet", true);
        } else if ("cool".equals(mode) && cool != null) {
            double v = fromC(cool, f);
            t.put("target", n(v)).put("label", "Cooling to " + show(v) + "°").put("canSet", true);
        } else if ("auto".equals(mode) && heat != null && cool != null) {
            t.put("label", "Keeping " + show(fromC(heat, f)) + "–" + show(fromC(cool, f)) + "°").put("canSet", false);
        } else {
            t.put("label", "off".equals(mode) ? "Off" : "Auto").put("canSet", false);
        }
        return t;
    }

    // ---- actions ----

    @Override
    JSONObject act(Account account, JSONObject req) throws Exception {
        if (!"setTemp".equals(req.optString("action"))) throw new ProviderError("That can't be done from the TV.");
        if (!req.has("value") || Double.isNaN(req.optDouble("value"))) throw new ProviderError("Choose a temperature.");
        String id = req.optString("id");
        String prefix = "enterprises/" + account.secret.optString("projectId") + "/devices/";
        if (!id.startsWith(prefix) || id.length() == prefix.length() || id.substring(prefix.length()).contains("/")) {
            throw new ProviderError("That thermostat isn't on your Google Nest account any more.");
        }
        boolean[] changed = new boolean[1];
        Http.Resp got = call(account.secret, "GET", API + "/" + id, null, changed);
        if (got.status == 404) throw new ProviderError("That thermostat isn't on your Google Nest account any more.");
        if (got.status != 200 || got.json == null) throw new ProviderError("Google Nest didn't answer (error " + got.status + "). Try again in a minute.");
        JSONObject d = got.json;
        if (eco(d)) throw new ProviderError("The thermostat is in Eco mode. Turn Eco off first, then choose a temperature.");
        boolean f = fahrenheit(d);
        double v = req.optDouble("value");
        v = Math.max(f ? 50 : 10, Math.min(f ? 90 : 32, v));
        double c = f ? Math.round((v - 32) * 5 / 9 * 2) / 2.0 : Math.round(v * 2) / 2.0; // Nest takes 0.5 °C steps
        String mode = mode(d);
        String command;
        JSONObject params = new JSONObject();
        if ("heat".equals(mode)) {
            command = "SetHeat";
            params.put("heatCelsius", c);
        } else if ("cool".equals(mode)) {
            command = "SetCool";
            params.put("coolCelsius", c);
        } else {
            throw new ProviderError("Set the thermostat to heat or cool first, then choose a temperature.");
        }
        JSONObject body = new JSONObject().put("command", "sdm.devices.commands.ThermostatTemperatureSetpoint." + command).put("params", params);
        Http.Resp r = call(account.secret, "POST", API + "/" + id + ":executeCommand", body, changed);
        if (r.status >= 300) {
            JSONObject err = r.json == null ? null : r.json.optJSONObject("error");
            String msg = err == null ? "" : err.optString("message");
            throw new ProviderError(msg.isEmpty() ? "Google Nest didn't take the change (error " + r.status + "). Try again in a minute." : "Google Nest: " + msg);
        }
        return new JSONObject();
    }

    // ---- small helpers ----

    private static Double num(JSONObject o, String k) {
        if (!o.has(k) || o.isNull(k)) return null;
        double v = o.optDouble(k);
        return Double.isNaN(v) ? null : v;
    }

    /** Whole degrees in °F, half degrees in °C. */
    private static double fromC(double c, boolean f) {
        return f ? Math.round(c * 9 / 5 + 32) : Math.round(c * 2) / 2.0;
    }

    private static Number n(double v) {
        return v == Math.rint(v) ? (Number) (long) v : (Number) v;
    }

    private static String show(double v) {
        return v == Math.rint(v) ? String.valueOf((long) v) : String.valueOf(v);
    }

    private static String enc(String s) throws Exception {
        return URLEncoder.encode(s == null ? "" : s, "UTF-8");
    }
}
