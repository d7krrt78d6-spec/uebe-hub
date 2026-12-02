import { expect, test, type Page } from "@playwright/test";
import { makeTestPdf } from "../tests/fixtures/pdf";
import { testPng } from "./png";

/** Main navigation entry (the page also has links with the same names). */
const nav = (page: Page, name: string) => page.getByRole("navigation", { name: "Hauptnavigation" }).getByRole("link", { name });

const png = (name: string) => ({ name, mimeType: "image/png", buffer: testPng() });

async function openApp(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Übe-Hub" })).toBeVisible();
  await page.waitForFunction(() => document.querySelectorAll("nav a").length > 0);
}

/** Imports four own exercises, one per phase, via the batch import ("Kategorie - Titel.png"). */
async function importOwnExercises(page: Page) {
  await nav(page, "Quellen").click();
  await page.getByRole("button", { name: "+ Noten importieren" }).click();
  await page.getByLabel("Ziel").selectOption({ label: "Eigene Übungen" });
  await page.locator('input[type="file"]').setInputFiles([
    png("Einblasen - Lippen lockern.png"),
    png("Legato - Studie 1.png"),
    png("Etüden - Nr 2.png"),
    png("Cool-down - Ausklang.png"),
    png("Unbekannt - Ding.png"),
  ]);
  await expect(page.getByText("4 von 5 Dateien werden zu Übungen")).toBeVisible();
  await page.getByRole("button", { name: "Importieren", exact: true }).click();
  await expect(page.getByText("5 Seiten importiert, 4 Übungen angelegt.")).toBeVisible();
  await page.getByRole("button", { name: "Schließen" }).click();
}

test("start, import, generate, practice, history, backup roundtrip", async ({ page }) => {
  await openApp(page);

  // seed data: 18 categories
  await nav(page, "Übungen").click();
  await expect(page.locator(".tile")).toHaveCount(18);

  // PDF import into a new source ("Lose Blätter" style) and browse it
  await nav(page, "Quellen").click();
  await page.getByRole("button", { name: "+ Noten importieren" }).click();
  await page.getByLabel("Titel").fill("Testbuch");
  await page.locator('input[type="file"]').setInputFiles({ name: "buch.pdf", mimeType: "application/pdf", buffer: Buffer.from(makeTestPdf(4)) });
  await page.getByRole("button", { name: "Importieren", exact: true }).click();
  await expect(page.getByText("4 Seiten importiert")).toBeVisible();
  await expect(page.getByText("Bitte prüfen")).toHaveCount(0); // no page flagged as empty
  await page.getByRole("button", { name: "Seiten ansehen und bearbeiten" }).click();
  await expect(page.getByText("Buch · 4 Seiten")).toBeVisible();

  // regression: imported pages must contain ink, not be blank (JBIG2/JPX/font assets must be reachable)
  const inked = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((r) => { const q = indexedDB.open("uebe-hub"); q.onsuccess = () => r(q.result); });
    const images: { blob: Blob }[] = await new Promise((r) => { const q = db.transaction("pageImages").objectStore("pageImages").getAll(); q.onsuccess = () => r(q.result); });
    const out: boolean[] = [];
    for (const { blob } of images) {
      const bmp = await createImageBitmap(blob);
      const c = document.createElement("canvas"); c.width = 64; c.height = 64;
      const ctx = c.getContext("2d")!; ctx.drawImage(bmp, 0, 0, 64, 64);
      const d = ctx.getImageData(0, 0, 64, 64).data;
      out.push(Array.from({ length: d.length / 4 }, (_, i) => d[i * 4]).some((v) => v < 200));
    }
    return out;
  });
  expect(inked).toHaveLength(4);
  expect(inked.every(Boolean)).toBe(true);
  for (const f of ["wasm/jbig2.wasm", "wasm/openjpeg.wasm", "standard_fonts/FoxitSerif.pfb"]) {
    const res = await page.request.get(`/pdfjs/${f}`);
    expect(res.status(), f).toBe(200);
  }
  await page.getByRole("button", { name: "Durchblättern" }).click();
  await expect(page.getByText("1 / 4")).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByText("2 / 4")).toBeVisible();
  await page.keyboard.press("Escape");

  // batch import creates the exercises
  await importOwnExercises(page);
  await nav(page, "Übungen").click();
  await expect(page.getByText("Studie 1")).toBeVisible();

  // generate a 30 minute program (exact total) and start it
  await nav(page, "Start").click();
  await page.getByRole("button", { name: "30 Min." }).click();
  await expect(page.getByRole("heading", { name: "Übeprogramm" })).toBeVisible();
  await expect(page.locator(".totalbar")).toContainText("30 Min.");
  await expect(page.locator(".totalbar .diff")).toHaveCount(0);
  await page.getByRole("button", { name: "Starten" }).click();
  await expect(page.locator(".clock")).toBeVisible();

  // practice: pause stops the clock, then finish every step
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  const frozen = await page.locator(".clock").innerText();
  await page.waitForTimeout(1500);
  expect(await page.locator(".clock").innerText()).toBe(frozen);
  await page.getByRole("button", { name: "Weiter", exact: true }).click();
  for (let i = 0; i < 30 && !(await page.getByRole("heading", { name: "Einheit beendet" }).isVisible()); i++) {
    const startNow = page.getByRole("button", { name: "Jetzt starten" });
    if (await startNow.isVisible()) await startNow.click();
    const done = page.getByRole("button", { name: /^Fertig/ });
    if (await done.isEnabled()) await done.click();
    await page.waitForTimeout(150);
  }
  await expect(page.getByRole("heading", { name: "Einheit beendet" })).toBeVisible();
  await page.getByRole("button", { name: "Speichern", exact: true }).click();

  // history shows the session; the exercise knows it was practised
  await nav(page, "Verlauf").click();
  await expect(page.locator(".list .row")).toHaveCount(1);
  await nav(page, "Start").click();
  await expect(page.locator(".statrow")).toContainText("Letzte Einheit");

  // backup roundtrip: export, reset, import
  await nav(page, "Einstellungen").click();
  await page.getByRole("button", { name: "Backup erstellen" }).click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Herunterladen" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^uebe-hub-backup-\d{4}-\d{2}-\d{2}\.zip$/);
  const file = await download.path();

  await page.getByRole("button", { name: "Daten zurücksetzen …" }).click();
  await page.getByRole("button", { name: "Ja, weiter" }).click();
  await page.getByRole("button", { name: "Endgültig löschen" }).click();
  await nav(page, "Verlauf").click();
  await expect(page.getByText("Noch keine Einheiten")).toBeVisible();

  await nav(page, "Einstellungen").click();
  await page.locator('.filebtn input[type="file"]').setInputFiles(file);
  await expect(page.getByText("Alle vorhandenen Daten auf diesem Gerät werden ersetzt.")).toBeVisible();
  await page.getByRole("button", { name: "Ersetzen und importieren" }).click();
  await expect(page.getByText(/Backup eingespielt: 14 Quellen, 9 Seiten, 4 Übungen, 1 Einheiten/)).toBeVisible();

  await nav(page, "Verlauf").click();
  await expect(page.locator(".list .row")).toHaveCount(1);
  await nav(page, "Quellen").click();
  await page.getByText("Testbuch").click();
  await expect(page.getByText("Buch · 4 Seiten")).toBeVisible();
});

test("starts completely offline after the first visit (airplane mode)", async ({ page, context }) => {
  await openApp(page);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  // wait until the service worker controls the page and has cached the app shell
  await page.waitForFunction(() => !!navigator.serviceWorker.controller || document.readyState === "complete");
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Übe-Hub" })).toBeVisible();
  await nav(page, "Übungen").click();
  await expect(page.locator(".tile").first()).toBeVisible();
  await nav(page, "Einstellungen").click();
  await expect(page.getByText("Version")).toBeVisible();
});
