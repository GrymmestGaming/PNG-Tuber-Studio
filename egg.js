// The maker logo click: one short joke sound a day.

import { logToFile } from './app.js';

/* ---------- easter egg ---------- */

// CaliJJ is a sneaky egg hunter. No BEES for you!!

// The maker logo plays MYEH once a calendar day. The day is a local date, so it
// comes back at midnight, not 24 hours after the last click.
const EGG_KEY = 'pngtuber-myeh-day';
// The only two addresses the app may open: the Spout2 plugin and our issues page.
export const ISSUES_LINK = 'https://github.com/GrymmestGaming/PNG-Tuber-Studio/issues/new/choose';
const EGG_FILES = ['myeh.mp3', 'myeh.wav', 'myeh.ogg', 'myeh.m4a'];

function todayStamp() {
  const d = new Date();
  const two = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate());
}

export function playEasterEgg() {
  const today = todayStamp();
  let last = '';
  try {
    last = localStorage.getItem(EGG_KEY) || '';
  } catch { /* no storage */ }
  if (last === today) return;
  const audio = new Audio();
  let index = 0;
  const tryNext = () => {
    if (index >= EGG_FILES.length) {
      logToFile('Easter egg: no myeh.mp3, myeh.wav, myeh.ogg or myeh.m4a next to the app.');
      return;
    }
    audio.src = EGG_FILES[index];
    index += 1;
    audio.play().then(() => {
      try {
        localStorage.setItem(EGG_KEY, today);
      } catch { /* no storage */ }
      logToFile('Easter egg: MYEH played on ' + today + '.');
    }).catch(tryNext);
  };
  tryNext();
}
