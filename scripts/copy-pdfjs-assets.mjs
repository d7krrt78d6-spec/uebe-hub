// pdf.js needs its WASM decoders (JBIG2 / JPEG 2000, common in scanned sheet music) and font data
// served as files. Without them such pages render blank. Copied from node_modules so versions always match.
import { cpSync, mkdirSync, rmSync } from "node:fs";

const from = new URL("../node_modules/pdfjs-dist/", import.meta.url);
const to = new URL("../public/pdfjs/", import.meta.url);
rmSync(to, { recursive: true, force: true });
mkdirSync(to, { recursive: true });
for (const dir of ["wasm", "standard_fonts", "iccs", "cmaps"]) cpSync(new URL(`${dir}/`, from), new URL(`${dir}/`, to), { recursive: true });
console.log("pdf.js assets copied to public/pdfjs");
