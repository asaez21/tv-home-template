package com.tvhome.app;

import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TimeZone;

/**
 * Reads an iCalendar (.ics) file into the events between two moments. Plain Java (no Android
 * classes), so it can be tried on a computer. Handles folded lines, DATE and DATE-TIME (UTC, TZID or
 * floating), escaped text, DURATION, EXDATE, moved or cancelled single occurrences (RECURRENCE-ID)
 * and the common RRULEs: DAILY / WEEKLY (BYDAY) / MONTHLY (by day of month, or BYDAY like 2TU) /
 * YEARLY, with INTERVAL, COUNT and UNTIL. Rules it doesn't understand show the first time only.
 */
final class ProviderCalendarIcs {

    static final class Ev {
        String uid = "";
        String title = "";
        String where = "";
        long start;
        long end;
        boolean allDay;
    }

    static final class Parsed {
        String name = "";
        final List<Ev> events = new ArrayList<>();
    }

    private static final long DAY = 86_400_000L;
    private static final int MAX_STEPS = 50_000;

    private ProviderCalendarIcs() {}

    /** One property line: NAME;P=V;P2=V2:value */
    private static final class Prop {
        String name;
        final Map<String, String> params = new HashMap<>();
        String value;
    }

    /** A VEVENT's properties (EXDATE may repeat). */
    private static final class Raw {
        final Map<String, Prop> props = new LinkedHashMap<>();
        final List<Prop> exdates = new ArrayList<>();
    }

    /** A parsed moment: ms, whether it was a DATE, and the zone its wall clock is in. */
    private static final class When {
        long ms;
        boolean date;
        TimeZone tz;
    }

    /** The events that overlap [from, to), sorted by start. `local` is the TV's time zone. */
    static Parsed parse(String ics, long from, long to, TimeZone local) {
        Parsed out = new Parsed();
        List<Raw> raws = new ArrayList<>();
        String defaultTzId = null;
        Raw cur = null;
        int nested = 0; // VALARM etc. inside a VEVENT
        for (String line : unfold(ics)) {
            if (line.isEmpty()) continue;
            Prop p = prop(line);
            if (p == null) continue;
            if (p.name.equals("BEGIN")) {
                if (cur != null) nested++;
                else if (p.value.equalsIgnoreCase("VEVENT")) cur = new Raw();
                continue;
            }
            if (p.name.equals("END")) {
                if (cur != null && nested > 0) nested--;
                else if (cur != null && p.value.equalsIgnoreCase("VEVENT")) {
                    raws.add(cur);
                    cur = null;
                }
                continue;
            }
            if (cur == null) {
                if (p.name.equals("X-WR-CALNAME")) out.name = unescape(p.value).trim();
                else if (p.name.equals("X-WR-TIMEZONE")) defaultTzId = p.value.trim();
                continue;
            }
            if (nested > 0) continue;
            if (p.name.equals("EXDATE")) cur.exdates.add(p);
            else if (!cur.props.containsKey(p.name)) cur.props.put(p.name, p);
        }
        TimeZone floating = defaultTzId != null ? zone(defaultTzId, local) : local;

        // single occurrences that were moved or cancelled: uid -> original starts
        Map<String, Set<Long>> overridden = new HashMap<>();
        for (Raw r : raws) {
            Prop rid = r.props.get("RECURRENCE-ID");
            if (rid == null) continue;
            When w = when(rid, floating, local);
            if (w == null) continue;
            String uid = val(r, "UID");
            Set<Long> s = overridden.get(uid);
            if (s == null) overridden.put(uid, s = new HashSet<>());
            s.add(w.ms);
        }

        for (Raw r : raws) {
            try {
                expand(r, from, to, floating, local, overridden, out.events);
            } catch (RuntimeException ignored) {
                // one odd event shouldn't hide the rest
            }
        }
        Collections.sort(out.events, (a, b) -> a.start != b.start ? Long.compare(a.start, b.start)
            : a.allDay != b.allDay ? (a.allDay ? -1 : 1) : a.title.compareTo(b.title));
        return out;
    }

    private static void expand(Raw r, long from, long to, TimeZone floating, TimeZone local,
                               Map<String, Set<Long>> overridden, List<Ev> out) {
        if ("CANCELLED".equalsIgnoreCase(val(r, "STATUS"))) return;
        Prop ds = r.props.get("DTSTART");
        if (ds == null) return;
        When start = when(ds, floating, local);
        if (start == null) return;

        // how long each occurrence lasts
        long lengthMs = 0;
        int lengthDays = start.date ? 1 : 0;
        Prop de = r.props.get("DTEND");
        Prop du = r.props.get("DURATION");
        if (de != null) {
            When end = when(de, floating, local);
            if (end != null) {
                if (start.date) lengthDays = (int) Math.max(1, Math.round((end.ms - start.ms) / (double) DAY));
                else lengthMs = Math.max(0, end.ms - start.ms);
            }
        } else if (du != null) {
            long d = duration(du.value);
            if (start.date) lengthDays = (int) Math.max(1, d / DAY);
            else lengthMs = Math.max(0, d);
        }

        Ev base = new Ev();
        base.uid = val(r, "UID");
        base.title = unescape(val(r, "SUMMARY")).trim();
        base.where = unescape(val(r, "LOCATION")).trim();
        base.allDay = start.date;
        if (base.title.isEmpty()) base.title = "Busy";

        Set<Long> skip = new HashSet<>();
        Set<String> skipDays = new HashSet<>(); // DATE exdates on a timed event: the whole day
        for (Prop x : r.exdates) {
            for (String v : x.value.split(",")) {
                Prop one = new Prop();
                one.name = "EXDATE";
                one.params.putAll(x.params);
                one.value = v.trim();
                When w = when(one, floating, local);
                if (w == null) continue;
                if (w.date && !start.date) skipDays.add(v.trim().substring(0, 8));
                else skip.add(w.ms);
            }
        }
        // a moved occurrence is listed on its own (with RECURRENCE-ID); skip the original
        boolean isOverride = r.props.containsKey("RECURRENCE-ID");
        Set<Long> moved = isOverride ? null : overridden.get(base.uid);

        Prop rr = r.props.get("RRULE");
        if (rr == null || isOverride) {
            add(base, start.ms, start, lengthMs, lengthDays, from, to, out);
            return;
        }

        Map<String, String> rule = new HashMap<>();
        for (String part : rr.value.split(";")) {
            int eq = part.indexOf('=');
            if (eq > 0) rule.put(part.substring(0, eq).trim().toUpperCase(), part.substring(eq + 1).trim().toUpperCase());
        }
        String freq = rule.getOrDefault("FREQ", "");
        int interval = Math.max(1, intOr(rule.get("INTERVAL"), 1));
        int count = intOr(rule.get("COUNT"), -1);
        long until = Long.MAX_VALUE;
        if (rule.containsKey("UNTIL")) {
            String u = rule.get("UNTIL");
            Prop up = new Prop();
            up.name = "UNTIL";
            up.value = u;
            if (start.tz != null && !u.endsWith("Z")) up.params.put("TZID", start.tz.getID());
            When w = when(up, floating, local);
            if (w != null) until = w.date ? w.ms + DAY - 1 : w.ms;
        }
        boolean known = (freq.equals("DAILY") || freq.equals("WEEKLY") || freq.equals("MONTHLY") || freq.equals("YEARLY"));
        for (String k : rule.keySet()) {
            if (k.equals("FREQ") || k.equals("INTERVAL") || k.equals("COUNT") || k.equals("UNTIL") || k.equals("WKST")) continue;
            if (k.equals("BYDAY") && (freq.equals("WEEKLY") || freq.equals("MONTHLY"))) continue;
            if (k.equals("BYMONTHDAY") && freq.equals("MONTHLY")) continue;
            if (k.equals("BYMONTH") && freq.equals("YEARLY")) continue;
            known = false; // BYSETPOS, BYHOUR, …: not handled
        }
        if (!known) {
            add(base, start.ms, start, lengthMs, lengthDays, from, to, out);
            return;
        }

        TimeZone tz = start.tz != null ? start.tz : local;
        Calendar first = Calendar.getInstance(tz);
        first.setTimeInMillis(start.ms);

        int emitted = 0;
        int steps = 0;
        List<Long> batch = new ArrayList<>();
        for (int n = 0; steps < MAX_STEPS; n++) {
            batch.clear();
            occurrences(freq, rule, first, n * interval, batch);
            boolean past = false;
            for (long t : batch) {
                steps++;
                if (t < start.ms) continue; // before DTSTART (e.g. BYDAY earlier in the first week)
                if (t > until || t >= to || (count >= 0 && emitted >= count)) {
                    past = true;
                    break;
                }
                emitted++;
                if (skip.contains(t) || (moved != null && moved.contains(t))) continue;
                if (!skipDays.isEmpty() && skipDays.contains(ymd(t, tz))) continue;
                add(base, t, start, lengthMs, lengthDays, from, to, out);
            }
            if (past) break;
            steps++;
        }
    }

    /** The starts of period number `k` (already times INTERVAL) of a rule, in order. */
    private static void occurrences(String freq, Map<String, String> rule, Calendar first, int k, List<Long> out) {
        Calendar c = (Calendar) first.clone();
        switch (freq) {
            case "DAILY":
                c.add(Calendar.DAY_OF_MONTH, k);
                out.add(c.getTimeInMillis());
                return;
            case "WEEKLY": {
                String byday = rule.get("BYDAY");
                if (byday == null) {
                    c.add(Calendar.WEEK_OF_YEAR, k);
                    out.add(c.getTimeInMillis());
                    return;
                }
                int wkst = weekday(rule.getOrDefault("WKST", "MO"));
                if (wkst < 0) wkst = Calendar.MONDAY;
                // back to the start of DTSTART's week, then forward k weeks
                int back = (c.get(Calendar.DAY_OF_WEEK) - wkst + 7) % 7;
                c.add(Calendar.DAY_OF_MONTH, -back + 7 * k);
                List<Integer> offsets = new ArrayList<>();
                for (String d : byday.split(",")) {
                    int wd = weekday(d.trim().replaceAll("^[+-]?\\d+", ""));
                    if (wd > 0) offsets.add((wd - wkst + 7) % 7);
                }
                Collections.sort(offsets);
                for (int off : offsets) {
                    Calendar d = (Calendar) c.clone();
                    d.add(Calendar.DAY_OF_MONTH, off);
                    out.add(d.getTimeInMillis());
                }
                return;
            }
            case "MONTHLY": {
                int day = first.get(Calendar.DAY_OF_MONTH);
                c.set(Calendar.DAY_OF_MONTH, 1);
                c.add(Calendar.MONTH, k);
                int max = c.getActualMaximum(Calendar.DAY_OF_MONTH);
                String byday = rule.get("BYDAY");
                String bymd = rule.get("BYMONTHDAY");
                List<Long> found = new ArrayList<>();
                if (byday != null) {
                    for (String d : byday.split(",")) {
                        d = d.trim();
                        String num = d.replaceAll("[A-Z]+$", "");
                        int wd = weekday(d.substring(num.length()));
                        if (wd < 0) continue;
                        List<Integer> days = new ArrayList<>();
                        for (int i = 1; i <= max; i++) {
                            Calendar t = (Calendar) c.clone();
                            t.set(Calendar.DAY_OF_MONTH, i);
                            if (t.get(Calendar.DAY_OF_WEEK) == wd) days.add(i);
                        }
                        if (num.isEmpty() || num.equals("+")) {
                            for (int i : days) found.add(at(c, i));
                        } else {
                            int nth = intOr(num.replace("+", ""), 0);
                            int idx = nth > 0 ? nth - 1 : days.size() + nth;
                            if (nth != 0 && idx >= 0 && idx < days.size()) found.add(at(c, days.get(idx)));
                        }
                    }
                } else if (bymd != null) {
                    for (String d : bymd.split(",")) {
                        int md = intOr(d.trim(), 0);
                        int i = md > 0 ? md : max + md + 1;
                        if (md != 0 && i >= 1 && i <= max) found.add(at(c, i));
                    }
                } else if (day <= max) {
                    found.add(at(c, day));
                }
                Collections.sort(found);
                out.addAll(found);
                return;
            }
            case "YEARLY": {
                int month = first.get(Calendar.MONTH);
                String bym = rule.get("BYMONTH");
                List<Integer> months = new ArrayList<>();
                if (bym != null) for (String m : bym.split(",")) months.add(intOr(m.trim(), month + 1) - 1);
                else months.add(month);
                Collections.sort(months);
                int day = first.get(Calendar.DAY_OF_MONTH);
                for (int m : months) {
                    Calendar t = (Calendar) first.clone();
                    t.set(Calendar.DAY_OF_MONTH, 1);
                    t.add(Calendar.YEAR, k);
                    t.set(Calendar.MONTH, m);
                    if (day <= t.getActualMaximum(Calendar.DAY_OF_MONTH)) out.add(at(t, day)); // Feb 29: leap years only
                }
                return;
            }
            default:
        }
    }

    private static long at(Calendar month, int day) {
        Calendar t = (Calendar) month.clone();
        t.set(Calendar.DAY_OF_MONTH, day);
        return t.getTimeInMillis();
    }

    private static void add(Ev base, long startMs, When start, long lengthMs, int lengthDays, long from, long to, List<Ev> out) {
        long end;
        if (start.date) {
            Calendar c = Calendar.getInstance(start.tz);
            c.setTimeInMillis(startMs);
            c.add(Calendar.DAY_OF_MONTH, lengthDays);
            end = c.getTimeInMillis();
        } else {
            end = startMs + lengthMs;
        }
        boolean overlaps = end > from || (end == startMs && startMs >= from);
        if (!overlaps || startMs >= to) return;
        Ev e = new Ev();
        e.uid = base.uid;
        e.title = base.title;
        e.where = base.where;
        e.allDay = base.allDay;
        e.start = startMs;
        e.end = end;
        out.add(e);
    }

    // ---- lines and values ----

    static List<String> unfold(String ics) {
        List<String> lines = new ArrayList<>();
        StringBuilder cur = null;
        for (String raw : ics.split("\r\n|\n|\r", -1)) {
            if (!raw.isEmpty() && (raw.charAt(0) == ' ' || raw.charAt(0) == '\t') && cur != null) {
                cur.append(raw, 1, raw.length());
            } else {
                if (cur != null) lines.add(cur.toString());
                cur = new StringBuilder(raw);
            }
        }
        if (cur != null) lines.add(cur.toString());
        return lines;
    }

    private static Prop prop(String line) {
        boolean quoted = false;
        int colon = -1;
        for (int i = 0; i < line.length(); i++) {
            char ch = line.charAt(i);
            if (ch == '"') quoted = !quoted;
            else if (ch == ':' && !quoted) {
                colon = i;
                break;
            }
        }
        if (colon <= 0) return null;
        Prop p = new Prop();
        p.value = line.substring(colon + 1);
        String head = line.substring(0, colon);
        List<String> parts = new ArrayList<>();
        quoted = false;
        int last = 0;
        for (int i = 0; i < head.length(); i++) {
            char ch = head.charAt(i);
            if (ch == '"') quoted = !quoted;
            else if (ch == ';' && !quoted) {
                parts.add(head.substring(last, i));
                last = i + 1;
            }
        }
        parts.add(head.substring(last));
        p.name = parts.get(0).trim().toUpperCase();
        for (int i = 1; i < parts.size(); i++) {
            String s = parts.get(i);
            int eq = s.indexOf('=');
            if (eq <= 0) continue;
            String v = s.substring(eq + 1).trim();
            if (v.length() >= 2 && v.startsWith("\"") && v.endsWith("\"")) v = v.substring(1, v.length() - 1);
            p.params.put(s.substring(0, eq).trim().toUpperCase(), v);
        }
        return p;
    }

    static String unescape(String s) {
        if (s == null || s.indexOf('\\') < 0) return s == null ? "" : s;
        StringBuilder b = new StringBuilder(s.length());
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            if (ch == '\\' && i + 1 < s.length()) {
                char n = s.charAt(++i);
                b.append(n == 'n' || n == 'N' ? '\n' : n);
            } else {
                b.append(ch);
            }
        }
        return b.toString();
    }

    /** DATE (20261204), DATE-TIME UTC (20261204T090000Z), with TZID, or floating. */
    private static When when(Prop p, TimeZone floating, TimeZone local) {
        String v = p.value.trim();
        if (v.length() < 8) return null;
        try {
            int y = Integer.parseInt(v.substring(0, 4));
            int mo = Integer.parseInt(v.substring(4, 6));
            int d = Integer.parseInt(v.substring(6, 8));
            When w = new When();
            boolean date = "DATE".equalsIgnoreCase(p.params.get("VALUE")) || v.length() == 8;
            if (date) {
                // an all-day date is the same date wherever the TV is
                w.date = true;
                w.tz = local;
            } else {
                if (v.length() < 15 || v.charAt(8) != 'T') return null;
                if (v.endsWith("Z")) w.tz = TimeZone.getTimeZone("UTC");
                else if (p.params.containsKey("TZID")) w.tz = zone(p.params.get("TZID"), floating);
                else w.tz = floating;
            }
            Calendar c = Calendar.getInstance(w.tz);
            c.clear();
            if (date) c.set(y, mo - 1, d, 0, 0, 0);
            else c.set(y, mo - 1, d, Integer.parseInt(v.substring(9, 11)), Integer.parseInt(v.substring(11, 13)),
                Integer.parseInt(v.substring(13, 15)));
            w.ms = c.getTimeInMillis();
            return w;
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private static final Map<String, String> WINDOWS_ZONES = new HashMap<>();
    static {
        // Outlook writes Windows zone names; the common ones
        String[] z = {
            "Pacific Standard Time", "America/Los_Angeles", "Mountain Standard Time", "America/Denver",
            "US Mountain Standard Time", "America/Phoenix", "Central Standard Time", "America/Chicago",
            "Eastern Standard Time", "America/New_York", "Alaskan Standard Time", "America/Anchorage",
            "Hawaiian Standard Time", "Pacific/Honolulu", "Atlantic Standard Time", "America/Halifax",
            "GMT Standard Time", "Europe/London", "W. Europe Standard Time", "Europe/Berlin",
            "Romance Standard Time", "Europe/Paris", "Central Europe Standard Time", "Europe/Budapest",
            "Central European Standard Time", "Europe/Warsaw", "E. Europe Standard Time", "Europe/Bucharest",
            "FLE Standard Time", "Europe/Helsinki", "GTB Standard Time", "Europe/Athens",
            "Russian Standard Time", "Europe/Moscow", "India Standard Time", "Asia/Kolkata",
            "China Standard Time", "Asia/Shanghai", "Tokyo Standard Time", "Asia/Tokyo",
            "AUS Eastern Standard Time", "Australia/Sydney", "SA Pacific Standard Time", "America/Bogota",
            "Argentina Standard Time", "America/Argentina/Buenos_Aires", "E. South America Standard Time", "America/Sao_Paulo",
            "Central Standard Time (Mexico)", "America/Mexico_City", "UTC", "UTC", "Coordinated Universal Time", "UTC",
        };
        for (int i = 0; i + 1 < z.length; i += 2) WINDOWS_ZONES.put(z[i], z[i + 1]);
    }

    /** A TZID as a Java zone; unknown names fall back. */
    static TimeZone zone(String id, TimeZone fallback) {
        if (id == null) return fallback;
        id = id.trim();
        String win = WINDOWS_ZONES.get(id);
        if (win != null) id = win;
        TimeZone tz = known(id);
        if (tz != null) return tz;
        // "/mozilla.org/20070129_1/Europe/Paris" style: try the last parts
        String[] parts = id.split("/");
        for (int take = 3; take >= 2; take--) {
            if (parts.length <= take) continue;
            StringBuilder b = new StringBuilder();
            for (int i = parts.length - take; i < parts.length; i++) b.append(b.length() > 0 ? "/" : "").append(parts[i]);
            tz = known(b.toString());
            if (tz != null) return tz;
        }
        return fallback;
    }

    private static TimeZone known(String id) {
        if (id.isEmpty()) return null;
        TimeZone tz = TimeZone.getTimeZone(id);
        if (tz.getID().equals("GMT") && !id.equalsIgnoreCase("GMT") && !id.equalsIgnoreCase("Etc/GMT")) return null;
        return tz;
    }

    /** P1DT2H30M, -PT15M, P1W → ms */
    static long duration(String v) {
        v = v.trim().toUpperCase();
        boolean neg = v.startsWith("-");
        v = v.replaceAll("^[+-]", "");
        if (!v.startsWith("P")) return 0;
        long ms = 0;
        long num = 0;
        boolean time = false;
        for (int i = 1; i < v.length(); i++) {
            char ch = v.charAt(i);
            if (Character.isDigit(ch)) {
                num = num * 10 + (ch - '0');
                continue;
            }
            switch (ch) {
                case 'T': time = true; break;
                case 'W': ms += num * 7 * DAY; break;
                case 'D': ms += num * DAY; break;
                case 'H': ms += num * 3_600_000L; break;
                case 'M': ms += time ? num * 60_000L : 0; break;
                case 'S': ms += num * 1000L; break;
                default:
            }
            num = 0;
        }
        return neg ? -ms : ms;
    }

    private static int weekday(String s) {
        switch (s.trim()) {
            case "SU": return Calendar.SUNDAY;
            case "MO": return Calendar.MONDAY;
            case "TU": return Calendar.TUESDAY;
            case "WE": return Calendar.WEDNESDAY;
            case "TH": return Calendar.THURSDAY;
            case "FR": return Calendar.FRIDAY;
            case "SA": return Calendar.SATURDAY;
            default: return -1;
        }
    }

    private static String ymd(long ms, TimeZone tz) {
        Calendar c = Calendar.getInstance(tz);
        c.setTimeInMillis(ms);
        return String.format(java.util.Locale.US, "%04d%02d%02d", c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH));
    }

    private static String val(Raw r, String name) {
        Prop p = r.props.get(name);
        return p == null ? "" : p.value;
    }

    private static int intOr(String s, int dflt) {
        try {
            return s == null ? dflt : Integer.parseInt(s.trim());
        } catch (NumberFormatException e) {
            return dflt;
        }
    }
}
