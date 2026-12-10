import { expect, test, type Page } from "@playwright/test";

const nav = (page: Page, name: string) => page.getByRole("navigation", { name: "Hauptnavigation" }).getByRole("link", { name });

const LIST = `1. Haydn: Trompetenkonzert Es-Dur, 1. Satz (Pflichtstück)
2. Strauss Heldenleben 4 T. vor 59 bis 6 T. nach 74 (2. Trp in Es)
3. Mahler 5. Sinfonie, 1. Satz, Beginn bis Ziffer 3 (1. Trp in B)
4. Ravel Bolero Ziffer 4-6 (Piccolo-Trompete in D)`;

test("audition: create, paste the invitation list with preview, shared excerpt, reload", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Übe-Hub" })).toBeVisible();
  await nav(page, "Probespiele").click();
  await expect(page.getByText("Noch kein Probespiel geplant.")).toBeVisible();

  await page.getByRole("button", { name: "+ Probespiel" }).click();
  await page.getByLabel("Orchester").fill("Staatskapelle X");
  await page.getByLabel("Position").fill("2. Trompete");
  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByRole("heading", { name: /Staatskapelle X/ })).toBeVisible();
  await expect(page.getByText(/noch \d+ Tage/).first()).toBeVisible();

  // paste: nothing is created before the preview is confirmed
  await page.getByRole("button", { name: "Liste einfügen …" }).click();
  await page.getByLabel("Stellenliste").fill(LIST);
  await page.getByRole("button", { name: "Analysieren" }).click();
  await expect(page.locator(".dialog").getByLabel("Komponist", { exact: true })).toHaveCount(4);
  await expect(page.locator(".dialog").getByLabel("Komponist", { exact: true }).nth(1)).toHaveValue("Strauss");
  await expect(page.locator(".dialog").getByLabel("Instrument", { exact: true }).nth(1)).toHaveValue("Es");
  await expect(page.locator(".dialog").getByLabel("Stimme", { exact: true }).nth(2)).toHaveValue("1. Trp");
  await expect(page.getByText("4 von 4 Zeilen werden übernommen, 4 davon als neue Übung")).toBeVisible();
  const before = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((r) => { const q = indexedDB.open("uebe-hub"); q.onsuccess = () => r(q.result); });
    const n = await new Promise<number>((res) => { const q = db.transaction("exercises").objectStore("exercises").count(); q.onsuccess = () => res(q.result); });
    db.close();
    return n;
  });
  expect(before).toBe(0);

  // correct one line and leave one out
  await page.locator(".dialog").getByLabel("Abschnitt", { exact: true }).nth(3).fill("Ziffer 4 bis 6");
  await page.getByLabel("Zeile 4 übernehmen").uncheck();
  await page.getByRole("button", { name: "Übernehmen" }).click();
  await expect(page.getByRole("heading", { name: "Programm (3)" })).toBeVisible();
  await expect(page.getByText("Noten fehlen")).toHaveCount(3);
  await expect(page.getByText("Pflichtstück · ").first()).toBeVisible();

  // a second audition reuses the same excerpt: one exercise only
  await nav(page, "Probespiele").click();
  await page.getByRole("button", { name: "+ Probespiel" }).click();
  await page.getByLabel("Orchester").fill("Rundfunkorchester Y");
  await page.getByRole("button", { name: "Anlegen" }).click();
  await page.getByRole("button", { name: "+ Stelle aus der Datenbank" }).click();
  await page.getByLabel("Suchen").fill("heldenleben");
  await page.getByRole("button", { name: /Heldenleben/ }).click();
  await expect(page.getByRole("heading", { name: "Programm (1)" })).toBeVisible();

  // pasting the Heldenleben line again recognises the existing exercise
  await page.getByRole("button", { name: "Liste einfügen …" }).click();
  await page.getByLabel("Stellenliste").fill("Strauss Heldenleben 4 T. vor 59 bis 6 T. nach 74 (2. Trp in Es)\nWagner Lohengrin Vorspiel");
  await page.getByRole("button", { name: "Analysieren" }).click();
  await expect(page.getByLabel("Zuordnung").nth(0)).toHaveValue(/^(?!new$).+/); // an existing exercise is pre-selected
  await expect(page.getByLabel("Zuordnung").nth(1)).toHaveValue("new");
  await page.getByRole("button", { name: "Abbrechen" }).click();

  const counts = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((r) => { const q = indexedDB.open("uebe-hub"); q.onsuccess = () => r(q.result); });
    const all = <T,>(s: string) => new Promise<T[]>((res) => { const q = db.transaction(s).objectStore(s).getAll(); q.onsuccess = () => res(q.result as T[]); });
    const ex = await all<{ title: string }>("exercises");
    const au = await all<{ items: { exerciseId: string }[] }>("auditions");
    db.close();
    return { exercises: ex.length, audItems: au.map((a) => a.items.length).sort() };
  });
  expect(counts).toEqual({ exercises: 3, audItems: [1, 3] });

  // survives a reload, and the list shows both with the active one marked
  await page.reload();
  await nav(page, "Probespiele").click();
  await expect(page.getByText("Staatskapelle X")).toBeVisible();
  await expect(page.getByText("Rundfunkorchester Y")).toBeVisible();
  await expect(page.getByText("aktiv")).toHaveCount(1);
});
