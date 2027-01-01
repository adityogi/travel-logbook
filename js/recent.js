// Lightweight "recent values" memory: every chip/autocomplete field in the
// app reads and writes here. It lives in localStorage (not IndexedDB) since
// it's small, global across trips, and needs to be read synchronously while
// rendering a form. This is the whole "smart defaults" cache — no network,
// no server, just this device remembering what it was told before.
const RECENT_KEY = 'recent_values';
const RECENT_CAP = 8;

function recentAll() {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY)) || {};
  } catch {
    return {};
  }
}

function recentGet(field) {
  return recentAll()[field] || [];
}

function recentAdd(field, value) {
  if (!value) return;
  const all = recentAll();
  const list = (all[field] || []).filter((v) => v.toLowerCase() !== value.toLowerCase());
  list.unshift(value);
  all[field] = list.slice(0, RECENT_CAP);
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(all)); } catch { /* optional cache */ }
}

// Last-used-value shortcuts (currency, last local-transport cost, etc.)
function lastValueGet(key) {
  try { return localStorage.getItem(`last_${key}`); } catch { return null; }
}

function lastValueSet(key, value) {
  try { localStorage.setItem(`last_${key}`, value); } catch { /* optional cache */ }
}
