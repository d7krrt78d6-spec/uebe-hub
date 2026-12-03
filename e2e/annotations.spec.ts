import { expect, test, type Page } from "@playwright/test";
import { makeTestPdf } from "../tests/fixtures/pdf";

const nav = (page: Page, name: string) => page.getByRole("navigation", { name: "Hauptnavigation" }).getByRole("link", { name });

type Ann = { id: string; pageId: string; layer: number; kind: string; points?: number[][]; text?: string };

async function annotations(page: Page): Promise<Ann[]> {
  await page.waitForTimeout(700); // autosave is debounced
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((r) => { const q = indexedDB.open("uebe-hub"); q.onsuccess = () => r(q.result); });
    const all = await new Promise<Ann[]>((res) => { const q = db.transaction("annotations").objectStore("annotations").getAll(); q.onsuccess = () => res(q.result as Ann[]); });
    db.close();
    return all;
  });
}

/** Drags the mouse across the visible sheet, from (x0,y0) to (x1,y1) given as fractions of the sheet. */
async function drag(page: Page, x0: number, y0: number, x1: number, y1: number) {
  const box = (await page.locator(".sheet").boundingBox())!;
  const at = (fx: number, fy: number) => [box.x + box.width * fx, box.y + box.height * fy] as const;
  await page.mouse.move(...at(x0, y0));
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(...at(x0 + ((x1 - x0) * i) / 10, y0 + ((y1 - y0) * i) / 10));
  await page.mouse.up();
}

test("pencil annotations: edit mode only, layers, eraser on the active layer, undo, visibility, text, exercise crop", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Übe-Hub" })).toBeVisible();

  await nav(page, "Quellen").click();
  await page.getByRole("button", { name: "+ Noten importieren" }).click();
  await page.getByLabel("Titel").fill("Markierbuch");
  await page.locator('input[type="file"]').setInputFiles({ name: "b.pdf", mimeType: "application/pdf", buffer: Buffer.from(makeTestPdf(2, { bars: [1, 2] })) });
  await page.getByRole("button", { name: "Importieren", exact: true }).click();
  await expect(page.getByText("2 Seiten importiert")).toBeVisible();
  await page.getByRole("button", { name: "Seiten ansehen und bearbeiten" }).click();
  await page.getByRole("button", { name: "Durchblättern" }).click();
  await expect(page.locator(".sheet img")).toBeVisible();

  // outside the edit mode nothing is drawn
  await drag(page, 0.2, 0.3, 0.7, 0.4);
  expect(await annotations(page)).toHaveLength(0);
  await expect(page.locator(".marks path")).toHaveCount(0);

  // edit mode: the (mouse) pencil draws on the active layer
  await page.getByRole("button", { name: "Markieren" }).click();
  await expect(page.getByRole("toolbar", { name: "Markieren" })).toBeVisible();
  await drag(page, 0.2, 0.3, 0.7, 0.35);
  let all = await annotations(page);
  expect(all).toHaveLength(1);
  expect(all[0]).toMatchObject({ layer: 0, kind: "stroke" });
  expect(all[0].points!.length).toBeGreaterThan(3);
  for (const [x, y] of all[0].points!) { expect(x).toBeGreaterThan(0); expect(x).toBeLessThan(1); expect(y).toBeGreaterThan(0); expect(y).toBeLessThan(1); }

  // a second layer, and the highlighter
  await page.getByRole("button", { name: "Orchester" }).first().click();
  await drag(page, 0.2, 0.5, 0.7, 0.55);
  await page.getByRole("button", { name: "Textmarker" }).click();
  await drag(page, 0.2, 0.62, 0.7, 0.66);
  all = await annotations(page);
  expect(all.map((a) => [a.layer, a.kind]).sort()).toEqual([[0, "stroke"], [1, "highlight"], [1, "stroke"]]);

  // the eraser only works on the active layer
  await page.getByRole("button", { name: "Radierer" }).click();
  await page.getByRole("button", { name: "Übe-Notizen" }).first().click(); // layer 0 active, the stroke at y=.5 is on layer 1
  await drag(page, 0.3, 0.51, 0.5, 0.53); // right along the layer-1 stroke
  expect((await annotations(page)).filter((a) => a.layer === 1)).toHaveLength(2);
  await page.getByRole("button", { name: "Orchester" }).first().click();
  await drag(page, 0.3, 0.51, 0.5, 0.53);
  expect((await annotations(page)).map((a) => [a.layer, a.kind]).sort()).toEqual([[0, "stroke"], [1, "highlight"]]);

  // undo brings the stroke back, redo removes it again
  await page.getByRole("button", { name: "Rückgängig" }).click();
  expect(await annotations(page)).toHaveLength(3);
  await page.getByRole("button", { name: "Wiederholen" }).click();
  expect(await annotations(page)).toHaveLength(2);

  // layer visibility: hiding layer 0 removes its stroke from the page
  const strokesShown = () => page.locator(".marks path:not([style*='multiply'])").count();
  await expect.poll(strokesShown).toBe(1);
  await page.getByRole("button", { name: /Ebene Übe-Notizen ausblenden/ }).click();
  await expect.poll(strokesShown).toBe(0);
  await page.getByRole("button", { name: /Ebene Übe-Notizen einblenden/ }).click();
  await expect.poll(strokesShown).toBe(1);

  // a text note
  await page.getByRole("button", { name: "Text", exact: true }).click();
  const box = (await page.locator(".sheet").boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.8);
  await page.getByLabel("Text der Notiz").fill("Atmen!");
  await page.getByRole("button", { name: "OK", exact: true }).click();
  expect((await annotations(page)).find((a) => a.kind === "text")?.text).toBe("Atmen!");
  await expect(page.locator(".marks text")).toContainText("Atmen!");

  // leave the edit mode: undo is gone, marks stay; and the finger/mouse no longer draws
  await page.getByRole("button", { name: "Fertig", exact: true }).click();
  await expect(page.getByRole("toolbar", { name: "Markieren" })).toHaveCount(0);
  const before = (await annotations(page)).length;
  await drag(page, 0.2, 0.2, 0.4, 0.25);
  expect(await annotations(page)).toHaveLength(before);
  await expect(page.locator(".marks text")).toContainText("Atmen!");

  // marks survive a reload and show in the thumbnail grid
  await page.keyboard.press("Escape");
  await page.reload();
  await nav(page, "Quellen").click();
  await page.getByText("Markierbuch").click();
  await expect(page.locator(".pen").first()).toBeVisible();

  // an exercise showing a crop of the page shows only the marks inside the crop
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((r) => { const q = indexedDB.open("uebe-hub"); q.onsuccess = () => r(q.result); });
    const all = <T,>(s: string) => new Promise<T[]>((res) => { const q = db.transaction(s).objectStore(s).getAll(); q.onsuccess = () => res(q.result as T[]); });
    const pages = (await all<{ id: string; index: number }>("pages")).sort((a, b) => a.index - b.index);
    const cat = (await all<{ id: string }>("categories"))[0];
    const tx = db.transaction("exercises", "readwrite");
    tx.objectStore("exercises").add({ id: "ex-a", createdAt: "x", updatedAt: "x", title: "Mit Ausschnitt", categoryIds: [cat.id], pageRefs: [{ pageId: pages[0].id, crop: { x: 0, y: 0.25, w: 1, h: 0.2 } }], difficulty: 3, durationMin: 5, tags: [], favorite: false, active: true, practiceCount: 0 });
    await new Promise<void>((r) => (tx.oncomplete = () => r()));
    db.close();
  });
  await page.reload();
  await nav(page, "Übungen").click();
  await page.getByText("Mit Ausschnitt").click();
  await expect(page.locator(".sheet img")).toBeVisible();
  // crop y .25-.45: the layer-0 stroke (y .3-.35) lies inside the window, the highlight (y .62-.66) and the text (y .8) lie outside
  // (outside marks are in the DOM but clipped by the sheet, exactly like the rest of the page image)
  await expect.poll(() => page.locator(".marks path").count()).toBe(2);
  const sheet = (await page.locator(".sheet").boundingBox())!;
  const inside = (b: { x: number; y: number; width: number; height: number }) => b.y + b.height > sheet.y && b.y < sheet.y + sheet.height;
  const stroke = (await page.locator(".marks path:not([style*='multiply'])").boundingBox())!;
  const highlight = (await page.locator(".marks path[style*='multiply']").boundingBox())!;
  expect(inside(stroke)).toBe(true);
  expect(inside(highlight)).toBe(false);
  expect(inside((await page.locator(".marks text").boundingBox())!)).toBe(false);
});
