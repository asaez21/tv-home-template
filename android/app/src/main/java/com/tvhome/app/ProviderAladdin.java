package com.tvhome.app;

import org.json.JSONArray;
import org.json.JSONObject;

import java.net.URLEncoder;
import java.util.Base64;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/**
 * Aladdin Connect (Genie) garage doors: signs in through the Aladdin Connect app's Cognito client,
 * shows each door open or closed, and may only close a door from the TV, never open one.
 *
 * Adapted from Mantel by Felix Jimenez (github.com/fjimenez77/mantel-tv-dashboard, Apache 2.0),
 * android/src/com/mantel/tv/Providers.java (alLogin, alDoors, alCommand) and
 * HomeScreen-service/providers.js. See NOTICE.
 */
final class ProviderAladdin extends Provider {

    private static final String CLIENT = "27iic8c3bvslqngl3hso83t74b";
    private static final String CLIENT_SECRET = "7bokto0ep96055k42fnrmuth84k7jdcjablestb7j53o8lp63v5";
    private static final String COGNITO = "https://cognito-idp.us-east-2.amazonaws.com/";
    private static final String API = "https://api.smartgarage.systems";
    private static final int TIMEOUT = 20000;

    // The door status numbers the Aladdin API answers with, and what they mean.
    private static final String[] STATUS = { "Unknown", "Open", "Opening", "Open", "Closed", "Closing", "Closed", "Not set up" };

    /** Access tokens live only in memory, per account: { token, expiresAt }. */
    private static final Map<String, Object[]> TOKENS = new ConcurrentHashMap<>();

    @Override
    List<Brand> brands() {
        return Collections.singletonList(new Brand("aladdin", "Aladdin Connect", new String[] { "locks" },
            "Garage doors. Your Aladdin Connect email and password are used once to sign in; Ale TV keeps only the sign-in Aladdin gives back. The TV can close a door, never open one.",
            EMAIL_PASSWORD, true));
    }

    @Override
    Step connect(String brand, String step, JSONObject fields, String code, Pending pending) throws Exception {
        if (!"start".equals(step)) throw new ProviderError("Start again with your email and password.");
        String email = fields.optString("email").trim();
        String password = fields.optString("password");
        if (email.isEmpty() || password.isEmpty()) throw new ProviderError("Enter your Aladdin Connect email and password.");
        JSONObject a = cognito(new JSONObject().put("AuthFlow", "USER_PASSWORD_AUTH").put("ClientId", CLIENT)
            .put("AuthParameters", new JSONObject().put("USERNAME", email).put("PASSWORD", password).put("SECRET_HASH", secretHash(email))));
        String refresh = a.optString("RefreshToken");
        if (refresh.isEmpty()) throw new ProviderError("Aladdin Connect didn't finish the sign-in. Try again.");
        // The email is needed again for each refresh (it's part of Cognito's secret hash).
        return Step.done(email, new JSONObject().put("email", email).put("refresh", refresh));
    }

    @Override
    boolean read(Account account, Devices out) throws Exception {
        boolean[] changed = { false };
        Http.Resp r = api(account, "GET", "/devices", null, changed);
        if (r.status >= 400 || r.json == null) throw new ProviderError("Aladdin Connect isn't answering right now (HTTP " + r.status + ").");
        JSONArray devs = r.json.optJSONArray("devices");
        if (devs != null) for (int i = 0; i < devs.length(); i++) {
            JSONObject d = devs.optJSONObject(i);
            if (d == null) continue;
            JSONArray doors = d.optJSONArray("doors");
            if (doors == null) continue;
            for (int j = 0; j < doors.length(); j++) {
                JSONObject o = doors.optJSONObject(j);
                if (o == null) continue;
                int st = o.optInt("status", 0);
                String status = st >= 0 && st < STATUS.length ? STATUS[st] : "Unknown";
                boolean online = o.optInt("link_status", 3) == 3;
                String state;
                if (st == 1 || st == 2 || st == 3) state = "open";
                else if (st == 4 || st == 5 || st == 6) state = "closed";
                else state = "unknown";
                String name = o.optString("name", "");
                JSONObject c = new JSONObject()
                    .put("id", d.optString("id") + ":" + o.optString("door_index"))
                    .put("name", name.isEmpty() ? "Garage" : name)
                    .put("type", "garage")
                    .put("state", online ? state : "unknown")
                    .put("label", online ? status : "Offline");
                if (o.has("battery_level") && !o.isNull("battery_level")) c.put("battery", o.optInt("battery_level"));
                JSONArray actions = new JSONArray();
                if (online && (st == 1 || st == 3)) actions.put("close"); // open and standing still
                c.put("actions", actions);
                out.controls.add(c);
            }
        }
        return changed[0];
    }

    @Override
    JSONObject act(Account account, JSONObject req) throws Exception {
        if (!"close".equals(req.optString("action"))) throw new ProviderError("That can't be done from the TV.");
        String id = req.optString("id");
        int colon = id.lastIndexOf(':');
        if (colon <= 0 || colon == id.length() - 1) throw new ProviderError("That garage door isn't on this account any more.");
        String device = id.substring(0, colon), index = id.substring(colon + 1);
        String path = "/command/devices/" + URLEncoder.encode(device, "UTF-8") + "/doors/" + URLEncoder.encode(index, "UTF-8");
        Http.Resp r = api(account, "POST", path, new JSONObject().put("command", "CLOSE_DOOR"), new boolean[1]);
        if (r.status >= 300) throw new ProviderError("Aladdin Connect didn't take the command (HTTP " + r.status + "). Try again.");
        return new JSONObject();
    }

    // ---- API ----

    /** One API call with a fresh access token; on 401 gets a new token and tries once more. */
    private static Http.Resp api(Account account, String method, String path, JSONObject body, boolean[] changed) throws Exception {
        for (int attempt = 0; ; attempt++) {
            Map<String, String> h = new HashMap<>();
            h.put("Authorization", "Bearer " + token(account, changed));
            h.put("Accept", "application/json");
            if (body != null) h.put("Content-Type", "application/json");
            Http.Resp r = Http.request(method, API + path, h, body == null ? null : body.toString().getBytes("UTF-8"), TIMEOUT);
            if (r.status == 401 && attempt == 0) {
                TOKENS.remove(account.id);
                continue;
            }
            if (r.status == 401) throw new ProviderError("Aladdin Connect signed Ale TV out. Connect it again.", false, true);
            return r;
        }
    }

    private static String token(Account account, boolean[] changed) throws Exception {
        Object[] t = TOKENS.get(account.id);
        if (t != null && System.currentTimeMillis() < (Long) t[1]) return (String) t[0];
        String email = account.secret.optString("email");
        String refresh = account.secret.optString("refresh");
        if (refresh.isEmpty()) throw new ProviderError("Aladdin Connect isn't signed in. Connect it again.", false, true);
        JSONObject a;
        try {
            a = cognito(new JSONObject().put("AuthFlow", "REFRESH_TOKEN_AUTH").put("ClientId", CLIENT)
                .put("AuthParameters", new JSONObject().put("REFRESH_TOKEN", refresh).put("SECRET_HASH", secretHash(email))));
        } catch (ProviderError e) {
            throw new ProviderError("The Aladdin Connect sign-in ran out. Connect it again.", false, true);
        }
        String access = a.optString("AccessToken");
        TOKENS.put(account.id, new Object[] { access, System.currentTimeMillis() + (a.optLong("ExpiresIn", 3600) - 120) * 1000 });
        String newRefresh = a.optString("RefreshToken");
        if (!newRefresh.isEmpty() && !newRefresh.equals(refresh)) {
            account.secret.put("refresh", newRefresh);
            changed[0] = true;
        }
        return access;
    }

    /** Cognito InitiateAuth; answers AuthenticationResult or throws a ProviderError. */
    private static JSONObject cognito(JSONObject params) throws Exception {
        Map<String, String> h = new HashMap<>();
        h.put("Content-Type", "application/x-amz-json-1.1");
        h.put("X-Amz-Target", "AWSCognitoIdentityProviderService.InitiateAuth");
        Http.Resp r = Http.request("POST", COGNITO, h, params.toString().getBytes("UTF-8"), TIMEOUT);
        JSONObject a = r.json == null ? null : r.json.optJSONObject("AuthenticationResult");
        if (r.status >= 400 || a == null) {
            String type = r.json == null ? "" : r.json.optString("__type", "");
            String m = r.json == null ? "" : r.json.optString("message", "");
            if ((type + " " + m).matches("(?is).*(Incorrect|NotAuthorized|UserNotFound).*")) {
                throw new ProviderError("Aladdin Connect didn't accept that email and password.");
            }
            throw new ProviderError(m.isEmpty() ? "Aladdin Connect sign-in didn't work (HTTP " + r.status + "). Try again." : m);
        }
        return a;
    }

    /** Cognito's SECRET_HASH: base64(HMAC-SHA256(client secret, username + client id)). */
    private static String secretHash(String user) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(CLIENT_SECRET.getBytes("UTF-8"), "HmacSHA256"));
        return Base64.getEncoder().encodeToString(mac.doFinal((user + CLIENT).getBytes("UTF-8")));
    }
}
