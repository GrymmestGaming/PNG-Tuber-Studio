// The small volume meters and watch lines in the voice cards.

import { EXTRA_VOICES } from './settings.js';
import { clamp, num } from './util.js';
import { $, link, live, personName, state, voiceNo } from './app.js';
import { playTest } from './levels.js';
import { enabledLevels, voiceBands, voiceGate } from './voices.js';

/* ---------- live meters of the extra voices ---------- */

// The studio cannot hold a second stream on the same cable, so each avatar
// window sends its level here. The lines below draw that level and say what is
// wrong when nothing arrives.
export const voiceLive = {};

// The band a level sits in, so the meter reads the same name as the bands.
function bandNameAt(voice, level) {
  const hit = voiceBands(voice).find((band) => band.enabled !== false
    && level >= band.from && level <= band.to);
  return hit ? hit.name : 'Rest';
}

export function paintVoiceMeter(voice) {
  const live = voiceLive[voice];
  const level = live ? clamp(num(live.level, 0), 0, 1) : 0;
  const fill = $('voice' + voice + 'Fill');
  if (fill) fill.style.width = (level * 100).toFixed(1) + '%';
  const value = $('voice' + voice + 'MeterValue');
  if (value) value.textContent = Math.round(level * 100) + '%';
  const name = $('voice' + voice + 'MeterName');
  if (name) name.textContent = bandNameAt(voice, level);
}

// Bands and the gate line under the meter of one card.
export function renderVoiceMarks(voice) {
  const marks = $('voice' + voice + 'Marks');
  if (!marks) return;
  marks.innerHTML = '';
  voiceBands(voice).filter((level) => level.enabled !== false).forEach((level) => {
    const band = document.createElement('div');
    band.className = 'band';
    band.style.left = (level.from * 100) + '%';
    band.style.width = Math.max(1.5, (level.to - level.from) * 100) + '%';
    band.title = level.name + ': ' + Math.round(level.from * 100) + '% to ' + Math.round(level.to * 100) + '%';
    marks.appendChild(band);
  });
  const gate = $('voice' + voice + 'GateMark');
  if (gate) {
    const g = voiceGate(voice);
    gate.classList.toggle('off', !g.on);
    gate.style.left = (clamp(num(g.level, 0), 0, 1) * 100).toFixed(1) + '%';
  }
}

export function paintVoiceWatch(voice) {
  const line = $('voice' + voice + 'Watch');
  if (!line) return;
  const on = !!(state.voices[voice] && state.voices[voice].on);
  const live = voiceLive[voice];
  // The name the streamer gave the person, so the line reads "Listening to Alan".
  const label = personName(voice);
  let text = '';
  let warn = false;
  if (!on) {
    text = label.charAt(0).toUpperCase() + label.slice(1) + ' is off.';
  } else if (!link.personInSlot(voice) && !(state.voices[voice] && state.voices[voice].device)) {
    // An extra voice never uses the system default mic, because that is often
    // voice 1's own mic. So it stays still until its own input is picked.
    text = 'Pick an input for ' + label + '. The avatar sits still until then.';
    warn = true;
  } else if (!live || !live.at) {
    text = 'Waiting for avatar ' + voice + ' to open…';
    warn = Date.now() - (live && live.first ? live.first : Date.now()) > 6000;
  } else if (live.status === 'hidden') {
    text = 'Avatar ' + voice + ' is hidden. Its meter is paused.';
  } else if (live.status === 'muted') {
    text = 'Mic ' + voice + ' is closed.';
  } else if (Date.now() - live.at > 2500) {
    text = 'Avatar ' + voice + ' is not answering. Switch ' + label + ' off and on.';
    warn = true;
  } else if (live.max < 0.02 && Date.now() - (live.first || live.at) > 15000) {
    text = 'No sound from ' + label + ' yet. Check that input in Windows.';
    warn = true;
  } else {
    text = 'Listening to ' + label + '.';
  }
  if (line.textContent !== text) line.textContent = text;
  line.classList.toggle('bad', warn);
}

export function receiveVoiceLevel(voice, level, status) {
  if (!EXTRA_VOICES.includes(voice)) return;
  const live = voiceLive[voice] || (voiceLive[voice] = { level: 0, status: '', at: 0, max: 0, first: Date.now() });
  const next = clamp(num(level, 0), 0, 1);
  live.level = next;
  live.status = String(status || 'live');
  live.at = Date.now();
  if (next > live.max) live.max = next;
  paintVoiceMeter(voice);
  paintVoiceWatch(voice);
}

export function renderTestButtons() {
  const row = $('testRow');
  row.innerHTML = '';
  enabledLevels().forEach((level) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn tiny';
    btn.textContent = 'Test ' + level.name;
    btn.title = 'Show the ' + level.name + ' picture without a mic';
    btn.addEventListener('click', () => playTest(level));
    row.appendChild(btn);
  });
}

// The input this window listens to. An extra avatar uses the device picked for it.
export function currentDevice() {
  if (voiceNo > 1) return (state.voices[voiceNo] && state.voices[voiceNo].device) || '';
  const select = $('deviceSelect');
  return select ? select.value : '';
}

// Tell the main process which avatar windows are wanted.
const lastVoiceOn = {};
export function applyVoices() {
  if (!(window.desktop && typeof window.desktop.setVoice === 'function')) return;
  EXTRA_VOICES.forEach((voice) => {
    const on = !!(state.voices[voice] && state.voices[voice].on);
    if (on === lastVoiceOn[voice]) return;
    lastVoiceOn[voice] = on;
    window.desktop.setVoice(voice, on);
  });
}

// Tell the shell how many senders to run, their names and the frame rate.
// A copy of the app without the addon simply ignores this.
let lastSpout = '';
export function applySpout() {
  const spout = state.spout || {};
  const config = { on: !!spout.on, fps: spout.fps || 25, names: spout.names || {} };
  const text = JSON.stringify(config);
  if (text === lastSpout) return;
  lastSpout = text;
  if (window.desktop && typeof window.desktop.setSpout === 'function') {
    window.desktop.setSpout(config);
  }
}

// Keep the avatar window above other windows, or let a game cover it.
let lastOnTop = null;
export function applyWindowPrefs() {
  const onTop = !(state.window && state.window.onTop === false);
  if (onTop === lastOnTop) return;
  lastOnTop = onTop;
  if (window.desktop && typeof window.desktop.setAvatarOnTop === 'function') {
    window.desktop.setAvatarOnTop(onTop);
  }
}
