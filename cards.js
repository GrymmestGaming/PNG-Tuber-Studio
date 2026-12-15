// Folding cards: each card has a small arrow in its head. A click folds the body
// away, so the panel stays short. The app remembers which cards are open.

/* ---------- folding cards ---------- */

const CARD_OPEN_KEY = 'pngtuber-card-open';
const CARDS_OPEN_BY_DEFAULT = ['card-mic', 'card-models'];

function readCardOpen() {
  try {
    return JSON.parse(localStorage.getItem(CARD_OPEN_KEY) || '{}') || {};
  } catch {
    return {};
  }
}

function writeCardOpen(map) {
  try {
    localStorage.setItem(CARD_OPEN_KEY, JSON.stringify(map));
  } catch { /* no storage */ }
}

export function setCardOpen(card, open) {
  card.classList.toggle('collapsed', !open);
  const arrow = card.querySelector('.cardArrow');
  if (arrow) {
    arrow.textContent = open ? '\u25be' : '\u25b8';
    arrow.setAttribute('aria-expanded', open ? 'true' : 'false');
    arrow.title = open ? 'Fold this card' : 'Open this card';
  }
}

// A tab at the top of the studio opens its card. If the card is folded, it opens
// first. The page then scrolls, so the card head sits just under the top bar.
const TAB_LABELS = {
  'card-mic': 'Mic levels',
  'card-test': 'Test and reset',
  'card-models': 'Models',
  'card-pictures': 'Pictures',
  'card-animation': 'Animation',
  'card-spout': 'Link (Spout2)',
  'card-voice-2': 'Voice 2',
  'card-voice-3': 'Voice 3',
  'card-voice-4': 'Voice 4',
  'card-people': 'Saved people',
  'card-backup': 'Setup and backup',
  'card-hotkeys': 'Hotkeys',
};

// Open a folded card and remember it, the same way its arrow does.
export function openCard(card) {
  if (!card || !card.classList.contains('collapsed')) return;
  setCardOpen(card, true);
  const map = readCardOpen();
  map[card.id] = true;
  writeCardOpen(map);
}

export function setupTabs() {
  const bar = document.getElementById('tabBar');
  const topbar = document.getElementById('topbar');
  if (!bar) return;
  const cards = Array.from(document.querySelectorAll('.panel .card'));
  const tabs = new Map();
  bar.innerHTML = '';
  // A click on a tab marks it at once. The scroll marks wait until the smooth
  // scroll has ended, so the clicked tab stays active even when the page cannot
  // scroll its card all the way to the top.
  let clickLockUntil = 0;

  const updateBarHeight = () => {
    if (topbar) document.documentElement.style.setProperty('--topbarH', topbar.offsetHeight + 'px');
  };

  const setActive = (id) => {
    tabs.forEach((btn, cardId) => {
      const on = cardId === id;
      btn.classList.toggle('active', on);
      if (on) btn.setAttribute('aria-current', 'true');
      else btn.removeAttribute('aria-current');
    });
    const active = tabs.get(id);
    if (active) {
      const b = active.getBoundingClientRect();
      const r = bar.getBoundingClientRect();
      if (b.left < r.left) bar.scrollLeft -= (r.left - b.left + 8);
      else if (b.right > r.right) bar.scrollLeft += (b.right - r.right + 8);
    }
  };

  cards.forEach((card) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tab';
    btn.dataset.card = card.id;
    let label = TAB_LABELS[card.id];
    if (!label) {
      const h = card.querySelector('h2');
      if (h) {
        h.childNodes.forEach((node) => {
          if (node.nodeType === 3) label = (label || '') + node.textContent;
        });
      }
      label = (label || 'Card').trim();
    }
    btn.textContent = label;
    btn.addEventListener('click', () => {
      openCard(card);
      const barH = topbar ? topbar.getBoundingClientRect().height : 0;
      const y = card.getBoundingClientRect().top + window.scrollY - barH - 10;
      clickLockUntil = Date.now() + 1200;
      window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
      setActive(card.id);
    });
    tabs.set(card.id, btn);
    bar.appendChild(btn);
  });

  // The tab of the card in view is marked as the page scrolls.
  let ticking = false;
  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      if (Date.now() < clickLockUntil) return;
      const barH = topbar ? topbar.getBoundingClientRect().height : 0;
      let current = cards[0] ? cards[0].id : '';
      cards.forEach((card) => {
        if (card.getBoundingClientRect().top - barH <= 40) current = card.id;
      });
      setActive(current);
    });
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', updateBarHeight);
  updateBarHeight();
  onScroll();
}

// One arrow for each card on the page, set to the place it had last time.
export function setupCardToggles() {
  const saved = readCardOpen();
  document.querySelectorAll('.card').forEach((card, index) => {
    if (!card.id) card.id = 'card-auto-' + index;
    const header = card.querySelector('.cardHead') || card.querySelector('h2');
    if (!header || header.querySelector('.cardArrow')) return;
    const arrow = document.createElement('button');
    arrow.type = 'button';
    arrow.className = 'cardArrow';
    header.appendChild(arrow);
    const open = Object.prototype.hasOwnProperty.call(saved, card.id)
      ? !!saved[card.id]
      : CARDS_OPEN_BY_DEFAULT.indexOf(card.id) >= 0;
    setCardOpen(card, open);
    arrow.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const next = card.classList.contains('collapsed');
      setCardOpen(card, next);
      const map = readCardOpen();
      map[card.id] = next;
      writeCardOpen(map);
    });
  });
}
