// Minimal tar reader for GitHub tarballs (git archive output): ustar headers,
// pax extended headers (`x` for the next entry, `g` global) and GNU long
// names (`L`). Web APIs only, so it runs in the Workers runtime.

export interface TarEntry {
  path: string;
  /** '0' file, '5' directory, '2' symlink, … */
  kind: string;
  data: Uint8Array;
}

export interface TarArchive {
  entries: TarEntry[];
  /** global pax header; git archive puts the commit id in `comment` */
  global: Record<string, string>;
}

const decoder = new TextDecoder();

function str(buf: Uint8Array, start: number, len: number): string {
  let end = start;
  while (end < start + len && buf[end] !== 0) end++;
  return decoder.decode(buf.subarray(start, end));
}

function octal(buf: Uint8Array, start: number, len: number): number {
  if (buf[start] & 0x80) {
    // base-256 (GNU) for big values
    let n = 0;
    for (let i = start + 1; i < start + len; i++) n = n * 256 + buf[i];
    return n;
  }
  const s = str(buf, start, len).trim();
  return s ? parseInt(s, 8) : 0;
}

/** Records "<len> <key>=<value>\n", where len counts bytes. */
export function parsePax(data: Uint8Array): Record<string, string> {
  const out: Record<string, string> = {};
  let pos = 0;
  while (pos < data.length) {
    let sp = pos;
    while (sp < data.length && data[sp] !== 0x20) sp++;
    const len = parseInt(decoder.decode(data.subarray(pos, sp)), 10);
    if (!len || len < 0) break;
    const record = decoder.decode(data.subarray(sp + 1, pos + len - 1)); // drop trailing \n
    const eq = record.indexOf('=');
    if (eq > 0) out[record.slice(0, eq)] = record.slice(eq + 1);
    pos += len;
  }
  return out;
}

function isZeroBlock(buf: Uint8Array, at: number): boolean {
  for (let i = at; i < at + 512; i++) if (buf[i] !== 0) return false;
  return true;
}

export function parseTar(buf: Uint8Array): TarArchive {
  const entries: TarEntry[] = [];
  let global: Record<string, string> = {};
  let nextPax: Record<string, string> = {};
  let nextLongName: string | null = null;
  let pos = 0;
  while (pos + 512 <= buf.length) {
    if (isZeroBlock(buf, pos)) break;
    const name = str(buf, pos, 100);
    const size = octal(buf, pos + 124, 12);
    const kind = String.fromCharCode(buf[pos + 156] || 0x30);
    const magic = str(buf, pos + 257, 6);
    const prefix = magic.startsWith('ustar') ? str(buf, pos + 345, 155) : '';
    const dataStart = pos + 512;
    const data = buf.subarray(dataStart, dataStart + size);
    pos = dataStart + Math.ceil(size / 512) * 512;

    if (kind === 'g') {
      global = { ...global, ...parsePax(data) };
      continue;
    }
    if (kind === 'x') {
      nextPax = parsePax(data);
      continue;
    }
    if (kind === 'L') {
      nextLongName = str(data, 0, data.length);
      continue;
    }
    const path = nextPax.path ?? nextLongName ?? (prefix ? `${prefix}/${name}` : name);
    nextPax = {};
    nextLongName = null;
    entries.push({ path, kind: kind === '\0' ? '0' : kind, data });
  }
  return { entries, global };
}

/** Un-gzip with the web DecompressionStream. */
export async function gunzip(data: Uint8Array | ArrayBuffer): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Drop the archive's top-level directory ("owner-repo-sha/"). */
export function stripTop(path: string): string {
  const i = path.indexOf('/');
  return i < 0 ? '' : path.slice(i + 1);
}
