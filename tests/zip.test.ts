import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { ZipBuilder, crc32, readZip, storedZipSize } from "../src/backup/zip";

const bytes = (n: number, seed: number) => Uint8Array.from({ length: n }, (_, i) => (i * 7 + seed) & 255);

describe("zip writer and reader", () => {
  it("crc32 matches the standard test vector", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });

  it("writes a valid archive that JSZip and our reader both read back identically", async () => {
    const zb = new ZipBuilder();
    const a = bytes(5000, 1), b = bytes(123, 2);
    await zb.add("data.json", new TextEncoder().encode('{"ä":"ö"}'));
    await zb.add("pages/a.jpg", new Blob([a]));
    await zb.add("pages/ü.jpg", b);
    const blob = zb.finish();
    expect(blob.size).toBe(zb.expectedSize);
    expect(blob.size).toBe(storedZipSize([{ name: "data.json", size: 9 + 2 }, { name: "pages/a.jpg", size: 5000 }, { name: "pages/ü.jpg", size: 123 }]));

    const ours = await readZip(blob);
    expect(ours.names().sort()).toEqual(["data.json", "pages/a.jpg", "pages/ü.jpg"]);
    expect(await ours.readText("data.json")).toBe('{"ä":"ö"}');
    expect([...(await ours.readBytes("pages/a.jpg"))]).toEqual([...a]);
    expect(ours.entries.get("pages/ü.jpg")!.crc).toBe(crc32(b));

    // an independent implementation must agree (also checks the CRCs)
    const js = await JSZip.loadAsync(blob, { checkCRC32: true });
    expect(Object.keys(js.files).sort()).toEqual(["data.json", "pages/a.jpg", "pages/ü.jpg"]);
    expect([...(await js.file("pages/a.jpg")!.async("uint8array"))]).toEqual([...a]);
    expect(await js.file("data.json")!.async("string")).toBe('{"ä":"ö"}');
  });

  it("reads archives written by JSZip (older backups), with deflated and streamed entries", async () => {
    const z = new JSZip();
    z.file("data.json", JSON.stringify({ text: "x".repeat(5000) }), { compression: "DEFLATE" });
    z.file("pages/p.jpg", new Blob([bytes(3000, 9)]), { compression: "STORE" });
    const blob = await z.generateAsync({ type: "blob", streamFiles: true });
    const r = await readZip(blob);
    expect(JSON.parse(await r.readText("data.json")).text).toHaveLength(5000);
    expect([...(await r.readBytes("pages/p.jpg"))]).toEqual([...bytes(3000, 9)]);
  });

  it("rejects empty, truncated and foreign files with readable errors", async () => {
    await expect(readZip(new Blob([]))).rejects.toThrow(/leer/);
    await expect(readZip(new Blob(["this is not a zip file at all, just text"]))).rejects.toThrow(/kein gültiges ZIP/);
    const zb = new ZipBuilder();
    await zb.add("a", bytes(1000, 1));
    const good = zb.finish();
    await expect(readZip(good.slice(0, good.size - 40))).rejects.toThrow();
    const r = await readZip(good);
    await expect(r.readBlob("missing")).rejects.toThrow(/fehlt/);
  });

  it("refuses data that cannot be read completely", async () => {
    const zb = new ZipBuilder();
    await expect(zb.add("x", new Blob([bytes(10, 1)]), bytes(5, 1))).rejects.toThrow(/vollständig/);
  });
});
