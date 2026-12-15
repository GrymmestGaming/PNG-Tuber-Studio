// What sits behind each character. The background belongs to the model, so one
// avatar can use a plain colour and another a picture.

import { isMissingPic } from './pictures.js';
import { $, activeModel, queueSave } from './app.js';

/* ---------- background ---------- */

const EMPTY_BG = { mode: 'transparent', color: '#1a142c', image: null };

// The background of the model this window draws.
export function modelBackground() {
  const model = activeModel();
  if (!model.background) model.background = { ...EMPTY_BG };
  return model.background;
}

export function applyBackground() {
  const bg = modelBackground();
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

export function renderBackgroundUI() {
  const bg = modelBackground();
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

export function setBackground(patch) {
  const model = activeModel();
  model.background = { ...modelBackground(), ...patch };
  applyBackground();
  renderBackgroundUI();
  queueSave();
}
