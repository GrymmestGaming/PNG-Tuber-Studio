// The controls of the studio: every slider, switch, button and pick on the page.

import { $, STORE_KEY, activeModel, freeSlot, live, loadState, overlayMode, queueSave, refreshModel, removeActiveModel, replaceState, saveNow, setModelSlot, state, toast, voiceNo } from './app.js';
import { ALL_VOICES, MAX_MODELS, PIC_SIZES, defaultKeys, modelSlotOf } from './settings.js';
import { ISSUES_LINK, playEasterEgg } from './egg.js';
import { activePose, isPictureModel } from './voices.js';
import { applyHotkeys, keyLabel, renderAll, renderHotkeys } from './hotkeys.js';
import { applyPixelArt, renderModelList, renderModelSlot, renderPoses, selectPose, sendAvatarName } from './render.js';
import { applySpout, applyWindowPrefs, currentDevice } from './meters.js';
import { calibrateLevels } from './calibration.js';
import { clamp, makeId, num } from './util.js';
import { exportSetup, importSetup } from './setupfile.js';
import { fileToDataUrl, picClear } from './pictures.js';
import { restoreBackup, saveBackup } from './backups.js';
import { setBackground } from './background.js';
import { setCardOpen } from './cards.js';
import { showUpdateStatus } from './updates.js';
import { startMic, stopMic } from './audio.js';
import { paintBands, renderLevelWarn } from './levels.js';
import { syncVoices } from './voicecards.js';

/* ---------- controls ---------- */

export function bindSlider(id, get, set, format) {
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
export function refreshLabels() {
  $('micGainVal').textContent = state.mic.gain.toFixed(2) + 'x';
  $('blinkVal').textContent = state.anim.blink.toFixed(1) + 'x';
  $('smoothingVal').textContent = state.anim.smoothing.toFixed(1) + 'x';
}

// The meter shows a band for each level that is on, with a grab handle at each
// end of the band.
export function updateMarks() {
  paintBands('levelMarks', state.levels, 1);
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

// The shell asks GitHub once at start and every six hours after that.
// The Test and reset card starts folded, so a new version opens it, says so in a
// message and leaves a red mark on the card head. The message shows once for
// each start, not at every check.
export function wireControls() {
  // The small i in a circle next to a name shows or hides the text that explains it.
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.infoBtn');
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    const text = document.getElementById(btn.dataset.info || '');
    if (!text) return;
    const open = !text.classList.toggle('is-hidden');
    btn.classList.toggle('on', open);
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    btn.title = open ? 'Hide the explanation' : 'Show the explanation';
  });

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

  // The footer stays at the bottom of the window. The small button on it drops
  // it down, so it covers nothing on a small window. A small tab at the bottom
  // edge brings it back.
  const makerBar = $('makerBar');
  const makerTab = $('makerTab');
  const makerHide = $('makerHide');
  const FOOTER_KEY = 'pngtuber-footer-down';
  const setFooterDown = (down) => {
    if (!makerBar || !makerTab) return;
    makerBar.classList.toggle('down', !!down);
    makerTab.classList.toggle('show', !!down);
    try { localStorage.setItem(FOOTER_KEY, down ? '1' : '0'); } catch { /* no storage */ }
  };
  if (makerBar && makerTab && makerHide) {
    let savedDown = false;
    try { savedDown = localStorage.getItem(FOOTER_KEY) === '1'; } catch { /* no storage */ }
    setFooterDown(savedDown);
    makerHide.addEventListener('click', () => setFooterDown(true));
    makerTab.addEventListener('click', () => setFooterDown(false));
  }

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
      const card = document.getElementById('card-models');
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
    replaceState(await loadState());
    renderAll();
  });

  $('resetAll').addEventListener('click', async () => {
    if (!confirm('Reset all settings and remove your pictures?')) return;
    localStorage.removeItem(STORE_KEY);
    await picClear().catch((err) => console.error(err));
    // Back to the setup the app ships with.
    replaceState(await loadState());
    clearTimeout(live.testTimer);
    renderAll();
    await saveNow();
  });
}

