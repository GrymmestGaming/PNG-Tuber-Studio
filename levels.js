// The level bands of each voice, the gate mark, the warnings and the test buttons.

import { $, live, queueSave, state, toast } from './app.js';
import { refreshLabels, updateMarks } from './controls.js';
import { renderTestButtons, renderVoiceMarks } from './meters.js';
import { renderFrames } from './render.js';
import { EXTRA_VOICES, clampLevels } from './settings.js';
import { clamp, esc, num } from './util.js';
import { commitBands, enabledLevels, voiceBands, voiceLevels } from './voices.js';

const pctText = (level) => Math.round(level.from * 100) + '–' + Math.round(level.to * 100) + '%';

export function renderLevels() {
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
  levels.forEach((level) => {
    const shared = state.levels.find((l) => l.id === level.id) || level;
    const on = shared.enabled !== false;
    const row = document.createElement('div');
    row.className = 'levelEditor' + (on ? '' : ' off');
    row.innerHTML = `
      <div class="levelHead">
        <label class="levelToggle" title="Use this level">
          <input type="checkbox" class="levelOn"${on ? ' checked' : ''}>
        </label>
        <input class="levelNameInput" maxlength="12" value="${esc(level.name)}" title="Rename this level">
        <b class="levelPct">${on ? pctText(level) : 'Off'}</b>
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
