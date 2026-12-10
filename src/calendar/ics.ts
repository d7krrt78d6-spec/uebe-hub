/**
 * Minimal .ics (iCalendar) reader for duty rosters: VEVENT with DTSTART/DTEND/DURATION, all-day events, time zones
 * (UTC, TZID via Intl, floating = device time), RRULE (DAILY and WEEKLY with INTERVAL, BYDAY, UNTIL, COUNT), EXDATE,
 * RECURRENCE-ID overrides and STATUS:CANCELLED. Only times and titles are kept. Pure, no I/O.
 */

export interface IcsBlock {
  /** Timed: ISO instant (UTC). All-day: "YYYY-MM-DD". */
  start: string;
  /** Timed: ISO instant (UTC). All-day: exclusive "YYYY-MM-DD". */
  end: string;
  title: string;
  allDay: boolean;
}

export interface IcsResult {
  name?: string;
  blocks: IcsBlock[];
  /** Number of VEVENTs found (recurring ones count once). */
  eventCount: number;
  warnings: string[];
}

export interface IcsOptions {
  /** Instances ending before this (ms) are dropped. */
  rangeStartMs: number;
  /** Instances starting after this (ms) are dropped; also stops endless rules. */
  horizonMs: number;
}

interface Prop { name: string; params: Record<string, string>; value: string }
interface Wall { y: number; mo: number; d: number; h: number; mi: number; s: number; tz?: string; utc: boolean; dateOnly: boolean }

const DAY = 86_400_000;

// ----- text ------------------------------------------------------------------------------------------------------

const unescapeText = (s: string) => s.replace(/\\([nN,;\\])/g, (_, c: string) => (c === "n" || c === "N" ? " " : c));

function parseProp(line: string): Prop | undefined {
  // the first ":" outside of quotes ends the name/parameter part
  let inQ = false, idx = -1;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '"') inQ = !inQ;
    else if (line[i] === ":" && !inQ) { idx = i; break; }
  }
  if (idx < 0) return undefined;
  const [name, ...ps] = line.slice(0, idx).split(";");
  const params: Record<string, string> = {};
  for (const p of ps) {
    const eq = p.indexOf("=");
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, "");
  }
  return { name: name.toUpperCase(), params, value: line.slice(idx + 1) };
}

// ----- time ------------------------------------------------------------------------------------------------------

const ZONE_ALIASES: Record<string, string> = {
  "W. Europe Standard Time": "Europe/Berlin", "Central Europe Standard Time": "Europe/Berlin", "Central European Standard Time": "Europe/Berlin",
  "Romance Standard Time": "Europe/Paris", "GMT Standard Time": "Europe/London", "UTC": "UTC",
};

const formatters = new Map<string, Intl.DateTimeFormat | null>();
function formatter(tz: string): Intl.DateTimeFormat | null {
  if (!formatters.has(tz)) {
    try {
      formatters.set(tz, new Intl.DateTimeFormat("en-US", {
        timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric",
      }));
    } catch { formatters.set(tz, null); }
  }
  return formatters.get(tz)!;
}

/** Offset of `tz` at the instant `utcMs` (wall clock minus UTC, in ms). */
function offsetMs(utcMs: number, tz: string): number {
  const f = formatter(tz);
  if (!f) return 0;
  const p: Record<string, number> = {};
  for (const x of f.formatToParts(new Date(utcMs))) if (x.type !== "literal") p[x.type] = Number(x.value);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/** Wall clock time in a zone to an instant. Times that do not exist (spring forward) move forward like most calendars. */
export function wallToUtc(w: { y: number; mo: number; d: number; h: number; mi: number; s: number }, tz: string): number {
  const guess = Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s);
  const first = guess - offsetMs(guess, tz);
  return guess - offsetMs(first, tz);
}

function parseWall(value: string, params: Record<string, string>, fallbackTz?: string): Wall | undefined {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(value.trim());
  if (!m) return undefined;
  const dateOnly = params.VALUE === "DATE" || m[4] === undefined;
  let tz = params.TZID ? ZONE_ALIASES[params.TZID] ?? params.TZID : fallbackTz;
  if (tz && !formatter(tz)) tz = undefined; // unknown zone: treat as floating
  return { y: +m[1], mo: +m[2], d: +m[3], h: +(m[4] ?? 0), mi: +(m[5] ?? 0), s: +(m[6] ?? 0), tz, utc: m[7] === "Z", dateOnly };
}

function toMs(w: Wall): number {
  if (w.dateOnly) return Date.UTC(w.y, w.mo - 1, w.d);
  if (w.utc) return Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s);
  if (w.tz) return wallToUtc(w, w.tz);
  return new Date(w.y, w.mo - 1, w.d, w.h, w.mi, w.s).getTime(); // floating: device time
}

const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);

function parseDuration(v: string): number | undefined {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(v.trim());
  if (!m) return undefined;
  const ms = ((+(m[2] ?? 0)) * 7 + +(m[3] ?? 0)) * DAY + (+(m[4] ?? 0)) * 3_600_000 + (+(m[5] ?? 0)) * 60_000 + (+(m[6] ?? 0)) * 1000;
  return m[1] === "-" ? -ms : ms;
}

// ----- events ----------------------------------------------------------------------------------------------------

interface Event {
  uid: string;
  title: string;
  start: Wall;
  startMs: number;
  endMs: number;
  allDay: boolean;
  rrule?: Record<string, string>;
  exdates: Wall[];
  recurrenceId?: Wall;
  cancelled: boolean;
}

function readEvent(props: Prop[], warnings: string[]): Event | undefined {
  const get = (n: string) => props.find((p) => p.name === n);
  const ds = get("DTSTART");
  if (!ds) return undefined;
  const start = parseWall(ds.value, ds.params);
  if (!start) { warnings.push(`Unlesbarer Beginn: ${ds.value}`); return undefined; }
  const allDay = start.dateOnly;
  const startMs = toMs(start);
  let endMs = startMs;
  const de = get("DTEND"), du = get("DURATION");
  if (de) {
    const e = parseWall(de.value, de.params, start.tz);
    if (e) endMs = toMs(e);
  } else if (du) endMs = startMs + (parseDuration(du.value) ?? 0);
  else if (allDay) endMs = startMs + DAY;
  if (endMs < startMs) endMs = startMs;
  const rr = get("RRULE");
  const rrule = rr ? Object.fromEntries(rr.value.split(";").map((kv) => { const [k, ...v] = kv.split("="); return [k.toUpperCase(), v.join("=")]; })) : undefined;
  const exdates = props.filter((p) => p.name === "EXDATE").flatMap((p) =>
    p.value.split(",").map((v) => parseWall(v, p.params, start.tz)).filter((w): w is Wall => !!w));
  const rid = get("RECURRENCE-ID");
  return {
    uid: get("UID")?.value ?? "", title: unescapeText(get("SUMMARY")?.value ?? "").trim(), start, startMs, endMs, allDay, rrule, exdates,
    recurrenceId: rid ? parseWall(rid.value, rid.params, start.tz) : undefined, cancelled: get("STATUS")?.value.toUpperCase() === "CANCELLED",
  };
}

const DAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

/** Start instants (ms; all-day: UTC midnight of the date) of a recurring event within the options. */
function occurrences(ev: Event, opt: IcsOptions, warnings: string[]): number[] {
  const r = ev.rrule;
  if (!r) return [ev.startMs];
  const freq = r.FREQ;
  if (freq !== "DAILY" && freq !== "WEEKLY") {
    warnings.push(`Wiederholung „${freq ?? "?"}“ wird nicht unterstützt (nur der erste Termin „${ev.title}“ wurde übernommen).`);
    return [ev.startMs];
  }
  const interval = Math.max(1, Number(r.INTERVAL) || 1);
  const count = r.COUNT ? Number(r.COUNT) : Infinity;
  let untilMs = Infinity;
  if (r.UNTIL) {
    const u = parseWall(r.UNTIL, {}, ev.start.tz);
    if (u) untilMs = u.dateOnly ? Date.UTC(u.y, u.mo - 1, u.d) + DAY - 1 : toMs(u);
  }
  const s = ev.start;
  const base = Date.UTC(s.y, s.mo - 1, s.d);
  const at = (dayMs: number): number => {
    if (ev.allDay) return dayMs;
    const d = new Date(dayMs);
    const wall = { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), h: s.h, mi: s.mi, s: s.s };
    return s.utc ? Date.UTC(wall.y, wall.mo - 1, wall.d, wall.h, wall.mi, wall.s) : s.tz ? wallToUtc(wall, s.tz) : new Date(wall.y, wall.mo - 1, wall.d, wall.h, wall.mi, wall.s).getTime();
  };
  const days: number[] = [];
  const startDow = new Date(base).getUTCDay();
  const byday = (r.BYDAY ? r.BYDAY.split(",").map((x) => DAYS.indexOf(x.replace(/^[+-]?\d+/, "").toUpperCase())).filter((i) => i >= 0) : [startDow]);
  const weekStart = base - ((startDow + 6) % 7) * DAY; // Monday of the first week

  const out: number[] = [];
  let n = 0;
  // generous guard against endless rules
  for (let k = 0; k < 5000; k++) {
    const cands = freq === "DAILY"
      ? [base + k * interval * DAY]
      : [...new Set(byday)].map((dow) => weekStart + (k * interval * 7 + ((dow + 6) % 7)) * DAY).sort((a, b) => a - b);
    let stop = false;
    for (const dayMs of cands) {
      if (dayMs < base) continue;
      const startAt = at(dayMs);
      if (n >= count || startAt > untilMs || startAt > opt.horizonMs) { stop = true; break; }
      n++;
      const excluded = ev.exdates.some((x) => (x.dateOnly ? Date.UTC(x.y, x.mo - 1, x.d) === dayMs : toMs(x) === startAt));
      if (!excluded) out.push(startAt);
    }
    if (stop) break;
  }
  return out;
}

export function parseIcs(text: string, opt: IcsOptions): IcsResult {
  const lines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\n[ \t]/g, "").split("\n");
  const warnings: string[] = [];
  let name: string | undefined;
  const events: Event[] = [];
  let cur: Prop[] | null = null;
  let alarm = 0;
  for (const line of lines) {
    const p = parseProp(line);
    if (!p) continue;
    if (p.name === "BEGIN" && p.value.toUpperCase() === "VEVENT") { cur = []; alarm = 0; continue; }
    if (p.name === "END" && p.value.toUpperCase() === "VEVENT") {
      if (cur) { const e = readEvent(cur, warnings); if (e) events.push(e); }
      cur = null;
      continue;
    }
    if (cur) {
      if (p.name === "BEGIN" && p.value.toUpperCase() === "VALARM") alarm++;
      else if (p.name === "END" && p.value.toUpperCase() === "VALARM") alarm--;
      else if (!alarm) cur.push(p);
    } else if (p.name === "X-WR-CALNAME") name = unescapeText(p.value).trim() || undefined;
  }

  // overrides replace single instances of their master (same UID and original start)
  const replaced = new Set(events.filter((e) => e.recurrenceId).map((e) => `${e.uid}|${toMs(e.recurrenceId!)}`));
  const blocks: IcsBlock[] = [];
  const push = (ev: Event, startMs: number) => {
    const dur = ev.endMs - ev.startMs;
    const endMs = startMs + dur;
    if (endMs < opt.rangeStartMs || startMs > opt.horizonMs) return;
    blocks.push(ev.allDay
      ? { start: ymd(startMs), end: ymd(endMs), title: ev.title, allDay: true }
      : { start: new Date(startMs).toISOString(), end: new Date(endMs).toISOString(), title: ev.title, allDay: false });
  };
  for (const ev of events) {
    if (ev.cancelled) continue;
    if (ev.recurrenceId) { push(ev, ev.startMs); continue; }
    for (const startMs of occurrences(ev, opt, warnings)) {
      if (replaced.has(`${ev.uid}|${startMs}`)) continue;
      push(ev, startMs);
    }
  }
  blocks.sort((a, b) => a.start.localeCompare(b.start));
  return { name, blocks, eventCount: events.filter((e) => !e.recurrenceId).length, warnings };
}
