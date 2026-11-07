/**
 * ScreenStudio Pro - Settings Page Logic
 */

import { getAllRecordings, openDB } from '../lib/db.js';

document.addEventListener('DOMContentLoaded', async () => {
  await loadSettings();
  await calculateStorageUsage();

  document.getElementById('btn-save-all').addEventListener('click', saveSettings);
  document.getElementById('btn-clear-db').addEventListener('click', clearAllRecordings);
});

async function loadSettings() {
  const data = await chrome.storage.local.get('screenstudio_prefs');
  const prefs = data?.screenstudio_prefs || {};

  if (prefs.mode) document.getElementById('opt-default-mode').value = prefs.mode;
  if (prefs.resolution) document.getElementById('opt-resolution').value = prefs.resolution;
  if (prefs.fps) document.getElementById('opt-fps').value = prefs.fps;
  if (prefs.bitrate) document.getElementById('opt-bitrate').value = prefs.bitrate;
  if (prefs.countdown !== undefined) document.getElementById('opt-countdown').value = prefs.countdown;

  if (prefs.showToolbar !== undefined) document.getElementById('opt-show-toolbar').checked = prefs.showToolbar;
  if (prefs.showClickEffects !== undefined) document.getElementById('opt-click-effects').checked = prefs.showClickEffects;

  if (prefs.echoCancel !== undefined) document.getElementById('opt-echo-cancel').checked = prefs.echoCancel;
  if (prefs.noiseSuppression !== undefined) document.getElementById('opt-noise-suppression').checked = prefs.noiseSuppression;
  if (prefs.autoGain !== undefined) document.getElementById('opt-auto-gain').checked = prefs.autoGain;

  if (prefs.webcamConfig?.shape) document.getElementById('opt-webcam-shape').value = prefs.webcamConfig.shape;
  if (prefs.webcamConfig?.size) document.getElementById('opt-webcam-size').value = prefs.webcamConfig.size;
  if (prefs.webcamConfig?.mirror !== undefined) document.getElementById('opt-webcam-mirror').checked = prefs.webcamConfig.mirror;
}

async function saveSettings() {
  const prefs = {
    mode: document.getElementById('opt-default-mode').value,
    resolution: document.getElementById('opt-resolution').value,
    fps: parseInt(document.getElementById('opt-fps').value, 10),
    bitrate: parseInt(document.getElementById('opt-bitrate').value, 10),
    countdown: parseInt(document.getElementById('opt-countdown').value, 10),
    showToolbar: document.getElementById('opt-show-toolbar').checked,
    showClickEffects: document.getElementById('opt-click-effects').checked,
    echoCancel: document.getElementById('opt-echo-cancel').checked,
    noiseSuppression: document.getElementById('opt-noise-suppression').checked,
    autoGain: document.getElementById('opt-auto-gain').checked,
    webcamConfig: {
      shape: document.getElementById('opt-webcam-shape').value,
      size: document.getElementById('opt-webcam-size').value,
      mirror: document.getElementById('opt-webcam-mirror').checked
    }
  };

  await chrome.storage.local.set({ screenstudio_prefs: prefs });

  const btn = document.getElementById('btn-save-all');
  const original = btn.textContent;
  btn.textContent = 'Settings Saved ✓';
  btn.style.background = '#10b981';
  setTimeout(() => {
    btn.textContent = original;
    btn.style.background = '';
  }, 2000);
}

async function calculateStorageUsage() {
  try {
    const recordings = await getAllRecordings();
    let totalBytes = 0;
    recordings.forEach(r => totalBytes += (r.size || 0));

    const usageEl = document.getElementById('storage-usage-txt');
    if (usageEl) {
      usageEl.textContent = `${recordings.length} recordings stored (${formatBytes(totalBytes)} used)`;
    }
  } catch (err) {
    console.warn('Storage calculation error:', err);
  }
}

async function clearAllRecordings() {
  if (confirm('Are you sure you want to permanently delete ALL recordings from local storage? This cannot be undone.')) {
    const db = await openDB();
    const tx = db.transaction('recordings', 'readwrite');
    const store = tx.objectStore('recordings');
    store.clear();

    tx.oncomplete = () => {
      calculateStorageUsage();
      alert('All recordings successfully cleared.');
    };
  }
}

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}
