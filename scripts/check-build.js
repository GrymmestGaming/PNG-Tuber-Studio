// Stops the build when an app file is missing, or when a private file slipped in.
// Usage: node scripts/check-build.js folder|installer
const fs = require('fs');
const path = require('path');

const MODE = process.argv[2] === 'installer' ? 'installer' : 'folder';
const UNPACKED = path.join('installer', 'win-unpacked');
const APP = path.join(UNPACKED, 'resources', 'app');
const FOLDER = path.join('release', 'PNGTuberAnimator-win32-x64');

// Every file the page and the main process need.
const NEEDED = [
  'index.html', 'app.js', 'models.js', 'link.js', 'util.js', 'settings.js', 'pictures.js',
  'egg.js', 'background.js', 'meters.js', 'voices.js', 'setupfile.js', 'backups.js',
  'calibration.js', 'extras.js', 'audio.js', 'hotkeys.js', 'render.js', 'loop.js', 'people.js',
  'cards.js', 'voicecards.js', 'updates.js', 'controls.js', 'start.js', 'levels.js', 'avatars.js',
  'styles.css',
  'desktop/main.js', 'desktop/preload.js',
  'demo-setup.json', 'icon.png', 'maker-logo.png', 'package.json',
  'myeh.m4a', 'native/spout/spout_sender.node',
  'starter/leon-idle.webp', 'starter/leon-talk.webp', 'starter/leon-blink.webp',
  'starter/leon-talkBlink.webp', 'starter/leon-loud.webp',
  'starter/astrid-idle.webp', 'starter/astrid-talk.webp', 'starter/astrid-blink.webp',
  'starter/astrid-talkBlink.webp', 'starter/astrid-loud.webp', 'starter/astrid-loudBlink.webp',
];

// Files that must never travel with the app.
const PRIVATE = [/\.veado$/i, /^HANDOVER\.md$/i, /^pngtuber-setup\.json$/i, /^node_modules$/i, /^installer$/i];

function walk(dir, base = dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    out.push(path.relative(base, full));
    if (entry.isDirectory()) walk(full, base, out);
  }
  return out;
}

const problems = [];
const missing = NEEDED.filter((file) => !fs.existsSync(path.join(APP, file)));
if (missing.length) problems.push('missing from the app folder: ' + missing.join(', '));

for (const file of walk(APP).filter((name) => name.split(path.sep).length === 1)) {
  if (PRIVATE.some((rule) => rule.test(file))) problems.push('private file inside the app folder: ' + file);
}

for (const file of ['READ-ME-FIRST.txt', 'LICENSE-APP.txt']) {
  if (!fs.existsSync(path.join(UNPACKED, file))) problems.push('missing next to the exe: ' + file);
}

if (problems.length) {
  console.error('BUILD CHECK FAILED\n  ' + problems.join('\n  '));
  process.exit(1);
}

// The folder build is a copy of the unpacked app.
if (MODE === 'folder') {
  fs.rmSync(FOLDER, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(FOLDER), { recursive: true });
  fs.cpSync(UNPACKED, FOLDER, { recursive: true });
  console.log('folder build ready in ' + FOLDER);
} else {
  console.log('installer holds every app file');
}
