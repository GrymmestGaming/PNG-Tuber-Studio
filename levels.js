// The level bands of each voice, the gate mark, the warnings and the test buttons.

import { $, live, queueSave, state, toast } from './app.js';
import { refreshLabels, updateMarks } from './controls.js';
import { renderTestButtons, renderVoiceMarks } from './meters.js';
import { renderFrames } from './render.js';
import { EXTRA_VOICES, clampLevels } from './settings.js';
import { clamp, esc, num } from './util.js';
import { commitBands, enabledLevels, voiceBands, voiceGate, voiceLevels } from './voices.js';

const pctText = (level) => Math.round(level.from * 100) + '–' + Math.round(level.to * 100) + '%';

// Each level row opens and closes with a small arrow on the right. A level that
// is off starts folded. Turning a level on opens its row, and turning it off
// folds it again. The app remembers a row that the user folded or opened.
const LEVEL_OPEN_KEY = 'pngtuber-level-open';

function readLevelOpen() {
  try {
    return JSON.parse(localStorage.getItem(LEVEL_OPEN_KEY) || '{}') || {};
  } catch {
    return {};
  }
}

function writeLevelOpen(map) {
  try {
    localStorage.setItem(LEVEL_OPEN_KEY, JSON.stringify(map));
  } catch { /* no storage */ }
}

function levelOpenKey(listId, levelId) {
  return listId + ':' + levelId;
}

function levelIsOpen(map, listId, levelId, on) {
  const key = levelOpenKey(listId, levelId);
  return Object.prototype.hasOwnProperty.call(map, key) ? !!map[key] : !!on;
}

function setLevelOpen(listId, levelId, open) {
  const map = readLevelOpen();
  map[levelOpenKey(listId, levelId)] = !!open;
  writeLevelOpen(map);
}

// The letter or letters on a band handle. It is the first letter of the level
// name: W, T, L, Y, S. If two levels that are on start with the same letter, the
// handles use two letters instead, so the two pairs can be told apart.
export function levelTags(levels) {
  const on = levels.filter((level) => level.enabled !== false);
  const first = {};
  on.forEach((level) => {
    const key = String(level.name || '').trim().charAt(0).toUpperCase() || '?';
    first[key] = (first[key] || 0) + 1;
  });
  const used = new Set();
  const tags = {};
  on.forEach((level) => {
    const name = String(level.name || '').trim();
    const key = name.charAt(0).toUpperCase() || '?';
    let tag = key;
    if (first[key] > 1 && name.length > 1) {
      tag = name.charAt(0).toUpperCase() + name.charAt(1).toLowerCase();
    }
    if (used.has(tag)) {
      let n = 2;
      while (used.has(tag + n)) n++;
      tag = tag + n;
    }
    used.add(tag);
    tags[level.id] = tag;
  });
  return tags;
}

// Draw the bands of one meter. Each band has two invisible grab zones at its
// ends. When a grab zone is pressed, a small triangle appears above that end,
// with the letter of the level above it. The triangle at the other end of the
// same band lights up too, so the pair shows. The numbers stay on the From and
// To sliders in the panel.
export function paintBands(marksId, levels, voice) {
  const marks = $(marksId);
  if (!marks) return;
  const box = marks.closest('.meterBox');
  const gizmos = box ? box.querySelector('.gizmos') : null;
  const tags = levelTags(levels);
  marks.innerHTML = '';
  if (gizmos) gizmos.innerHTML = '';
  const on = levels.filter((level) => level.enabled !== false);
  on.forEach((level) => {
    const band = document.createElement('div');
    band.className = 'band';
    band.dataset.level = level.id;
    band.title = level.name;
    marks.appendChild(band);
  });
  on.forEach((level) => {
    ['from', 'to'].forEach((edge) => {
      const handle = document.createElement('div');
      handle.className = 'bandHandle ' + edge;
      handle.dataset.level = level.id;
      handle.dataset.edge = edge;
      handle.title = level.name + (edge === 'from' ? ' start' : ' end') + '. Drag to move.';
      handle.addEventListener('pointerdown', (event) => startBandDrag(event, handle, levels, voice));
      marks.appendChild(handle);
      if (!gizmos) return;
      const gizmo = document.createElement('div');
      gizmo.className = 'bandGizmo ' + edge;
      gizmo.dataset.level = level.id;
      gizmo.dataset.edge = edge;
      const tri = document.createElement('span');
      tri.className = 'gizmoTri';
      gizmo.appendChild(tri);
      const letter = document.createElement('span');
      letter.className = 'gizmoLetter';
      letter.textContent = tags[level.id] || '?';
      gizmo.appendChild(letter);
      gizmos.appendChild(gizmo);
    });
  });
  placeBands(marks, levels);
}

// Move the bands, their grab zones and the triangles to match the numbers.
function placeBands(marks, levels) {
  const box = marks.closest('.meterBox');
  const gizmos = box ? box.querySelector('.gizmos') : null;
  levels.forEach((level) => {
    if (level.enabled === false) return;
    const band = marks.querySelector('.band[data-level="' + level.id + '"]');
    if (band) {
      band.style.left = (level.from * 100) + '%';
      band.style.width = Math.max(0.5, (level.to - level.from) * 100) + '%';
    }
    ['from', 'to'].forEach((edge) => {
      const value = edge === 'from' ? level.from : level.to;
      const handle = marks.querySelector('.bandHandle.' + edge + '[data-level="' + level.id + '"]');
      if (handle) handle.style.left = (value * 100).toFixed(2) + '%';
      if (!gizmos) return;
      const gizmo = gizmos.querySelector('.bandGizmo.' + edge + '[data-level="' + level.id + '"]');
      if (gizmo) gizmo.style.left = (value * 100).toFixed(2) + '%';
    });
  });
}

// Show the triangle of the end that is dragged, and light up the triangle at
// the other end of the same band as its pair.
function showBandGizmos(marks, levelId, edge) {
  const box = marks.closest('.meterBox');
  const gizmos = box ? box.querySelector('.gizmos') : null;
  if (!gizmos) return;
  gizmos.querySelectorAll('.bandGizmo').forEach((gizmo) => {
    const mine = gizmo.dataset.level === levelId;
    const active = mine && gizmo.dataset.edge === edge;
    const pair = mine && !active;
    gizmo.classList.toggle('show', active || pair);
    gizmo.classList.toggle('active', active);
    gizmo.classList.toggle('pair', pair);
  });
}

function hideBandGizmos(marks) {
  const box = marks.closest('.meterBox');
  const gizmos = box ? box.querySelector('.gizmos') : null;
  if (!gizmos) return;
  gizmos.querySelectorAll('.bandGizmo').forEach((gizmo) => {
    gizmo.classList.remove('show', 'active', 'pair');
  });
}

// The From and To sliders and numbers of one list follow a handle that moved.
function syncLevelRows(listId, levels) {
  const list = $(listId);
  if (!list) return;
  levels.forEach((level) => {
    const row = list.querySelector('.levelEditor[data-level="' + level.id + '"]');
    if (!row) return;
    const fromEl = row.querySelector('.levelFromRange');
    const toEl = row.querySelector('.levelToRange');
    const fromVal = row.querySelector('.fromVal');
    const toVal = row.querySelector('.toVal');
    const pct = row.querySelector('.levelPct');
    if (fromEl) fromEl.value = (level.from * 100).toFixed(1);
    if (toEl) toEl.value = (level.to * 100).toFixed(1);
    if (fromVal) fromVal.textContent = Math.round(level.from * 100);
    if (toVal) toVal.textContent = Math.round(level.to * 100);
    if (pct) pct.textContent = level.enabled === false ? 'Off' : pctText(level);
  });
}

// A handle moves in steps of half a percent, like the sliders. The bands keep
// their order, so one band cannot pass another.
function startBandDrag(event, handle, levels, voice) {
  if (event.button && event.button !== 0) return;
  event.preventDefault();
  const marks = handle.parentElement;
  const meter = marks && marks.parentElement;
  const level = levels.find((l) => l.id === handle.dataset.level);
  if (!meter || !level) return;
  const edge = handle.dataset.edge;
  const listId = voice > 1 ? 'levelList' + voice : 'levelList';
  showBandGizmos(marks, level.id, edge);
  const move = (e) => {
    const rect = meter.getBoundingClientRect();
    const x = clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    const v = Math.round(x * 200) / 200;
    if (edge === 'from') level.from = clamp(v, 0.02, 0.98);
    else level.to = clamp(v, 0.04, 1);
    clampLevels(levels);
    commitBands(levels, voice);
    live.currentLevel = null;
    placeBands(marks, levels);
    syncLevelRows(listId, levels);
    queueSave();
  };
  const end = () => {
    handle.removeEventListener('pointermove', move);
    handle.removeEventListener('pointerup', end);
    handle.removeEventListener('pointercancel', end);
    hideBandGizmos(marks);
    // Draw the handles again from the saved numbers, ready for the next drag.
    if (voice > 1) renderVoiceMarks(voice);
    else updateMarks();
    queueSave();
  };
  try {
    handle.setPointerCapture(event.pointerId);
  } catch { /* no pointer capture */ }
  handle.addEventListener('pointermove', move);
  handle.addEventListener('pointerup', end);
  handle.addEventListener('pointercancel', end);
}

// The noise gate line on a meter can be dragged with the mouse, like a band
// edge. A teal triangle with the word "Gate" shows while you drag. The Gate
// level slider in the card moves with it.
function wireGateDrag() {
  const mark = $('gateMark');
  if (mark && !mark.dataset.gateWired) {
    mark.dataset.gateWired = '1';
    mark.addEventListener('pointerdown', (event) => startGateDrag(event, mark, 1));
  }
  EXTRA_VOICES.forEach((voice) => {
    const voiceMark = $('voice' + voice + 'GateMark');
    if (!voiceMark || voiceMark.dataset.gateWired) return;
    voiceMark.dataset.gateWired = '1';
    voiceMark.addEventListener('pointerdown', (event) => startGateDrag(event, voiceMark, voice));
  });
}

function startGateDrag(event, mark, voice) {
  if (event.button && event.button !== 0) return;
  event.preventDefault();
  const meter = mark.parentElement;
  const box = mark.closest('.meterBox');
  const gizmos = box ? box.querySelector('.gizmos') : null;
  if (!meter) return;
  let gizmo = null;
  if (gizmos) {
    gizmo = document.createElement('div');
    gizmo.className = 'bandGizmo gateGizmo show active';
    const tri = document.createElement('span');
    tri.className = 'gizmoTri';
    gizmo.appendChild(tri);
    const letter = document.createElement('span');
    letter.className = 'gizmoLetter';
    letter.textContent = 'Gate';
    gizmo.appendChild(letter);
    gizmos.appendChild(gizmo);
  }
  const show = (level) => {
    const pct = (level * 100).toFixed(1) + '%';
    mark.style.left = pct;
    mark.title = 'Noise gate at ' + Math.round(level * 100) + '%';
    if (gizmo) gizmo.style.left = pct;
  };
  const move = (e) => {
    const rect = meter.getBoundingClientRect();
    const x = clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    // The Gate level slider goes from 0 to 30, in steps of one percent.
    const value = clamp(Math.round(x * 100), 0, 30);
    const level = value / 100;
    if (voice > 1) {
      state.voices[voice] = { ...(state.voices[voice] || {}), gate: { ...voiceGate(voice), level } };
      const slider = $('voice' + voice + 'Gate');
      const out = $('voice' + voice + 'GateVal');
      if (slider) slider.value = String(value);
      if (out) out.textContent = value + '%';
    } else {
      state.mic.gate = { ...(state.mic.gate || { on: true }), level };
      const slider = $('gateLevel');
      const out = $('gateLevelVal');
      if (slider) slider.value = String(value);
      if (out) out.textContent = value + '%';
    }
    show(level);
    queueSave();
  };
  const end = () => {
    mark.removeEventListener('pointermove', move);
    mark.removeEventListener('pointerup', end);
    mark.removeEventListener('pointercancel', end);
    if (gizmo && gizmo.parentElement) gizmo.remove();
    queueSave();
  };
  const startLevel = voice > 1
    ? num(voiceGate(voice).level, 0)
    : num(state.mic && state.mic.gate && state.mic.gate.level, 0);
  show(startLevel);
  try {
    mark.setPointerCapture(event.pointerId);
  } catch { /* no pointer capture */ }
  mark.addEventListener('pointermove', move);
  mark.addEventListener('pointerup', end);
  mark.addEventListener('pointercancel', end);
}

export function renderLevels() {
  wireGateDrag();
  renderLevelsInto('levelList', state.levels, 1);
  EXTRA_VOICES.forEach((voice) => {
    // A person's card shows all four numbers for that person.
    renderLevelsInto('levelList' + voice, voiceBands(voice), voice);
    renderTestRow(voice);
    renderVoiceMarks(voice);
  });
  updateMarks();
  renderTestButtons();
  renderLevelWarn();
}

// A low first band with the gate off is the usual reason an avatar talks by
// itself: a fan or a keyboard is enough to open the mouth. The card says it in
// plain words, with the number that is set.
export function renderLevelWarn() {
  const el = $('levelWarn');
  if (!el) return;
  const first = enabledLevels().slice().sort((a, b) => a.from - b.from)[0];
  const gate = state.mic && state.mic.gate;
  const text = first && !(gate && gate.on) && first.from < 0.2
    ? 'Low start: ' + first.name + ' opens at ' + Math.round(first.from * 100)
      + ' % and the noise gate is off. Room noise can move the mouth. Turn the gate on, or start '
      + first.name + ' higher.'
    : '';
  if (!text) {
    el.textContent = '';
    el.className = 'hint is-hidden';
    return;
  }
  el.textContent = text;
  el.className = 'hint bad';
}

// One level editor for one person. levelList holds voice 1, levelList2 to
// levelList4 the three cables. The on/off switch is shared, so it is written to
// state.levels from every list. From, To, Bounce and Shake belong to the person
// of that list.
function renderLevelsInto(listId, levels, voice) {
  const list = $(listId);
  if (!list) return;
  list.innerHTML = '';
  const openMap = readLevelOpen();
  levels.forEach((level) => {
    const shared = state.levels.find((l) => l.id === level.id) || level;
    const on = shared.enabled !== false;
    const open = levelIsOpen(openMap, listId, level.id, on);
    const row = document.createElement('div');
    row.className = 'levelEditor' + (on ? '' : ' off') + (open ? '' : ' folded');
    row.dataset.level = level.id;
    row.innerHTML = `
      <div class="levelHead">
        <label class="levelToggle" title="Use this level">
          <input type="checkbox" class="levelOn"${on ? ' checked' : ''}>
        </label>
        <input class="levelNameInput" maxlength="12" value="${esc(level.name)}" title="Rename this level">
        <b class="levelPct">${on ? pctText(level) : 'Off'}</b>
        <button type="button" class="levelArrow" aria-expanded="${open ? 'true' : 'false'}" title="${open ? 'Fold this level' : 'Open this level'}">${open ? '▾' : '▸'}</button>
      </div>
      <div class="levelSliders">
        <label class="rangeLine">
          <span>From</span>
          <input type="range" class="levelFromRange" min="2" max="98" step="0.5" value="${(level.from * 100).toFixed(1)}"${on ? '' : ' disabled'}>
          <b class="rangeVal fromVal">${Math.round(level.from * 100)}</b>
        </label>
        <label class="rangeLine">
          <span>To</span>
          <input type="range" class="levelToRange" min="4" max="100" step="0.5" value="${(level.to * 100).toFixed(1)}"${on ? '' : ' disabled'}>
          <b class="rangeVal toVal">${Math.round(level.to * 100)}</b>
        </label>
        <label class="rangeLine">
          <span>Bounce</span>
          <input type="range" class="levelBounceRange" min="0" max="40" step="1" value="${Math.round(num(level.bounce, 16))}"${on ? '' : ' disabled'}>
          <b class="rangeVal bounceVal">${Math.round(num(level.bounce, 16))}</b>
        </label>
        <label class="rangeLine">
          <span>Shake</span>
          <input type="range" class="levelShakeRange" min="0" max="16" step="1" value="${Math.round(num(level.shake, 0))}"${on ? '' : ' disabled'}>
          <b class="rangeVal shakeVal">${Math.round(num(level.shake, 0))}</b>
        </label>
        <label class="rangeLine">
          <span>Dark</span>
          <input type="range" class="levelDarkRange" min="0" max="100" step="1" value="${Math.round(num(level.dark, 0))}"${on ? '' : ' disabled'}>
          <b class="rangeVal darkVal">${Math.round(num(level.dark, 0))}%</b>
        </label>
      </div>`;
    // The name of a level belongs to everybody, so all four lists read it from
    // the shared level. The list is drawn again when the box is left.
    const arrow = row.querySelector('.levelArrow');
    if (arrow) {
      arrow.addEventListener('click', (event) => {
        event.preventDefault();
        const next = row.classList.contains('folded');
        row.classList.toggle('folded', !next);
        arrow.textContent = next ? '▾' : '▸';
        arrow.setAttribute('aria-expanded', next ? 'true' : 'false');
        arrow.title = next ? 'Fold this level' : 'Open this level';
        setLevelOpen(listId, level.id, next);
      });
    }

    const nameEl = row.querySelector('.levelNameInput');
    if (nameEl) {
      const applyName = () => {
        const text = nameEl.value.trim().slice(0, 12);
        if (!text) return false;
        shared.name = text;
        level.name = text;
        return true;
      };
      nameEl.addEventListener('input', () => {
        if (!applyName()) return;
        refreshLabels();
        renderTestButtons();
        queueSave();
      });
      nameEl.addEventListener('change', () => {
        if (!applyName()) {
          nameEl.value = shared.name || 'Level';
          return;
        }
        renderLevels();
        renderFrames();
        queueSave();
      });
    }

    const toggle = row.querySelector('.levelOn');
    const fromEl = row.querySelector('.levelFromRange');
    const toEl = row.querySelector('.levelToRange');
    const bounceEl = row.querySelector('.levelBounceRange');
    const shakeEl = row.querySelector('.levelShakeRange');
    const darkEl = row.querySelector('.levelDarkRange');
    const fromVal = row.querySelector('.fromVal');
    const toVal = row.querySelector('.toVal');
    const bounceVal = row.querySelector('.bounceVal');
    const shakeVal = row.querySelector('.shakeVal');
    const darkVal = row.querySelector('.darkVal');
    const pct = row.querySelector('.levelPct');

    toggle.addEventListener('change', () => {
      shared.enabled = toggle.checked;
      // A level that turns on opens by itself; one that turns off folds.
      setLevelOpen(listId, level.id, toggle.checked);
      clampLevels(state.levels);
      live.currentLevel = null;
      renderLevels();
      renderFrames();
      queueSave();
      toast(shared.enabled ? level.name + ' is on.' : level.name + ' is off. It needs no pictures.');
    });

    // The two sliders move in steps of half a percent, so a small move is easy.
    fromEl.addEventListener('input', () => {
      level.from = parseFloat(fromEl.value) / 100;
      clampLevels(levels);
      commitBands(levels, voice);
      fromEl.value = (level.from * 100).toFixed(1);
      toEl.value = (level.to * 100).toFixed(1);
      fromVal.textContent = Math.round(level.from * 100);
      toVal.textContent = Math.round(level.to * 100);
      pct.textContent = pctText(level);
      live.currentLevel = null;
      updateMarks();
      queueSave();
    });

    toEl.addEventListener('input', () => {
      level.to = parseFloat(toEl.value) / 100;
      clampLevels(levels);
      commitBands(levels, voice);
      fromEl.value = (level.from * 100).toFixed(1);
      toEl.value = (level.to * 100).toFixed(1);
      fromVal.textContent = Math.round(level.from * 100);
      toVal.textContent = Math.round(level.to * 100);
      pct.textContent = pctText(level);
      live.currentLevel = null;
      updateMarks();
      queueSave();
    });
    // Bounce and shake stay with the level, so they are shared by every voice,
    // like the on/off switch.
    if (bounceEl) {
      bounceEl.addEventListener('input', () => {
        const v = clamp(parseInt(bounceEl.value, 10) || 0, 0, 40);
        if (voice === 1) shared.bounce = v;
        level.bounce = v;
        if (voice !== 1) commitBands(levels, voice);
        bounceVal.textContent = String(v);
        queueSave();
      });
    }

    if (shakeEl) {
      shakeEl.addEventListener('input', () => {
        const v = clamp(parseInt(shakeEl.value, 10) || 0, 0, 16);
        if (voice === 1) shared.shake = v;
        level.shake = v;
        if (voice !== 1) commitBands(levels, voice);
        shakeVal.textContent = String(v);
        queueSave();
      });
    }

    // Dark belongs to this person's level, like Bounce and Shake.
    if (darkEl) {
      darkEl.addEventListener('input', () => {
        const v = clamp(parseInt(darkEl.value, 10) || 0, 0, 100);
        if (voice === 1) shared.dark = v;
        level.dark = v;
        if (voice !== 1) commitBands(levels, voice);
        darkVal.textContent = v + '%';
        queueSave();
      });
    }

    list.appendChild(row);
  });
}

export function playTest(level) {
  live.testLevel = clamp((level.from + level.to) / 2, 0.05, 1);
  clearTimeout(live.testTimer);
  live.testTimer = setTimeout(() => { live.testLevel = 0; }, 900);
}

// Test buttons for one extra voice. The picture shows in that voice's avatar
// window, because the studio has no preview of it.
function renderTestRow(voice) {
  const row = $('testRow' + voice);
  if (!row) return;
  row.innerHTML = '';
  voiceBands(voice).filter((level) => level.enabled !== false).forEach((level) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn tiny';
    btn.textContent = 'Test ' + level.name;
    btn.title = 'Show the ' + level.name + ' picture on avatar ' + voice;
    btn.addEventListener('click', () => {
      if (window.desktop && typeof window.desktop.testLevel === 'function') window.desktop.testLevel(voice, level.id);
      else toast('The test shows in the desktop app.', true);
    });
    row.appendChild(btn);
  });
}

// A test level picked in the studio arrives here, in the second avatar window.
export function playTestId(levelId) {
  const level = voiceLevels().find((l) => l.id === levelId);
  if (level) playTest(level);
}
