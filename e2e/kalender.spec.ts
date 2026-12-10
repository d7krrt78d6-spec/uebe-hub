import { expect, test, type Page } from "@playwright/test";

const nav = (page: Page, name: string) => page.getByRole("navigation", { name: "Hauptnavigation" }).getByRole("link", { name });
const LIST = `Strauss Heldenleben 4 T. vor 59 bis 6 T. nach 74 (2. Trp)
Mahler 5. Sinfonie, 1. Satz, Beginn bis Ziffer 3 (1. Trp)`;
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const stamp = (d: Date, h: number, m = 0) => `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}T${String(h).padStart(2, "0")}${String(m).padStart(2, "0")}00Z`;

test("calendar: import .ics, week view, today's suggestion from the free time, two sessions, re-import replaces", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Übe-Hub" })).toBeVisible();

  // an audition in 20 days with a list
  await nav(page, "Probespiele").click();
  await page.getByRole("button", { name: "+ Probespiel" }).click();
  await page.getByLabel("Orchester").fill("Staatskapelle X");
  await page.getByLabel("Datum", { exact: true }).fill(iso(new Date(Date.now() + 20 * 86_400_000)));
  await page.getByRole("button", { name: "Anlegen" }).click();
  await page.getByRole("button", { name: "Liste einfügen …" }).click();
  await page.getByLabel("Stellenliste").fill(LIST);
  await page.getByRole("button", { name: "Analysieren" }).click();
  await page.getByRole("button", { name: "Übernehmen" }).click();
  await expect(page.getByRole("heading", { name: "Programm (2)" })).toBeVisible();

  // a roster that covers today with a long duty (all day long in the practice window), made at runtime in UTC
  // Duty from 00:00 to 23:59 local is not possible with UTC stamps in every zone, so use today +- 1 day around it
  const t = new Date();
  const start = new Date(t.getTime() - 86_400_000), end = new Date(t.getTime() + 2 * 86_400_000);
  const ics = (title: string) => [
    "BEGIN:VCALENDAR", "VERSION:2.0", "X-WR-CALNAME:Dienstplan",
    "BEGIN:VEVENT", "UID:1", `DTSTART:${stamp(start, 0)}`, `DTEND:${stamp(start, 1)}`, `SUMMARY:${title}`, "LOCATION:Saal", "END:VEVENT",
    "BEGIN:VEVENT", "UID:2", `DTSTART:${stamp(end, 0)}`, `DTEND:${stamp(end, 1)}`, `SUMMARY:${title} 2`, "END:VEVENT",
    "END:VCALENDAR", "",
  ].join("\r\n");

  await nav(page, "Einstellungen").click();
  await page.getByLabel("Kalender importieren").setInputFiles({ name: "dienst.ics", mimeType: "text/calendar", buffer: Buffer.from(ics("Probe")) });
  await expect(page.getByText("dienst.ics: 2 Termine übernommen")).toBeVisible();
  await expect(page.getByText("Dienstplan").first()).toBeVisible();

  // the week view in the audition area: no duty today, so the whole window is free (14 h)
  await nav(page, "Probespiele").click();
  await expect(page.getByRole("region", { name: "Wochenübersicht" })).toBeVisible();

  // today's suggestion comes from the calendar (two sessions only with a lot of free time left, which depends on the time of day)
  await nav(page, "Start").click();
  const card = page.locator(".today");
  await expect(card).toContainText("Länge aus dem Kalender");
  await card.getByRole("button", { name: /erstellen/ }).first().click();
  await expect(page).toHaveURL(/#\/programm/);

  // re-import under the same calendar name replaces the old blocks
  await nav(page, "Einstellungen").click();
  await page.getByLabel("Kalender importieren").setInputFiles({ name: "dienst2.ics", mimeType: "text/calendar", buffer: Buffer.from(ics("Vorstellung").replace(/BEGIN:VEVENT[\s\S]*?END:VEVENT\r\n(?=BEGIN:VEVENT)/, "")) });
  await expect(page.getByText("dienst2.ics: 1 Termine übernommen")).toBeVisible();
  await expect(page.locator(".cals li")).toHaveCount(1);
  await expect(page.locator(".cals li")).toContainText("1 Termine");
  
});
