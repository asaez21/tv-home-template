package com.tvhome.app;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

/**
 * The accounts behind the device widgets (cameras, car, locks…), connected from a phone.
 *
 * The phone page (res/raw/connect_page.html, served by PhotoInbox) lists the brands for one kind
 * of device and signs in step by step: { action: "brands" | "start" | "code" | "remove" }. Each
 * brand is a Provider (Provider*.java). Passwords pass through once, to the brand, and are never
 * saved; only the sign-in a brand hands back is kept, in the app's private folder
 * (connections.json), where nothing else on the TV can read it. The TV's screens get the accounts
 * and their devices without those secrets.
 */
final class Connections {

    /** Every brand that works. Add a provider here and it shows on the phone page. */
    private static final Provider[] PROVIDERS = {
        new ProviderRing(),
        new ProviderReolink(),
        new ProviderAlarmCom(),
        new ProviderKwikset(),
        new ProviderAladdin(),
        new ProviderResideo(),
        new ProviderNest(),
        new ProviderHue(),
        new ProviderTesla(),
        new ProviderUnifi(),
        new ProviderCalendar()
    };

    /** Brands planned but not built yet: shown as "Coming soon". */
    private static final String[][] SOON = {
        // id, name, kinds (comma-separated), note
        { "reolink", "Reolink", "cameras", "Cameras on your Wi-Fi" },
        { "alarmcom", "Alarm.com", "cameras,locks", "Doorbells and alarms from your alarm company" },
        { "nest", "Google Nest", "cameras,climate", "Cameras, doorbells and thermostats" },
        { "arlo", "Arlo", "cameras", "" },
        { "wyze", "Wyze", "cameras", "" },
        { "eufy", "Eufy", "cameras", "" },
        { "tesla", "Tesla", "car,energy", "Cars, Powerwall and solar" },
        { "kwikset", "Kwikset", "locks", "Halo smart locks" },
        { "aladdin", "Aladdin Connect", "locks", "Garage doors" },
        { "resideo", "Honeywell Home", "climate", "Thermostats" },
        { "hue", "Philips Hue", "climate", "Lights" },
        { "enphase", "Enphase", "energy", "Solar" },
        { "unifi", "UniFi", "network", "Routers and Wi-Fi" },
        { "ics", "Calendar link", "calendar", "Google, iCloud or Outlook" }
    };

    private static final long FRESH_MS = 45_000; // read each account at most this often

    private static Connections instance;

    static synchronized Connections get(Context context) {
        if (instance == null) instance = new Connections(context.getApplicationContext());
        return instance;
    }

    private final File file;
    private JSONObject data;
    private final Map<String, Provider.Pending> pending = new HashMap<>();
    /** Last reading per account: { at, devices, error }. */
    private final Map<String, JSONObject> lastRead = new HashMap<>();
    private final ExecutorService pool = Executors.newFixedThreadPool(4);

    private Connections(Context context) {
        file = new File(context.getFilesDir(), "connections.json");
    }

    // ---- brands ----

    private static Provider providerFor(String brandId) {
        for (Provider p : PROVIDERS) for (Provider.Brand b : p.brands()) if (b.id.equals(brandId)) return p;
        return null;
    }

    private static Provider.Brand brand(String brandId) {
        for (Provider p : PROVIDERS) for (Provider.Brand b : p.brands()) if (b.id.equals(brandId)) return b;
        return null;
    }

    private static List<Provider.Brand> allBrands() {
        List<Provider.Brand> list = new ArrayList<>();
        for (Provider p : PROVIDERS) list.addAll(p.brands());
        for (String[] s : SOON) {
            if (brand(s[0]) == null) list.add(new Provider.Brand(s[0], s[1], s[2].split(","), s[3], new String[0][], false));
        }
        return list;
    }

    private static boolean has(String[] list, String value) {
        for (String s : list) if (s.equals(value)) return true;
        return false;
    }

    // ---- storage ----

    private synchronized JSONObject data() {
        if (data != null) return data;
        try (InputStream in = new FileInputStream(file)) {
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            byte[] b = new byte[8192];
            int n;
            while ((n = in.read(b)) > 0) buf.write(b, 0, n);
            data = new JSONObject(buf.toString("UTF-8"));
        } catch (Exception e) {
            data = new JSONObject();
        }
        try {
            if (!data.has("accounts")) data.put("accounts", new JSONArray());
            // one id for this TV, sent to services that ask which device is signing in
            if (data.optString("hwid").isEmpty()) data.put("hwid", RingWeb.hex(16));
        } catch (Exception ignored) {
            // can't happen with these values
        }
        return data;
    }

    private synchronized void save() {
        File tmp = new File(file.getPath() + ".tmp");
        try (FileOutputStream out = new FileOutputStream(tmp)) {
            out.write(data().toString().getBytes("UTF-8"));
        } catch (Exception e) {
            return;
        }
        if (!tmp.renameTo(file)) tmp.delete();
    }

    private synchronized List<JSONObject> stored() {
        List<JSONObject> list = new ArrayList<>();
        JSONArray all = data().optJSONArray("accounts");
        for (int i = 0; all != null && i < all.length(); i++) {
            JSONObject a = all.optJSONObject(i);
            if (a != null) list.add(a);
        }
        return list;
    }

    private synchronized JSONObject stored(String id) {
        for (JSONObject a : stored()) if (a.optString("id").equals(id)) return a;
        return null;
    }

    /** The connected accounts without their secrets: { id, brand, brandName, kinds, label, added, error }. */
    synchronized JSONArray accounts() {
        JSONArray out = new JSONArray();
        for (JSONObject a : stored()) {
            try {
                JSONObject pub = new JSONObject();
                for (String k : new String[] { "id", "brand", "brandName", "kinds", "label", "added" }) pub.put(k, a.opt(k));
                JSONObject last = lastRead.get(a.optString("id"));
                if (last != null && !last.optString("error").isEmpty()) pub.put("error", last.optString("error"));
                out.put(pub);
            } catch (Exception ignored) {
                // skip a broken entry
            }
        }
        return out;
    }

    /** Saves a new sign-in, replacing an earlier one for the same brand and label. */
    private synchronized void add(Provider.Brand b, String label, JSONObject secret) throws Exception {
        JSONArray kept = new JSONArray();
        for (JSONObject a : stored()) {
            if (b.id.equals(a.optString("brand")) && label.equalsIgnoreCase(a.optString("label"))) lastRead.remove(a.optString("id"));
            else kept.put(a);
        }
        kept.put(new JSONObject()
            .put("id", b.id + "-" + RingWeb.hex(4))
            .put("brand", b.id)
            .put("brandName", b.name)
            .put("kinds", new JSONArray(b.kinds))
            .put("label", label)
            .put("added", System.currentTimeMillis())
            .put("secret", secret));
        data().put("accounts", kept);
        save();
    }

    synchronized boolean remove(String id) {
        try {
            JSONArray kept = new JSONArray();
            boolean gone = false;
            for (JSONObject a : stored()) {
                if (a.optString("id").equals(id)) gone = true;
                else kept.put(a);
            }
            if (gone) {
                data().put("accounts", kept);
                lastRead.remove(id);
                save();
            }
            return gone;
        } catch (Exception e) {
            return false;
        }
    }

    private Provider.Account account(JSONObject a) {
        JSONObject secret = a.optJSONObject("secret");
        return new Provider.Account(a.optString("id"), a.optString("brand"), a.optString("label"), secret == null ? new JSONObject() : secret, data().optString("hwid"));
    }

    // ---- devices ----

    /**
     * Everything the connected accounts have, for the widgets: { cameras, controls, thermostats,
     * cars, events, energy, network, errors: [{ account, brandName, message }] }. Each account is
     * read at most every 45 seconds (or now, with fresh = true), all at once.
     */
    JSONObject devices(boolean fresh) throws Exception {
        List<JSONObject> accounts = stored();
        List<Future<JSONObject>> jobs = new ArrayList<>();
        for (JSONObject a : accounts) jobs.add(pool.submit(() -> readOne(a, fresh)));
        Provider.Devices merged = new Provider.Devices();
        JSONArray errors = new JSONArray();
        for (int i = 0; i < jobs.size(); i++) {
            JSONObject a = accounts.get(i);
            JSONObject r;
            try {
                r = jobs.get(i).get(40, TimeUnit.SECONDS);
            } catch (Exception e) {
                r = new JSONObject().put("error", "Took too long to answer.");
            }
            if (!r.optString("error").isEmpty()) {
                errors.put(new JSONObject().put("account", a.optString("id")).put("brandName", a.optString("brandName")).put("message", r.optString("error")));
            }
            JSONObject d = r.optJSONObject("devices");
            if (d == null) continue;
            mergeInto(merged.cameras, d.optJSONArray("cameras"));
            mergeInto(merged.controls, d.optJSONArray("controls"));
            mergeInto(merged.thermostats, d.optJSONArray("thermostats"));
            mergeInto(merged.cars, d.optJSONArray("cars"));
            mergeInto(merged.events, d.optJSONArray("events"));
            mergeInto(merged.energy, d.optJSONArray("energy"));
            mergeInto(merged.network, d.optJSONArray("network"));
        }
        return merged.toJson().put("errors", errors);
    }

    private static void mergeInto(List<JSONObject> to, JSONArray from) {
        for (int i = 0; from != null && i < from.length(); i++) {
            JSONObject o = from.optJSONObject(i);
            if (o != null) to.add(o);
        }
    }

    /** Reads one account (or answers from the last reading): { devices, error }. */
    private JSONObject readOne(JSONObject stored, boolean fresh) throws Exception {
        String id = stored.optString("id");
        synchronized (this) {
            JSONObject last = lastRead.get(id);
            if (last != null && !fresh && System.currentTimeMillis() - last.optLong("at") < FRESH_MS) return last;
        }
        Provider p = providerFor(stored.optString("brand"));
        JSONObject result = new JSONObject().put("at", System.currentTimeMillis());
        if (p == null) {
            result.put("error", "This version of Ale TV can't read " + stored.optString("brandName") + ".");
        } else {
            Provider.Account acct = account(stored);
            Provider.Devices out = new Provider.Devices();
            String before = acct.secret.toString();
            try {
                p.read(acct, out);
            } catch (Provider.ProviderError e) {
                result.put("error", e.getMessage());
            } catch (java.io.IOException e) {
                result.put("error", "Couldn't reach " + stored.optString("brandName") + ".");
            } catch (Exception e) {
                result.put("error", "Something went wrong reading " + stored.optString("brandName") + ".");
            } finally {
                // a new token may have come back even when the reading then failed: keep it
                if (!before.equals(acct.secret.toString())) {
                    synchronized (this) {
                        save();
                    }
                }
            }
            JSONObject d = out.toJson();
            // tag every item with where it came from, for actions
            for (Iterator<String> it = d.keys(); it.hasNext(); ) {
                JSONArray list = d.optJSONArray(it.next());
                for (int i = 0; list != null && i < list.length(); i++) {
                    list.getJSONObject(i).put("account", id).put("brand", stored.optString("brandName"));
                }
            }
            result.put("devices", d);
        }
        synchronized (this) {
            lastRead.put(id, result);
        }
        return result;
    }

    /** One action on one device: { account, action, id, value } (see Provider.act). */
    JSONObject act(JSONObject req) throws Exception {
        JSONObject stored = stored(req.optString("account"));
        if (stored == null) throw new Provider.ProviderError("That account isn't connected any more.");
        Provider p = providerFor(stored.optString("brand"));
        if (p == null) throw new Provider.ProviderError("This version of Ale TV can't do that.");
        Provider.Account acct = account(stored);
        String before = acct.secret.toString();
        JSONObject r;
        try {
            r = p.act(acct, req);
        } finally {
            synchronized (this) {
                if (!before.equals(acct.secret.toString())) save();
            }
        }
        synchronized (this) {
            if (!"snapshot".equals(req.optString("action"))) lastRead.remove(acct.id); // read again to show the change
        }
        return r == null ? new JSONObject() : r;
    }

    // ---- the phone page ----

    /**
     * One step from the phone page. Answers { status: "ok" | "code" | "error", message } (plus the
     * brands and accounts for "brands"). `changed` is true when an account was added or removed.
     */
    JSONObject handle(JSONObject req, boolean[] changed) {
        try {
            String action = req.optString("action");
            switch (action) {
                case "brands":
                    return brands(req.optString("kind"));
                case "remove":
                    changed[0] = remove(req.optString("id"));
                    return ok("Removed.");
                case "start":
                case "code":
                    break;
                default:
                    return error("The page and the TV don't match. Scan the code on the TV again.");
            }
            String brandId = req.optString("brand");
            Provider.Brand b = brand(brandId);
            Provider p = providerFor(brandId);
            if (b == null || p == null || !b.ready) return error("That one can't be connected yet.");
            Provider.Pending wait;
            synchronized (this) {
                wait = pending.get(brandId);
                if (wait == null || "start".equals(action)) {
                    wait = new Provider.Pending();
                    pending.put(brandId, wait);
                }
            }
            JSONObject fields = req.optJSONObject("fields");
            if (fields == null) fields = new JSONObject();
            fields.put("_hwid", data().optString("hwid"));
            Provider.Step step;
            try {
                step = p.connect(brandId, action, fields, req.optString("code"), wait);
            } catch (Provider.ProviderError e) {
                if (e.badCode) return new JSONObject().put("status", "code").put("message", e.getMessage());
                throw e;
            }
            if ("code".equals(step.status)) return new JSONObject().put("status", "code").put("message", step.message);
            synchronized (this) {
                pending.remove(brandId);
            }
            add(b, step.label, step.secret);
            changed[0] = true;
            return ok(b.name + " is connected.");
        } catch (Provider.ProviderError e) {
            return error(e.getMessage());
        } catch (java.io.IOException e) {
            return error("Couldn't reach the service. Check the TV's internet connection.");
        } catch (Exception e) {
            return error("Something went wrong (" + e.getClass().getSimpleName() + "). Try again.");
        }
    }

    private JSONObject brands(String kind) throws Exception {
        JSONArray list = new JSONArray();
        for (Provider.Brand b : allBrands()) {
            if (!kind.isEmpty() && !has(b.kinds, kind)) continue;
            JSONArray fields = new JSONArray();
            for (String[] f : b.fields) fields.put(new JSONObject().put("name", f[0]).put("label", f[1]).put("type", f[2]));
            list.put(new JSONObject().put("id", b.id).put("name", b.name).put("ready", b.ready).put("note", b.note).put("fields", fields));
        }
        JSONArray mine = new JSONArray();
        JSONArray all = accounts();
        for (int i = 0; i < all.length(); i++) {
            JSONObject a = all.getJSONObject(i);
            JSONArray kinds = a.optJSONArray("kinds");
            boolean match = kind.isEmpty();
            for (int k = 0; !match && kinds != null && k < kinds.length(); k++) match = kind.equals(kinds.optString(k));
            if (match) mine.put(a);
        }
        return ok("").put("brands", list).put("accounts", mine);
    }

    private static JSONObject ok(String message) throws Exception {
        return new JSONObject().put("status", "ok").put("message", message);
    }

    private static JSONObject error(String message) {
        try {
            return new JSONObject().put("status", "error").put("message", message);
        } catch (Exception e) {
            return new JSONObject();
        }
    }
}
