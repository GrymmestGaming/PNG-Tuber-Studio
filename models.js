// Three built-in models, drawn as SVG. Eye and mouth parts are separate
// groups, so the app can swap them like PNG frames.

function faceParts({ eye = '#3b2233', dark = '#7a2b3c', inner = '#ff8fa3', line = '#b4544f', blush = '#ff9ea8', brow = '#8a5a3a' }) {
  return `
  <g class="blush">
    <ellipse cx="148" cy="304" rx="34" ry="17" fill="${blush}" opacity=".45"/>
    <ellipse cx="364" cy="304" rx="34" ry="17" fill="${blush}" opacity=".45"/>
  </g>

  <g class="eyes-open">
    <ellipse cx="196" cy="252" rx="30" ry="34" fill="${eye}"/>
    <ellipse cx="316" cy="252" rx="30" ry="34" fill="${eye}"/>
    <circle cx="207" cy="240" r="11" fill="#fff"/>
    <circle cx="327" cy="240" r="11" fill="#fff"/>
    <circle cx="186" cy="268" r="5" fill="#fff" opacity=".8"/>
    <circle cx="306" cy="268" r="5" fill="#fff" opacity=".8"/>
  </g>

  <g class="eyes-closed">
    <path d="M164 252 Q196 226 228 252" stroke="${eye}" stroke-width="10" fill="none" stroke-linecap="round"/>
    <path d="M284 252 Q316 226 348 252" stroke="${eye}" stroke-width="10" fill="none" stroke-linecap="round"/>
  </g>

  <g class="shout-fx">
    <path d="M160 198 Q196 180 232 196" stroke="${brow}" stroke-width="10" fill="none" stroke-linecap="round"/>
    <path d="M352 198 Q316 180 280 196" stroke="${brow}" stroke-width="10" fill="none" stroke-linecap="round"/>
    <ellipse cx="148" cy="304" rx="34" ry="17" fill="${blush}" opacity=".75"/>
    <ellipse cx="364" cy="304" rx="34" ry="17" fill="${blush}" opacity=".75"/>
    <path d="M414 214 q14 18 0 28 q-14 -10 0 -28" fill="#8fd8ff"/>
    <path d="M96 236 q12 16 0 24 q-12 -8 0 -24" fill="#8fd8ff"/>
  </g>

  <g class="mouth-closed">
    <path d="M226 318 Q256 342 286 318" stroke="${line}" stroke-width="9" fill="none" stroke-linecap="round"/>
  </g>

  <g class="mouth-open">
    <ellipse cx="256" cy="330" rx="36" ry="30" fill="${dark}"/>
    <ellipse cx="256" cy="344" rx="21" ry="13" fill="${inner}"/>
  </g>

  <g class="mouth-shout">
    <ellipse cx="256" cy="336" rx="58" ry="52" fill="#5c1f2c"/>
    <path d="M226 292 Q256 285 286 292 L286 303 Q256 296 226 303 Z" fill="#fff"/>
    <ellipse cx="256" cy="360" rx="33" ry="19" fill="${inner}"/>
  </g>`;
}

const mochi = `
<svg class="face" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs>
    <linearGradient id="m1hair" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffc078"/><stop offset="1" stop-color="#ee8a3c"/>
    </linearGradient>
  </defs>
  <ellipse cx="256" cy="500" rx="184" ry="126" fill="#3b2a4f"/>
  <circle cx="256" cy="252" r="172" fill="#ffe3c7"/>
  <path d="M84 252 Q76 86 256 74 Q436 86 428 252 Q410 178 356 160 Q322 208 280 168 Q256 202 232 168 Q190 208 156 160 Q102 178 84 252 Z" fill="url(#m1hair)"/>
  <path d="M256 76 Q268 26 318 12 Q292 46 302 84 Z" fill="#ffc078"/>
  ${faceParts({ eye: '#3b2233', dark: '#7a2b3c', inner: '#ff8fa3', line: '#b4544f', brow: '#a9692f' })}
</svg>`;

const mint = `
<svg class="face" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs>
    <linearGradient id="m2fur" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#c9f7e0"/><stop offset="1" stop-color="#93e3c2"/>
    </linearGradient>
  </defs>
  <ellipse cx="256" cy="500" rx="184" ry="126" fill="#1f3d38"/>
  <path d="M116 176 L138 52 L232 116 Z" fill="#7fd4b2"/>
  <path d="M396 176 L374 52 L280 116 Z" fill="#7fd4b2"/>
  <path d="M136 156 L148 84 L206 122 Z" fill="#ffb3c7"/>
  <path d="M376 156 L364 84 L306 122 Z" fill="#ffb3c7"/>
  <circle cx="256" cy="256" r="172" fill="url(#m2fur)"/>
  <path d="M84 250 Q96 96 256 88 Q416 96 428 250 Q404 176 344 168 Q304 198 268 170 Q228 196 196 166 Q120 178 84 250 Z" fill="#93e3c2" opacity=".9"/>
  <ellipse cx="256" cy="336" rx="92" ry="62" fill="#f2fff9"/>
  <path d="M240 296 L272 296 L256 312 Z" fill="#4e9c85"/>
  <g class="whiskers" stroke="#4e9c85" stroke-width="6" stroke-linecap="round" opacity=".55">
    <path d="M118 320 L180 328"/><path d="M118 352 L182 350"/>
    <path d="M394 320 L332 328"/><path d="M394 352 L330 350"/>
  </g>
  ${faceParts({ eye: '#255c50', dark: '#6d2a3b', inner: '#ff9db4', line: '#3f7f6c', blush: '#ff9fbb', brow: '#3f7f6c' })}
</svg>`;

const nova = `
<svg class="face" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs>
    <linearGradient id="m3hair" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#8fa2ff"/><stop offset="1" stop-color="#5a63d8"/>
    </linearGradient>
  </defs>
  <ellipse cx="256" cy="500" rx="184" ry="126" fill="#20264d"/>
  <path d="M80 246 Q86 74 256 64 Q426 74 432 246" stroke="#3f4699" stroke-width="30" fill="none" stroke-linecap="round"/>
  <circle cx="256" cy="252" r="172" fill="#f6ecff"/>
  <path d="M84 250 Q92 92 256 80 Q420 92 428 250 Q404 158 316 158 Q262 160 220 130 Q188 190 84 250 Z" fill="url(#m3hair)"/>
  <path d="M196 300 Q216 268 246 276" stroke="#aeb8ff" stroke-width="12" fill="none" stroke-linecap="round" opacity=".8"/>
  <rect x="46" y="208" width="58" height="104" rx="28" fill="#4a52b8"/>
  <rect x="408" y="208" width="58" height="104" rx="28" fill="#4a52b8"/>
  <rect x="58" y="228" width="34" height="64" rx="17" fill="#7d88ef"/>
  <rect x="420" y="228" width="34" height="64" rx="17" fill="#7d88ef"/>
  ${faceParts({ eye: '#6a3ba8', dark: '#5a2450', inner: '#ff9ad5', line: '#a45cb3', blush: '#ff9ad5', brow: '#6a3ba8' })}
  <path d="M256 336 l8 20 l20 8 l-20 8 l-8 20 l-8 -20 l-20 -8 l20 -8 z" fill="#fff" opacity=".9" class="novaStar"/>
</svg>`;

// m4 draws the same cat as m1. The starter setup puts Dire Sheep in the m1 slot,
// so this id gives the Mochi drawing a card of its own.
export const BUILTIN_MODELS = [
  { id: 'm1', name: 'Mochi', svg: mochi },
  { id: 'm2', name: 'Mint', svg: mint },
  { id: 'm3', name: 'Nova', svg: nova },
  { id: 'm4', name: 'Mochi', svg: mochi },
];
