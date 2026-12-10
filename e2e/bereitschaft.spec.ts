import { expect, test, type Page } from "@playwright/test";

const nav = (page: Page, name: string) => page.getByRole("navigation", { name: "Hauptnavigation" }).getByRole("link", { name });

const LIST = `Strauss Heldenleben 4 T. vor 59 bis 6 T. nach 74 (2. Trp)
Mahler 5. Sinfonie, 1. Satz, Beginn bis Ziffer 3 (1. Trp)
Ravel Bolero Ziffer 4-6 (Piccolo-Trompete in D)
Haydn Trompetenkonzert, 1. Satz`;

async function readiness(page: Page): Promise<Record<string, string | undefined>> {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((r) => { const q = indexedDB.open("uebe-hub"); q.onsuccess = () => r(q.result); });
    const all = await new Promise<{ title: string; readiness?: string }[]>((res) => { const q = db.transaction("exercises").objectStore("exercises").getAll(); q.onsuccess = () => res(q.result); });
    db.close();
    return Object.fromEntries(all.map((e) => [e.title.split(",")[0].split(" (")[0], e.readiness]));
  });
}

test("readiness: overview with progress, traffic light, warnings, sorting, start page card and practice mode", async ({ page }) => {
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
  await expect(page.getByRole("heading", { name: "Programm (4)" })).toBeVisible();

  // overview: nothing ready yet, all four pieces are new, have no music and were never played
  const overview = page.getByRole("region", { name: "Bereitschaft" });
  await expect(overview).toContainText("0 von 4 probespielreif");
  await expect(overview).toContainText("4 Stellen ohne Noten");
  await expect(overview).toContainText("4 Stellen seit mehr als 7 Tagen nicht gespielt");
  await expect(overview).not.toContainText("noch „Neu“"); // 28 days left: still plenty of time

  // closer to the date the "still new" warning appears
  await page.getByText("Angaben bearbeiten").click();
  const soon = new Date(Date.now() + 10 * 86_400_000);
  await page.getByLabel("Datum", { exact: true }).fill(`${soon.getFullYear()}-${String(soon.getMonth() + 1).padStart(2, "0")}-${String(soon.getDate()).padStart(2, "0")}`);
  await page.getByLabel("Datum", { exact: true }).blur();
  await expect(overview).toContainText("bei weniger als 14 Tagen Restzeit noch „Neu“");
  await page.getByText("Angaben bearbeiten").click();

  // set levels: one ready, one shaky, one solid
  const row = (n: number) => page.locator(".items > li").nth(n);
  await row(0).getByRole("button", { name: "Probespielreif", exact: true }).click();
  await row(1).getByRole("button", { name: "Unsicher", exact: true }).click();
  await row(2).getByRole("button", { name: "Sicher", exact: true }).click();
  await expect(overview).toContainText("1 von 4 probespielreif");
  expect(await readiness(page)).toMatchObject({ "Strauss: Heldenleben": "ready", "Mahler: 5. Sinfonie": "shaky", "Ravel: Bolero": "solid" });

  // sorting: weakest first puts the untouched ("new") Haydn piece on top
  await page.getByLabel("Sortierung").selectOption("level");
  await expect(page.locator(".items > li").first()).toContainText("Haydn");
  await expect(page.locator(".items > li").last()).toContainText("Heldenleben");
  await expect(page.locator(".items > li").first().getByRole("button", { name: "Nach oben" })).toHaveCount(0); // reordering only in invitation order
  await page.getByLabel("Sortierung").selectOption("order");

  // the start page shows countdown and progress
  await nav(page, "Start").click();
  await expect(page.locator(".aud")).toContainText("Staatskapelle X");
  await expect(page.locator(".aud")).toContainText("1 von 4 probespielreif");
  await expect(page.locator(".aud")).toContainText("noch 10 Tage");

  // practice: the level can be set with "Fertig", prefilled with the old level
  await nav(page, "Probespiele").click();
  await page.getByText("Staatskapelle X").click();
  await page.locator(".items > li").nth(2).getByRole("button", { name: "Jetzt üben" }).click();
  const group = page.getByRole("group", { name: "Probespiel-Stand" });
  await expect(group.getByRole("button", { name: "Sicher", exact: true })).toHaveAttribute("aria-pressed", "true"); // prefilled
  await group.getByRole("button", { name: "Probespielreif", exact: true }).click();
  await page.getByRole("button", { name: "Fertig & Ende" }).click();
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect.poll(async () => (await readiness(page))["Ravel: Bolero"]).toBe("ready");
  await nav(page, "Probespiele").click();
  await page.getByText("Staatskapelle X").click();
  await expect(page.getByRole("region", { name: "Bereitschaft" })).toContainText("2 von 4 probespielreif");

  // set on the exercise page as well, and clear a wrongly set level via a different one
  await page.locator(".items > li").nth(1).getByRole("link").first().click();
  await page.getByRole("group", { name: "Probespiel-Stand" }).getByRole("button", { name: "Sicher", exact: true }).click();
  await expect.poll(async () => (await readiness(page))["Mahler: 5. Sinfonie"]).toBe("solid");
});
