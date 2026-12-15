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
