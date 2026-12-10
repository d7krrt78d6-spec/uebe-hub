import { expect, test, type Page } from "@playwright/test";

const nav = (page: Page, name: string) => page.getByRole("navigation", { name: "Hauptnavigation" }).getByRole("link", { name });
const LIST = `Strauss Heldenleben 4 T. vor 59 bis 6 T. nach 74 (2. Trp)
Mahler 5. Sinfonie, 1. Satz, Beginn bis Ziffer 3 (1. Trp)
Ravel Bolero Ziffer 4-6 (Piccolo-Trompete in D)`;

test("simulation: run without going back, rate, confirm suggested levels, saved as session", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Übe-Hub" })).toBeVisible();
  await nav(page, "Probespiele").click();
  await page.getByRole("button", { name: "+ Probespiel" }).click();
  await page.getByLabel("Orchester").fill("Staatskapelle X");
  await page.getByRole("button", { name: "Anlegen" }).click();
  await page.getByRole("button", { name: "Liste einfügen …" }).click();
  await page.getByLabel("Stellenliste").fill(LIST);
  await page.getByRole("button", { name: "Analysieren" }).click();
  await page.getByRole("button", { name: "Übernehmen" }).click();
  await expect(page.getByRole("heading", { name: "Programm (3)" })).toBeVisible();
  // one piece is already "solid" and has a clean simulation behind it: two cleans in a row would give "ready"
  await page.locator(".items > li").nth(0).getByRole("button", { name: "Sicher", exact: true }).click();

  await page.getByRole("link", { name: "Simulation starten" }).click();
  await expect(page.getByRole("heading", { name: "Simulation" })).toBeVisible();
  await page.getByLabel(/Einspielzeit/).fill("0");
  await page.getByLabel(/Vorbereitung vor jeder Stelle/).fill("0");
  await page.getByLabel("Auswahl der Stellen").selectOption("all");
  await page.getByLabel("Zufällige Reihenfolge").uncheck();
  await page.getByRole("button", { name: "Simulation starten" }).click();

  // playing: only "Weiter", no way back
  await expect(page.getByText("1/3")).toBeVisible();
  await expect(page.getByRole("button", { name: /Zurück|Wiederholen/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Weiter", exact: true }).click();
  await expect(page.getByText("2/3")).toBeVisible();
  // a reload continues the run
  await page.reload();
  await expect(page.getByText("2/3")).toBeVisible();
  await page.getByRole("button", { name: "Weiter", exact: true }).click();
  await page.getByRole("button", { name: "Weiter", exact: true }).click();

  // review: saving is only possible once everything is rated
  await expect(page.getByRole("heading", { name: "Auswertung" })).toBeVisible();
  const save = page.getByRole("button", { name: "Speichern und Stände übernehmen" });
  await expect(save).toBeDisabled();
  await page.getByRole("group", { name: "Ergebnis 1" }).getByRole("button", { name: "sauber" }).click();
  await page.getByRole("group", { name: "Ergebnis 2" }).getByRole("button", { name: "wackelig" }).click();
  await page.getByRole("group", { name: "Ergebnis 3" }).getByRole("button", { name: "daneben" }).click();
  await expect(save).toBeEnabled();
  // suggestions: solid + clean stays solid (no earlier clean simulation); new + shaky -> shaky; new + miss -> shaky
  const items = page.locator(".rev > li");
  await expect(items.nth(0)).toContainText("Stand bleibt");
  await expect(items.nth(1)).toContainText("Unsicher");
  await save.click();

  await expect(page.getByRole("heading", { name: "Programm (3)" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Simulationen" })).toContainText("1 sauber, 1 wackelig, 1 daneben");
  await expect(page.getByRole("region", { name: "Bereitschaft" })).toContainText("0 von 3 probespielreif");
  // it shows up in the history as a simulation
  await nav(page, "Verlauf").click();
  await expect(page.getByText("Simulation ·").first()).toBeVisible();
});
