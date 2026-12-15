// The picture store and the reading of picture files. Nothing here knows the
// live setup: every function takes the value it works on and returns a result.

/* ---------- picture store ---------- */

// Pictures are big. They live in IndexedDB, which has room for many megabytes.
// The small setup in localStorage keeps only a short id for each picture.
export const PIC_PREFIX = 'pic:';
// A frame whose picture did not come back from the store keeps this mark, so
// its box can say "Picture missing" instead of going quiet.
export const PIC_MISSING = 'pic-missing:';
export const isMissingPic = (value) => typeof value === 'string' && value.startsWith(PIC_MISSING);
let picDbPromise = null;

export function picDb() {
  if (!picDbPromise) {
    picDbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open('pngtuber-studio-pictures', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('pictures');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('The picture store did not open.'));
    });
  }
  return picDbPromise;
}

export function picTx(mode, run) {
  return picDb().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction('pictures', mode);
    const store = tx.objectStore('pictures');
    const out = run(store);
    tx.oncomplete = () => resolve(out);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}

export function picPut(entries) {
  if (!entries.length) return Promise.resolve();
  return picTx('readwrite', (store) => { entries.forEach(([id, data]) => store.put(data, id)); });
}

export function picGet(ids) {
  if (!ids.length) return Promise.resolve({});
  return picTx('readonly', (store) => {
    const found = {};
    ids.forEach((id) => {
      const req = store.get(id);
      req.onsuccess = () => { if (typeof req.result === 'string') found[id] = req.result; };
    });
    return found;
  });
}

export function picClear() {
  return picTx('readwrite', (store) => { store.clear(); });
}

// Remove pictures that the setup no longer uses.
export function picPrune(keep) {
  return picTx('readwrite', (store) => {
    const req = store.getAllKeys();
    req.onsuccess = () => {
      req.result.forEach((key) => { if (!keep.has(key)) store.delete(key); });
    };
  });
}

// One id for the same picture, so two copies are saved once.
export function picId(data) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < data.length; i++) {
    hash ^= data.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36) + '-' + data.length.toString(36);
}

// Every picture id a saved setup still asks for, including a picture that did
// not load. That keeps the store from pruning a picture that is only unread.
export function picIdsIn(lean) {
  const ids = [];
  const note = (value) => {
    if (typeof value !== 'string') return;
    if (value.startsWith(PIC_PREFIX)) ids.push(value.slice(PIC_PREFIX.length));
    else if (isMissingPic(value)) ids.push(value.slice(PIC_MISSING.length));
  };
  (lean.models || []).forEach((model) => {
    if (model.background) note(model.background.image);
    (model.poses || []).forEach((pose) => Object.values(pose.frames || {}).forEach(note));
  });
  return ids;
}

// Take the pictures out of a copy of the setup and swap in their ids.
export function picturesOut(source) {
  const pictures = [];
  const seen = new Set();
  const take = (value) => {
    if (typeof value !== 'string' || !value.startsWith('data:')) return value;
    const id = picId(value);
    if (!seen.has(id)) {
      seen.add(id);
      pictures.push([id, value]);
    }
    return PIC_PREFIX + id;
  };
  const copy = JSON.parse(JSON.stringify(source));
  (copy.models || []).forEach((model) => {
    if (model.background) model.background.image = take(model.background.image);
    (model.poses || []).forEach((pose) => {
      Object.keys(pose.frames || {}).forEach((key) => { pose.frames[key] = take(pose.frames[key]); });
    });
  });
  return { lean: copy, pictures };
}

// Put the pictures back into a saved setup.
export async function picturesBack(lean) {
  const ids = new Set();
  const note = (value) => {
    if (typeof value === 'string' && value.startsWith(PIC_PREFIX)) ids.add(value.slice(PIC_PREFIX.length));
  };
  (lean.models || []).forEach((model) => {
    if (model.background) note(model.background.image);
    (model.poses || []).forEach((pose) => Object.values(pose.frames || {}).forEach(note));
  });
  if (!ids.size) return lean;
  const found = await picGet([...ids]);
  const put = (value) => {
    if (typeof value !== 'string' || !value.startsWith(PIC_PREFIX)) return value;
    const id = value.slice(PIC_PREFIX.length);
    // Keep the frame and mark it, so the box can say the picture is missing.
    return found[id] || (PIC_MISSING + id);
  };
  const filled = JSON.parse(JSON.stringify(lean));
  (filled.models || []).forEach((model) => {
    if (model.background) model.background.image = put(model.background.image);
    (model.poses || []).forEach((pose) => {
      Object.keys(pose.frames || {}).forEach((key) => { pose.frames[key] = put(pose.frames[key]); });
    });
  });
  return filled;
}

/* ---------- picture files ---------- */

export function readAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('That file did not load.'));
    reader.readAsDataURL(file);
  });
}

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('That file is not a usable picture.'));
    img.src = src;
  });
}

// An animated WebP has an "ANIM" chunk near the start of the file.
export async function isAnimatedWebp(file) {
  if (file.type !== 'image/webp') return false;
  const head = new Uint8Array(await file.slice(0, 512).arrayBuffer());
  for (let i = 0; i + 4 <= head.length; i++) {
    if (head[i] === 0x41 && head[i + 1] === 0x4e && head[i + 2] === 0x49 && head[i + 3] === 0x4d) return true;
  }
  return false;
}

export async function fileToDataUrl(file, maxSide = 1400, sizeLimitMb = 20) {
  if (!file.type.startsWith('image/')) throw new Error('Use a PNG, WebP, JPEG or GIF file.');
  if (file.size > sizeLimitMb * 1024 * 1024) throw new Error('That file is too big. Keep it below ' + sizeLimitMb + ' MB.');
  const dataUrl = await readAsDataURL(file);

  // Animated GIF stays as it is.
  if (file.type === 'image/gif') {
    if (file.size > 8 * 1024 * 1024) throw new Error('A GIF must be below 8 MB.');
    return dataUrl;
  }

  // An animated WebP stays as it is too, so the movement is kept.
  if (await isAnimatedWebp(file)) {
    if (file.size > 8 * 1024 * 1024) throw new Error('An animated WebP must be below 8 MB.');
    return dataUrl;
  }

  const img = await loadImage(dataUrl);
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  if (scale === 1 && file.size < 400 * 1024) return dataUrl;

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/webp', 0.92);
}
