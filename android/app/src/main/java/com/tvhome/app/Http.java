package com.tvhome.app;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * A small HTTPS client for signing in to the services behind the widgets (Connections.java):
 * redirects aren't followed and the Set-Cookie headers are kept, because sign-in pages like Ring's
 * need both.
 *
 * Adapted from Mantel by Felix Jimenez (github.com/fjimenez77/mantel-tv-dashboard, Apache 2.0),
 * android/src/com/mantel/tv/Http.java. See NOTICE.
 */
final class Http {

    static final class Resp {
        int status;
        String location;
        String text = "";
        final List<String> setCookies = new ArrayList<>();
        JSONObject json; // the body, when it's a JSON object
    }

    private Http() {}

    static Resp request(String method, String url, Map<String, String> headers, byte[] body, int timeoutMs) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        try {
            c.setInstanceFollowRedirects(false);
            c.setRequestMethod(method);
            c.setConnectTimeout(timeoutMs);
            c.setReadTimeout(timeoutMs);
            c.setUseCaches(false);
            if (headers != null) for (Map.Entry<String, String> h : headers.entrySet()) c.setRequestProperty(h.getKey(), h.getValue());
            if (body != null) {
                c.setDoOutput(true);
                c.setFixedLengthStreamingMode(body.length);
                try (OutputStream os = c.getOutputStream()) {
                    os.write(body);
                }
            }
            Resp r = new Resp();
            r.status = c.getResponseCode();
            r.location = c.getHeaderField("Location");
            for (Map.Entry<String, List<String>> h : c.getHeaderFields().entrySet()) {
                if (h.getKey() != null && h.getKey().equalsIgnoreCase("Set-Cookie")) r.setCookies.addAll(h.getValue());
            }
            InputStream in = r.status >= 400 ? c.getErrorStream() : c.getInputStream();
            if (in != null) {
                try (InputStream is = in) {
                    ByteArrayOutputStream bo = new ByteArrayOutputStream();
                    byte[] buf = new byte[8192];
                    int n;
                    while ((n = is.read(buf)) > 0) bo.write(buf, 0, n);
                    r.text = bo.toString("UTF-8");
                }
            }
            String t = r.text.trim();
            if (t.startsWith("{")) {
                try {
                    r.json = new JSONObject(t);
                } catch (Exception ignored) {
                    // not JSON after all
                }
            }
            return r;
        } finally {
            c.disconnect();
        }
    }

    /** "a=1&b=2" from name, value, name, value… */
    static String form(String... kv) throws Exception {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i + 1 < kv.length; i += 2) {
            if (sb.length() > 0) sb.append('&');
            sb.append(URLEncoder.encode(kv[i], "UTF-8")).append('=').append(URLEncoder.encode(kv[i + 1] == null ? "" : kv[i + 1], "UTF-8"));
        }
        return sb.toString();
    }
}
