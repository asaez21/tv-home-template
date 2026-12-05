package com.tvhome.app;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorMatrix;
import android.graphics.ColorMatrixColorFilter;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.PointF;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;
import android.graphics.RectF;
import android.graphics.Shader;
import android.media.ExifInterface;
import android.media.FaceDetector;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.text.SimpleDateFormat;
import java.util.Arrays;
import java.util.Date;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * Photos sent from a phone (Settings › Appearance › Add photos), and accounts connected from a
 * phone (Settings › Widgets › Connect: /connect, handled by Connections.java).
 *
 * While that screen is open, Ale TV answers on the home Wi-Fi at http://<this TV>:8790. The TV
 * shows a QR code with that address and a one-time code; the phone's browser gets a small page
 * (res/raw/upload_page.html) that shrinks each picture and sends it here. Nothing goes through
 * the internet, and requests without the code are turned away.
 *
 * Each picture is fitted for the screen on the TV itself (there's no Mac here to cut people out):
 * for the Photo reel the faces are found and the photo is placed so the people sit in the open
 * space right of the clock, fading out like the house picture; a Wallpaper fills the screen,
 * darker behind the clock and rows. The results go in the same folders scripts/photos.sh uses.
 */
final class PhotoInbox {

    static final int PORT = 8790;
    static final int MAX_PER_KIND = 10;
    private static final int MAX_UPLOAD = 15 * 1024 * 1024;
    private static final int W = 1920, H = 1080;

    interface Listener {
        void changed(String kind);
    }

    private final Context context;
    private final Listener listener;
    private ServerSocket server;
    private String code;

    PhotoInbox(Context context, Listener listener) {
        this.context = context.getApplicationContext();
        this.listener = listener;
    }

    /** Starts listening (if not already) and returns the address for the QR code, or null without Wi-Fi. */
    synchronized String start() throws IOException {
        String ip = wifiAddress();
        if (ip == null) return null;
        if (server == null) {
            code = newCode();
            server = new ServerSocket(PORT);
            ServerSocket s = server;
            new Thread(() -> serve(s), "tvhome-photo-inbox").start();
        }
        return "http://" + ip + ":" + PORT + "/?c=" + code;
    }

    synchronized void stop() {
        if (server == null) return;
        try {
            server.close();
        } catch (IOException ignored) {
            // closing anyway
        }
        server = null;
        code = null;
    }

    private void serve(ServerSocket s) {
        while (!s.isClosed()) {
            try {
                Socket socket = s.accept();
                new Thread(() -> handle(socket), "tvhome-photo-upload").start();
            } catch (IOException e) {
                return; // closed
            }
        }
    }

    // ---- HTTP (just enough for one page and its uploads) ----

    private void handle(Socket socket) {
        try (Socket sock = socket) {
            sock.setSoTimeout(30000);
            InputStream in = sock.getInputStream();
            OutputStream out = sock.getOutputStream();
            String head = readHead(in);
            if (head == null) return;
            String[] lines = head.split("\r\n");
            String[] first = lines[0].split(" ");
            if (first.length < 2) return;
            String method = first[0];
            String target = first[1];
            Map<String, String> headers = new HashMap<>();
            for (int i = 1; i < lines.length; i++) {
                int c = lines[i].indexOf(':');
                if (c > 0) headers.put(lines[i].substring(0, c).trim().toLowerCase(Locale.US), lines[i].substring(c + 1).trim());
            }
            String path = target.contains("?") ? target.substring(0, target.indexOf('?')) : target;
            Map<String, String> query = parseQuery(target.contains("?") ? target.substring(target.indexOf('?') + 1) : "");
            String expected = code;
            boolean allowed = expected != null && expected.equals(query.get("c"));

            if ("GET".equals(method) && "/".equals(path)) {
                if (!allowed) {
                    send(out, 403, "text/html; charset=utf-8", page("expired"));
                } else {
                    send(out, 200, "text/html; charset=utf-8", page(null));
                }
                return;
            }
            if ("GET".equals(method) && "/connect".equals(path)) {
                send(out, allowed ? 200 : 403, "text/html; charset=utf-8", rawPage(R.raw.connect_page, allowed ? null : "expired"));
                return;
            }
            if ("POST".equals(method) && "/connect".equals(path)) {
                if (!allowed) {
                    send(out, 403, "application/json", "{\"status\":\"error\",\"message\":\"Scan the code on the TV again.\"}".getBytes(StandardCharsets.UTF_8));
                    return;
                }
                int length;
                try {
                    length = Integer.parseInt(headers.getOrDefault("content-length", "-1"));
                } catch (NumberFormatException e) {
                    length = -1;
                }
                if (length <= 0 || length > 65536) {
                    send(out, 413, "application/json", "{\"status\":\"error\",\"message\":\"That was too much.\"}".getBytes(StandardCharsets.UTF_8));
                    return;
                }
                org.json.JSONObject req;
                try {
                    req = new org.json.JSONObject(new String(readBody(in, length), StandardCharsets.UTF_8));
                } catch (org.json.JSONException e) {
                    send(out, 400, "application/json", "{\"status\":\"error\",\"message\":\"Scan the code on the TV again.\"}".getBytes(StandardCharsets.UTF_8));
                    return;
                }
                // signing in can take several seconds (several calls to the brand)
                sock.setSoTimeout(60000);
                boolean[] changed = { false };
                org.json.JSONObject res = Connections.get(context).handle(req, changed);
                send(out, 200, "application/json", res.toString().getBytes(StandardCharsets.UTF_8));
                if (changed[0] && listener != null) listener.changed("connections");
                return;
            }
            if ("POST".equals(method) && "/upload".equals(path)) {
                if (!allowed) {
                    send(out, 403, "application/json", "{\"error\":\"Scan the code on the TV again.\"}".getBytes(StandardCharsets.UTF_8));
                    return;
                }
                int length;
                try {
                    length = Integer.parseInt(headers.getOrDefault("content-length", "-1"));
                } catch (NumberFormatException e) {
                    length = -1;
                }
                if (length <= 0 || length > MAX_UPLOAD) {
                    send(out, 413, "application/json", "{\"error\":\"That picture is too big.\"}".getBytes(StandardCharsets.UTF_8));
                    return;
                }
                byte[] body = readBody(in, length);
                String kind = "wallpaper".equals(query.get("kind")) ? "wallpaper" : "reel";
                boolean ok = save(body, kind);
                send(out, ok ? 200 : 400, "application/json",
                    (ok ? "{\"ok\":true}" : "{\"error\":\"Couldn't open that picture.\"}").getBytes(StandardCharsets.UTF_8));
                if (ok && listener != null) listener.changed(kind);
                return;
            }
            send(out, 404, "text/plain", "Not found".getBytes(StandardCharsets.UTF_8));
        } catch (IOException | RuntimeException ignored) {
            // the phone went away; nothing to do
        }
    }

    private static String readHead(InputStream in) throws IOException {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        int last4 = 0;
        int b;
        while ((b = in.read()) != -1) {
            buf.write(b);
            last4 = (last4 << 8) | b;
            if (last4 == 0x0D0A0D0A) return buf.toString("UTF-8"); // the blank line after the headers
            if (buf.size() > 16384) return null;
        }
        return null;
    }

    private static byte[] readBody(InputStream in, int length) throws IOException {
        byte[] body = new byte[length];
        int got = 0;
        while (got < length) {
            int n = in.read(body, got, length - got);
            if (n < 0) throw new IOException("short body");
            got += n;
        }
        return body;
    }

    private static Map<String, String> parseQuery(String q) {
        Map<String, String> m = new HashMap<>();
        for (String part : q.split("&")) {
            int e = part.indexOf('=');
            if (e <= 0) continue;
            try {
                m.put(URLDecoder.decode(part.substring(0, e), "UTF-8"), URLDecoder.decode(part.substring(e + 1), "UTF-8"));
            } catch (java.io.UnsupportedEncodingException ignored) {
                // UTF-8 is always there
            }
        }
        return m;
    }

    private static void send(OutputStream out, int status, String type, byte[] body) throws IOException {
        String reason = status == 200 ? "OK" : status == 403 ? "Forbidden" : status == 404 ? "Not Found" : status == 413 ? "Too Large" : "Bad Request";
        String head = "HTTP/1.1 " + status + " " + reason + "\r\n"
            + "Content-Type: " + type + "\r\n"
            + "Content-Length: " + body.length + "\r\n"
            + "Cache-Control: no-store\r\n"
            + "Connection: close\r\n\r\n";
        out.write(head.getBytes(StandardCharsets.UTF_8));
        out.write(body);
        out.flush();
    }

    private byte[] page(String state) throws IOException {
        return rawPage(R.raw.upload_page, state);
    }

    private byte[] rawPage(int id, String state) throws IOException {
        try (InputStream in = context.getResources().openRawResource(id)) {
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            byte[] b = new byte[8192];
            int n;
            while ((n = in.read(b)) > 0) buf.write(b, 0, n);
            String html = buf.toString("UTF-8");
            if (state != null) html = html.replace("<body>", "<body data-state=\"" + state + "\">");
            return html.getBytes(StandardCharsets.UTF_8);
        }
    }

    private static String newCode() {
        String chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
        SecureRandom r = new SecureRandom();
        StringBuilder s = new StringBuilder();
        for (int i = 0; i < 8; i++) s.append(chars.charAt(r.nextInt(chars.length())));
        return s.toString();
    }

    /** This TV's address on the home network (e.g. 192.168.1.20), or null. */
    static String wifiAddress() {
        try {
            for (Enumeration<NetworkInterface> e = NetworkInterface.getNetworkInterfaces(); e.hasMoreElements(); ) {
                NetworkInterface ni = e.nextElement();
                if (!ni.isUp() || ni.isLoopback()) continue;
                for (Enumeration<InetAddress> a = ni.getInetAddresses(); a.hasMoreElements(); ) {
                    InetAddress addr = a.nextElement();
                    if (addr instanceof Inet4Address && addr.isSiteLocalAddress()) return addr.getHostAddress();
                }
            }
        } catch (IOException ignored) {
            // no network
        }
        return null;
    }

    // ---- Storing ----

    static File folder(Context c, String kind) {
        return c.getExternalFilesDir("wallpaper".equals(kind) ? "wallpaper" : "photos");
    }

    private boolean save(byte[] data, String kind) {
        Bitmap src = decode(data);
        if (src == null) return false;
        Bitmap pic = "wallpaper".equals(kind) ? wallpaper(src) : reel(src);
        File dir = folder(context, kind);
        if (dir == null) return false;
        String name;
        synchronized (PhotoInbox.class) {
            name = "phone-" + new SimpleDateFormat("yyyyMMdd-HHmmss-SSS", Locale.US).format(new Date());
        }
        File f = new File(dir, name + ".bg.jpg");
        try (FileOutputStream out = new FileOutputStream(f)) {
            pic.compress(Bitmap.CompressFormat.JPEG, 88, out);
        } catch (IOException e) {
            return false;
        }
        prune(dir);
        return true;
    }

    /** Keep the newest MAX_PER_KIND pictures in a folder. */
    private static void prune(File dir) {
        File[] files = dir.listFiles((d, n) -> n.endsWith(".bg.jpg"));
        if (files == null || files.length <= MAX_PER_KIND) return;
        Arrays.sort(files, (a, b) -> Long.compare(a.lastModified(), b.lastModified()));
        for (int i = 0; i < files.length - MAX_PER_KIND; i++) remove(dir, files[i].getName().replace(".bg.jpg", ""));
    }

    static boolean remove(File dir, String name) {
        if (dir == null || name == null || name.contains("/") || name.contains("..")) return false;
        boolean gone = new File(dir, name + ".bg.jpg").delete();
        new File(dir, name + ".subject.png").delete();
        return gone;
    }

    // ---- Fitting a picture for the screen ----

    /** Decodes at most ~3000 px on the long side, turned the right way up. */
    static Bitmap decode(byte[] data) {
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(data, 0, data.length, o);
        if (o.outWidth <= 0) return null;
        int sample = 1;
        while (Math.max(o.outWidth, o.outHeight) / (sample * 2) >= 2000) sample *= 2;
        o = new BitmapFactory.Options();
        o.inSampleSize = sample;
        Bitmap bmp = BitmapFactory.decodeByteArray(data, 0, data.length, o);
        if (bmp == null) return null;
        int degrees = 0;
        try {
            ExifInterface exif = new ExifInterface(new ByteArrayInputStream(data));
            int or = exif.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
            degrees = or == ExifInterface.ORIENTATION_ROTATE_90 ? 90 : or == ExifInterface.ORIENTATION_ROTATE_180 ? 180 : or == ExifInterface.ORIENTATION_ROTATE_270 ? 270 : 0;
        } catch (IOException ignored) {
            // no orientation: leave it
        }
        if (degrees != 0) {
            Matrix m = new Matrix();
            m.postRotate(degrees);
            bmp = Bitmap.createBitmap(bmp, 0, 0, bmp.getWidth(), bmp.getHeight(), m, true);
        }
        return bmp;
    }

    /**
     * Photo reel: find the faces, then scale and place the whole photo so the people fill the open
     * space right of the clock (x 730-1700, heads near the top, faces above the rows at y ~480),
     * like tools/photo_pop.swift. The photo's own edges and the bottom fade out like the house.
     */
    static Bitmap reel(Bitmap src) {
        int sw = src.getWidth(), sh = src.getHeight();
        RectF people = faces(src);
        float k, tx, ty;
        if (people != null) {
            final float left = 730, right = 1700, top = 50, rows = 480;
            k = Math.min((right - left) / people.width(), (rows - top) / people.height());
            k = Math.min(k, 2.5f * Math.max(W / (float) sw, H / (float) sh)); // don't blow a small face up into mush
            tx = (left + right) / 2f - k * people.centerX();
            ty = top - k * people.top;
        } else {
            // nobody found (e.g. a landscape): the photo covers the right side of the screen
            k = Math.max((W - 600f) / sw, H / (float) sh);
            tx = W - k * sw;
            ty = (H - k * sh) / 2f;
        }

        Bitmap layer = Bitmap.createBitmap(W, H, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(layer);
        Paint p = new Paint(Paint.FILTER_BITMAP_FLAG | Paint.ANTI_ALIAS_FLAG);
        p.setColorFilter(dim(0.9f));
        Matrix m = new Matrix();
        m.postScale(k, k);
        m.postTranslate(tx, ty);
        c.drawBitmap(src, m, p);

        // soften the photo's own edges where they're on screen
        RectF r = new RectF(0, 0, sw, sh);
        m.mapRect(r);
        float band = 150;
        if (r.left > 0) fadeBand(c, r.left, 0, r.left + band, 0, r.left, 0, r.left + band, H);
        if (r.right < W) fadeBand(c, r.right, 0, r.right - band, 0, r.right - band, 0, r.right, H);
        if (r.top > 0) fadeBand(c, 0, r.top, 0, r.top + band, 0, r.top, W, r.top + band);
        if (r.bottom < H) fadeBand(c, 0, r.bottom, 0, r.bottom - band, 0, r.bottom - band, W, r.bottom);

        // the house picture's fade from top to bottom (src/components/house.css)
        Paint fade = new Paint();
        fade.setShader(new LinearGradient(0, 0, 0, H,
            new int[] {alpha(0.85f), alpha(1), alpha(1), alpha(0.55f), alpha(0.15f), alpha(0), alpha(0)},
            new float[] {0, 0.22f, 0.44f, 0.60f, 0.74f, 0.84f, 1}, Shader.TileMode.CLAMP));
        fade.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.DST_IN));
        c.drawRect(0, 0, W, H, fade);

        Bitmap out = Bitmap.createBitmap(W, H, Bitmap.Config.ARGB_8888);
        Canvas o = new Canvas(out);
        o.drawColor(Color.BLACK);
        o.drawBitmap(layer, 0, 0, null);
        shade(o, 0, 0, W * 0.42f, 0, 0.8f); // behind the clock
        layer.recycle();
        return out;
    }

    /** Wallpaper: the photo fills the screen, a little darker, shaded behind the clock and the rows. */
    static Bitmap wallpaper(Bitmap src) {
        int sw = src.getWidth(), sh = src.getHeight();
        float k = Math.max(W / (float) sw, H / (float) sh);
        Matrix m = new Matrix();
        m.postScale(k, k);
        m.postTranslate((W - k * sw) / 2f, (H - k * sh) / 2f);
        Bitmap out = Bitmap.createBitmap(W, H, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(out);
        c.drawColor(Color.BLACK);
        Paint p = new Paint(Paint.FILTER_BITMAP_FLAG | Paint.ANTI_ALIAS_FLAG);
        p.setColorFilter(dim(0.9f));
        c.drawBitmap(src, m, p);
        shade(c, 0, 0, W * 0.5f, 0, 0.6f); // behind the clock
        shade(c, 0, H, 0, H * 0.38f, 0.75f); // behind the rows and widgets
        return out;
    }

    /** Where the people are: the faces found, widened to heads and shoulders. Null if none. */
    private static RectF faces(Bitmap src) {
        int w = Math.min(1024, src.getWidth()) & ~1; // the detector wants an even width
        float s = w / (float) src.getWidth();
        int h = Math.max(2, Math.round(src.getHeight() * s));
        Bitmap small = Bitmap.createScaledBitmap(src, w, h, true).copy(Bitmap.Config.RGB_565, false);
        FaceDetector.Face[] found = new FaceDetector.Face[10];
        int n = new FaceDetector(w, h, found.length).findFaces(small, found);
        small.recycle();
        RectF box = null;
        PointF mid = new PointF();
        for (int i = 0; i < n; i++) {
            FaceDetector.Face f = found[i];
            if (f == null || f.confidence() < 0.3f) continue;
            f.getMidPoint(mid);
            float e = f.eyesDistance();
            // eyes to top of the head ~1.8 eye-distances, to chin ~1.7; shoulders ~1.6 either side
            RectF face = new RectF(mid.x - 1.6f * e, mid.y - 1.8f * e, mid.x + 1.6f * e, mid.y + 1.7f * e);
            if (box == null) box = face;
            else box.union(face);
        }
        if (box == null) return null;
        return new RectF(box.left / s, box.top / s, box.right / s, box.bottom / s);
    }

    /** Fades out a band of what's drawn: transparent at (x0, y0), untouched at (x1, y1), over the given rect. */
    private static void fadeBand(Canvas c, float x0, float y0, float x1, float y1, float l, float t, float r, float b) {
        Paint p = new Paint();
        p.setShader(new LinearGradient(x0, y0, x1, y1, alpha(0), alpha(1), Shader.TileMode.CLAMP));
        p.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.DST_IN));
        c.drawRect(Math.min(l, r), Math.min(t, b), Math.max(l, r), Math.max(t, b), p);
    }

    /** Black shading, `strength` at (x0, y0) fading to nothing at (x1, y1). */
    private static void shade(Canvas c, float x0, float y0, float x1, float y1, float strength) {
        Paint p = new Paint();
        p.setShader(new LinearGradient(x0, y0, x1, y1, Color.argb(Math.round(strength * 255), 0, 0, 0), Color.TRANSPARENT, Shader.TileMode.CLAMP));
        c.drawRect(0, 0, W, H, p);
    }

    private static int alpha(float a) {
        return Color.argb(Math.round(a * 255), 0, 0, 0);
    }

    private static ColorMatrixColorFilter dim(float f) {
        ColorMatrix cm = new ColorMatrix();
        cm.setScale(f, f, f, 1);
        return new ColorMatrixColorFilter(cm);
    }
}
