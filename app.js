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
import { ALL_VOICES, EXTRA_VOICES, KEY_ACTIONS, LEVELS, MAX_MODELS, MAX_PEOPLE, MODEL_SLOTS, PIC_SIZES, STARTER_MODELS, assignSlots, buildLevels, builtinById, clampLevels, defaultKeys, defaultState, isAppModel, modelSlotOf, normaliseFrames, normaliseModel, normaliseState } from './settings.js';
import { PIC_MISSING, PIC_PREFIX, fileToDataUrl, isAnimatedWebp, isMissingPic, loadImage, picClear, picGet, picId, picIdsIn, picPrune, picPut, picturesBack, picturesOut, readAsDataURL } from './pictures.js';

export const $ = (id) => document.getElementById(id);

const STORE_KEY = 'pngtuber-studio-v1';
const PAGE_PARAMS = new URLSearchParams(location.search);
export const overlayMode = PAGE_PARAMS.has('overlay');
// Voice 1 is your own mic. Voices 2, 3 and 4 are three virtual cables: one cable
// carries one more person. Each avatar window loads with ?voice=3 and reads that
// voice's own device, gain, bands and model from the one saved setup.
// The Discord Link is a separate program that says who is talking in a Discord
// call. The app works without it, so a missing Link is silent.
const link = createLink(() => publishLink());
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

async function loadState() {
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
async function hydrateState() {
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

function freeSlot() {
  for (let slot = 1; slot <= MODEL_SLOTS; slot += 1) if (!modelInSlot(slot)) return slot;
  return 0;
}

// Put a model in a slot. The model that held the slot takes the old one, or
// becomes a reserve when the other model had no slot.
function setModelSlot(model, slot) {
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

/* ---------- saved people ---------- */

function savedPeople() {
  if (!Array.isArray(state.people)) state.people = [];
  return state.people;
}

// The saved entry of the person the Link put in this slot, or null.
function savedPersonIn(voice) {
  const person = link.personInSlot(voice);
  if (!person) return null;
  return savedPeople().find((p) => p.id === person.id) || null;
}

function modelNameOf(id) {
  const model = state.models.find((m) => m.id === id);
  return model ? model.name : 'a removed avatar';
}

// A saved person in a slot brings their own avatar for as long as they stay.
// The slot keeps its own model, so when they go it comes back by itself and the
// next person never looks like the one before.
function applySavedModels() {
  let changed = false;
  EXTRA_VOICES.forEach((voice) => {
    const v = state.voices[voice];
    if (!v) return;
    const saved = savedPersonIn(voice);
    const wanted = saved && state.models.some((m) => m.id === saved.model) ? saved.model : '';
    if ((v.personModel || '') !== wanted) {
      v.personModel = wanted;
      changed = true;
    }
  });
  if (!changed) return;
  renderAll();
  queueSave();
}

// Save the person in this slot with the avatar that slot shows now.
function savePersonInSlot(voice) {
  const person = link.personInSlot(voice);
  if (!person) {
    toast('No one is in this slot yet.', true);
    return;
  }
  const list = savedPeople();
  if (list.some((p) => p.id === person.id)) return;
  if (list.length >= MAX_PEOPLE) {
    toast('Eight people are saved. Forget one first.', true);
    return;
  }
  const slot = state.voices[voice] || {};
  const modelId = slot.personModel || slot.model || state.models[0].id;
  list.push({ id: person.id, name: person.name, model: modelId });
  renderPeopleCard();
  syncLinkLines();
  queueSave();
  toast(person.name + ' is saved with the avatar ' + modelNameOf(modelId) + '.');
}

function forgetPersonInSlot(voice) {
  const person = link.personInSlot(voice);
  if (!person) return;
  const saved = savedPersonIn(voice);
  if (!saved) return;
  if (!confirm('Forget ' + saved.name + '? The avatar stays in the avatar list.')) return;
  state.people = savedPeople().filter((p) => p.id !== saved.id);
  applySavedModels();
  renderPeopleCard();
  syncLinkLines();
  queueSave();
  toast(saved.name + ' is forgotten.');
}

// The Saved people card: one row for each saved person, so an avatar can be
// changed or the person removed at any time.
export function renderPeopleCard() {
  const host = $('peopleList');
  if (!host) return;
  const people = savedPeople();
  host.innerHTML = '';
  const options = state.models.map((m) => '<option value="' + esc(m.id) + '">' + esc(m.name) + '</option>').join('');
  people.forEach((person) => {
    const row = document.createElement('div');
    row.className = 'row tight';
    row.innerHTML = '<span class="fieldLabel">' + esc(person.name) + '</span>'
      + '<select class="select">' + options + '</select>'
      + '<button class="btn tiny ghost danger">Forget</button>';
    const select = row.querySelector('select');
    select.value = person.model;
    select.addEventListener('change', () => {
      person.model = select.value;
      const voice = EXTRA_VOICES.find((v) => savedPersonIn(v) === person);
      if (voice && state.voices[voice]) state.voices[voice].personModel = person.model;
      renderVoiceCards();
      renderAll();
      queueSave();
      toast(person.name + ': ' + modelNameOf(person.model) + '.');
    });
    row.querySelector('button').addEventListener('click', () => {
      if (!confirm('Forget ' + person.name + '? The avatar stays in the avatar list.')) return;
      state.people = savedPeople().filter((p) => p.id !== person.id);
      applySavedModels();
      renderVoiceCards();
      renderPeopleCard();
      queueSave();
    });
    host.appendChild(row);
  });
  const stateLine = $('peopleState');
  if (stateLine) {
    stateLine.textContent = people.length
      ? people.length + ' of ' + MAX_PEOPLE + ' saved.'
      : 'No saved people yet.';
  }
}

// Write one animation number for one person.
function setVoiceAnim(voice, patch) {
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
function removeActiveModel() {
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
function renderLevelWarn() {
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
function playTestId(levelId) {
  const level = voiceLevels().find((l) => l.id === levelId);
  if (level) playTest(level);
}

/* ---------- controls ---------- */

function bindSlider(id, get, set, format) {
  const el = $(id);
  const out = $(id + 'Val');
  const apply = () => {
    const value = parseFloat(el.value);
    set(value);
    out.textContent = format(value);
  };
  el.value = get();
  out.textContent = format(get());
  el.addEventListener('input', () => {
    apply();
    queueSave();
  });
}

export function syncControls() {
  $('avatarOnTop').checked = !(state.window && state.window.onTop === false);
  $('micKey').checked = !(state.mic && state.mic.key === false);
  $('micGain').value = state.mic.gain;
  const gate = (state.mic && state.mic.gate) || { on: true, level: 0.15 };
  $('gateOn').checked = !!gate.on;
  $('gateLevel').value = Math.round(num(gate.level, 0.15) * 100);
  $('gateLevelVal').textContent = Math.round(num(gate.level, 0.15) * 100) + '%';
  renderGateMark();
  const spout = state.spout || {};
  if ($('spoutOn')) $('spoutOn').checked = !!spout.on;
  if ($('spoutFps')) {
    $('spoutFps').value = spout.fps || 25;
    $('spoutFpsVal').textContent = (spout.fps || 25) + ' a second';
  }
  ALL_VOICES.forEach((voice) => {
    const input = $('spoutName' + voice);
    if (input) input.value = (spout.names && spout.names[voice]) || '';
  });
  $('blink').value = state.anim.blink;
  if ($('blinkHold')) {
    const hold = clamp(num(state.anim.blinkHold, 125), 60, 400);
    $('blinkHold').value = hold;
    $('blinkHoldVal').textContent = Math.round(hold) + ' ms';
  }
  $('smoothing').value = state.anim.smoothing;
  $('dim').value = Math.round(num(state.anim.dim, 0) * 100);
  $('dimVal').textContent = Math.round(num(state.anim.dim, 0) * 100) + '%';
  refreshLabels();
  syncVoices();
}

// One card for each other person. Everything about that person sits in this one
// card, top to bottom: who they are, their picture, their mic, their levels. The
// card is built here, so the three people look the same.
function voiceCardHtml(voice) {
  const cable = voice - 1;
  return `
      <section class="card" id="card-voice-${voice}" data-voice="${voice}">
        <h2><span id="voice${voice}Title">Voice ${voice}</span> · cable ${cable}</h2>
        <label class="field">
          <span class="fieldLabel">Name</span>
          <input class="textInput" id="voice${voice}Name" type="text" maxlength="20" placeholder="For example Alan" spellcheck="false">
        </label>
        <label class="checkRow">
          <input type="checkbox" id="voice${voice}On">
          <span>Use this person: their own cable, pictures and avatar window</span>
        </label>
        <p class="hint">One more person speaks into cable ${cable}. Every setting for this person is in this card. In OBS, add their avatar window as another Window Capture source.</p>
        <p class="hint" id="voice${voice}Link">Discord Link: not running.</p>
        <div class="row tight" id="voice${voice}PersonRow" hidden>
          <button class="btn tiny" id="voice${voice}SavePerson">Save this person's avatar</button>
          <button class="btn tiny ghost danger" id="voice${voice}ForgetPerson">Forget this person</button>
          <span class="hint" id="voice${voice}PersonNote"></span>
        </div>
        <div id="voice${voice}Body" class="is-hidden">

          <div class="cardSub">Picture for this person</div>
          <label class="field">
            <span class="fieldLabel">Model for avatar ${voice}</span>
            <select class="select" id="voice${voice}Model"></select>
          </label>
          <div class="fieldLabel">Poses <b id="voice${voice}PoseCount">1</b></div>
          <div class="poseRow" id="voice${voice}Poses"></div>
          <div class="row tight">
            <button class="btn tiny" id="voice${voice}AddPose">New pose</button>
            <button class="btn tiny ghost danger" id="voice${voice}DeletePose">Delete pose</button>
          </div>
          <label class="field">
            <span class="fieldLabel">Pose name</span>
            <input class="textInput" id="voice${voice}PoseName" type="text" maxlength="20" spellcheck="false">
          </label>
          <div class="slotGrid" id="voice${voice}Frames"></div>
          <p class="hint">Click a box, or drop a picture on it, to give this person a picture. Drop several pictures on the empty space to fill the boxes in order.</p>
          <label class="field">
            <span class="fieldLabel">Brightness <b id="voice${voice}BrightVal">100%</b></span>
            <input id="voice${voice}Bright" type="range" min="50" max="150" step="1" value="100">
          </label>

          <div class="cardSub">Their mic</div>
          <label class="field">
            <span class="fieldLabel">Input for voice ${voice}</span>
            <select class="select" id="deviceSelect${voice}" title="Input for voice ${voice}">
              <option value="">System default</option>
            </select>
          </label>
          <label class="field">
            <span class="fieldLabel">Mic gain ${voice} <b id="voice${voice}GainVal">1.00x</b></span>
            <input id="voice${voice}Gain" type="range" min="0.3" max="4" step="0.05" value="1">
          </label>
          <label class="checkRow">
            <input type="checkbox" id="voice${voice}GateOn">
            <span>Noise gate for this person</span>
          </label>
          <label class="field">
            <span class="fieldLabel">Gate level ${voice} <b id="voice${voice}GateVal">15%</b></span>
            <input id="voice${voice}Gate" type="range" min="0" max="30" step="1" value="15">
          </label>
          <p class="hint">Below this level the mouth of voice ${voice} stays closed, so a fan or a keyboard does not move it. This gate works for this person only.</p>

          <div class="cardSub">Their levels</div>
          <div class="levelRow single">
            <span class="levelName" id="voice${voice}MeterName">Rest</span>
            <div class="meter"><div class="fill" id="voice${voice}Fill"></div><div id="voice${voice}Marks"></div><div class="gateMark off" id="voice${voice}GateMark"></div></div>
            <span class="levelValue" id="voice${voice}MeterValue">0%</span>
          </div>
          <p class="hint" id="voice${voice}Watch">Voice ${voice} is off.</p>
          <div class="levelList" id="levelList${voice}"></div>
          <p class="hint">All five numbers belong to this person. From and To set where a level opens. Bounce lifts the picture and Shake moves it. Dark sets how dark the picture sits while that level is on: low for bright, high for dark.</p>
          <div class="row" id="testRow${voice}"></div>

          <div class="cardSub">Their animation</div>
          <label class="field">
            <span class="fieldLabel">Blink speed <b id="voice${voice}BlinkVal">1.0x</b></span>
            <input id="voice${voice}Blink" type="range" min="0.2" max="3" step="0.1" value="1">
          </label>
          <label class="field">
            <span class="fieldLabel">Eyes shut <b id="voice${voice}BlinkHoldVal">125 ms</b></span>
            <input id="voice${voice}BlinkHold" type="range" min="60" max="400" step="5" value="125">
          </label>
          <label class="field">
            <span class="fieldLabel">Mic response <b id="voice${voice}SmoothVal">1.0x</b></span>
            <input id="voice${voice}Smooth" type="range" min="0.4" max="3" step="0.1" value="1">
          </label>
          <label class="field">
            <span class="fieldLabel">Dark at rest <b id="voice${voice}DimVal">0%</b></span>
            <input id="voice${voice}Dim" type="range" min="0" max="100" step="1" value="0">
          </label>
          <p class="hint">These three work like the same sliders in your own Animation card, but for this person only. Blink speed sets how often the eyes close. Mic response makes the mouth follow the voice more slowly or more quickly. Dark at rest makes the picture sit darker while this person is silent. Each level of this person has its own Dark number above.</p>
          <p class="hint" id="voice${voice}State">Mic ${voice} is open.</p>
          <div class="row">
            <button class="btn tiny" id="calibrate${voice}">Calibrate voice ${voice}</button>
          </div>
          <p class="hint">Click Calibrate voice ${voice}, let that person speak normally, then shout. The app sets a band for each level.</p>
        </div>
      </section>`;
}

function renderVoiceCards() {
  const host = $('voiceCards');
  if (!host) return;
  host.innerHTML = EXTRA_VOICES.map(voiceCardHtml).join('');
  EXTRA_VOICES.forEach(wireVoiceCard);
  EXTRA_VOICES.forEach(renderVoicePictures);
  syncLinkLines();
}

// The studio reads the Link once and tells each avatar window about its slot,
// so four windows never open four connections to the Link.
const linkSent = {};

function publishLink() {
  // Who is in a slot decides which avatar that slot shows, so this comes first.
  applySavedModels();
  EXTRA_VOICES.forEach((voice) => {
    const person = link.personInSlot(voice);
    const owned = !!person;
    const speaking = owned && link.status === 'in-call' && !!person.speaking;
    const key = owned ? (speaking ? 'talk' : 'quiet') : 'none';
    if (linkSent[voice] === key) return;
    linkSent[voice] = key;
    if (window.desktop && typeof window.desktop.sendLinkSlot === 'function') {
      window.desktop.sendLinkSlot(voice, owned, speaking);
    }
  });
  syncLinkLines();
}

// One short line in each person's card says what the Link sees, so the user can
// check who drives which avatar at a glance.
function syncLinkLines() {
  EXTRA_VOICES.forEach((voice) => {
    const el = $('voice' + voice + 'Link');
    if (!el) return;
    const person = link.personInSlot(voice);
    let text;
    if (!link.connected) text = 'Discord Link: not running.';
    else if (link.status === 'no-permission') text = 'Discord Link: cannot see the call.';
    else if (link.status === 'discord-closed') text = 'Discord Link: Discord is not open.';
    else if (!person) text = link.status === 'in-call' ? 'Discord Link: no one in this slot.' : 'Discord Link: waiting for a call.';
    else if (link.status !== 'in-call') text = 'Discord Link: ' + person.name + ' is in this slot. No call now.';
    else text = 'Discord Link: ' + person.name + (person.speaking ? ' is talking.' : ' is in this slot.');
    if (el.textContent !== text) el.textContent = text;

    // The Save button sits right under the line, so a new person is saved where
    // the user sees them. A saved person shows their avatar instead.
    const saved = person ? savedPersonIn(voice) : null;
    const row = $('voice' + voice + 'PersonRow');
    if (row) row.hidden = !person;
    if ($('voice' + voice + 'SavePerson')) $('voice' + voice + 'SavePerson').hidden = !person || !!saved;
    if ($('voice' + voice + 'ForgetPerson')) $('voice' + voice + 'ForgetPerson').hidden = !saved;
    const note = $('voice' + voice + 'PersonNote');
    if (note) note.textContent = saved ? 'Saved: ' + modelNameOf(saved.model) + '.' : '';
  });
}

// One extra voice card: switch, gain, model pick and its own band rows.
function syncVoices() {
  EXTRA_VOICES.forEach((voice) => {
    const v = state.voices[voice] || { on: false, gain: 1, model: '', device: '' };
    const nameEl = $('voice' + voice + 'Name');
    if (nameEl && document.activeElement !== nameEl) nameEl.value = v.name || '';
    const title = $('voice' + voice + 'Title');
    if (title) title.textContent = (v.name || '').trim() || 'Voice ' + voice;
    if ($('voice' + voice + 'On')) $('voice' + voice + 'On').checked = !!v.on;
    if ($('voice' + voice + 'Body')) $('voice' + voice + 'Body').classList.toggle('is-hidden', !v.on);
    if ($('voice' + voice + 'Gain')) $('voice' + voice + 'Gain').value = v.gain;
    if ($('voice' + voice + 'GainVal')) $('voice' + voice + 'GainVal').textContent = (num(v.gain, 1) || 1).toFixed(2) + 'x';
    const select = $('voice' + voice + 'Model');
    if (select) {
      const html = state.models.map((model) => {
        const slot = modelSlotOf(model);
        return '<option value="' + esc(model.id) + '">' + esc(model.name)
          + (slot ? ' · key ' + slot : ' · reserve') + '</option>';
      }).join('');
      if (select.innerHTML !== html) select.innerHTML = html;
      // A saved person in this slot has their own avatar in front of the slot's.
      select.value = v.personModel || v.model || '';
    }
    // The saved input shows even before the device list is read.
    setDevicePick($('deviceSelect' + voice), v.device || '');
    const gate = voiceGate(voice);
    if ($('voice' + voice + 'GateOn')) $('voice' + voice + 'GateOn').checked = !!gate.on;
    if ($('voice' + voice + 'Gate')) $('voice' + voice + 'Gate').value = Math.round(num(gate.level, 0.15) * 100);
    if ($('voice' + voice + 'GateVal')) $('voice' + voice + 'GateVal').textContent = Math.round(num(gate.level, 0.15) * 100) + '%';
    const anim = voiceAnim(voice);
    if ($('voice' + voice + 'Blink')) $('voice' + voice + 'Blink').value = num(anim.blink, 1);
    if ($('voice' + voice + 'BlinkVal')) $('voice' + voice + 'BlinkVal').textContent = num(anim.blink, 1).toFixed(1) + 'x';
    if ($('voice' + voice + 'BlinkHold')) $('voice' + voice + 'BlinkHold').value = clamp(num(anim.blinkHold, 125), 60, 400);
    if ($('voice' + voice + 'BlinkHoldVal')) $('voice' + voice + 'BlinkHoldVal').textContent = Math.round(clamp(num(anim.blinkHold, 125), 60, 400)) + ' ms';
    if ($('voice' + voice + 'Smooth')) $('voice' + voice + 'Smooth').value = num(anim.smoothing, 1);
    if ($('voice' + voice + 'SmoothVal')) $('voice' + voice + 'SmoothVal').textContent = num(anim.smoothing, 1).toFixed(1) + 'x';
    if ($('voice' + voice + 'Dim')) $('voice' + voice + 'Dim').value = Math.round(num(anim.dim, 0) * 100);
    if ($('voice' + voice + 'DimVal')) $('voice' + voice + 'DimVal').textContent = Math.round(num(anim.dim, 0) * 100) + '%';
  });
}

function wireVoiceCard(voice) {
  bindSlider('voice' + voice + 'Gain', () => num(state.voices[voice] && state.voices[voice].gain, 1) || 1, (v) => {
    state.voices[voice] = { ...(state.voices[voice] || {}), gain: v };
  }, (v) => v.toFixed(2) + 'x');

  $('voice' + voice + 'On').addEventListener('change', (e) => {
    state.voices[voice] = { ...(state.voices[voice] || {}), on: e.target.checked };
    applyVoices();
    syncVoices();
    queueSave();
    // A fresh window starts its meter from zero.
    delete voiceLive[voice];
    paintVoiceMeter(voice);
    paintVoiceWatch(voice);
    // A closed voice opens with its input again, so the card says the same and
    // no old "closed" line stays behind.
    if (!e.target.checked) {
      const line = $('voice' + voice + 'State');
      if (line) line.textContent = 'Mic ' + voice + ' is open.';
    }
    // Turning a person on opens that card, so every setting for them is in view.
    if (e.target.checked) {
      const card = $('card-voice-' + voice);
      if (card) setCardOpen(card, true);
    }
    toast(e.target.checked
      ? personName(voice) + ' is on. Their avatar window opens in a moment.'
      : personName(voice) + ' is off. Their avatar window closes.');
  });

  $('deviceSelect' + voice).addEventListener('change', (e) => {
    state.voices[voice] = { ...(state.voices[voice] || {}), device: e.target.value };
    queueSave();
    // That avatar holds the input, so let it start again on the new device.
    if (window.desktop && typeof window.desktop.reloadVoice === 'function') window.desktop.reloadVoice(voice);
  });

  $('voice' + voice + 'Model').addEventListener('change', (e) => {
    const saved = savedPersonIn(voice);
    if (saved) {
      // A saved person is in this slot, so the pick changes their saved avatar.
      saved.model = e.target.value;
      state.voices[voice] = { ...(state.voices[voice] || {}), personModel: e.target.value };
      renderPeopleCard();
      syncLinkLines();
      toast(saved.name + ': ' + modelNameOf(e.target.value) + '.');
    } else {
      state.voices[voice] = { ...(state.voices[voice] || {}), model: e.target.value };
      toast('Avatar ' + voice + ': ' + modelNameOf(e.target.value) + '.');
    }
    renderVoicePictures(voice);
    queueSave();
  });

  if ($('voice' + voice + 'SavePerson')) {
    $('voice' + voice + 'SavePerson').addEventListener('click', () => savePersonInSlot(voice));
  }
  if ($('voice' + voice + 'ForgetPerson')) {
    $('voice' + voice + 'ForgetPerson').addEventListener('click', () => forgetPersonInSlot(voice));
  }

  // The name of the person, so the card reads "Alan" and not "Voice 2".
  const nameEl = $('voice' + voice + 'Name');
  if (nameEl) {
    nameEl.addEventListener('input', (e) => {
      state.voices[voice] = { ...(state.voices[voice] || {}), name: e.target.value.slice(0, 20) };
      const title = $('voice' + voice + 'Title');
      if (title) title.textContent = e.target.value.trim() || 'Voice ' + voice;
      queueSave();
    });
  }

  // This person's animation: blink speed, mic response and darkening.
  if ($('voice' + voice + 'Blink')) {
    bindSlider('voice' + voice + 'Blink', () => num(voiceAnim(voice).blink, 1), (v) => {
      setVoiceAnim(voice, { blink: v });
    }, (v) => v.toFixed(1) + 'x');
  }
  if ($('voice' + voice + 'BlinkHold')) {
    bindSlider('voice' + voice + 'BlinkHold', () => clamp(num(voiceAnim(voice).blinkHold, 125), 60, 400), (v) => {
      setVoiceAnim(voice, { blinkHold: v });
    }, (v) => Math.round(v) + ' ms');
  }
  if ($('voice' + voice + 'Smooth')) {
    bindSlider('voice' + voice + 'Smooth', () => num(voiceAnim(voice).smoothing, 1), (v) => {
      setVoiceAnim(voice, { smoothing: v });
    }, (v) => v.toFixed(1) + 'x');
  }
  if ($('voice' + voice + 'Dim')) {
    bindSlider('voice' + voice + 'Dim', () => num(voiceAnim(voice).dim, 0) * 100, (v) => {
      setVoiceAnim(voice, { dim: v / 100 });
    }, (v) => Math.round(v) + '%');
  }

  // The picture of this person: brightness, the poses and their pictures.
  if ($('voice' + voice + 'Bright')) {
    bindSlider('voice' + voice + 'Bright', () => (num(modelForVoice(voice).brightness, 1) || 1) * 100, (v) => {
      modelForVoice(voice).brightness = v / 100;
    }, (v) => Math.round(v) + '%');
  }

  const poseNameEl = $('voice' + voice + 'PoseName');
  if (poseNameEl) {
    poseNameEl.addEventListener('input', (e) => {
      activePose(modelForVoice(voice)).name = e.target.value;
      renderVoicePictures(voice);
      queueSave();
    });
    poseNameEl.addEventListener('blur', () => {
      const pose = activePose(modelForVoice(voice));
      pose.name = pose.name.trim() || 'Pose';
      renderVoicePictures(voice);
      queueSave();
    });
  }

  if ($('voice' + voice + 'AddPose')) {
    $('voice' + voice + 'AddPose').addEventListener('click', () => {
      const model = modelForVoice(voice);
      if (model.poses.length >= 12) {
        toast('12 poses is the limit for one model.');
        return;
      }
      let n = model.poses.length + 1;
      while (model.poses.some((p) => p.name === 'Pose ' + n)) n++;
      const pose = { id: makeId(), name: 'Pose ' + n, frames: {} };
      model.poses.push(pose);
      model.activePose = pose.id;
      renderVoicePictures(voice);
      renderModelList();
      queueSave();
      toast('New pose for ' + personName(voice) + '. Add a Rest picture to show it.');
    });
  }

  if ($('voice' + voice + 'DeletePose')) {
    $('voice' + voice + 'DeletePose').addEventListener('click', () => {
      const model = modelForVoice(voice);
      if (model.poses.length < 2) return;
      const pose = activePose(model);
      if (!confirm('Delete pose ' + pose.name + ' of ' + model.name + '? Its pictures will be removed.')) return;
      model.poses = model.poses.filter((p) => p.id !== pose.id);
      model.activePose = model.poses[0].id;
      renderVoicePictures(voice);
      renderModelList();
      queueSave();
    });
  }

  bindSlider('voice' + voice + 'Gate', () => Math.round(num(voiceGate(voice).level, 0.15) * 100), (v) => {
    state.voices[voice] = { ...(state.voices[voice] || {}), gate: { ...voiceGate(voice), level: v / 100 } };
    renderVoiceMarks(voice);
  }, (v) => Math.round(v) + '%');

  $('voice' + voice + 'GateOn').addEventListener('change', (e) => {
    state.voices[voice] = { ...(state.voices[voice] || {}), gate: { ...voiceGate(voice), on: e.target.checked } };
    queueSave();
    renderVoiceMarks(voice);
    toast('Noise gate for voice ' + voice
      + (e.target.checked ? ' is on. Quiet sound keeps its mouth closed.' : ' is off.'));
  });

  $('calibrate' + voice).addEventListener('click', () => calibrateVoice(voice));
}

function refreshLabels() {
  $('micGainVal').textContent = state.mic.gain.toFixed(2) + 'x';
  $('blinkVal').textContent = state.anim.blink.toFixed(1) + 'x';
  $('smoothingVal').textContent = state.anim.smoothing.toFixed(1) + 'x';
}

// The meter shows a band for each level that is on.
function updateMarks() {
  const marks = $('levelMarks');
  marks.innerHTML = '';
  enabledLevels().forEach((level) => {
    const band = document.createElement('div');
    band.className = 'band';
    band.style.left = (level.from * 100) + '%';
    band.style.width = Math.max(1.5, (level.to - level.from) * 100) + '%';
    band.title = level.name + ': ' + Math.round(level.from * 100) + '% to ' + Math.round(level.to * 100) + '%';
    marks.appendChild(band);
  });
  renderGateMark();
}

// A thin line on the meter shows where the noise gate sits, so the slider can be
// set by eye while the meter moves.
function renderGateMark() {
  const mark = $('gateMark');
  if (!mark) return;
  const gate = (state.mic && state.mic.gate) || {};
  const level = clamp(num(gate.level, 0), 0, 1);
  mark.classList.toggle('off', !gate.on);
  mark.style.left = (level * 100).toFixed(1) + '%';
  mark.title = 'Noise gate at ' + Math.round(level * 100) + '%';
}

/* ---------- folding cards ---------- */

// Each card has a small arrow in its head. A click folds the body away, so the
// panel stays short. The app remembers which cards are open.
const CARD_OPEN_KEY = 'pngtuber-card-open';
const CARDS_OPEN_BY_DEFAULT = ['card-mic', 'card-models'];

function readCardOpen() {
  try {
    return JSON.parse(localStorage.getItem(CARD_OPEN_KEY) || '{}') || {};
  } catch {
    return {};
  }
}

function writeCardOpen(map) {
  try {
    localStorage.setItem(CARD_OPEN_KEY, JSON.stringify(map));
  } catch { /* no storage */ }
}

// The shell asks GitHub once at start and every six hours after that.
// The Test and reset card starts folded, so a new version opens it, says so in a
// message and leaves a red mark on the card head. The message shows once for
// each start, not at every check.
let updateToastShown = false;

function showUpdateStatus(info) {
  const line = $('updateState');
  const btn = $('updateBtn');
  if (!line || !btn || !info || !info.current) return;
  const card = document.getElementById('card-test');
  const head = card ? card.querySelector('.cardHead') || card.querySelector('h2') : null;
  if (info.available && info.latest) {
    line.textContent = 'Version ' + info.latest + ' is ready. You have ' + info.current + '.';
    btn.classList.remove('is-hidden');
    if (card && card.classList.contains('collapsed')) setCardOpen(card, true);
    if (head && !head.querySelector('.cardBad')) {
      const badge = document.createElement('span');
      badge.className = 'cardBad';
      badge.textContent = 'update';
      badge.title = 'A new version is ready';
      const arrow = head.querySelector('.cardArrow');
      if (arrow) head.insertBefore(badge, arrow);
      else head.appendChild(badge);
    }
    if (!updateToastShown) {
      updateToastShown = true;
      toast('Version ' + info.latest + ' is ready. Look in Test and reset.');
    }
  } else {
    line.textContent = 'You have the newest version (' + info.current + ').';
    btn.classList.add('is-hidden');
    const badge = head && head.querySelector('.cardBad');
    if (badge) badge.remove();
  }
}

export function setCardOpen(card, open) {
  card.classList.toggle('collapsed', !open);
  const arrow = card.querySelector('.cardArrow');
  if (arrow) {
    arrow.textContent = open ? '\u25be' : '\u25b8';
    arrow.setAttribute('aria-expanded', open ? 'true' : 'false');
    arrow.title = open ? 'Fold this card' : 'Open this card';
  }
}

function setupCardToggles() {
  const saved = readCardOpen();
  document.querySelectorAll('.card').forEach((card, index) => {
    if (!card.id) card.id = 'card-auto-' + index;
    const header = card.querySelector('.cardHead') || card.querySelector('h2');
    if (!header || header.querySelector('.cardArrow')) return;
    const arrow = document.createElement('button');
    arrow.type = 'button';
    arrow.className = 'cardArrow';
    header.appendChild(arrow);
    const open = Object.prototype.hasOwnProperty.call(saved, card.id)
      ? !!saved[card.id]
      : CARDS_OPEN_BY_DEFAULT.indexOf(card.id) >= 0;
    setCardOpen(card, open);
    arrow.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const next = card.classList.contains('collapsed');
      setCardOpen(card, next);
      const map = readCardOpen();
      map[card.id] = next;
      writeCardOpen(map);
    });
  });
}

function wireControls() {
  bindSlider('micGain', () => state.mic.gain, (v) => { state.mic.gain = v; }, (v) => v.toFixed(2) + 'x');
  bindSlider('gateLevel', () => num(state.mic.gate && state.mic.gate.level, 0.15) * 100, (v) => {
    state.mic.gate = { ...(state.mic.gate || { on: false }), level: v / 100 };
    renderGateMark();
  }, (v) => Math.round(v) + '%');
  bindSlider('blink', () => state.anim.blink, (v) => { state.anim.blink = v; }, (v) => v.toFixed(1) + 'x');
  if ($('blinkHold')) {
    bindSlider('blinkHold', () => clamp(num(state.anim.blinkHold, 125), 60, 400),
      (v) => { state.anim.blinkHold = v; }, (v) => Math.round(v) + ' ms');
  }
  if ($('modelPixel')) {
    $('modelPixel').addEventListener('change', (e) => {
      activeModel().pixel = !!e.target.checked;
      applyPixelArt(activeModel());
      queueSave();
      toast(e.target.checked
        ? 'Pixel art is on for ' + activeModel().name + '.'
        : 'Pixel art is off for ' + activeModel().name + '.');
    });
  }
  if ($('modelPicSize')) {
    $('modelPicSize').addEventListener('change', (e) => {
      const size = Number(e.target.value);
      activeModel().pictureSize = PIC_SIZES.includes(size) ? size : 1400;
      queueSave();
      toast(activeModel().name + ': new pictures keep up to ' + activeModel().pictureSize + ' pixels.');
    });
  }
  bindSlider('smoothing', () => state.anim.smoothing, (v) => { state.anim.smoothing = v; }, (v) => v.toFixed(1) + 'x');
  bindSlider('dim', () => num(state.anim.dim, 0) * 100, (v) => { state.anim.dim = v / 100; }, (v) => Math.round(v) + '%');
  bindSlider('modelBright', () => (num(activeModel().brightness, 1) || 1) * 100, (v) => {
    activeModel().brightness = v / 100;
  }, (v) => Math.round(v) + '%');

  $('micBtn').addEventListener('click', () => {
    if (live.micOn) {
      stopMic();
      live.lastStatus = '';
    } else {
      startMic(currentDevice() || undefined);
    }
  });

  $('deviceSelect').addEventListener('change', () => {
    if (live.micOn) startMic(currentDevice() || undefined);
  });

  $('addModel').addEventListener('click', () => {
    if (state.models.length >= MAX_MODELS) {
      toast(MAX_MODELS + ' models is the limit. Delete one to add another.');
      return;
    }
    const id = 'custom-' + Date.now();
    let n = state.models.length + 1;
    while (state.models.some((m) => m.name === 'Model ' + n)) n++;
    const poseId = makeId();
    const slot = freeSlot();
    state.models.push({ id, name: 'Model ' + n, slot: slot || null, brightness: 1, pictureSize: 1400, activePose: poseId, poses: [{ id: poseId, name: 'Default', frames: {} }] });
    state.activeModel = id;
    refreshModel();
    syncControls();
    queueSave();
    toast(slot
      ? 'New model in key slot ' + slot + '. Add a Rest picture to show it.'
      : 'New model is a reserve. All 8 key slots hold a model. Give it a slot in the Pictures card.');
  });

  $('modelSlot').addEventListener('change', (e) => {
    const model = activeModel();
    setModelSlot(model, Number(e.target.value));
    renderModelList();
    renderModelSlot();
    queueSave();
    const slot = modelSlotOf(model);
    toast(slot
      ? model.name + ' is in key slot ' + slot + '.'
      : model.name + ' is a reserve now. No key picks it.');
  });

  $('deleteModel').addEventListener('click', () => removeActiveModel());

  $('removeModel').addEventListener('click', () => removeActiveModel());

  $('clearFrames').addEventListener('click', () => {
    const model = activeModel();
    if (!isPictureModel(model)) {
      toast('This pose has no pictures.');
      return;
    }
    if (!confirm('Remove the pictures from pose ' + activePose(model).name + ' of ' + model.name + '?')) return;
    activePose(model).frames = {};
    refreshModel();
    queueSave();
  });

  $('addPose').addEventListener('click', () => {
    const model = activeModel();
    if (model.poses.length >= 12) {
      toast('12 poses is the limit for one model.');
      return;
    }
    let n = model.poses.length + 1;
    while (model.poses.some((p) => p.name === 'Pose ' + n)) n++;
    const pose = { id: makeId(), name: 'Pose ' + n, frames: {} };
    model.poses.push(pose);
    model.activePose = pose.id;
    refreshModel();
    queueSave();
    toast('New pose. Add a Rest picture to show it.');
  });

  $('deletePose').addEventListener('click', () => {
    const model = activeModel();
    if (model.poses.length < 2) return;
    const pose = activePose(model);
    if (!confirm('Delete pose ' + pose.name + '? Its pictures will be removed.')) return;
    model.poses = model.poses.filter((p) => p.id !== pose.id);
    model.activePose = model.poses[0].id;
    refreshModel();
    queueSave();
  });

  $('poseName').addEventListener('input', (e) => {
    activePose().name = e.target.value;
    renderPoses(activeModel());
    queueSave();
  });

  $('poseName').addEventListener('blur', () => {
    const pose = activePose();
    pose.name = pose.name.trim() || 'Pose';
    $('poseName').value = pose.name;
    renderPoses(activeModel());
    queueSave();
  });

  let plusHeld = false;
  const isTyping = (el) => !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);

  window.addEventListener('keydown', (e) => {
    if (isTyping(e.target)) return;
    // In the desktop app the main process owns the number pad, so the keys also
    // work in a game. The page must not pick a pose a second time.
    if (window.desktop) return;
    if (overlayMode && e.key && e.key.toLowerCase() === 's') {
      e.preventDefault();
      $('setupFile').click();
      return;
    }
    if (e.code === 'NumpadAdd') {
      plusHeld = true;
      e.preventDefault();
      return;
    }
    const digit = plusHeld ? Number(e.code.replace('Numpad', '')) : 0;
    if (!(digit >= 1 && digit <= 8)) return;
    e.preventDefault();
    selectPose(activeModel().poses[digit - 1]?.id);
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'NumpadAdd') plusHeld = false;
  });

  window.addEventListener('blur', () => { plusHeld = false; });

  $('modelName').addEventListener('input', (e) => {
    const model = activeModel();
    model.name = e.target.value;
    $('frameModelName').textContent = model.name;
    renderModelList();
    sendAvatarName();
    queueSave();
  });

  $('modelName').addEventListener('blur', () => {
    const model = activeModel();
    model.name = model.name.trim() || 'Model';
    $('modelName').value = model.name;
    $('frameModelName').textContent = model.name;
    renderModelList();
    sendAvatarName();
    queueSave();
  });

  $('calibrate').addEventListener('click', calibrateLevels);

  $('gateOn').addEventListener('change', (e) => {
    state.mic.gate = { ...(state.mic.gate || { level: 0.15 }), on: e.target.checked };
    renderGateMark();
    renderLevelWarn();
    queueSave();
    toast(e.target.checked
      ? 'The noise gate is on. Quiet sound keeps the mouth closed.'
      : 'The noise gate is off.');
  });

  $('micKey').addEventListener('change', (e) => {
    state.mic = { ...(state.mic || {}), key: e.target.checked };
    applyHotkeys();
    queueSave();
    toast(e.target.checked ? 'The mic key is on: ' + keyLabel(state.keys.mic) + '.' : 'The mic key is off.');
  });

  const pluginLink = $('spoutPluginLink');
  if (pluginLink) {
    pluginLink.addEventListener('click', (e) => {
      e.preventDefault();
      if (window.desktop && typeof window.desktop.openLink === 'function') {
        window.desktop.openLink('https://github.com/Off-World-Live/obs-spout2-plugin/releases/tag/1.15.0');
      }
    });
  }

  if ($('updateBtn')) {
    $('updateBtn').addEventListener('click', () => {
      if (window.desktop && window.desktop.openUpdates) window.desktop.openUpdates();
      else toast('The new version is on the Releases page of the GitHub project.');
    });
  }
  if (window.desktop && window.desktop.onUpdateStatus) {
    window.desktop.onUpdateStatus(showUpdateStatus);
    if (window.desktop.updateAsk) window.desktop.updateAsk();
  }

  if ($('reportBtn')) {
    $('reportBtn').addEventListener('click', () => {
      if (window.desktop && window.desktop.openLink) window.desktop.openLink(ISSUES_LINK);
      else toast('Write to us at ' + ISSUES_LINK);
    });
  }

  if ($('helpBtn')) {
    $('helpBtn').addEventListener('click', () => {
      if (window.desktop && window.desktop.openReadme) window.desktop.openReadme();
      else toast('The guide is the file READ-ME-FIRST.txt next to the app.');
    });
  }
  if (window.desktop && window.desktop.onReadmeMissing) {
    window.desktop.onReadmeMissing(() => {
      toast('The guide file READ-ME-FIRST.txt is missing. Install the app again.', true);
    });
  }

  const makerLogo = $('makerLogo');
  if (makerLogo) makerLogo.addEventListener('click', playEasterEgg);

  $('spoutOn').addEventListener('change', (e) => {
    state.spout = { ...(state.spout || {}), on: e.target.checked };
    applySpout();
    queueSave();
    toast(e.target.checked
      ? 'Spout2 output is on. Check the Spout2 sources in OBS.'
      : 'Spout2 output is off.');
  });

  $('spoutFps').addEventListener('input', (e) => {
    const fps = clamp(Number(e.target.value) || 25, 5, 30);
    state.spout = { ...(state.spout || {}), fps };
    $('spoutFpsVal').textContent = fps + ' a second';
    applySpout();
    queueSave();
  });

  // An empty box keeps the plain name. Changing a name starts that sender again.
  ALL_VOICES.forEach((voice) => {
    const input = $('spoutName' + voice);
    if (!input) return;
    input.addEventListener('change', () => {
      const names = { ...((state.spout && state.spout.names) || {}) };
      names[voice] = input.value.trim().slice(0, 60);
      state.spout = { ...(state.spout || {}), names };
      applySpout();
      queueSave();
      toast(names[voice]
        ? 'Avatar ' + voice + ' is called "' + names[voice] + '" in OBS now.'
        : 'Avatar ' + voice + ' uses its plain name in OBS again.');
    });
  });

  $('keyReset').addEventListener('click', () => {
    state.keys = defaultKeys();
    renderHotkeys();
    applyHotkeys();
    queueSave();
    toast('Keys back to the default. Poses and models have no key now.');
  });

  $('avatarOnTop').addEventListener('change', (e) => {
    state.window = { ...(state.window || {}), onTop: e.target.checked };
    applyWindowPrefs();
    queueSave();
    toast(e.target.checked
      ? 'The avatar stays above other windows.'
      : 'The avatar can sit behind other windows now.');
  });

  $('showAvatar').addEventListener('click', () => {
    if (window.desktop && typeof window.desktop.showAvatar === 'function') window.desktop.showAvatar();
  });

  // The shell keeps the window size, so the slider also follows a resize by hand.
  if ($('avatarSize')) {
    $('avatarSize').addEventListener('input', (e) => {
      const px = Number(e.target.value);
      $('avatarSizeVal').textContent = px;
      if (window.desktop && typeof window.desktop.setAvatarSize === 'function') {
        window.desktop.setAvatarSize(px);
      }
      const card = document.getElementById('card-avatar');
      if (card && card.classList.contains('collapsed')) setCardOpen(card, true);
    });
  }
  if (window.desktop && typeof window.desktop.onAvatarSize === 'function') {
    window.desktop.onAvatarSize((size) => {
      const w = Math.round(Number(size && size.w)) || 260;
      if (!$('avatarSize')) return;
      $('avatarSize').value = Math.min(1000, Math.max(120, w));
      $('avatarSizeVal').textContent = w;
    });
  }

  $('bgModes').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-bg]');
    if (btn) setBackground({ mode: btn.dataset.bg });
  });

  $('bgColor').addEventListener('input', (e) => setBackground({ color: e.target.value }));

  {
    const slot = $('bgImageSlot');
    const input = slot.querySelector('input');
    slot.addEventListener('click', (e) => {
      if (e.target.closest('#bgRemove')) return;
      input.click();
    });
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      input.value = '';
      if (!file) return;
      try {
        const dataUrl = await fileToDataUrl(file, 1600, 8);
        setBackground({ image: dataUrl, mode: 'image' });
        toast('Background picture added.');
      } catch (err) {
        console.error(err);
        toast(err.message || 'That file did not load.');
      }
    });
  }

  $('bgRemove').addEventListener('click', (e) => {
    e.stopPropagation();
    setBackground({ image: null, mode: 'transparent' });
  });

  $('exportSetup').addEventListener('click', exportSetup);
  $('openLogs').addEventListener('click', () => {
    if (window.desktop && typeof window.desktop.openLogs === 'function') window.desktop.openLogs();
    else toast('This button works in the desktop app.', true);
  });

  // One click saves the log on the Desktop, so a tester can drag it into a report.
  if ($('saveLog')) {
    $('saveLog').addEventListener('click', async () => {
      if (!window.desktop || typeof window.desktop.saveLog !== 'function') {
        toast('The app saves the log file. Use the desktop app for this button.', true);
        return;
      }
      try {
        const res = await window.desktop.saveLog();
        if (res && res.ok) {
          const name = String(res.file).split(/[\\/]/).pop();
          toast('Log saved on your Desktop as ' + name + '. Drag it into your report.');
        } else {
          toast('The log was not saved. ' + (res && res.error ? res.error : ''), true);
        }
      } catch (err) {
        toast('The log was not saved.', true);
      }
    });
  }

  $('backupNow').addEventListener('click', () => saveBackup(false));

  $('restoreNewest').addEventListener('click', async () => {
    if (!(window.desktop && typeof window.desktop.backupList === 'function')) {
      toast('Backups work in the desktop app.', true);
      return;
    }
    const files = await window.desktop.backupList().catch(() => []);
    if (files && files.length) restoreBackup(files[0]);
    else toast('There is no backup yet.', true);
  });

  $('openBackups').addEventListener('click', () => {
    if (window.desktop && typeof window.desktop.openBackups === 'function') window.desktop.openBackups();
    else toast('This button works in the desktop app.', true);
  });
  $('importSetup').addEventListener('click', () => $('setupFile').click());
  $('overlaySetup').addEventListener('click', () => $('setupFile').click());
  $('setupFile').addEventListener('change', () => {
    const input = $('setupFile');
    const file = input.files && input.files[0];
    input.value = '';
    importSetup(file);
  });

  $('overlayMic').addEventListener('click', () => {
    // Avatar 1 takes its level from the studio, so it has no mic of its own.
    if (overlayMode && voiceNo === 1 && window.desktop) return;
    startMic(currentDevice() || undefined);
  });

  window.addEventListener('storage', async (e) => {
    if (e.key !== STORE_KEY) return;
    state = await loadState();
    live.shownModelId = null;
    renderAll();
  });

  $('resetAll').addEventListener('click', async () => {
    if (!confirm('Reset all settings and remove your pictures?')) return;
    localStorage.removeItem(STORE_KEY);
    await picClear().catch((err) => console.error(err));
    // Back to the setup the app ships with.
    state = await loadState();
    live.shownModelId = null;
    live.testLevel = 0;
    clearTimeout(live.testTimer);
    renderAll();
    await saveNow();
  });
}

/* ---------- start ---------- */

renderVoiceCards();
wireControls();
setupCardToggles();
if (overlayMode) document.body.classList.add('overlay');
// Avatar 1 follows the studio mic, so the "start mic" button of its page would
// only confuse. It stays hidden there.
if (overlayMode && voiceNo === 1 && window.desktop) {
  const micButton = $('overlayMic');
  if (micButton) micButton.classList.remove('show');
}

// In the desktop app the main process sends the pick, because its keys work
// while a game has the focus. + then 1-8 picks a pose, - then 1-8 a model.
if (window.desktop) {
  // A pose key is a switch: the same key again puts the pose away.
  window.desktop.onPose((index) => {
    const pose = activeModel().poses[index];
    if (pose) selectPose(pose.id, true);
  });
  // A model key picks the model that holds that key slot. A reserve has no key.
  window.desktop.onModel((index) => {
    const model = modelInSlot(index + 1);
    if (!model) {
      toast('No model in key slot ' + (index + 1) + '.', true);
      return;
    }
    if (model.id === state.activeModel) return;
    state.activeModel = model.id;
    queueSave();
    renderAll();
    toast('Model: ' + model.name);
  });
  window.desktop.onMicToggle(() => {
    live.micMuted = !live.micMuted;
    live.lastStatus = '';
    toast(live.micMuted ? 'Mic closed.' : 'Mic open.');
  });
  // The main process says which keys it could not take from Windows.
  if (typeof window.desktop.onHotkeysStatus === 'function') {
    window.desktop.onHotkeysStatus((list) => showHotkeyStatus(list));
  }
  // A test button in the studio shows its level picture in this window.
  if (typeof window.desktop.onTestLevel === 'function') {
    window.desktop.onTestLevel((levelId) => playTestId(levelId));
  }
  // The meter of each extra voice, sent by that avatar window.
  if (typeof window.desktop.onVoiceLevel === 'function') {
    window.desktop.onVoiceLevel((voice, level, status) => {
      if (overlayMode) receiveRemoteLevel(voice, level, status);
      else receiveVoiceLevel(voice, level, status);
    });
  }
  // The Discord Link slot of this person, sent by the studio through the shell.
  if (typeof window.desktop.onLinkSlot === 'function') {
    window.desktop.onLinkSlot((voice, owned, speaking) => {
      if (voice !== voiceNo) return;
      linkOwned = !!owned;
      linkSpeaking = !!speaking;
    });
  }
  // The Spout2 line under the switch, sent by the shell.
  if (typeof window.desktop.onSpoutStatus === 'function') {
    window.desktop.onSpoutStatus((status) => {
      const line = $('spoutState');
      if (!line) return;
      if (!status || !status.on) {
        line.textContent = 'Spout2 output is off.';
        line.classList.remove('bad');
        return;
      }
      if (!status.ok) {
        line.textContent = status.error || 'Spout2 did not start.';
        line.classList.add('bad');
        return;
      }
      const voices = (status.voices || []).map((v) => v.name + ' (' + (v.frames || 0) + ')');
      const seen = status.found && status.found.length ? status.found.join(', ') : 'nothing yet';
      line.textContent = (voices.length ? 'Sending: ' + voices.join(', ') + '. ' : '')
        + 'OBS can see: ' + seen + '.';
      if (!voices.length) line.textContent = 'No avatar window is open yet. ' + line.textContent;
      line.classList.remove('bad');
    });
  }
  if (typeof window.desktop.spoutAsk === 'function') window.desktop.spoutAsk();
  // A mic key and the tray tell the studio which way that switch went.
  if (typeof window.desktop.onMicState === 'function') {
    window.desktop.onMicState((voice, muted, note) => {
      const el = $('voice' + voice + 'State');
      const text = note || ('Mic ' + voice + (muted ? ' is closed.' : ' is open.'));
      if (el) el.textContent = text;
      toast(text, !!note);
    });
  }
  // A hidden avatar window stops the drawing and the animation. It starts
  // again when the window comes back.
  window.desktop.onAvatarVisible((visible) => {
    live.paused = !visible;
    // A hidden window stops drawing, so its last word is "hidden" and the studio
    // must not treat it as a dead input.
    if (voiceNo > 1 && window.desktop && typeof window.desktop.reportLevel === 'function') {
      window.desktop.reportLevel(voiceNo, 0, visible ? 'live' : 'hidden');
    }
    if (live.paused) {
      stopLoop();
      toast('Avatar hidden. The animation is off while it is hidden.');
    } else {
      live.lastTs = performance.now();
      startLoop();
      toast('Avatar shown.');
    }
  });

  if (window.desktop.version) $('version').textContent = 'Version ' + window.desktop.version;
}
await hydrateState();
renderAll();
await saveNow();
// One automatic backup a day, a few seconds after the studio opens. The avatar
// windows share this setup and skip it.
if (!overlayMode) {
  renderBackups();
  setTimeout(() => saveBackup(true), 4000);
  // A window that dies stops sending its level, so the watch lines are checked
  // once a second even when nothing arrives.
  setInterval(() => EXTRA_VOICES.forEach((voice) => paintVoiceWatch(voice)), 1000);
}
// The extra voices and a browser overlay open their own input. Avatar 1 in
// the desktop app waits for the studio, which owns the mic.
if (overlayMode && (voiceNo > 1 || !window.desktop)) startMic();

// Windows stops the drawing loop of a hidden or minimised page. The studio window
// would then hold its last level, and avatar 1 would keep the last word in its
// mouth while the mic is quiet. This timer reads the mic and sends the level on
// its own, so the mouth follows the voice while the studio is away. The gate and
// the smoothing of the avatar still work: the avatar applies both.
// Only the studio reads the Link. It passes each slot to the shell, which hands
// it to that avatar window.
if (!overlayMode) link.start();

if (!overlayMode && window.desktop && typeof window.desktop.reportLevel === 'function') {
  setInterval(() => {
    let raw = clamp(rawLevel(), 0, 1);
    const gate = voiceGate(1);
    if (gate.on && raw < num(gate.level, 0)) raw = 0;
    window.desktop.reportLevel(1, raw, live.micMuted ? 'muted' : 'live');
  }, 40);
}

live.lastTs = performance.now();
startLoop();
