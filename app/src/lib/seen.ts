// When the owner last looked at the assistant's changes, in this browser only.

const KEY = 'changes-seen';
const read = () => {
  try { return localStorage.getItem(KEY); } catch { return null; }
};

// fixed for as long as the page is open, so « new » does not vanish on the way back
let before: string | null | undefined;
export function seenBefore(): string | null {
  return before === undefined ? (before = read()) : before;
}

export function markSeen(at: string) {
  seenBefore();
  try { localStorage.setItem(KEY, at); } catch { /* private browsing */ }
}
