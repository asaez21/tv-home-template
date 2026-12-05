package com.tvhome.app;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * One brand (or a few from the same company) behind the device widgets: how to sign in from the
 * phone page, how to read its devices, and the few things the TV may do with them. Connections.java
 * keeps the accounts and calls these; each brand lives in its own Provider*.java file.
 *
 * Every provider hands back the same shapes (see {@link Devices}), so the widgets don't care which
 * brand a camera or a lock came from.
 *
 * Rules every provider follows:
 *  - Passwords are used to sign in and never put in the account's secret; keep only tokens,
 *    cookies or keys the brand hands back (or, for devices on the home network, what they need).
 *  - Never wake a car, never unlock a door, open a garage or disarm an alarm from the TV: the TV
 *    may only do the safe direction (lock, close, arm) and harmless things (lights, thermostat).
 *  - Network calls use timeouts (Http.request's timeoutMs), at most ~20 s each.
 *  - Messages are plain, short sentences a person can act on; they're shown as they are.
 */
abstract class Provider {

    /** A brand on the phone page. */
    static final class Brand {
        final String id;
        final String name;
        final String[] kinds; // cameras, climate, locks, car, energy, network, calendar, deliveries
        final String note;    // one line under the sign-in form (what's kept, what's needed)
        final String[][] fields; // { name, label, input type: email | password | text | url | number }
        final boolean ready;

        Brand(String id, String name, String[] kinds, String note, String[][] fields, boolean ready) {
            this.id = id;
            this.name = name;
            this.kinds = kinds;
            this.note = note;
            this.fields = fields;
            this.ready = ready;
        }
    }

    static final String[][] EMAIL_PASSWORD = { { "email", "Email", "email" }, { "password", "Password", "password" } };

    /** The answer to one sign-in step. */
    static final class Step {
        final String status; // "code" (ask for a code), "done" (signed in)
        final String message;
        final String label;  // done: what the account is called on the TV (usually the email)
        final JSONObject secret; // done: what to keep (tokens, keys), never a password

        private Step(String status, String message, String label, JSONObject secret) {
            this.status = status;
            this.message = message;
            this.label = label;
            this.secret = secret;
        }

        /** Ask the phone for the code the brand sent ("Ring sent you a code…"). */
        static Step code(String message) {
            return new Step("code", message, null, null);
        }

        static Step done(String label, JSONObject secret) {
            return new Step("done", null, label, secret);
        }
    }

    /** Something went wrong that the person can fix; the message is shown as it is. */
    static class ProviderError extends Exception {
        final boolean badCode;     // the code was wrong: ask for it again
        final boolean signedOut;   // the sign-in ran out: connect again

        ProviderError(String message) {
            this(message, false, false);
        }

        ProviderError(String message, boolean badCode, boolean signedOut) {
            super(message);
            this.badCode = badCode;
            this.signedOut = signedOut;
        }
    }

    /** Where a provider keeps a sign-in that's waiting for a code (one per brand at a time). */
    static final class Pending {
        Object session;
        String label;
    }

    /** A connected account, as Connections stores it. `secret` may be changed by read/act (then save). */
    static final class Account {
        final String id;
        final String brand;
        final String label;
        final JSONObject secret;
        final String hwid; // one id for this TV, for brands that ask which device is calling

        Account(String id, String brand, String label, JSONObject secret, String hwid) {
            this.id = id;
            this.brand = brand;
            this.label = label;
            this.secret = secret;
            this.hwid = hwid;
        }
    }

    /**
     * What a provider found, by kind. Each entry is a JSONObject with an "id" unique within the
     * account; Connections adds "account" and "brand". The keys (all optional except id and name):
     *
     *  cameras:     id, name, detail ("Doorbell · motion 2 min ago"), online (bool), snapshot (bool:
     *               act "snapshot" works), live (bool), battery (0-100), motionAt (ms)
     *  controls:    id, name, type (light | lock | garage | alarm | blinds | switch), state
     *               (on | off | locked | unlocked | open | closed | armed | disarmed | unknown),
     *               label ("On · 70%", "Locked", "Armed (stay)"), battery (0-100),
     *               actions (array of what the TV may do: "on", "off", "lock", "close", "arm")
     *  thermostats: id, name, indoor (number), target (number), unit ("F" | "C"),
     *               mode (heat | cool | auto | off), label ("Heating to 70°"), canSet (bool),
     *               humidity (0-100)
     *  cars:        id, name, battery (0-100), range (number), rangeUnit ("mi" | "km"), charging (bool),
     *               chargeLabel ("Charging · 11 kW · full by 10:05 pm"), locked (bool), climateOn (bool),
     *               sentry (bool), trunkOpen (bool), doorsOpen (bool), where (home | away | driving),
     *               whereLabel ("At home"), insideTemp (number), tires ("ok" | "low"), asleep (bool),
     *               updatedAt (ms)
     *  events:      id, title, start (ms), end (ms), allDay (bool), calendar (name), where (place)
     *  energy:      id, name, solarW, homeW, gridW (+ from grid, - to grid), batteryPct, batteryW
     *  network:     id, name, online (bool), clients (count), latencyMs, lossPct, uptimeSec,
     *               downMbps, upMbps, devices (array of { name, online })
     */
    static final class Devices {
        final List<JSONObject> cameras = new ArrayList<>();
        final List<JSONObject> controls = new ArrayList<>();
        final List<JSONObject> thermostats = new ArrayList<>();
        final List<JSONObject> cars = new ArrayList<>();
        final List<JSONObject> events = new ArrayList<>();
        final List<JSONObject> energy = new ArrayList<>();
        final List<JSONObject> network = new ArrayList<>();

        JSONObject toJson() throws Exception {
            return new JSONObject()
                .put("cameras", new JSONArray(cameras))
                .put("controls", new JSONArray(controls))
                .put("thermostats", new JSONArray(thermostats))
                .put("cars", new JSONArray(cars))
                .put("events", new JSONArray(events))
                .put("energy", new JSONArray(energy))
                .put("network", new JSONArray(network));
        }
    }

    /** The brands this provider covers. */
    abstract List<Brand> brands();

    /**
     * One sign-in step. step is "start" (with the phone page's fields) or "code" (with the code the
     * brand sent). Keep a session that waits for a code in `pending`.
     */
    abstract Step connect(String brand, String step, JSONObject fields, String code, Pending pending) throws Exception;

    /**
     * Reads everything for one account into `out`. Return true if account.secret changed (a new
     * token), so Connections saves it. Throw ProviderError(signedOut = true) when the sign-in has run
     * out for good.
     */
    abstract boolean read(Account account, Devices out) throws Exception;

    /**
     * Does one thing: req = { action, id, value }. Actions: "snapshot" (cameras: answer
     * { jpeg: base64 }), "on" / "off" (lights, switches), "lock", "close", "arm", "setTemp"
     * (value = number). Answer {} when done. Unknown actions: throw ProviderError.
     */
    abstract JSONObject act(Account account, JSONObject req) throws Exception;
}
