package com.tvhome.app;

/*
 * Adapted from Mantel by Felix Jimenez (github.com/fjimenez77/mantel-tv-dashboard, Apache 2.0),
 * HomeScreen-service/providers.js (unifiClients), android/src/com/mantel/tv/NetScan.java and
 * HomeScreen/js/unifi.js / network.js. See NOTICE.
 */

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.Inet6Address;
import java.net.InetAddress;
import java.net.URL;
import java.net.URLEncoder;
import java.security.SecureRandom;
import java.security.cert.X509Certificate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

/**
 * A UniFi network, read from the UniFi OS console on the home network (UDM, UDR, UCG, Cloud Key…)
 * through its local Network Integration API, with an API key made on the console (Network →
 * Settings → Control Plane → Integrations). Read-only.
 *
 * The console uses a self-signed certificate, so for this provider only, and only when the
 * address is on the home network (a private address), that one connection accepts it. Nothing
 * else in the app changes how it checks certificates.
 *
 * The secret keeps the console's address and the API key.
 */
final class ProviderUnifi extends Provider {

    private static final int CONNECT_TIMEOUT = 8000;
    private static final int READ_TIMEOUT = 10000;
    private static final String BASE = "/proxy/network/integration/v1";

    @Override
    List<Brand> brands() {
        return Collections.singletonList(new Brand("unifi", "UniFi", new String[] { "network" },
            "Reads your UniFi console on your home network. Make an API key on the console (Network → Settings → Control Plane → Integrations). Ale TV keeps the address and the key.",
            new String[][] { { "address", "Console address, like 192.168.1.1", "text" }, { "apiKey", "API key", "password" } }, true));
    }

    @Override
    Step connect(String brand, String step, JSONObject fields, String code, Pending pending) throws Exception {
        String address = clean(fields.optString("address"));
        String key = fields.optString("apiKey").trim();
        if (address.isEmpty() || key.isEmpty()) throw new ProviderError("Enter the console's address and an API key.");
        JSONObject secret = new JSONObject().put("address", address).put("apiKey", key);
        site(secret); // checks the address and the key
        return Step.done("UniFi at " + address, secret);
    }

    @Override
    boolean read(Account account, Devices out) throws Exception {
        JSONObject site = site(account.secret);
        String id = site.optString("id");
        JSONObject entry = new JSONObject()
            .put("id", id)
            .put("name", siteName(site))
            .put("online", true); // the console answered

        JSONObject clients = get(account.secret, BASE + "/sites/" + enc(id) + "/clients?limit=200");
        JSONArray cl = clients.optJSONArray("data");
        entry.put("clients", clients.optInt("totalCount", cl == null ? 0 : cl.length()));

        // UniFi gear (gateway, switches, access points), offline first. Best effort, like Mantel's
        // device list: the network entry still shows without it.
        try {
            JSONObject devs = get(account.secret, BASE + "/sites/" + enc(id) + "/devices?limit=200");
            JSONArray dl = devs.optJSONArray("data");
            List<JSONObject> off = new ArrayList<>(), on = new ArrayList<>();
            for (int i = 0; dl != null && i < dl.length(); i++) {
                JSONObject d = dl.optJSONObject(i);
                if (d == null) continue;
                boolean online = "ONLINE".equalsIgnoreCase(d.optString("state"));
                String name = d.optString("name");
                if (name.isEmpty()) name = d.optString("model", "UniFi device");
                (online ? on : off).add(new JSONObject().put("name", name).put("online", online));
            }
            JSONArray devices = new JSONArray();
            for (JSONObject d : off) devices.put(d);
            for (JSONObject d : on) devices.put(d);
            entry.put("devices", devices);
        } catch (ProviderError | java.io.IOException ignored) {
            // older consoles may not list devices here
        }
        out.network.add(entry);
        return false;
    }

    @Override
    JSONObject act(Account account, JSONObject req) throws Exception {
        throw new ProviderError("That can't be done from the TV.");
    }

    // ---- the console ----

    /** The first site on the console, as Mantel reads it. */
    private static JSONObject site(JSONObject secret) throws Exception {
        JSONObject sites = get(secret, BASE + "/sites");
        JSONArray d = sites.optJSONArray("data");
        if (d == null || d.length() == 0 || d.optJSONObject(0) == null) throw new ProviderError("That console has no UniFi network site.");
        return d.getJSONObject(0);
    }

    private static String siteName(JSONObject site) {
        String n = site.optString("name").trim();
        return n.isEmpty() || "Default".equalsIgnoreCase(n) ? "Home network" : n;
    }

    /** "https://192.168.1.1/" → "192.168.1.1" (a port stays). */
    private static String clean(String address) {
        return address.trim().replaceAll("^(?i)https?://", "").replaceAll("[/?#].*$", "");
    }

    /**
     * GET on the console with the API key. The address must be on the home network; the request
     * goes to the address it resolved to (so it can't be swapped in between), and only that
     * connection accepts the console's self-signed certificate, and only from that address.
     */
    private static JSONObject get(JSONObject secret, String path) throws Exception {
        String address = clean(secret.optString("address"));
        String host = address;
        int port = 443;
        if (address.startsWith("[")) { // [fd00::1]:8443
            int end = address.indexOf(']');
            if (end < 0) throw new ProviderError("That console address doesn't look right. Use one like 192.168.1.1.");
            host = address.substring(1, end);
            String rest = address.substring(end + 1);
            if (rest.startsWith(":")) port = port(rest.substring(1));
        } else if (address.indexOf(':') >= 0 && address.indexOf(':') == address.lastIndexOf(':')) { // 192.168.1.1:8443
            host = address.substring(0, address.indexOf(':'));
            port = port(address.substring(address.indexOf(':') + 1));
        }
        if (host.isEmpty()) throw new ProviderError("Enter the console's address, like 192.168.1.1.");

        InetAddress ip;
        try {
            ip = InetAddress.getByName(host);
        } catch (Exception e) {
            throw new ProviderError("Can't find the console at " + address + ". Use its address, like 192.168.1.1.");
        }
        if (!onHomeNetwork(ip)) {
            throw new ProviderError("The console's address must be on your home network, like 192.168.1.1.");
        }
        final String literal = ip.getHostAddress().replaceAll("%.*$", "");
        String urlHost = ip instanceof Inet6Address ? "[" + literal + "]" : literal;

        TrustManager[] acceptConsole = { new X509TrustManager() {
            @Override
            public void checkClientTrusted(X509Certificate[] chain, String authType) {
                // not used: the TV is the client
            }

            @Override
            public void checkServerTrusted(X509Certificate[] chain, String authType) throws java.security.cert.CertificateException {
                if (chain == null || chain.length == 0) throw new java.security.cert.CertificateException("No certificate");
            }

            @Override
            public X509Certificate[] getAcceptedIssuers() {
                return new X509Certificate[0];
            }
        } };
        SSLContext ssl = SSLContext.getInstance("TLS");
        ssl.init(null, acceptConsole, new SecureRandom());

        HttpsURLConnection c = (HttpsURLConnection) new URL("https://" + urlHost + ":" + port + path).openConnection();
        try {
            c.setSSLSocketFactory(ssl.getSocketFactory());
            c.setHostnameVerifier((h, session) -> h != null && h.replaceAll("^\\[|\\]$", "").replaceAll("%.*$", "").equalsIgnoreCase(literal));
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(CONNECT_TIMEOUT);
            c.setReadTimeout(READ_TIMEOUT);
            c.setUseCaches(false);
            c.setRequestProperty("X-API-KEY", secret.optString("apiKey"));
            c.setRequestProperty("Accept", "application/json");
            int status;
            try {
                status = c.getResponseCode();
            } catch (Exception e) {
                throw new ProviderError("Can't reach the UniFi console at " + address + ". Check the address and that the TV is on the same network.");
            }
            if (status == 401 || status == 403) {
                throw new ProviderError("The UniFi console turned down the API key. Make a new one and connect UniFi again.", false, true);
            }
            if (status == 404) {
                throw new ProviderError("That console doesn't offer UniFi's API. Update UniFi Network, or check the address.");
            }
            if (status >= 300) throw new ProviderError("The UniFi console answered with an error (" + status + "). Try again in a minute.");
            String text;
            try (InputStream in = c.getInputStream()) {
                ByteArrayOutputStream bo = new ByteArrayOutputStream();
                byte[] buf = new byte[8192];
                int n;
                while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
                text = bo.toString("UTF-8");
            }
            try {
                return new JSONObject(text.trim());
            } catch (Exception e) {
                throw new ProviderError("The UniFi console sent something unexpected. Check the address.");
            }
        } finally {
            c.disconnect();
        }
    }

    /** Private (10.x, 172.16–31.x, 192.168.x), link-local or IPv6 unique-local: the home network. */
    private static boolean onHomeNetwork(InetAddress ip) {
        if (ip.isSiteLocalAddress() || ip.isLinkLocalAddress()) return true;
        if (ip instanceof Inet6Address) {
            byte first = ip.getAddress()[0];
            return (first & 0xFE) == 0xFC; // fc00::/7
        }
        return false;
    }

    private static int port(String s) throws ProviderError {
        try {
            int p = Integer.parseInt(s.trim());
            if (p > 0 && p < 65536) return p;
        } catch (NumberFormatException ignored) {
            // falls through
        }
        throw new ProviderError("That console address doesn't look right. Use one like 192.168.1.1.");
    }

    private static String enc(String s) throws Exception {
        return URLEncoder.encode(s == null ? "" : s, "UTF-8");
    }
}
