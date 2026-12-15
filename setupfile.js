// Export and import of a setup file.

import { normaliseState } from './settings.js';
import { logToFile, saveNow, state, toast } from './app.js';
import { renderAll } from './hotkeys.js';
import { shownModelId } from './render.js';
import { testLevel } from './loop.js';

/* ---------- setup file ---------- */

export function hasArt() {
  if (state.background && state.background.image) return true;
  return state.models.some((m) => m.poses.some((p) => Object.keys(p.frames || {}).length > 0));
}

export function exportSetup() {
  const blob = new Blob([JSON.stringify(state)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'pngtuber-setup.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  const mb = blob.size / (1024 * 1024);
  toast(mb > 25
    ? 'Setup exported: ' + mb.toFixed(1) + ' MB. Keep that file where there is room.'
    : 'Setup exported, pictures included.');
}

export async function importSetup(file) {
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    const saved = parsed && parsed.state ? parsed.state : parsed; // older files wrap the state
    if (!saved || typeof saved !== 'object' || !Array.isArray(saved.models)) throw new Error('Wrong file');
    state = normaliseState(saved);
    shownModelId = null;
    testLevel = 0;
    renderAll();
    const count = state.models.length;
    if (await saveNow()) toast('Setup loaded with ' + count + (count === 1 ? ' model.' : ' models.'));
  } catch (err) {
    console.error(err);
    logToFile('Setup file did not load: ' + (err && err.message ? err.message : err));
    toast('That file is not a PNGTuber setup.', true);
  }
}
