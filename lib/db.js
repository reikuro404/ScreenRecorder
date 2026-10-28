/**
 * ScreenStudio Pro - IndexedDB Storage Engine for Recordings
 * Provides persistent, zero-overhead storage for video recordings with full Blob support.
 */

const DB_NAME = 'ScreenStudioDB';
const DB_VERSION = 1;
const STORE_NAME = 'recordings';

export function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt', { unique: false });
        store.createIndex('title', 'title', { unique: false });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveRecording(record) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    
    // Default metadata
    const item = {
      id: record.id || `rec_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      title: record.title || `Recording ${new Date().toLocaleString()}`,
      duration: record.duration || 0,
      size: record.blob ? record.blob.size : (record.size || 0),
      mimeType: record.mimeType || 'video/webm',
      blob: record.blob,
      thumbnail: record.thumbnail || null,
      width: record.width || 1920,
      height: record.height || 1080,
      fps: record.fps || 30,
      mode: record.mode || 'both',
      createdAt: record.createdAt || Date.now()
    };

    const req = store.put(item);
    req.onsuccess = () => resolve(item);
    req.onerror = () => reject(req.error);
  });
}

export async function getAllRecordings() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const index = store.index('createdAt');
    const req = index.openCursor(null, 'prev'); // newest first
    const results = [];

    req.onsuccess = (e) => {
      const cursor = e.target.result;
      if (cursor) {
        // Return shallow representation or full object
        results.push(cursor.value);
        cursor.continue();
      } else {
        resolve(results);
      }
    };
    req.onerror = () => reject(req.error);
  });
}

export async function getRecording(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(id);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

export async function deleteRecording(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.delete(id);
    req.onsuccess = () => resolve(true);
    req.onerror = () => reject(req.error);
  });
}

export async function updateRecordingTitle(id, newTitle) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const getReq = store.get(id);

    getReq.onsuccess = () => {
      const item = getReq.result;
      if (!item) return reject(new Error('Recording not found'));
      item.title = newTitle;
      const putReq = store.put(item);
      putReq.onsuccess = () => resolve(item);
      putReq.onerror = () => reject(putReq.error);
    };
    getReq.onerror = () => reject(getReq.error);
  });
}
