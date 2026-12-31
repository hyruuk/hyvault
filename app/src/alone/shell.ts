// What the app around these pages gives them. The pages and their server are
// the same everywhere: a phone or a computer only has to provide this, keep the
// key, and answer one address of the page's own origin: `/github/<id>`. The id
// stands for a request that the page has just given to `hold`. The app sends it to
// api.github.com with the key, once, if it is about the vault's repository and
// changes nothing but the vault's own files. Ids cannot be guessed.
//
// An answer with the header X-Offline means that GitHub was not reached.
// The archive of a commit is kept by the app, so that it can be read again offline.

export interface Shell {
  /** {repo, ref, sha, computer}: `sha` is the commit of the archive kept here, or ''. `computer`: not a phone, and no widget. */
  about(): string;
  /** Keep a request until it is fetched. Returns its id. */
  hold(method: string, path: string, body: string): string;
  /** The copy kept here cannot be read. */
  forget(): void;
  /** Keep a text on the disk, before anything else happens. False when there is no room. `name`: a word. */
  keep(name: string, text: string): boolean;
  /** That text, or '' when there never was one. */
  kept(name: string): string;
  /** The vault was changed from these pages: the widget is out of date. */
  changed(): void;
  /** Colour of the page, for the bars of the system around it. */
  colour(value: string): void;
  /** Open the settings of the app: widget, connection. */
  settings(): void;
  /** The hidden page of the widget is ready, or answers. */
  ready(): void;
  answer(id: number, status: number, text: string): void;
}

declare global {
  // eslint-disable-next-line no-var
  var hyvault: Shell | undefined;
}

export interface About { repo: string; ref: string; sha: string; computer?: boolean }
export const about = (shell: Shell) => JSON.parse(shell.about()) as About;
