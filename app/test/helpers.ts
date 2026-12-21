// Test helpers: build tarballs like `git archive` does, mock GitHub.

const enc = new TextEncoder();

function header(name: string, size: number, kind: string, prefix = ''): Uint8Array {
  const h = new Uint8Array(512);
  const put = (s: string, at: number, len: number) => h.set(enc.encode(s).subarray(0, len), at);
  put(name, 0, 100);
  put('0000644\0', 100, 8);
  put('0000000\0', 108, 8);
  put('0000000\0', 116, 8);
  put(size.toString(8).padStart(11, '0') + '\0', 124, 12);
  put('00000000000\0', 136, 12);
  put('        ', 148, 8); // checksum placeholder
  put(kind, 156, 1);
  put('ustar\0', 257, 6);
  put('00', 263, 2);
  put(prefix, 345, 155);
  let sum = 0;
  for (const b of h) sum += b;
  put(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8);
  return h;
}

function pad(data: Uint8Array): Uint8Array {
  const out = new Uint8Array(Math.ceil(data.length / 512) * 512);
  out.set(data);
  return out;
}

export function paxRecord(key: string, value: string): string {
  const body = ` ${key}=${value}\n`;
  const b = enc.encode(body).length;
  let len = b + String(b).length;
  if (String(len).length > String(b).length) len = b + String(len).length;
  return `${len}${body}`;
}

export interface FixtureEntry {
  path: string;
  content?: string;
  dir?: boolean;
  /** force a pax header for the path even when it is short */
  pax?: boolean;
  /** split into ustar prefix + name */
  prefix?: boolean;
}

/** A tar archive with a global pax header (commit id), like git archive. */
export function buildTar(entries: FixtureEntry[], commit?: string): Uint8Array {
  const blocks: Uint8Array[] = [];
  if (commit) {
    const data = enc.encode(paxRecord('comment', commit));
    blocks.push(header('pax_global_header', data.length, 'g'), pad(data));
  }
  for (const e of entries) {
    const data = enc.encode(e.content ?? '');
    const long = enc.encode(e.path).length > 100;
    if (long || e.pax) {
      const pax = enc.encode(paxRecord('path', e.path));
      blocks.push(header('PaxHeader', pax.length, 'x'), pad(pax));
    }
    let name = e.path.slice(0, 99);
    let prefix = '';
    if (e.prefix) {
      const at = e.path.lastIndexOf('/');
      prefix = e.path.slice(0, at);
      name = e.path.slice(at + 1);
    }
    blocks.push(header(name, e.dir ? 0 : data.length, e.dir ? '5' : '0', prefix));
    if (!e.dir) blocks.push(pad(data));
  }
  blocks.push(new Uint8Array(1024));
  const total = blocks.reduce((n, b) => n + b.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const b of blocks) {
    out.set(b, pos);
    pos += b.length;
  }
  return out;
}

export async function gzip(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export function b64(text: string): string {
  return Buffer.from(text, 'utf8').toString('base64');
}

export interface Call {
  method: string;
  url: string;
  body?: any;
}

type Route = (call: Call) => Response | Promise<Response> | undefined;

/** A fetch mock that records calls and answers from a list of routes. */
export function mockFetch(routes: Route[]) {
  const calls: Call[] = [];
  const fn = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const call: Call = { method: init?.method ?? 'GET', url, body: init?.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(call);
    for (const r of routes) {
      const res = await r(call);
      if (res) return res;
    }
    return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
  };
  return { fn, calls };
}

export const jsonRes = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

export function contentsRes(path: string, text: string, sha: string) {
  return jsonRes({ type: 'file', path, sha, encoding: 'base64', content: b64(text).replace(/(.{60})/g, '$1\n') });
}
