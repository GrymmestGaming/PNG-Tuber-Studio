// The models (avatars): slots, the active model, pictures, poses and removing.

import { $, queueSave, state, toast, voiceNo } from './app.js';
import { syncControls } from './controls.js';
import { fillFramesGrid, modelForVoice, renderArt, renderFrames, renderModelList } from './render.js';
import { MODEL_SLOTS, builtinById, isAppModel, modelSlotOf } from './settings.js';
import { hasArt } from './setupfile.js';
import { activePose, isPictureModel, voiceModel } from './voices.js';
import { esc, num } from './util.js';

// The models that come with the app and stay: the sample sheep in the m1 slot
// and the two drawings. Every other model is one the user can remove.
// A model draws something when it has the built-in art or its own picture.
export function modelHasArt(model) {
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

export async function upgradeSamplePictures() {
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
