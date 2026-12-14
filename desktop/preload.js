const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  onPose: (callback) => ipcRenderer.on('pose', (_event, index) => callback(index)),
  onModel: (callback) => ipcRenderer.on('model', (_event, index) => callback(index)),
  onMicToggle: (callback) => ipcRenderer.on('mic-toggle', () => callback()),
  onAvatarVisible: (callback) => ipcRenderer.on('avatar-visible', (_event, visible) => callback(visible)),
  version: ipcRenderer.sendSync('app-version'),
  log: (text) => ipcRenderer.send('log', String(text)),
  openLogs: () => ipcRenderer.send('open-logs'),
  saveLog: () => ipcRenderer.invoke('save-log'),
  openReadme: () => ipcRenderer.send('readme-open'),
  openUpdates: () => ipcRenderer.send('update-open'),
  updateAsk: () => ipcRenderer.send('update-ask'),
  onUpdateStatus: (callback) => ipcRenderer.on('update-status', (_event, info) => callback(info)),
  onReadmeMissing: (callback) => ipcRenderer.on('readme-missing', () => callback()),
  setHotkeys: (keys) => ipcRenderer.send('hotkeys', keys),
  // One avatar window for each extra voice: 2, 3 and 4 are the three cables.
  setVoice: (voice, on) => ipcRenderer.send('voice-on', Number(voice), !!on),
  reloadVoice: (voice) => ipcRenderer.send('voice-reload', Number(voice)),
  testLevel: (voice, levelId) => ipcRenderer.send('test-level', Number(voice), String(levelId)),
  onMicState: (callback) => ipcRenderer.on('mic-state', (_event, voice, muted, note) => callback(Number(voice), !!muted, note)),
  // The live level of one extra voice, for the meter in its studio card.
  reportLevel: (voice, level, status) => ipcRenderer.send('voice-level', Number(voice), Number(level), String(status)),
  onVoiceLevel: (callback) => ipcRenderer.on('voice-level', (_event, voice, level, status) => callback(Number(voice), Number(level), String(status))),
  // The Discord Link slot of one voice, from the studio to that avatar window.
  sendLinkSlot: (voice, owned, speaking) => ipcRenderer.send('link-slot', Number(voice), !!owned, !!speaking),
  onLinkSlot: (callback) => ipcRenderer.on('link-slot', (_event, voice, owned, speaking) => callback(Number(voice), !!owned, !!speaking)),
  onTestLevel: (callback) => ipcRenderer.on('test-level', (_event, levelId) => callback(levelId)),
  onHotkeysStatus: (callback) => ipcRenderer.on('hotkeys-status', (_event, list) => callback(list)),
  // Backups: one file holds the setup and every picture.
  backupSave: (json) => ipcRenderer.invoke('backup-save', String(json)),
  backupAuto: (json) => ipcRenderer.invoke('backup-auto', String(json)),
  backupList: () => ipcRenderer.invoke('backup-list'),
  backupRead: (name) => ipcRenderer.invoke('backup-read', String(name)),
  openBackups: () => ipcRenderer.send('open-backups'),
  // One link only: the Spout2 plugin page. The shell checks it again.
  openLink: (url) => ipcRenderer.send('open-link', url),
  // Spout2 output for avatar 1 (PNGts only).
  setSpout: (config) => ipcRenderer.send('spout-config', config),
  spoutAsk: () => ipcRenderer.send('spout-ask'),
  onSpoutStatus: (callback) => ipcRenderer.on('spout-status', (_event, status) => callback(status)),
  setAvatarOnTop: (on) => ipcRenderer.send('avatar-on-top', !!on),
  // One size for every avatar window. The shell answers with the size it used.
  setAvatarSize: (px) => ipcRenderer.send('avatar-size', Number(px)),
  // The name of the model goes into the window title of that voice.
  setAvatarName: (voice, name) => ipcRenderer.send('avatar-name', Number(voice), String(name)),
  onAvatarSize: (callback) => ipcRenderer.on('avatar-size', (_event, size) => callback(size)),
  showAvatar: () => ipcRenderer.send('avatar-show'),
});
