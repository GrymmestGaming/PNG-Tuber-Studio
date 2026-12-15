// Extra voices: the tools in the cards for voices 2, 3 and 4.

import { bandsFromVoice } from './calibration.js';
import { clamp, num } from './util.js';
import { voiceBands } from './voices.js';
import { $, logToFile, queueSave, state, toast } from './app.js';
import { renderLevels } from './levels.js';
import { audio } from './audio.js';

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

export async function calibrateVoice(voice) {
  if (calibratingVoices.has(voice)) return;
  // An extra voice measures only its own input, never the streamer's mic.
  if (!(state.voices[voice] && state.voices[voice].device)) {
    toast('Voice ' + voice + ' uses the Discord Link. Pick a mic input first to calibrate.', true);
    return;
  }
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
