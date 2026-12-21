// knowledge/refused.json: link suggestions Owner refused (AGENTS.md rule 8).
// `{"pairs": [[noteA, noteB], …], "papers": [doi or OpenAlex id, …]}`; a
// pair is unordered; a paper is a suggestion he has read already or does not
// want. Shared by the API (which writes the file) and the front end (which
// hides refused pairs and papers).

export const REFUSED_PATH = 'knowledge/refused.json';

export type Pair = [string, string];

/** Order-insensitive key of a pair. */
export function pairKey(a: string, b: string): string {
  return a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`;
}

/** The valid pairs of a parsed refused.json (anything else is ignored). */
export function readPairs(data: unknown): Pair[] {
  const pairs = data && typeof data === 'object' ? (data as { pairs?: unknown }).pairs : undefined;
  if (!Array.isArray(pairs)) return [];
  return pairs.filter((p): p is Pair => Array.isArray(p) && p.length === 2 && typeof p[0] === 'string' && typeof p[1] === 'string' && p[0] !== p[1]);
}

export function refusedSet(data: unknown): Set<string> {
  return new Set(readPairs(data).map(([a, b]) => pairKey(a, b)));
}

/**
 * Add a pair to a parsed refused.json (or null when the file does not exist).
 * Other keys are kept; existing pairs keep their order; duplicates in either
 * order are dropped; the new pair is stored sorted. `added` is false when it
 * was already there.
 */
export function addPair(data: unknown, a: string, b: string): { data: Record<string, unknown>; added: boolean } {
  if (a === b) throw new Error('a note cannot be refused with itself');
  const base = data && typeof data === 'object' && !Array.isArray(data) ? { ...(data as Record<string, unknown>) } : {};
  const seen = new Set<string>();
  const pairs: Pair[] = [];
  for (const p of readPairs(base)) {
    const k = pairKey(p[0], p[1]);
    if (seen.has(k)) continue;
    seen.add(k);
    pairs.push([p[0], p[1]]);
  }
  const added = !seen.has(pairKey(a, b));
  if (added) pairs.push(a < b ? [a, b] : [b, a]);
  return { data: { ...base, pairs }, added };
}

/** Key of a refused paper: its DOI (lowercase, no resolver prefix), else its OpenAlex id. */
export function paperKey(p: { doi?: string; openalex_id?: string }): string | undefined {
  const doi = p.doi?.trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').toLowerCase();
  return doi || p.openalex_id?.trim() || undefined;
}

/** The refused papers of a parsed refused.json. */
export function readPapers(data: unknown): string[] {
  const papers = data && typeof data === 'object' ? (data as { papers?: unknown }).papers : undefined;
  return Array.isArray(papers) ? papers.filter((p): p is string => typeof p === 'string' && !!p.trim()) : [];
}

/** Add a paper key; other keys (pairs included) are kept, duplicates dropped. */
export function addPaper(data: unknown, key: string): { data: Record<string, unknown>; added: boolean } {
  const k = key.trim();
  if (!k) throw new Error('empty paper key');
  const base = data && typeof data === 'object' && !Array.isArray(data) ? { ...(data as Record<string, unknown>) } : {};
  const papers = [...new Set(readPapers(base))];
  const added = !papers.includes(k);
  if (added) papers.push(k);
  return { data: { ...base, pairs: readPairs(base), papers }, added };
}

const list = (xs: unknown[]) => (xs.length ? `[\n${xs.map((x) => `    ${JSON.stringify(x)}`).join(',\n')}\n  ]` : '[]');

/** The file text: two-space JSON, one pair (and one paper) per line, final newline. */
export function formatRefused(data: Record<string, unknown>): string {
  const { pairs, papers, ...rest } = data as { pairs?: Pair[]; papers?: string[] } & Record<string, unknown>;
  const head = Object.entries(rest).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`);
  const lines = [...head, `  "pairs": ${list(pairs ?? [])}`];
  if (papers) lines.push(`  "papers": ${list(papers)}`);
  return `{\n${lines.join(',\n')}\n}\n`;
}
