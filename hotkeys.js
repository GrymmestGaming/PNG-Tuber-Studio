// Hotkeys: the key list, its labels and its actions.

import { applyBackground, renderBackgroundUI } from './background.js';
import { applySpout, applyVoices, applyWindowPrefs } from './meters.js';
import { EXTRA_VOICES, KEY_ACTIONS, defaultKeys } from './settings.js';
import { esc, num } from './util.js';
import { $, activeModel, queueSave, renderPeopleCard, renderVoicePictures, setCardOpen, state, syncControls, toast } from './app.js';
import { renderLevels } from './levels.js';
import { applyPixelArt, renderArt, renderFrames, renderModelList, sendAvatarName } from './render.js';

/* ---------- hotkeys ---------- */

// The main process owns the keys, because they must work while a game has focus.
const KEY_NAMES = {
  Control: 'Ctrl', numadd: 'Numpad +', numsub: 'Numpad -', nummult: 'Numpad *',
  numdiv: 'Numpad /', numdec: 'Numpad .', Space: 'Space', Return: 'Enter',
};

export function keyLabel(accel) {
  if (!accel) return 'None';
  return String(accel).split('+').map((part) => KEY_NAMES[part]
    || (/^num[0-9]$/.test(part) ? 'Numpad ' + part.slice(3) : part)).join(' + ');
}

// The code of a key, not its letter: this keeps the key right on other layouts.
const CODE_KEYS = {
  Space: 'Space', Tab: 'Tab', Escape: 'Escape', Enter: 'Return', NumpadEnter: 'Return',
  ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
  Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Insert: 'Insert',
  Delete: 'Delete', Backspace: 'Backspace', PrintScreen: 'PrintScreen',
  NumpadAdd: 'numadd', NumpadSubtract: 'numsub', NumpadMultiply: 'nummult',
  NumpadDivide: 'numdiv', NumpadDecimal: 'numdec',
  Minus: 'Minus', Equal: 'Equal', BracketLeft: 'BracketLeft', BracketRight: 'BracketRight',
  Backslash: 'Backslash', Semicolon: 'Semicolon', Quote: 'Quote', Comma: 'Comma',
  Period: 'Period', Slash: 'Slash', Backquote: 'Backquote',
};

// A key on its own would stop normal typing, so a letter or a digit needs Ctrl,
// Alt or Shift. F1 to F24 and the number pad work alone.
function accelFromEvent(e) {
  const mods = [];
  if (e.ctrlKey) mods.push('Control');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  if (e.metaKey) mods.push('Super');
  const code = e.code || '';
  let key = CODE_KEYS[code] || '';
  if (!key && /^Key[A-Z]$/.test(code)) key = code.slice(3);
  if (!key && /^Digit[0-9]$/.test(code)) key = code.slice(5);
  if (!key && /^Numpad[0-9]$/.test(code)) key = 'num' + code.slice(6);
  if (!key && /^F([1-9]|1[0-9]|2[0-4])$/.test(code)) key = code;
  if (!key) return { error: 'That key cannot be used. Try a letter, a number, an arrow, or a key from F1 to F24.' };
  const alone = key.startsWith('num') || /^F([1-9]|1[0-9]|2[0-4])$/.test(key);
  if (!alone && mods.length === 0) return { error: 'Add Ctrl, Alt or Shift. A key on its own would stop normal typing.' };
  return { accel: mods.concat(key).join('+') };
}

const keyNotes = new Map();
let lastHotkeyStatus = [];

function refreshKeyBadges() {
  document.querySelectorAll('.keyGroup').forEach((fold) => {
    const bad = fold.querySelectorAll('.keyNote.bad').length;
    let badge = fold.querySelector('.keyBad');
    if (!bad) {
      if (badge) badge.remove();
      return;
    }
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'keyBad';
      const head = fold.querySelector('summary');
      if (!head) return;
      head.appendChild(badge);
    }
    badge.textContent = bad + ' blocked';
  });
}

function setKeyNote(actionId, text, isError) {
  const el = keyNotes.get(actionId);
  if (!el) return;
  el.textContent = text || '';
  el.classList.toggle('bad', !!isError);
  // A blocked key must be easy to find: open its group and the card.
  if (isError) {
    const fold = el.closest('.keyGroup');
    if (fold && !fold.open) fold.open = true;
    const card = document.getElementById('card-hotkeys');
    if (card && card.classList.contains('collapsed')) setCardOpen(card, true);
  }
  refreshKeyBadges();
}

function setKey(actionId, accel) {
  const other = KEY_ACTIONS.find((a) => a.id !== actionId && state.keys[a.id]
    && accel && String(state.keys[a.id]).toLowerCase() === accel.toLowerCase());
  if (other) {
    setKeyNote(actionId, 'That key is on ' + other.label + '.', true);
    return;
  }
  state.keys[actionId] = accel;
  const box = document.querySelector('.keyBox[data-action="' + actionId + '"]');
  if (box) box.value = keyLabel(accel);
  setKeyNote(actionId, '');
  applyHotkeys();
  queueSave();
}

const KEY_GROUP_OPEN_KEY = 'pngtuber-key-group-open';

function readKeyGroups() {
  try {
    return JSON.parse(localStorage.getItem(KEY_GROUP_OPEN_KEY) || '{}') || {};
  } catch {
    return {};
  }
}

function writeKeyGroups(map) {
  try {
    localStorage.setItem(KEY_GROUP_OPEN_KEY, JSON.stringify(map));
  } catch { /* no storage */ }
}

// The keys sit in short groups: App, Poses, Poses 2 and so on. Each group folds,
// so the card stays short. A box still works the same way: click it, press a key.
export function renderHotkeys() {
  const grid = $('keyGrid');
  if (!grid) return;
  grid.innerHTML = '';
  keyNotes.clear();
  if (!state.keys) state.keys = defaultKeys();
  const saved = readKeyGroups();
  const groups = new Map();
  KEY_ACTIONS.forEach((action) => {
    if (!groups.has(action.group)) groups.set(action.group, []);
    groups.get(action.group).push(action);
  });

  groups.forEach((actions, name) => {
    const fold = document.createElement('details');
    fold.className = 'keyGroup';
    fold.open = Object.prototype.hasOwnProperty.call(saved, name) ? !!saved[name] : name === 'App';
    const head = document.createElement('summary');
    head.innerHTML = '<span>' + esc(name) + '</span><span class="keyCount">'
      + actions.length + (actions.length === 1 ? ' key' : ' keys') + '</span>';
    fold.appendChild(head);
    fold.addEventListener('toggle', () => {
      const map = readKeyGroups();
      map[name] = fold.open;
      writeKeyGroups(map);
    });
    const body = document.createElement('div');
    body.className = 'keyBody';

    actions.forEach((action) => {
      const row = document.createElement('div');
      row.className = 'keyRow';
      row.innerHTML = '<span class="keyLabel">' + esc(action.label) + '</span>'
        + '<input class="keyBox" readonly data-action="' + action.id + '" title="Click, then press the key you want">'
        + '<i class="keyNote"></i>';
      const box = row.querySelector('.keyBox');
      box.value = keyLabel(state.keys[action.id]);
      box.addEventListener('focus', () => {
        box.select();
        setKeyNote(action.id, 'Press the key now. Backspace clears it.');
      });
      box.addEventListener('keydown', (e) => {
        e.preventDefault();
        if (e.key === 'Escape') { box.blur(); return; }
        if (e.key === 'Backspace' || e.key === 'Delete') { setKey(action.id, ''); box.blur(); return; }
        const got = accelFromEvent(e);
        if (got.error) { setKeyNote(action.id, got.error, true); return; }
        setKey(action.id, got.accel);
        box.blur();
      });
      box.addEventListener('blur', () => {
        box.value = keyLabel(state.keys[action.id] || '');
        const note = keyNotes.get(action.id);
        if (note && !note.classList.contains('bad')) setKeyNote(action.id, '');
      });
      keyNotes.set(action.id, row.querySelector('.keyNote'));
      body.appendChild(row);
    });

    fold.appendChild(body);
    grid.appendChild(fold);
  });

  if (lastHotkeyStatus.length) applyHotkeyStatus(lastHotkeyStatus);
}

function hotkeysForApp() {
  const keys = { ...(state.keys || {}) };
  if (state.mic && state.mic.key === false) keys.mic = '';
  return keys;
}

let lastHotkeysSent = '';

// Send the keys to the main process. It registers them again on each change.
export function applyHotkeys() {
  if (!(window.desktop && typeof window.desktop.setHotkeys === 'function')) return;
  const keys = hotkeysForApp();
  const json = JSON.stringify(keys);
  if (json === lastHotkeysSent) return;
  lastHotkeysSent = json;
  window.desktop.setHotkeys(keys);
}

function applyHotkeyStatus(list) {
  let blocked = 0;
  (list || []).forEach((item) => {
    if (item.ok) {
      const note = keyNotes.get(item.action);
      if (note && note.classList.contains('bad')) setKeyNote(item.action, '');
      return;
    }
    blocked += 1;
    setKeyNote(item.action, item.reason || 'This key is blocked. Try another key.', true);
  });
  return blocked;
}

export function showHotkeyStatus(list) {
  lastHotkeyStatus = list || [];
  const blocked = applyHotkeyStatus(lastHotkeyStatus);
  if (!blocked) return;
  toast(blocked === 1
    ? 'One key is blocked. Pick another key in the Hotkeys card.'
    : blocked + ' keys are blocked. Pick other keys in the Hotkeys card.', true);
}

export function renderAll() {
  applyBackground();
  renderArt(true);
  // The stage picture is new, so its pixel setting and the window title are set
  // once here, not in every render step.
  applyPixelArt(activeModel());
  sendAvatarName();
  renderModelList();
  renderLevels();
  renderFrames();
  EXTRA_VOICES.forEach(renderVoicePictures);
  renderPeopleCard();
  renderBackgroundUI();
  syncControls();
  applyWindowPrefs();
  applyVoices();
  applySpout();
  renderHotkeys();
  applyHotkeys();
}
