package com.tvhome.app;

/*
 * Adapted from Mantel by Felix Jimenez (github.com/fjimenez77/mantel-tv-dashboard, Apache 2.0),
 * HomeScreen/js/tesla.js. See NOTICE.
 */

import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.net.URLEncoder;
import java.text.DateFormat;
import java.util.Calendar;
import java.util.Collections;
import java.util.Date;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TimeZone;

/**
 * Tesla cars, Powerwall and solar, read through Tesla's official Fleet API. Read-only, and it never
 * wakes a car: a sleeping car shows its last known values.
 *
 * Signing in needs the owner's own Tesla developer app (docs/TESLA.md): Client ID, Client secret
 * and the domain that hosts the app's public key and callback page. "start" registers that domain
 * with Tesla and answers with a sign-in link; the callback page shows a code, which the phone sends
 * as the "code" step. The client secret is only used during sign-in and is not kept.
 *
 * Fleet API calls are paid from a monthly credit, so real checks are paced on what's left of this
 * month's budget (every 10 to 60 minutes, 5 while a car charges or drives); between checks read()
 * answers from the last reading kept in the account's secret. Tesla replaces the refresh token on
 * every renewal: the newest one is always kept, and one sign-in must not be shared between TVs.
 */
final class ProviderTesla extends Provider {

    private static final String AUTH = "https://fleet-auth.prd.vn.cloud.tesla.com/oauth2/v3/token";
    private static final String AUTHORIZE = "https://auth.tesla.com/oauth2/v3/authorize";
    private static final String NA = "https://fleet-api.prd.na.vn.cloud.tesla.com";
    private static final String EU = "https://fleet-api.prd.eu.vn.cloud.tesla.com";
    private static final String SCOPES = "openid offline_access vehicle_device_data vehicle_location energy_device_data";
    private static final String ENDPOINTS = "charge_state;climate_state;drive_state;location_data;vehicle_state;vehicle_config;gui_settings";
    private static final int TIMEOUT = 20_000;

    /** Tesla's $10 monthly credit covers 5,000 data requests; stop short of it. */
    private static final int MONTH_CAP = 4500;
    private static final long MIN = 60_000;
    private static final long SITES_EVERY = 24 * 60 * MIN; // look for new Powerwalls / solar once a day

    /** When each account may call Tesla again (between checks the last reading is shown). */
    private static final Map<String, Long> NEXT = new HashMap<>();
    /** The refresh token Tesla rejected, per account: never send it again. */
    private static final Map<String, String> REJECTED = new HashMap<>();
    /** Accounts whose secret changed in a read that then failed: save on the next read. */
    private static final Set<String> UNSAVED = new HashSet<>();
    /** Requests made this month, per Tesla app (client ID): the credit belongs to the app. */
    private static final Map<String, JSONObject> USAGE = new HashMap<>();
    private static final Map<String, Object> LOCKS = new HashMap<>();

    /** A sign-in waiting for the code from the callback page. */
    private static final class Session {
        String clientId;
        String clientSecret; // memory only, for the code exchange
        String domain;
        JSONObject home;
    }

    @Override
    List<Brand> brands() {
        return Collections.singletonList(new Brand("tesla", "Tesla", new String[] { "car", "energy" },
            "Needs your own Tesla developer app and a callback page; see docs/TESLA.md in Ale TV. Read-only, and it never wakes your car. The client secret is used once and not kept.",
            new String[][] {
                { "clientId", "Client ID", "text" },
                { "clientSecret", "Client secret", "password" },
                { "domain", "Domain (yourname.github.io)", "text" }
            }, true));
    }

    // ---- sign-in ----

    @Override
    Step connect(String brand, String step, JSONObject fields, String code, Pending pending) throws Exception {
        if ("start".equals(step)) {
            Session s = new Session();
            s.clientId = fields.optString("clientId").trim();
            s.clientSecret = fields.optString("clientSecret").trim();
            s.domain = fields.optString("domain").trim().replaceAll("^https?://", "").replaceAll("/.*$", "");
            s.home = fields.optJSONObject("_home");
            if (s.clientId.isEmpty() || s.clientSecret.isEmpty() || s.domain.isEmpty()) {
                throw new ProviderError("Enter the Client ID, Client secret and domain from your Tesla developer app.");
            }
            register(s, NA); // Tesla checks the public key on the domain; safe to repeat
            pending.session = s;
            String link = AUTHORIZE + "?response_type=code&client_id=" + enc(s.clientId)
                + "&redirect_uri=" + enc(redirect(s)) + "&scope=" + enc(SCOPES)
                + "&state=" + Long.toHexString(new java.security.SecureRandom().nextLong() & Long.MAX_VALUE) + "&prompt_missing_scopes=true";
            return Step.code("Tesla accepted your app. Now open this link on this phone, sign in to Tesla, and paste the code your callback page shows (or its whole address): " + link);
        }

        Session s = pending.session instanceof Session ? (Session) pending.session : null;
        if (s == null) throw new ProviderError("Start again with your Client ID, secret and domain.");
        String c = code == null ? "" : code.trim();
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("[?&]code=([^&#]+)").matcher(c);
        if (m.find()) c = java.net.URLDecoder.decode(m.group(1), "UTF-8");
        if (c.isEmpty()) throw new ProviderError("Paste the code from your callback page.", true, false);

        Http.Resp r = token(Http.form("grant_type", "authorization_code", "client_id", s.clientId,
            "client_secret", s.clientSecret, "code", c, "audience", NA, "redirect_uri", redirect(s)));
        if (r.status != 200 || r.json == null || r.json.optString("access_token").isEmpty()) {
            throw new ProviderError("Tesla didn't accept that code (" + said(r) + "). Open the link again and paste the new code.", true, false);
        }
        JSONObject secret = new JSONObject()
            .put("clientId", s.clientId)
            .put("host", NA)
            .put("cars", new JSONArray())
            .put("energy", new JSONArray());
        keepToken(secret, r.json);
        if (s.home != null) secret.put("home", s.home);

        // Which region the account lives in: the wrong one answers 421.
        Http.Resp v = Http.request("GET", NA + "/api/1/vehicles", bearer(secret), null, TIMEOUT);
        if (v.status == 421) {
            register(s, EU);
            secret.put("host", EU);
            v = Http.request("GET", EU + "/api/1/vehicles", bearer(secret), null, TIMEOUT);
        }
        if (v.status == 401 || v.status == 403) {
            throw new ProviderError("Tesla signed you in but won't share the car's data. In your developer app, turn on Vehicle Information, then try again.");
        }
        if (v.status == 412) throw new ProviderError("Tesla hasn't registered your domain for this region yet. Try again in a minute.");
        if (v.status != 200) throw new ProviderError("Tesla couldn't list your cars (" + said(v) + "). Try again.");
        countAtConnect(secret, 2);

        StringBuilder names = new StringBuilder();
        JSONArray list = v.json == null ? null : v.json.optJSONArray("response");
        for (int i = 0; list != null && i < list.length(); i++) {
            JSONObject car = list.optJSONObject(i);
            if (car == null) continue;
            if (names.length() > 0) names.append(", ");
            names.append(carName(car));
        }
        pending.session = null;
        String email = jwtField(r.json.optString("id_token"), "email");
        String label = !email.isEmpty() ? email : names.length() > 0 ? "Tesla · " + names : "Tesla";
        return Step.done(label, secret);
    }

    private static String redirect(Session s) {
        return "https://" + s.domain + "/callback.html";
    }

    /** One-time per region: Tesla checks the public key at https://<domain>/.well-known/appspecific/com.tesla.3p.public-key.pem. */
    private static void register(Session s, String host) throws Exception {
        Http.Resp t = token(Http.form("grant_type", "client_credentials", "client_id", s.clientId,
            "client_secret", s.clientSecret, "scope", "openid vehicle_device_data", "audience", host));
        if (t.status != 200 || t.json == null || t.json.optString("access_token").isEmpty()) {
            throw new ProviderError("Tesla didn't accept the Client ID and secret (" + said(t) + "). Copy them again from developer.tesla.com.");
        }
        Map<String, String> h = new HashMap<>();
        h.put("Authorization", "Bearer " + t.json.optString("access_token"));
        h.put("Content-Type", "application/json");
        Http.Resp r = Http.request("POST", host + "/api/1/partner_accounts", h,
            new JSONObject().put("domain", s.domain).toString().getBytes("UTF-8"), TIMEOUT);
        if (r.status != 200) {
            throw new ProviderError("Tesla couldn't register " + s.domain + " (" + said(r) + "). Check that the public key opens at https://" + s.domain + "/.well-known/appspecific/com.tesla.3p.public-key.pem");
        }
    }

    // ---- reading ----

    @Override
    boolean read(Account account, Devices out) throws Exception {
        synchronized (lock(account.id)) {
            JSONObject s = account.secret;
            boolean dirty;
            synchronized (UNSAVED) {
                dirty = UNSAVED.remove(account.id);
            }
            long now = System.currentTimeMillis();
            Long next;
            synchronized (NEXT) {
                next = NEXT.get(account.id);
            }
            if (REJECTED.containsKey(account.id) && REJECTED.get(account.id).equals(s.optString("refresh"))) {
                lastReading(s, out);
                throw signedOut();
            }
            if (next != null && now < next) {
                lastReading(s, out);
                return dirty;
            }
            String before = s.toString();
            try {
                check(account, out);
                setNext(account.id, now + nextDelay(s));
                return true;
            } catch (Exception e) {
                out.cars.clear();
                out.energy.clear();
                lastReading(s, out);
                boolean rateLimited = e instanceof ProviderError && e.getMessage() != null && e.getMessage().startsWith("Tesla asked");
                setNext(account.id, now + (rateLimited ? 30 : 5) * MIN);
                if (dirty || !before.equals(s.toString())) {
                    synchronized (UNSAVED) {
                        UNSAVED.add(account.id);
                    }
                }
                throw e;
            }
        }
    }

    /** One real check: the car list (says who's awake), data for awake cars, then Powerwall / solar. */
    private void check(Account account, Devices out) throws Exception {
        JSONObject s = account.secret;
        JSONObject list = get(account, "/api/1/vehicles");
        Map<String, JSONObject> old = new HashMap<>();
        JSONArray before = s.optJSONArray("cars");
        for (int i = 0; before != null && i < before.length(); i++) {
            JSONObject c = before.optJSONObject(i);
            if (c != null) old.put(c.optString("id"), c);
        }

        JSONArray cars = new JSONArray();
        JSONArray vs = list.optJSONArray("response");
        for (int i = 0; vs != null && i < vs.length(); i++) {
            JSONObject v = vs.optJSONObject(i);
            if (v == null) continue;
            String vin = v.optString("vin", v.optString("id_s"));
            JSONObject car = old.containsKey(vin) ? new JSONObject(old.get(vin).toString()) : new JSONObject();
            car.put("id", vin).put("name", carName(v));
            car.remove("offline");
            String state = v.optString("state");
            if ("online".equals(state)) {
                // never wakes the car: vehicle_data on a car that just fell asleep answers 408
                Http.Resp r = call(account, "/api/1/vehicles/" + enc(vin) + "/vehicle_data?endpoints=" + enc(ENDPOINTS));
                if (r.status == 200 && r.json != null && r.json.optJSONObject("response") != null) {
                    parse(car, r.json.optJSONObject("response"), s.optJSONObject("home"));
                } else if (r.status == 408) {
                    car.put("asleep", true);
                } else if (r.status == 401 || r.status == 429) {
                    failed(r);
                }
                // anything else: keep this car's last values, like Mantel
            } else {
                car.put("asleep", true);
                if ("offline".equals(state)) car.put("offline", true); // no signal, not just asleep
            }
            if (car.optBoolean("asleep")) {
                if (car.optBoolean("charging")) car.put("chargeLabel", "Charge stopped");
                car.put("charging", false);
                if (car.optString("where").equals("driving")) car.remove("where");
            }
            cars.put(car);
        }
        s.put("cars", cars);

        energy(account);
        copy(s.optJSONArray("cars"), out.cars);
        copy(s.optJSONArray("energy"), out.energy);
    }

    /** Powerwall / solar sites: found once a day, live power on every check. Skipped without the Energy scope. */
    private void energy(Account account) throws Exception {
        JSONObject s = account.secret;
        long now = System.currentTimeMillis();
        if (now - s.optLong("sitesAt") > SITES_EVERY) {
            Http.Resp r = call(account, "/api/1/products");
            JSONArray sites = new JSONArray();
            JSONArray items = r.status == 200 && r.json != null ? r.json.optJSONArray("response") : null;
            for (int i = 0; items != null && i < items.length(); i++) {
                JSONObject p = items.optJSONObject(i);
                if (p == null || !p.has("energy_site_id")) continue;
                String name = p.optString("site_name");
                if (name.isEmpty()) name = "battery".equals(p.optString("resource_type")) ? "Powerwall" : "Solar";
                sites.put(new JSONObject().put("id", String.valueOf(p.opt("energy_site_id"))).put("name", name));
            }
            if (r.status == 200 || r.status == 403 || r.status == 401) { // 403: no Energy scope, nothing to show
                s.put("sites", sites).put("sitesAt", now);
            }
        }
        JSONArray sites = s.optJSONArray("sites");
        if (sites == null || sites.length() == 0) {
            s.put("energy", new JSONArray());
            return;
        }
        Map<String, JSONObject> old = new HashMap<>();
        JSONArray before = s.optJSONArray("energy");
        for (int i = 0; before != null && i < before.length(); i++) {
            JSONObject e = before.optJSONObject(i);
            if (e != null) old.put(e.optString("id"), e);
        }
        JSONArray energy = new JSONArray();
        for (int i = 0; i < sites.length(); i++) {
            JSONObject site = sites.optJSONObject(i);
            if (site == null) continue;
            String id = site.optString("id");
            JSONObject e = old.containsKey(id) ? new JSONObject(old.get(id).toString()) : new JSONObject();
            e.put("id", id).put("name", site.optString("name"));
            Http.Resp r = call(account, "/api/1/energy_sites/" + enc(id) + "/live_status");
            JSONObject l = r.status == 200 && r.json != null ? r.json.optJSONObject("response") : null;
            if (l != null) {
                putNum(e, "solarW", l, "solar_power");
                putNum(e, "homeW", l, "load_power");
                putNum(e, "gridW", l, "grid_power");       // + from the grid, - to the grid
                putNum(e, "batteryW", l, "battery_power"); // + Powerwall discharging, - charging
                if (has(l, "percentage_charged")) e.put("batteryPct", Math.round(l.optDouble("percentage_charged")));
                e.put("updatedAt", System.currentTimeMillis());
            }
            energy.put(e);
        }
        s.put("energy", energy);
    }

    /** Fills a car from vehicle_data. Only keys Tesla sent are changed, so the last values stay. */
    private static void parse(JSONObject car, JSONObject d, JSONObject home) throws Exception {
        JSONObject cs = obj(d, "charge_state"), vs = obj(d, "vehicle_state"), cl = obj(d, "climate_state");
        JSONObject ds = obj(d, "drive_state"), gs = obj(d, "gui_settings");
        boolean km = gs.optString("gui_distance_units").startsWith("km");
        boolean fahrenheit = "F".equalsIgnoreCase(gs.optString("gui_temperature_units", "F"));

        car.put("asleep", false);
        car.put("updatedAt", System.currentTimeMillis());
        if (has(cs, "battery_level")) car.put("battery", cs.optInt("battery_level"));
        if (has(cs, "battery_range")) {
            double mi = cs.optDouble("battery_range");
            car.put("range", Math.round(km ? mi * 1.609344 : mi)).put("rangeUnit", km ? "km" : "mi");
        }
        String st = cs.optString("charging_state");
        if (!st.isEmpty() && !"null".equals(st)) {
            car.put("charging", "Charging".equals(st));
            car.put("chargeLabel", chargeLabel(cs, st));
        }
        if (has(vs, "locked")) car.put("locked", vs.optBoolean("locked"));
        if (has(vs, "sentry_mode")) car.put("sentry", vs.optBoolean("sentry_mode"));
        if (has(vs, "df")) car.put("doorsOpen", vs.optInt("df") + vs.optInt("dr") + vs.optInt("pf") + vs.optInt("pr") > 0);
        if (has(vs, "rt")) car.put("trunkOpen", vs.optInt("rt") + vs.optInt("ft") > 0);
        if (has(cl, "is_climate_on")) car.put("climateOn", cl.optBoolean("is_climate_on"));
        if (has(cl, "inside_temp")) {
            double c = cl.optDouble("inside_temp");
            car.put("insideTemp", Math.round(fahrenheit ? c * 9 / 5 + 32 : c)).put("tempUnit", fahrenheit ? "F" : "C");
        }
        String tires = tires(vs);
        if (tires != null) car.put("tires", tires);
        where(car, ds, vs, home, km);
    }

    private static String chargeLabel(JSONObject cs, String st) {
        switch (st) {
            case "Charging": {
                StringBuilder b = new StringBuilder("Charging");
                if (cs.optInt("charger_power") > 0) b.append(" · ").append(cs.optInt("charger_power")).append(" kW");
                double h = cs.optDouble("time_to_full_charge", 0);
                if (h > 0) {
                    String at = DateFormat.getTimeInstance(DateFormat.SHORT).format(new Date(System.currentTimeMillis() + Math.round(h * 3_600_000)));
                    b.append(" · full by ").append(at.toLowerCase(Locale.ROOT));
                }
                return b.toString();
            }
            case "Complete":
                return "Charge complete";
            case "Starting":
                return "Starting to charge";
            case "Stopped":
                return "Plugged in" + (cs.optInt("charge_limit_soc") > 0 ? " · limit " + cs.optInt("charge_limit_soc") + "%" : "");
            case "NoPower":
                return "Plugged in · no power";
            default:
                return "Not plugged in";
        }
    }

    /** "low" when Tesla warns about a tire or one reads under 35 psi; null when the car didn't say. */
    private static String tires(JSONObject vs) {
        boolean any = false;
        for (String w : new String[] { "fl", "fr", "rl", "rr" }) {
            if (vs.optBoolean("tpms_soft_warning_" + w) || vs.optBoolean("tpms_hard_warning_" + w)) return "low";
            if (has(vs, "tpms_pressure_" + w)) {
                any = true;
                if (vs.optDouble("tpms_pressure_" + w) * 14.5038 < 35) return "low";
            }
        }
        return any ? "ok" : null;
    }

    /** "At home" / "Away · 3.2 mi from home" / "Driving · 45 mph". Location needs the Vehicle Location scope. */
    private static void where(JSONObject car, JSONObject ds, JSONObject vs, JSONObject home, boolean km) throws Exception {
        String shift = ds.optString("shift_state");
        if (has(ds, "shift_state") && !shift.isEmpty() && !"P".equals(shift)) {
            String speed = "";
            if (has(ds, "speed")) {
                double mph = ds.optDouble("speed");
                speed = km ? " · " + Math.round(mph * 1.609344) + " km/h" : " · " + Math.round(mph) + " mph";
            }
            car.put("where", "driving").put("whereLabel", "Driving" + speed);
            return;
        }
        if (home != null && has(ds, "latitude") && has(ds, "longitude") && home.has("lat") && home.has("lon")) {
            double mi = miles(home.optDouble("lat"), home.optDouble("lon"), ds.optDouble("latitude"), ds.optDouble("longitude"));
            if (mi < 0.1) {
                car.put("where", "home").put("whereLabel", "At home");
            } else {
                double d = km ? mi * 1.609344 : mi;
                car.put("where", "away").put("whereLabel", "Away · " + (d < 10 ? String.format(Locale.ROOT, "%.1f", d) : String.valueOf(Math.round(d))) + (km ? " km" : " mi") + " from home");
            }
            return;
        }
        if (vs.optBoolean("homelink_nearby")) { // only cars with HomeLink know this
            car.put("where", "home").put("whereLabel", "At home");
            return;
        }
        car.remove("where");
        car.put("whereLabel", "Parked");
    }

    private static double miles(double a, double b, double c, double d) {
        double r = Math.PI / 180, x = Math.sin((c - a) * r / 2), y = Math.sin((d - b) * r / 2);
        return 2 * 3958.8 * Math.asin(Math.sqrt(x * x + Math.cos(a * r) * Math.cos(c * r) * y * y));
    }

    /** The last reading, for between checks (asleep / offline as last seen). */
    private static void lastReading(JSONObject s, Devices out) {
        copy(s.optJSONArray("cars"), out.cars);
        copy(s.optJSONArray("energy"), out.energy);
    }

    private static void copy(JSONArray from, List<JSONObject> to) {
        for (int i = 0; from != null && i < from.length(); i++) {
            JSONObject o = from.optJSONObject(i);
            if (o == null) continue;
            try {
                to.add(new JSONObject(o.toString()));
            } catch (Exception ignored) {
                // skip
            }
        }
    }

    /**
     * How long until the next real check: what's left of this month's budget spread over the time
     * left, counting what one check costs now (the car list + each awake car + each energy site).
     * At least 10 minutes (5 while a car charges or drives), at most an hour.
     */
    private static long nextDelay(JSONObject s) {
        int left = MONTH_CAP - 100 - usage(s).optInt("n");
        if (left <= 0) return 60 * MIN;
        int per = 1;
        boolean busy = false;
        JSONArray cars = s.optJSONArray("cars");
        for (int i = 0; cars != null && i < cars.length(); i++) {
            JSONObject c = cars.optJSONObject(i);
            if (c == null || c.optBoolean("asleep")) continue;
            per++;
            if (c.optBoolean("charging") || "driving".equals(c.optString("where"))) busy = true;
        }
        JSONArray sites = s.optJSONArray("sites");
        per += sites == null ? 0 : sites.length();
        Calendar end = Calendar.getInstance(TimeZone.getTimeZone("UTC"));
        end.set(end.get(Calendar.YEAR), end.get(Calendar.MONTH), 1, 0, 0, 0);
        end.add(Calendar.MONTH, 1);
        long msLeft = end.getTimeInMillis() - System.currentTimeMillis();
        long spread = (long) Math.ceil((double) msLeft * per / left);
        return Math.min(60 * MIN, Math.max((busy ? 5 : 10) * MIN, spread));
    }

    // ---- Fleet API ----

    /** GET that must answer 200; the JSON body. */
    private JSONObject get(Account account, String path) throws Exception {
        Http.Resp r = call(account, path);
        if (r.status != 200 || r.json == null) failed(r);
        return r.json;
    }

    /** One counted Fleet API request with a fresh access token (renewed once on 401). */
    private Http.Resp call(Account account, String path) throws Exception {
        JSONObject s = account.secret;
        Http.Resp r = null;
        for (int attempt = 0; attempt < 2; attempt++) {
            if (usage(s).optInt("n") >= MONTH_CAP) {
                throw new ProviderError("Tesla is paused until next month to stay inside Tesla's free credit.");
            }
            access(account);
            count(s); // every reply under 500 is billed, so count before sending
            r = Http.request("GET", s.optString("host", NA) + path, bearer(s), null, TIMEOUT);
            if (r.status != 401) break;
            s.put("accessExp", 0);
        }
        return r;
    }

    private static void failed(Http.Resp r) throws ProviderError {
        if (r.status == 401) throw new ProviderError("Tesla stopped accepting this sign-in. Connect Tesla again on the phone.", false, true);
        if (r.status == 403) throw new ProviderError("Your Tesla developer app doesn't allow reading the car. Turn on Vehicle Information and connect again.");
        if (r.status == 421) throw new ProviderError("Tesla moved this account to another region. Connect Tesla again on the phone.", false, true);
        if (r.status == 429) throw new ProviderError("Tesla asked Ale TV to slow down. It will try again in a while.");
        throw new ProviderError("Tesla didn't answer as expected (" + said(r) + ").");
    }

    /** A valid access token in the secret, renewing it with the refresh token (and keeping the new refresh token). */
    private static void access(Account account) throws Exception {
        JSONObject s = account.secret;
        if (!s.optString("access").isEmpty() && System.currentTimeMillis() < s.optLong("accessExp")) return;
        String refresh = s.optString("refresh");
        if (refresh.isEmpty() || refresh.equals(REJECTED.get(account.id))) throw signedOut();
        Http.Resp r = token(Http.form("grant_type", "refresh_token", "client_id", s.optString("clientId"), "refresh_token", refresh));
        if (r.status != 200 || r.json == null || r.json.optString("access_token").isEmpty()) {
            String code = r.json == null ? "" : r.json.optString("error");
            String msg = r.json == null ? "" : r.json.optString("error_description");
            if ("invalid_grant".equals(code) || "login_required".equals(code) || msg.matches("(?is).*(refresh.?token|expired|revoked).*")) {
                synchronized (REJECTED) {
                    REJECTED.put(account.id, refresh);
                }
                throw signedOut();
            }
            if (r.status == 429) throw new ProviderError("Tesla asked Ale TV to slow down. It will try again in a while.");
            throw new ProviderError("Tesla sign-in didn't renew (" + said(r) + "). It will try again.");
        }
        synchronized (REJECTED) {
            REJECTED.remove(account.id);
        }
        keepToken(s, r.json);
    }

    /** Tesla rotates refresh tokens: the old one stops working, so the new one replaces it right away. */
    private static void keepToken(JSONObject s, JSONObject t) throws Exception {
        s.put("access", t.optString("access_token"));
        s.put("accessExp", System.currentTimeMillis() + (t.optLong("expires_in", 28800) - 120) * 1000);
        String refresh = t.optString("refresh_token");
        if (!refresh.isEmpty() && !refresh.equals(s.optString("refresh"))) {
            s.put("refresh", refresh).put("refreshAt", System.currentTimeMillis());
        }
    }

    private static ProviderError signedOut() {
        return new ProviderError("Tesla signed Ale TV out. Connect Tesla again on the phone.", false, true);
    }

    private static Http.Resp token(String form) throws Exception {
        Map<String, String> h = new HashMap<>();
        h.put("Content-Type", "application/x-www-form-urlencoded");
        return Http.request("POST", AUTH, h, form.getBytes("UTF-8"), TIMEOUT);
    }

    private static Map<String, String> bearer(JSONObject s) {
        Map<String, String> h = new HashMap<>();
        h.put("Authorization", "Bearer " + s.optString("access"));
        return h;
    }

    // ---- the monthly budget (per Tesla app, kept in each account's secret too) ----

    private static String month() {
        Calendar c = Calendar.getInstance(TimeZone.getTimeZone("UTC"));
        return String.format(Locale.ROOT, "%04d-%02d", c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1);
    }

    private static JSONObject usage(JSONObject s) {
        String m = month();
        synchronized (USAGE) {
            String app = s.optString("clientId");
            JSONObject u = USAGE.get(app);
            JSONObject saved = s.optJSONObject("usage");
            int n = u != null && m.equals(u.optString("m")) ? u.optInt("n") : 0;
            if (saved != null && m.equals(saved.optString("m"))) n = Math.max(n, saved.optInt("n"));
            try {
                u = new JSONObject().put("m", m).put("n", n);
            } catch (Exception ignored) {
                // can't happen
            }
            USAGE.put(app, u);
            return u;
        }
    }

    private static void count(JSONObject s) throws Exception {
        synchronized (USAGE) {
            JSONObject u = usage(s);
            u.put("n", u.optInt("n") + 1);
            s.put("usage", new JSONObject(u.toString()));
        }
    }

    private static void countAtConnect(JSONObject s, int n) throws Exception {
        for (int i = 0; i < n; i++) count(s);
    }

    // ---- small helpers ----

    @Override
    JSONObject act(Account account, JSONObject req) throws Exception {
        throw new ProviderError("Control your car from the Tesla app.");
    }

    private static Object lock(String id) {
        synchronized (LOCKS) {
            Object l = LOCKS.get(id);
            if (l == null) {
                l = new Object();
                LOCKS.put(id, l);
            }
            return l;
        }
    }

    private static void setNext(String id, long at) {
        synchronized (NEXT) {
            NEXT.put(id, at);
        }
    }

    private static String carName(JSONObject v) {
        String name = v.optString("display_name");
        if (!name.isEmpty() && !"null".equals(name)) return name;
        String vin = v.optString("vin", v.optString("id_s"));
        return "Tesla " + (vin.length() > 4 ? vin.substring(vin.length() - 4) : vin);
    }

    private static JSONObject obj(JSONObject d, String key) {
        JSONObject o = d.optJSONObject(key);
        return o == null ? new JSONObject() : o;
    }

    private static boolean has(JSONObject o, String key) {
        return o.has(key) && !o.isNull(key);
    }

    private static void putNum(JSONObject to, String key, JSONObject from, String src) throws Exception {
        if (has(from, src)) to.put(key, Math.round(from.optDouble(src)));
    }

    private static String said(Http.Resp r) {
        if (r.json != null) {
            String e = r.json.optString("error_description");
            if (e.isEmpty()) e = r.json.optString("error");
            if (!e.isEmpty() && !"null".equals(e)) return "Tesla said: " + e;
        }
        return "HTTP " + r.status;
    }

    private static String enc(String s) throws Exception {
        return URLEncoder.encode(s, "UTF-8");
    }

    /** A field from a JWT's payload (the id_token's email), or "". */
    private static String jwtField(String jwt, String field) {
        try {
            String[] parts = jwt.split("\\.");
            if (parts.length < 2) return "";
            String json = new String(Base64.decode(parts[1], Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP), "UTF-8");
            return new JSONObject(json).optString(field);
        } catch (Exception e) {
            return "";
        }
    }
}
