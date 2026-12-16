// The shape of a saved setup: constants, defaults, cleaning and the moves from
// older builds. This file holds no live app state, so it can be read alone.
import { BUILTIN_MODELS } from './models.js';
import { clamp, num, makeId } from './util.js';

export const EXTRA_VOICES = [2, 3, 4];
export const ALL_VOICES = [1, ...EXTRA_VOICES];

export const LEVELS = [
  { id: 'whisper', name: 'Whisper', from: 0.05, to: 0.2, enabled: false, bounce: 16, shake: 0, dark: 0 },
  { id: 'talk', name: 'Talk', from: 0.2, to: 0.7, enabled: true, bounce: 16, shake: 0, dark: 0 },
  { id: 'loud', name: 'Loud', from: 0.7, to: 1, enabled: true, bounce: 16, shake: 5, dark: 0 },
  { id: 'yell', name: 'Yell', from: 0.86, to: 0.94, enabled: false, bounce: 16, shake: 5, dark: 0 },
  { id: 'scream', name: 'Scream', from: 0.94, to: 1, enabled: false, bounce: 16, shake: 5, dark: 0 },
];

export const POSE_LETTER = { 1: '', 2: 'A', 3: 'B', 4: 'C' };
export const poseKeyId = (voice, n) => 'pose' + (POSE_LETTER[voice] || '') + n;
export const KEY_ACTIONS = [];
ALL_VOICES.forEach((voice) => {
  KEY_ACTIONS.push({ id: voice === 1 ? 'mic' : 'mic' + voice, group: 'App', label: 'Mic ' + voice + ': open or close' });
});
ALL_VOICES.forEach((voice) => {
  KEY_ACTIONS.push({ id: voice === 1 ? 'avatar' : 'avatar' + voice, group: 'App', label: 'Avatar ' + voice + ': show or hide' });
});
ALL_VOICES.forEach((voice) => {
  const group = voice === 1 ? 'Poses' : 'Poses ' + voice;
  [1, 2, 3, 4, 5, 6, 7, 8].forEach((n) => KEY_ACTIONS.push({ id: poseKeyId(voice, n), group, label: 'Pose ' + n }));
});
[1, 2, 3, 4, 5, 6, 7, 8].forEach((n) => KEY_ACTIONS.push({ id: 'model' + n, group: 'Models', label: 'Model ' + n }));
// 8 models hold a key slot. The rest are reserves, and up to 100 models are kept.
export const MODEL_SLOTS = 8;
export const MAX_MODELS = 100;
// The most poses one model keeps.
export const MAX_POSES = 24;
// Saved people from the Discord Link. Twenty is the most the app keeps.
export const MAX_PEOPLE = 20;
export const DEFAULT_KEYS = { mic: 'Alt+M', mic2: 'Alt+N', avatar: 'Alt+H', avatar2: 'Alt+J' };

export function defaultKeys() {
  const keys = {};
  KEY_ACTIONS.forEach((action) => { keys[action.id] = DEFAULT_KEYS[action.id] || ''; });
  return keys;
}

/* ---------- model helpers that only read a setup ---------- */

/* ---------- model helpers ---------- */

// Keep the ranges in order. A level starts where the level before it ends, or
// higher, and it ends before the next level starts. The gap between two levels
// is a rest: the mouth closes there.
export function clampLevels(levels) {
  let prevTo = 0.02;
  levels.forEach((level, i) => {
    if (level.enabled === false) return;
    let nextFrom = 1;
    for (let j = i + 1; j < levels.length; j++) {
      if (levels[j].enabled !== false) { nextFrom = levels[j].from; break; }
    }
    level.from = clamp(level.from, prevTo, 0.96);
    level.to = clamp(level.to, level.from + 0.02, Math.max(level.from + 0.02, nextFrom));
    prevTo = level.to;
  });
  return levels;
}

export function buildLevels(saved) {
  const oldShout = saved.shout || {};
  const savedById = {};
  (Array.isArray(saved.levels) ? saved.levels : []).forEach((level) => {
    if (level && level.id) savedById[level.id] = level;
  });
  if (!savedById.talk && saved.talk) savedById.talk = { threshold: num(saved.talk.threshold, 0.3) };
  if (!savedById.loud && saved.shout) {
    const gain = num(oldShout.gain, 1) || 1;
    savedById.loud = { threshold: num(oldShout.threshold, 0.62) / gain };
  }
  // An old setup kept one point for each level. That point becomes the start of
  // the range, and the range ends where the next level started.
  const oldStart = LEVELS.map((level) => clamp(num((savedById[level.id] || {}).threshold, level.from), 0.02, 0.98));
  const levels = LEVELS.map((level, i) => {
    const old = savedById[level.id] || {};
    const enabled = !(old.enabled === false);
    const from = clamp(num(old.from, oldStart[i]), 0.02, 0.98);
    let to = num(old.to, NaN);
    if (!Number.isFinite(to)) {
      to = 1;
      for (let j = i + 1; j < oldStart.length; j++) {
        if (oldStart[j] > from) { to = oldStart[j]; break; }
      }
      if (to <= from + 0.02) to = Math.min(1, from + 0.2);
    }
    const bounce = clamp(num(old.bounce, level.bounce), 0, 40);
    const shake = clamp(num(old.shake, level.shake), 0, 16);
    const dark = clamp(num(old.dark, level.dark), 0, 100);
    // The name is only a label, and the user can change it: Loud may be that
    // person's Angry. The id stays the same, so pictures and keys still work.
    const name = String(old.name || '').trim().slice(0, 12) || level.name;
    return { ...level, name, enabled, from, to: clamp(to, 0.04, 1), bounce, shake, dark };
  });
  // A setup from an older version has one bounce and one shake for every level.
  // That bounce goes to every level, and the top level keeps the shake, so the
  // avatar moves the same way after the update.
  const savedHasMotion = Array.isArray(saved.levels)
    && saved.levels.some((level) => level && typeof level.bounce === 'number');
  if (!savedHasMotion) {
    const bounce = clamp(num(saved.anim && saved.anim.bounce, 16), 0, 40);
    const shake = clamp(num(saved.anim && saved.anim.shake, 5), 0, 16);
    levels.forEach((level) => { level.bounce = bounce; level.shake = 0; });
    const on = levels.filter((level) => level.enabled !== false);
    if (on.length) on[on.length - 1].shake = shake;
  }
  return clampLevels(levels);
}

export function normaliseFrames(frames) {
  if (!frames || typeof frames !== 'object') return {};
  const out = {};
  Object.entries(frames).forEach(([key, value]) => {
    if (typeof value === 'string' && value) out[key] = value;
  });
  if (out.talkBlink === undefined && out.blinkTalk) out.talkBlink = out.blinkTalk;
  if (out.loud === undefined && out.shout) out.loud = out.shout;
  delete out.blinkTalk;
  delete out.shout;
  return out;
}

// A key slot is 1 to 8. A model without a slot is a reserve: it is kept, but no
// key picks it. A setup from an older version has no slot at all, so its first
// 8 models get one in list order and their keys keep working.
export function assignSlots(models) {
  const used = new Set();
  const older = [];
  models.forEach((model) => {
    if (!Object.prototype.hasOwnProperty.call(model, 'slot')) {
      model.slot = null;
      older.push(model);
      return;
    }
    const slot = Number(model.slot);
    if (Number.isInteger(slot) && slot >= 1 && slot <= MODEL_SLOTS && !used.has(slot)) {
      used.add(slot);
      model.slot = slot;
      return;
    }
    model.slot = null;
  });
  older.forEach((model) => {
    const slot = [1, 2, 3, 4, 5, 6, 7, 8].find((n) => n <= MODEL_SLOTS && !used.has(n));
    if (!slot) return;
    used.add(slot);
    model.slot = slot;
  });
}

// The long side a model keeps when a picture is added. A smaller size uses less
// memory, so the avatar moves easier on a slow PC, at the cost of some softness.
export const PIC_SIZES = [1400, 1000, 700];

// What sits behind a character: clear, a plain colour, or a picture.
export function normaliseBackground(saved) {
  const bg = saved && typeof saved === 'object' ? saved : {};
  const mode = bg.mode === 'color' || bg.mode === 'image' ? bg.mode : 'transparent';
  const color = /^#[0-9a-fA-F]{6}$/.test(String(bg.color || '')) ? bg.color : '#1a142c';
  const image = typeof bg.image === 'string' && bg.image ? bg.image : null;
  return { mode: mode === 'image' && !image ? 'transparent' : mode, color, image };
}

export function normaliseModel(model) {
  const oldFrames = model.frames && typeof model.frames === 'object' ? model.frames : {};
  const poses = Array.isArray(model.poses) ? model.poses : [];
  model.poses = poses
    .filter((pose) => pose && typeof pose === 'object')
    .map((pose) => ({
      id: pose.id || makeId(),
      name: typeof pose.name === 'string' && pose.name.trim() ? pose.name.trim() : 'Pose',
      frames: normaliseFrames(pose.frames),
    }));
  if (model.poses.length === 0) model.poses = [{ id: 'pose-default', name: 'Default', frames: normaliseFrames(oldFrames) }];
  delete model.frames;
  if (!model.name) model.name = 'Model';
  // Brightness belongs to the model, so each avatar can keep its own light.
  model.brightness = clamp(num(model.brightness, 1) || 1, 0.5, 1.5);
  // Pixel art keeps the edges sharp. A setup from before this switch is off.
  model.pixel = !!model.pixel;
  // Picture size: a setup from before this choice keeps full size.
  model.pictureSize = PIC_SIZES.includes(model.pictureSize) ? model.pictureSize : 1400;
  // Each model keeps its own background.
  model.background = normaliseBackground(model.background);
  if (!model.poses.some((p) => p.id === model.activePose)) model.activePose = model.poses[0].id;
  if (!model.poses.some((p) => p.id === model.previousPose)) model.previousPose = null;
}

export const builtinById = (id) => BUILTIN_MODELS.find((m) => m.id === id);

export const isAppModel = (id) => id === 'm1' || !!builtinById(id);

// The slot number of a model, without reading the live state. The setup is
// cleaned up before the state exists, so that path needs its own copy.
export function modelSlotOf(model) {
  const slot = Number(model && model.slot);
  return Number.isInteger(slot) && slot >= 1 && slot <= MODEL_SLOTS ? slot : 0;
}

/* ---------- state ---------- */

export function defaultState() {
  return {
    activeModel: 'm2',
    mic: { gain: 1, key: true, gate: { on: true, level: 0.15 } },
    // Voices 2, 3 and 4: each has its own device, gain and bands, and its own
    // model.
    voices: normaliseVoices(null),
    // A saved person keeps their own avatar from call to call.
    people: [],
    keys: defaultKeys(),
    levels: LEVELS.map((level) => ({ ...level })),
    anim: { blink: 1, blinkHold: 125, smoothing: 1, dim: 0 },
    window: { onTop: true },
    spout: { on: false, fps: 25, names: {} },
    models: BUILTIN_MODELS.map((m, index) => ({
      id: m.id,
      name: m.name,
      slot: index < MODEL_SLOTS ? index + 1 : null,
      brightness: 1,
      background: { mode: 'transparent', color: '#1a142c', image: null },
      activePose: 'pose-default',
      poses: [{ id: 'pose-default', name: 'Default', frames: {} }],
    })),
  };
}

// Each extra voice keeps its own band edges. The on/off switch of each level and
// the pictures stay shared, so one model has one set of pictures.
export function normaliseVoice(saved, fallback) {
  const v = saved && typeof saved === 'object' ? saved : {};
  const shared = fallback && typeof fallback === 'object' ? fallback : {};
  const sharedBands = shared.bands && typeof shared.bands === 'object' ? shared.bands : {};
  const sharedAnim = shared.anim && typeof shared.anim === 'object' ? shared.anim : {};
  const savedBands = v.bands && typeof v.bands === 'object' ? v.bands : {};
  const savedGate = v.gate && typeof v.gate === 'object' ? v.gate : {};
  const bands = {};
  LEVELS.forEach((level) => {
    const band = savedBands[level.id] && typeof savedBands[level.id] === 'object' ? savedBands[level.id] : {};
    const sharedBand = sharedBands[level.id] && typeof sharedBands[level.id] === 'object' ? sharedBands[level.id] : {};
    bands[level.id] = {
      from: clamp(num(band.from, level.from), 0.02, 0.98),
      to: clamp(num(band.to, level.to), 0.04, 1),
      // Bounce and shake belong to this person's level too, so Alan can shake
      // more than the streamer. An older setup had one pair for everybody, so
      // that pair is the starting point.
      bounce: clamp(num(band.bounce, num(sharedBand.bounce, level.bounce)), 0, 40),
      shake: clamp(num(band.shake, num(sharedBand.shake, level.shake)), 0, 16),
      // Dark belongs to this person's level too, so each person sets their own
      // light for Whisper, Talk, Loud and so on.
      dark: clamp(num(band.dark, num(sharedBand.dark, level.dark)), 0, 100),
    };
  });
  const savedAnim = v.anim && typeof v.anim === 'object' ? v.anim : {};
  return {
    on: !!v.on,
    // The streamer can give each person a name, so a card says "Alan" instead
    // of "Voice 2".
    name: typeof v.name === 'string' ? v.name.slice(0, 20) : '',
    model: typeof v.model === 'string' ? v.model : '',
    // The avatar a saved person brings into this slot, while they are in it. The
    // slot keeps its own model in model above, so it comes back by itself.
    personModel: typeof v.personModel === 'string' ? v.personModel : '',
    device: typeof v.device === 'string' ? v.device : '',
    gain: clamp(num(v.gain, 1) || 1, 0.3, 4),
    // Each voice has its own gate, so one person's fan cannot close another
    // person's mouth.
    gate: {
      // A saved switch stays as the user left it. A voice with no saved gate
      // starts with the gate on at 15 %, like voice 1.
      on: savedGate.on === undefined ? true : !!savedGate.on,
      level: clamp(num(savedGate.level, 0.15), 0, 0.3),
    },
    bands,
    // Blink speed, mic response and darkening belong to this person too. An
    // older setup had one set for everybody, so that set is the starting point.
    anim: {
      blink: clamp(num(savedAnim.blink, num(sharedAnim.blink, 1)), 0.2, 3),
      // Eyes shut is the blink length in milliseconds. An older setup has no
      // number for it, so a normal blink of 125 ms is the start.
      blinkHold: clamp(num(savedAnim.blinkHold, num(sharedAnim.blinkHold, 125)), 60, 400),
      smoothing: clamp(num(savedAnim.smoothing, num(sharedAnim.smoothing, 1)), 0.4, 3),
      dim: clamp(num(savedAnim.dim, num(sharedAnim.dim, 0)), 0, 1),
    },
  };
}

// The level motion a saved setup keeps in the shared levels, by level id.
export function savedLevelBands(saved) {
  const out = {};
  (Array.isArray(saved && saved.levels) ? saved.levels : []).forEach((level) => {
    if (level && level.id) out[level.id] = { bounce: level.bounce, shake: level.shake, dark: level.dark };
  });
  return out;
}

// The people saved from the Discord Link: one id, one name and one model each.
// A broken or too long list is cut down here, so the rest of the app can trust it.
export function normalisePeople(saved) {
  const list = Array.isArray(saved) ? saved : [];
  const out = [];
  list.forEach((person) => {
    if (!person || !person.id || !person.model) return;
    if (out.length >= MAX_PEOPLE) return;
    const id = String(person.id);
    if (out.some((p) => p.id === id)) return;
    out.push({
      id,
      name: String(person.name || 'Someone').slice(0, 20),
      model: String(person.model),
    });
  });
  return out;
}

// The extra voices by number. An older setup kept only voice 2, so that saved
// block is read again as voice 2.
export function normaliseVoices(saved, oldGate) {
  const map = saved && typeof saved === 'object' ? saved.voices : null;
  const old = saved && typeof saved === 'object' ? saved.voice2 : null;
  const voices = {};
  EXTRA_VOICES.forEach((n) => {
    const src = (map && map[n]) || (n === 2 ? old : null);
    // The shared block is only a starting point for a person with no numbers yet.
    voices[n] = normaliseVoice(src, { anim: saved && saved.anim, bands: savedLevelBands(saved) });
    // An older setup had one gate for every voice. It stays on for each voice.
    if (oldGate && oldGate.on && !(src && src.gate)) {
      voices[n].gate = { on: true, level: clamp(num(oldGate.level, 0.15), 0, 0.3) };
    }
  });
  return voices;
}

// Picture models that come with the app. A setup saved before a model arrived
// gets it once, through its seen flag; the flag also keeps a model the user
// removes removed. oldNames and oldFiles are the names and file prefixes of
// earlier builds, so a saved setup moves over without a broken card.
export const STARTER_MODELS = [
  {
    id: 'm6', name: 'Leon', seen: 'lizardSeen', filePrefix: 'starter/leon-',
    oldNames: ['Lizard', 'Vex'], oldFiles: ['starter/lizard-', 'starter/vex-'],
    frames: {
      idle: 'starter/leon-idle.webp',
      blink: 'starter/leon-blink.webp',
      talk: 'starter/leon-talk.webp',
      talkBlink: 'starter/leon-talkBlink.webp',
      loud: 'starter/leon-loud.webp',
    },
  },
  {
    id: 'm5', name: 'Astrid', seen: 'pilotSeen', filePrefix: 'starter/astrid-',
    oldNames: ['Pilot', 'Luna'], oldFiles: ['starter/pilot-', 'starter/luna-'],
    frames: {
      idle: 'starter/astrid-idle.webp',
      blink: 'starter/astrid-blink.webp',
      talk: 'starter/astrid-talk.webp',
      talkBlink: 'starter/astrid-talkBlink.webp',
      loud: 'starter/astrid-loud.webp',
      loudBlink: 'starter/astrid-loudBlink.webp',
    },
  },
];

export function normaliseState(saved) {
  const base = defaultState();
  if (!saved || typeof saved !== 'object') return base;
  const merged = {
    activeModel: saved.activeModel,
    mic: { ...base.mic, ...(saved.mic || {}), gate: { ...base.mic.gate, ...((saved.mic && saved.mic.gate) || {}) } },
    voices: normaliseVoices(saved, saved.mic && saved.mic.gate),
    people: normalisePeople(saved.people),
    keys: { ...base.keys, ...(saved.keys || {}) },
    levels: buildLevels(saved),
    anim: { ...base.anim, ...(saved.anim || {}) },
    window: { ...base.window, ...(saved.window || {}) },
    spout: {
      on: !!(saved.spout && saved.spout.on),
      fps: clamp(num(saved.spout && saved.spout.fps, 25), 5, 30) || 25,
      names: { ...((saved.spout && saved.spout.names) || {}) },
    },
    models: Array.isArray(saved.models) && saved.models.length ? saved.models : base.models,
  };
  // A hand-edited or broken file must not hold a blink length that the slider
  // cannot show. Each person's numbers are clamped where they are read.
  merged.anim.blinkHold = clamp(num(merged.anim.blinkHold, 125), 60, 400);
  merged.models = merged.models.filter((model) => model && typeof model === 'object');
  if (merged.models.length === 0) merged.models = base.models;
  // An older setup had one background for every avatar. Each model that has no
  // background of its own gets that one, so the look stays the same.
  if (saved.background && typeof saved.background === 'object') {
    merged.models.forEach((model) => {
      if (model && typeof model === 'object' && model.background === undefined) model.background = saved.background;
    });
  }
  merged.models.forEach(normaliseModel);
  // Mochi is gone from the app in 1.16.9. A setup saved by an older build still
  // holds the spare Mochi card (m4), or the old Mochi drawing in m1. A card
  // that holds the user's own pictures stays as an ordinary picture model.
  merged.models = merged.models.filter((model) => {
    const hasPictures = (model.poses || []).some((pose) => pose.frames && Object.keys(pose.frames).length > 0);
    if (hasPictures) return true;
    if (model.id === 'm4') return false;
    if (model.id === 'm1' && model.name === 'Mochi') return false;
    return true;
  });
  if (merged.models.length === 0) merged.models = base.models;
  // Starter picture models: an older setup gets a model it never saw once.
  STARTER_MODELS.forEach((spec) => {
    if (merged[spec.seen] === true) return;
    if (merged.models.length < MAX_MODELS && !merged.models.some((model) => model.id === spec.id)) {
      const used = new Set(merged.models.map((model) => modelSlotOf(model)));
      let slot = 0;
      for (let n = 1; n <= MODEL_SLOTS; n += 1) if (!used.has(n)) { slot = n; break; }
      merged.models.push({
        id: spec.id,
        name: spec.name,
        slot: slot || null,
        brightness: 1,
        background: { mode: 'transparent', color: '#1a142c', image: null },
        activePose: 'pose-default',
        poses: [{ id: 'pose-default', name: 'Default', frames: { ...spec.frames } }],
      });
    }
    merged[spec.seen] = true;
  });
  // Older builds gave these models other names and other file names. A setup
  // saved by an older build moves over. A name the user typed stays.
  merged.models.forEach((model) => {
    const spec = STARTER_MODELS.find((s) => s.id === model.id);
    if (!spec) return;
    if (spec.oldNames.includes(model.name)) model.name = spec.name;
    (model.poses || []).forEach((pose) => {
      if (!pose.frames) return;
      Object.keys(pose.frames).forEach((key) => {
        let src = pose.frames[key];
        if (typeof src !== 'string') return;
        spec.oldFiles.forEach((oldPrefix) => {
          if (src.indexOf(oldPrefix) === 0) src = spec.filePrefix + src.slice(oldPrefix.length);
        });
        pose.frames[key] = src;
      });
    });
  });
  assignSlots(merged.models);
  // A saved person whose avatar was deleted keeps a place, on the first avatar.
  merged.people.forEach((person) => {
    if (!merged.models.some((m) => m.id === person.model)) person.model = merged.models[0].id;
  });
  if (!merged.models.some((m) => m.id === merged.activeModel)) merged.activeModel = merged.models[0].id;
  // Each extra avatar starts on a model of its own, so no two avatars show the
  // same picture at first. A model that is already picked is kept.
  const usedModels = new Set([merged.activeModel]);
  EXTRA_VOICES.forEach((n) => {
    const voice = merged.voices[n];
    if (!voice.model || !merged.models.some((m) => m.id === voice.model)) {
      const other = merged.models.find((model) => !usedModels.has(model.id)) || merged.models[0];
      voice.model = other ? other.id : '';
    }
    // A saved person's own avatar is dropped if its model is gone.
    if (voice.personModel && !merged.models.some((m) => m.id === voice.personModel)) voice.personModel = '';
    usedModels.add(voice.model);
  });
  return merged;
}
