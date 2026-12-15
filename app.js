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
import { modelHasArt, upgradeSamplePictures } from './avatars.js';
// Older modules import these from this file, so they stay on offer here.
export { renderPeopleCard, renderVoiceCards, setCardOpen, syncControls, syncLinkLines };
export { activeModel, freeSlot, modelInSlot, personName, refreshModel, removeActiveModel, removePose, renderVoicePictures, setModelSlot, setVoiceAnim } from './avatars.js';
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
  micOn: false, micMuted: false, micStarting: false, micFail: '', remoteLevel: -1, remoteLevelAt: 0,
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

/* ---------- start ---------- */

await startApp();
