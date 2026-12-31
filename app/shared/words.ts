// What the dashboard writes inside a note or a task, in the vault's `language`
// (config.yaml). The command line writes the same headings: cli/src/hyvault/texts.py.

export interface Words {
  links: string;
  abstract: string;
  notes: string;
  merged: (title: string) => string;
  grown: (title: string) => string;
}

const WORDS: Record<string, Words> = {
  en: { links: 'Links', abstract: 'Abstract', notes: 'Notes', merged: (t) => `Merged from “${t}”`, grown: (t) => `Grown from: [[${t}]]` },
  fr: { links: 'Liens', abstract: 'Résumé', notes: 'Notes', merged: (t) => `Fusionné depuis « ${t} »`, grown: (t) => `Issue de : [[${t}]]` },
};

export const wordsOf = (language: string): Words => WORDS[language] ?? WORDS.en;

/** The heading of a note's links, whatever the language it was written in. */
export const LINKS_HEADING = new RegExp(`^##[ \\t]+(?:${Object.values(WORDS).map((w) => w.links).join('|')})[ \\t]*#*[ \\t]*$`, 'im');
