import type { UebeHubDB } from "./db";
import type { CalendarBlock, CalendarSource } from "./types";
import { parseIcs, type IcsResult } from "../calendar/ics";
import { nowIso, uuid } from "../lib/id";

const DAY = 86_400_000;

export interface ImportedCalendar {
  source: CalendarSource;
  warnings: string[];
}

/**
 * Imports one .ics text. A calendar with the same name (X-WR-CALNAME) or the same file name is replaced: its old blocks
 * are deleted first, and its all-day setting is kept. Only times and titles are stored.
 */
export async function importCalendar(db: UebeHubDB, text: string, fileName: string, now = new Date()): Promise<ImportedCalendar> {
  // dropped: everything that ended more than a week ago; endless rules are expanded for one year
  const parsed: IcsResult = parseIcs(text, { rangeStartMs: now.getTime() - 7 * DAY, horizonMs: now.getTime() + 365 * DAY });
  const name = parsed.name ?? fileName.replace(/\.ics$/i, "");
  const existing = (await db.calendars.toArray()).find((c) => (parsed.name ? c.name === parsed.name : false) || c.fileName === fileName);
  const id = existing?.id ?? uuid();
  const blocks: CalendarBlock[] = parsed.blocks.map((b) => ({ id: uuid(), calendarId: id, ...b }));
  const days = blocks.flatMap((b) => [b.start.slice(0, 10), b.end.slice(0, 10)]).sort();
  const t = nowIso();
  const source: CalendarSource = {
    id, createdAt: existing?.createdAt ?? t, updatedAt: t, name, fileName, importedAt: t, allDay: existing?.allDay ?? "ignore",
    from: days[0] ?? t.slice(0, 10), to: days[days.length - 1] ?? t.slice(0, 10), eventCount: parsed.eventCount, blockCount: blocks.length,
  };
  await db.transaction("rw", db.calendars, db.calendarBlocks, async () => {
    await db.calendarBlocks.where("calendarId").equals(id).delete();
    await db.calendars.put(source);
    await db.calendarBlocks.bulkAdd(blocks);
  });
  return { source, warnings: parsed.warnings };
}

export async function deleteCalendar(db: UebeHubDB, id: string): Promise<void> {
  await db.transaction("rw", db.calendars, db.calendarBlocks, async () => {
    await db.calendarBlocks.where("calendarId").equals(id).delete();
    await db.calendars.delete(id);
  });
}

export async function setAllDayMode(db: UebeHubDB, id: string, allDay: CalendarSource["allDay"]): Promise<void> {
  await db.calendars.update(id, { allDay, updatedAt: nowIso() });
}
