import { describe, expect, it } from "vitest";
import { parseIcs, wallToUtc } from "../src/calendar/ics";

const opt = { rangeStartMs: Date.UTC(2026, 0, 1), horizonMs: Date.UTC(2027, 11, 31) };
const cal = (body: string, head = "") => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${head}${body}END:VCALENDAR\r\n`;
const ev = (lines: string[]) => `BEGIN:VEVENT\r\n${lines.join("\r\n")}\r\nEND:VEVENT\r\n`;

describe("time zones", () => {
  it("Europe/Berlin winter (+1) and summer (+2)", () => {
    expect(new Date(wallToUtc({ y: 2026, mo: 1, d: 15, h: 10, mi: 0, s: 0 }, "Europe/Berlin")).toISOString()).toBe("2026-01-15T09:00:00.000Z");
    expect(new Date(wallToUtc({ y: 2026, mo: 7, d: 15, h: 10, mi: 0, s: 0 }, "Europe/Berlin")).toISOString()).toBe("2026-07-15T08:00:00.000Z");
  });
  it("around the changes: 25 Oct 2026 and 29 Mar 2026", () => {
    expect(new Date(wallToUtc({ y: 2026, mo: 10, d: 24, h: 10, mi: 0, s: 0 }, "Europe/Berlin")).toISOString()).toBe("2026-10-24T08:00:00.000Z");
    expect(new Date(wallToUtc({ y: 2026, mo: 10, d: 25, h: 10, mi: 0, s: 0 }, "Europe/Berlin")).toISOString()).toBe("2026-10-25T09:00:00.000Z");
    expect(new Date(wallToUtc({ y: 2026, mo: 3, d: 29, h: 10, mi: 0, s: 0 }, "Europe/Berlin")).toISOString()).toBe("2026-03-29T08:00:00.000Z");
  });
});

describe("single events", () => {
  it("TZID, UTC and floating start; title with escapes; unfolded lines", () => {
    const r = parseIcs(cal(
      ev(["UID:1", "DTSTART;TZID=Europe/Berlin:20260310T190000", "DTEND;TZID=Europe/Berlin:20260310T223000", "SUMMARY:Oper: Tosca\\, Aufführung", " mit Pause"])
      + ev(["UID:2", "DTSTART:20260311T080000Z", "DURATION:PT2H30M", "SUMMARY:Probe"]),
      "X-WR-CALNAME:Dienstplan\r\n",
    ), opt);
    expect(r.name).toBe("Dienstplan");
    expect(r.eventCount).toBe(2);
    expect(r.blocks[0]).toEqual({ start: "2026-03-10T18:00:00.000Z", end: "2026-03-10T21:30:00.000Z", title: "Oper: Tosca, Aufführungmit Pause", allDay: false });
    expect(r.blocks[1]).toMatchObject({ start: "2026-03-11T08:00:00.000Z", end: "2026-03-11T10:30:00.000Z" });
  });
  it("all-day events with exclusive end, without end = one day; VALARM and cancelled are ignored", () => {
    const r = parseIcs(cal(
      ev(["UID:a", "DTSTART;VALUE=DATE:20261224", "DTEND;VALUE=DATE:20261226", "SUMMARY:Feiertage"])
      + ev(["UID:b", "DTSTART;VALUE=DATE:20261231", "SUMMARY:Silvester"])
      + ev(["UID:c", "DTSTART:20260310T100000Z", "SUMMARY:Abgesagt", "STATUS:CANCELLED"])
      + ev(["UID:d", "DTSTART:20260311T100000Z", "DTEND:20260311T110000Z", "SUMMARY:Mit Alarm", "BEGIN:VALARM", "TRIGGER:-PT15M", "DESCRIPTION:Wecker", "END:VALARM"]),
    ), opt);
    expect(r.blocks.map((b) => [b.title, b.start, b.end, b.allDay])).toEqual([
      ["Mit Alarm", "2026-03-11T10:00:00.000Z", "2026-03-11T11:00:00.000Z", false],
      ["Feiertage", "2026-12-24", "2026-12-26", true],
      ["Silvester", "2026-12-31", "2027-01-01", true],
    ].sort((a, b) => String(a[1]).localeCompare(String(b[1]))));
  });
  it("only the range counts; no attendees, locations or descriptions are kept", () => {
    const r = parseIcs(cal(ev(["UID:1", "DTSTART:20250101T100000Z", "DTEND:20250101T110000Z", "SUMMARY:alt", "LOCATION:Saal", "ATTENDEE:mailto:x@y.z", "DESCRIPTION:geheim"])), opt);
    expect(r.blocks).toEqual([]);
    const r2 = parseIcs(cal(ev(["UID:1", "DTSTART:20260101T100000Z", "DTEND:20260101T110000Z", "SUMMARY:neu", "LOCATION:Saal", "DESCRIPTION:geheim"])), opt);
    expect(Object.keys(r2.blocks[0]).sort()).toEqual(["allDay", "end", "start", "title"]);
  });
});

describe("recurrence", () => {
  it("weekly with BYDAY, COUNT and EXDATE", () => {
    const r = parseIcs(cal(ev([
      "UID:w", "DTSTART;TZID=Europe/Berlin:20260105T100000", "DTEND;TZID=Europe/Berlin:20260105T130000", "SUMMARY:Orchesterprobe",
      "RRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=6", "EXDATE;TZID=Europe/Berlin:20260107T100000",
    ])), opt);
    // Mon 5, Wed 7 (excluded), Mon 12, Wed 14, Mon 19, Wed 21 = COUNT 6 including the excluded one
    expect(r.blocks.map((b) => b.start.slice(0, 10))).toEqual(["2026-01-05", "2026-01-12", "2026-01-14", "2026-01-19", "2026-01-21"]);
    expect(r.blocks[0].start).toBe("2026-01-05T09:00:00.000Z");
    expect(r.eventCount).toBe(1);
  });
  it("weekly with INTERVAL 2 and UNTIL", () => {
    const r = parseIcs(cal(ev(["UID:i", "DTSTART:20260105T080000Z", "DTEND:20260105T090000Z", "SUMMARY:x", "RRULE:FREQ=WEEKLY;INTERVAL=2;UNTIL=20260216T000000Z"])), opt);
    expect(r.blocks.map((b) => b.start.slice(0, 10))).toEqual(["2026-01-05", "2026-01-19", "2026-02-02", "2026-02-16"].filter((d) => d !== "2026-02-16"));
  });
  it("daily with INTERVAL and COUNT", () => {
    const r = parseIcs(cal(ev(["UID:d", "DTSTART;VALUE=DATE:20260101", "SUMMARY:frei", "RRULE:FREQ=DAILY;INTERVAL=3;COUNT=3"])), opt);
    expect(r.blocks.map((b) => b.start)).toEqual(["2026-01-01", "2026-01-04", "2026-01-07"]);
    expect(r.blocks[0].end).toBe("2026-01-02");
  });
  it("keeps the wall-clock time across the daylight saving change", () => {
    const r = parseIcs(cal(ev(["UID:s", "DTSTART;TZID=Europe/Berlin:20261019T100000", "DTEND;TZID=Europe/Berlin:20261019T110000", "SUMMARY:x", "RRULE:FREQ=WEEKLY;COUNT=2"])), opt);
    expect(r.blocks.map((b) => b.start)).toEqual(["2026-10-19T08:00:00.000Z", "2026-10-26T09:00:00.000Z"]);
    expect(r.blocks[1].end).toBe("2026-10-26T10:00:00.000Z");
  });
  it("endless rules stop at the horizon", () => {
    const r = parseIcs(cal(ev(["UID:e", "DTSTART:20260101T100000Z", "DTEND:20260101T110000Z", "SUMMARY:x", "RRULE:FREQ=WEEKLY"])), { rangeStartMs: Date.UTC(2026, 0, 1), horizonMs: Date.UTC(2026, 2, 1) });
    expect(r.blocks.length).toBe(9);
  });
  it("changed single instance (RECURRENCE-ID) replaces the generated one", () => {
    const r = parseIcs(cal(
      ev(["UID:m", "DTSTART:20260105T100000Z", "DTEND:20260105T110000Z", "SUMMARY:Probe", "RRULE:FREQ=WEEKLY;COUNT=3"])
      + ev(["UID:m", "RECURRENCE-ID:20260112T100000Z", "DTSTART:20260112T150000Z", "DTEND:20260112T160000Z", "SUMMARY:Probe verschoben"]),
    ), opt);
    expect(r.blocks.map((b) => [b.start.slice(0, 13), b.title])).toEqual([
      ["2026-01-05T10", "Probe"], ["2026-01-12T15", "Probe verschoben"], ["2026-01-19T10", "Probe"],
    ]);
  });
  it("monthly rules are reported, only the first event is kept", () => {
    const r = parseIcs(cal(ev(["UID:o", "DTSTART:20260105T100000Z", "DTEND:20260105T110000Z", "SUMMARY:Monatlich", "RRULE:FREQ=MONTHLY"])), opt);
    expect(r.blocks).toHaveLength(1);
    expect(r.warnings[0]).toContain("MONTHLY");
  });
});
