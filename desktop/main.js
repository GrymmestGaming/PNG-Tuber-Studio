// Desktop shell: serves the app on a local address so every window shares one
// setup, shows the studio window and one transparent avatar window for each
// voice, and listens for the pose keys even when a game has focus.
const { app, BrowserWindow, Tray, Menu, nativeImage, globalShortcut, ipcMain, session, screen, shell } = require('electron');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
// A fixed port keeps the local address the same on every start, so the saved
// setup is found again. A random port would move it to a new address each time.
const PORT = 45913;
// The size of an avatar window when no size is saved yet. This is half of the old
// 520, because four avatars at 520 covered a large part of the screen.
const DEFAULT_AVATAR_SIZE = 260;
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
};

// One copy at a time: the fixed port and the pose keys belong to one app.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();

// Voice 1 is the first person's own mic. Voices 2, 3 and 4 are three virtual
// cables, and each voice has its own avatar window.
const EXTRA_VOICES = [2, 3, 4];
const ALL_VOICES = [1, ...EXTRA_VOICES];
const POSE_LETTER = { 1: '', 2: 'A', 3: 'B', 4: 'C' };
const POSE_VOICE = { '': 1, A: 2, B: 3, C: 4 };

let studioWin = null;
// One avatar window for each voice that is on.
const avatarWins = new Map();
// Which extra voices are wanted. Voice 1 is always on.
const voiceOn = { 2: false, 3: false, 4: false };
// A mic key is a plain switch, so the main process remembers which way it is.
const micMuted = { 2: false, 3: false, 4: false };
let onTopPref = true;
// The size of every avatar window. { w: 0, h: 0 } means no choice yet.
let avatarSize = { w: 0, h: 0 };
let tray = null;
let origin = '';
// Quit from the tray or the menu sets this. Until then the app stays in the tray.
let quitting = false;

/* ---------- log file ---------- */

// A small text file for troubleshooting. It never holds your pictures.
const logFile = () => path.join(app.getPath('userData'), 'logs', 'app.log');

function log(line) {
  const time = new Date().toISOString().slice(0, 19).replace('T', ' ');
  try {
    const file = logFile();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    // One old file is enough. It moves aside when the new one is full.
    try {
      if (fs.statSync(file).size > 1024 * 1024) {
        const old = path.join(path.dirname(file), 'app-old.log');
        fs.rmSync(old, { force: true });
        fs.renameSync(file, old);
      }
    } catch { /* no file yet */ }
    fs.appendFileSync(file, time + '  ' + line + '\n');
  } catch (err) {
    console.error('Log file failed: ' + err.message);
  }
}

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const name = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
    const file = path.join(ROOT, name);
    if (!file.startsWith(ROOT)) {
      res.writeHead(403).end();
      return;
    }
    fs.readFile(file, (err, data) => {
      if (err) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      res.end(data);
    });
  });
  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(PORT, '127.0.0.1', () => {
      origin = 'http://127.0.0.1:' + PORT;
      resolve();
    });
  });
}

function createStudio() {
  studioWin = new BrowserWindow({
    width: 1360,
    height: 900,
    minWidth: 900,
    minHeight: 640,
    backgroundColor: '#0e0a1a',
    title: 'PNG Tuber Animator',
    icon: path.join(ROOT, 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
      // Keep the page running when the window is behind another window. Without
      // this, Windows slows the page down and the avatar stops moving.
      backgroundThrottling: false,
    },
  });
  studioWin.loadURL(origin + '/index.html');
  // The slider starts at the size the shell uses, not at the HTML default.
  studioWin.webContents.on('did-finish-load', () => {
    sendToStudio('avatar-size', avatarSize.w > 0
      ? avatarSize
      : { w: DEFAULT_AVATAR_SIZE, h: DEFAULT_AVATAR_SIZE });
  });
  studioWin.on('closed', () => { studioWin = null; });
  // Closing the window hides it. The avatar keeps running and the tray icon stays.
  studioWin.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    studioWin.hide();
    log('Studio window hidden. The app is still in the tray.');
  });
  studioWin.webContents.on('render-process-gone', (_event, details) => log('Studio page stopped: ' + details.reason + '.'));
  log('Studio window opened.');
}

// Where each avatar window sat last time, if that place still exists.
const boundsFile = (n) => path.join(app.getPath('userData'), n === 1 ? 'avatar-window.json' : 'avatar-window-' + n + '.json');

function readBounds(n) {
  try {
    const data = JSON.parse(fs.readFileSync(boundsFile(n), 'utf8'));
    if (!data || !['x', 'y', 'width', 'height'].every((key) => Number.isFinite(data[key]))) return null;
    const onScreen = screen.getAllDisplays().some((display) => {
      const a = display.workArea;
      return data.x + data.width > a.x + 40 && data.x < a.x + a.width - 40
        && data.y + data.height > a.y + 40 && data.y < a.y + a.height - 40;
    });
    return onScreen ? data : null;
  } catch {
    return null;
  }
}

function saveBounds(win, n) {
  if (!win || win.isDestroyed()) return;
  try {
    fs.writeFileSync(boundsFile(n), JSON.stringify(win.getBounds()));
  } catch (err) {
    console.error(err);
  }
}

// The size the studio slider asks for. It is kept apart from the place of each
// window, so every voice window opens at the same size.
const sizeFile = () => path.join(app.getPath('userData'), 'avatar-size.json');

function clampSize(value) {
  return Math.min(1200, Math.max(120, Math.round(Number(value) || 0)));
}

function readAvatarSize() {
  try {
    const data = JSON.parse(fs.readFileSync(sizeFile(), 'utf8'));
    const w = Math.round(Number(data && data.w));
    const h = Math.round(Number(data && data.h));
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return { w: 0, h: 0 };
    return { w: clampSize(w), h: clampSize(h) };
  } catch {
    return { w: 0, h: 0 };
  }
}

function saveAvatarSize() {
  try {
    fs.writeFileSync(sizeFile(), JSON.stringify(avatarSize));
  } catch (err) {
    console.error(err);
  }
}

// A resize by hand is a size choice too: keep it and move the studio slider.
function noteSize(win) {
  if (!win || win.isDestroyed()) return;
  const bounds = win.getBounds();
  const w = clampSize(bounds.width);
  const h = clampSize(bounds.height);
  if (w === avatarSize.w && h === avatarSize.h) return;
  avatarSize = { w, h };
  saveAvatarSize();
  sendToStudio('avatar-size', avatarSize);
}

// The avatar window of one voice, or null when it is closed.
function avatarWindow(n) {
  const win = avatarWins.get(n);
  return win && !win.isDestroyed() ? win : null;
}

// The title of an avatar window. It starts with the plain name, so OBS and the
// guide still find it, and ends with the name of its model.
function avatarTitle(n, name) {
  const base = n === 1 ? 'PNGTuber avatar' : 'PNGTuber avatar ' + n;
  const clean = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  return clean ? base + ' - ' + clean : base;
}

// n is the voice number. Each voice keeps its own window, size and place.
function createAvatarWindow(n) {
  const open = avatarWindow(n);
  if (open) {
    if (!open.isVisible()) open.show();
    return open;
  }
  const area = screen.getPrimaryDisplay().workAreaSize;
  // A size picked in the studio wins, then the size this window had last time,
  // then the small default size.
  const saved = readBounds(n);
  const size = avatarSize.w > 0 ? avatarSize
    : (saved
      ? { w: clampSize(saved.width), h: clampSize(saved.height) }
      : { w: DEFAULT_AVATAR_SIZE, h: DEFAULT_AVATAR_SIZE });
  const win = new BrowserWindow({
    width: size.w,
    height: size.h,
    x: saved ? saved.x : Math.max(0, area.width - size.w - 40 - (n - 1) * (size.w + 20)),
    y: saved ? saved.y : Math.max(0, area.height - size.h - 40),
    minWidth: 120,
    minHeight: 120,
    frame: false,
    transparent: true,
    resizable: true,
    hasShadow: false,
    skipTaskbar: true,
    alwaysOnTop: onTopPref,
    title: avatarTitle(n, ''),
    icon: path.join(ROOT, 'icon.png'),
    webPreferences: {
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
      // The avatar window runs behind the game for a long time. Without this,
      // Windows slows the page down and the avatar freezes on screen.
      backgroundThrottling: false,
    },
  });
  // Put the window in the list at once, so a second ask in the same moment finds
  // it and does not open a second window for the same voice.
  avatarWins.set(n, win);
  // The page title is "PNG Tuber Animator" too. Keep this title, so OBS can pick
  // the avatar window by name.
  win.on('page-title-updated', (event) => event.preventDefault());
  if (onTopPref) win.setAlwaysOnTop(true, 'screen-saver');
  // An extra window carries its voice number, so it uses that cable, its own
  // bands and its own model.
  win.loadURL(origin + '/index.html?overlay=1' + (n > 1 ? '&voice=' + n : ''));
  // A window that opens in the middle of a sentence must hear about it.
  win.webContents.on('did-finish-load', () => {
    const slot = linkSlots.get(n);
    if (slot) win.webContents.send('link-slot', n, slot.owned, slot.speaking);
  });
  win.on('closed', () => {
    avatarWins.delete(n);
    buildTrayMenu();
    // A sender for a window that is gone must stop.
    applySpout();
  });
  win.webContents.on('render-process-gone', (_event, details) => log('Avatar page ' + n + ' stopped: ' + details.reason + '.'));
  log('Avatar window ' + n + ' opened.');

  // Remember where the window sits and how big it is.
  let boundsTimer = null;
  const queueBounds = () => {
    clearTimeout(boundsTimer);
    boundsTimer = setTimeout(() => {
      saveBounds(win, n);
      noteSize(win);
    }, 400);
  };
  win.on('moved', queueBounds);
  win.on('resize', queueBounds);
  win.on('resized', queueBounds);
  win.on('close', () => {
    clearTimeout(boundsTimer);
    saveBounds(win, n);
    noteSize(win);
  });

  applySpout();

  if (n > 1) {
    // A fresh page opens its input, so the switch starts open.
    micMuted[n] = false;
    sendToStudio('mic-state', n, false);
  }
  buildTrayMenu();
  return win;
}

/* ---------- avatar window controls ---------- */

// The studio can let the avatars sit behind other windows, so a fullscreen game
// covers them. OBS still captures the windows.
// The studio slider sets one size for every avatar window, now and later.
ipcMain.on('avatar-size', (_event, px) => {
  const size = clampSize(px);
  avatarSize = { w: size, h: size };
  saveAvatarSize();
  avatarWins.forEach((win, n) => {
    if (!win || win.isDestroyed()) return;
    const bounds = win.getBounds();
    win.setBounds({ width: size, height: size, x: bounds.x, y: bounds.y });
    saveBounds(win, n);
  });
  sendToStudio('avatar-size', avatarSize);
  log('Avatar window size ' + size + ' x ' + size + ' pixels.');
});

ipcMain.on('avatar-on-top', (_event, on) => {
  onTopPref = !!on;
  avatarWins.forEach((win) => {
    if (win && !win.isDestroyed()) win.setAlwaysOnTop(onTopPref, 'screen-saver');
  });
});

// Bring the avatars back when they are hidden behind another window.
ipcMain.on('avatar-show', () => {
  const first = avatarWindow(1);
  if (first) {
    first.show();
    first.focus();
    [studioWin, first].forEach((win) => {
      if (win && !win.isDestroyed()) win.webContents.send('avatar-visible', true);
    });
  }
  EXTRA_VOICES.forEach((n) => {
    if (!voiceOn[n]) return;
    const win = avatarWindow(n);
    if (win) win.show();
  });
});

// The studio reads the Discord Link and sends each slot here, so an avatar
// window knows when its person talks. The Link is a separate program: when it is
// not running, no message arrives and nothing changes.
const linkSlots = new Map();
ipcMain.on('link-slot', (_event, voice, owned, speaking) => {
  const n = Number(voice);
  if (!EXTRA_VOICES.includes(n)) return;
  linkSlots.set(n, { owned: !!owned, speaking: !!speaking });
  const win = avatarWindow(n);
  if (win) win.webContents.send('link-slot', n, !!owned, !!speaking);
});

// The avatar page sends its voice and the name of its model, so the window title
// says which avatar it holds and OBS shows a clear line for each one.
ipcMain.on('avatar-name', (_event, voice, name) => {
  const n = Number(voice) || 1;
  const win = avatarWindow(n);
  if (win) win.setTitle(avatarTitle(n, name));
});

// The studio switch opens and closes one extra avatar window.
function setVoice(n, on) {
  if (!EXTRA_VOICES.includes(n)) return;
  if (on === voiceOn[n]) {
    // The page can ask again after a reload, so make sure the window is there.
    if (on) createAvatarWindow(n);
    return;
  }
  voiceOn[n] = on;
  if (on) {
    createAvatarWindow(n);
  } else {
    const win = avatarWindow(n);
    if (win) win.destroy();
    micMuted[n] = false;
  }
  log('Voice ' + n + (on ? ' on: its avatar window opens.' : ' off: its avatar window closes.'));
  buildTrayMenu();
}

ipcMain.on('voice-on', (_event, n, on) => setVoice(Number(n), !!on));
// A new input pick needs a fresh start, so that avatar page loads again.
ipcMain.on('voice-reload', (_event, n) => {
  const win = avatarWindow(Number(n));
  if (win) win.webContents.reload();
});
// A test button in the studio asks one avatar to show a level picture.
ipcMain.on('test-level', (_event, n, levelId) => {
  const win = avatarWindow(Number(n));
  if (win) win.webContents.send('test-level', String(levelId));
});
// An extra avatar tells the studio its own level, so the studio can draw a
// meter for that voice. The studio never opens that input a second time.
ipcMain.on('voice-level', (_event, voice, level, status) => {
  const n = Number(voice) || 0;
  // Voice 1 comes from the studio and drives avatar 1. The extra voices come
  // from their own avatar window and drive the studio meters.
  if (n === 1) {
    const win = avatarWindow(1);
    if (win) win.webContents.send('voice-level', 1, Number(level) || 0, String(status || 'live'));
    return;
  }
  sendToStudio('voice-level', n, Number(level) || 0, String(status || 'live'));
});

/* ---------- mic keys ---------- */

// The mic key opens and closes the mic in the studio and in avatar 1. The input
// stream stays open, so the voice comes back at once.
function toggleMic() {
  [studioWin, avatarWindow(1)].forEach((win) => {
    if (win && !win.isDestroyed()) win.webContents.send('mic-toggle');
  });
}

// Each extra voice has its own mic key, so one person can go quiet alone.
function toggleMicrophone(n) {
  const win = avatarWindow(n);
  if (!win) {
    log('Mic ' + n + ' key pressed, but avatar ' + n + ' is closed.');
    sendToStudio('mic-state', n, false, 'Avatar ' + n + ' is closed. Tick the voice ' + n + ' switch first.');
    return;
  }
  micMuted[n] = !micMuted[n];
  win.webContents.send('mic-toggle');
  log('Mic ' + n + (micMuted[n] ? ' closed.' : ' opened.'));
  sendToStudio('mic-state', n, micMuted[n]);
  buildTrayMenu();
}

function sendToStudio(channel, ...args) {
  if (studioWin && !studioWin.isDestroyed()) studioWin.webContents.send(channel, ...args);
}

/* ---------- tray icon ---------- */

function showStudio() {
  if (!studioWin || studioWin.isDestroyed()) createStudio();
  else {
    studioWin.show();
    studioWin.focus();
  }
}

function buildTrayMenu() {
  if (!tray) return;
  const first = avatarWindow(1);
  const avatarShown = !!(first && first.isVisible());
  const avatarKey = hotkeyLabel(hotkeys.avatar);
  const micKey = hotkeyLabel(hotkeys.mic);
  const items = [
    { label: 'Open Studio', click: showStudio },
    { label: (avatarShown ? 'Hide avatar' : 'Show avatar') + (avatarKey ? ' (' + avatarKey + ')' : ''), click: () => toggleAvatarVisibleFor(1) },
    { label: 'Open or close the mic' + (micKey ? ' (' + micKey + ')' : ''), click: toggleMic },
  ];
  EXTRA_VOICES.forEach((n) => {
    const win = avatarWindow(n);
    if (!voiceOn[n] && !win) return;
    const key = hotkeyLabel(hotkeys['mic' + n]);
    const showKey = hotkeyLabel(hotkeys['avatar' + n]);
    items.push({
      label: (micMuted[n] ? 'Open mic ' + n : 'Close mic ' + n) + (key ? ' (' + key + ')' : ''),
      click: () => toggleMicrophone(n),
    });
    const shown = !!(win && win.isVisible());
    items.push({
      label: (shown ? 'Hide avatar ' + n : 'Show avatar ' + n) + (showKey ? ' (' + showKey + ')' : ''),
      click: () => toggleAvatarVisibleFor(n),
    });
  });
  items.push({ type: 'separator' });
  items.push({ label: 'Quit PNG Tuber Animator', click: () => app.quit() });
  tray.setContextMenu(Menu.buildFromTemplate(items));
}

function createTray() {
  const image = nativeImage.createFromPath(path.join(ROOT, 'icon.ico'));
  tray = new Tray(image.isEmpty() ? path.join(ROOT, 'icon.png') : image);
  tray.setToolTip('PNG Tuber Animator');
  tray.on('click', showStudio);
  tray.on('double-click', showStudio);
  buildTrayMenu();
  log('Tray icon ready.');
}

/* ---------- avatar keys ---------- */

// A show key hides or shows one avatar window. The avatar page stops its
// animation while its window is hidden, and starts again when it shows.
function toggleAvatarVisibleFor(n) {
  const win = avatarWindow(n);
  if (!win) {
    if (n > 1 && !voiceOn[n]) return;
    createAvatarWindow(n);
    return;
  }
  const hide = win.isVisible();
  if (hide) win.hide();
  else win.show();
  log('Avatar ' + n + (hide ? ' hidden.' : ' shown.'));
  buildTrayMenu();
  win.webContents.send('avatar-visible', !hide);
  if (n === 1) sendToStudio('avatar-visible', !hide);
}

/* ---------- version ---------- */

ipcMain.on('app-version', (event) => { event.returnValue = app.getVersion(); });

/* ---------- log and OBS setup ---------- */

ipcMain.on('log', (_event, text) => log('Page: ' + String(text).slice(0, 300)));

ipcMain.on('open-logs', () => {
  const dir = path.dirname(logFile());
  fs.mkdirSync(dir, { recursive: true });
  shell.openPath(dir);
});

// One click puts the log where a person can find it: the Desktop, as one text
// file. A tester drags that file into the GitHub report. The newest log and the
// one old log go in together, with the version and the Windows build on top.
ipcMain.handle('save-log', () => {
  const now = new Date();
  const two = (n) => String(n).padStart(2, '0');
  const stamp = now.getFullYear() + '-' + two(now.getMonth() + 1) + '-' + two(now.getDate())
    + '-' + two(now.getHours()) + two(now.getMinutes());
  const name = 'PNGTuberAnimator-log-' + stamp + '.txt';
  const nl = os.EOL;
  const head = 'PNG Tuber Animator ' + app.getVersion() + ' log. Windows ' + os.release()
    + '. Saved ' + now.toISOString().slice(0, 19).replace('T', ' ') + '.' + nl + nl;
  const parts = ['app.log', 'app-old.log'].map((file) => {
    try {
      return '===== ' + file + ' =====' + nl + fs.readFileSync(path.join(path.dirname(logFile()), file), 'utf8') + nl;
    } catch {
      return '';
    }
  });
  try {
    const file = path.join(app.getPath('desktop'), name);
    fs.writeFileSync(file, head + parts.join(''));
    log('Log saved to ' + file + '.');
    return { ok: true, file };
  } catch (err) {
    const message = err && err.message ? err.message : String(err);
    log('Log was not saved: ' + message + '.');
    return { ok: false, error: message };
  }
});

/* ---------- backups ---------- */

// A backup holds the setup and every picture in one file. It sits in the app data
// folder, so an app update or a reinstall keeps it.
const backupDir = () => path.join(app.getPath('userData'), 'backups');

function backupStamp(date) {
  const two = (n) => String(n).padStart(2, '0');
  return date.getFullYear() + '-' + two(date.getMonth() + 1) + '-' + two(date.getDate())
    + '-' + two(date.getHours()) + two(date.getMinutes()) + two(date.getSeconds());
}

function listBackups() {
  const dir = backupDir();
  try {
    return fs.readdirSync(dir)
      .filter((name) => name.startsWith('backup-') && name.endsWith('.json'))
      .map((name) => {
        const stat = fs.statSync(path.join(dir, name));
        return { name, size: stat.size, time: stat.mtimeMs };
      })
      .sort((a, b) => b.time - a.time);
  } catch {
    return [];
  }
}

// Keep the eight newest files, so the folder cannot grow without end.
function pruneBackups() {
  listBackups().slice(8).forEach((file) => {
    try { fs.rmSync(path.join(backupDir(), file.name), { force: true }); } catch { /* already gone */ }
  });
}

function writeBackup(json) {
  const text = String(json || '');
  if (text.length < 50) return { ok: false, error: 'The setup was empty.' };
  fs.mkdirSync(backupDir(), { recursive: true });
  const name = 'backup-' + backupStamp(new Date()) + '.json';
  fs.writeFileSync(path.join(backupDir(), name), text);
  pruneBackups();
  log('Backup saved: ' + name + ' (' + Math.round(text.length / 1024) + ' KB).');
  return { ok: true, name, size: text.length };
}

ipcMain.handle('backup-save', (_event, json) => {
  try {
    return writeBackup(json);
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// One automatic backup each day: the first save of the day writes it.
const dayOf = (name) => name.slice(0, 17); // backup-2026-12-13
ipcMain.handle('backup-auto', (_event, json) => {
  const today = 'backup-' + backupStamp(new Date());
  if (listBackups().some((file) => dayOf(file.name) === dayOf(today))) return { ok: true, saved: false };
  try {
    return { ...writeBackup(json), saved: true };
  } catch (err) {
    return { ok: false, saved: false, error: err.message };
  }
});

ipcMain.handle('backup-list', () => listBackups());

ipcMain.handle('backup-read', (_event, name) => {
  const safe = path.basename(String(name || ''));
  if (!safe.startsWith('backup-')) return { ok: false, error: 'That is not a backup file.' };
  try {
    return { ok: true, text: fs.readFileSync(path.join(backupDir(), safe), 'utf8') };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// The app offers one link: the free Spout2 plugin setup file. A page cannot
// send any address it likes to this process.
const PLUGIN_LINK = 'https://github.com/Off-World-Live/obs-spout2-plugin/releases/download/1.15.0/OBS_Spout2_Plugin_Install_v1.15.0.exe';
const ISSUES_LINK = 'https://github.com/GrymmestGaming/PNG-Tuber-Studio/issues/new/choose';
const ALLOWED_LINKS = [PLUGIN_LINK, ISSUES_LINK];

ipcMain.on('open-link', (_event, url) => {
  if (!ALLOWED_LINKS.includes(String(url))) {
    log('Link refused: ' + String(url).slice(0, 120));
    return;
  }
  shell.openExternal(String(url));
});

// The guide sits next to the app: in the project folder, or beside the .exe.
const APP_DIR = app.isPackaged ? path.dirname(process.execPath) : ROOT;

ipcMain.on('readme-open', (event) => {
  const file = path.join(APP_DIR, 'READ-ME-FIRST.txt');
  if (!fs.existsSync(file)) {
    log('Guide not found: ' + file);
    event.sender.send('readme-missing');
    return;
  }
  shell.openPath(file).then((error) => {
    if (error) {
      log('Guide did not open: ' + error);
      event.sender.send('readme-missing');
    }
  });
});

ipcMain.on('open-backups', () => {
  const dir = backupDir();
  fs.mkdirSync(dir, { recursive: true });
  shell.openPath(dir);
});

/* ---------- update check ---------- */

// GitHub holds the newest version number. The check needs a public repo; while
// the repo is private, GitHub answers 404 and the app says nothing.
const RELEASES_API = 'https://api.github.com/repos/GrymmestGaming/PNG-Tuber-Studio/releases/latest';
const RELEASES_PAGE = 'https://github.com/GrymmestGaming/PNG-Tuber-Studio/releases/latest';
const UPDATE_EVERY = 6 * 60 * 60 * 1000;
let updateInfo = { available: false, latest: '', current: app.getVersion() };

function versionParts(text) {
  return String(text || '').replace(/^v/i, '').split(/[.-]/).map((n) => parseInt(n, 10) || 0);
}

function isNewerVersion(latest, current) {
  const a = versionParts(latest);
  const b = versionParts(current);
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const one = a[i] || 0;
    const two = b[i] || 0;
    if (one !== two) return one > two;
  }
  return false;
}

async function checkForUpdate() {
  try {
    const res = await fetch(RELEASES_API, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'PNG-Tuber-Studio' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      log('Update check: GitHub answered ' + res.status + '. The check needs a public repo.');
      return;
    }
    const data = await res.json();
    const latest = String((data && data.tag_name) || '').replace(/^v/i, '');
    if (!latest) return;
    updateInfo = {
      available: isNewerVersion(latest, app.getVersion()),
      latest,
      current: app.getVersion(),
    };
    log('Update check: newest ' + latest + ', this app ' + app.getVersion()
      + (updateInfo.available ? ', a newer version is ready.' : ', up to date.'));
    sendToStudio('update-status', updateInfo);
  } catch (err) {
    log('Update check skipped: ' + (err && err.message ? err.message : err));
  }
}

ipcMain.on('update-ask', () => sendToStudio('update-status', updateInfo));
ipcMain.on('update-open', () => shell.openExternal(RELEASES_PAGE));

/* ---------- spout2 output ---------- */

// OBS takes each avatar with a Spout2 source, so no window is captured. One
// sender for each avatar window that is open.
const SPOUT_DEFAULT_FPS = 25;
let spoutAddon = null;
let spoutError = '';
let spoutConfig = { on: false, fps: SPOUT_DEFAULT_FPS, names: {} };
// voice -> { name, frames, busy, timer }
const spoutSenders = new Map();
let spoutStatusTimer = null;

function loadSpoutSender() {
  if (spoutAddon) return spoutAddon;
  try {
    spoutAddon = require(path.join(ROOT, 'native', 'spout', 'spout_sender.node'));
    spoutError = '';
  } catch (err) {
    spoutAddon = null;
    spoutError = 'The Spout part did not load: ' + (err && err.message ? err.message : err);
    log('Spout: ' + spoutError);
  }
  return spoutAddon;
}

// The name OBS shows. An empty box keeps the plain name.
function spoutName(voice) {
  const raw = spoutConfig.names && spoutConfig.names[voice];
  const name = String(raw || '').trim().slice(0, 120);
  return name || 'PNGTuber avatar ' + voice;
}

function spoutStatus() {
  let found = [];
  try {
    if (spoutAddon) found = spoutAddon.senders();
  } catch { /* Spout is not answering */ }
  const voices = [];
  spoutSenders.forEach((sender, voice) => {
    voices.push({ voice, name: sender.name, frames: sender.frames });
  });
  return {
    on: !!spoutConfig.on,
    fps: spoutConfig.fps,
    ok: !!(spoutConfig.on && spoutAddon && !spoutError),
    error: spoutError,
    found,
    voices,
  };
}

function sendSpoutStatus() {
  sendToStudio('spout-status', spoutStatus());
}

async function spoutFrame(voice) {
  const sender = spoutSenders.get(voice);
  if (!sender || sender.busy || !spoutAddon) return;
  const win = avatarWindow(voice);
  if (!win) return;
  sender.busy = true;
  try {
    const image = await win.webContents.capturePage();
    const size = image.getSize();
    if (size.width > 0 && size.height > 0
      && spoutAddon.send(sender.name, image.toBitmap(), size.width, size.height)) {
      sender.frames += 1;
    }
  } catch (err) {
    spoutError = 'The picture did not go to Spout: ' + (err && err.message ? err.message : err);
    log('Spout: ' + spoutError);
  } finally {
    sender.busy = false;
  }
}

function stopSpoutVoice(voice) {
  const sender = spoutSenders.get(voice);
  if (!sender) return;
  clearInterval(sender.timer);
  try {
    if (spoutAddon) spoutAddon.stop(sender.name);
  } catch { /* already stopped */ }
  spoutSenders.delete(voice);
  log('Spout: ' + sender.name + ' stopped.');
}

function startSpoutVoice(voice) {
  const name = spoutName(voice);
  const fps = Math.min(30, Math.max(5, Math.round(Number(spoutConfig.fps) || SPOUT_DEFAULT_FPS)));
  const current = spoutSenders.get(voice);
  // A new name or a new frame rate starts that sender again.
  if (current && current.name === name && current.fps === fps) return;
  if (current) stopSpoutVoice(voice);
  const addon = loadSpoutSender();
  if (!addon) return;
  if (!addon.start(name, 512, 512)) {
    spoutError = 'Spout2 did not start for ' + name + '. Four senders is the limit.';
    log('Spout: ' + spoutError);
    sendSpoutStatus();
    return;
  }
  const sender = { name, fps, frames: 0, busy: false, timer: null };
  sender.timer = setInterval(() => spoutFrame(voice), Math.round(1000 / fps));
  spoutSenders.set(voice, sender);
  log('Spout: ' + name + ' started, ' + fps + ' frames a second.');
}

// One sender for each open avatar. A sender that is no longer wanted stops.
function applySpout() {
  ALL_VOICES.forEach((voice) => {
    const wanted = spoutConfig.on && !!avatarWindow(voice);
    if (wanted) startSpoutVoice(voice);
    else if (spoutSenders.has(voice)) stopSpoutVoice(voice);
  });
  clearInterval(spoutStatusTimer);
  spoutStatusTimer = spoutConfig.on ? setInterval(sendSpoutStatus, 2000) : null;
  sendSpoutStatus();
}

function setSpoutConfig(raw) {
  const config = raw && typeof raw === 'object' ? raw : {};
  const names = {};
  ALL_VOICES.forEach((voice) => {
    names[voice] = String((config.names && config.names[voice]) || '').slice(0, 120);
  });
  spoutConfig = {
    on: !!config.on,
    fps: Math.min(30, Math.max(5, Math.round(Number(config.fps) || SPOUT_DEFAULT_FPS))),
    names,
  };
  if (spoutConfig.on) loadSpoutSender();
  applySpout();
}

ipcMain.on('spout-config', (_event, config) => setSpoutConfig(config));
ipcMain.on('spout-ask', () => sendSpoutStatus());

/* ---------- hotkeys ---------- */

// The page owns the keys. It sends the whole map on load and after each change,
// and this process registers them, because a key must also work while a game
// has the focus.
const HOTKEY_ORDER = [
  'mic', 'avatar',
  ...EXTRA_VOICES.flatMap((n) => ['mic' + n, 'avatar' + n]),
  ...[1, 2, 3, 4].flatMap((voice) => [1, 2, 3, 4, 5, 6, 7, 8]
    .map((k) => 'pose' + (POSE_LETTER[voice] || '') + k)),
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => 'model' + n),
];
const KEY_WORDS = {
  mic: 'Mic', mic2: 'Mic 2', mic3: 'Mic 3', mic4: 'Mic 4',
  avatar: 'Avatar', avatar2: 'Avatar 2', avatar3: 'Avatar 3', avatar4: 'Avatar 4',
  pose: 'Pose', model: 'Model',
  Control: 'Ctrl', numadd: 'Numpad +', numsub: 'Numpad -', nummult: 'Numpad *',
  numdiv: 'Numpad /', numdec: 'Numpad .', Space: 'Space', Return: 'Enter',
};
// Alt+M and Alt+H are the keys the app starts with. The page sends the saved
// keys a moment later.
let hotkeys = { mic: 'Alt+M', avatar: 'Alt+H' };
let heldKeys = [];

function hotkeyLabel(accel) {
  if (!accel) return '';
  return String(accel).split('+').map((part) => KEY_WORDS[part]
    || (/^num[0-9]$/.test(part) ? 'Numpad ' + part.slice(3) : part)).join(' + ');
}

function sendToAvatar(voice, channel, value) {
  const win = avatarWindow(voice);
  if (win) win.webContents.send(channel, value);
}

function runHotkey(action) {
  if (action === 'mic') { toggleMic(); return; }
  if (action === 'avatar') { toggleAvatarVisibleFor(1); return; }
  const mic = /^mic([2-4])$/.exec(action);
  if (mic) { toggleMicrophone(Number(mic[1])); return; }
  const avatar = /^avatar([2-4])$/.exec(action);
  if (avatar) { toggleAvatarVisibleFor(Number(avatar[1])); return; }
  // A pose key moves the pose of its own avatar only.
  const pose = /^pose([A-C]?)([1-8])$/.exec(action);
  if (pose) { sendToAvatar(POSE_VOICE[pose[1]], 'pose', Number(pose[2]) - 1); return; }
  const model = /^model([1-8])$/.exec(action);
  if (model) sendToAvatar(1, 'model', Number(model[1]) - 1);
}

function sendHotkeyStatus(report) {
  if (studioWin && !studioWin.isDestroyed()) studioWin.webContents.send('hotkeys-status', report);
}

// Free every old key first, so a changed key works at once. A key that Windows
// or another app already holds comes back in the report, so the page can warn.
function setHotkeys(map) {
  heldKeys.forEach((accel) => {
    try { globalShortcut.unregister(accel); } catch { /* already free */ }
  });
  heldKeys = [];
  hotkeys = {};
  const report = [];
  const used = new Set();
  HOTKEY_ORDER.forEach((action) => {
    const accel = String((map && map[action]) || '').trim();
    hotkeys[action] = accel;
    if (!accel) return;
    if (used.has(accel.toLowerCase())) {
      report.push({ action, key: accel, ok: false, reason: 'That key is also on another action.' });
      return;
    }
    let ok = false;
    try {
      ok = globalShortcut.register(accel, () => runHotkey(action));
    } catch {
      ok = false;
    }
    if (ok) {
      used.add(accel.toLowerCase());
      heldKeys.push(accel);
      report.push({ action, key: accel, ok: true });
    } else {
      log('Hotkey ' + accel + ' for ' + action + ' is held by Windows or another app.');
      report.push({ action, key: accel, ok: false, reason: 'Windows or another app holds this key. Try another key.' });
    }
  });
  log('Hotkeys: ' + (heldKeys.length ? heldKeys.join(', ') : 'none') + '.');
  buildTrayMenu();
  sendHotkeyStatus(report);
}

ipcMain.on('hotkeys', (_event, map) => {
  if (!map || typeof map !== 'object') return;
  setHotkeys(map);
});

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// A window that another window covers must keep drawing at full speed, or the
// avatar stops moving after a while.
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');

if (gotLock) app.whenReady().then(async () => {
  log('PNG Tuber Animator ' + app.getVersion() + ' started. Windows ' + os.release() + '.');
  // The app does not start with Windows. Remove a setting that an older
  // version may have left in Windows.
  try {
    app.setLoginItemSettings({ openAtLogin: false, path: process.execPath });
  } catch { /* nothing to clear */ }
  // The avatar windows ask for their input; grant it without a prompt.
  const allowMedia = (_wc, permission) => permission === 'media';
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => callback(allowMedia(_wc, permission)));
  session.defaultSession.setPermissionCheckHandler(allowMedia);

  await startServer();
  log('Server on ' + origin + '.');
  avatarSize = readAvatarSize();
  createStudio();
  createAvatarWindow(1);
  // With no size choice yet, the first window shows the size it had last time.
  // Every other voice uses that size, and the studio slider starts there.
  if (!avatarSize.w) noteSize(avatarWindow(1));
  createTray();
  setTimeout(checkForUpdate, 8000);
  setInterval(checkForUpdate, UPDATE_EVERY);
  // The page sends the saved keys a moment later. These work from the start.
  setHotkeys({ mic: 'Alt+M', mic2: 'Alt+N', avatar: 'Alt+H', avatar2: 'Alt+J' });
});

// A second start (double-click the icon again) brings the windows back, instead
// of doing nothing while the app sits in the tray.
app.on('second-instance', () => {
  showStudio();
  const first = avatarWindow(1);
  if (first && !first.isVisible()) first.show();
  log('Second start: windows brought back.');
});

// The studio window hides instead of closing, so the app lives on in the tray.
app.on('window-all-closed', () => { /* keep running */ });
app.on('before-quit', () => { quitting = true; });
app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  try {
    if (spoutAddon) spoutAddon.stop();
  } catch { /* already stopped */ }
  if (tray) tray.destroy();
});
