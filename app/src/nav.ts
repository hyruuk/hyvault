// In-app navigation helpers (hash routes).

let moves = 0;
addEventListener('hashchange', () => moves++);

/** Go back when the page came from inside the app; otherwise to `fallback`. */
export function back(fallback: string) {
  if (moves > 0) history.back();
  else location.hash = fallback;
}
