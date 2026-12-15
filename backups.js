// Daily backups and restore.

import { normaliseState } from './settings.js';
import { num } from './util.js';
import { $, logToFile, saveNow, state, toast } from './app.js';
import { renderAll } from './hotkeys.js';
import { shownModelId } from './render.js';
import { testLevel } from './loop.js';

/* ---------- backups ---------- */

// A backup is the same file as Export setup: the whole setup, pictures inside.
// It is the only way back after a Windows reinstall, so the app also writes one
// by itself on the first start of each day.
function backupSize(bytes) {
  const mb = num(bytes, 0) / (1024 * 1024);
  return mb >= 1 ? mb.toFixed(1) + ' MB' : Math.max(1, Math.round(num(bytes, 0) / 1024)) + ' KB';
}

function backupWhen(time) {
  const date = new Date(num(time, Date.now()));
  const two = (n) => String(n).padStart(2, '0');
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) + ' '
    + two(date.getHours()) + ':' + two(date.getMinutes());
}

export async function renderBackups() {
  const list = $('backupList');
  if (!list) return;
  if (!(window.desktop && typeof window.desktop.backupList === 'function')) {
    $('backupState').textContent = 'Backups work in the desktop app.';
    return;
  }
  let files = [];
  try {
    files = await window.desktop.backupList();
  } catch {
    files = [];
  }
  list.innerHTML = '';
  if (!files.length) {
    $('backupState').textContent = 'No backup yet. Press Save a backup now.';
    $('restoreNewest').disabled = true;
    return;
  }
  $('restoreNewest').disabled = false;
  $('backupState').textContent = 'Last backup: ' + backupWhen(files[0].time) + ' (' + backupSize(files[0].size) + ').';
  files.forEach((file) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn tiny ghost';
    btn.textContent = 'Restore ' + backupWhen(file.time) + ' · ' + backupSize(file.size);
    btn.title = 'Put this backup back';
    btn.addEventListener('click', () => restoreBackup(file));
    list.appendChild(btn);
  });
}

export async function saveBackup(auto) {
  if (!(window.desktop && typeof window.desktop.backupSave === 'function')) {
    if (!auto) toast('Backups work in the desktop app.', true);
    return;
  }
  let result = null;
  try {
    const json = JSON.stringify(state);
    result = auto ? await window.desktop.backupAuto(json) : await window.desktop.backupSave(json);
  } catch (err) {
    if (!auto) toast('The backup did not save.', true);
    return;
  }
  if (auto) {
    if (result && result.ok && result.saved) logToFile('Automatic backup saved: ' + result.name + '.');
    await renderBackups();
    return;
  }
  if (!result || !result.ok) {
    toast('The backup did not save. ' + ((result && result.error) || ''), true);
    return;
  }
  logToFile('Backup saved by hand: ' + result.name + '.');
  toast('Backup saved: ' + backupSize(result.size) + '.');
  await renderBackups();
}

export async function restoreBackup(file) {
  if (!file) return;
  const when = backupWhen(file.time);
  if (!confirm('Put the backup from ' + when + ' back? Your current setup is replaced.')) return;
  let data = null;
  try {
    data = await window.desktop.backupRead(file.name);
  } catch {
    data = null;
  }
  if (!data || !data.ok) {
    toast('That backup did not open.', true);
    return;
  }
  try {
    const saved = JSON.parse(data.text);
    const body = saved && saved.state ? saved.state : saved;
    if (!body || typeof body !== 'object' || !Array.isArray(body.models)) throw new Error('Wrong file');
    state = normaliseState(body);
    shownModelId = null;
    testLevel = 0;
    renderAll();
    await saveNow();
    logToFile('Backup restored: ' + file.name + '.');
    toast('The backup from ' + when + ' is back.');
  } catch (err) {
    console.error(err);
    toast('That backup is not a PNGTuber setup.', true);
  }
}
