/**
 * ScreenStudio Pro - Studio Recording Engine & Video Editor
 */

import { saveRecording, getAllRecordings, getRecording, deleteRecording, updateRecordingTitle } from '../lib/db.js';
import { convertWebmToMp4, convertVideoToGif, isFragmentedMp4 } from '../lib/mp4-muxer.js';

// Application State
let currentRecording = null;
let currentBlob = null;
let currentUrl = null;

// Live Recording State
let isRecording = false;
let isPaused = false;
let recordingDuration = 0;
let timerInterval = null;
let mediaRecorder = null;
let recordedChunks = [];
let activeStreams = [];
let audioContext = null;
let micGainNode = null;
let vuAnimId = null;
let compositorAnimId = null;

// Trimmer State
let trimStart = 0; // in seconds
let trimEnd = 0;

document.addEventListener('DOMContentLoaded', async () => {
  initNavigation();
  initEditorControls();
  initFramingSuite();
  initExportSuite();
  initLibraryControls();

  // Check URL params
  const urlParams = new URLSearchParams(window.location.search);
  const action = urlParams.get('action');
  const recordId = urlParams.get('id');

  if (action === 'record') {
    const data = await chrome.storage.local.get('pendingRecordingConfig');
    const config = data?.pendingRecordingConfig || { mode: 'both', enableMic: true, enableSystemAudio: true, countdown: 3 };
    startRecordingWorkflow(config);
  } else if (recordId) {
    loadRecordingById(recordId);
  } else {
    // Default: Check if there is an existing recording in DB or show library
    const all = await getAllRecordings();
    if (all.length > 0) {
      loadRecording(all[0]);
    } else {
      switchTab('library');
    }
  }

  // Update library badge count
  updateLibraryBadge();

  // Listen for toolbar actions relayed from content script
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'TOOLBAR_ACTION') {
      if (msg.action === 'stop') stopLiveRecording();
      else if (msg.action === 'pause') pauseLiveRecording();
      else if (msg.action === 'resume') resumeLiveRecording();
      else if (msg.action === 'mute') toggleMicMute(msg.data?.isMuted);
    }
  });
});

// ================== TAB NAVIGATION ==================
function initNavigation() {
  document.getElementById('tab-studio').addEventListener('click', () => switchTab('studio'));
  document.getElementById('tab-library').addEventListener('click', () => switchTab('library'));

  document.getElementById('btn-header-new-rec').addEventListener('click', triggerNewRecording);
  document.getElementById('btn-library-new-rec').addEventListener('click', triggerNewRecording);
  document.getElementById('btn-empty-start')?.addEventListener('click', triggerNewRecording);

  document.getElementById('btn-header-settings').addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });
}

function switchTab(tab) {
  document.querySelectorAll('.nav-tab').forEach(t => t.classList.remove('active'));
  document.getElementById(`tab-${tab}`).classList.add('active');

  if (tab === 'studio') {
    document.getElementById('view-library').classList.add('hidden');
    if (isRecording) {
      document.getElementById('view-recording').classList.remove('hidden');
      document.getElementById('view-editor').classList.add('hidden');
    } else {
      document.getElementById('view-recording').classList.add('hidden');
      document.getElementById('view-editor').classList.remove('hidden');
    }
  } else if (tab === 'library') {
    document.getElementById('view-recording').classList.add('hidden');
    document.getElementById('view-editor').classList.add('hidden');
    document.getElementById('view-library').classList.remove('hidden');
    renderLibraryGrid();
  }
}

async function triggerNewRecording() {
  const data = await chrome.storage.local.get('screenstudio_prefs');
  const prefs = data?.screenstudio_prefs || { mode: 'both', enableMic: true, enableSystemAudio: true, countdown: 3 };
  startRecordingWorkflow(prefs);
}

// ================== RECORDING ENGINE ==================
async function startRecordingWorkflow(config) {
  switchTab('studio');
  document.getElementById('view-editor').classList.add('hidden');
  document.getElementById('view-recording').classList.remove('hidden');

  // Specs Display
  document.getElementById('spec-resolution').textContent = config.quality === '4k60' ? '4K UHD 60fps' : '1080p 60fps';
  const modeNames = { both: 'Screen + Camera', screen: 'Screen Only', tab: 'Current Tab', camera: 'Camera Only' };
  document.getElementById('spec-mode').textContent = modeNames[config.mode] || 'Screen + Camera';

  // Countdown Overlay
  const countdownSecs = config.countdown !== undefined ? config.countdown : 3;
  if (countdownSecs > 0) {
    await runCountdown(countdownSecs);
  }

  await executeRecording(config);
}

function runCountdown(seconds) {
  return new Promise((resolve) => {
    const overlay = document.getElementById('countdown-overlay');
    const numEl = document.getElementById('countdown-num');
    overlay.classList.remove('hidden');

    let count = seconds;
    numEl.textContent = count;
    playBeep(440, 0.1);

    const int = setInterval(() => {
      count -= 1;
      if (count > 0) {
        numEl.textContent = count;
        playBeep(440, 0.1);
      } else {
        clearInterval(int);
        overlay.classList.add('hidden');
        playBeep(880, 0.25); // Higher pitch for start
        resolve(true);
      }
    }, 900);
  });
}

function playBeep(freq, duration) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + duration);
  } catch {}
}

async function executeRecording(config) {
  recordedChunks = [];
  activeStreams = [];
  recordingDuration = 0;

  try {
    let combinedStream;

    if (config.mode === 'camera') {
      // Record Camera Only
      const camStream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } },
        audio: config.enableMic ? { echoCancellation: true, noiseSuppression: true } : false
      });
      activeStreams.push(camStream);
      combinedStream = camStream;
      setupVUMeter(camStream);
    } else {
      // Screen or Tab capture
      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: { displaySurface: 'monitor', frameRate: { ideal: 60, max: 60 } },
        audio: config.enableSystemAudio
      });
      activeStreams.push(displayStream);

      // Stop automatically if user stops screen share from native chrome bar
      displayStream.getVideoTracks()[0].onended = () => {
        if (isRecording) stopLiveRecording();
      };

      // Capture Microphone if enabled
      let micStream = null;
      if (config.enableMic) {
        try {
          micStream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
          });
          activeStreams.push(micStream);
        } catch (mErr) {
          console.warn('Microphone permission info:', mErr?.name || mErr, mErr?.message || '');
        }
      }

      // Mix Audio Sources
      const audioTracks = [];
      const hasSysAudio = displayStream.getAudioTracks().length > 0;
      const hasMicAudio = micStream && micStream.getAudioTracks().length > 0;

      if (hasSysAudio || hasMicAudio) {
        audioContext = new AudioContext();
        const dest = audioContext.createMediaStreamDestination();

        if (hasSysAudio) {
          const sysSrc = audioContext.createMediaStreamSource(displayStream);
          sysSrc.connect(dest);
        }
        if (hasMicAudio && micStream) {
          const micSrc = audioContext.createMediaStreamSource(micStream);
          micGainNode = audioContext.createGain();
          micSrc.connect(micGainNode);
          micGainNode.connect(dest);
          setupVUMeter(micStream);
        }
        audioTracks.push(...dest.stream.getAudioTracks());
      }

      // Handle Screen + Camera compositing or direct stream
      if (config.mode === 'both') {
        let camStream = null;
        try {
          camStream = await navigator.mediaDevices.getUserMedia({
            video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
            audio: false
          });
          activeStreams.push(camStream);
        } catch (cErr) {
          console.warn('Cam in both mode fallback:', cErr?.name || cErr, cErr?.message || '');
        }

        if (camStream) {
          // Hardware Canvas Compositor
          const compositeStream = startCompositor(displayStream, camStream, config.webcamConfig);
          combinedStream = new MediaStream([
            ...compositeStream.getVideoTracks(),
            ...audioTracks
          ]);
        } else {
          combinedStream = new MediaStream([
            ...displayStream.getVideoTracks(),
            ...audioTracks
          ]);
        }
      } else {
        combinedStream = new MediaStream([
          ...displayStream.getVideoTracks(),
          ...audioTracks
        ]);
      }
    }

    // Attach to Live Preview Video in Studio
    const livePreview = document.getElementById('live-preview-video');
    livePreview.srcObject = combinedStream;

    // Detect Best Hardware-Accelerated Codec (Native MP4 first for instant zero-wait export)
    const preferredCodecs = [
      'video/mp4;codecs=avc1,mp4a.40.2',
      'video/mp4;codecs=avc1',
      'video/mp4',
      'video/webm;codecs=h264,opus',
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm'
    ];
    let selectedMime = 'video/webm';
    for (const c of preferredCodecs) {
      if (MediaRecorder.isTypeSupported(c)) {
        selectedMime = c;
        break;
      }
    }

    // 6 Mbps for smooth, crisp 60fps recording
    mediaRecorder = new MediaRecorder(combinedStream, {
      mimeType: selectedMime,
      videoBitsPerSecond: 6_000_000
    });

    mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        recordedChunks.push(e.data);
      }
    };

    mediaRecorder.onstop = async () => {
      const blob = new Blob(recordedChunks, { type: selectedMime });
      await handleRecordingFinished(blob, selectedMime, config);
    };

    mediaRecorder.start(1000); // 1-second chunks for minimal memory pressure
    isRecording = true;
    isPaused = false;
    recordingDuration = 0;

    // Notify background & content scripts
    chrome.runtime.sendMessage({
      type: 'RECORDING_STARTED',
      payload: { settings: config }
    });

    // Bring user back to the recorded tab so they can begin presenting immediately
    chrome.runtime.sendMessage({ type: 'FOCUS_RECORDED_TAB' });

    // Start Clock
    startLiveClock();

    // Attach Studio Pause/Stop Listeners
    document.getElementById('btn-studio-pause').onclick = toggleStudioPause;
    document.getElementById('btn-studio-stop').onclick = stopLiveRecording;

  } catch (err) {
    console.error('Recording initialization error:', err);
    alert('Failed to start recording: ' + err.message);
    cleanupLiveStreams();
    switchTab('studio');
    document.getElementById('view-recording').classList.add('hidden');
    document.getElementById('view-editor').classList.remove('hidden');
  }
}

// Live Canvas Compositor (Screen + PiP Bubble)
function startCompositor(screenStream, camStream, webcamConfig = {}) {
  const canvas = document.getElementById('hidden-mix-canvas');
  const ctx = canvas.getContext('2d');

  canvas.width = 1920;
  canvas.height = 1080;

  const screenVideo = document.createElement('video');
  screenVideo.srcObject = screenStream;
  screenVideo.muted = true;
  screenVideo.play();

  const camVideo = document.createElement('video');
  camVideo.srcObject = camStream;
  camVideo.muted = true;
  camVideo.play();

  const shape = webcamConfig.shape || 'circle';
  const sizeMap = { small: 180, medium: 260, large: 340, xl: 420 };
  const bubbleSize = sizeMap[webcamConfig.size] || 260;
  const borderColor = webcamConfig.borderColor || '#3b82f6';
  const borderWidth = webcamConfig.border || 4;
  const isMirrored = webcamConfig.mirror !== false;

  const drawFrame = () => {
    if (!isRecording && mediaRecorder?.state === 'inactive') return;

    // Draw Screen
    ctx.drawImage(screenVideo, 0, 0, canvas.width, canvas.height);

    // Draw PiP Webcam Bubble at Bottom-Right
    const pad = 36;
    const bubbleW = shape === 'rect' ? Math.round(bubbleSize * 1.35) : bubbleSize;
    const bubbleH = shape === 'rect' ? Math.round(bubbleSize * 0.76) : bubbleSize;
    const bx = canvas.width - bubbleW - pad;
    const by = canvas.height - bubbleH - pad;

    ctx.save();
    // Create Shape Path
    ctx.beginPath();
    if (shape === 'circle') {
      const cx = bx + bubbleW / 2;
      const cy = by + bubbleH / 2;
      ctx.arc(cx, cy, bubbleW / 2, 0, Math.PI * 2);
    } else if (shape === 'squircle') {
      roundRect(ctx, bx, by, bubbleW, bubbleH, bubbleW * 0.28);
    } else {
      roundRect(ctx, bx, by, bubbleW, bubbleH, 16);
    }
    ctx.closePath();

    // Border Shadow
    ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 8;
    ctx.fillStyle = '#000';
    ctx.fill();

    // Clip to Bubble
    ctx.clip();

    // Mirror Webcam if set
    if (isMirrored) {
      ctx.translate(bx + bubbleW, by);
      ctx.scale(-1, 1);
      ctx.drawImage(camVideo, 0, 0, bubbleW, bubbleH);
    } else {
      ctx.drawImage(camVideo, bx, by, bubbleW, bubbleH);
    }
    ctx.restore();

    // Draw Crisp Border Ring
    ctx.save();
    ctx.beginPath();
    if (shape === 'circle') {
      ctx.arc(bx + bubbleW / 2, by + bubbleH / 2, bubbleW / 2, 0, Math.PI * 2);
    } else if (shape === 'squircle') {
      roundRect(ctx, bx, by, bubbleW, bubbleH, bubbleW * 0.28);
    } else {
      roundRect(ctx, bx, by, bubbleW, bubbleH, 16);
    }
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = borderWidth;
    ctx.stroke();
    ctx.restore();

    compositorAnimId = requestAnimationFrame(drawFrame);
  };

  compositorAnimId = requestAnimationFrame(drawFrame);
  return canvas.captureStream(60);
}

function roundRect(ctx, x, y, width, height, radius) {
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + width - radius, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
  ctx.lineTo(x + width, y + height - radius);
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  ctx.lineTo(x + radius, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
}

// Live Clock & Time Updates
function startLiveClock() {
  clearInterval(timerInterval);
  const clockEl = document.getElementById('recorder-live-clock');

  timerInterval = setInterval(() => {
    if (isRecording && !isPaused) {
      recordingDuration += 1;
      const h = Math.floor(recordingDuration / 3600);
      const m = Math.floor((recordingDuration % 3600) / 60);
      const s = recordingDuration % 60;
      clockEl.textContent = `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;

      // Notify background for badge and content toolbar
      chrome.runtime.sendMessage({
        type: 'TIME_UPDATE',
        payload: { seconds: recordingDuration }
      });
    }
  }, 1000);
}

// VU Meter Setup
function setupVUMeter(stream) {
  try {
    const audioCtx = new AudioContext();
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 64;
    const source = audioCtx.createMediaStreamSource(stream);
    source.connect(analyser);

    const dataArray = new Uint8Array(analyser.frequencyBinCount);
    const meterFill = document.getElementById('live-vu-fill');

    const updateVU = () => {
      analyser.getByteFrequencyData(dataArray);
      let sum = 0;
      for (let i = 0; i < dataArray.length; i++) sum += dataArray[i];
      const avg = sum / dataArray.length;
      const pct = Math.min(100, Math.round((avg / 128) * 100));
      if (meterFill) meterFill.style.width = `${pct}%`;
      vuAnimId = requestAnimationFrame(updateVU);
    };
    updateVU();
  } catch (err) {
    console.warn('VU meter error:', err);
  }
}

function toggleStudioPause() {
  if (isPaused) resumeLiveRecording();
  else pauseLiveRecording();
}

function pauseLiveRecording() {
  if (mediaRecorder && mediaRecorder.state === 'recording') {
    mediaRecorder.pause();
    isPaused = true;
    document.getElementById('recording-status-text').textContent = 'RECORDING PAUSED';
    document.getElementById('studio-pause-label').textContent = 'Resume';
    chrome.runtime.sendMessage({ type: 'RECORDING_PAUSED' });
  }
}

function resumeLiveRecording() {
  if (mediaRecorder && mediaRecorder.state === 'paused') {
    mediaRecorder.resume();
    isPaused = false;
    document.getElementById('recording-status-text').textContent = 'RECORDING LIVE';
    document.getElementById('studio-pause-label').textContent = 'Pause';
    chrome.runtime.sendMessage({ type: 'RECORDING_RESUMED' });
  }
}

function toggleMicMute(isMuted) {
  if (micGainNode) {
    micGainNode.gain.value = isMuted ? 0 : 1;
    document.getElementById('live-vu-txt').textContent = isMuted ? 'Mic Muted' : 'Mic Active';
  }
}

function stopLiveRecording() {
  if (mediaRecorder && mediaRecorder.state !== 'inactive') {
    mediaRecorder.stop();
  }
  isRecording = false;
  isPaused = false;
  clearInterval(timerInterval);
  cancelAnimationFrame(compositorAnimId);
  cancelAnimationFrame(vuAnimId);
}

function cleanupLiveStreams() {
  activeStreams.forEach(s => s.getTracks().forEach(t => t.stop()));
  activeStreams = [];
  if (audioContext) {
    audioContext.close().catch(() => {});
    audioContext = null;
  }
}

// Recording Finished -> Save & Open Editor
async function handleRecordingFinished(blob, mimeType, config) {
  cleanupLiveStreams();

  // Create Video Thumbnail
  const thumbnail = await captureThumbnailFromBlob(blob);

  // Generate Default Title
  const now = new Date();
  const dateStr = `${now.getFullYear()}-${(now.getMonth()+1).toString().padStart(2,'0')}-${now.getDate().toString().padStart(2,'0')} ${now.getHours().toString().padStart(2,'0')}:${now.getMinutes().toString().padStart(2,'0')}`;
  const title = `Screen Recording ${dateStr}`;

  // Save to IndexedDB
  const record = await saveRecording({
    title,
    duration: recordingDuration || 1,
    size: blob.size,
    mimeType,
    blob,
    thumbnail,
    mode: config.mode,
    fps: 60
  });

  // Notify Background
  chrome.runtime.sendMessage({
    type: 'RECORDING_STOPPED',
    payload: { recordingId: record.id }
  });

  // Load into Editor
  loadRecording(record);
  updateLibraryBadge();
}

async function captureThumbnailFromBlob(blob) {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    const url = URL.createObjectURL(blob);
    video.src = url;
    video.muted = true;
    video.playsInline = true;

    let resolved = false;
    const finish = (dataUrl) => {
      if (resolved) return;
      resolved = true;
      URL.revokeObjectURL(url);
      resolve(dataUrl);
    };

    const timeoutId = setTimeout(() => finish(null), 4000);

    video.onloadedmetadata = () => {
      video.currentTime = Math.min(0.5, (video.duration || 1) / 2);
    };

    video.onseeked = () => {
      clearTimeout(timeoutId);
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 320;
        canvas.height = 180;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
        finish(dataUrl);
      } catch (e) {
        finish(null);
      }
    };

    video.onerror = () => {
      clearTimeout(timeoutId);
      finish(null);
    };
  });
}

// ================== POST-RECORDING EDITOR ==================
function loadRecording(record) {
  currentRecording = record;
  currentBlob = record.blob;
  if (currentUrl) URL.revokeObjectURL(currentUrl);
  currentUrl = URL.createObjectURL(record.blob);

  // Switch to Editor View
  document.getElementById('view-recording').classList.add('hidden');
  document.getElementById('view-editor').classList.remove('hidden');

  // Metadata Display
  document.getElementById('recording-title-input').value = record.title;
  const durationSec = record.duration || 0;
  document.getElementById('meta-duration').textContent = formatTime(durationSec);
  document.getElementById('meta-filesize').textContent = formatBytes(record.size);
  document.getElementById('meta-format').textContent = record.mimeType?.includes('webm') ? 'WEBM' : 'MP4';

  document.getElementById('info-created-date').textContent = new Date(record.createdAt).toLocaleString();
  document.getElementById('info-resolution').textContent = `${record.width || 1920}x${record.height || 1080}`;
  document.getElementById('info-mime').textContent = record.mimeType;

  // Video Player Setup
  const player = document.getElementById('editor-video-player');
  player.src = currentUrl;
  player.load();

  // Initialize Trimmer
  initTrimmer(durationSec);
}

async function loadRecordingById(id) {
  const record = await getRecording(id);
  if (record) {
    loadRecording(record);
  } else {
    switchTab('library');
  }
}

// ================== CUSTOM VIDEO CONTROLS ==================
function initEditorControls() {
  const player = document.getElementById('editor-video-player');
  const playBtn = document.getElementById('btn-play-pause');
  const scrubber = document.getElementById('video-scrubber');
  const curTime = document.getElementById('player-current-time');
  const totalTime = document.getElementById('player-total-time');

  // Title edit listener
  const titleInput = document.getElementById('recording-title-input');
  titleInput.addEventListener('change', async () => {
    if (currentRecording) {
      await updateRecordingTitle(currentRecording.id, titleInput.value.trim());
    }
  });

  // Play / Pause
  playBtn.addEventListener('click', () => {
    if (player.paused) player.play();
    else player.pause();
  });

  player.addEventListener('play', () => {
    playBtn.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><rect width="4" height="16" x="6" y="4" rx="1"/><rect width="4" height="16" x="14" y="4" rx="1"/></svg>`;
  });

  player.addEventListener('pause', () => {
    playBtn.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 3 20 12 6 21 6 3"/></svg>`;
  });

  // Time Updates
  player.addEventListener('loadedmetadata', () => {
    totalTime.textContent = formatTime(player.duration);
    scrubber.max = player.duration;
  });

  player.addEventListener('timeupdate', () => {
    curTime.textContent = formatTime(player.currentTime);
    scrubber.value = player.currentTime;

    // Loop within trim range if previewing
    if (trimEnd > trimStart && (player.currentTime >= trimEnd || player.currentTime < trimStart)) {
      if (!player.paused) player.currentTime = trimStart;
    }
  });

  // Scrubber Seeking
  scrubber.addEventListener('input', () => {
    player.currentTime = scrubber.value;
  });

  // Speed Menu
  const speedBtn = document.getElementById('btn-speed-select');
  const speedMenu = document.getElementById('speed-menu');
  speedBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    speedMenu.classList.toggle('hidden');
  });

  document.addEventListener('click', () => speedMenu.classList.add('hidden'));

  speedMenu.querySelectorAll('button').forEach(b => {
    b.addEventListener('click', () => {
      speedMenu.querySelectorAll('button').forEach(btn => btn.classList.remove('active'));
      b.classList.add('active');
      const rate = parseFloat(b.getAttribute('data-speed'));
      player.playbackRate = rate;
      speedBtn.textContent = `${rate}x`;
      speedMenu.classList.add('hidden');
    });
  });

  // Snapshot from Player
  document.getElementById('btn-player-snapshot').addEventListener('click', captureCurrentFrame);

  // Fullscreen
  document.getElementById('btn-player-fullscreen').addEventListener('click', () => {
    if (!document.fullscreenElement) {
      player.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  });
}

// ================== VIDEO TRIMMER CONTROLS ==================
function initTrimmer(duration) {
  trimStart = 0;
  trimEnd = duration;

  const sliderStart = document.getElementById('trim-range-start');
  const sliderEnd = document.getElementById('trim-range-end');
  const highlight = document.getElementById('trim-highlight-bar');

  sliderStart.max = duration;
  sliderEnd.max = duration;
  sliderStart.value = 0;
  sliderEnd.value = duration;

  const updateTrimmerUI = () => {
    let s = parseFloat(sliderStart.value);
    let e = parseFloat(sliderEnd.value);

    if (s >= e) {
      s = Math.max(0, e - 0.5);
      sliderStart.value = s;
    }

    trimStart = s;
    trimEnd = e;

    const leftPct = (s / duration) * 100;
    const widthPct = ((e - s) / duration) * 100;

    highlight.style.left = `${leftPct}%`;
    highlight.style.width = `${widthPct}%`;

    document.getElementById('trim-start-txt').textContent = formatTime(s);
    document.getElementById('trim-end-txt').textContent = formatTime(e);
    document.getElementById('trim-duration-txt').textContent = formatTime(e - s);
  };

  sliderStart.oninput = () => {
    updateTrimmerUI();
    document.getElementById('editor-video-player').currentTime = trimStart;
  };

  sliderEnd.oninput = () => {
    updateTrimmerUI();
    document.getElementById('editor-video-player').currentTime = trimEnd;
  };

  document.getElementById('btn-reset-trim').onclick = () => {
    sliderStart.value = 0;
    sliderEnd.value = duration;
    updateTrimmerUI();
  };

  document.getElementById('btn-apply-trim').onclick = () => {
    const player = document.getElementById('editor-video-player');
    player.currentTime = trimStart;
    player.play();
  };

  updateTrimmerUI();
}

// ================== SCREEN STUDIO CANVAS FRAMING SUITE ==================
let currentFrameStyle = {
  enabled: false,
  background: 'none',
  padding: 0,
  radius: 0,
  shadow: false
};

function initFramingSuite() {
  const stage = document.getElementById('framed-stage');
  if (!stage) return;

  function updateStage() {
    stage.className = 'framed-stage';
    if (currentFrameStyle.enabled && currentFrameStyle.background !== 'none') {
      stage.classList.add(`bg-${currentFrameStyle.background}`);
      stage.classList.add(`pad-${currentFrameStyle.padding}`);
      stage.classList.add(`rad-${currentFrameStyle.radius}`);
      stage.classList.add(currentFrameStyle.shadow ? 'shadow-on' : 'shadow-off');
    }
  }

  // Background Presets
  const presetBtns = document.querySelectorAll('#frame-preset-buttons .preset-pill');
  presetBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      presetBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const bg = btn.dataset.bg;
      if (bg === 'none') {
        currentFrameStyle.enabled = false;
        currentFrameStyle.background = 'none';
        currentFrameStyle.padding = 0;
        currentFrameStyle.radius = 0;
        currentFrameStyle.shadow = false;
        document.querySelectorAll('#frame-pad-buttons .seg-btn').forEach((b, i) => b.classList.toggle('active', i === 0));
        document.querySelectorAll('#frame-radius-buttons .seg-btn').forEach((b, i) => b.classList.toggle('active', i === 0));
        document.querySelectorAll('#frame-shadow-buttons .seg-btn').forEach((b, i) => b.classList.toggle('active', i === 0));
      } else {
        currentFrameStyle.enabled = true;
        currentFrameStyle.background = bg;
        if (currentFrameStyle.padding === 0) {
          currentFrameStyle.padding = 32;
          currentFrameStyle.radius = 16;
          currentFrameStyle.shadow = true;
          document.querySelectorAll('#frame-pad-buttons .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.pad === '32'));
          document.querySelectorAll('#frame-radius-buttons .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.rad === '16'));
          document.querySelectorAll('#frame-shadow-buttons .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.shadow === 'on'));
        }
      }
      updateStage();
    });
  });

  // Padding
  document.querySelectorAll('#frame-pad-buttons .seg-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#frame-pad-buttons .seg-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentFrameStyle.padding = parseInt(btn.dataset.pad, 10);
      if (currentFrameStyle.background === 'none') {
        currentFrameStyle.background = 'midnight';
        currentFrameStyle.enabled = true;
        presetBtns.forEach(b => b.classList.toggle('active', b.dataset.bg === 'midnight'));
      }
      updateStage();
    });
  });

  // Radius
  document.querySelectorAll('#frame-radius-buttons .seg-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#frame-radius-buttons .seg-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentFrameStyle.radius = parseInt(btn.dataset.rad, 10);
      updateStage();
    });
  });

  // Shadow
  document.querySelectorAll('#frame-shadow-buttons .seg-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#frame-shadow-buttons .seg-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentFrameStyle.shadow = (btn.dataset.shadow === 'on');
      updateStage();
    });
  });
}

// ================== EXPORT & CONVERSION SUITE ==================
function initExportSuite() {
  // 1. Download WebM (Instant)
  document.getElementById('btn-export-webm').addEventListener('click', () => {
    if (!currentBlob) return;
    const filename = `${sanitizeTitle(currentRecording?.title || 'Recording')}.webm`;
    downloadBlob(currentBlob, filename);
  });

  // 2. Export MP4 (WhatsApp-compatible faststart MP4 with H.264 & AAC)
  document.getElementById('btn-export-mp4').addEventListener('click', async () => {
    if (!currentBlob) return;

    const durationSec = currentRecording?.duration || 0;
    const isTrimmed = (trimStart > 0.1) || (trimEnd > 0 && durationSec > 0 && trimEnd < durationSec - 0.2);

    const transcodeBox = document.getElementById('transcode-box');
    const bar = document.getElementById('transcode-bar');
    const statusTxt = document.getElementById('transcode-status-txt');
    const pctTxt = document.getElementById('transcode-pct-txt');

    transcodeBox.classList.remove('hidden');
    bar.style.width = '0%';
    statusTxt.textContent = 'Optimizing MP4 for WhatsApp...';
    pctTxt.textContent = '0%';

    try {
      const mp4Blob = await convertWebmToMp4(currentBlob, (pct, status) => {
        bar.style.width = `${pct}%`;
        pctTxt.textContent = `${pct}%`;
        if (status) statusTxt.textContent = status;
      }, {
        startTime: isTrimmed ? trimStart : 0,
        endTime: isTrimmed ? trimEnd : (durationSec || 0),
        duration: durationSec,
        frameStyle: currentFrameStyle
      });

      const filename = `${sanitizeTitle(currentRecording?.title || 'Recording')}.mp4`;
      downloadBlob(mp4Blob, filename);

      setTimeout(() => {
        transcodeBox.classList.add('hidden');
      }, 1500);
    } catch (err) {
      console.error('MP4 conversion error:', err);
      alert('MP4 export error: ' + err.message);
      transcodeBox.classList.add('hidden');
    }
  });

  // 3. WhatsApp / Discord Size Compressor (< 16MB)
  const compressBtn = document.getElementById('btn-export-compress');
  if (compressBtn) {
    compressBtn.addEventListener('click', async () => {
      if (!currentBlob) return;

      const durationSec = currentRecording?.duration || 0;
      const isTrimmed = (trimStart > 0.1) || (trimEnd > 0 && durationSec > 0 && trimEnd < durationSec - 0.2);

      const transcodeBox = document.getElementById('transcode-box');
      const bar = document.getElementById('transcode-bar');
      const statusTxt = document.getElementById('transcode-status-txt');
      const pctTxt = document.getElementById('transcode-pct-txt');

      transcodeBox.classList.remove('hidden');
      bar.style.width = '0%';
      statusTxt.textContent = 'Compressing for WhatsApp (< 16MB)...';
      pctTxt.textContent = '0%';

      try {
        const mp4Blob = await convertWebmToMp4(currentBlob, (pct, status) => {
          bar.style.width = `${pct}%`;
          pctTxt.textContent = `${pct}%`;
          if (status) statusTxt.textContent = status;
        }, {
          startTime: isTrimmed ? trimStart : 0,
          endTime: isTrimmed ? trimEnd : (durationSec || 0),
          duration: durationSec,
          compress: true,
          maxSizeMb: 14.5,
          frameStyle: currentFrameStyle
        });

        const filename = `${sanitizeTitle(currentRecording?.title || 'Recording')}-whatsapp.mp4`;
        downloadBlob(mp4Blob, filename);

        setTimeout(() => transcodeBox.classList.add('hidden'), 1500);
      } catch (err) {
        console.error('Compression error:', err);
        alert('Compress error: ' + err.message);
        transcodeBox.classList.add('hidden');
      }
    });
  }

  // 4. Export as Animated GIF (Slack, GitHub, Jira)
  const gifBtn = document.getElementById('btn-export-gif');
  if (gifBtn) {
    gifBtn.addEventListener('click', async () => {
      if (!currentBlob) return;

      const durationSec = currentRecording?.duration || 0;
      const isTrimmed = (trimStart > 0.1) || (trimEnd > 0 && durationSec > 0 && trimEnd < durationSec - 0.2);

      const transcodeBox = document.getElementById('transcode-box');
      const bar = document.getElementById('transcode-bar');
      const statusTxt = document.getElementById('transcode-status-txt');
      const pctTxt = document.getElementById('transcode-pct-txt');

      transcodeBox.classList.remove('hidden');
      bar.style.width = '0%';
      statusTxt.textContent = 'Rendering Animated GIF...';
      pctTxt.textContent = '0%';

      try {
        const gifBlob = await convertVideoToGif(currentBlob, (pct, status) => {
          bar.style.width = `${pct}%`;
          pctTxt.textContent = `${pct}%`;
          if (status) statusTxt.textContent = status;
        }, {
          startTime: isTrimmed ? trimStart : 0,
          endTime: isTrimmed ? trimEnd : (durationSec || 0),
          duration: durationSec,
          frameStyle: currentFrameStyle
        });

        const filename = `${sanitizeTitle(currentRecording?.title || 'Recording')}.gif`;
        downloadBlob(gifBlob, filename);

        setTimeout(() => transcodeBox.classList.add('hidden'), 1500);
      } catch (err) {
        console.error('GIF export error:', err);
        alert('GIF export error: ' + err.message);
        transcodeBox.classList.add('hidden');
      }
    });
  }

  // 5. Direct Social & Messaging Share Sheet (Native)
  const nativeShareBtn = document.getElementById('btn-share-native');
  if (nativeShareBtn) {
    nativeShareBtn.addEventListener('click', async () => {
      if (!currentBlob) return;
      const durationSec = currentRecording?.duration || 0;
      const filename = `${sanitizeTitle(currentRecording?.title || 'Recording')}.mp4`;
      
      try {
        // Prepare optimized MP4
        const mp4Blob = await convertWebmToMp4(currentBlob, () => {}, { duration: durationSec, frameStyle: currentFrameStyle });
        const file = new File([mp4Blob], filename, { type: 'video/mp4' });

        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({
            files: [file],
            title: currentRecording?.title || 'Screen Recording'
          });
        } else {
          downloadBlob(mp4Blob, filename);
          alert('Downloaded WhatsApp-ready MP4! File saved directly to your Downloads.');
        }
      } catch (err) {
        if (err.name !== 'AbortError') {
          console.warn('Native share notice:', err);
          downloadBlob(currentBlob, filename);
        }
      }
    });
  }

  // 6. Direct WhatsApp Web 1-Click
  const whatsappShareBtn = document.getElementById('btn-share-whatsapp');
  if (whatsappShareBtn) {
    whatsappShareBtn.addEventListener('click', async () => {
      if (!currentBlob) return;
      try {
        const durationSec = currentRecording?.duration || 0;
        const mp4Blob = await convertWebmToMp4(currentBlob, () => {}, { duration: durationSec, frameStyle: currentFrameStyle });
        const filename = `${sanitizeTitle(currentRecording?.title || 'Recording')}.mp4`;
        downloadBlob(mp4Blob, filename);

        // Open WhatsApp Web
        window.open('https://web.whatsapp.com/', '_blank');
      } catch (err) {
        alert('WhatsApp export notice: ' + err.message);
      }
    });
  }

  // 7. Save Frame Snapshot (PNG)
  document.getElementById('btn-export-snapshot').addEventListener('click', captureCurrentFrame);

  // 8. Copy to Clipboard
  document.getElementById('btn-copy-clipboard').addEventListener('click', copySnapshotToClipboard);
}

function captureCurrentFrame() {
  const player = document.getElementById('editor-video-player');
  const canvas = document.createElement('canvas');
  canvas.width = player.videoWidth || 1920;
  canvas.height = player.videoHeight || 1080;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(player, 0, 0, canvas.width, canvas.height);

  canvas.toBlob((blob) => {
    if (blob) {
      const filename = `${sanitizeTitle(currentRecording?.title || 'Snapshot')}_Frame_${Math.round(player.currentTime)}s.png`;
      downloadBlob(blob, filename);
    }
  }, 'image/png');
}

async function copySnapshotToClipboard() {
  const player = document.getElementById('editor-video-player');
  const canvas = document.createElement('canvas');
  canvas.width = player.videoWidth || 1920;
  canvas.height = player.videoHeight || 1080;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(player, 0, 0, canvas.width, canvas.height);

  canvas.toBlob(async (blob) => {
    if (blob) {
      try {
        await navigator.clipboard.write([
          new ClipboardItem({ 'image/png': blob })
        ]);
        const copyTxt = document.getElementById('copy-btn-txt');
        const old = copyTxt.textContent;
        copyTxt.textContent = 'Copied to Clipboard!';
        setTimeout(() => copyTxt.textContent = old, 2500);
      } catch (err) {
        alert('Could not copy to clipboard: ' + err.message);
      }
    }
  }, 'image/png');
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function sanitizeTitle(str) {
  return str.replace(/[^a-z0-9_-]/gi, '_');
}

// ================== RECORDINGS LIBRARY ==================
function initLibraryControls() {
  // Handled in switchTab
}

async function renderLibraryGrid() {
  const grid = document.getElementById('recordings-grid');
  const empty = document.getElementById('library-empty-state');
  grid.innerHTML = '';

  const recordings = await getAllRecordings();

  if (recordings.length === 0) {
    empty.classList.remove('hidden');
    return;
  }

  empty.classList.add('hidden');

  recordings.forEach(rec => {
    const card = document.createElement('div');
    card.className = 'recording-card';

    // Thumbnail
    const thumbBox = document.createElement('div');
    thumbBox.className = 'card-thumbnail-box';
    if (rec.thumbnail) {
      thumbBox.innerHTML = `
        <img src="${rec.thumbnail}" class="card-thumb-img" alt="Thumbnail">
        <div class="card-duration-badge">${formatTime(rec.duration || 0)}</div>
      `;
    } else {
      thumbBox.innerHTML = `
        <div class="card-thumb-placeholder">
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><polygon points="6 3 20 12 6 21 6 3"/></svg>
        </div>
        <div class="card-duration-badge">${formatTime(rec.duration || 0)}</div>
      `;
    }

    thumbBox.onclick = () => {
      loadRecording(rec);
      switchTab('studio');
    };
    card.appendChild(thumbBox);

    // Content
    const content = document.createElement('div');
    content.className = 'card-content';
    content.innerHTML = `
      <div class="card-title" title="${rec.title}">${rec.title}</div>
      <div class="card-meta-row">
        <span>${new Date(rec.createdAt).toLocaleDateString()}</span>
        <span>${formatBytes(rec.size)}</span>
      </div>
    `;

    // Actions
    const actions = document.createElement('div');
    actions.className = 'card-actions';

    const playBtn = document.createElement('button');
    playBtn.className = 'btn btn-sm btn-accent';
    playBtn.innerHTML = `Open in Studio`;
    playBtn.onclick = () => {
      loadRecording(rec);
      switchTab('studio');
    };

    const dlBtn = document.createElement('button');
    dlBtn.className = 'btn btn-sm btn-secondary';
    dlBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/></svg>`;
    dlBtn.title = 'Download';
    dlBtn.onclick = async () => {
      try {
        if (rec.mimeType?.includes('mp4') || (rec.blob && await isFragmentedMp4(rec.blob))) {
          const mp4Blob = await convertWebmToMp4(rec.blob, () => {}, { duration: rec.duration });
          downloadBlob(mp4Blob, `${sanitizeTitle(rec.title)}.mp4`);
        } else {
          downloadBlob(rec.blob, `${sanitizeTitle(rec.title)}.webm`);
        }
      } catch (err) {
        console.warn('Direct library download fallback:', err);
        const ext = rec.mimeType?.includes('mp4') ? 'mp4' : 'webm';
        downloadBlob(rec.blob, `${sanitizeTitle(rec.title)}.${ext}`);
      }
    };

    const delBtn = document.createElement('button');
    delBtn.className = 'btn btn-sm btn-ghost';
    delBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/></svg>`;
    delBtn.title = 'Delete';
    delBtn.onclick = async () => {
      if (confirm(`Delete "${rec.title}"?`)) {
        await deleteRecording(rec.id);
        renderLibraryGrid();
        updateLibraryBadge();
      }
    };

    actions.appendChild(playBtn);
    actions.appendChild(dlBtn);
    actions.appendChild(delBtn);
    content.appendChild(actions);

    card.appendChild(content);
    grid.appendChild(card);
  });
}

async function updateLibraryBadge() {
  const all = await getAllRecordings();
  const badge = document.getElementById('library-count-badge');
  if (badge) badge.textContent = all.length;
}

// ================== UTILITY HELPERS ==================
function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}
