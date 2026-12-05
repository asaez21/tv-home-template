package com.tvhome.app;

import org.json.JSONObject;

import java.net.URI;
import java.net.URL;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.TimeZone;

/**
 * Any calendar that can share a private iCal (.ics) address: Google, iCloud, Outlook, Fastmail…
 * The address is the key to the calendar, so it's kept as the account's secret (it stays on the
 * TV). The file is read at most every 10 minutes; ProviderCalendarIcs does the parsing.
 */
final class ProviderCalendar extends Provider {

    private static final long CACHE_MS = 10 * 60_000L;
    private static final long STALE_OK_MS = 60 * 60_000L; // when the calendar can't be reached, keep showing this
    private static final long AHEAD_MS = 14 * 86_400_000L;
    private static final int MAX_EVENTS = 30;
    private static final int TIMEOUT_MS = 15_000;

    /** The last reading of one account. */
    private static final class Cached {
        long at;
        List<ProviderCalendarIcs.Ev> events;
    }

    private static final Map<String, Cached> CACHE = new HashMap<>();

    @Override
    List<Brand> brands() {
        return Collections.singletonList(new Brand("ics", "Calendar link", new String[] { "calendar" },
            "Paste your calendar's private address (iCal / .ics): Google Calendar › Settings › your calendar › Secret address in iCal format; iCloud › share calendar › Public; Outlook › Publish. It stays on the TV.",
            new String[][] { { "url", "Calendar address", "url" }, { "name", "Name on the TV (optional)", "text" } }, true));
    }

    @Override
    Step connect(String brand, String step, JSONObject fields, String code, Pending pending) throws Exception {
        String url = clean(fields.optString("url"));
        String body = fetch(url);
        String name = fields.optString("name").trim();
        if (name.isEmpty()) name = ProviderCalendarIcs.parse(body, 0, 0, TimeZone.getDefault()).name;
        if (name.isEmpty()) {
            String host = new URL(url).getHost();
            name = host.startsWith("www.") ? host.substring(4) : host;
        }
        if (name.length() > 40) name = name.substring(0, 40).trim();
        return Step.done(name, new JSONObject().put("url", url));
    }

    @Override
    boolean read(Account account, Devices out) throws Exception {
        long now = System.currentTimeMillis();
        Cached c;
        synchronized (CACHE) {
            c = CACHE.get(account.id);
        }
        if (c == null || now - c.at > CACHE_MS) {
            try {
                String body = fetch(account.secret.optString("url"));
                Cached fresh = new Cached();
                fresh.at = now;
                // a little past 14 days, so the list stays full until the next reading
                fresh.events = ProviderCalendarIcs.parse(body, now, now + AHEAD_MS + CACHE_MS, TimeZone.getDefault()).events;
                synchronized (CACHE) {
                    CACHE.put(account.id, fresh);
                }
                c = fresh;
            } catch (Exception e) {
                if (c == null || now - c.at > STALE_OK_MS) throw e;
                // a short outage: keep showing the last reading
            }
        }
        for (ProviderCalendarIcs.Ev e : c.events) {
            if (out.events.size() >= MAX_EVENTS) break;
            if (e.end <= now && !(e.end == e.start && e.start >= now)) continue; // already over
            if (e.start >= now + AHEAD_MS) break;
            JSONObject o = new JSONObject()
                .put("id", e.uid + "@" + e.start)
                .put("title", e.title)
                .put("start", e.start)
                .put("end", e.end)
                .put("allDay", e.allDay)
                .put("calendar", account.label);
            if (!e.where.isEmpty()) o.put("where", e.where);
            out.events.add(o);
        }
        return false;
    }

    @Override
    JSONObject act(Account account, JSONObject req) throws Exception {
        throw new ProviderError("That can't be done from the TV.");
    }

    // ---- fetching ----

    /** webcal:// and http:// become https:// (the TV only fetches over https). */
    private static String clean(String raw) throws ProviderError {
        String url = raw == null ? "" : raw.trim();
        if (url.isEmpty()) throw new ProviderError("Paste your calendar's address.");
        String lower = url.toLowerCase();
        if (lower.startsWith("webcals://")) url = "https://" + url.substring(10);
        else if (lower.startsWith("webcal://")) url = "https://" + url.substring(9);
        else if (lower.startsWith("http://")) url = "https://" + url.substring(7);
        else if (!lower.startsWith("https://")) url = "https://" + url;
        try {
            URI u = new URI(url);
            if (u.getHost() == null || !u.getHost().contains(".")) throw new ProviderError("That doesn't look like a calendar address.");
        } catch (java.net.URISyntaxException e) {
            throw new ProviderError("That doesn't look like a calendar address.");
        }
        return url;
    }

    /** The .ics text, following a few redirects; checks it really is a calendar. */
    private static String fetch(String url) throws Exception {
        Map<String, String> headers = new HashMap<>();
        headers.put("Accept", "text/calendar, */*");
        headers.put("User-Agent", "AleTV/1 (calendar)");
        for (int hop = 0; hop < 5; hop++) {
            Http.Resp r;
            try {
                r = Http.request("GET", url, headers, null, TIMEOUT_MS);
            } catch (java.io.IOException e) {
                throw new ProviderError("Couldn't reach the calendar. Check the TV's internet connection.");
            }
            if (r.status >= 300 && r.status < 400 && r.location != null) {
                String next = new URL(new URL(url), r.location).toString();
                if (next.startsWith("http://")) next = "https://" + next.substring(7);
                url = next;
                continue;
            }
            if (r.status == 401 || r.status == 403 || r.status == 404 || r.status == 410) {
                throw new ProviderError("That calendar address no longer works. Copy it again and reconnect.", false, true);
            }
            if (r.status != 200) throw new ProviderError("The calendar didn't answer (error " + r.status + "). Try again later.");
            String body = r.text;
            if (body.startsWith("﻿")) body = body.substring(1);
            if (!body.trim().toUpperCase().startsWith("BEGIN:VCALENDAR")) {
                throw new ProviderError("That address isn't a calendar file. Use the iCal (.ics) address.");
            }
            return body;
        }
        throw new ProviderError("The calendar address keeps redirecting. Copy it again.");
    }
}
