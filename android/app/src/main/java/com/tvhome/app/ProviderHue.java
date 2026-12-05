package com.tvhome.app;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Iterator;
import java.util.List;

import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

/**
 * Philips Hue rooms, through the Hue Bridge on the home network (local API v1). Sign-in is the
 * bridge's link button; the account keeps the bridge's address and the key it hands back.
 *
 * The app doesn't allow plain http, so the bridge is called over https. Its certificate is
 * self-signed (named after the bridge, not its address), so the first connection remembers the
 * certificate's fingerprint and later calls only talk to that same bridge.
 */
final class ProviderHue extends Provider {

    private static final int TIMEOUT_MS = 8_000;

    @Override
    List<Brand> brands() {
        return Collections.singletonList(new Brand("hue", "Philips Hue", new String[] { "climate" },
            "Press the button on your Hue Bridge, then tap Connect within 30 seconds.",
            new String[][] { { "address", "Bridge address, like 192.168.1.20 (optional)", "text" } }, true));
    }

    @Override
    Step connect(String brand, String step, JSONObject fields, String code, Pending pending) throws Exception {
        String address = fields.optString("address").trim().replaceFirst("(?i)^https?://", "").replaceAll("/+$", "");
        if (address.isEmpty()) {
            List<String> found = discover();
            if (found.isEmpty()) throw new ProviderError("Couldn't find a Hue Bridge on your network. Enter its address.");
            if (found.size() > 1) throw new ProviderError("Found more than one Hue Bridge. Enter the address of the one to use.");
            address = found.get(0);
        } else if (!address.matches("[A-Za-z0-9.\\-:\\[\\]]+")) {
            throw new ProviderError("Enter the bridge address, like 192.168.1.20.");
        }

        String[] pin = new String[1];
        Object r;
        try {
            r = call("POST", address, "/api", new JSONObject().put("devicetype", "ale_tv#tv").toString(), null, pin);
        } catch (java.io.IOException e) {
            throw new ProviderError("Couldn't reach the Hue Bridge at " + address + ". Check the address.");
        }
        JSONObject first = r instanceof JSONArray ? ((JSONArray) r).optJSONObject(0) : null;
        if (first == null) throw new ProviderError("That doesn't look like a Hue Bridge.");
        JSONObject err = first.optJSONObject("error");
        if (err != null) {
            if (err.optInt("type") == 101) throw new ProviderError("Press the button on the Hue Bridge, then tap Connect again.");
            throw new ProviderError("The Hue Bridge said: " + err.optString("description", "no") + ".");
        }
        String username = first.optJSONObject("success") == null ? "" : first.optJSONObject("success").optString("username");
        if (username.isEmpty()) throw new ProviderError("The Hue Bridge didn't give a key. Try again.");
        return Step.done("Hue Bridge", new JSONObject().put("address", address).put("username", username).put("pin", pin[0]));
    }

    @Override
    boolean read(Account account, Devices out) throws Exception {
        Object r = get(account, "/groups");
        if (!(r instanceof JSONObject)) return false;
        JSONObject groups = (JSONObject) r;
        List<String> ids = new ArrayList<>();
        for (Iterator<String> it = groups.keys(); it.hasNext(); ) ids.add(it.next());
        Collections.sort(ids, (a, b) -> {
            try {
                return Integer.compare(Integer.parseInt(a), Integer.parseInt(b));
            } catch (NumberFormatException e) {
                return a.compareTo(b);
            }
        });
        for (String n : ids) {
            JSONObject g = groups.optJSONObject(n);
            if (g == null || !"Room".equals(g.optString("type"))) continue;
            JSONArray lights = g.optJSONArray("lights");
            if (lights == null || lights.length() == 0) continue;
            JSONObject state = g.optJSONObject("state");
            JSONObject action = g.optJSONObject("action");
            boolean on = state != null ? state.optBoolean("any_on") : action != null && action.optBoolean("on");
            String label = "Off";
            if (on) {
                label = "On";
                if (action != null && action.has("bri")) {
                    int pct = Math.max(1, Math.round(action.optInt("bri") * 100f / 254f));
                    label = "On · " + pct + "%";
                }
            }
            out.controls.add(new JSONObject()
                .put("id", "group-" + n)
                .put("name", g.optString("name", "Room " + n))
                .put("type", "light")
                .put("state", on ? "on" : "off")
                .put("label", label)
                .put("actions", new JSONArray().put("on").put("off")));
        }
        return false;
    }

    @Override
    JSONObject act(Account account, JSONObject req) throws Exception {
        String action = req.optString("action");
        String id = req.optString("id");
        if (!("on".equals(action) || "off".equals(action)) || !id.matches("group-\\d+")) {
            throw new ProviderError("That can't be done from the TV.");
        }
        Object r = request(account, "PUT", "/groups/" + id.substring(6) + "/action",
            new JSONObject().put("on", "on".equals(action)).toString());
        if (r instanceof JSONArray) {
            JSONObject first = ((JSONArray) r).optJSONObject(0);
            JSONObject err = first == null ? null : first.optJSONObject("error");
            if (err != null) throw new ProviderError("The Hue Bridge said no: " + err.optString("description", "error") + ".");
        }
        return new JSONObject();
    }

    // ---- the bridge ----

    private static Object get(Account account, String path) throws Exception {
        return request(account, "GET", path, null);
    }

    /** One call to /api/<key><path>; turns the bridge's errors into plain messages. */
    private static Object request(Account account, String method, String path, String body) throws Exception {
        String address = account.secret.optString("address");
        String user = account.secret.optString("username");
        String pin = account.secret.optString("pin", null);
        if (address.isEmpty() || user.isEmpty()) throw new ProviderError("Connect the Hue Bridge again.", false, true);
        Object r;
        try {
            r = call(method, address, "/api/" + user + path, body, pin, null);
        } catch (java.io.IOException e) {
            throw new ProviderError("Couldn't reach the Hue Bridge. Is it on and connected?");
        }
        if (r instanceof JSONArray) {
            JSONObject first = ((JSONArray) r).optJSONObject(0);
            JSONObject err = first == null ? null : first.optJSONObject("error");
            if (err != null && err.optInt("type") == 1) {
                throw new ProviderError("The Hue Bridge no longer knows this TV. Connect it again.", false, true);
            }
        }
        return r;
    }

    /**
     * An https call to the bridge. With `pin`, only a bridge with that certificate is accepted; with
     * `seen`, the certificate's fingerprint is handed back (first connection).
     */
    private static Object call(String method, String address, String path, String body, String pin, String[] seen) throws Exception {
        final String expect = pin == null || pin.isEmpty() ? null : pin;
        X509TrustManager tm = new X509TrustManager() {
            @Override
            public void checkClientTrusted(X509Certificate[] chain, String authType) throws CertificateException {
                throw new CertificateException("not a server");
            }

            @Override
            public void checkServerTrusted(X509Certificate[] chain, String authType) throws CertificateException {
                if (chain == null || chain.length == 0) throw new CertificateException("no certificate");
                String fp = fingerprint(chain[0]);
                if (expect != null && !expect.equalsIgnoreCase(fp)) throw new CertificateException("a different bridge");
                if (seen != null) seen[0] = fp;
            }

            @Override
            public X509Certificate[] getAcceptedIssuers() {
                return new X509Certificate[0];
            }
        };
        SSLContext ssl = SSLContext.getInstance("TLS");
        ssl.init(null, new TrustManager[] { tm }, null);

        HttpsURLConnection c = (HttpsURLConnection) new URL("https://" + address + path).openConnection();
        try {
            c.setSSLSocketFactory(ssl.getSocketFactory());
            c.setHostnameVerifier((host, session) -> true); // the certificate is pinned instead
            c.setInstanceFollowRedirects(false);
            c.setRequestMethod(method);
            c.setConnectTimeout(TIMEOUT_MS);
            c.setReadTimeout(TIMEOUT_MS);
            c.setUseCaches(false);
            if (body != null) {
                byte[] b = body.getBytes(StandardCharsets.UTF_8);
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type", "application/json");
                c.setFixedLengthStreamingMode(b.length);
                try (OutputStream os = c.getOutputStream()) {
                    os.write(b);
                }
            }
            int status = c.getResponseCode();
            InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream();
            String text = "";
            if (in != null) {
                try (InputStream is = in) {
                    ByteArrayOutputStream bo = new ByteArrayOutputStream();
                    byte[] buf = new byte[8192];
                    int n;
                    while ((n = is.read(buf)) > 0) bo.write(buf, 0, n);
                    text = bo.toString("UTF-8");
                }
            }
            if (status != 200) throw new ProviderError("The Hue Bridge answered with an error (" + status + ").");
            text = text.trim();
            try {
                if (text.startsWith("[")) return new JSONArray(text);
                if (text.startsWith("{")) return new JSONObject(text);
            } catch (Exception ignored) {
                // fall through
            }
            throw new ProviderError("That doesn't look like a Hue Bridge.");
        } finally {
            c.disconnect();
        }
    }

    private static String fingerprint(X509Certificate cert) throws CertificateException {
        try {
            byte[] d = MessageDigest.getInstance("SHA-256").digest(cert.getEncoded());
            StringBuilder sb = new StringBuilder();
            for (byte b : d) sb.append(String.format("%02x", b));
            return sb.toString();
        } catch (Exception e) {
            throw new CertificateException("can't read the certificate");
        }
    }

    /** Bridges on this network, from Philips' discovery service. */
    private static List<String> discover() throws Exception {
        List<String> found = new ArrayList<>();
        Http.Resp r;
        try {
            r = Http.request("GET", "https://discovery.meethue.com/", null, null, TIMEOUT_MS);
        } catch (java.io.IOException e) {
            throw new ProviderError("Couldn't look for the Hue Bridge. Enter its address.");
        }
        if (r.status == 429) throw new ProviderError("Hue's search is busy. Wait a minute, or enter the bridge address.");
        if (r.status != 200) return found;
        try {
            JSONArray list = new JSONArray(r.text.trim());
            for (int i = 0; i < list.length(); i++) {
                JSONObject b = list.optJSONObject(i);
                String ip = b == null ? "" : b.optString("internalipaddress");
                if (!ip.isEmpty() && !found.contains(ip)) found.add(ip);
            }
        } catch (Exception ignored) {
            // nothing usable
        }
        return found;
    }
}
