/**
 * ScreenStudio Pro - Extension Popup Logic
 */

let selectedMode = 'screen';
let selectedShape = 'circle';
let selectedSize = 'medium';
let selectedColor = '#3b82f6';

let audioContext = null;
let micStream = null;
let micAnimId = null;

document.addEventListener('DOMContentLoaded', async () => {
  initUIListeners();
  await loadSavedPreferences();
  checkCurrentRecordingState();
  if (document.getElementById('toggle-mic')?.checked) {
    initMicMeter();
  }
});

function initUIListeners() {
  const webcamToggle = document.getElementById('toggle-webcam');
  const webcamSection = document.getElementById('webcam-settings-section');

  // Mode selection cards
  document.querySelectorAll('.mode-card').forEach(card => {
    card.addEventListener('click', () => {
      document.querySelectorAll('.mode-card').forEach(c => c.classList.remove('active'));
      card.classList.add('active');
      selectedMode = card.getAttribute('data-mode');

      if (selectedMode === 'both' || selectedMode === 'camera') {
        webcamToggle.checked = true;
        webcamSection.style.display = 'flex';
      } else {
        webcamToggle.checked = false;
        webcamSection.style.display = 'none';
      }
      savePreferences();
    });
  });

  // Explicit Facecam Toggle
  webcamToggle.addEventListener('change', (e) => {
    if (e.target.checked) {
      if (selectedMode === 'screen') {
        selectedMode = 'both';
        document.querySelectorAll('.mode-card').forEach(c => {
          c.classList.toggle('active', c.getAttribute('data-mode') === 'both');
        });
      }
      webcamSection.style.display = 'flex';
    } else {
      if (selectedMode === 'both') {
        selectedMode = 'screen';
        document.querySelectorAll('.mode-card').forEach(c => {
          c.classList.toggle('active', c.getAttribute('data-mode') === 'screen');
        });
      }
      webcamSection.style.display = 'none';
    }
    savePreferences();
  });

  // Shape selector chips
  document.querySelectorAll('.shape-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('.shape-chip').forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      selectedShape = chip.getAttribute('data-shape');
      savePreferences();
    });
  });

  // Size selector chips
  document.querySelectorAll('.size-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('.size-chip').forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      selectedSize = chip.getAttribute('data-size');
      savePreferences();
    });
  });

  // Color palette swatches
  document.querySelectorAll('.palette-swatch').forEach(swatch => {
    swatch.addEventListener('click', () => {
      document.querySelectorAll('.palette-swatch').forEach(s => s.classList.remove('active'));
      swatch.classList.add('active');
      selectedColor = swatch.getAttribute('data-color');
      savePreferences();
    });
  });

  // Toggles
  document.getElementById('toggle-mic').addEventListener('change', (e) => {
    if (e.target.checked) {
      initMicMeter();
    } else {
      stopMicMeter();
    }
    savePreferences();
  });

  document.getElementById('toggle-system-audio').addEventListener('change', savePreferences);
  document.getElementById('toggle-toolbar')?.addEventListener('change', savePreferences);
  document.getElementById('toggle-click-effects')?.addEventListener('change', savePreferences);
  document.getElementById('toggle-mirror').addEventListener('change', savePreferences);
  document.getElementById('select-quality').addEventListener('change', savePreferences);
  document.getElementById('select-countdown').addEventListener('change', savePreferences);

  // Start Recording
  document.getElementById('btn-start-record').addEventListener('click', async () => {
    const config = getRecordingConfig();
    stopMicMeter();

    // Send init request to background
    chrome.runtime.sendMessage({
      type: 'START_RECORDING_INIT',
      payload: config
    }, (res) => {
      if (res && res.success) {
        window.close(); // Close popup so user sees countdown/recording
      }
    });
  });

  // Open Studio & Options buttons
  document.getElementById('btn-open-studio').addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('studio/studio.html') });
  });

  document.getElementById('btn-open-options').addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });

  const authorLink = document.getElementById('author-link');
  if (authorLink) {
    authorLink.addEventListener('click', (e) => {
      e.preventDefault();
      chrome.tabs.create({ url: 'https://github.com/reikuro404' });
    });
  }

  // Active recording buttons
  document.getElementById('btn-popup-pause').addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'GET_RECORDING_STATE' }, (state) => {
      const isPaused = state?.status === 'paused';
      chrome.runtime.sendMessage({
        type: 'TOOLBAR_ACTION',
        payload: { action: isPaused ? 'resume' : 'pause' }
      });
      document.getElementById('popup-pause-txt').textContent = isPaused ? 'Pause' : 'Resume';
    });
  });

  document.getElementById('btn-popup-stop').addEventListener('click', () => {
    chrome.runtime.sendMessage({
      type: 'TOOLBAR_ACTION',
      payload: { action: 'stop' }
    });
    window.close();
  });
}

function getRecordingConfig() {
  const isWebcamChecked = document.getElementById('toggle-webcam').checked;
  const enableWebcam = isWebcamChecked && (selectedMode === 'both' || selectedMode === 'camera');

  return {
    mode: selectedMode,
    enableWebcam: enableWebcam,
    enableMic: document.getElementById('toggle-mic').checked,
    enableSystemAudio: document.getElementById('toggle-system-audio').checked,
    showToolbar: document.getElementById('toggle-toolbar') ? document.getElementById('toggle-toolbar').checked : true,
    showClickEffects: document.getElementById('toggle-click-effects') ? document.getElementById('toggle-click-effects').checked : true,
    quality: document.getElementById('select-quality').value,
    countdown: parseInt(document.getElementById('select-countdown').value, 10),
    webcamConfig: {
      shape: selectedShape,
      size: selectedSize,
      border: 4,
      borderColor: selectedColor,
      mirror: document.getElementById('toggle-mirror').checked
    }
  };
}

async function loadSavedPreferences() {
  const data = await chrome.storage.local.get('screenstudio_prefs');
  if (data?.screenstudio_prefs) {
    const prefs = data.screenstudio_prefs;
    if (prefs.mode) {
      selectedMode = prefs.mode;
      document.querySelectorAll('.mode-card').forEach(c => {
        c.classList.toggle('active', c.getAttribute('data-mode') === selectedMode);
      });
    }

    const webcamToggle = document.getElementById('toggle-webcam');
    const webcamSection = document.getElementById('webcam-settings-section');
    if (prefs.enableWebcam !== undefined) {
      webcamToggle.checked = prefs.enableWebcam;
      webcamSection.style.display = prefs.enableWebcam ? 'flex' : 'none';
    } else {
      webcamToggle.checked = (selectedMode === 'both' || selectedMode === 'camera');
      webcamSection.style.display = webcamToggle.checked ? 'flex' : 'none';
    }

    if (prefs.webcamConfig?.shape) {
      selectedShape = prefs.webcamConfig.shape;
      document.querySelectorAll('.shape-chip').forEach(c => {
        c.classList.toggle('active', c.getAttribute('data-shape') === selectedShape);
      });
    }
    if (prefs.webcamConfig?.size) {
      selectedSize = prefs.webcamConfig.size;
      document.querySelectorAll('.size-chip').forEach(c => {
        c.classList.toggle('active', c.getAttribute('data-size') === selectedSize);
      });
    }
    if (prefs.webcamConfig?.borderColor) {
      selectedColor = prefs.webcamConfig.borderColor;
      document.querySelectorAll('.palette-swatch').forEach(s => {
        s.classList.toggle('active', s.getAttribute('data-color') === selectedColor);
      });
    }
    if (prefs.enableMic !== undefined) {
      document.getElementById('toggle-mic').checked = prefs.enableMic;
    }
    if (prefs.enableSystemAudio !== undefined) {
      document.getElementById('toggle-system-audio').checked = prefs.enableSystemAudio;
    }
    if (prefs.quality) {
      document.getElementById('select-quality').value = prefs.quality;
    }
    if (prefs.showToolbar !== undefined) {
      const tb = document.getElementById('toggle-toolbar');
      if (tb) tb.checked = prefs.showToolbar;
    }
    if (prefs.showClickEffects !== undefined) {
      const ce = document.getElementById('toggle-click-effects');
      if (ce) ce.checked = prefs.showClickEffects;
    }
    if (prefs.countdown !== undefined) {
      document.getElementById('select-countdown').value = prefs.countdown;
    }
  }
}

function savePreferences() {
  const config = getRecordingConfig();
  chrome.storage.local.set({ screenstudio_prefs: config });
}

let popupTimerInterval = null;

// Check if already recording
function checkCurrentRecordingState() {
  chrome.runtime.sendMessage({ type: 'GET_RECORDING_STATE' }, (state) => {
    if (state && (state.status === 'recording' || state.status === 'paused')) {
      document.getElementById('active-recording-view').classList.remove('hidden');
      document.getElementById('pre-recording-view').classList.add('hidden');
      
      const updateUI = (currentState) => {
        const isPaused = currentState.status === 'paused';
        document.getElementById('popup-pause-txt').textContent = isPaused ? 'Resume' : 'Pause';
        document.getElementById('active-state-txt').textContent = isPaused ? 'RECORDING PAUSED' : 'RECORDING IN PROGRESS';

        const secs = currentState.elapsedSeconds || 0;
        const h = Math.floor(secs / 3600);
        const m = Math.floor((secs % 3600) / 60);
        const s = secs % 60;
        document.getElementById('popup-timer').textContent = 
          `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
      };

      updateUI(state);

      if (popupTimerInterval) clearInterval(popupTimerInterval);
      popupTimerInterval = setInterval(() => {
        chrome.runtime.sendMessage({ type: 'GET_RECORDING_STATE' }, (freshState) => {
          if (freshState && (freshState.status === 'recording' || freshState.status === 'paused')) {
            updateUI(freshState);
          } else {
            clearInterval(popupTimerInterval);
            document.getElementById('active-recording-view').classList.add('hidden');
            document.getElementById('pre-recording-view').classList.remove('hidden');
          }
        });
      }, 1000);
    }
  });
}

// Live Mic Volume Meter in Popup
async function initMicMeter() {
  const micToggle = document.getElementById('toggle-mic');
  if (micToggle && !micToggle.checked) return;

  try {
    // If permissions API is available, check without prompting
    if (navigator.permissions && navigator.permissions.query) {
      try {
        const perm = await navigator.permissions.query({ name: 'microphone' });
        if (perm.state !== 'granted') {
          return; // Extension popups cannot display permission prompts; permissions are granted on studio tab
        }
      } catch (_) {}
    }

    micStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    audioContext = new AudioContext();
    const analyser = audioContext.createAnalyser();
    analyser.fftSize = 64;
    const source = audioContext.createMediaStreamSource(micStream);
    source.connect(analyser);

    const dataArray = new Uint8Array(analyser.frequencyBinCount);
    const meterBar = document.getElementById('mic-level-bar');

    const checkVolume = () => {
      if (!analyser) return;
      analyser.getByteFrequencyData(dataArray);
      let sum = 0;
      for (let i = 0; i < dataArray.length; i++) sum += dataArray[i];
      const avg = sum / dataArray.length;
      const pct = Math.min(100, Math.round((avg / 128) * 100));
      if (meterBar) meterBar.style.width = `${pct}%`;
      micAnimId = requestAnimationFrame(checkVolume);
    };
    checkVolume();
  } catch (err) {
    // In Chrome extension popups, getUserMedia fails unless already granted on a tab
  }
}

function stopMicMeter() {
  if (micAnimId) cancelAnimationFrame(micAnimId);
  if (audioContext) {
    audioContext.close().catch(() => {});
    audioContext = null;
  }
  if (micStream) {
    micStream.getTracks().forEach(t => t.stop());
    micStream = null;
  }
  const meterBar = document.getElementById('mic-level-bar');
  if (meterBar) meterBar.style.width = '0%';
}
