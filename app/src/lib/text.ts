// Plain-text helpers (no DOM).

/** Plain-text excerpt of Markdown, for previews. */
export function excerpt(md: string, max = 200): string {
  const text = md
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/^\s*(?:[-*+]|\d+\.)\s+/gm, '')
    .replace(/\[\[([^\]|]+)\|?([^\]]*)\]\]/g, (_, t, a) => a || t)
    .replace(/[#>*_`~]+/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? text.slice(0, max).replace(/\s+\S*$/, '') + '…' : text;
}

/** Excerpt of a note: its text without headings, setext rules and attachment lines. */
export function noteExcerpt(md: string, max = 140): string {
  const text = md
    .replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, ' ')
    .split('\n')
    .filter((l) => !/^\s{0,3}(#{1,6}\s|📎|[-=]{3,}\s*$|\|)/.test(l))
    .join('\n');
  return excerpt(text, max);
}

/** A title short enough for a toast: cut at a word, with « … ». */
export function shortTitle(s: string, max = 48): string {
  return s.length > max ? s.slice(0, max).replace(/\s+\S*$/, '') + '…' : s;
}
