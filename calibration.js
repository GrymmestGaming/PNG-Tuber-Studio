// Level calibration: find the quiet and loud levels of a voice.

import { currentDevice } from './meters.js';
import { clampLevels } from './settings.js';
import { clamp } from './util.js';
import { $, live, logToFile, queueSave, state, toast } from './app.js';
import { renderLevels } from './levels.js';
import { startMic } from './audio.js';
import { rawLevel } from './loop.js';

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
export function bandsFromVoice(normal, shout) {
  const shouted = shout > normal * 1.25;
  const talkFrom = clamp(normal * 0.65, 0.05, 0.62);
  const talkTo = clamp(normal * 1.3, talkFrom + 0.08, 0.8);
  const loudTo = shouted
    ? clamp(normal + (shout - normal) * 0.8, talkTo + 0.06, 0.96)
    : clamp(talkTo + 0.14, talkTo + 0.06, 0.9);
  return { shouted, talkFrom, talkTo, loudTo, gap: loudTo - talkTo };
}

let calibrating = false;

export async function calibrateLevels() {
  if (calibrating) return;
  calibrating = true;
  const btn = $('calibrate');
  btn.disabled = true;
  try {
    if (!live.micOn) await startMic(currentDevice() || undefined);
    if (!live.micOn) {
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
