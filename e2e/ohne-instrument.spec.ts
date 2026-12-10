import { expect, test, type Page } from "@playwright/test";

const nav = (page: Page, name: string) => page.getByRole("navigation", { name: "Hauptnavigation" }).getByRole("link", { name });
const LIST = `Strauss Heldenleben 4 T. vor 59 bis 6 T. nach 74 (2. Trp)
Mahler 5. Sinfonie, 1. Satz, Beginn bis Ziffer 3 (1. Trp)`;

test("without the instrument: links, timer, own budget, history", async ({ page }) => {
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
  await expect(page.getByRole("heading", { name: "Programm (2)" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Bereitschaft" })).toContainText("ohne Instrument 0 von 120 Min.");

  // a listening link on the first piece (https only)
  await page.locator(".items > li").first().getByRole("link", { name: /Strauss|Heldenleben/ }).click();
  await page.getByLabel("Titel des Links").fill("Wiener Philharmoniker");
  await page.getByLabel("Adresse des Links").fill("http://unsicher.example");
  await page.getByRole("button", { name: "Link speichern" }).click();
  await expect(page.getByText("Bitte einen Link mit https:// angeben.")).toBeVisible();
  await page.getByLabel("Adresse des Links").fill("https://example.org/aufnahme");
  await page.getByRole("button", { name: "Link speichern" }).click();
  const link = page.getByRole("link", { name: "♪ Wiener Philharmoniker" });
  await expect(link).toHaveAttribute("href", "https://example.org/aufnahme");
  await expect(link).toHaveAttribute("target", "_blank");

  // start from the audition: choose activity, stopwatch, start, finish with a note
  await nav(page, "Probespiele").click();
  await page.getByText("Staatskapelle X").click();
  await page.getByRole("link", { name: "Ohne Instrument", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Ohne Instrument" })).toBeVisible();
  await page.getByRole("button", { name: "Aufnahmen hören" }).click();
  await page.getByRole("button", { name: "Stoppuhr" }).click();
  await page.getByLabel(/Heldenleben/).check();
  await page.getByRole("button", { name: "Starten" }).click();
  await expect(page.getByText("Aufnahmen hören", { exact: false }).first()).toBeVisible();
  // the first chosen piece is shown at once, with its listening link
  await expect(page.getByRole("link", { name: "♪ Wiener Philharmoniker" })).toBeVisible();
  // a reload keeps the run
  await page.reload();
  await expect(page.getByRole("button", { name: "Fertig" })).toBeVisible();
  await page.getByRole("button", { name: "Fertig" }).click();
  await page.getByLabel(/Kurze Notiz/).fill("Phrasierung im Mittelteil");
  await page.getByRole("button", { name: "Speichern" }).click();

  // back in the audition: budgets are separate; history shows it with the activity
  await expect(page.getByRole("heading", { name: /Programm \(2\)/ })).toBeVisible();
  await expect(page.getByRole("region", { name: "Bereitschaft" })).toContainText("gespielt 0 von 180 Min.");
  await nav(page, "Verlauf").click();
  await expect(page.getByText("Ohne Instrument: Aufnahmen hören").first()).toBeVisible();
});
