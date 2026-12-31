import { describe, expect, it } from 'vitest';
import { parseFile } from '../shared/frontmatter';
import { mergeFile, mergeText } from '../shared/merge';

describe('two changes to the same text', () => {
  const base = 'Morning.\n\nThe tide was low.\n\nEvening.\n';

  it('puts changes in different places together', () => {
    expect(mergeText(base, base.replace('Morning', 'Early morning'), base + '\nNight.\n'))
      .toEqual({ text: 'Early morning.\n\nThe tide was low.\n\nEvening.\n\nNight.\n', both: false });
  });

  it('works on neighbouring lines', () => {
    expect(mergeText('- one\n- two\n', '- one more\n- two\n', '- one\n- two more\n')).toEqual({ text: '- one more\n- two more\n', both: false });
  });

  it('ticks a step that was reworded', () => {
    expect(mergeText('- [ ] buy bread\n- [ ] call\n', '- [x] buy bread\n- [ ] call\n', '- [ ] buy bread and milk\n- [ ] call\n'))
      .toEqual({ text: '- [x] buy bread and milk\n- [ ] call\n', both: false });
  });

  it('joins two edits far apart in one paragraph, not two that touch', () => {
    const line = 'The old boat waits in the harbour until the first warm day of spring.\n';
    expect(mergeText(line, line.replace('old', 'blue'), line.replace('spring.', 'April.')))
      .toEqual({ text: 'The blue boat waits in the harbour until the first warm day of April.\n', both: false });
    expect(mergeText(line, line.replace('old', 'blue'), line.replace('boat', 'ship')))
      .toEqual({ text: line.replace('boat', 'ship') + '\n' + line.replace('old', 'blue'), both: true });
  });

  it('keeps both versions of a passage rewritten twice, and every other line once', () => {
    expect(mergeText(base, base.replace('The tide was low.', 'No wind at all.'), base.replace('The tide was low.', 'Fog until noon.')))
      .toEqual({ text: 'Morning.\n\nFog until noon.\n\nNo wind at all.\n\nEvening.\n', both: true });
  });

  it('keeps two additions at the same place, without calling it a conflict', () => {
    expect(mergeText('A\n', 'A\n\nmine\n', 'A\n\ntheirs\n')).toEqual({ text: 'A\n\ntheirs\n\nmine\n', both: false });
    expect(mergeText('- a\n', '- a\n- mine\n', '- a\n- theirs\n').text).toBe('- a\n- theirs\n- mine\n');
    expect(mergeText('', 'mine\n', 'theirs\n')).toEqual({ text: 'theirs\n\nmine\n', both: false });
  });

  it('never drops a passage that one side rewrote and the other removed', () => {
    const out = mergeText(base, base.replace('The tide was low.\n\n', ''), base.replace('low', 'very low'));
    expect(out.text).toContain('very low');
    expect(out.both).toBe(true);
  });

  it('says nothing new when a change is applied twice', () => {
    const mine = base.replace('low', 'high'), theirs = base + '\nNight.\n';
    const once = mergeText(base, mine, theirs).text;
    expect(mergeText(base, mine, once)).toEqual({ text: once, both: false });
    expect(mergeText(base, mine, mine)).toEqual({ text: mine, both: false });
  });

  it('keeps every word of both sides, whatever they did', () => {
    // small random texts, always the same ones
    let seed = 7;
    const next = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
    for (let run = 0; run < 2000; run++) {
      const start = Array.from({ length: 1 + next(6) }, (_, i) => `line ${i} of ${next(3)}\n`);
      const change = (who: string) => start.flatMap((l, i) => {
        const what = next(6);
        return what === 0 ? [`${who}${i} here\n`] : what === 1 ? [l, `${who}${i} more\n`] : [l];
      }).join('');
      const m = change('mine'), t = change('theirs');
      const out = mergeText(start.join(''), m, t).text;
      for (const word of `${m} ${t}`.match(/(?:mine|theirs)\d/g) ?? []) expect(out).toContain(word);
    }
  });

  it('copes with a long text in good time', () => {
    const long = Array.from({ length: 6000 }, (_, i) => `line ${i}\n`), mine = [...long], theirs = [...long];
    mine[10] = 'mine\n'; mine[5900] = 'mine too\n'; theirs[3000] = 'theirs\n';
    const began = performance.now();
    const out = mergeText(long.join(''), mine.join(''), theirs.join(''));
    for (const word of ['mine\n', 'mine too\n', 'theirs\n']) expect(out.text).toContain(word);
    expect(performance.now() - began).toBeLessThan(3000);
  });
});

describe('two changes to the same file', () => {
  const file = (head: string, body = 'Slowly.\n') => `---\ntype: task\n${head}---\n${body}`;

  it('merges the header value by value', () => {
    const out = mergeFile(file('title: Fern\nstatus: todo\n'), file('title: Fern\nstatus: done\ndone: 2026-05-04\n'),
      file('title: Water the fern\nstatus: todo\narea: home # for now\n', 'Slowly.\n\nRain water.\n'));
    expect(out.both).toBe(false);
    expect(parseFile(out.text)).toEqual({ fm: { type: 'task', title: 'Water the fern', status: 'done', done: '2026-05-04', area: 'home' }, body: 'Slowly.\n\nRain water.\n' });
    expect(out.text).toContain('# for now');
  });

  it('adds and removes tags from both sides, and keeps the later date', () => {
    const out = mergeFile(file('updated: 2026-05-01\ntags: [a, b]\n'), file('updated: 2026-05-02\ntags: [b, c]\n'), file('updated: 2026-05-03\ntags: [a, b, d]\n'));
    expect(parseFile(out.text).fm).toEqual({ type: 'task', updated: '2026-05-03', tags: ['b', 'd', 'c'] });
  });

  it('keeps my value where both changed it, and removes what I removed', () => {
    const out = mergeFile(file('due: 2026-05-01\nreview: true\n'), file('due: 2026-05-09\n'), file('due: 2026-05-08\nreview: true\npriority: high\n'));
    expect(parseFile(out.text).fm).toEqual({ type: 'task', due: '2026-05-09', priority: 'high' });
  });

  it('falls back to the text when a header is broken', () => {
    const out = mergeFile('---\na: [\n---\nx\n', '---\na: [\n---\nx\nmine\n', '---\na: [\nb: 1\n---\nx\n');
    expect(out.text).toContain('mine');
    expect(out.text).toContain('b: 1');
  });
});
