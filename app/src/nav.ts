// In-app navigation helpers (hash routes).

let moves = 0;
globalThis.addEventListener?.('hashchange', () => moves++);

/** Show another page in place of this one: there is nothing more to go back to. */
export function replace(href: string) {
  if (new URL(href, location.href).hash === location.hash) return;
  moves--;
  location.replace(href);
}

/** Go back when the page came from inside the app; otherwise to `fallback`. */
export function back(fallback: string) {
  if (moves > 0) history.back();
  else location.hash = fallback;
}
