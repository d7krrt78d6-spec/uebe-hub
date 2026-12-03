/**
 * Minimal ZIP support, written for backups of hundreds of megabytes on an iPad:
 *  - ZipBuilder writes STORE-only archives and takes images as Blobs, so the data does not have to be
 *    copied into one big in-memory buffer (JSZip builds the whole archive in memory).
 *  - readZip reads only the central directory; entries are sliced out of the file on demand,
 *    so even a 100 MB part is never loaded as a whole.
 * No ZIP64: every archive stays far below 4 GB and 65535 entries (backups are split into parts).
 */

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_END = 0x06054b50;
const FLAG_UTF8 = 0x0800;
const MAX_ENTRIES = 65_000;
const MAX_BYTES = 0xfff00000;

let CRC_TABLE: Uint32Array | undefined;

export function crc32(bytes: Uint8Array): number {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC_TABLE[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

const encoder = new TextEncoder();
/** Uint8Array is a valid Blob part; TypeScript's ArrayBufferLike typing just does not know that. */
const blobPart = (u: Uint8Array): BlobPart => u as unknown as BlobPart;

function dosDateTime(d: Date): { time: number; date: number } {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((Math.max(d.getFullYear(), 1980) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/** Size of a STORE-only archive with the given entries (headers included). */
export function storedZipSize(entries: readonly { name: string; size: number }[]): number {
  let total = 22;
  for (const e of entries) {
    const n = encoder.encode(e.name).length;
    total += 30 + n + e.size + 46 + n;
  }
  return total;
}

interface Pending {
  nameBytes: Uint8Array;
  size: number;
  crc: number;
  offset: number;
}

export class ZipBuilder {
  private parts: BlobPart[] = [];
  private entries: Pending[] = [];
  private offset = 0;
  private stamp = dosDateTime(new Date());

  /** Adds a file. Blobs are referenced, not copied; `crc` is computed from `bytes` (or from the blob if omitted). */
  async add(name: string, data: Uint8Array | Blob, bytesForCrc?: Uint8Array): Promise<void> {
    if (this.entries.length >= MAX_ENTRIES) throw new Error("Zu viele Dateien in einem Archiv.");
    const size = data instanceof Blob ? data.size : data.length;
    const bytes = bytesForCrc ?? (data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : data);
    if (bytes.length !== size) throw new Error(`Datei „${name}“ konnte nicht vollständig gelesen werden (${bytes.length} von ${size} Byte).`);
    const nameBytes = encoder.encode(name);
    const crc = crc32(bytes);

    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, SIG_LOCAL, true);
    h.setUint16(4, 20, true);
    h.setUint16(6, FLAG_UTF8, true);
    h.setUint16(8, 0, true); // method: stored
    h.setUint16(10, this.stamp.time, true);
    h.setUint16(12, this.stamp.date, true);
    h.setUint32(14, crc, true);
    h.setUint32(18, size, true);
    h.setUint32(22, size, true);
    h.setUint16(26, nameBytes.length, true);
    h.setUint16(28, 0, true);

    this.entries.push({ nameBytes, size, crc, offset: this.offset });
    this.parts.push(blobPart(new Uint8Array(h.buffer)), blobPart(nameBytes), data instanceof Blob ? data : blobPart(data));
    this.offset += 30 + nameBytes.length + size;
    if (this.offset > MAX_BYTES) throw new Error("Archiv zu groß.");
  }

  /** Exact size the finished archive must have. */
  get expectedSize(): number {
    let total = this.offset + 22;
    for (const e of this.entries) total += 46 + e.nameBytes.length;
    return total;
  }

  get count(): number {
    return this.entries.length;
  }

  finish(): Blob {
    const cdStart = this.offset;
    const central: Uint8Array[] = [];
    let cdSize = 0;
    for (const e of this.entries) {
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, SIG_CENTRAL, true);
      c.setUint16(4, 20, true);
      c.setUint16(6, 20, true);
      c.setUint16(8, FLAG_UTF8, true);
      c.setUint16(10, 0, true);
      c.setUint16(12, this.stamp.time, true);
      c.setUint16(14, this.stamp.date, true);
      c.setUint32(16, e.crc, true);
      c.setUint32(20, e.size, true);
      c.setUint32(24, e.size, true);
      c.setUint16(28, e.nameBytes.length, true);
      c.setUint32(42, e.offset, true);
      central.push(new Uint8Array(c.buffer), e.nameBytes);
      cdSize += 46 + e.nameBytes.length;
    }
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, SIG_END, true);
    end.setUint16(8, this.entries.length, true);
    end.setUint16(10, this.entries.length, true);
    end.setUint32(12, cdSize, true);
    end.setUint32(16, cdStart, true);
    return new Blob([...this.parts, ...central.map(blobPart), blobPart(new Uint8Array(end.buffer))], { type: "application/zip" });
  }
}

export interface ZipEntry {
  name: string;
  method: number;
  crc: number;
  compressedSize: number;
  size: number;
  localOffset: number;
}

export class ZipError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ZipError";
  }
}

export class ZipArchive {
  constructor(readonly blob: Blob, readonly entries: Map<string, ZipEntry>) {}

  has(name: string): boolean {
    return this.entries.has(name);
  }

  names(): string[] {
    return [...this.entries.keys()];
  }

  private async dataStart(e: ZipEntry): Promise<number> {
    const head = new DataView(await this.blob.slice(e.localOffset, e.localOffset + 30).arrayBuffer());
    if (head.byteLength < 30 || head.getUint32(0, true) !== SIG_LOCAL) throw new ZipError(`Eintrag „${e.name}“ ist beschädigt.`);
    return e.localOffset + 30 + head.getUint16(26, true) + head.getUint16(28, true);
  }

  /** Content of an entry as Blob (a slice of the archive for stored entries: nothing is loaded into memory). */
  async readBlob(name: string, type = ""): Promise<Blob> {
    const e = this.entries.get(name);
    if (!e) throw new ZipError(`„${name}“ fehlt im Archiv.`);
    const start = await this.dataStart(e);
    const raw = this.blob.slice(start, start + e.compressedSize, type);
    if (e.method === 0) return raw;
    if (e.method === 8) {
      if (typeof DecompressionStream === "undefined") throw new ZipError("Dieses Gerät kann komprimierte Archive nicht lesen.");
      const stream = raw.stream().pipeThrough(new DecompressionStream("deflate-raw"));
      return new Response(stream).blob().then((b) => b.slice(0, b.size, type));
    }
    throw new ZipError(`Kompressionsverfahren ${e.method} wird nicht unterstützt.`);
  }

  async readText(name: string): Promise<string> {
    return (await this.readBlob(name)).text();
  }

  async readBytes(name: string): Promise<Uint8Array> {
    return new Uint8Array(await (await this.readBlob(name)).arrayBuffer());
  }
}

/** Opens an archive by reading only its central directory. */
export async function readZip(blob: Blob): Promise<ZipArchive> {
  if (blob.size < 22) throw new ZipError("Die Datei ist leer oder kein ZIP-Archiv.");
  const tailSize = Math.min(blob.size, 22 + 0xffff);
  const tail = new DataView(await blob.slice(blob.size - tailSize).arrayBuffer());
  let end = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) {
    if (tail.getUint32(i, true) === SIG_END) { end = i; break; }
  }
  if (end < 0) throw new ZipError("Die Datei ist kein gültiges ZIP-Archiv.");
  const count = tail.getUint16(end + 10, true);
  const cdSize = tail.getUint32(end + 12, true);
  const cdOffset = tail.getUint32(end + 16, true);
  if (count === 0xffff || cdOffset === 0xffffffff) throw new ZipError("ZIP64-Archive werden nicht unterstützt.");
  if (cdOffset + cdSize > blob.size) throw new ZipError("Das Archiv ist unvollständig (abgeschnitten).");

  const cd = new DataView(await blob.slice(cdOffset, cdOffset + cdSize).arrayBuffer());
  const decoder = new TextDecoder("utf-8");
  const entries = new Map<string, ZipEntry>();
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > cd.byteLength || cd.getUint32(p, true) !== SIG_CENTRAL) throw new ZipError("Das Inhaltsverzeichnis des Archivs ist beschädigt.");
    const nameLen = cd.getUint16(p + 28, true), extraLen = cd.getUint16(p + 30, true), commentLen = cd.getUint16(p + 32, true);
    const name = decoder.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nameLen));
    const e: ZipEntry = {
      name, method: cd.getUint16(p + 10, true), crc: cd.getUint32(p + 16, true), compressedSize: cd.getUint32(p + 20, true),
      size: cd.getUint32(p + 24, true), localOffset: cd.getUint32(p + 42, true),
    };
    if (!name.endsWith("/")) entries.set(name, e);
    p += 46 + nameLen + extraLen + commentLen;
  }
  return new ZipArchive(blob, entries);
}
