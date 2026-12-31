import { expect, it } from 'vitest';
import { literatureNote, type Paper } from '../src/lib/knowledge';
import { appendLink, appendParagraph } from '../src/lib/links';
import { wordsOf } from '../shared/words';

it('writes headings in the language of the vault, English by default', () => {
  const paper = { title: 'Bees', authors: ['A. Keeper'], abstract: 'They sleep.' } as Paper;
  const body = (language: string, links?: string[]) => literatureNote(paper, '2030-05-14T08:15', '20300514081500', wordsOf(language), { links }).body;
  expect(body('en', ['Garden'])).toBe('A. Keeper\n\n## Abstract\n\nThey sleep.\n\n## Notes\n\n## Links\n\n- [[Garden]]\n');
  expect(body('fr')).toBe('A. Keeper\n\n## Résumé\n\nThey sleep.\n\n## Notes\n\n## Liens\n');
  expect(wordsOf('de')).toBe(wordsOf('en'));
});

it('finds the links of a note whatever the language they were written in', () => {
  for (const heading of ['Links', 'Liens']) {
    const body = `Text\n\n## ${heading}\n\n- [[A]]\n`;
    expect(appendLink(body, 'B', 'Links')).toBe(`Text\n\n## ${heading}\n\n- [[A]]\n- [[B]]\n`);
    expect(appendLink(body, 'A', 'Links')).toBeNull();
    expect(appendParagraph(body, 'More')).toBe(`Text\n\nMore\n\n## ${heading}\n\n- [[A]]\n`);
  }
  expect(appendLink('Text\n', 'B', 'Liens')).toBe('Text\n\n## Liens\n\n- [[B]]\n');
});
