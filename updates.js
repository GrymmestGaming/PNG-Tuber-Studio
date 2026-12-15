// The line under Test and reset that says whether a newer version is ready.

import { $, toast } from './app.js';
import { setCardOpen } from './cards.js';

/* ---------- update line ---------- */

let updateToastShown = false;

export function showUpdateStatus(info) {
  const line = $('updateState');
  const btn = $('updateBtn');
  if (!line || !btn || !info || !info.current) return;
  const card = document.getElementById('card-test');
  const head = card ? card.querySelector('.cardHead') || card.querySelector('h2') : null;
  if (info.available && info.latest) {
    line.textContent = 'Version ' + info.latest + ' is ready. You have ' + info.current + '.';
    btn.classList.remove('is-hidden');
    if (card && card.classList.contains('collapsed')) setCardOpen(card, true);
    if (head && !head.querySelector('.cardBad')) {
      const badge = document.createElement('span');
      badge.className = 'cardBad';
      badge.textContent = 'update';
      badge.title = 'A new version is ready';
      const arrow = head.querySelector('.cardArrow');
      if (arrow) head.insertBefore(badge, arrow);
      else head.appendChild(badge);
    }
    if (!updateToastShown) {
      updateToastShown = true;
      toast('Version ' + info.latest + ' is ready. Look in Test and reset.');
    }
  } else {
    line.textContent = 'You have the newest version (' + info.current + ').';
    btn.classList.add('is-hidden');
    const badge = head && head.querySelector('.cardBad');
    if (badge) badge.remove();
  }
}

