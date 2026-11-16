/**
 * ScreenStudio Pro - Background Service Worker
 * Made By Reikuro404 (https://github.com/reikuro404)
 * Manages recording lifecycle, badge status, script injection, and message dispatch.
 */

let recordingState = {
  status: 'idle', // 'idle' | 'recording' | 'paused'
  startTime: null,
  elapsedSeconds: 0,
  settings: {},
  activeTabId: null,
  studioTabId: null
};

let badgeTimer = null;

// Initialize badge
chrome.action.setBadgeBackgroundColor({ color: '#ef4444' });

// Listen for messages from Popup, Studio, or Content Scripts
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const { type, payload } = message;

  switch (type) {
    case 'GET_RECORDING_STATE':
      sendResponse(recordingState);
      return true;

    case 'START_RECORDING_INIT':
      handleStartRecording(payload, sender)
        .then(res => sendResponse(res))
        .catch(err => sendResponse({ success: false, error: err.message }));
      return true;

    case 'RECORDING_STARTED':
      recordingState.status = 'recording';
      recordingState.startTime = Date.now();
      recordingState.elapsedSeconds = 0;
      recordingState.settings = payload.settings || {};
      recordingState.studioTabId = sender?.tab?.id || payload.studioTabId;
      startBadgeTimer();

      // Programmatically inject content scripts into the active tab to guarantee the toolbar appears!
      if (recordingState.activeTabId) {
        injectContentScripts(recordingState.activeTabId).then(() => {
          chrome.tabs.sendMessage(recordingState.activeTabId, {
            type: 'RECORDING_STATE_CHANGED',
            state: recordingState
          }).catch(() => {});
        });
      }

      broadcastToTabs({ type: 'RECORDING_STATE_CHANGED', state: recordingState });
      sendResponse({ success: true });
      return true;

    case 'FOCUS_RECORDED_TAB':
      if (recordingState.activeTabId) {
        chrome.tabs.update(recordingState.activeTabId, { active: true }).catch(() => {});
      }
      sendResponse({ success: true });
      return true;

    case 'RECORDING_PAUSED':
      recordingState.status = 'paused';
      chrome.action.setBadgeText({ text: 'PAUSE' });
      chrome.action.setBadgeBackgroundColor({ color: '#f59e0b' });
      broadcastToTabs({ type: 'RECORDING_STATE_CHANGED', state: recordingState });
      sendResponse({ success: true });
      return true;

    case 'RECORDING_RESUMED':
      recordingState.status = 'recording';
      chrome.action.setBadgeText({ text: 'REC' });
      chrome.action.setBadgeBackgroundColor({ color: '#ef4444' });
      broadcastToTabs({ type: 'RECORDING_STATE_CHANGED', state: recordingState });
      sendResponse({ success: true });
      return true;

    case 'RECORDING_STOPPED':
      handleStopRecording(payload);
      sendResponse({ success: true });
      return true;

    case 'TIME_UPDATE':
      recordingState.elapsedSeconds = payload.seconds || 0;
      updateBadgeTime(recordingState.elapsedSeconds);
      // Relay to content script floating toolbar
      broadcastToActiveTab({ type: 'TOOLBAR_TIME_UPDATE', payload });
      return true;

    case 'TOOLBAR_ACTION':
      if (payload.action === 'set_toolbar_visibility' && payload.data) {
        if (!recordingState.settings) recordingState.settings = {};
        recordingState.settings.showToolbar = payload.data.showToolbar;
      }
      // Relay commands from content floating toolbar to studio
      if (recordingState.studioTabId) {
        chrome.tabs.sendMessage(recordingState.studioTabId, {
          type: 'TOOLBAR_ACTION',
          action: payload.action,
          data: payload.data
        }).catch(() => {});
      }
      return true;

    case 'WEBCAM_CONFIG_CHANGED':
      broadcastToActiveTab({ type: 'UPDATE_WEBCAM_STYLE', config: payload });
      return true;

    case 'DOWNLOAD_RECORDING':
      if (chrome.downloads && chrome.downloads.download && payload?.url) {
        chrome.downloads.download({
          url: payload.url,
          filename: payload.filename || 'recording.webm',
          saveAs: true
        }, (downloadId) => {
          sendResponse({ success: !chrome.runtime.lastError, downloadId });
        });
        return true;
      }
      sendResponse({ success: false });
      return true;

    case 'OPEN_STUDIO':
      openStudioTab(payload?.recordingId);
      sendResponse({ success: true });
      return true;
  }
});

// Start Recording Orchestration
async function handleStartRecording(settings, sender) {
  // Query active tab (the page the user wants to record)
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  recordingState.activeTabId = activeTab?.id || null;

  // Pre-inject content scripts into the active page so toolbar is ready immediately
  if (recordingState.activeTabId) {
    await injectContentScripts(recordingState.activeTabId);
  }

  // Save settings in local storage
  await chrome.storage.local.set({ pendingRecordingConfig: settings });

  // Open or focus Studio Recording tab
  const studioUrl = chrome.runtime.getURL('studio/studio.html?action=record');
  const studioTab = await chrome.tabs.create({ url: studioUrl, active: true });
  recordingState.studioTabId = studioTab.id;

  return { success: true, studioTabId: studioTab.id };
}

async function injectContentScripts(tabId) {
  if (!tabId) return;
  try {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab || !tab.url || tab.url.startsWith('chrome://') || tab.url.startsWith('chrome-extension://')) {
      return;
    }

    await chrome.scripting.insertCSS({
      target: { tabId },
      files: ['content/content.css']
    }).catch(() => {});

    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content/content.js']
    }).catch(() => {});
  } catch (err) {
    console.warn('Could not inject content script:', err);
  }
}

function handleStopRecording(payload) {
  recordingState.status = 'idle';
  recordingState.startTime = null;
  recordingState.elapsedSeconds = 0;
  clearInterval(badgeTimer);
  badgeTimer = null;
  chrome.action.setBadgeText({ text: '' });

  // Clean up content scripts
  broadcastToTabs({ type: 'CLEANUP_RECORDING_WIDGETS' });

  // Focus Studio tab so the user instantly sees their recorded video in the editor
  if (recordingState.studioTabId) {
    chrome.tabs.update(recordingState.studioTabId, { active: true }).catch(() => {
      if (payload?.recordingId) openStudioTab(payload.recordingId);
    });
  } else if (payload?.recordingId) {
    openStudioTab(payload.recordingId);
  }
}

function startBadgeTimer() {
  if (badgeTimer) {
    clearInterval(badgeTimer);
    badgeTimer = null;
  }
  chrome.action.setBadgeText({ text: 'REC' });
  chrome.action.setBadgeBackgroundColor({ color: '#ef4444' });
}

function updateBadgeTime(secs) {
  const mins = Math.floor(secs / 60);
  if (mins === 0) {
    chrome.action.setBadgeText({ text: 'REC' });
  } else {
    chrome.action.setBadgeText({ text: `${mins}m` });
  }
}

function broadcastToTabs(msg) {
  chrome.tabs.query({}, (tabs) => {
    for (const tab of tabs) {
      if (tab.id && !tab.url?.startsWith('chrome://') && !tab.url?.startsWith('chrome-extension://')) {
        chrome.tabs.sendMessage(tab.id, msg).catch(() => {});
      }
    }
  });
}

function broadcastToActiveTab(msg) {
  if (recordingState.activeTabId) {
    chrome.tabs.sendMessage(recordingState.activeTabId, msg).catch(() => {});
  } else {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs[0];
      if (tab?.id && !tab.url?.startsWith('chrome://') && !tab.url?.startsWith('chrome-extension://')) {
        chrome.tabs.sendMessage(tab.id, msg).catch(() => {});
      }
    });
  }
}

async function openStudioTab(recordingId = null) {
  const url = chrome.runtime.getURL(recordingId ? `studio/studio.html?id=${recordingId}` : 'studio/studio.html');
  const existingTabs = await chrome.tabs.query({ url: chrome.runtime.getURL('studio/studio.html*') });
  if (existingTabs.length > 0) {
    chrome.tabs.update(existingTabs[0].id, { url, active: true });
  } else {
    chrome.tabs.create({ url, active: true });
  }
}

// Global Keyboard Shortcut Commands
chrome.commands.onCommand.addListener(async (command) => {
  if (command === 'toggle-recording') {
    if (recordingState.status === 'idle') {
      const data = await chrome.storage.local.get('screenstudio_prefs');
      handleStartRecording(data?.screenstudio_prefs || {});
    } else {
      // Trigger stop
      if (recordingState.studioTabId) {
        chrome.tabs.sendMessage(recordingState.studioTabId, { type: 'TOOLBAR_ACTION', action: 'stop' }).catch(() => {});
      }
    }
  } else if (command === 'pause-recording') {
    if (recordingState.status === 'recording') {
      if (recordingState.studioTabId) {
        chrome.tabs.sendMessage(recordingState.studioTabId, { type: 'TOOLBAR_ACTION', action: 'pause' }).catch(() => {});
      }
    } else if (recordingState.status === 'paused') {
      if (recordingState.studioTabId) {
        chrome.tabs.sendMessage(recordingState.studioTabId, { type: 'TOOLBAR_ACTION', action: 'resume' }).catch(() => {});
      }
    }
  }
});

// Sync active toolbar when user switches tabs during recording
chrome.tabs.onActivated.addListener(async (activeInfo) => {
  if (recordingState.status === 'recording' || recordingState.status === 'paused') {
    if (activeInfo.tabId !== recordingState.studioTabId) {
      recordingState.activeTabId = activeInfo.tabId;
      await injectContentScripts(activeInfo.tabId);
      chrome.tabs.sendMessage(activeInfo.tabId, {
        type: 'RECORDING_STATE_CHANGED',
        state: recordingState
      }).catch(() => {});
    }
  }
});
