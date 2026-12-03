import { expect, test as base, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { MANIFEST_FILE, PART_FILE } from "../src/backup/format";
import { readZip } from "../src/backup/zip";

/**
 * WebKit's default (ephemeral, private-mode-like) test context cannot store Blobs in IndexedDB at all
 * ("Error preparing Blob/File data"), which the app needs. A persistent profile behaves like Safari on the iPad.
 */
const test = base.extend({
  context: async ({ playwright, browserName, baseURL, viewport, acceptDownloads, userAgent }, use, testInfo) => {
    const context = await playwright[browserName].launchPersistentContext(testInfo.outputPath("profile"), {
      baseURL, viewport, acceptDownloads, userAgent,
    });
    await use(context);
    await context.close();
  },
  page: async ({ context }, use) => {
    await use(context.pages()[0] ?? (await context.newPage()));
  },
});

const PART_LIMIT_MB = Number(process.env.BACKUP_TEST_PART_MB ?? 0); // 0 = app default (100 MB)
const partCountFromEnv = () => (PAGES >= 400 || PART_LIMIT_MB > 0 ? 4 : 1);
const idbSize = (testInfoDir: string) => {
  try { return execFileSync("du", ["-sk", `${testInfoDir}/profile/IndexedDB`]).toString().split("\t")[0] + " KB"; } catch { return "?"; }
};

const PAGES = Number(process.env.BACKUP_TEST_PAGES ?? 800);
const PAGE_BYTES = 500 * 1024;

async function openSettings(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Übe-Hub" })).toBeVisible();
  await page.getByRole("navigation", { name: "Hauptnavigation" }).getByRole("link", { name: "Einstellungen" }).click();
  await expect(page.getByRole("heading", { name: "Backup" })).toBeVisible();
}

/** Writes PAGES synthetic sheet "images" (~500 KB, JPEG signature + random bytes) straight into IndexedDB. */
async function fillDatabase(page: Page, pages: number): Promise<[string, number, string, string][]> {
  return page.evaluate(async ({ pages, bytes }) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const q = indexedDB.open("uebe-hub");
      q.onsuccess = () => resolve(q.result);
      q.onerror = () => reject(q.error);
    });
    const done = (tx: IDBTransaction) => new Promise<void>((res, rej) => { tx.oncomplete = () => res(); tx.onerror = (ev) => { const er = (ev.target as IDBRequest).error; rej(new Error(`tx error: ${er?.name} ${er?.message}`)); }; tx.onabort = () => rej(new Error(`tx abort: ${tx.error?.name} ${tx.error?.message}`)); });
    const now = new Date().toISOString();
    const rnd = () => crypto.randomUUID();
    const sourceId = rnd();
    const tx0 = db.transaction("sources", "readwrite");
    tx0.objectStore("sources").add({ id: sourceId, createdAt: now, updatedAt: now, title: "Großes Testbuch", kind: "book", pageCount: pages });
    await done(tx0);

    const samples: [string, number, string, string][] = [];
    const hex = (u: Uint8Array) => Array.from(u, (b) => b.toString(16).padStart(2, "0")).join("");
    for (let start = 0; start < pages; start += 20) {
      const tx = db.transaction(["pages", "pageImages"], "readwrite");
      for (let i = start; i < Math.min(start + 20, pages); i++) {
        const data = new Uint8Array(bytes + (i % 7) * 1000);
        for (let o = 0; o < data.length; o += 65536) crypto.getRandomValues(data.subarray(o, Math.min(o + 65536, data.length)));
        data.set([0xff, 0xd8, 0xff], 0); // JPEG signature
        const id = rnd(), blobId = rnd();
        tx.objectStore("pageImages").add({ id: blobId, blob: new Blob([data], { type: "image/jpeg" }), mime: "image/jpeg" });
        tx.objectStore("pages").add({ id, createdAt: now, updatedAt: now, sourceId, index: i, label: String(i + 1), blobId, width: 1000, height: 1400 });
        samples.push([id, data.length, hex(data.subarray(0, 32)), hex(data.subarray(data.length - 32))]);
      }
      await done(tx);
    }
    db.close();
    return samples;
  }, { pages, bytes: PAGE_BYTES });
}

/** Size plus first/last 32 bytes of every stored image, to compare before and after the roundtrip. */
async function sampleImages(page: Page): Promise<[string, number, string, string][]> {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => { const q = indexedDB.open("uebe-hub"); q.onsuccess = () => resolve(q.result); });
    const all = <T,>(store: string) => new Promise<T[]>((res) => { const q = db.transaction(store).objectStore(store).getAll(); q.onsuccess = () => res(q.result as T[]); });
    const pages = await all<{ id: string; blobId: string }>("pages");
    const images = new Map((await all<{ id: string; blob: Blob }>("pageImages")).map((i) => [i.id, i.blob]));
    const hex = (u: Uint8Array) => Array.from(u, (b) => b.toString(16).padStart(2, "0")).join("");
    const out: [string, number, string, string][] = [];
    for (const p of pages) {
      const blob = images.get(p.blobId)!;
      const head = new Uint8Array(await blob.slice(0, 32).arrayBuffer());
      const tail = new Uint8Array(await blob.slice(blob.size - 32).arrayBuffer());
      out.push([p.id, blob.size, hex(head), hex(tail)]);
    }
    db.close();
    return out.sort((a, b) => a[0].localeCompare(b[0]));
  });
}

test.describe("backup in parts (WebKit)", () => {
  test("share sends the file only: no text, no title (iOS would add a text file)", async ({ page }) => {
    await page.addInitScript(() => {
      (navigator as unknown as { canShare: () => boolean }).canShare = () => true;
      (navigator as unknown as { share: (d: unknown) => Promise<void> }).share = async (d) => { (window as unknown as { __shared: unknown }).__shared = d; };
    });
    await openSettings(page);
    await page.getByRole("button", { name: "Backup erstellen" }).click();
    await page.getByRole("button", { name: "Teilen / In Dateien sichern" }).click();
    await expect(page.getByText("Backup gesichert.")).toBeVisible();
    const shared = await page.evaluate(() => {
      const d = (window as unknown as { __shared: { files: File[] } }).__shared;
      return { keys: Object.keys(d), count: d.files.length, name: d.files[0].name, size: d.files[0].size, type: d.files[0].type };
    });
    expect(shared.keys).toEqual(["files"]);
    expect(shared.count).toBe(1);
    expect(shared.size).toBeGreaterThan(0);
    expect(shared.name).toMatch(/^uebe-hub-backup-\d{4}-\d{2}-\d{2}\.zip$/);
    expect(shared.type).toBe("application/zip");
  });

  test(`${PAGES} pages x ~500 KB: several valid parts, missing part rejected, full roundtrip identical`, async ({ page }, testInfo) => {
    const log = (m: string) => console.log(`[idb ${idbSize(testInfo.outputDir)}] ${m}`);
    test.setTimeout(20 * 60_000);
    if (PART_LIMIT_MB > 0) await page.addInitScript((mb) => localStorage.setItem("uebe-hub.partLimitBytes", String(mb * 1024 * 1024)), PART_LIMIT_MB);
    await openSettings(page);
    const expected = (await fillDatabase(page, PAGES)).sort((a, b) => a[0].localeCompare(b[0]));
    expect(expected).toHaveLength(PAGES);
    log("filled");
    await page.reload();
    await expect(page.getByRole("heading", { name: "Backup" })).toBeVisible();

    // data check sees every page
    await page.getByRole("button", { name: "Daten prüfen" }).click();
    await expect(page.getByText(`${PAGES} von ${PAGES} Seiten lesbar.`)).toBeVisible({ timeout: 120_000 });

    log("checked");
    // export: every part is delivered one after another
    await page.getByRole("button", { name: "Backup erstellen" }).click();
    const files: string[] = [];
    for (let guard = 0; guard < 50; guard++) {
      const ready = page.getByText(/bereit, jetzt sichern/);
      const finished = page.getByText(/Backup gesichert|Alle \d+ Teile gesichert/);
      await expect(ready.or(finished)).toBeVisible({ timeout: 300_000 });
      if (await finished.isVisible()) break;
      const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Herunterladen" }).click()]);
      expect(download.suggestedFilename()).toMatch(partCountFromEnv() > 1 ? /-teil-\d+-von-\d+\.zip$/ : /\.zip$/);
      files.push((await download.path())!);
    }
    log("exported");
    const partCount = files.length;
    if (PAGES >= 400) expect(partCount).toBeGreaterThanOrEqual(4); // ~400 MB at 100 MB per part

    // every file is non-empty, a valid ZIP (checked by our reader and by the system unzip) and complete
    const seenPages = new Set<string>();
    let backupId = "";
    for (const f of files) {
      const buf = readFileSync(f);
      expect(buf.length).toBeGreaterThan(0);
      expect(buf.length).toBeLessThan(160 * 1024 * 1024);
      const zip = await readZip(new Blob([buf]));
      const info = JSON.parse(await zip.readText(PART_FILE));
      expect(info.partCount).toBe(partCount);
      backupId ||= info.backupId;
      expect(info.backupId).toBe(backupId);
      for (const n of zip.names().filter((x) => x.startsWith("pages/"))) {
        expect(seenPages.has(n)).toBe(false);
        seenPages.add(n);
      }
      if (info.part === 1) expect(JSON.parse(await zip.readText(MANIFEST_FILE)).partCount).toBe(partCount);
      try { execFileSync("unzip", ["-tq", f], { stdio: "pipe" }); } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw new Error(`unzip rejected ${f}: ${String(e)}`);
      }
    }
    expect(seenPages.size).toBe(PAGES);

    // a missing part is rejected before anything is changed
    const input = page.locator('.filebtn input[type="file"]');
    await input.setInputFiles(files.filter((_, i) => i !== 1));
    await expect(page.getByText(/Teil \d+ fehlt/)).toBeVisible({ timeout: 60_000 });
    expect(await sampleImages(page)).toEqual(expected); // existing data untouched

    // reset everything, then import all parts
    await page.getByRole("button", { name: "Daten zurücksetzen …" }).click();
    await page.getByRole("button", { name: "Ja, weiter" }).click();
    await page.getByRole("button", { name: "Endgültig löschen" }).click();
    await expect.poll(async () => (await sampleImages(page)).length).toBe(0);

    await input.setInputFiles(files);
    await expect(page.getByText(new RegExp(`${partCount} Teile, alle vorhanden`))).toBeVisible({ timeout: 120_000 });
    await page.getByRole("button", { name: "Ersetzen und importieren" }).click();
    await expect(page.getByText(new RegExp(`Backup eingespielt: \\d+ Quellen, ${PAGES} Seiten`))).toBeVisible({ timeout: 15 * 60_000 });
    expect(await sampleImages(page)).toEqual(expected); // identical images (size, head, tail)

    // regression: WebKit writes the whole backing file when a Blob *slice* of a file is stored in IndexedDB
    // (tens of GB for a large backup). The import must copy the bytes into fresh Blobs.
    await page.waitForTimeout(1500);
    const kb = Number(idbSize(testInfo.outputDir).replace(" KB", ""));
    expect(kb * 1024).toBeLessThan(PAGES * PAGE_BYTES * 3);
  });
});
