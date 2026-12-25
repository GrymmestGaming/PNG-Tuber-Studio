// Levels and loop: the talk gate and the animation loop.

import { REMOTE_LEVEL_MAX_AGE, audio } from './audio.js';
import { isMissingPic } from './pictures.js';
import { clamp, num } from './util.js';
import { activePose, isPictureModel, pickLevel, talkLevel, topLevel, voiceAnim, voiceGain, voiceGate, voiceLevels } from './voices.js';
import { $, activeModel, linkLevel, linkSpeaking, live, logToFile, overlayMode, voiceNo } from './app.js';

/* ---------- levels and loop ---------- */

let levelEnv = 0;
// The dark number fades from one level to the next, so the light does not jump.
let darkEnv = 0;
let blinkUntil = 0;
let nextBlink = 0;
// An extra avatar reports its level to the studio about ten times a second.
let lastReport = 0;
// The last log check of an avatar window, once every five seconds.
let lastDiag = 0;
// The animation stops while the avatar window is hidden, to save the CPU, and
// starts again when the window shows.
let rafId = 0;

export function startLoop() {
  if (!rafId) rafId = requestAnimationFrame(tick);
}

export function stopLoop() {
  if (rafId) cancelAnimationFrame(rafId);
  rafId = 0;
}

export function rawLevel() {
  // Voice 1 draws the level the studio sends, not a mic of its own. A studio
  // that went away stops the level, so the mouth closes instead of holding the
  // last word.
  if (live.remoteLevel >= 0) {
    if (performance.now() - live.remoteLevelAt > REMOTE_LEVEL_MAX_AGE) return 0;
    return live.remoteLevel;
  }
  if (live.micMuted || !live.micOn || !audio.analyser) return 0;
  audio.analyser.getFloatTimeDomainData(audio.buf);
  let sum = 0;
  for (let i = 0; i < audio.buf.length; i++) {
    const v = audio.buf[i];
    sum += v * v;
  }
  // The gain lifts the whole signal before it becomes a volume, so it acts like
  // the input level of a mixer. Each voice has its own gain.
  const gain = voiceGain();
  const rms = Math.sqrt(sum / audio.buf.length) * gain;
  const db = 20 * Math.log10(rms + 1e-7);
  // A quiet room sits near 0 and a shout near 1. The range is tighter than
  // before, so the sliders have more room where a voice lives.
  return clamp((db + 55) / 50, 0, 1);
}

function envelope(current, target, dt, attackTau, releaseTau) {
  const tau = target > current ? attackTau : releaseTau;
  const k = 1 - Math.exp(-dt / Math.max(0.005, tau));
  return current + (target - current) * k;
}

export function setMouth(levelId, blink, force) {
  live.mouthState = levelId;
  live.eyesClosed = blink;
  const level = voiceLevels().find((l) => l.id === levelId) || null;
  const top = topLevel();
  const character = $('character');
  character.dataset.mouth = !level ? 'closed' : top && level.id === top.id ? 'shout' : 'open';
  character.dataset.eyes = blink ? 'closed' : 'open';

  const model = activeModel();
  if (isPictureModel(model)) {
    const img = document.getElementById('frameImg');
    if (img) {
      const frames = activePose(model).frames;
      let src = pickFrame(frames, level, blink);
      // A picture that did not load keeps the one on screen.
      if (isMissingPic(src)) src = frames.idle;
      if (src && !isMissingPic(src) && (force || img.dataset.src !== src)) {
        img.src = src;
        img.dataset.src = src;
      }
    }
  }
}

function pickFrame(frames, level, blink) {
  if (!level) return (blink ? frames.blink : null) || frames.idle;
  if (blink && frames[level.id + 'Blink']) return frames[level.id + 'Blink'];
  return frames[level.id] || frames.idle;
}

// An animated blink picture (GIF or WebP) carries its own blink inside its
// loop, often after a second or two of open eyes. The short Eyes shut time
// would cut the loop off before the eyes close, so the whole loop plays once.
const blinkClips = new Map();

function blinkClipMs(src) {
  if (typeof src !== 'string' || !src.startsWith('data:image/')) return 0;
  if (blinkClips.has(src)) return blinkClips.get(src);
  let ms = 0;
  try {
    const at = src.indexOf(';base64,');
    if (at >= 0) {
      const bin = atob(src.slice(at + 8));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      ms = clipLength(bytes);
    }
  } catch (err) {
    ms = 0;
  }
  // A tiny or silly number is ignored, so the picture falls back to Eyes shut.
  if (ms < 80 || ms > 60000) ms = 0;
  blinkClips.set(src, ms);
  return ms;
}

function clipLength(b) {
  const tag = (p) => String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3]);
  // Animated WebP: each ANMF chunk is one frame. Its length sits 12 bytes in,
  // in milliseconds on three bytes.
  if (b.length > 16 && tag(0) === 'RIFF' && tag(8) === 'WEBP') {
    let total = 0;
    let pos = 12;
    while (pos + 8 <= b.length) {
      const kind = tag(pos);
      const size = b[pos + 4] | (b[pos + 5] << 8) | (b[pos + 6] << 16) | (b[pos + 7] << 24);
      if (size < 0) break;
      if (kind === 'ANMF' && pos + 24 <= b.length) total += b[pos + 20] | (b[pos + 21] << 8) | (b[pos + 22] << 16);
      pos += 8 + size + (size & 1);
    }
    return total;
  }
  // Animated GIF: every frame has a control block 21 F9 04, and the delay in
  // hundredths of a second sits in the two bytes after it.
  if (b.length > 13 && tag(0).slice(0, 3) === 'GIF') {
    let total = 0;
    for (let i = 0; i + 8 < b.length; i++) {
      if (b[i] === 0x21 && b[i + 1] === 0xf9 && b[i + 2] === 0x04) total += (b[i + 4] | (b[i + 5] << 8)) * 10;
    }
    return total;
  }
  return 0;
}

// One bad frame must not stop the drawing. The next frame is always asked for,
// even when the body of the frame throws.
let lastFrameErrorAt = 0;

function tick(now) {
  try {
    drawFrame(now);
  } catch (err) {
    console.error(err);
    // A broken frame repeats many times a second, so the log takes one line
    // every five seconds at most.
    if (performance.now() - lastFrameErrorAt > 5000) {
      lastFrameErrorAt = performance.now();
      logToFile('Frame failed: ' + (err && err.message ? err.message : err));
    }
  } finally {
    rafId = live.paused ? 0 : requestAnimationFrame(tick);
  }
}

function drawFrame(now) {
  const dt = clamp((now - live.lastTs) / 1000, 0.001, 0.05);
  live.lastTs = now;

  let raw = Math.max(rawLevel(), live.testLevel);
  // The noise gate holds the mouth shut below its level, so a fan or a keyboard
  // does not move it. A test button always shows its picture.
  const gate = voiceGate(voiceNo);
  if (gate.on && live.testLevel <= 0 && raw < num(gate.level, 0)) raw = 0;

  // A linked person has no audio in this window, so their slot gives the level
  // instead of the cable. Voice 1 is always the streamer's own mic.
  const linked = voiceNo > 1 ? linkLevel(now) : -1;
  if (linked >= 0) raw = linked;

  // This window draws one person, so it reads that person's animation numbers.
  const anim = voiceAnim(voiceNo);
  const smoothing = clamp(num(anim.smoothing, 1), 0.4, 3);
  levelEnv = envelope(levelEnv, clamp(raw, 0, 1), dt, 0.03 / smoothing, 0.18 / smoothing);

  live.currentLevel = pickLevel(levelEnv, live.currentLevel);
  // A linked person talks or is quiet, so the mouth takes the Talk picture. The
  // wobble above still lifts and moves the body, so the avatar looks alive.
  const level = linked >= 0 ? (linkSpeaking ? talkLevel() : null) : live.currentLevel;

  if (now >= nextBlink) {
    // Blink speed sets how often a blink starts. A still blink picture uses
    // Eyes shut: a short blink that is never the same length twice. An
    // animated blink picture plays its whole loop once, because its own blink
    // sits inside the loop.
    const blinkModel = activeModel();
    const frames = isPictureModel(blinkModel) ? activePose(blinkModel).frames : {};
    const clipMs = blinkClipMs(frames[level ? level.id + 'Blink' : 'blink']);
    const hold = clipMs || clamp(num(anim.blinkHold, 125), 60, 400) * (0.8 + Math.random() * 0.4);
    blinkUntil = now + hold;
    nextBlink = blinkUntil + (2400 + Math.random() * 3200) / clamp(num(anim.blink, 1), 0.2, 3);
  }
  const blink = now < blinkUntil;

  setMouth(level ? level.id : 'closed', blink, false);

  // Light: the brightness of this model, and the Dark number of the level that
  // is on. The level carries its own number, so Whisper can sit dark and Loud can
  // be bright. At Rest the person's Dark at rest number is used. The two numbers
  // make one brightness, so a model can be lifted while a quiet avatar sits dim.
  // The text is only written when it changes.
  const drawnModel = activeModel();
  const modelBright = clamp(num(drawnModel.brightness, 1) || 1, 0.5, 1.5);
  const darkTarget = level ? clamp(num(level.dark, 0), 0, 100) / 100 : clamp(num(anim.dim, 0), 0, 1);
  darkEnv = envelope(darkEnv, darkTarget, dt, 0.09, 0.12);
  const light = clamp(modelBright * (1 - darkEnv), 0.05, 2);
  // A model above 100 % must get brighter, so only a light of exactly 1 has no
  // filter at all.
  const lightText = Math.abs(light - 1) > 0.001 ? 'brightness(' + light.toFixed(3) + ')' : '';
  const characterEl = $('character');
  if (characterEl.dataset.light !== lightText) {
    characterEl.dataset.light = lightText;
    characterEl.style.filter = lightText;
  }

  // body motion
  const lvl = level ? clamp(levelEnv, 0, 1) : 0;
  // The level that is on brings its own bounce and shake, so Shout can shake
  // more than Talk, or not shake at all.
  const levelBounce = level ? clamp(num(level.bounce, 16), 0, 40) : 0;
  const levelShake = level ? clamp(num(level.shake, 0), 0, 16) : 0;
  const bounce = levelBounce * lvl;
  const breath = Math.sin(now / 900) * 1.6;
  const shakeX = levelShake ? (Math.random() - 0.5) * levelShake : 0;
  const sx = 1 + lvl * 0.03;
  const sy = 1 - lvl * 0.022;
  $('character').style.transform =
    `translate(${shakeX.toFixed(2)}px, ${(-bounce + breath).toFixed(2)}px) rotate(${(shakeX * 0.5).toFixed(2)}deg) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`;

  // meter
  $('levelFill').style.width = (clamp(levelEnv, 0, 1) * 100).toFixed(1) + '%';
  $('levelValue').textContent = Math.round(clamp(levelEnv, 0, 1) * 100) + '%';
  $('levelReadout').textContent = level ? level.name : 'Rest';

  // A short line every fifteen seconds says what this window hears and draws,
  // so a frozen avatar can be explained from the log alone.
  if (overlayMode && now - lastDiag > 15000) {
    lastDiag = now;
    const track = audio.stream && audio.stream.getAudioTracks()[0];
    const mute = live.micMuted || (track && track.muted) ? ', muted' : '';
    const source = live.remoteLevel >= 0 ? ', from studio' : '';
    logToFile('Avatar ' + voiceNo + ': mic ' + (live.micOn ? 'on' : 'off') + source + mute
      + (track ? ', ' + track.label.slice(0, 45) : '')
      + ', ' + Math.round(levelEnv * 100) + '%, mouth ' + live.mouthState
      + (isPictureModel(drawnModel) ? '' : ', svg') + '.');
  }

  // An extra avatar sends its level to the studio, so the studio shows a meter
  // and a warning line without opening that input a second time. The studio
  // window sends voice 1 from a timer instead, because its drawing stops while
  // it is minimised. Avatar 1 does not send: its level comes from the studio,
  // and a report of its own would only come back to it.
  if (overlayMode && voiceNo > 1 && now - lastReport > 100 && window.desktop && typeof window.desktop.reportLevel === 'function') {
    lastReport = now;
    window.desktop.reportLevel(voiceNo, clamp(levelEnv, 0, 1), live.paused ? 'hidden' : live.micMuted ? 'muted' : 'live');
  }

  // The mic pill. Red is mic off in the app. Green is the mic on and able to
  // hear. Solid amber is closed by the app mic key. Blinking amber is an
  // external problem: Windows muted it, the headset mute or power is off, the
  // mic is gone, or the app cannot open it.
  let status = 'off';
  let note = '';
  if (live.micOn) {
    if (live.micMuted) status = 'closed';
    else {
      const track = audio.stream && audio.stream.getAudioTracks()[0];
      if (!track || track.readyState === 'ended') {
        status = 'external';
        note = 'Mic not found';
      } else if (track.muted) {
        status = 'external';
        note = 'Mic muted outside';
      } else status = 'live';
    }
  } else if (live.micStarting) {
    status = 'external';
    note = 'Finding mic…';
  } else if (live.micFail) {
    status = 'external';
    note = live.micFail === 'missing' ? 'Mic not found'
      : live.micFail === 'blocked' ? 'Mic blocked'
      : 'Mic not working';
  }
  if (status !== live.lastStatus) {
    live.lastStatus = status;
    const el = $('status');
    el.classList.remove('live', 'closed', 'external', 'off');
    el.classList.add(status);
  }
  $('statusText').textContent = status === 'off' ? 'Mic off'
    : status === 'closed' ? 'Mic closed'
    : status === 'external' ? note
    : level ? level.name : 'Listening';
}
