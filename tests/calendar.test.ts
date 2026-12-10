import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { UebeHubDB } from "../src/db/db";
import { deleteCalendar, importCalendar, setAllDayMode } from "../src/db/calendars";
import { DEFAULT_RULES, dayAvailability, importAgeDays } from "../src/calendar/availability";
import { todaySuggestion } from "../src/generator/audition";
import { uuid } from "../src/lib/id";
import type { CalendarBlock, CalendarSource } from "../src/db/types";

// Winter time: Europe/Berlin = UTC+1; the tests build local times from the device zone, so use local constructors
const local = (d: string, hhmm: string) => {
  const [y, m, day] = d.split("-").map(Number);
  const [h, mi] = hhmm.split(":").map(Number);
  return new Date(y, m - 1, day, h, mi).toISOString();
};
const src = (o: Partial<CalendarSource> = {}): CalendarSource => ({
  id: "c1", createdAt: "", updatedAt: "", name: "Dienst", fileName: "d.ics", importedAt: "2026-12-01T00:00:00Z", allDay: "ignore",
  from: "2026-12-01", to: "2026-12-31", eventCount: 1, blockCount: 1, ...o,
});
const blk = (date: string, from: string, to: string, o: Partial<CalendarBlock> = {}): CalendarBlock => ({
  id: uuid(), calendarId: "c1", start: local(date, from), end: local(date, to), title: "Probe", allDay: false, ...o,
});
const D = "2026-12-10";

describe("dayAvailability", () => {
  it("no calendar data: everything is free, nothing blocked", () => {
    const a = dayAvailability(D, [], [], DEFAULT_RULES, 180);
    expect(a.hasData).toBe(false);
    expect(a.freeMin).toBe(14 * 60);
    expect(a.recommendedMin).toBe(180);
  });
  it("a rehearsal 10:00-13:00 leaves 8:00-9:00 and 13:30-22:00 (60 min before, 30 after)", () => {
    const a = dayAvailability(D, [blk(D, "10:00", "13:00")], [src()], DEFAULT_RULES, 180);
    expect(a.windows.map((w) => [new Date(w.start).getHours(), new Date(w.end).getHours()])).toEqual([[8, 9], [13, 22]]);
    expect(a.windows[1]).toMatchObject({ start: new Date(local(D, "13:30")).getTime() });
    expect(a.dutyMin).toBe(180);
    expect(a.bufferMin).toBe(90);
    expect(a.freeMin).toBe(60 + 510);
    // limit 180 minus half of the 180 duty minutes = 90
    expect(a.capMin).toBe(90);
    expect(a.recommendedMin).toBe(90);
  });
  it("evening performance: the buffer before it is blocked, the morning stays free", () => {
    const a = dayAvailability(D, [blk(D, "19:00", "22:30")], [src()], DEFAULT_RULES, 180);
    expect(a.windows).toHaveLength(1);
    expect(new Date(a.windows[0].end).getHours()).toBe(18);
    expect(a.freeMin).toBe(600);
  });
  it("overlapping duties are merged; windows shorter than 15 minutes vanish", () => {
    const a = dayAvailability(D, [blk(D, "10:00", "12:00"), blk(D, "11:00", "13:00"), blk(D, "14:40", "15:00")], [src()], DEFAULT_RULES, 400);
    expect(a.dutyMin).toBe(180 + 20);
    // 13:30-13:40 would be free, but < 15 min: 13:30 to 13:40
    expect(a.windows.every((w) => w.end - w.start >= 15 * 60_000)).toBe(true);
  });
  it("ignored words: 'Übezeit' does not block", () => {
    const a = dayAvailability(D, [blk(D, "10:00", "12:00", { title: "Persönliche Übezeit" })], [src()], DEFAULT_RULES, 180);
    expect(a.dutyMin).toBe(0);
    expect(a.freeMin).toBe(840);
  });
  it("all-day events: ignore (default), block the day, or mark it as free (no duty load)", () => {
    const all = blk(D, "00:00", "00:00", { allDay: true, start: D, end: "2026-12-11", title: "Urlaub" });
    expect(dayAvailability(D, [all], [src()], DEFAULT_RULES, 180).blocked).toBe(false);
    const b = dayAvailability(D, [all], [src({ allDay: "block" })], DEFAULT_RULES, 180);
    expect(b).toMatchObject({ blocked: true, freeMin: 0, recommendedMin: 0 });
    const duty = blk(D, "10:00", "14:00");
    const f = dayAvailability(D, [all, duty], [src({ allDay: "free" })], DEFAULT_RULES, 180);
    expect(f.freeDay).toBe(true);
    expect(f.capMin).toBe(180);
    // the all-day event of the next day does not count
    expect(dayAvailability("2026-12-11", [all], [src({ allDay: "block" })], DEFAULT_RULES, 180).blocked).toBe(false);
  });
  it("practice window and buffers can be changed; 'now' cuts off the past", () => {
    const rules = { ...DEFAULT_RULES, from: "09:00", to: "20:00", bufferBeforeMin: 0, bufferAfterMin: 0 };
    const a = dayAvailability(D, [blk(D, "12:00", "13:00")], [src()], rules, 180);
    expect(a.freeMin).toBe(11 * 60 - 60);
    const now = new Date(local(D, "15:07")).getTime();
    const b = dayAvailability(D, [blk(D, "12:00", "13:00")], [src()], rules, 180, now);
    expect(new Date(b.windows[0].start).getMinutes()).toBe(7);
    expect(b.freeMin).toBe(293);
    expect(b.dutyMin).toBe(60); // duty of the whole day still counts for the cap
  });
  it("a duty that crosses midnight counts for both days", () => {
    const night = { ...blk(D, "22:00", "23:00"), end: local("2026-12-11", "01:00") };
    expect(dayAvailability(D, [night], [src()], DEFAULT_RULES, 180).dutyMin).toBe(120);
    expect(dayAvailability("2026-12-11", [night], [src()], DEFAULT_RULES, 180).dutyMin).toBe(60);
  });
  it("age of the last import", () => {
    expect(importAgeDays([], new Date())).toBeUndefined();
    expect(importAgeDays([src({ importedAt: "2026-12-01T12:00:00Z" })], new Date("2026-12-10T12:00:00Z"))).toBe(9);
  });
});

describe("todaySuggestion", () => {
  const day = (freeMin: number, capMin = 180) => ({ hasData: true, freeMin, capMin, windows: [{ start: new Date(2026, 11, 10, 9).getTime() }] });
  it("without calendar data: last length, capped by the limit", () => {
    const s = todaySuggestion({ mode: "normal", lastLengthMin: 60, limitMin: 180, playedTodayMin: 0 });
    expect(s).toMatchObject({ fromCalendar: false, units: [{ lengthMin: 60 }] });
  });
  it("free time, capped by limit and by what was played; rounded down to 5", () => {
    expect(todaySuggestion({ mode: "normal", lastLengthMin: 60, limitMin: 180, playedTodayMin: 0, day: day(77) }).units).toEqual([{ lengthMin: 75, label: "Heute" }]);
    expect(todaySuggestion({ mode: "normal", lastLengthMin: 60, limitMin: 180, playedTodayMin: 40, day: day(300, 90) }).units[0].lengthMin).toBe(50);
  });
  it("more than 90 minutes: two sessions, e.g. 135 -> 60 + 75", () => {
    const s = todaySuggestion({ mode: "normal", lastLengthMin: 60, limitMin: 180, playedTodayMin: 0, day: day(135) });
    expect(s.units).toEqual([{ lengthMin: 60, label: "Vormittag" }, { lengthMin: 75, label: "Nachmittag" }]);
    expect(todaySuggestion({ mode: "normal", lastLengthMin: 60, limitMin: 180, playedTodayMin: 0, day: day(90) }).units).toHaveLength(1);
  });
  it("no time left: a short session of 10 minutes with a note", () => {
    const s = todaySuggestion({ mode: "normal", lastLengthMin: 60, limitMin: 180, playedTodayMin: 0, day: day(5) });
    expect(s).toMatchObject({ noTime: true, units: [{ lengthMin: 10 }] });
  });
  it("taper day at most 45, audition day 20, also with a calendar", () => {
    expect(todaySuggestion({ mode: "taper", lastLengthMin: 60, limitMin: 180, playedTodayMin: 0, day: day(300) }).units[0].lengthMin).toBe(45);
    expect(todaySuggestion({ mode: "taper", lastLengthMin: 60, limitMin: 180, playedTodayMin: 0, day: day(30) }).units[0].lengthMin).toBe(30);
    expect(todaySuggestion({ mode: "auditionDay", lastLengthMin: 60, limitMin: 180, playedTodayMin: 0, day: day(300) }).units[0].lengthMin).toBe(20);
  });
});

describe("calendar import into the database", () => {
  let db: UebeHubDB;
  beforeEach(async () => { db = new UebeHubDB(`test-${uuid()}`); await db.open(); });
  const ics = (title: string, name = "Dienst") =>
    `BEGIN:VCALENDAR\r\nX-WR-CALNAME:${name}\r\nBEGIN:VEVENT\r\nUID:1\r\nDTSTART:20261210T090000Z\r\nDTEND:20261210T120000Z\r\nSUMMARY:${title}\r\nLOCATION:Saal\r\nATTENDEE:mailto:a@b.c\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;
  const NOW = new Date("2026-12-05T10:00:00Z");

  it("stores only times and titles; re-import replaces the old blocks and keeps the all-day setting", async () => {
    const first = await importCalendar(db, ics("Probe"), "dienst.ics", NOW);
    expect(first.source).toMatchObject({ name: "Dienst", blockCount: 1, from: "2026-12-10" });
    expect(Object.keys((await db.calendarBlocks.toArray())[0]).sort()).toEqual(["allDay", "calendarId", "end", "id", "start", "title"]);
    await setAllDayMode(db, first.source.id, "block");
    const again = await importCalendar(db, ics("Vorstellung"), "dienst-neu.ics", NOW); // same X-WR-CALNAME
    expect(again.source.id).toBe(first.source.id);
    expect(again.source.allDay).toBe("block");
    const blocks = await db.calendarBlocks.toArray();
    expect(blocks.map((b) => b.title)).toEqual(["Vorstellung"]);
    expect(await db.calendars.count()).toBe(1);
  });
  it("another calendar stays separate; deleting removes its blocks", async () => {
    const a = await importCalendar(db, ics("A", "Dienst"), "a.ics", NOW);
    const b = await importCalendar(db, ics("B", "Privat"), "b.ics", NOW);
    expect(await db.calendars.count()).toBe(2);
    await deleteCalendar(db, a.source.id);
    expect((await db.calendarBlocks.toArray()).map((x) => x.calendarId)).toEqual([b.source.id]);
  });
});

describe("calendars in backups and share files", () => {
  it("a backup keeps calendars and blocks; a share file never contains them; a 1.2-step-1..4 backup (schema 4) imports", async () => {
    const { createBackupParts } = await import("../src/backup/export");
    const { importBackup, inspectBackup } = await import("../src/backup/import");
    const { readZip } = await import("../src/backup/zip");
    const db = new UebeHubDB(`test-${uuid()}`);
    await db.open();
    await importCalendar(db, `BEGIN:VCALENDAR\r\nX-WR-CALNAME:Geheim\r\nBEGIN:VEVENT\r\nUID:1\r\nDTSTART:20261210T090000Z\r\nDTEND:20261210T120000Z\r\nSUMMARY:Probe\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`, "g.ics", new Date("2026-12-05T10:00:00Z"));
    const makeThumb = async (b: Blob) => new Blob([`t${b.size}`]);

    const { parts } = await createBackupParts(db);
    const raw = JSON.parse(await (await readZip(parts[0].blob)).readText("data.json"));
    expect(raw.calendars).toHaveLength(1);
    expect(raw.calendarBlocks).toHaveLength(1);
    const other = new UebeHubDB(`test-${uuid()}`);
    await other.open();
    await importBackup(other, await inspectBackup(parts.map((p) => p.blob)), { makeThumb });
    expect(await other.calendars.toArray()).toEqual(await db.calendars.toArray());
    expect(await other.calendarBlocks.toArray()).toEqual(await db.calendarBlocks.toArray());

    const share = await createBackupParts(db, { share: { sourceIdsWithImages: [], includeSessions: true, resetStats: true, includeTemplates: true, annotationLayers: [] } });
    const shared = JSON.parse(await (await readZip(share.parts[0].blob)).readText("data.json"));
    expect(shared.calendars).toEqual([]);
    expect(shared.calendarBlocks).toEqual([]);
    expect(JSON.stringify(shared)).not.toContain("Geheim");

    // an older backup without calendars
    delete raw.calendars; delete raw.calendarBlocks; raw.schemaVersion = 4;
    const { default: JSZip } = await import("jszip");
    const z = new JSZip();
    z.file("data.json", JSON.stringify(raw));
    const inspected = await inspectBackup(await z.generateAsync({ type: "blob" }));
    expect(inspected.data.schemaVersion).toBe(5);
    expect(inspected.data.calendars).toEqual([]);
  });
});
