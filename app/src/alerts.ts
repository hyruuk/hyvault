const key = 'hyvault.alerts.enabled';
export function emailEnabled() {
  try { return localStorage.getItem(key)==='yes'; } catch { return false; }
}
export function setEmailEnabled(enabled:boolean) {
  try { localStorage.setItem(key,enabled ? 'yes' : 'no'); } catch { return false; }
  return true;
}
