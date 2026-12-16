// Rendering: model cards, frames and the stage picture.

import { renderAll } from './hotkeys.js';
import { fileToDataUrl, isMissingPic } from './pictures.js';
import { MODEL_SLOTS, PIC_SIZES, builtinById, isAppModel, modelSlotOf } from './settings.js';
import { esc, num } from './util.js';
import { activePose, firstIdle, isPictureModel } from './voices.js';
import { $, activeModel, frameSlots, live, modelInSlot, overlayMode, queueSave, refreshModel, removePose, state, toast, voiceNo } from './app.js';
import { setMouth } from './loop.js';

/* ---------- rendering ---------- */

// Pixel art keeps every pixel sharp when the avatar window is another size. The
// switch belongs to the model, so one avatar can be pixel art and another not.
export function applyPixelArt(model) {
  const img = document.getElementById('frameImg');
  if (!img) return;
  img.style.imageRendering = model && model.pixel ? 'pixelated' : '';
}

// The title of an avatar window ends with the name of its model, so a list of
// four windows in OBS says which is which. The shell sets the title.
export function sendAvatarName() {
  if (!overlayMode || !window.desktop || typeof window.desktop.setAvatarName !== 'function') return;
  const model = activeModel();
  window.desktop.setAvatarName(voiceNo, model ? model.name : '');
}

export function renderArt(force) {
  const model = activeModel();
  if (!force && model.id === live.shownModelId) return;
  live.shownModelId = model.id;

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
  setMouth(live.mouthState, live.eyesClosed, true);
}

export function renderModelList() {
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
export function renderModelSlot() {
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

export function renderPoses(model) {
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

export function selectPose(id, toggle) {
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

export function renderFrames() {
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
export function fillFramesGrid(grid, model, pose, afterChange) {
  grid.innerHTML = '';
  // A drawing that comes with the app (Mint, Nova) moves on its own. It has
  // no picture boxes to fill, so the card shows the drawing and says why the
  // boxes are empty. A picture dropped in a box replaces the drawing.
  const builtin = builtinById(model.id);
  if (builtin && !Object.keys(pose.frames || {}).length) {
    const note = document.createElement('div');
    note.className = 'drawingNote';
    note.innerHTML = `<div class="drawingThumb">${builtin.svg}</div>`
      + `<div><b>${esc(model.name)}</b> is a drawing that comes with the app. It moves on its own, so it needs no pictures. To use your own pictures, drop them in a box below.</div>`;
    grid.appendChild(note);
  }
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
    const sub = missing ? 'Pick a new picture' : src ? slot.sub : slot.optional ? 'Optional' : 'PNG, WebP, JPEG or GIF';
    card.innerHTML = `
      <div class="slotPreview">${preview}</div>
      <div>
        <div class="slotTitle">${slot.title}</div>
        <div class="slotSub">${sub}</div>
      </div>
      <input type="file" accept="image/png,image/webp,image/gif,image/jpeg" hidden>`;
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
export function modelForVoice(voice) {
  // A saved person in this slot brings their own avatar for as long as they
  // stay. Their model comes from savedPersonIn, through personModel here.
  const v = state.voices[voice] || {};
  const id = v.personModel || v.model;
  return state.models.find((m) => m.id === id) || state.models[0];
}
