import { parseFile, splitFile, type Frontmatter } from '../../shared/frontmatter';

// Aggregate views only need a handful of simple fields. Accept canonical
// single-line headers here and delegate every other spelling to the YAML
// parser. Task titles always go through the full parser.
export function aggregateHeader(source: string) {
  const {raw} = splitFile(source);
  const fm:Frontmatter = Object.create(null);
  if (!raw) return parseFile(source);
  for (const line of raw.split(/\r?\n/)) {
    const field = /^([a-z][a-z0-9_]*): +(.+)$/.exec(line);
    if (!field) return parseFile(source);
    const [,key,text] = field;
    if (Object.hasOwn(fm,key) || key==='private' || key==='confidential') return parseFile(source);
    const value = text.trim();
    if (key==='tags') {
      if (!/^\[[a-zA-Z _,-]*\]$/.test(value)) return parseFile(source);
      const tags = value.slice(1,-1).split(',').map(s=>s.trim()).filter(Boolean);
      if (tags.some(s=>/^(true|false|null)$/i.test(s))) return parseFile(source);
      fm.tags = tags;
    } else if (/^"[^"\\]*"$/.test(value)) {
      fm[key] = value.slice(1,-1);
    } else if (/^[\p{L}\d][^\n]*$/u.test(value) && !/\s#|:\s/.test(value)) {
      fm[key] = value;
    } else return parseFile(source);
  }
  return {fm, error:undefined};
}
