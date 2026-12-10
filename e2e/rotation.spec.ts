import { expect, test, type Page } from "@playwright/test";

const nav = (page: Page, name: string) => page.getByRole("navigation", { name: "Hauptnavigation" }).getByRole("link", { name });
const LIST = `Strauss Heldenleben 4 T. vor 59 bis 6 T. nach 74 (2. Trp)
Mahler 5. Sinfonie, 1. Satz, Beginn bis Ziffer 3 (1. Trp)
Ravel Bolero Ziffer 4-6 (Piccolo-Trompete in D)`;
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

async function audition(page: Page, inDays: number) {
  await nav(page, "Probespiele").click();
  await page.getByRole("button", { name: "+ Probespiel" }).click();
  await page.getByLabel("Orchester").fill("Staatskapelle X");
  await page.getByLabel("Datum", { exact: true }).fill(iso(new Date(Date.now() + inDays * 86_400_000)));
  await page.getByRole("button", { name: "Anlegen" }).click();
  await page.getByRole("button", { name: "Liste einfügen …" }).click();
  await page.getByLabel("Stellenliste").fill(LIST);
  await page.getByRole("button", { name: "Analysieren" }).click();
  await page.getByRole("button", { name: "Übernehmen" }).click();
  await expect(page.getByRole("heading", { name: "Programm (3)" })).toBeVisible();
}

test("rotation: program for today draws the repertoire from the audition programme", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Übe-Hub" })).toBeVisible();
  await audition(page, 10);
  await nav(page, "Start").click();
  const card = page.locator(".today");
  await expect(card).toContainText("Programm für heute");
  await expect(card).toContainText("Probespiel-Vorbereitung");
  await expect(card).toContainText("Heute gespielt: 0 Min.");
  await card.getByRole("button", { name: /Min\. erstellen/ }).click();
  await expect(page).toHaveURL(/#\/programm/);
  await expect(page.getByText("Probespiel-Vorbereitung: Das Repertoire kommt aus deinen Probespielen.")).toBeVisible();
  const list = page.locator(".list");
  await expect(list).toContainText("Heldenleben");
  await expect(list).toContainText("Bolero");
});

test("taper day: the day before the audition", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Übe-Hub" })).toBeVisible();
  await audition(page, 1);
  await nav(page, "Start").click();
  await expect(page.locator(".today")).toContainText("Taper-Tag – bewusst wenig spielen");
  await page.locator(".today").getByRole("button", { name: /Min\. erstellen/ }).click();
  await expect(page.getByText("Taper-Tag – bewusst wenig spielen.")).toBeVisible();
});
