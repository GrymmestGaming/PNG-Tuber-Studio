// The start of the app: wire the page, open the mic, start the loop.

import { $, activeModel, hydrateState, link, live, modelInSlot, overlayMode, queueSave, saveNow, setLinkSlot, state, toast, voiceNo } from './app.js';
import { receiveRemoteLevel, startMic } from './audio.js';
import { renderBackups, saveBackup } from './backups.js';
import { setupCardToggles, setupTabs } from './cards.js';
import { wireControls } from './controls.js';
import { renderAll, showHotkeyStatus } from './hotkeys.js';
import { rawLevel, startLoop, stopLoop } from './loop.js';
import { paintVoiceWatch, receiveVoiceLevel } from './meters.js';
import { selectPose } from './render.js';
import { EXTRA_VOICES } from './settings.js';
import { clamp, num } from './util.js';
import { playTestId } from './levels.js';
import { renderVoiceCards, syncLinkPill } from './voicecards.js';
import { voiceGate } from './voices.js';

export async function startApp() {
  renderVoiceCards();
  wireControls();
  setupCardToggles();
  if (!overlayMode) setupTabs();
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
        setLinkSlot(owned, speaking);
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
  if (!overlayMode) {
    link.start();
    // The Link pill turns red when the Link goes quiet, so it is checked every
    // second as well as when a Link message arrives.
    syncLinkPill();
    setInterval(syncLinkPill, 1000);
  }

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
}
