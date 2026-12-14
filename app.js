import { BUILTIN_MODELS } from './models.js';
import { createLink } from './link.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const STORE_KEY = 'pngtuber-studio-v1';
const PAGE_PARAMS = new URLSearchParams(location.search);
const overlayMode = PAGE_PARAMS.has('overlay');
// Voice 1 is your own mic. Voices 2, 3 and 4 are three virtual cables: one cable
// carries one more person. Each avatar window loads with ?voice=3 and reads that
// voice's own device, gain, bands and model from the one saved setup.
const EXTRA_VOICES = [2, 3, 4];
const ALL_VOICES = [1, ...EXTRA_VOICES];

// The Discord Link is a separate program that says who is talking in a Discord
// call. The app works without it, so a missing Link is silent.
const link = createLink(() => publishLink());
// The Link sends talking or quiet, never a loudness. A mouth that sits wide open
// for a whole sentence looks wrong, so this window makes a movement of its own
// inside these two numbers, the way a voice would.
const LINK_TALK_LOW = 0.45;
const LINK_TALK_HIGH = 0.9;
let linkOwned = false;
let linkSpeaking = false;
let linkWobble = 0.6;
let linkWobbleAt = 0;

// The level a linked person gives this window, or -1 when this window is not
// linked and must use its own cable as before.
function linkLevel(now) {
  if (!linkOwned) return -1;
  if (!linkSpeaking) return 0;
  if (now >= linkWobbleAt) {
    linkWobbleAt = now + 70 + Math.random() * 90;
    linkWobble = LINK_TALK_LOW + Math.random() * (LINK_TALK_HIGH - LINK_TALK_LOW);
  }
  return linkWobble;
}
const voiceNo = (() => {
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
const LEVELS = [
  { id: 'whisper', name: 'Whisper', from: 0.05, to: 0.2, enabled: false, bounce: 16, shake: 0, dark: 0 },
  { id: 'talk', name: 'Talk', from: 0.2, to: 0.7, enabled: true, bounce: 16, shake: 0, dark: 0 },
  { id: 'loud', name: 'Loud', from: 0.7, to: 1, enabled: true, bounce: 16, shake: 5, dark: 0 },
  { id: 'yell', name: 'Yell', from: 0.86, to: 0.94, enabled: false, bounce: 16, shake: 5, dark: 0 },
  { id: 'scream', name: 'Scream', from: 0.94, to: 1, enabled: false, bounce: 16, shake: 5, dark: 0 },
];

// One key per action, saved with the setup. A pose and a model each get a direct
// key, so the number pad stays free for the game. Every voice gets its own mic
// key, its own avatar key and its own eight pose keys, so one key never moves the
// wrong avatar. The pose names keep their letters: A for voice 2, B for voice 3
// and C for voice 4. Voice 1 keeps the plain names.
const POSE_LETTER = { 1: '', 2: 'A', 3: 'B', 4: 'C' };
const poseKeyId = (voice, n) => 'pose' + (POSE_LETTER[voice] || '') + n;
const KEY_ACTIONS = [];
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
// 8 models hold a key slot. The rest are reserves, and up to 24 models are kept.
const MODEL_SLOTS = 8;
const MAX_MODELS = 24;
// Saved people from the Discord Link. Eight is the most the app keeps.
const MAX_PEOPLE = 8;
const DEFAULT_KEYS = { mic: 'Alt+M', mic2: 'Alt+N', avatar: 'Alt+H', avatar2: 'Alt+J' };

function defaultKeys() {
  const keys = {};
  KEY_ACTIONS.forEach((action) => { keys[action.id] = DEFAULT_KEYS[action.id] || ''; });
  return keys;
}

// Send a line to the log file in the desktop app. In a plain browser it does nothing.
function logToFile(text) {
  if (window.desktop && typeof window.desktop.log === 'function') window.desktop.log(text);
}

function frameSlots() {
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

const makeId = () => 'pose-' + Math.random().toString(36).slice(2, 8);
const num = (v, fallback) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/* ---------- state ---------- */

function defaultState() {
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
    background: { mode: 'transparent', color: '#1a142c', image: null },
    models: BUILTIN_MODELS.map((m, index) => ({
      id: m.id,
      name: m.name,
      slot: index < MODEL_SLOTS ? index + 1 : null,
      brightness: 1,
      activePose: 'pose-default',
      poses: [{ id: 'pose-default', name: 'Default', frames: {} }],
    })),
  };
}

// Each extra voice keeps its own band edges. The on/off switch of each level and
// the pictures stay shared, so one model has one set of pictures.
function normaliseVoice(saved, fallback) {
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
function savedLevelBands(saved) {
  const out = {};
  (Array.isArray(saved && saved.levels) ? saved.levels : []).forEach((level) => {
    if (level && level.id) out[level.id] = { bounce: level.bounce, shake: level.shake, dark: level.dark };
  });
  return out;
}

// The people saved from the Discord Link: one id, one name and one model each.
// A broken or too long list is cut down here, so the rest of the app can trust it.
function normalisePeople(saved) {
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
function normaliseVoices(saved, oldGate) {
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
const STARTER_MODELS = [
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

function normaliseState(saved) {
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
    background: { ...base.background, ...(saved.background || {}) },
    models: Array.isArray(saved.models) && saved.models.length ? saved.models : base.models,
  };
  // A hand-edited or broken file must not hold a blink length that the slider
  // cannot show. Each person's numbers are clamped where they are read.
  merged.anim.blinkHold = clamp(num(merged.anim.blinkHold, 125), 60, 400);
  merged.models = merged.models.filter((model) => model && typeof model === 'object');
  if (merged.models.length === 0) merged.models = base.models;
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

/* ---------- picture store ---------- */

// Pictures are big. They live in IndexedDB, which has room for many megabytes.
// The small setup in localStorage keeps only a short id for each picture.
const PIC_PREFIX = 'pic:';
// A frame whose picture did not come back from the store keeps this mark, so
// its box can say "Picture missing" instead of going quiet.
const PIC_MISSING = 'pic-missing:';
const isMissingPic = (value) => typeof value === 'string' && value.startsWith(PIC_MISSING);
let picDbPromise = null;

function picDb() {
  if (!picDbPromise) {
    picDbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open('pngtuber-studio-pictures', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('pictures');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('The picture store did not open.'));
    });
  }
  return picDbPromise;
}

function picTx(mode, run) {
  return picDb().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction('pictures', mode);
    const store = tx.objectStore('pictures');
    const out = run(store);
    tx.oncomplete = () => resolve(out);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}

function picPut(entries) {
  if (!entries.length) return Promise.resolve();
  return picTx('readwrite', (store) => { entries.forEach(([id, data]) => store.put(data, id)); });
}

function picGet(ids) {
  if (!ids.length) return Promise.resolve({});
  return picTx('readonly', (store) => {
    const found = {};
    ids.forEach((id) => {
      const req = store.get(id);
      req.onsuccess = () => { if (typeof req.result === 'string') found[id] = req.result; };
    });
    return found;
  });
}

function picClear() {
  return picTx('readwrite', (store) => { store.clear(); });
}

// Remove pictures that the setup no longer uses.
function picPrune(keep) {
  return picTx('readwrite', (store) => {
    const req = store.getAllKeys();
    req.onsuccess = () => {
      req.result.forEach((key) => { if (!keep.has(key)) store.delete(key); });
    };
  });
}

// One id for the same picture, so two copies are saved once.
function picId(data) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < data.length; i++) {
    hash ^= data.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36) + '-' + data.length.toString(36);
}

// Every picture id a saved setup still asks for, including a picture that did
// not load. That keeps the store from pruning a picture that is only unread.
function picIdsIn(lean) {
  const ids = [];
  const note = (value) => {
    if (typeof value !== 'string') return;
    if (value.startsWith(PIC_PREFIX)) ids.push(value.slice(PIC_PREFIX.length));
    else if (isMissingPic(value)) ids.push(value.slice(PIC_MISSING.length));
  };
  (lean.models || []).forEach((model) => (model.poses || []).forEach((pose) => Object.values(pose.frames || {}).forEach(note)));
  if (lean.background) note(lean.background.image);
  return ids;
}

// Take the pictures out of a copy of the setup and swap in their ids.
function picturesOut(source) {
  const pictures = [];
  const seen = new Set();
  const take = (value) => {
    if (typeof value !== 'string' || !value.startsWith('data:')) return value;
    const id = picId(value);
    if (!seen.has(id)) {
      seen.add(id);
      pictures.push([id, value]);
    }
    return PIC_PREFIX + id;
  };
  const copy = JSON.parse(JSON.stringify(source));
  (copy.models || []).forEach((model) => (model.poses || []).forEach((pose) => {
    Object.keys(pose.frames || {}).forEach((key) => { pose.frames[key] = take(pose.frames[key]); });
  }));
  if (copy.background) copy.background.image = take(copy.background.image);
  return { lean: copy, pictures };
}

// Put the pictures back into a saved setup.
async function picturesBack(lean) {
  const ids = new Set();
  const note = (value) => {
    if (typeof value === 'string' && value.startsWith(PIC_PREFIX)) ids.add(value.slice(PIC_PREFIX.length));
  };
  (lean.models || []).forEach((model) => (model.poses || []).forEach((pose) => Object.values(pose.frames || {}).forEach(note)));
  if (lean.background) note(lean.background.image);
  if (!ids.size) return lean;
  const found = await picGet([...ids]);
  const put = (value) => {
    if (typeof value !== 'string' || !value.startsWith(PIC_PREFIX)) return value;
    const id = value.slice(PIC_PREFIX.length);
    // Keep the frame and mark it, so the box can say the picture is missing.
    return found[id] || (PIC_MISSING + id);
  };
  const filled = JSON.parse(JSON.stringify(lean));
  (filled.models || []).forEach((model) => (model.poses || []).forEach((pose) => {
    Object.keys(pose.frames || {}).forEach((key) => { pose.frames[key] = put(pose.frames[key]); });
  }));
  if (filled.background) filled.background.image = put(filled.background.image);
  return filled;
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

let state = defaultState();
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
function queueSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 250);
}

async function saveNow() {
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
function toast(message, isError, action) {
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

/* ---------- model helpers ---------- */

// Keep the ranges in order. A level starts where the level before it ends, or
// higher, and it ends before the next level starts. The gap between two levels
// is a rest: the mouth closes there.
function clampLevels(levels) {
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

function buildLevels(saved) {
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

function normaliseFrames(frames) {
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
function assignSlots(models) {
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
const PIC_SIZES = [1400, 1000, 700];

function normaliseModel(model) {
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
  if (!model.poses.some((p) => p.id === model.activePose)) model.activePose = model.poses[0].id;
  if (!model.poses.some((p) => p.id === model.previousPose)) model.previousPose = null;
}

const builtinById = (id) => BUILTIN_MODELS.find((m) => m.id === id);

// The models that come with the app and stay: the sample sheep in the m1 slot
// and the two drawings. Every other model is one the user can remove.
const isAppModel = (id) => id === 'm1' || !!builtinById(id);

// A model draws something when it has the built-in art or its own picture.
function modelHasArt(model) {
  if (!model) return false;
  return !!builtinById(model.id) || isPictureModel(model);
}

// The slot number of a model, without reading the live state. The setup is
// cleaned up before the state exists, so that path needs its own copy.
function modelSlotOf(model) {
  const slot = Number(model && model.slot);
  return Number.isInteger(slot) && slot >= 1 && slot <= MODEL_SLOTS ? slot : 0;
}

function modelInSlot(slot) {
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

function activeModel() {
  // An extra avatar draws its own model. Voice 1 draws the pick.
  if (voiceNo > 1) return voiceModel();
  return state.models.find((m) => m.id === state.activeModel) || state.models[0];
}

/* ---------- voices ---------- */

// The bands of one extra voice: the shared level names and switches, with its
// own From and To.
function voiceBands(voice) {
  const bands = (state.voices[voice] && state.voices[voice].bands) || {};
  return state.levels.map((level) => {
    const band = bands[level.id] || {};
    return {
      ...level,
      from: num(band.from, level.from),
      to: num(band.to, level.to),
      bounce: clamp(num(band.bounce, level.bounce), 0, 40),
      shake: clamp(num(band.shake, level.shake), 0, 16),
      dark: clamp(num(band.dark, level.dark), 0, 100),
    };
  });
}

// The animation numbers one person uses. Voice 1 keeps them in state.anim, and
// each other person keeps their own copy.
function voiceAnim(voice) {
  const base = state.anim || {};
  if (voice > 1 && state.voices[voice] && state.voices[voice].anim) {
    return { ...base, ...state.voices[voice].anim };
  }
  return base;
}

// The bands this window uses. The studio and the first avatar use voice 1.
function voiceLevels() {
  return voiceNo > 1 && state.voices[voiceNo] ? voiceBands(voiceNo) : state.levels;
}

// A linked person sends talking or quiet, never a loudness, so the bands have
// nothing to measure. The Talk level is the one that fits a talking flag.
function talkLevel() {
  const bands = voiceLevels().filter((band) => band.enabled !== false);
  return bands.find((band) => band.id === 'talk') || bands[0] || null;
}

function voiceGain() {
  if (voiceNo > 1 && state.voices[voiceNo]) return num(state.voices[voiceNo].gain, 1) || 1;
  return num(state.mic && state.mic.gain, 1) || 1;
}

function voiceModel() {
  if (voiceNo > 1 && state.voices[voiceNo]) {
    const v = state.voices[voiceNo];
    const id = v.personModel || v.model;
    return state.models.find((m) => m.id === id) || state.models[0];
  }
  return state.models.find((m) => m.id === state.activeModel) || state.models[0];
}

// The gate of one voice. Voice 1 keeps it in state.mic; each cable has its own.
function voiceGate(voice) {
  if (voice > 1 && state.voices[voice]) return state.voices[voice].gate || { on: true, level: 0.15 };
  return (state.mic && state.mic.gate) || { on: true, level: 0.15 };
}

// Write band edges back to the list they came from: voice 1 or an extra voice.
// The studio edits every list, so the voice number decides, not the window.
function commitBands(levels, voice) {
  const extra = voice > 1 ? state.voices[voice] : null;
  levels.forEach((level) => {
    if (extra) {
      extra.bands[level.id] = {
        from: level.from,
        to: level.to,
        bounce: num(level.bounce, 16),
        shake: num(level.shake, 0),
        dark: num(level.dark, 0),
      };
    } else {
      const saved = state.levels.find((l) => l.id === level.id);
      if (saved) {
        saved.from = level.from;
        saved.to = level.to;
        saved.bounce = num(level.bounce, saved.bounce);
        saved.shake = num(level.shake, saved.shake);
        saved.dark = num(level.dark, saved.dark);
      }
    }
  });
}

function activePose(model) {
  const m = model || activeModel();
  return m.poses.find((p) => p.id === m.activePose) || m.poses[0];
}

function isPictureModel(model) {
  const m = model || activeModel();
  const pose = activePose(m);
  return !!(pose.frames && pose.frames.idle && !isMissingPic(pose.frames.idle));
}

function firstIdle(model) {
  for (const pose of model.poses) {
    if (pose.frames && pose.frames.idle && !isMissingPic(pose.frames.idle)) return pose.frames.idle;
  }
  return null;
}

function topLevel() {
  const on = enabledLevels();
  return on.length ? on[on.length - 1] : null;
}

function enabledLevels() {
  return voiceLevels().filter((level) => level.enabled !== false);
}

function pickLevel(env, current) {
  // The highest level whose range holds the volume wins.
  const levels = voiceLevels();
  for (let i = levels.length - 1; i >= 0; i--) {
    const level = levels[i];
    if (level.enabled === false) continue;
    if (env >= level.from && env <= level.to) return level;
  }
  // A small margin keeps a level steady at its own edges.
  if (current && current.enabled !== false && env >= current.from - 0.02 && env <= current.to + 0.02) return current;
  return null;
}

/* ---------- audio ---------- */

const audio = { ctx: null, analyser: null, stream: null, buf: null };
let micOn = false;
// The mic key closes the mic without stopping the stream, so it opens again at once.
let micMuted = false;
// Voice 1 has one mic and one owner: the studio page opens it and sends the
// level here. So the avatar stays still until the studio mic is open, and the
// two windows never fight over the same input.
let remoteLevel = -1;
// When the last level arrived. A studio that stops sending must not leave the
// mouth open, so an old level becomes a rest.
let remoteLevelAt = 0;
const REMOTE_LEVEL_MAX_AGE = 1500;
function receiveRemoteLevel(voice, level, status) {
  if (Number(voice) !== voiceNo) return;
  // Only a live studio opens the mouth; hidden or muted sends a rest.
  remoteLevel = status === 'live' ? clamp(num(level, 0), 0, 1) : 0;
  remoteLevelAt = performance.now();
}

async function startMic(deviceId) {
  try {
    stopMic();
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
      },
    });
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = audio.ctx || new Ctx();
    if (ctx.state === 'suspended') await ctx.resume();
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    // A longer window gives a steadier volume, so a click or a breath does not
    // count as a loud word.
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.3;
    source.connect(analyser);
    audio.ctx = ctx;
    audio.analyser = analyser;
    audio.stream = stream;
    audio.buf = new Float32Array(analyser.fftSize);
    // Windows can end the input on its own, for example when the device changes.
    const track = stream.getAudioTracks()[0];
    if (track) {
      track.addEventListener('ended', () => {
        if (!micOn) return;
        restartMic('the track ended');
      });
    }
    micOn = true;
    // A start the user asked for opens the mic again after the restart limit.
    restartStopped = false;
    mutedHintShown = false;
    $('micBtn').textContent = 'Mic on';
    $('micBtn').classList.remove('primary');
    $('micHint').textContent = MIC_LIVE_HINT;
    $('overlayMic').textContent = 'Click to start mic';
    $('overlayMic').classList.remove('show');
    await fillDevices();
  } catch (err) {
    console.error(err);
    logToFile('Mic did not start: ' + (err && err.message ? err.message : err));
    $('micHint').textContent = 'The mic did not start. Allow the microphone in the browser and try again.';
    $('overlayMic').textContent = 'Mic blocked. Click to retry.';
    $('overlayMic').classList.add('show');
    toast(overlayMode
      ? 'The mic did not start. Click the button to try again.'
      : 'Mic did not start. Check the browser permission.', overlayMode);
  }
}

function stopMic() {
  if (audio.stream) audio.stream.getTracks().forEach((t) => t.stop());
  audio.stream = null;
  audio.analyser = null;
  micOn = false;
  $('micBtn').textContent = 'Enable microphone';
  $('micBtn').classList.add('primary');
  $('micHint').textContent = 'The browser asks for the mic. Each level is a band of volume.';
  if (overlayMode) $('overlayMic').classList.add('show');
}

// The mic can stop after a while: Windows changes the device, or another app
// takes it. Two signs mean the input is in trouble: a track that has ended and
// a track that the system has muted. Only the ended track is opened again.
let restarting = false;
let restartStopped = false;
let mutedHintShown = false;
// A restart is a fresh ask for the input. Three asks in five minutes is enough:
// after that the device is most likely gone, and more asks only fill the log.
const RESTART_LIMIT = 3;
const RESTART_WINDOW_MS = 5 * 60 * 1000;
const restartTimes = [];

function restartAllowed() {
  const now = Date.now();
  while (restartTimes.length && now - restartTimes[0] > RESTART_WINDOW_MS) restartTimes.shift();
  return restartTimes.length < RESTART_LIMIT;
}

const MIC_LIVE_HINT = 'Mic is live. Whisper, talk or shout to move through your levels.';
const MIC_MUTED_HINT = 'Windows muted the mic track. The app does not open a muted mic again. Check the mic in Windows.';

// The mic has died three times in five minutes. The app closes it for good and
// waits for the user: one log line, one message, no more restarts.
function stopRestarts() {
  const message = 'The mic stopped ' + RESTART_LIMIT + ' times in five minutes, so the app stopped opening it again. Check the mic, then click Enable microphone.';
  logToFile('Mic restarts stopped: ' + RESTART_LIMIT + ' restarts in five minutes.');
  stopMic();
  restartStopped = true;
  $('micHint').textContent = message;
  toast(message, true);
}

// The audio clock can stop on its own, for example after the PC sleeps or when
// Windows moves the device. The analyser then hands out old samples and the
// avatar freezes, so the clock is started again. One log line for each drop.
let clockDown = false;

function repairAudioClock() {
  const ctx = audio.ctx;
  if (!ctx) return;
  if (ctx.state === 'running') {
    clockDown = false;
    return;
  }
  if (!clockDown) {
    clockDown = true;
    logToFile('Audio clock was ' + ctx.state + '. Starting it again.');
  }
  ctx.resume().catch((err) => {
    if (!clockDown) return;
    clockDown = false;
    logToFile('Audio clock did not start: ' + (err && err.message ? err.message : err));
  });
}

async function restartMic(why) {
  if (restarting || restartStopped) return;
  if (!restartAllowed()) {
    stopRestarts();
    return;
  }
  restarting = true;
  restartTimes.push(Date.now());
  logToFile('Mic restarted: ' + why + '.');
  try {
    await startMic(currentDevice() || undefined);
  } finally {
    restarting = false;
  }
}

function watchMic() {
  if (!micOn || micMuted || restarting || restartStopped) return;
  if (!audio.analyser || !audio.buf) return;
  repairAudioClock();
  const track = audio.stream && audio.stream.getAudioTracks()[0];
  if (!track || track.readyState === 'ended') {
    restartMic('the track ended');
    return;
  }
  // A muted track is a device problem, not a dead input. A restart cannot fix
  // it, so the app says what is wrong and waits.
  if (track.muted) {
    if (!mutedHintShown) {
      mutedHintShown = true;
      logToFile('The mic track is muted by the system.');
      $('micHint').textContent = MIC_MUTED_HINT;
      toast('Windows muted the mic. Check the microphone in Windows.', true);
    }
    return;
  }
  // Windows gave the input back, so the hint goes away.
  if (mutedHintShown) {
    mutedHintShown = false;
    logToFile('The mic track is not muted any more.');
    $('micHint').textContent = MIC_LIVE_HINT;
  }
}

setInterval(watchMic, 5000);

// Select a saved input in one list. A pick that Windows does not offer any more
// keeps an option of its own, so the box names it instead of falling back to the
// system input. The fresh device list and the saved setup both come through here.
function setDevicePick(select, pick) {
  if (!select) return;
  const wanted = typeof pick === 'string' ? pick : '';
  const known = Array.prototype.some.call(select.options, (option) => option.value === wanted);
  if (wanted && !known) {
    select.insertAdjacentHTML('beforeend', '<option value="' + esc(wanted) + '">Missing input (old pick)</option>');
  }
  select.value = wanted;
}

// Build one input list from the devices this PC offers, then select the pick.
function fillDeviceSelect(select, inputs, pick) {
  if (!select) return;
  const wanted = typeof pick === 'string' ? pick : select.value;
  select.innerHTML = '<option value="">System default</option>' +
    inputs.map((d, i) => `<option value="${esc(d.deviceId)}">${esc(d.label || 'Microphone ' + (i + 1))}</option>`).join('');
  setDevicePick(select, wanted);
}

async function fillDevices() {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const inputs = devices.filter((d) => d.kind === 'audioinput');
    fillDeviceSelect($('deviceSelect'), inputs);
    // Each extra voice has its own list and keeps its own pick.
    EXTRA_VOICES.forEach((voice) => {
      fillDeviceSelect($('deviceSelect' + voice), inputs, (state.voices[voice] && state.voices[voice].device) || '');
    });
  } catch {
    /* device list is optional */
  }
}

/* ---------- level calibration ---------- */

function setLevelRange(id, from, to) {
  const level = state.levels.find((l) => l.id === id);
  if (!level) return;
  level.from = clamp(from, 0.02, 0.98);
  level.to = clamp(to, 0.04, 1);
}

// Watch the mic for a moment and return the level you hold most of the time.
// The loudest moment is ignored, because one word can be much louder than the
// rest of a sentence and would push every level up with it.
function measureTypical(label, ms) {
  return new Promise((resolve) => {
    const btn = $('calibrate');
    const samples = [];
    const start = performance.now();
    const step = () => {
      const value = rawLevel();
      if (value > 0.02) samples.push(value); // skip the pauses between words
      const left = Math.max(0, ms - (performance.now() - start));
      btn.textContent = label + ' ' + Math.ceil(left / 1000);
      if (left > 0) {
        requestAnimationFrame(step);
        return;
      }
      samples.sort((a, b) => a - b);
      resolve(samples.length ? samples[Math.floor(samples.length / 2)] : 0);
    };
    step();
  });
}

// Your normal voice sits inside the Talk range. Loud starts where Talk ends and
// ends below your shout, so a slightly louder word stays on Talk and only a
// raised voice opens Loud. Both voices use this.
function bandsFromVoice(normal, shout) {
  const shouted = shout > normal * 1.25;
  const talkFrom = clamp(normal * 0.65, 0.05, 0.62);
  const talkTo = clamp(normal * 1.3, talkFrom + 0.08, 0.8);
  const loudTo = shouted
    ? clamp(normal + (shout - normal) * 0.8, talkTo + 0.06, 0.96)
    : clamp(talkTo + 0.14, talkTo + 0.06, 0.9);
  return { shouted, talkFrom, talkTo, loudTo, gap: loudTo - talkTo };
}

let calibrating = false;

async function calibrateLevels() {
  if (calibrating) return;
  calibrating = true;
  const btn = $('calibrate');
  btn.disabled = true;
  try {
    if (!micOn) await startMic(currentDevice() || undefined);
    if (!micOn) {
      toast('Turn the mic on first, then calibrate.', true);
      return;
    }
    const normal = await measureTypical('Speak normally…', 3000);
    const shout = await measureTypical('Now shout…', 3000);
    if (normal < 0.03) {
      logToFile('Calibration: the mic heard nothing.');
      toast('The mic heard nothing. Check the mic and try again.', true);
      return;
    }
    // Your normal voice sits inside the Talk range. Loud starts where Talk ends
    // and ends below your shout, so a slightly louder word stays on Talk and
    // only a raised voice opens Loud.
    const { shouted, talkFrom, talkTo, loudTo, gap } = bandsFromVoice(normal, shout);
    setLevelRange('whisper', 0.02, talkFrom);
    setLevelRange('talk', talkFrom, talkTo);
    setLevelRange('loud', talkTo, loudTo);
    setLevelRange('yell', loudTo, loudTo + gap * 0.8);
    setLevelRange('scream', loudTo + gap * 0.8, 1);
    clampLevels(state.levels);
    renderLevels();
    queueSave();
    logToFile('Calibration: Talk ' + Math.round(talkFrom * 100) + ' to ' + Math.round(talkTo * 100) + ' %, Loud ' + Math.round(talkTo * 100) + ' to ' + Math.round(loudTo * 100) + ' %, shout ' + (shouted ? 'louder' : 'not louder') + '.');
    toast('Levels set. Talk ' + Math.round(talkFrom * 100) + '–' + Math.round(talkTo * 100) + ' %. Loud starts at ' + Math.round(talkTo * 100) + ' %.'
      + (shouted ? '' : ' The shout was not louder than your voice. Try again and shout.'));
  } catch (err) {
    console.error(err);
    toast('The calibration did not finish.', true);
  } finally {
    calibrating = false;
    btn.disabled = false;
    btn.textContent = 'Calibrate levels';
  }
}

/* ---------- extra voices ---------- */

// Measure one extra input for a few seconds. Its avatar window holds that input,
// but calibration runs here, on a short stream of its own, so the studio window
// can do it with one button.
async function measureVoiceInput(voice, btn, label, ms, bandGain) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  const ctx = audio.ctx || new Ctx();
  if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
  const deviceId = (state.voices[voice] && state.voices[voice].device) || '';
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
    },
  });
  const source = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 2048;
  analyser.smoothingTimeConstant = 0.3;
  source.connect(analyser);
  const buf = new Float32Array(analyser.fftSize);
  const samples = [];
  const start = performance.now();
  try {
    while (performance.now() - start < ms) {
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i += 1) sum += buf[i] * buf[i];
      const rms = Math.sqrt(sum / buf.length) * bandGain;
      const value = clamp((20 * Math.log10(rms + 1e-7) + 55) / 50, 0, 1);
      if (value > 0.02) samples.push(value);
      const left = Math.max(0, ms - (performance.now() - start));
      btn.textContent = label + ' ' + Math.ceil(left / 1000);
      await new Promise((r) => setTimeout(r, 16));
    }
  } finally {
    source.disconnect();
    stream.getTracks().forEach((t) => t.stop());
  }
  samples.sort((a, b) => a - b);
  return samples.length ? samples[Math.floor(samples.length / 2)] : 0;
}

const calibratingVoices = new Set();

async function calibrateVoice(voice) {
  if (calibratingVoices.has(voice)) return;
  calibratingVoices.add(voice);
  const btn = $('calibrate' + voice);
  if (btn) btn.disabled = true;
  try {
    const gain = num(state.voices[voice] && state.voices[voice].gain, 1) || 1;
    const normal = await measureVoiceInput(voice, btn, 'Speak normally…', 3000, gain);
    const shout = await measureVoiceInput(voice, btn, 'Now shout…', 3000, gain);
    if (normal < 0.03) {
      logToFile('Calibration for voice ' + voice + ': the input heard nothing.');
      toast('Voice ' + voice + ' heard nothing. Check that input in Windows and try again.', true);
      return;
    }
    const bands = bandsFromVoice(normal, shout);
    // A calibration sets From and To only. Bounce, Shake and Dark stay as this
    // person set them, so one press of Calibrate loses nothing.
    const edges = {
      whisper: { from: 0.02, to: bands.talkFrom },
      talk: { from: bands.talkFrom, to: bands.talkTo },
      loud: { from: bands.talkTo, to: bands.loudTo },
      yell: { from: bands.loudTo, to: bands.loudTo + bands.gap * 0.8 },
      scream: { from: bands.loudTo + bands.gap * 0.8, to: 1 },
    };
    const old = {};
    voiceBands(voice).forEach((level) => { old[level.id] = level; });
    state.voices[voice].bands = Object.fromEntries(Object.entries(edges).map(([id, edge]) => {
      const before = old[id] || {};
      return [id, {
        ...before,
        from: edge.from,
        to: edge.to,
        bounce: clamp(num(before.bounce, 16), 0, 40),
        shake: clamp(num(before.shake, 0), 0, 16),
        dark: clamp(num(before.dark, 0), 0, 100),
      }];
    }));
    renderLevels();
    queueSave();
    logToFile('Calibration for voice ' + voice + ': Talk ' + Math.round(bands.talkFrom * 100) + ' to ' + Math.round(bands.talkTo * 100) + ' %.');
    toast('Voice ' + voice + ' levels set. Talk ' + Math.round(bands.talkFrom * 100) + '–' + Math.round(bands.talkTo * 100) + ' %.'
      + (bands.shouted ? '' : ' The shout was not louder than the voice. Try again and shout.'));
  } catch (err) {
    console.error(err);
    toast('Voice ' + voice + ' did not answer. Check that input in Windows.', true);
  } finally {
    calibratingVoices.delete(voice);
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Calibrate voice ' + voice;
    }
  }
}

/* ---------- easter egg ---------- */

// CaliJJ is a sneaky egg hunter. No BEES for you!!

// The maker logo plays MYEH once a calendar day. The day is a local date, so it
// comes back at midnight, not 24 hours after the last click.
const EGG_KEY = 'pngtuber-myeh-day';
// The only two addresses the app may open: the Spout2 plugin and our issues page.
const ISSUES_LINK = 'https://github.com/GrymmestGaming/PNG-Tuber-Studio/issues/new/choose';
const EGG_FILES = ['myeh.mp3', 'myeh.wav', 'myeh.ogg', 'myeh.m4a'];

function todayStamp() {
  const d = new Date();
  const two = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate());
}

function playEasterEgg() {
  const today = todayStamp();
  let last = '';
  try {
    last = localStorage.getItem(EGG_KEY) || '';
  } catch { /* no storage */ }
  if (last === today) return;
  const audio = new Audio();
  let index = 0;
  const tryNext = () => {
    if (index >= EGG_FILES.length) {
      logToFile('Easter egg: no myeh.mp3, myeh.wav, myeh.ogg or myeh.m4a next to the app.');
      return;
    }
    audio.src = EGG_FILES[index];
    index += 1;
    audio.play().then(() => {
      try {
        localStorage.setItem(EGG_KEY, today);
      } catch { /* no storage */ }
      logToFile('Easter egg: MYEH played on ' + today + '.');
    }).catch(tryNext);
  };
  tryNext();
}

/* ---------- levels and loop ---------- */

let levelEnv = 0;
// The dark number fades from one level to the next, so the light does not jump.
let darkEnv = 0;
let currentLevel = null;
let testLevel = 0;
let testTimer = null;
let mouthState = 'closed';
let eyesClosed = false;
let blinkUntil = 0;
let nextBlink = 0;
let lastTs = performance.now();
let lastStatus = '';
// An extra avatar reports its level to the studio about ten times a second.
let lastReport = 0;
// The last log check of an avatar window, once every five seconds.
let lastDiag = 0;
// The animation stops while the avatar window is hidden, to save the CPU, and
// starts again when the window shows.
let rafId = 0;
let paused = false;

function startLoop() {
  if (!rafId) rafId = requestAnimationFrame(tick);
}

function stopLoop() {
  if (rafId) cancelAnimationFrame(rafId);
  rafId = 0;
}

function rawLevel() {
  // Voice 1 draws the level the studio sends, not a mic of its own. A studio
  // that went away stops the level, so the mouth closes instead of holding the
  // last word.
  if (remoteLevel >= 0) {
    if (performance.now() - remoteLevelAt > REMOTE_LEVEL_MAX_AGE) return 0;
    return remoteLevel;
  }
  if (micMuted || !micOn || !audio.analyser) return 0;
  audio.analyser.getFloatTimeDomainData(audio.buf);
  let sum = 0;
  for (let i = 0; i < audio.buf.length; i++) {
    const v = audio.buf[i];
    sum += v * v;
  }
  // The gain lifts the whole signal before it becomes a volume, so it acts like
  // the input level of a mixer. Each voice has its own gain.
  const gain = voiceGain();
  const rms = Math.sqrt(sum / audio.buf.length) * gain;
  const db = 20 * Math.log10(rms + 1e-7);
  // A quiet room sits near 0 and a shout near 1. The range is tighter than
  // before, so the sliders have more room where a voice lives.
  return clamp((db + 55) / 50, 0, 1);
}

function envelope(current, target, dt, attackTau, releaseTau) {
  const tau = target > current ? attackTau : releaseTau;
  const k = 1 - Math.exp(-dt / Math.max(0.005, tau));
  return current + (target - current) * k;
}

function setMouth(levelId, blink, force) {
  mouthState = levelId;
  eyesClosed = blink;
  const level = voiceLevels().find((l) => l.id === levelId) || null;
  const top = topLevel();
  const character = $('character');
  character.dataset.mouth = !level ? 'closed' : top && level.id === top.id ? 'shout' : 'open';
  character.dataset.eyes = blink ? 'closed' : 'open';

  const model = activeModel();
  if (isPictureModel(model)) {
    const img = document.getElementById('frameImg');
    if (img) {
      const frames = activePose(model).frames;
      let src = pickFrame(frames, level, blink);
      // A picture that did not load keeps the one on screen.
      if (isMissingPic(src)) src = frames.idle;
      if (src && !isMissingPic(src) && (force || img.dataset.src !== src)) {
        img.src = src;
        img.dataset.src = src;
      }
    }
  }
}

function pickFrame(frames, level, blink) {
  if (!level) return (blink ? frames.blink : null) || frames.idle;
  if (blink && frames[level.id + 'Blink']) return frames[level.id + 'Blink'];
  return frames[level.id] || frames.idle;
}

// One bad frame must not stop the drawing. The next frame is always asked for,
// even when the body of the frame throws.
let lastFrameErrorAt = 0;

function tick(now) {
  try {
    drawFrame(now);
  } catch (err) {
    console.error(err);
    // A broken frame repeats many times a second, so the log takes one line
    // every five seconds at most.
    if (performance.now() - lastFrameErrorAt > 5000) {
      lastFrameErrorAt = performance.now();
      logToFile('Frame failed: ' + (err && err.message ? err.message : err));
    }
  } finally {
    rafId = paused ? 0 : requestAnimationFrame(tick);
  }
}

function drawFrame(now) {
  const dt = clamp((now - lastTs) / 1000, 0.001, 0.05);
  lastTs = now;

  let raw = Math.max(rawLevel(), testLevel);
  // The noise gate holds the mouth shut below its level, so a fan or a keyboard
  // does not move it. A test button always shows its picture.
  const gate = voiceGate(voiceNo);
  if (gate.on && testLevel <= 0 && raw < num(gate.level, 0)) raw = 0;

  // A linked person has no audio in this window, so their slot gives the level
  // instead of the cable. Voice 1 is always the streamer's own mic.
  const linked = voiceNo > 1 ? linkLevel(now) : -1;
  if (linked >= 0) raw = linked;

  // This window draws one person, so it reads that person's animation numbers.
  const anim = voiceAnim(voiceNo);
  const smoothing = clamp(num(anim.smoothing, 1), 0.4, 3);
  levelEnv = envelope(levelEnv, clamp(raw, 0, 1), dt, 0.03 / smoothing, 0.18 / smoothing);

  currentLevel = pickLevel(levelEnv, currentLevel);
  // A linked person talks or is quiet, so the mouth takes the Talk picture. The
  // wobble above still lifts and moves the body, so the avatar looks alive.
  const level = linked >= 0 ? (linkSpeaking ? talkLevel() : null) : currentLevel;
  const top = topLevel();

  if (now >= nextBlink) {
    // A short blink that is never the same length twice. Eyes shut sets how long
    // the eyes stay closed. Blink speed sets how often they close.
    const hold = clamp(num(anim.blinkHold, 125), 60, 400);
    blinkUntil = now + hold * (0.8 + Math.random() * 0.4);
    nextBlink = now + (2400 + Math.random() * 3200) / clamp(num(anim.blink, 1), 0.2, 3);
  }
  const blink = now < blinkUntil;

  setMouth(level ? level.id : 'closed', blink, false);

  // Light: the brightness of this model, and the Dark number of the level that
  // is on. The level carries its own number, so Whisper can sit dark and Loud can
  // be bright. At Rest the person's Dark at rest number is used. The two numbers
  // make one brightness, so a model can be lifted while a quiet avatar sits dim.
  // The text is only written when it changes.
  const drawnModel = activeModel();
  const modelBright = clamp(num(drawnModel.brightness, 1) || 1, 0.5, 1.5);
  const darkTarget = level ? clamp(num(level.dark, 0), 0, 100) / 100 : clamp(num(anim.dim, 0), 0, 1);
  darkEnv = envelope(darkEnv, darkTarget, dt, 0.09, 0.12);
  const light = clamp(modelBright * (1 - darkEnv), 0.05, 2);
  // A model above 100 % must get brighter, so only a light of exactly 1 has no
  // filter at all.
  const lightText = Math.abs(light - 1) > 0.001 ? 'brightness(' + light.toFixed(3) + ')' : '';
  const characterEl = $('character');
  if (characterEl.dataset.light !== lightText) {
    characterEl.dataset.light = lightText;
    characterEl.style.filter = lightText;
  }

  // body motion
  const lvl = level ? clamp(levelEnv, 0, 1) : 0;
  // The level that is on brings its own bounce and shake, so Shout can shake
  // more than Talk, or not shake at all.
  const levelBounce = level ? clamp(num(level.bounce, 16), 0, 40) : 0;
  const levelShake = level ? clamp(num(level.shake, 0), 0, 16) : 0;
  const bounce = levelBounce * lvl;
  const breath = Math.sin(now / 900) * 1.6;
  const shakeX = levelShake ? (Math.random() - 0.5) * levelShake : 0;
  const sx = 1 + lvl * 0.03;
  const sy = 1 - lvl * 0.022;
  $('character').style.transform =
    `translate(${shakeX.toFixed(2)}px, ${(-bounce + breath).toFixed(2)}px) rotate(${(shakeX * 0.5).toFixed(2)}deg) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`;

  // meter
  $('levelFill').style.width = (clamp(levelEnv, 0, 1) * 100).toFixed(1) + '%';
  $('levelValue').textContent = Math.round(clamp(levelEnv, 0, 1) * 100) + '%';
  $('levelReadout').textContent = level ? level.name : 'Rest';

  // A short line every fifteen seconds says what this window hears and draws,
  // so a frozen avatar can be explained from the log alone.
  if (overlayMode && now - lastDiag > 15000) {
    lastDiag = now;
    const track = audio.stream && audio.stream.getAudioTracks()[0];
    const mute = micMuted || (track && track.muted) ? ', muted' : '';
    const source = remoteLevel >= 0 ? ', from studio' : '';
    logToFile('Avatar ' + voiceNo + ': mic ' + (micOn ? 'on' : 'off') + source + mute
      + (track ? ', ' + track.label.slice(0, 45) : '')
      + ', ' + Math.round(levelEnv * 100) + '%, mouth ' + mouthState
      + (isPictureModel(drawnModel) ? '' : ', svg') + '.');
  }

  // An extra avatar sends its level to the studio, so the studio shows a meter
  // and a warning line without opening that input a second time. The studio
  // window sends voice 1 from a timer instead, because its drawing stops while
  // it is minimised. Avatar 1 does not send: its level comes from the studio,
  // and a report of its own would only come back to it.
  if (overlayMode && voiceNo > 1 && now - lastReport > 100 && window.desktop && typeof window.desktop.reportLevel === 'function') {
    lastReport = now;
    window.desktop.reportLevel(voiceNo, clamp(levelEnv, 0, 1), paused ? 'hidden' : micMuted ? 'muted' : 'live');
  }

  // status
  let status = 'idle';
  if (micOn && level) status = top && level.id === top.id ? 'shout' : 'talk';
  else if (micOn) status = 'live';
  if (status !== lastStatus) {
    lastStatus = status;
    const el = $('status');
    el.classList.remove('live', 'talk', 'shout');
    if (status !== 'idle') el.classList.add(status);
  }
  $('statusText').textContent = micMuted ? 'Mic closed' : level ? level.name : micOn ? 'Listening' : 'Mic off';
}

/* ---------- rendering ---------- */

let shownModelId = null;

// Pixel art keeps every pixel sharp when the avatar window is another size. The
// switch belongs to the model, so one avatar can be pixel art and another not.
function applyPixelArt(model) {
  const img = document.getElementById('frameImg');
  if (!img) return;
  img.style.imageRendering = model && model.pixel ? 'pixelated' : '';
}

// The title of an avatar window ends with the name of its model, so a list of
// four windows in OBS says which is which. The shell sets the title.
function sendAvatarName() {
  if (!overlayMode || !window.desktop || typeof window.desktop.setAvatarName !== 'function') return;
  const model = activeModel();
  window.desktop.setAvatarName(voiceNo, model ? model.name : '');
}

function renderArt(force) {
  const model = activeModel();
  if (!force && model.id === shownModelId) return;
  shownModelId = model.id;

  const art = $('art');
  if (isPictureModel(model)) {
    art.innerHTML = '<img id="frameImg" class="frame" alt="">';
  } else {
    const builtin = builtinById(model.id);
    art.innerHTML = builtin
      ? builtin.svg
      : '<div class="emptyArt">This pose has no pictures yet.<br>Add a Rest picture below.</div>';
  }
  applyPixelArt(model);
  setMouth(mouthState, eyesClosed, true);
}

function renderModelList() {
  const list = $('modelList');
  list.innerHTML = '';
  state.models.forEach((model) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'modelCard' + (model.id === state.activeModel ? ' active' : '');
    btn.dataset.id = model.id;
    const builtin = builtinById(model.id);
    const pic = firstIdle(model);
    const thumb = pic
      ? `<img src="${pic}" alt="">`
      : builtin ? builtin.svg : '<span style="font-size:22px">?</span>';
    const slot = modelSlotOf(model);
    btn.innerHTML = `<div class="modelThumb">${thumb}</div><span>${esc(model.name)}</span>`
      + `<b class="modelSlot${slot ? '' : ' reserve'}" title="${slot ? 'Key slot ' + slot : 'Reserve: no key slot'}">${slot || 'R'}</b>`;
    btn.addEventListener('click', () => {
      state.activeModel = model.id;
      queueSave();
      renderAll();
    });
    list.appendChild(btn);
  });
}

// The select in the model card shows which slot the chosen model holds.
function renderModelSlot() {
  const select = $('modelSlot');
  if (!select) return;
  const model = activeModel();
  const current = modelSlotOf(model);
  let html = '<option value="0">Reserve, no slot</option>';
  for (let slot = 1; slot <= MODEL_SLOTS; slot += 1) {
    const holder = modelInSlot(slot);
    const note = holder && holder.id !== model.id ? ' (' + holder.name + ')' : '';
    html += '<option value="' + slot + '">Model ' + slot + esc(note) + '</option>';
  }
  select.innerHTML = html;
  select.value = String(current);
  $('modelSlotInfo').textContent = current ? 'key ' + current : 'reserve';
}

function renderPoses(model) {
  const list = $('poseList');
  list.innerHTML = '';
  model.poses.forEach((pose, i) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'poseChip' + (pose.id === model.activePose ? ' active' : '');
    chip.innerHTML = `<span class="poseDot${pose.frames.idle ? ' hasArt' : ''}"></span><span class="poseNameText">${esc(pose.name || 'Pose')}</span>` +
      (i < 8 ? `<b class="poseKey">+${i + 1}</b>` : '');
    chip.title = i < 8 ? 'Hold + on the number pad, then press ' + (i + 1) : pose.name;
    chip.addEventListener('click', () => selectPose(pose.id));
    // A pose can go, except the last one: a model always keeps one pose.
    if (model.poses.length > 1) {
      const remove = document.createElement('span');
      remove.className = 'poseDel';
      remove.textContent = '×';
      remove.title = 'Remove ' + (pose.name || 'this pose');
      remove.setAttribute('role', 'button');
      remove.setAttribute('aria-label', 'Remove ' + (pose.name || 'this pose'));
      remove.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        removePose(pose.id);
      });
      chip.appendChild(remove);
    }
    list.appendChild(chip);
  });
  $('poseCount').textContent = String(model.poses.length);
  $('deletePose').disabled = model.poses.length < 2;
}

function selectPose(id, toggle) {
  const model = activeModel();
  if (!model.poses.some((p) => p.id === id)) return;
  // A pose key pressed on the pose you already show goes back to the pose before
  // it. One press shows a pose, the next press puts it away, which is the same
  // idea as holding a key and works in a game too.
  const back = model.previousPose;
  if (toggle && model.activePose === id && back && back !== id
    && model.poses.some((p) => p.id === back)) {
    model.previousPose = id;
    model.activePose = back;
    renderArt(true);
    renderFrames();
    queueSave();
    toast('Pose: ' + activePose(model).name);
    return;
  }
  if (model.activePose !== id) model.previousPose = model.activePose;
  model.activePose = id;
  renderArt(true);
  renderFrames();
  queueSave();
  toast('Pose: ' + activePose(model).name);
}

function renderFrames() {
  const model = activeModel();
  const pose = activePose(model);
  $('frameModelName').textContent = model.name;
  $('modelName').value = model.name;
  $('poseName').value = pose.name;
  const bright = Math.round((num(model.brightness, 1) || 1) * 100);
  if ($('modelBright')) $('modelBright').value = bright;
  if ($('modelBrightVal')) $('modelBrightVal').textContent = bright + '%';
  if ($('modelPixel')) $('modelPixel').checked = !!model.pixel;
  if ($('modelPicSize')) $('modelPicSize').value = String(PIC_SIZES.includes(model.pictureSize) ? model.pictureSize : 1400);
  renderPoses(model);

  fillFramesGrid($('framesGrid'), model, pose, () => { refreshModel(); queueSave(); });

  renderModelSlot();
  const custom = !isAppModel(model.id);
  $('deleteModel').disabled = !custom || state.models.length < 2;
  if ($('removeModel')) $('removeModel').disabled = !custom || state.models.length < 2;
}

// One grid of picture boxes for one pose. The Pictures card and the card of each
// other person use this one function, so a picture is added, dropped and taken
// away the same way everywhere. afterChange runs after every change.
function fillFramesGrid(grid, model, pose, afterChange) {
  grid.innerHTML = '';
  // Read the size when a picture is added, so a fresh choice counts at once.
  const picSide = () => (PIC_SIZES.includes(model.pictureSize) ? model.pictureSize : 1400);
  frameSlots().forEach((slot) => {
    const src = pose.frames[slot.key];
    const card = document.createElement('div');
    card.className = 'slot';
    const missing = isMissingPic(src);
    const preview = missing
      ? '<span class="slotMissing">Picture missing</span>'
      : src ? `<img src="${src}" alt="">` : '<span>Empty</span>';
    const sub = missing ? 'Pick a new picture' : src ? slot.sub : slot.optional ? 'Optional' : 'PNG, WebP or GIF';
    card.innerHTML = `
      <div class="slotPreview">${preview}</div>
      <div>
        <div class="slotTitle">${slot.title}</div>
        <div class="slotSub">${sub}</div>
      </div>
      <input type="file" accept="image/png,image/webp,image/gif" hidden>`;
    const input = card.querySelector('input');
    const addPicture = async (file) => {
      if (!file) return;
      try {
        const dataUrl = await fileToDataUrl(file, picSide());
        pose.frames[slot.key] = dataUrl;
        afterChange();
        toast(slot.title + ' picture added.');
      } catch (err) {
        console.error(err);
        toast(err.message || 'That file did not load.');
      }
    };
    card.addEventListener('click', (e) => {
      if (e.target.closest('.slotRemove')) return;
      input.click();
    });
    input.addEventListener('change', () => {
      const file = input.files && input.files[0];
      input.value = '';
      addPicture(file);
    });
    // A picture can also be dropped straight on the box.
    card.addEventListener('dragover', (e) => {
      e.preventDefault();
      card.classList.add('drag');
    });
    card.addEventListener('dragleave', () => card.classList.remove('drag'));
    card.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      card.classList.remove('drag');
      const file = [...(e.dataTransfer.files || [])].find((f) => f.type.startsWith('image/'));
      addPicture(file);
    });
    if (src) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'slotRemove';
      remove.title = 'Remove picture';
      remove.textContent = '×';
      remove.addEventListener('click', (e) => {
        e.stopPropagation();
        delete pose.frames[slot.key];
        afterChange();
      });
      card.appendChild(remove);
    }
    grid.appendChild(card);
  });

  // Several pictures dropped on the empty space fill the empty boxes in order.
  grid.ondragover = (e) => e.preventDefault();
  grid.ondrop = async (e) => {
    const files = [...(e.dataTransfer.files || [])].filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    e.preventDefault();
    const slots = frameSlots();
    const empty = slots.filter((s) => !pose.frames[s.key]);
    const targets = (empty.length ? empty : slots).slice(0, files.length);
    for (let i = 0; i < targets.length; i++) {
      try {
        pose.frames[targets[i].key] = await fileToDataUrl(files[i], picSide());
      } catch (err) {
        console.error(err);
        toast(err.message || 'That file did not load.');
      }
    }
    afterChange();
    toast(targets.length === 1 ? '1 picture added.' : targets.length + ' pictures added.');
  };
}

// The model one person draws. The studio edits every person, so this takes the
// voice number.
function modelForVoice(voice) {
  // A saved person in this slot brings their own avatar for as long as they
  // stay. Their model comes from savedPersonIn, through personModel here.
  const v = state.voices[voice] || {};
  const id = v.personModel || v.model;
  return state.models.find((m) => m.id === id) || state.models[0];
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
function renderPeopleCard() {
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
function personName(voice) {
  const name = String((state.voices[voice] && state.voices[voice].name) || '').trim();
  return name || 'voice ' + voice;
}

// The picture area inside one person's card. It edits that person's model, so
// three people can hold three different avatars, each edited in its own card.
function renderVoicePictures(voice) {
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
function removePose(poseId) {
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

function refreshModel() {
  renderArt(true);
  renderModelList();
  renderFrames();
}

const pctText = (level) => Math.round(level.from * 100) + '–' + Math.round(level.to * 100) + '%';

function renderLevels() {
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
      currentLevel = null;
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
      currentLevel = null;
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
      currentLevel = null;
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

function playTest(level) {
  testLevel = clamp((level.from + level.to) / 2, 0.05, 1);
  clearTimeout(testTimer);
  testTimer = setTimeout(() => { testLevel = 0; }, 900);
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

/* ---------- live meters of the extra voices ---------- */

// The studio cannot hold a second stream on the same cable, so each avatar
// window sends its level here. The lines below draw that level and say what is
// wrong when nothing arrives.
const voiceLive = {};

// The band a level sits in, so the meter reads the same name as the bands.
function bandNameAt(voice, level) {
  const hit = voiceBands(voice).find((band) => band.enabled !== false
    && level >= band.from && level <= band.to);
  return hit ? hit.name : 'Rest';
}

function paintVoiceMeter(voice) {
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
function renderVoiceMarks(voice) {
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

function paintVoiceWatch(voice) {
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

function receiveVoiceLevel(voice, level, status) {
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

function renderTestButtons() {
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
function currentDevice() {
  if (voiceNo > 1) return (state.voices[voiceNo] && state.voices[voiceNo].device) || '';
  const select = $('deviceSelect');
  return select ? select.value : '';
}

// Tell the main process which avatar windows are wanted.
const lastVoiceOn = {};
function applyVoices() {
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
function applySpout() {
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
function applyWindowPrefs() {
  const onTop = !(state.window && state.window.onTop === false);
  if (onTop === lastOnTop) return;
  lastOnTop = onTop;
  if (window.desktop && typeof window.desktop.setAvatarOnTop === 'function') {
    window.desktop.setAvatarOnTop(onTop);
  }
}

/* ---------- hotkeys ---------- */

// The main process owns the keys, because they must work while a game has focus.
const KEY_NAMES = {
  Control: 'Ctrl', numadd: 'Numpad +', numsub: 'Numpad -', nummult: 'Numpad *',
  numdiv: 'Numpad /', numdec: 'Numpad .', Space: 'Space', Return: 'Enter',
};

function keyLabel(accel) {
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
function renderHotkeys() {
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
function applyHotkeys() {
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

function showHotkeyStatus(list) {
  lastHotkeyStatus = list || [];
  const blocked = applyHotkeyStatus(lastHotkeyStatus);
  if (!blocked) return;
  toast(blocked === 1
    ? 'One key is blocked. Pick another key in the Hotkeys card.'
    : blocked + ' keys are blocked. Pick other keys in the Hotkeys card.', true);
}

function renderAll() {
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

/* ---------- background ---------- */

function applyBackground() {
  const bg = state.background || {};
  const stage = $('stage');
  stage.classList.remove('bgTransparent', 'bgColor', 'bgImage');
  stage.style.backgroundColor = '';
  stage.style.backgroundImage = '';
  if (bg.mode === 'color' && bg.color) {
    stage.classList.add('bgColor');
    stage.style.backgroundColor = bg.color;
  } else if (bg.mode === 'image' && bg.image) {
    stage.classList.add('bgImage');
    stage.style.backgroundImage = `url("${bg.image}")`;
  } else {
    stage.classList.add('bgTransparent');
  }
}

function renderBackgroundUI() {
  const bg = state.background;
  document.querySelectorAll('#bgModes button').forEach((b) => {
    b.classList.toggle('active', b.dataset.bg === bg.mode);
  });
  $('bgColorField').hidden = bg.mode === 'transparent';
  $('bgImageSlot').hidden = bg.mode !== 'image';
  $('bgColor').value = bg.color || '#1a142c';
  const preview = $('bgImageSlot').querySelector('.slotPreview');
  preview.innerHTML = isMissingPic(bg.image)
    ? '<span class="slotMissing">Picture missing</span>'
    : bg.image ? `<img src="${bg.image}" alt="">` : '<span>No picture</span>';
  $('bgRemove').style.display = bg.image ? 'grid' : 'none';
}

function setBackground(patch) {
  state.background = { ...state.background, ...patch };
  applyBackground();
  renderBackgroundUI();
  queueSave();
}

/* ---------- setup file ---------- */

function hasArt() {
  if (state.background && state.background.image) return true;
  return state.models.some((m) => m.poses.some((p) => Object.keys(p.frames || {}).length > 0));
}

function exportSetup() {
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

async function importSetup(file) {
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

/* ---------- picture files ---------- */

function readAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('That file did not load.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('That file is not a usable picture.'));
    img.src = src;
  });
}

// An animated WebP has an "ANIM" chunk near the start of the file.
async function isAnimatedWebp(file) {
  if (file.type !== 'image/webp') return false;
  const head = new Uint8Array(await file.slice(0, 512).arrayBuffer());
  for (let i = 0; i + 4 <= head.length; i++) {
    if (head[i] === 0x41 && head[i + 1] === 0x4e && head[i + 2] === 0x49 && head[i + 3] === 0x4d) return true;
  }
  return false;
}

async function fileToDataUrl(file, maxSide = 1400, sizeLimitMb = 20) {
  if (!file.type.startsWith('image/')) throw new Error('Use a PNG, WebP, JPEG or GIF file.');
  if (file.size > sizeLimitMb * 1024 * 1024) throw new Error('That file is too big. Keep it below ' + sizeLimitMb + ' MB.');
  const dataUrl = await readAsDataURL(file);

  // Animated GIF stays as it is.
  if (file.type === 'image/gif') {
    if (file.size > 8 * 1024 * 1024) throw new Error('A GIF must be below 8 MB.');
    return dataUrl;
  }

  // An animated WebP stays as it is too, so the movement is kept.
  if (await isAnimatedWebp(file)) {
    if (file.size > 8 * 1024 * 1024) throw new Error('An animated WebP must be below 8 MB.');
    return dataUrl;
  }

  const img = await loadImage(dataUrl);
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  if (scale === 1 && file.size < 400 * 1024) return dataUrl;

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/webp', 0.92);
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

function syncControls() {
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

function setCardOpen(card, open) {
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
    if (micOn) {
      stopMic();
      lastStatus = '';
    } else {
      startMic(currentDevice() || undefined);
    }
  });

  $('deviceSelect').addEventListener('change', () => {
    if (micOn) startMic(currentDevice() || undefined);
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
    shownModelId = null;
    renderAll();
  });

  $('resetAll').addEventListener('click', async () => {
    if (!confirm('Reset all settings and remove your pictures?')) return;
    localStorage.removeItem(STORE_KEY);
    await picClear().catch((err) => console.error(err));
    // Back to the setup the app ships with.
    state = await loadState();
    shownModelId = null;
    testLevel = 0;
    clearTimeout(testTimer);
    renderAll();
    await saveNow();
  });
}

/* ---------- backups ---------- */

// A backup is the same file as Export setup: the whole setup, pictures inside.
// It is the only way back after a Windows reinstall, so the app also writes one
// by itself on the first start of each day.
function backupSize(bytes) {
  const mb = num(bytes, 0) / (1024 * 1024);
  return mb >= 1 ? mb.toFixed(1) + ' MB' : Math.max(1, Math.round(num(bytes, 0) / 1024)) + ' KB';
}

function backupWhen(time) {
  const date = new Date(num(time, Date.now()));
  const two = (n) => String(n).padStart(2, '0');
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) + ' '
    + two(date.getHours()) + ':' + two(date.getMinutes());
}

async function renderBackups() {
  const list = $('backupList');
  if (!list) return;
  if (!(window.desktop && typeof window.desktop.backupList === 'function')) {
    $('backupState').textContent = 'Backups work in the desktop app.';
    return;
  }
  let files = [];
  try {
    files = await window.desktop.backupList();
  } catch {
    files = [];
  }
  list.innerHTML = '';
  if (!files.length) {
    $('backupState').textContent = 'No backup yet. Press Save a backup now.';
    $('restoreNewest').disabled = true;
    return;
  }
  $('restoreNewest').disabled = false;
  $('backupState').textContent = 'Last backup: ' + backupWhen(files[0].time) + ' (' + backupSize(files[0].size) + ').';
  files.forEach((file) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn tiny ghost';
    btn.textContent = 'Restore ' + backupWhen(file.time) + ' · ' + backupSize(file.size);
    btn.title = 'Put this backup back';
    btn.addEventListener('click', () => restoreBackup(file));
    list.appendChild(btn);
  });
}

async function saveBackup(auto) {
  if (!(window.desktop && typeof window.desktop.backupSave === 'function')) {
    if (!auto) toast('Backups work in the desktop app.', true);
    return;
  }
  let result = null;
  try {
    const json = JSON.stringify(state);
    result = auto ? await window.desktop.backupAuto(json) : await window.desktop.backupSave(json);
  } catch (err) {
    if (!auto) toast('The backup did not save.', true);
    return;
  }
  if (auto) {
    if (result && result.ok && result.saved) logToFile('Automatic backup saved: ' + result.name + '.');
    await renderBackups();
    return;
  }
  if (!result || !result.ok) {
    toast('The backup did not save. ' + ((result && result.error) || ''), true);
    return;
  }
  logToFile('Backup saved by hand: ' + result.name + '.');
  toast('Backup saved: ' + backupSize(result.size) + '.');
  await renderBackups();
}

async function restoreBackup(file) {
  if (!file) return;
  const when = backupWhen(file.time);
  if (!confirm('Put the backup from ' + when + ' back? Your current setup is replaced.')) return;
  let data = null;
  try {
    data = await window.desktop.backupRead(file.name);
  } catch {
    data = null;
  }
  if (!data || !data.ok) {
    toast('That backup did not open.', true);
    return;
  }
  try {
    const saved = JSON.parse(data.text);
    const body = saved && saved.state ? saved.state : saved;
    if (!body || typeof body !== 'object' || !Array.isArray(body.models)) throw new Error('Wrong file');
    state = normaliseState(body);
    shownModelId = null;
    testLevel = 0;
    renderAll();
    await saveNow();
    logToFile('Backup restored: ' + file.name + '.');
    toast('The backup from ' + when + ' is back.');
  } catch (err) {
    console.error(err);
    toast('That backup is not a PNGTuber setup.', true);
  }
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
    micMuted = !micMuted;
    lastStatus = '';
    toast(micMuted ? 'Mic closed.' : 'Mic open.');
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
    paused = !visible;
    // A hidden window stops drawing, so its last word is "hidden" and the studio
    // must not treat it as a dead input.
    if (voiceNo > 1 && window.desktop && typeof window.desktop.reportLevel === 'function') {
      window.desktop.reportLevel(voiceNo, 0, visible ? 'live' : 'hidden');
    }
    if (paused) {
      stopLoop();
      toast('Avatar hidden. The animation is off while it is hidden.');
    } else {
      lastTs = performance.now();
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
    window.desktop.reportLevel(1, raw, micMuted ? 'muted' : 'live');
  }, 40);
}

lastTs = performance.now();
startLoop();
