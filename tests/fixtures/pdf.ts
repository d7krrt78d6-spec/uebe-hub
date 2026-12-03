/** Builds a minimal synthetic PDF: staff lines plus the text "Testseite n" on every page. */
export function makeTestPdf(pageCount: number, opts: { bars?: number[] } = {}): Uint8Array {
  const objs: string[] = [];
  const kids: string[] = [];
  objs[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objs[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";
  for (let i = 0; i < pageCount; i++) {
    const pageObj = 4 + i * 2, contentObj = pageObj + 1;
    kids.push(`${pageObj} 0 R`);
    let c = "0.5 w\n";
    for (let l = 0; l < 5; l++) c += `50 ${600 - l * 8} m 545 ${600 - l * 8} l S\n`;
    c += `BT /F1 28 Tf 50 700 Td (Testseite ${i + 1}) Tj ET\n`;
    // optional: n black bars at the top, so a rendered page can be told apart by counting them
    for (let k = 0; k < (opts.bars?.[i] ?? 0); k++) c += `0 g 50 ${800 - k * 20} 400 12 re f\n`;
    objs[pageObj] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${contentObj} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`;
    objs[contentObj] = `<< /Length ${c.length} >>\nstream\n${c}endstream`;
  }
  objs[2] = `<< /Type /Pages /Count ${pageCount} /Kids [${kids.join(" ")}] >>`;
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (let n = 1; n < objs.length; n++) {
    offsets[n] = out.length;
    out += `${n} 0 obj\n${objs[n]}\nendobj\n`;
  }
  const xref = out.length;
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n`;
  for (let n = 1; n < objs.length; n++) out += `${String(offsets[n]).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(out);
}
