// Small helpers used in every part of the app.

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const num = (v, fallback) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const makeId = () => 'pose-' + Math.random().toString(36).slice(2, 8);
