import { createLink } from './link.js';
import { clamp, num, esc, makeId } from './util.js';
import { ISSUES_LINK, playEasterEgg } from './egg.js';
import { applyBackground, renderBackgroundUI, setBackground } from './background.js';
import { applySpout, applyVoices, applyWindowPrefs, currentDevice, paintVoiceMeter, paintVoiceWatch, receiveVoiceLevel, renderTestButtons, renderVoiceMarks, voiceLive } from './meters.js';
import { activePose, commitBands, enabledLevels, firstIdle, isPictureModel, pickLevel, talkLevel, topLevel, voiceAnim, voiceBands, voiceGain, voiceGate, voiceLevels, voiceModel } from './voices.js';
import { exportSetup, hasArt, importSetup } from './setupfile.js';
import { renderBackups, restoreBackup, saveBackup } from './backups.js';
import { bandsFromVoice, calibrateLevels } from './calibration.js';
import { calibrateVoice } from './extras.js';
import { REMOTE_LEVEL_MAX_AGE, audio, receiveRemoteLevel, setDevicePick, startMic, stopMic } from './audio.js';
import { applyHotkeys, keyLabel, renderAll, renderHotkeys, showHotkeyStatus } from './hotkeys.js';
import { applyPixelArt, fillFramesGrid, modelForVoice, renderArt, renderFrames, renderModelList, renderModelSlot, renderPoses, selectPose, sendAvatarName } from './render.js';
import { rawLevel, startLoop, stopLoop } from './loop.js';
import { applySavedModels, forgetPersonInSlot, modelNameOf, renderPeopleCard, savePersonInSlot, savedPersonIn } from './people.js';
import { setCardOpen, setupCardToggles } from './cards.js';
import { publishLink, renderVoiceCards, syncLinkLines, syncVoices } from './voicecards.js';
import { showUpdateStatus } from './updates.js';
import { refreshLabels, syncControls, updateMarks, wireControls } from './controls.js';
import { startApp } from './start.js';
// Older modules import these from this file, so they stay on offer here.
export { renderPeopleCard, renderVoiceCards, setCardOpen, syncControls, syncLinkLines };
import { ALL_VOICES, EXTRA_VOICES, KEY_ACTIONS, LEVELS, MAX_MODELS, MAX_PEOPLE, MODEL_SLOTS, PIC_SIZES, STARTER_MODELS, assignSlots, buildLevels, builtinById, clampLevels, defaultKeys, defaultState, isAppModel, modelSlotOf, normaliseFrames, normaliseModel, normaliseState } from './settings.js';
import { PIC_MISSING, PIC_PREFIX, fileToDataUrl, isAnimatedWebp, isMissingPic, loadImage, picClear, picGet, picId, picIdsIn, picPrune, picPut, picturesBack, picturesOut, readAsDataURL } from './pictures.js';

export const $ = (id) => document.getElementById(id);

export const STORE_KEY = 'pngtuber-studio-v1';
const PAGE_PARAMS = new URLSearchParams(location.search);
export const overlayMode = PAGE_PARAMS.has('overlay');
// Voice 1 is your own mic. Voices 2, 3 and 4 are three virtual cables: one cable
// carries one more person. Each avatar window loads with ?voice=3 and reads that
// voice's own device, gain, bands and model from the one saved setup.
// The Discord Link is a separate program that says who is talking in a Discord
// call. The app works without it, so a missing Link is silent.
export const link = createLink(() => publishLink());
// The Link sends talking or quiet, never a loudness. A mouth that sits wide open
// for a whole sentence looks wrong, so this window makes a movement of its own
// inside these two numbers, the way a voice would.
const LINK_TALK_LOW = 0.45;
const LINK_TALK_HIGH = 0.9;
let linkOwned = false;
export let linkSpeaking = false;
let linkWobble = 0.6;
let linkWobbleAt = 0;

// The level a linked person gives this window, or -1 when this window is not
// linked and must use its own cable as before.
export function linkLevel(now) {
  if (!linkOwned) return -1;
  if (!linkSpeaking) return 0;
  if (now >= linkWobbleAt) {
    linkWobbleAt = now + 70 + Math.random() * 90;
    linkWobble = LINK_TALK_LOW + Math.random() * (LINK_TALK_HIGH - LINK_TALK_LOW);
  }
  return linkWobble;
}
export const voiceNo = (() => {
  const n = Number(PAGE_PARAMS.get('voice'));
  return ALL_VOICES.includes(n) ? n : 1;
})();
// Each level is a range of volume, not one point: Talk from 20 % to 70 %.
// A level opens only while the volume is inside its range, so a short loud
// word does not jump to a higher level. The app starts with two bands: Talk and
// Loud (the shout). Whisper, Yell and Scream start off, because most models have
// no pictures for them. Turn them on in the Mic levels card when they are
// needed.
// Bounce and shake belong to each level, not to the whole app, so a shout can
// shake more than a word. Bounce lifts the picture, in pixels. Shake moves and
// tilts it, in pixels.
// Dark belongs to each level too. It says how dark the picture sits while that
// level is on, in percent: 0 is full light, 100 is very dark. So Whisper can sit
// dark and Loud can be bright.
// One key per action, saved with the setup. A pose and a model each get a direct
// key, so the number pad stays free for the game. Every voice gets its own mic
// key, its own avatar key and its own eight pose keys, so one key never moves the
// wrong avatar. The pose names keep their letters: A for voice 2, B for voice 3
// and C for voice 4. Voice 1 keeps the plain names.
// Send a line to the log file in the desktop app. In a plain browser it does nothing.
export function logToFile(text) {
  if (window.desktop && typeof window.desktop.log === 'function') window.desktop.log(text);
}

export function frameSlots() {
  const slots = [
    { key: 'idle', title: 'Rest', sub: 'eyes open, mouth closed' },
    { key: 'blink', title: 'Rest blink', sub: 'eyes closed, mouth closed' },
  ];
  // A level that is off needs no pictures and adds no slots.
  state.levels.filter((level) => level.enabled !== false).forEach((level) => {
    slots.push({ key: level.id, title: level.name, sub: 'mouth open' });
    slots.push({ key: level.id + 'Blink', title: level.name + ' blink', sub: 'eyes closed', optional: true });
  });
  return slots;
}

export async function loadState() {
  let lean = null;
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) lean = JSON.parse(raw);
  } catch {
    lean = null;
  }
  if (!lean) {
    // First start of the app: open with the demo sheep that ships with it.
    // The OBS overlay page keeps its own empty setup instead.
    if (!overlayMode) {
      try {
        const res = await fetch('demo-setup.json', { cache: 'no-store' });
        if (res.ok) {
          const demo = await res.json();
          return ensureShownModel(normaliseState(demo && demo.state ? demo.state : demo));
        }
      } catch (err) {
        console.error(err);
      }
    }
    return defaultState();
  }
  let full = lean;
  try {
    full = await picturesBack(lean);
  } catch (err) {
    console.error(err);
  }
  return ensureShownModel(normaliseState(full));
}

// A model with no picture draws nothing, so the app would open on an empty
// stage. Fall back to the starter sheep, then to any model that has a picture.
function ensureShownModel(sample) {
  const models = sample.models || [];
  if (!models.length) return sample;
  const pick = models.find((m) => m.id === sample.activeModel);
  if (pick && modelHasArt(pick)) return sample;
  const sheep = models.find((m) => m.id === 'm1' && modelHasArt(m));
  const shown = sheep || models.find(modelHasArt) || models[0];
  if (shown) sample.activeModel = shown.id;
  return sample;
}

export let state = defaultState();
// The live values that more than one file changes. Each file reads and writes
// them here, so an import never needs to change.
export const live = {
  currentLevel: null, testLevel: 0, testTimer: null, mouthState: 'closed', eyesClosed: false,
  lastTs: performance.now(), lastStatus: '', paused: false,
  micOn: false, micMuted: false, remoteLevel: -1, remoteLevelAt: 0,
  shownModelId: null,
};

// A setup file or a backup replaces the whole state. A module cannot change a
// name it imported, so it asks this function to do it.
export function replaceState(next) {
  state = normaliseState(next);
  live.shownModelId = null;
  live.testLevel = 0;
}

// The shell says which Discord Link slot this person owns and if it is speaking.
export function setLinkSlot(owned, speaking) {
  linkOwned = !!owned;
  linkSpeaking = !!speaking;
}
export async function hydrateState() {
  state = await loadState();
  // An old copy of the sample pictures gets the stamped ones. One fetch, once.
  try {
    if (await upgradeSamplePictures() && !overlayMode) queueSave();
  } catch (err) {
    console.error(err);
  }
}

let saveTimer = null;
export function queueSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 250);
}

export async function saveNow() {
  clearTimeout(saveTimer);
  try {
    const { lean, pictures } = picturesOut(state);
    await picPut(pictures);
    localStorage.setItem(STORE_KEY, JSON.stringify(lean));
    // A picture that is still asked for by an id but did not come back from the
    // store must not be pruned away. One bad load would empty the whole store.
    const stored = new Set(pictures.map(([id]) => id));
    let allHere = true;
    picIdsIn(lean).forEach((id) => { if (!stored.has(id)) allHere = false; });
    if (allHere) await picPrune(stored).catch((err) => console.error(err));
    return true;
  } catch (err) {
    console.error(err);
    logToFile('Save failed: ' + (err && err.message ? err.message : err));
    toast('Could not save the setup. Check the free space on the disk.', true);
    return false;
  }
}

// A short message at the bottom of the studio. An action adds one button, for
// example Undo after a model is removed.
export function toast(message, isError, action) {
  const el = $('toast');
  el.textContent = message;
  el.classList.toggle('error', !!isError);
  if (action && action.label) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toastAction';
    btn.textContent = action.label;
    btn.addEventListener('click', () => {
      clearTimeout(toast.timer);
      el.classList.remove('show');
      action.run();
    });
    el.appendChild(btn);
  }
  el.classList.add('show');
  clearTimeout(toast.timer);
  const wait = action ? 8000 : isError ? 6000 : 3200;
  toast.timer = setTimeout(() => el.classList.remove('show'), wait);
}

// The models that come with the app and stay: the sample sheep in the m1 slot
// and the two drawings. Every other model is one the user can remove.
// A model draws something when it has the built-in art or its own picture.
function modelHasArt(model) {
  if (!model) return false;
  return !!builtinById(model.id) || isPictureModel(model);
}

export function modelInSlot(slot) {
  return state.models.find((model) => modelSlotOf(model) === slot) || null;
}

export function freeSlot() {
  for (let slot = 1; slot <= MODEL_SLOTS; slot += 1) if (!modelInSlot(slot)) return slot;
  return 0;
}

// Put a model in a slot. The model that held the slot takes the old one, or
// becomes a reserve when the other model had no slot.
export function setModelSlot(model, slot) {
  const next = Number(slot) || 0;
  const old = modelSlotOf(model);
  if (next === old) return;
  const holder = next ? modelInSlot(next) : null;
  model.slot = next || null;
  if (holder && holder.id !== model.id) holder.slot = old || null;
}

export function activeModel() {
  // An extra avatar draws its own model. Voice 1 draws the pick.
  if (voiceNo > 1) return voiceModel();
  return state.models.find((m) => m.id === state.activeModel) || state.models[0];
}

// Write one animation number for one person.
export function setVoiceAnim(voice, patch) {
  const v = state.voices[voice] || {};
  state.voices[voice] = { ...v, anim: { ...(v.anim || {}), ...patch } };
}

// The name the streamer gave a person, or a plain fallback.
export function personName(voice) {
  const name = String((state.voices[voice] && state.voices[voice].name) || '').trim();
  return name || 'voice ' + voice;
}

// The picture area inside one person's card. It edits that person's model, so
// three people can hold three different avatars, each edited in its own card.
export function renderVoicePictures(voice) {
  const poseList = $('voice' + voice + 'Poses');
  if (!poseList) return;
  const model = modelForVoice(voice);
  const pose = activePose(model);

  poseList.innerHTML = '';
  model.poses.forEach((p, i) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'poseChip' + (p.id === pose.id ? ' active' : '');
    // No key badge here: the number pad keys belong to the streamer's own
    // avatar. Each person's pose keys are set in the Hotkeys card.
    chip.innerHTML = `<span class="poseDot${p.frames.idle ? ' hasArt' : ''}"></span><span class="poseNameText">${esc(p.name || 'Pose')}</span>`;
    chip.title = 'Show ' + (p.name || 'this pose') + ' for ' + personName(voice);
    chip.addEventListener('click', () => {
      model.activePose = p.id;
      renderVoicePictures(voice);
      renderModelList();
      queueSave();
    });
    poseList.appendChild(chip);
  });

  if ($('voice' + voice + 'PoseCount')) $('voice' + voice + 'PoseCount').textContent = String(model.poses.length);
  if ($('voice' + voice + 'DeletePose')) $('voice' + voice + 'DeletePose').disabled = model.poses.length < 2;
  const poseName = $('voice' + voice + 'PoseName');
  if (poseName && document.activeElement !== poseName) poseName.value = pose.name;
  const bright = Math.round((num(model.brightness, 1) || 1) * 100);
  if ($('voice' + voice + 'Bright')) $('voice' + voice + 'Bright').value = bright;
  if ($('voice' + voice + 'BrightVal')) $('voice' + voice + 'BrightVal').textContent = bright + '%';

  const grid = $('voice' + voice + 'Frames');
  if (grid) {
    // The whole picture area is drawn again, so the new picture shows in its box
    // at once.
    fillFramesGrid(grid, model, pose, () => {
      renderVoicePictures(voice);
      renderModelList();
      queueSave();
    });
  }
}

// Take one pose away, but always keep one. The app asks first.
export function removePose(poseId) {
  const model = activeModel();
  if (model.poses.length < 2) return;
  const pose = model.poses.find((p) => p.id === poseId);
  if (!pose) return;
  if (!confirm('Are you sure you would like to remove the pose "' + (pose.name || 'Pose')
    + '" and its pictures?')) return;
  model.poses = model.poses.filter((p) => p.id !== poseId);
  if (model.activePose === poseId) model.activePose = model.poses[0].id;
  refreshModel();
  syncControls();
  queueSave();
  toast('Pose removed.');
}

// Dire Sheep is someone else's art, so the SAMPLE ONLY mark is painted into the
// sample pictures themselves, in demo-setup.json. It is part of the picture and
// no layer can land on a user's own character.
//
// A setup saved by an older build can still hold the old pictures, which had no
// stamp. These prints find them, and the stamped picture from the demo setup
// takes their place. The print is the length plus the first 40 letters, which is
// short to keep and enough to tell one picture from another.
const OLD_SAMPLE_PRINTS = {
  '215171:data:image/webp;base64,UklGRkh2AgBXRUJQV': 'idle',
  '246095:data:image/webp;base64,UklGRuLQAgBXRUJQV': 'blink',
  '2899191:data:image/webp;base64,UklGRp4tIQBXRUJQV': 'talk',
  '270391:data:image/webp;base64,UklGRhAYAwBXRUJQV': 'talkBlink',
  '4875467:data:image/webp;base64,UklGRn7LNwBXRUJQV': 'loud',
};

const samplePrint = (dataUrl) => (typeof dataUrl === 'string'
  ? dataUrl.length + ':' + dataUrl.slice(0, 40)
  : '');

async function upgradeSamplePictures() {
  const hits = [];
  (state.models || []).forEach((model) => (model.poses || []).forEach((pose) => {
    Object.keys(pose.frames || {}).forEach((key) => {
      const which = OLD_SAMPLE_PRINTS[samplePrint(pose.frames[key])];
      if (which) hits.push({ pose, key, which });
    });
  }));
  if (!hits.length) return false;
  try {
    const res = await fetch('demo-setup.json', { cache: 'no-store' });
    if (!res.ok) return false;
    const demo = await res.json();
    const root = demo && demo.state ? demo.state : demo;
    const sample = (root.models || []).find((model) => model.id === 'm1');
    const frames = (sample && sample.poses && sample.poses[0] && sample.poses[0].frames) || {};
    let changed = false;
    hits.forEach((hit) => {
      if (frames[hit.which]) {
        hit.pose.frames[hit.key] = frames[hit.which];
        changed = true;
      }
    });
    return changed;
  } catch (err) {
    console.error(err);
    return false;
  }
}

// Both the Models card and the Pictures card use this one path.
export function removeActiveModel() {
  const model = activeModel();
  if (isAppModel(model.id)) {
    toast('The models that come with the app stay. Remove a model you added.');
    return;
  }
  if (state.models.length < 2) return;
  if (!confirm('Are you sure you would like to remove the model "' + model.name
    + '" and its pictures?')) return;
  // Undo puts the same model back, with its pictures, in the same place.
  const before = { models: state.models.slice(), activeModel: state.activeModel };
  state.models = state.models.filter((m) => m.id !== model.id);
  state.activeModel = state.models[0].id;
  refreshModel();
  syncControls();
  queueSave();
  toast('Model removed.', false, {
    label: 'Undo',
    run: () => {
      state.models = before.models;
      state.activeModel = before.activeModel;
      refreshModel();
      syncControls();
      queueSave();
      toast(model.name + ' is back.');
    },
  });
}

export function refreshModel() {
  renderArt(true);
  renderModelList();
  renderFrames();
}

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

/* ---------- start ---------- */

await startApp();
