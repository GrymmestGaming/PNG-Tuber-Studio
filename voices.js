// Which bands, model and gate each voice uses.

import { isMissingPic } from './pictures.js';
import { clamp, num } from './util.js';
import { activeModel, state, voiceNo } from './app.js';

/* ---------- voices ---------- */

// The bands of one extra voice: the shared level names and switches, with its
// own From and To.
export function voiceBands(voice) {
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
export function voiceAnim(voice) {
  const base = state.anim || {};
  if (voice > 1 && state.voices[voice] && state.voices[voice].anim) {
    return { ...base, ...state.voices[voice].anim };
  }
  return base;
}

// The bands this window uses. The studio and the first avatar use voice 1.
export function voiceLevels() {
  return voiceNo > 1 && state.voices[voiceNo] ? voiceBands(voiceNo) : state.levels;
}

// A linked person sends talking or quiet, never a loudness, so the bands have
// nothing to measure. The Talk level is the one that fits a talking flag.
export function talkLevel() {
  const bands = voiceLevels().filter((band) => band.enabled !== false);
  return bands.find((band) => band.id === 'talk') || bands[0] || null;
}

export function voiceGain() {
  if (voiceNo > 1 && state.voices[voiceNo]) return num(state.voices[voiceNo].gain, 1) || 1;
  return num(state.mic && state.mic.gain, 1) || 1;
}

export function voiceModel() {
  if (voiceNo > 1 && state.voices[voiceNo]) {
    const v = state.voices[voiceNo];
    const id = v.personModel || v.model;
    return state.models.find((m) => m.id === id) || state.models[0];
  }
  return state.models.find((m) => m.id === state.activeModel) || state.models[0];
}

// The gate of one voice. Voice 1 keeps it in state.mic; each cable has its own.
export function voiceGate(voice) {
  if (voice > 1 && state.voices[voice]) return state.voices[voice].gate || { on: true, level: 0.15 };
  return (state.mic && state.mic.gate) || { on: true, level: 0.15 };
}

// Write band edges back to the list they came from: voice 1 or an extra voice.
// The studio edits every list, so the voice number decides, not the window.
export function commitBands(levels, voice) {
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

export function activePose(model) {
  const m = model || activeModel();
  return m.poses.find((p) => p.id === m.activePose) || m.poses[0];
}

export function isPictureModel(model) {
  const m = model || activeModel();
  const pose = activePose(m);
  return !!(pose.frames && pose.frames.idle && !isMissingPic(pose.frames.idle));
}

export function firstIdle(model) {
  for (const pose of model.poses) {
    if (pose.frames && pose.frames.idle && !isMissingPic(pose.frames.idle)) return pose.frames.idle;
  }
  return null;
}

export function topLevel() {
  const on = enabledLevels();
  return on.length ? on[on.length - 1] : null;
}

export function enabledLevels() {
  return voiceLevels().filter((level) => level.enabled !== false);
}

export function pickLevel(env, current) {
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
