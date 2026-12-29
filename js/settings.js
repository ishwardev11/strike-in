// Choices kept on this phone.

const read = (key) => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
export const save = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage is off */ } };
/** The saved value if it is still allowed, otherwise the fallback. */
export const load = (key, allowed, fallback) => { const v = read(key); return allowed(v) ? v : fallback; };
