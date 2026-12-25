// The card of each other person: their name, their picture, their mic and their
// levels. The Discord Link says who is in a slot, so the card shows that too.

import { $, link, personName, queueSave, renderVoicePictures, setVoiceAnim, state, toast } from './app.js';
import { bindSlider } from './controls.js';
import { EXTRA_VOICES, MAX_POSES, modelSlotOf } from './settings.js';
import { activePose, voiceAnim, voiceGate } from './voices.js';
import { applySavedModels, forgetPersonInSlot, modelNameOf, renderPeopleCard, savePersonInSlot, savedPersonIn } from './people.js';
import { applyVoices, paintVoiceMeter, paintVoiceWatch, renderVoiceMarks, voiceLive } from './meters.js';
import { calibrateVoice } from './extras.js';
import { clamp, esc, makeId, num } from './util.js';
import { modelForVoice, renderModelList } from './render.js';
import { setCardOpen } from './cards.js';
import { LINK_QUIET_MS } from './link.js';
import { setDevicePick } from './audio.js';

/* ---------- voice cards ---------- */

// A small letter i in a circle next to a name shows or hides the text that explains it.
const infoBtn = (id, what) => `<button type="button" class="infoBtn" data-info="${id}" aria-expanded="false" title="Show the explanation" aria-label="Show what ${what} does"><span class="infoMark" aria-hidden="true">i</span></button>`;

function voiceCardHtml(voice) {
  const cable = voice - 1;
  return `
      <section class="card" id="card-voice-${voice}" data-voice="${voice}">
        <h2><span id="voice${voice}Title">Voice ${voice}</span> · cable ${cable}</h2>
        <label class="field">
          <span class="fieldLabel">Name</span>
          <input class="textInput" id="voice${voice}Name" type="text" maxlength="20" placeholder="For example Alan" spellcheck="false">
        </label>
        <label class="checkRow">
          <input type="checkbox" id="voice${voice}On">
          <span>Use this person: their own cable, pictures and avatar window</span>
        </label>
        <p class="hint">One more person speaks into cable ${cable}. Every setting for this person is in this card. In OBS, add their avatar window as another Window Capture source.</p>
        <p class="hint" id="voice${voice}Link">Discord Link: not running.</p>
        <div class="row tight" id="voice${voice}PersonRow" hidden>
          <button class="btn tiny" id="voice${voice}SavePerson">Save this person's avatar</button>
          <button class="btn tiny ghost danger" id="voice${voice}ForgetPerson">Forget this person</button>
          <span class="hint" id="voice${voice}PersonNote"></span>
        </div>
        <div id="voice${voice}Body" class="is-hidden">

          <div class="cardSub">Picture for this person</div>
          <label class="field">
            <span class="fieldLabel">Model for avatar ${voice}</span>
            <select class="select" id="voice${voice}Model"></select>
          </label>
          <div class="fieldLabel">Poses <b id="voice${voice}PoseCount">1</b></div>
          <div class="poseRow" id="voice${voice}Poses"></div>
          <div class="row tight">
            <button class="btn tiny" id="voice${voice}AddPose">New pose</button>
            <button class="btn tiny ghost danger" id="voice${voice}DeletePose">Delete pose</button>
          </div>
          <label class="field">
            <span class="fieldLabel">Pose name</span>
            <input class="textInput" id="voice${voice}PoseName" type="text" maxlength="20" spellcheck="false">
          </label>
          <div class="slotGrid" id="voice${voice}Frames"></div>
          <p class="hint">Click a box, or drop a picture on it, to give this person a picture. Drop several pictures on the empty space to fill the boxes in order.</p>
          <label class="field">
            <span class="fieldLabel">Brightness <b id="voice${voice}BrightVal">100%</b></span>
            <input id="voice${voice}Bright" type="range" min="50" max="150" step="1" value="100">
          </label>

          <div class="cardSub">Their mic</div>
          <label class="field">
            <span class="fieldLabel">Input for voice ${voice}</span>
            <select class="select" id="deviceSelect${voice}" title="Input for voice ${voice}">
              <option value="">Discord call (from the Link)</option>
            </select>
          </label>
          <label class="field">
            <span class="fieldLabel">Mic gain ${voice} <b id="voice${voice}GainVal">1.00x</b></span>
            <input id="voice${voice}Gain" type="range" min="0.3" max="4" step="0.05" value="1">
          </label>
          <label class="checkRow">
            <input type="checkbox" id="voice${voice}GateOn">
            <span>Noise gate for this person</span>
          </label>
          <label class="field">
            <span class="fieldLabel"><span class="fieldName">Gate level ${voice} ${infoBtn('voice' + voice + 'GateHint', 'the gate level')}</span><b id="voice${voice}GateVal">15%</b></span>
            <input id="voice${voice}Gate" type="range" min="0" max="30" step="1" value="15">
          </label>
          <p class="hint is-hidden" id="voice${voice}GateHint">Below this level the mouth of voice ${voice} stays closed, so a fan or a keyboard does not move it. This gate works for this person only.</p>

          <div class="cardSub">Their levels ${infoBtn('voice' + voice + 'LevelsHint', 'their levels')}</div>
          <div class="levelRow single">
            <span class="levelName" id="voice${voice}MeterName">Rest</span>
            <div class="meterBox"><div class="meter"><div class="fill" id="voice${voice}Fill"></div><div class="marks" id="voice${voice}Marks"></div><div class="gateMark off" id="voice${voice}GateMark"></div></div><div class="gizmos" id="voice${voice}Gizmos"></div></div>
            <span class="levelValue" id="voice${voice}MeterValue">0%</span>
          </div>
          <p class="hint" id="voice${voice}Watch">Voice ${voice} is off.</p>
          <div class="levelList" id="levelList${voice}"></div>
          <p class="hint is-hidden" id="voice${voice}LevelsHint">All five numbers belong to this person. From and To set where a level opens. Bounce lifts the picture and Shake moves it. Dark sets how dark the picture sits while that level is on: low for bright, high for dark.</p>
          <div class="row" id="testRow${voice}"></div>

          <div class="cardSub">Their animation ${infoBtn('voice' + voice + 'AnimHint', 'their animation')}</div>
          <label class="field">
            <span class="fieldLabel">Blink speed <b id="voice${voice}BlinkVal">1.0x</b></span>
            <input id="voice${voice}Blink" type="range" min="0.2" max="3" step="0.1" value="1">
          </label>
          <label class="field">
            <span class="fieldLabel">Eyes shut <b id="voice${voice}BlinkHoldVal">125 ms</b></span>
            <input id="voice${voice}BlinkHold" type="range" min="60" max="400" step="5" value="125">
          </label>
          <label class="field">
            <span class="fieldLabel">Mic response <b id="voice${voice}SmoothVal">1.0x</b></span>
            <input id="voice${voice}Smooth" type="range" min="0.4" max="3" step="0.1" value="1">
          </label>
          <label class="field">
            <span class="fieldLabel">Dark at rest <b id="voice${voice}DimVal">0%</b></span>
            <input id="voice${voice}Dim" type="range" min="0" max="100" step="1" value="0">
          </label>
          <p class="hint is-hidden" id="voice${voice}AnimHint">These three work like the same sliders in your own Animation card, but for this person only. Blink speed sets how often the eyes close. A still blink picture stays for the Eyes shut time; an animated blink picture plays its whole animation once. Mic response makes the mouth follow the voice more slowly or more quickly. Dark at rest makes the picture sit darker while this person is silent. Each level of this person has its own Dark number above.</p>
          <p class="hint" id="voice${voice}State">Mic ${voice} is open.</p>
          <div class="row">
            <button class="btn tiny" id="calibrate${voice}">Calibrate voice ${voice}</button>
          </div>
          <p class="hint">Click Calibrate voice ${voice}, let that person speak normally, then shout. The app sets a band for each level.</p>
        </div>
      </section>`;
}

export function renderVoiceCards() {
  const host = $('voiceCards');
  if (!host) return;
  host.innerHTML = EXTRA_VOICES.map(voiceCardHtml).join('');
  EXTRA_VOICES.forEach(wireVoiceCard);
  EXTRA_VOICES.forEach(renderVoicePictures);
  syncLinkLines();
}

// The studio reads the Link once and tells each avatar window about its slot,
// so four windows never open four connections to the Link.
const linkSent = {};

export function publishLink() {
  // Who is in a slot decides which avatar that slot shows, so this comes first.
  applySavedModels();
  syncLinkPill();
  EXTRA_VOICES.forEach((voice) => {
    const person = link.personInSlot(voice);
    const owned = !!person;
    const speaking = owned && link.status === 'in-call' && !!person.speaking;
    const key = owned ? (speaking ? 'talk' : 'quiet') : 'none';
    if (linkSent[voice] === key) return;
    linkSent[voice] = key;
    if (window.desktop && typeof window.desktop.sendLinkSlot === 'function') {
      window.desktop.sendLinkSlot(voice, owned, speaking);
    }
  });
  syncLinkLines();
}

// The small pill next to the mic pill says what the Link does. It is normal for
// the Link to be off. It turns red for a fault: no word from the Link for 15
// seconds, a call with no streamer in it, or a call that the Link cannot see.
let noStreamerSince = 0;

export function syncLinkPill() {
  const pill = $('linkPill');
  const textEl = $('linkPillText');
  if (!pill || !textEl) return;
  const silent = link.connected && link.lastAt > 0 && Date.now() - link.lastAt > LINK_QUIET_MS;
  const inCall = link.connected && !silent && link.status === 'in-call';
  const streamer = link.people.some((p) => p.you);
  // A state without the streamer can show for a moment while the Link catches
  // up. It is a fault only when it stays.
  if (!inCall || streamer) noStreamerSince = 0;
  else if (!noStreamerSince) noStreamerSince = Date.now();
  const missingStreamer = inCall && !streamer && Date.now() - noStreamerSince >= 2000;
  let text = 'Link: not running';
  let tone = '';
  let tip = 'The Discord Link is not running. The app works without it.';
  if (link.connected) {
    if (silent) {
      text = 'Link: no word for 15 s';
      tone = 'bad';
      tip = 'The Discord Link is connected but sent no message for 15 seconds. Restart the Link.';
    } else if (link.status === 'in-call' && missingStreamer) {
      text = 'Link: no streamer in the call';
      tone = 'bad';
      tip = 'The Discord Link says a call is on, but its list has no streamer. Restart the Link.';
    } else if (link.status === 'in-call') {
      text = 'Link: in a call';
      tone = 'ok';
      tip = 'The Discord Link sees a call and sends who is talking.';
    } else if (link.status === 'no-permission') {
      text = 'Link: cannot see the call';
      tone = 'bad';
      tip = 'The Discord Link cannot read the call. Check the Link window.';
    } else if (link.status === 'discord-closed') {
      text = 'Link: Discord is not open';
      tip = 'Discord is not open, or the call ended.';
    } else {
      text = 'Link: waiting for a call';
      tip = 'The Discord Link is running. It waits for a Discord call.';
    }
  }
  if (textEl.textContent !== text) textEl.textContent = text;
  pill.classList.toggle('ok', tone === 'ok');
  pill.classList.toggle('bad', tone === 'bad');
  pill.title = tip;
}

// One short line in each person's card says what the Link sees, so the user can
// check who drives which avatar at a glance.
export function syncLinkLines() {
  const silent = link.connected && link.lastAt > 0 && Date.now() - link.lastAt > LINK_QUIET_MS;
  EXTRA_VOICES.forEach((voice) => {
    const el = $('voice' + voice + 'Link');
    if (!el) return;
    const person = link.personInSlot(voice);
    let text;
    if (!link.connected) text = 'Discord Link: not running.';
    else if (silent) text = 'Discord Link: no word from the Link for 15 s.';
    else if (link.status === 'no-permission') text = 'Discord Link: cannot see the call.';
    else if (link.status === 'discord-closed') text = 'Discord Link: Discord is not open.';
    else if (!person) text = link.status === 'in-call' ? 'Discord Link: no one in this slot.' : 'Discord Link: waiting for a call.';
    else if (link.status !== 'in-call') text = 'Discord Link: ' + person.name + ' is in this slot. No call now.';
    else text = 'Discord Link: ' + person.name + (person.speaking ? ' is talking.' : ' is in this slot.');
    if (el.textContent !== text) el.textContent = text;

    // The Save button sits right under the line, so a new person is saved where
    // the user sees them. A saved person shows their avatar instead.
    const saved = person ? savedPersonIn(voice) : null;
    const row = $('voice' + voice + 'PersonRow');
    if (row) row.hidden = !person;
    if ($('voice' + voice + 'SavePerson')) $('voice' + voice + 'SavePerson').hidden = !person || !!saved;
    if ($('voice' + voice + 'ForgetPerson')) $('voice' + voice + 'ForgetPerson').hidden = !saved;
    const note = $('voice' + voice + 'PersonNote');
    if (note) note.textContent = saved ? 'Saved: ' + modelNameOf(saved.model) + '.' : '';
  });
}

// One extra voice card: switch, gain, model pick and its own band rows.
export function syncVoices() {
  EXTRA_VOICES.forEach((voice) => {
    const v = state.voices[voice] || { on: false, gain: 1, model: '', device: '' };
    const nameEl = $('voice' + voice + 'Name');
    if (nameEl && document.activeElement !== nameEl) nameEl.value = v.name || '';
    const title = $('voice' + voice + 'Title');
    if (title) title.textContent = (v.name || '').trim() || 'Voice ' + voice;
    if ($('voice' + voice + 'On')) $('voice' + voice + 'On').checked = !!v.on;
    if ($('voice' + voice + 'Body')) $('voice' + voice + 'Body').classList.toggle('is-hidden', !v.on);
    if ($('voice' + voice + 'Gain')) $('voice' + voice + 'Gain').value = v.gain;
    if ($('voice' + voice + 'GainVal')) $('voice' + voice + 'GainVal').textContent = (num(v.gain, 1) || 1).toFixed(2) + 'x';
    const select = $('voice' + voice + 'Model');
    if (select) {
      const html = state.models.map((model) => {
        const slot = modelSlotOf(model);
        return '<option value="' + esc(model.id) + '">' + esc(model.name)
          + (slot ? ' · key ' + slot : ' · reserve') + '</option>';
      }).join('');
      if (select.innerHTML !== html) select.innerHTML = html;
      // A saved person in this slot has their own avatar in front of the slot's.
      select.value = v.personModel || v.model || '';
    }
    // The saved input shows even before the device list is read.
    setDevicePick($('deviceSelect' + voice), v.device || '');
    const gate = voiceGate(voice);
    if ($('voice' + voice + 'GateOn')) $('voice' + voice + 'GateOn').checked = !!gate.on;
    if ($('voice' + voice + 'Gate')) $('voice' + voice + 'Gate').value = Math.round(num(gate.level, 0.15) * 100);
    if ($('voice' + voice + 'GateVal')) $('voice' + voice + 'GateVal').textContent = Math.round(num(gate.level, 0.15) * 100) + '%';
    const anim = voiceAnim(voice);
    if ($('voice' + voice + 'Blink')) $('voice' + voice + 'Blink').value = num(anim.blink, 1);
    if ($('voice' + voice + 'BlinkVal')) $('voice' + voice + 'BlinkVal').textContent = num(anim.blink, 1).toFixed(1) + 'x';
    if ($('voice' + voice + 'BlinkHold')) $('voice' + voice + 'BlinkHold').value = clamp(num(anim.blinkHold, 125), 60, 400);
    if ($('voice' + voice + 'BlinkHoldVal')) $('voice' + voice + 'BlinkHoldVal').textContent = Math.round(clamp(num(anim.blinkHold, 125), 60, 400)) + ' ms';
    if ($('voice' + voice + 'Smooth')) $('voice' + voice + 'Smooth').value = num(anim.smoothing, 1);
    if ($('voice' + voice + 'SmoothVal')) $('voice' + voice + 'SmoothVal').textContent = num(anim.smoothing, 1).toFixed(1) + 'x';
    if ($('voice' + voice + 'Dim')) $('voice' + voice + 'Dim').value = Math.round(num(anim.dim, 0) * 100);
    if ($('voice' + voice + 'DimVal')) $('voice' + voice + 'DimVal').textContent = Math.round(num(anim.dim, 0) * 100) + '%';
  });
}

function wireVoiceCard(voice) {
  bindSlider('voice' + voice + 'Gain', () => num(state.voices[voice] && state.voices[voice].gain, 1) || 1, (v) => {
    state.voices[voice] = { ...(state.voices[voice] || {}), gain: v };
  }, (v) => v.toFixed(2) + 'x');

  $('voice' + voice + 'On').addEventListener('change', (e) => {
    state.voices[voice] = { ...(state.voices[voice] || {}), on: e.target.checked };
    applyVoices();
    syncVoices();
    queueSave();
    // A fresh window starts its meter from zero.
    delete voiceLive[voice];
    paintVoiceMeter(voice);
    paintVoiceWatch(voice);
    // A closed voice opens with its input again, so the card says the same and
    // no old "closed" line stays behind.
    if (!e.target.checked) {
      const line = $('voice' + voice + 'State');
      if (line) line.textContent = 'Mic ' + voice + ' is open.';
    }
    // Turning a person on opens that card, so every setting for them is in view.
    if (e.target.checked) {
      const card = $('card-voice-' + voice);
      if (card) setCardOpen(card, true);
    }
    toast(e.target.checked
      ? personName(voice) + ' is on. Their avatar window opens in a moment.'
      : personName(voice) + ' is off. Their avatar window closes.');
  });

  $('deviceSelect' + voice).addEventListener('change', (e) => {
    state.voices[voice] = { ...(state.voices[voice] || {}), device: e.target.value };
    queueSave();
    // That avatar holds the input, so let it start again on the new device.
    if (window.desktop && typeof window.desktop.reloadVoice === 'function') window.desktop.reloadVoice(voice);
  });

  $('voice' + voice + 'Model').addEventListener('change', (e) => {
    const saved = savedPersonIn(voice);
    if (saved) {
      // A saved person is in this slot, so the pick changes their saved avatar.
      saved.model = e.target.value;
      state.voices[voice] = { ...(state.voices[voice] || {}), personModel: e.target.value };
      renderPeopleCard();
      syncLinkLines();
      toast(saved.name + ': ' + modelNameOf(e.target.value) + '.');
    } else {
      state.voices[voice] = { ...(state.voices[voice] || {}), model: e.target.value };
      toast('Avatar ' + voice + ': ' + modelNameOf(e.target.value) + '.');
    }
    renderVoicePictures(voice);
    queueSave();
  });

  if ($('voice' + voice + 'SavePerson')) {
    $('voice' + voice + 'SavePerson').addEventListener('click', () => savePersonInSlot(voice));
  }
  if ($('voice' + voice + 'ForgetPerson')) {
    $('voice' + voice + 'ForgetPerson').addEventListener('click', () => forgetPersonInSlot(voice));
  }

  // The name of the person, so the card reads "Alan" and not "Voice 2".
  const nameEl = $('voice' + voice + 'Name');
  if (nameEl) {
    nameEl.addEventListener('input', (e) => {
      state.voices[voice] = { ...(state.voices[voice] || {}), name: e.target.value.slice(0, 20) };
      const title = $('voice' + voice + 'Title');
      if (title) title.textContent = e.target.value.trim() || 'Voice ' + voice;
      queueSave();
    });
  }

  // This person's animation: blink speed, mic response and darkening.
  if ($('voice' + voice + 'Blink')) {
    bindSlider('voice' + voice + 'Blink', () => num(voiceAnim(voice).blink, 1), (v) => {
      setVoiceAnim(voice, { blink: v });
    }, (v) => v.toFixed(1) + 'x');
  }
  if ($('voice' + voice + 'BlinkHold')) {
    bindSlider('voice' + voice + 'BlinkHold', () => clamp(num(voiceAnim(voice).blinkHold, 125), 60, 400), (v) => {
      setVoiceAnim(voice, { blinkHold: v });
    }, (v) => Math.round(v) + ' ms');
  }
  if ($('voice' + voice + 'Smooth')) {
    bindSlider('voice' + voice + 'Smooth', () => num(voiceAnim(voice).smoothing, 1), (v) => {
      setVoiceAnim(voice, { smoothing: v });
    }, (v) => v.toFixed(1) + 'x');
  }
  if ($('voice' + voice + 'Dim')) {
    bindSlider('voice' + voice + 'Dim', () => num(voiceAnim(voice).dim, 0) * 100, (v) => {
      setVoiceAnim(voice, { dim: v / 100 });
    }, (v) => Math.round(v) + '%');
  }

  // The picture of this person: brightness, the poses and their pictures.
  if ($('voice' + voice + 'Bright')) {
    bindSlider('voice' + voice + 'Bright', () => (num(modelForVoice(voice).brightness, 1) || 1) * 100, (v) => {
      modelForVoice(voice).brightness = v / 100;
    }, (v) => Math.round(v) + '%');
  }

  const poseNameEl = $('voice' + voice + 'PoseName');
  if (poseNameEl) {
    poseNameEl.addEventListener('input', (e) => {
      activePose(modelForVoice(voice)).name = e.target.value;
      renderVoicePictures(voice);
      queueSave();
    });
    poseNameEl.addEventListener('blur', () => {
      const pose = activePose(modelForVoice(voice));
      pose.name = pose.name.trim() || 'Pose';
      renderVoicePictures(voice);
      queueSave();
    });
  }

  if ($('voice' + voice + 'AddPose')) {
    $('voice' + voice + 'AddPose').addEventListener('click', () => {
      const model = modelForVoice(voice);
      if (model.poses.length >= MAX_POSES) {
        toast(MAX_POSES + ' poses is the limit for one model.');
        return;
      }
      let n = model.poses.length + 1;
      while (model.poses.some((p) => p.name === 'Pose ' + n)) n++;
      const pose = { id: makeId(), name: 'Pose ' + n, frames: {} };
      model.poses.push(pose);
      model.activePose = pose.id;
      renderVoicePictures(voice);
      renderModelList();
      queueSave();
      toast('New pose for ' + personName(voice) + '. Add a Rest picture to show it.');
    });
  }

  if ($('voice' + voice + 'DeletePose')) {
    $('voice' + voice + 'DeletePose').addEventListener('click', () => {
      const model = modelForVoice(voice);
      if (model.poses.length < 2) return;
      const pose = activePose(model);
      if (!confirm('Delete pose ' + pose.name + ' of ' + model.name + '? Its pictures will be removed.')) return;
      model.poses = model.poses.filter((p) => p.id !== pose.id);
      model.activePose = model.poses[0].id;
      renderVoicePictures(voice);
      renderModelList();
      queueSave();
    });
  }

  bindSlider('voice' + voice + 'Gate', () => Math.round(num(voiceGate(voice).level, 0.15) * 100), (v) => {
    state.voices[voice] = { ...(state.voices[voice] || {}), gate: { ...voiceGate(voice), level: v / 100 } };
    renderVoiceMarks(voice);
  }, (v) => Math.round(v) + '%');

  $('voice' + voice + 'GateOn').addEventListener('change', (e) => {
    state.voices[voice] = { ...(state.voices[voice] || {}), gate: { ...voiceGate(voice), on: e.target.checked } };
    queueSave();
    renderVoiceMarks(voice);
    toast('Noise gate for voice ' + voice
      + (e.target.checked ? ' is on. Quiet sound keeps its mouth closed.' : ' is off.'));
  });

  $('calibrate' + voice).addEventListener('click', () => calibrateVoice(voice));
}

