import { expect, test, type Page } from "@playwright/test";

const nav = (page: Page, name: string) => page.getByRole("navigation", { name: "Hauptnavigation" }).getByRole("link", { name });
const LIST = `Strauss Heldenleben 4 T. vor 59 bis 6 T. nach 74 (2. Trp)
Mahler 5. Sinfonie, 1. Satz, Beginn bis Ziffer 3 (1. Trp)
Ravel Bolero Ziffer 4-6 (Piccolo-Trompete in D)`;
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

test("archive: the app asks for the result after the date, stores it and shows statistics", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Übe-Hub" })).toBeVisible();
  await nav(page, "Probespiele").click();
  await page.getByRole("button", { name: "+ Probespiel" }).click();
  await page.getByLabel("Orchester").fill("Staatskapelle X");
  await page.getByLabel("Datum", { exact: true }).fill(iso(new Date(Date.now() + 3 * 86_400_000)));
  await page.getByRole("button", { name: "Anlegen" }).click();
  await page.getByRole("button", { name: "Liste einfügen …" }).click();
  await page.getByLabel("Stellenliste").fill(LIST);
  await page.getByRole("button", { name: "Analysieren" }).click();
  await page.getByRole("button", { name: "Übernehmen" }).click();
  await expect(page.getByRole("heading", { name: "Programm (3)" })).toBeVisible();
  // before the date: no result section
  await expect(page.getByRole("region", { name: "Ergebnis" })).toHaveCount(0);
  await page.locator(".items > li").nth(0).getByRole("button", { name: "Sicher", exact: true }).click();

  // the date moves into the past
  await page.getByText("Angaben bearbeiten").click();
  await page.getByLabel("Datum", { exact: true }).fill(iso(new Date(Date.now() - 2 * 86_400_000)));
  await page.getByLabel("Datum", { exact: true }).blur();
  await page.getByText("Angaben bearbeiten").click();

  // the start page asks; "Später" hides the question
  await nav(page, "Start").click();
  await expect(page.getByText(/ist vorbei\. Wie ist es gelaufen/)).toBeVisible();
  await page.getByRole("button", { name: "Später" }).click();
  await expect(page.getByText(/ist vorbei\. Wie ist es gelaufen/)).toHaveCount(0);
  await nav(page, "Probespiele").click();
  await expect(page.getByText("Ergebnis fehlt")).toBeVisible();

  await page.getByText("Staatskapelle X").click();
  const result = page.getByRole("region", { name: "Ergebnis" });
  await result.getByRole("button", { name: "Ergebnis eintragen" }).click();
  await result.getByRole("button", { name: "Finale" }).click();
  await result.getByLabel(/Heldenleben/).check();
  await result.getByLabel(/Bolero/).check();
  await result.getByLabel(/Notizen/).fill("Kommission wollte Staccato hören");
  await result.getByRole("button", { name: "Speichern" }).click();
  await expect(result).toContainText("Finale");
  await expect(result).toContainText("Verlangt wurden");
  await expect(result).toContainText("Kommission wollte Staccato hören");

  // archive statistics: level at the date from the snapshot, asked / not asked per piece
  await expect(page.getByRole("region", { name: "Vorbereitung" })).toContainText("Stand am Termin: Neu 2 · Unsicher 0 · Sicher 1");
  await expect(page.locator(".items > li").nth(0)).toContainText("verlangt · am Termin: Sicher");
  await expect(page.locator(".items > li").nth(1)).toContainText("nicht verlangt");
  // later changes of the level do not change the snapshot
  await page.locator(".items > li").nth(0).getByRole("button", { name: "Probespielreif", exact: true }).click();
  await expect(page.locator(".items > li").nth(0)).toContainText("am Termin: Sicher");

  // list: archive with outcome, statistics of requested pieces
  await nav(page, "Probespiele").click();
  await expect(page.getByRole("heading", { name: "Archiv" })).toBeVisible();
  await expect(page.getByText("Finale").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Wie oft verlangt" })).toBeVisible();
  await expect(page.getByLabel("Wie oft verlangt")).toContainText("1× von 1");
  await expect(page.getByText("Ergebnis fehlt")).toHaveCount(0);
  // the start page no longer asks
  await nav(page, "Start").click();
  await expect(page.getByText(/ist vorbei\. Wie ist es gelaufen/)).toHaveCount(0);
});
