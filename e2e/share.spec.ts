import { expect, test, type Page } from "@playwright/test";
import { makeTestPdf } from "../tests/fixtures/pdf";

const nav = (page: Page, name: string) => page.getByRole("navigation", { name: "Hauptnavigation" }).getByRole("link", { name });

/** Counts the black bars at the top of every stored page image, in page order of the (single) source. */
async function barsPerPage(page: Page): Promise<(number | null)[]> {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((r) => { const q = indexedDB.open("uebe-hub"); q.onsuccess = () => r(q.result); });
    const all = <T,>(s: string) => new Promise<T[]>((res) => { const q = db.transaction(s).objectStore(s).getAll(); q.onsuccess = () => res(q.result as T[]); });
    const pages = (await all<{ index: number; blobId: string; sourceId: string }>("pages")).sort((a, b) => a.index - b.index);
    const images = new Map((await all<{ id: string; blob: Blob }>("pageImages")).map((i) => [i.id, i.blob]));
    const out: (number | null)[] = [];
    for (const p of pages) {
      const blob = images.get(p.blobId);
      if (!blob) { out.push(null); continue; }
      const bmp = await createImageBitmap(blob);
      const c = document.createElement("canvas"); c.width = 400; c.height = 560;
      const ctx = c.getContext("2d")!; ctx.drawImage(bmp, 0, 0, 400, 560);
      let runs = 0, inBar = false;
      for (let y = 0; y < 560 * 0.3; y++) {
        const dark = ctx.getImageData(Math.round(400 * 0.4), y, 1, 1).data[0] < 100;
        if (dark && !inBar) runs++;
        inBar = dark;
      }
      out.push(runs);
    }
    db.close();
    return out;
  });
}

test("share file: structure without music, placeholders, then fill with offset restores the right pages and crops", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Übe-Hub" })).toBeVisible();

  // a protected book: 4 pages with 1, 2, 3, 4 bars
  await nav(page, "Quellen").click();
  await page.getByRole("button", { name: "+ Noten importieren" }).click();
  await page.getByLabel("Titel").fill("Geschütztes Heft");
  await page.locator('input[type="file"]').setInputFiles({ name: "heft.pdf", mimeType: "application/pdf", buffer: Buffer.from(makeTestPdf(4, { bars: [1, 2, 3, 4] })) });
  await page.getByRole("button", { name: "Importieren", exact: true }).click();
  await expect(page.getByText("4 Seiten importiert")).toBeVisible();
  await page.getByRole("button", { name: "Schließen" }).click();
  expect(await barsPerPage(page)).toEqual([1, 2, 3, 4]);

  // an exercise on page 3 with a crop (top 30 %)
  const crop = { x: 0, y: 0, w: 1, h: 0.3 };
  await page.evaluate(async (crop) => {
    const db = await new Promise<IDBDatabase>((r) => { const q = indexedDB.open("uebe-hub"); q.onsuccess = () => r(q.result); });
    const all = <T,>(s: string) => new Promise<T[]>((res) => { const q = db.transaction(s).objectStore(s).getAll(); q.onsuccess = () => res(q.result as T[]); });
    const page3 = (await all<{ id: string; index: number }>("pages")).find((p) => p.index === 2)!;
    const cat = (await all<{ id: string }>("categories"))[0];
    const tx = db.transaction("exercises", "readwrite");
    tx.objectStore("exercises").add({ id: "ex-1", createdAt: "x", updatedAt: "x", title: "Studie auf Seite 3", categoryIds: [cat.id], pageRefs: [{ pageId: page3.id, crop }], difficulty: 3, durationMin: 5, tags: [], favorite: false, active: true, practiceCount: 0 });
    await new Promise<void>((r) => (tx.oncomplete = () => r()));
    db.close();
  }, crop);

  // share export: the protected source is not marked shareable, so it can only go as structure
  await nav(page, "Einstellungen").click();
  await page.getByRole("button", { name: "Teilen-Datei vorbereiten …" }).click();
  await expect(page.getByText("Nicht freigegeben").first()).toBeVisible();
  await expect(page.getByText(/0 Quellen mit Noten \(0 Seiten\)/)).toBeVisible();
  await page.getByRole("button", { name: "Teilen-Datei erstellen" }).click();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Herunterladen" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^uebe-hub-teilen-\d{4}-\d{2}-\d{2}\.zip$/);
  const file = await download.path();

  // the recipient: empty app, imports the file
  await page.getByRole("button", { name: "Daten zurücksetzen …" }).click();
  await page.getByRole("button", { name: "Ja, weiter" }).click();
  await page.getByRole("button", { name: "Endgültig löschen" }).click();
  await page.locator('.filebtn input[type="file"]').setInputFiles(file);
  await expect(page.getByText(/enthält bei 1 Quelle keine Noten \(4 Seiten\)/)).toBeVisible();
  await expect(page.getByText(/Die Übungen sind angelegt/)).toBeVisible();
  await page.getByRole("button", { name: "Ersetzen und importieren" }).click();
  await expect(page.getByText(/Backup eingespielt/)).toBeVisible();

  // placeholders are shown, nothing crashes
  await nav(page, "Quellen").click();
  await expect(page.getByText("0 / 4 Seiten vorhanden")).toBeVisible();
  await nav(page, "Übungen").click();
  await page.getByText("Studie auf Seite 3").click();
  await expect(page.getByText("Noten fehlen")).toBeVisible();
  await expect(page.getByText(/Geschütztes Heft, Seite 3/)).toBeVisible();
  expect(await barsPerPage(page)).toEqual([null, null, null, null]);

  // fill: the own edition has an extra cover page (9 bars), so the offset is 1
  await nav(page, "Quellen").click();
  await page.getByText("Geschütztes Heft").click();
  await page.getByRole("button", { name: /Fehlende Seiten auffüllen \(4\)/ }).click();
  await page.locator('.dialog input[type="file"]').setInputFiles({ name: "eigene-ausgabe.pdf", mimeType: "application/pdf", buffer: Buffer.from(makeTestPdf(5, { bars: [9, 1, 2, 3, 4] })) });
  await expect(page.getByText(/5 Seiten in der Datei/)).toBeVisible();
  await page.getByRole("button", { name: "Versatz erhöhen" }).click();
  await expect(page.getByText(/4 von 4 fehlenden Seiten werden zugeordnet/)).toBeVisible();
  await page.getByRole("button", { name: "4 Seiten auffüllen" }).click();
  await expect(page.getByText("4 Seiten aufgefüllt.")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Fertig" }).click();

  // the right pages landed on the right places, ids and crop are unchanged
  expect(await barsPerPage(page)).toEqual([1, 2, 3, 4]);
  await nav(page, "Quellen").click();
  await expect(page.getByText("4 Seiten", { exact: false }).first()).toBeVisible();
  const ref = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((r) => { const q = indexedDB.open("uebe-hub"); q.onsuccess = () => r(q.result); });
    const ex = await new Promise<{ pageRefs: { pageId: string; crop?: unknown }[] }>((res) => { const q = db.transaction("exercises").objectStore("exercises").get("ex-1"); q.onsuccess = () => res(q.result); });
    db.close();
    return ex.pageRefs[0].crop;
  });
  expect(ref).toEqual(crop);
  await nav(page, "Übungen").click();
  await page.getByText("Studie auf Seite 3").click();
  await expect(page.getByText("Noten fehlen")).toHaveCount(0);
  await expect(page.locator(".viewer img")).toBeVisible();
});
