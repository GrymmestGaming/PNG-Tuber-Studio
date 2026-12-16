// Saved people: the person the Discord Link puts in a slot keeps their own
// avatar. The card lists them, and each row can change the avatar or forget the
// person.

import { $, link, queueSave, renderVoiceCards, state, syncLinkLines, toast } from './app.js';
import { renderAll } from './hotkeys.js';
import { EXTRA_VOICES, MAX_PEOPLE } from './settings.js';
import { esc } from './util.js';

/* ---------- saved people ---------- */

export function savedPeople() {
  if (!Array.isArray(state.people)) state.people = [];
  return state.people;
}

// The saved entry of the person the Link put in this slot, or null.
export function savedPersonIn(voice) {
  const person = link.personInSlot(voice);
  if (!person) return null;
  return savedPeople().find((p) => p.id === person.id) || null;
}

export function modelNameOf(id) {
  const model = state.models.find((m) => m.id === id);
  return model ? model.name : 'a removed avatar';
}

// A saved person in a slot brings their own avatar for as long as they stay.
// The slot keeps its own model, so when they go it comes back by itself and the
// next person never looks like the one before.
export function applySavedModels() {
  let changed = false;
  EXTRA_VOICES.forEach((voice) => {
    const v = state.voices[voice];
    if (!v) return;
    const saved = savedPersonIn(voice);
    const wanted = saved && state.models.some((m) => m.id === saved.model) ? saved.model : '';
    if ((v.personModel || '') !== wanted) {
      v.personModel = wanted;
      changed = true;
    }
  });
  if (!changed) return;
  renderAll();
  queueSave();
}

// Save the person in this slot with the avatar that slot shows now.
export function savePersonInSlot(voice) {
  const person = link.personInSlot(voice);
  if (!person) {
    toast('No one is in this slot yet.', true);
    return;
  }
  const list = savedPeople();
  if (list.some((p) => p.id === person.id)) return;
  if (list.length >= MAX_PEOPLE) {
    toast(MAX_PEOPLE + ' people are saved. Forget one first.', true);
    return;
  }
  const slot = state.voices[voice] || {};
  const modelId = slot.personModel || slot.model || state.models[0].id;
  list.push({ id: person.id, name: person.name, model: modelId });
  renderPeopleCard();
  syncLinkLines();
  queueSave();
  toast(person.name + ' is saved with the avatar ' + modelNameOf(modelId) + '.');
}

export function forgetPersonInSlot(voice) {
  const person = link.personInSlot(voice);
  if (!person) return;
  const saved = savedPersonIn(voice);
  if (!saved) return;
  if (!confirm('Forget ' + saved.name + '? The avatar stays in the avatar list.')) return;
  state.people = savedPeople().filter((p) => p.id !== saved.id);
  applySavedModels();
  renderPeopleCard();
  syncLinkLines();
  queueSave();
  toast(saved.name + ' is forgotten.');
}

// The Saved people card: one row for each saved person, so an avatar can be
// changed or the person removed at any time.
export function renderPeopleCard() {
  const host = $('peopleList');
  if (!host) return;
  const people = savedPeople();
  host.innerHTML = '';
  const options = state.models.map((m) => '<option value="' + esc(m.id) + '">' + esc(m.name) + '</option>').join('');
  people.forEach((person) => {
    const row = document.createElement('div');
    row.className = 'row tight';
    row.innerHTML = '<span class="fieldLabel">' + esc(person.name) + '</span>'
      + '<select class="select">' + options + '</select>'
      + '<button class="btn tiny ghost danger">Forget</button>';
    const select = row.querySelector('select');
    select.value = person.model;
    select.addEventListener('change', () => {
      person.model = select.value;
      const voice = EXTRA_VOICES.find((v) => savedPersonIn(v) === person);
      if (voice && state.voices[voice]) state.voices[voice].personModel = person.model;
      renderVoiceCards();
      renderAll();
      queueSave();
      toast(person.name + ': ' + modelNameOf(person.model) + '.');
    });
    row.querySelector('button').addEventListener('click', () => {
      if (!confirm('Forget ' + person.name + '? The avatar stays in the avatar list.')) return;
      state.people = savedPeople().filter((p) => p.id !== person.id);
      applySavedModels();
      renderVoiceCards();
      renderPeopleCard();
      queueSave();
    });
    host.appendChild(row);
  });
  const stateLine = $('peopleState');
  if (stateLine) {
    stateLine.textContent = people.length
      ? people.length + ' of ' + MAX_PEOPLE + ' saved.'
      : 'No saved people yet.';
  }
}
