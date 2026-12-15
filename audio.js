// Audio: microphone, the worklet and the level stream.

import { currentDevice } from './meters.js';
import { EXTRA_VOICES } from './settings.js';
import { clamp, esc, num } from './util.js';
import { $, live, logToFile, overlayMode, state, toast, voiceNo } from './app.js';

/* ---------- audio ---------- */

export const audio = { ctx: null, analyser: null, stream: null, buf: null };
// The mic key closes the mic without stopping the stream, so it opens again at once.
// Voice 1 has one mic and one owner: the studio page opens it and sends the
// level here. So the avatar stays still until the studio mic is open, and the
// two windows never fight over the same input.
// When the last level arrived. A studio that stops sending must not leave the
// mouth open, so an old level becomes a rest.
export const REMOTE_LEVEL_MAX_AGE = 1500;
export function receiveRemoteLevel(voice, level, status) {
  if (Number(voice) !== voiceNo) return;
  // Only a live studio opens the mouth; hidden or muted sends a rest.
  live.remoteLevel = status === 'live' ? clamp(num(level, 0), 0, 1) : 0;
  live.remoteLevelAt = performance.now();
}

export async function startMic(deviceId) {
  try {
    // An extra voice needs its own input. The system default is usually the
    // streamer's own mic, which is voice 1, so an extra voice never falls back
    // to it. With no input picked, that avatar stays still.
    const pick = voiceNo > 1 ? (deviceId || currentDevice()) : deviceId;
    if (voiceNo > 1 && !pick) {
      logToFile('Voice ' + voiceNo + ' waits for the Discord Link. No mic input is picked.');
      return;
    }
    stopMic();
    // While the app asks for the input, the mic pill shows a blinking amber.
    live.micStarting = true;
    live.micFail = '';
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        ...(pick ? { deviceId: { exact: pick } } : {}),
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
        if (!live.micOn) return;
        restartMic('the track ended');
      });
    }
    live.micOn = true;
    live.micStarting = false;
    live.micFail = '';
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
    const name = err && err.name ? String(err.name) : '';
    // The mic pill blinks amber for this. Only a mic that the user turned off
    // in the app is red.
    live.micStarting = false;
    live.micOn = false;
    live.micFail = name === 'NotAllowedError' || name === 'SecurityError' ? 'blocked'
      : name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'DevicesNotFoundError' ? 'missing'
      : 'error';
    const missing = live.micFail === 'missing';
    logToFile('Mic did not start: ' + (err && err.message ? err.message : err));
    $('micHint').textContent = missing
      ? 'No microphone was found. Check the headset or the mic, then click Enable microphone again.'
      : 'The mic did not start. Allow the microphone in the browser and try again.';
    $('overlayMic').textContent = 'Mic blocked. Click to retry.';
    $('overlayMic').classList.add('show');
    toast(overlayMode
      ? (missing ? 'No microphone was found. Click the button to try again.' : 'The mic did not start. Click the button to try again.')
      : (missing ? 'No microphone was found. Check the headset or the mic.' : 'Mic did not start. Check the browser permission.'), true);
  }
}

export function stopMic() {
  if (audio.stream) audio.stream.getTracks().forEach((t) => t.stop());
  audio.stream = null;
  audio.analyser = null;
  live.micOn = false;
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
  live.micStarting = false;
  live.micFail = 'error';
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
  if (!live.micOn || live.micMuted || restarting || restartStopped) return;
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
export function setDevicePick(select, pick) {
  if (!select) return;
  const wanted = typeof pick === 'string' ? pick : '';
  const known = Array.prototype.some.call(select.options, (option) => option.value === wanted);
  if (wanted && !known) {
    select.insertAdjacentHTML('beforeend', '<option value="' + esc(wanted) + '">Missing input (old pick)</option>');
  }
  select.value = wanted;
}

// Build one input list from the devices this PC offers, then select the pick.
function fillDeviceSelect(select, inputs, pick, emptyLabel) {
  if (!select) return;
  const wanted = typeof pick === 'string' ? pick : select.value;
  select.innerHTML = '<option value="">' + esc(emptyLabel || 'System default') + '</option>' +
    inputs.map((d, i) => `<option value="${esc(d.deviceId)}">${esc(d.label || 'Microphone ' + (i + 1))}</option>`).join('');
  setDevicePick(select, wanted);
}

async function fillDevices() {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const inputs = devices.filter((d) => d.kind === 'audioinput');
    fillDeviceSelect($('deviceSelect'), inputs);
    // Each extra voice has its own list and keeps its own pick. The default
    // is the Discord Link, which needs no mic. A picked input is a second mic.
    EXTRA_VOICES.forEach((voice) => {
      fillDeviceSelect($('deviceSelect' + voice), inputs, (state.voices[voice] && state.voices[voice].device) || '', 'Discord call (from the Link)');
    });
  } catch {
    /* device list is optional */
  }
}
