import { describe, expect, it } from "vitest";
import { makeTestPdf } from "./fixtures/pdf";

describe("synthetic test pdf", () => {
  it("is a structurally valid PDF with the requested page count", async () => {
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const task = pdfjs.getDocument({ data: makeTestPdf(12), useSystemFonts: true });
    const doc = await task.promise;
    expect(doc.numPages).toBe(12);
    const text = await (await doc.getPage(3)).getTextContent();
    expect(text.items.map((i) => ("str" in i ? i.str : "")).join("")).toContain("Testseite 3");
    await task.destroy();
  });
});
