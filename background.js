// The card that sets what sits behind the character.

import { isMissingPic } from './pictures.js';
import { $, queueSave, state } from './app.js';

/* ---------- background ---------- */

export function applyBackground() {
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

export function renderBackgroundUI() {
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

export function setBackground(patch) {
  state.background = { ...state.background, ...patch };
  applyBackground();
  renderBackgroundUI();
  queueSave();
}
