package com.tvhome.app;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.Map;

/**
 * Plain http to devices on the home network (a camera that has no https). Android blocks plain http
 * for the app as a whole, and rightly so on the internet; this one door only opens to private
 * addresses (192.168.x, 10.x, 172.16-31.x, link-local), so nothing leaves the house unencrypted.
 * HTTP/1.0, one request per connection, no redirects, at most 4 MB.
 */
final class LocalHttp {

    private LocalHttp() {}

    private static final int MAX = 4 * 1024 * 1024;

    /** Private, link-local or IPv6 unique-local: somewhere on the home network. */
    static boolean onHomeNetwork(InetAddress ip) {
        if (ip.isSiteLocalAddress() || ip.isLinkLocalAddress()) return true;
        byte[] b = ip.getAddress();
        return b.length == 16 && (b[0] & 0xfe) == 0xfc;
    }

    static ProviderRing.Bytes request(String method, String url, Map<String, String> headers, byte[] body, int timeoutMs) throws Exception {
        URI u = new URI(url);
        if (!"http".equalsIgnoreCase(u.getScheme()) || u.getHost() == null) throw new java.io.IOException("Not a local http address");
        InetAddress ip = InetAddress.getByName(u.getHost());
        if (!onHomeNetwork(ip)) throw new Provider.ProviderError("That address isn't on your home network. Use the camera's address, like 192.168.1.50.");
        int port = u.getPort() > 0 ? u.getPort() : 80;
        String path = (u.getRawPath() == null || u.getRawPath().isEmpty() ? "/" : u.getRawPath()) + (u.getRawQuery() != null ? "?" + u.getRawQuery() : "");

        try (Socket s = new Socket()) {
            s.connect(new InetSocketAddress(ip, port), timeoutMs);
            s.setSoTimeout(timeoutMs);
            StringBuilder head = new StringBuilder();
            head.append(method).append(' ').append(path).append(" HTTP/1.0\r\n");
            head.append("Host: ").append(u.getHost()).append(port != 80 ? ":" + port : "").append("\r\n");
            head.append("Connection: close\r\n");
            if (headers != null) for (Map.Entry<String, String> h : headers.entrySet()) head.append(h.getKey()).append(": ").append(h.getValue()).append("\r\n");
            if (body != null) head.append("Content-Length: ").append(body.length).append("\r\n");
            head.append("\r\n");
            OutputStream out = s.getOutputStream();
            out.write(head.toString().getBytes(StandardCharsets.ISO_8859_1));
            if (body != null) out.write(body);
            out.flush();

            InputStream in = s.getInputStream();
            ByteArrayOutputStream all = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            for (int n; (n = in.read(buf)) > 0; ) {
                all.write(buf, 0, n);
                if (all.size() > MAX) break;
            }
            byte[] raw = all.toByteArray();
            int split = -1;
            for (int i = 0; i + 3 < raw.length; i++) {
                if (raw[i] == '\r' && raw[i + 1] == '\n' && raw[i + 2] == '\r' && raw[i + 3] == '\n') {
                    split = i;
                    break;
                }
            }
            if (split < 0) throw new java.io.IOException("No answer from the device");
            String status = new String(raw, 0, split, StandardCharsets.ISO_8859_1).split("\r\n", 2)[0];
            String[] parts = status.split(" ");
            ProviderRing.Bytes r = new ProviderRing.Bytes();
            r.status = parts.length > 1 ? Integer.parseInt(parts[1].trim()) : 0;
            r.data = java.util.Arrays.copyOfRange(raw, split + 4, raw.length);
            return r;
        }
    }
}
