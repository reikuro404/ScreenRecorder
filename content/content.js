/**
 * ScreenStudio Pro - Content Script
 * Made By Reikuro404 (https://github.com/reikuro404)
 * Injects the floating interactive webcam bubble, control toolbar, and live drawing annotations.
 */

(() => {
  if (window.__screenstudio_injected) return;
  window.__screenstudio_injected = true;

  // Icons SVG dictionary
  const ICONS = {
    play: `<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 3 20 12 6 21 6 3"/></svg>`,
    pause: `<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><rect width="4" height="16" x="6" y="4" rx="1"/><rect width="4" height="16" x="14" y="4" rx="1"/></svg>`,
    square: `<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><rect width="16" height="16" x="4" y="4" rx="2"/></svg>`,
    mic: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/></svg>`,
    micOff: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="2" x2="22" y1="2" y2="22"/><path d="M18.89 13.23A7.12 7.12 0 0 0 19 12v-2"/><path d="M5 10v2a7 7 0 0 0 12 5"/><path d="M15 9.34V5a3 3 0 0 0-5.68-1.33"/><line x1="12" x2="12" y1="19" y2="22"/></svg>`,
    video: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m22 8-6 4 6 4V8Z"/><rect width="14" height="12" x="2" y="6" rx="2"/></svg>`,
    videoOff: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m2 2 20 20"/><path d="M10.66 6H14a2 2 0 0 1 2 2v2.34l1 1L22 8v8"/><rect width="14" height="12" x="2" y="6" rx="2"/></svg>`,
    pen: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>`,
    highlighter: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m9 11-6 6v3h3l6-6"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/></svg>`,
    arrow: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="7" x2="17" y1="17" y2="7"/><polyline points="7 7 17 7 17 17"/></svg>`,
    rect: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect width="18" height="18" x="3" y="3" rx="2"/></svg>`,
    circle: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/></svg>`,
    pointer: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m3 3 7.07 16.97 2.51-7.39 7.39-2.51L3 3z"/></svg>`,
    eraser: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"/><path d="M22 21H7"/></svg>`,
    undo: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>`,
    trash: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/></svg>`,
    grip: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="9" cy="12" r="1"/><circle cx="9" cy="5" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="15" cy="19" r="1"/></svg>`,
    flip: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M8 3H5a2 2 0 0 0-2 2v14c0 1.1.9 2 2 2h3"/><path d="M16 3h3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-3"/><line x1="12" x2="12" y1="2" y2="22"/></svg>`,
    close: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
    expand: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" x2="14" y1="3" y2="10"/><line x1="3" x2="10" y1="21" y2="14"/></svg>`,
    collapse: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/></svg>`
  };

  const COLOR_PALETTE = [
    '#ef4444', // Red
    '#3b82f6', // Blue
    '#10b981', // Emerald
    '#f59e0b', // Amber
    '#8b5cf6', // Purple
    '#ec4899', // Pink
    '#06b6d4', // Cyan
    '#ffffff', // White
    '#000000'  // Black
  ];

  // State
  let hostEl = null;
  let canvasEl = null;
  let ctx = null;
  let webcamBubbleEl = null;
  let webcamVideoEl = null;
  let webcamStream = null;
  let toolbarEl = null;
  let drawerEl = null;
  let eraserRingEl = null;
  let launcherEl = null;

  let activeTool = 'pointer';
  let activeColor = '#ef4444';
  let strokeWidth = 4;
  let eraserSize = 36;
  let isDrawing = false;
  let startX = 0;
  let startY = 0;
  let snapshot = null;
  let undoHistory = [];

  let isPaused = false;
  let isMuted = false;
  let isWebcamHidden = false;
  let isCollapsed = false;
  let showAnnotationDrawer = false;
  let hasWebcamPermission = false;

  let webcamConfig = {
    shape: 'circle',
    size: 'medium',
    border: 4,
    borderColor: '#3b82f6',
    mirror: true
  };

  let clickVisualizerHandler = null;
  let cursorSpotlightEl = null;

  function initClickVisualizer(enabled = true) {
    if (!enabled) return;

    if (!clickVisualizerHandler) {
      clickVisualizerHandler = (e) => {
        if (toolbarEl && toolbarEl.contains(e.target)) return;
        if (drawerEl && drawerEl.contains(e.target)) return;
        if (launcherEl && launcherEl.contains(e.target)) return;
        if (webcamBubbleEl && webcamBubbleEl.contains(e.target)) return;

        const ripple = document.createElement('div');
        ripple.className = 'screenstudio-click-ripple';
        ripple.style.left = `${e.clientX}px`;
        ripple.style.top = `${e.clientY}px`;
        document.documentElement.appendChild(ripple);

        setTimeout(() => {
          if (ripple.parentNode) ripple.parentNode.removeChild(ripple);
        }, 550);
      };
      window.addEventListener('mousedown', clickVisualizerHandler, true);
    }

    if (!cursorSpotlightEl) {
      cursorSpotlightEl = document.createElement('div');
      cursorSpotlightEl.className = 'screenstudio-cursor-spotlight';
      document.documentElement.appendChild(cursorSpotlightEl);

      window.addEventListener('mousemove', (e) => {
        if (!cursorSpotlightEl) return;
        cursorSpotlightEl.style.left = `${e.clientX}px`;
        cursorSpotlightEl.style.top = `${e.clientY}px`;
        cursorSpotlightEl.classList.add('visible');
      }, { passive: true });

      window.addEventListener('mouseleave', () => {
        if (cursorSpotlightEl) cursorSpotlightEl.classList.remove('visible');
      });
    }
  }

  // Initialize UI overlay when recording starts
  function initOverlay(initialConfig = {}) {
    if (document.getElementById('screenstudio-host')) return;

    // Enable live click ripple & cursor highlight by default unless disabled
    initClickVisualizer(initialConfig.showClickEffects !== false);

    if (initialConfig.webcamConfig) {
      webcamConfig = { ...webcamConfig, ...initialConfig.webcamConfig };
    }

    const mode = initialConfig.mode || 'screen';
    // STRICT check: ONLY open webcam if mode is 'both' or 'camera' AND enableWebcam is explicitly true!
    hasWebcamPermission = (mode === 'both' || mode === 'camera') && (initialConfig.enableWebcam === true);

    hostEl = document.createElement('div');
    hostEl.id = 'screenstudio-host';

    // 1. Fullscreen Canvas
    canvasEl = document.createElement('canvas');
    canvasEl.id = 'screenstudio-canvas';
    hostEl.appendChild(canvasEl);

    eraserRingEl = document.createElement('div');
    eraserRingEl.id = 'screenstudio-eraser-ring';
    eraserRingEl.style.width = `${eraserSize}px`;
    eraserRingEl.style.height = `${eraserSize}px`;
    hostEl.appendChild(eraserRingEl);

    // 2. Annotation Drawer
    drawerEl = createAnnotationDrawer();
    hostEl.appendChild(drawerEl);

    // 3. Discrete Launcher Pill (Shown when toolbar is minimized/hidden)
    launcherEl = createLauncherPill();
    hostEl.appendChild(launcherEl);

    // 4. Floating Toolbar (Can start hidden if user selected so)
    toolbarEl = createToolbar(hasWebcamPermission);
    const startWithToolbar = initialConfig.showToolbar !== false;
    if (!startWithToolbar) {
      toolbarEl.style.display = 'none';
      launcherEl.style.display = 'flex';
    }
    hostEl.appendChild(toolbarEl);

    // 5. Webcam Bubble: ONLY rendered if user explicitly enabled it!
    if (hasWebcamPermission) {
      webcamBubbleEl = createWebcamBubble();
      hostEl.appendChild(webcamBubbleEl);
    }

    document.body.appendChild(hostEl);

    initCanvas();
    makeDraggable(toolbarEl, toolbarEl.querySelector('.ssp-drag-handle'));

    if (hasWebcamPermission && webcamBubbleEl) {
      setupWebcamStream();
      makeDraggable(webcamBubbleEl, webcamBubbleEl);
    }
  }

  // Webcam Bubble Setup
  function createWebcamBubble() {
    const bubble = document.createElement('div');
    bubble.id = 'screenstudio-webcam-bubble';
    applyWebcamClasses(bubble);

    webcamVideoEl = document.createElement('video');
    webcamVideoEl.id = 'screenstudio-webcam-video';
    webcamVideoEl.autoplay = true;
    webcamVideoEl.muted = true;
    webcamVideoEl.playsInline = true;
    if (webcamConfig.mirror) webcamVideoEl.classList.add('mirrored');
    bubble.appendChild(webcamVideoEl);

    // Floating action buttons on webcam hover
    const actions = document.createElement('div');
    actions.className = 'ssp-webcam-actions';

    const flipBtn = document.createElement('button');
    flipBtn.className = 'ssp-bubble-btn';
    flipBtn.innerHTML = ICONS.flip;
    flipBtn.title = 'Mirror / Flip Camera';
    flipBtn.onclick = (e) => {
      e.stopPropagation();
      webcamConfig.mirror = !webcamConfig.mirror;
      webcamVideoEl.classList.toggle('mirrored', webcamConfig.mirror);
    };
    actions.appendChild(flipBtn);

    const closeBtn = document.createElement('button');
    closeBtn.className = 'ssp-bubble-btn ssp-bubble-close';
    closeBtn.innerHTML = ICONS.close;
    closeBtn.title = 'Hide Camera Bubble';
    closeBtn.onclick = (e) => {
      e.stopPropagation();
      bubble.style.display = 'none';
      isWebcamHidden = true;
      const camBtn = document.getElementById('ssp-btn-cam-toggle');
      if (camBtn) {
        camBtn.classList.add('muted');
        camBtn.innerHTML = ICONS.videoOff;
        camBtn.setAttribute('data-ssp-tooltip', 'Show Facecam Bubble');
      }
    };
    actions.appendChild(closeBtn);

    bubble.appendChild(actions);

    return bubble;
  }

  function applyWebcamClasses(el) {
    el.className = '';
    el.classList.add(`ssp-shape-${webcamConfig.shape}`);
    el.classList.add(`ssp-size-${webcamConfig.size}`);
    el.style.border = `${webcamConfig.border}px solid ${webcamConfig.borderColor}`;
  }

  async function setupWebcamStream() {
    // Only call getUserMedia if explicitly authorized
    if (!hasWebcamPermission) return;

    try {
      webcamStream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
        audio: false
      });
      if (webcamVideoEl) {
        webcamVideoEl.srcObject = webcamStream;
      }
    } catch (err) {
      // Host page permissions-policy or camera access may be restricted on third-party domains
      if (webcamBubbleEl) {
        webcamBubbleEl.style.display = 'none';
      }
    }
  }

  // Floating Control Toolbar
  function createToolbar(includeWebcamBtn = false) {
    const bar = document.createElement('div');
    bar.id = 'screenstudio-toolbar';

    // Drag Handle
    const drag = document.createElement('div');
    drag.className = 'ssp-drag-handle';
    drag.setAttribute('title', 'ScreenStudio Pro • Made By Reikuro404');
    drag.innerHTML = ICONS.grip;
    bar.appendChild(drag);

    // Recording Time Badge
    const timerBadge = document.createElement('div');
    timerBadge.className = 'ssp-timer-badge ssp-hide-on-collapse';
    timerBadge.id = 'ssp-timer-display';
    timerBadge.innerHTML = `<span class="ssp-rec-dot"></span><span id="ssp-timer-txt">00:00</span>`;
    bar.appendChild(timerBadge);

    // Pause / Resume Button
    const pauseBtn = document.createElement('button');
    pauseBtn.className = 'ssp-tool-btn ssp-hide-on-collapse';
    pauseBtn.id = 'ssp-btn-pause';
    pauseBtn.innerHTML = ICONS.pause;
    pauseBtn.setAttribute('data-ssp-tooltip', 'Pause Recording');
    pauseBtn.onclick = () => {
      isPaused = !isPaused;
      pauseBtn.innerHTML = isPaused ? ICONS.play : ICONS.pause;
      pauseBtn.setAttribute('data-ssp-tooltip', isPaused ? 'Resume Recording' : 'Pause Recording');
      timerBadge.classList.toggle('paused', isPaused);
      chrome.runtime.sendMessage({
        type: 'TOOLBAR_ACTION',
        payload: { action: isPaused ? 'pause' : 'resume' }
      });
    };
    bar.appendChild(pauseBtn);

    // Stop Button
    const stopBtn = document.createElement('button');
    stopBtn.className = 'ssp-tool-btn stop-btn';
    stopBtn.innerHTML = ICONS.square;
    stopBtn.setAttribute('data-ssp-tooltip', 'Finish & Edit Recording');
    stopBtn.onclick = () => {
      chrome.runtime.sendMessage({
        type: 'TOOLBAR_ACTION',
        payload: { action: 'stop' }
      });
    };
    bar.appendChild(stopBtn);

    const div1 = document.createElement('div');
    div1.className = 'ssp-divider ssp-hide-on-collapse';
    bar.appendChild(div1);

    // Mic Toggle
    const micBtn = document.createElement('button');
    micBtn.className = 'ssp-tool-btn ssp-hide-on-collapse';
    micBtn.id = 'ssp-btn-mic';
    micBtn.innerHTML = ICONS.mic;
    micBtn.setAttribute('data-ssp-tooltip', 'Mute Microphone');
    micBtn.onclick = () => {
      isMuted = !isMuted;
      micBtn.classList.toggle('muted', isMuted);
      micBtn.innerHTML = isMuted ? ICONS.micOff : ICONS.mic;
      micBtn.setAttribute('data-ssp-tooltip', isMuted ? 'Unmute Microphone' : 'Mute Microphone');
      chrome.runtime.sendMessage({
        type: 'TOOLBAR_ACTION',
        payload: { action: 'mute', data: { isMuted } }
      });
    };
    bar.appendChild(micBtn);

    // Webcam Toggle (ONLY present if user chose a webcam mode)
    if (includeWebcamBtn) {
      const camBtn = document.createElement('button');
      camBtn.className = 'ssp-tool-btn ssp-hide-on-collapse';
      camBtn.innerHTML = ICONS.video;
      camBtn.setAttribute('data-ssp-tooltip', 'Toggle Facecam Bubble');
      camBtn.onclick = () => {
        isWebcamHidden = !isWebcamHidden;
        if (webcamBubbleEl) {
          webcamBubbleEl.style.display = isWebcamHidden ? 'none' : 'flex';
        }
        camBtn.innerHTML = isWebcamHidden ? ICONS.videoOff : ICONS.video;
      };
      bar.appendChild(camBtn);
    }

    // Annotations Studio Toggle
    const drawBtn = document.createElement('button');
    drawBtn.className = 'ssp-tool-btn ssp-hide-on-collapse';
    drawBtn.id = 'ssp-btn-draw-toggle';
    drawBtn.innerHTML = ICONS.pen;
    drawBtn.setAttribute('data-ssp-tooltip', 'Drawing Tools');
    drawBtn.onclick = () => {
      showAnnotationDrawer = !showAnnotationDrawer;
      drawBtn.classList.toggle('active', showAnnotationDrawer);
      drawerEl.classList.toggle('visible', showAnnotationDrawer);
      if (showAnnotationDrawer) {
        const tbRect = bar.getBoundingClientRect();
        drawerEl.style.left = `${tbRect.left + tbRect.width / 2}px`;
        drawerEl.style.bottom = 'auto';
        drawerEl.style.top = `${Math.max(12, tbRect.top - 68)}px`;
        drawerEl.style.transform = 'translateX(-50%)';
        selectTool('pen');
      } else {
        selectTool('pointer');
      }
    };
    bar.appendChild(drawBtn);

    // Collapse Button
    const collapseBtn = document.createElement('button');
    collapseBtn.className = 'ssp-tool-btn';
    collapseBtn.innerHTML = ICONS.collapse;
    collapseBtn.setAttribute('data-ssp-tooltip', 'Minimize Toolbar');
    collapseBtn.onclick = () => {
      isCollapsed = !isCollapsed;
      bar.classList.toggle('collapsed', isCollapsed);
      collapseBtn.innerHTML = isCollapsed ? ICONS.expand : ICONS.collapse;
      collapseBtn.setAttribute('data-ssp-tooltip', isCollapsed ? 'Expand Toolbar' : 'Minimize Toolbar');
    };
    bar.appendChild(collapseBtn);

    // Hide Toolbar Button
    const hideBtn = document.createElement('button');
    hideBtn.className = 'ssp-tool-btn';
    hideBtn.innerHTML = ICONS.close;
    hideBtn.setAttribute('data-ssp-tooltip', 'Hide Toolbar (Alt+Shift+H)');
    hideBtn.onclick = () => {
      bar.style.display = 'none';
      if (drawerEl) drawerEl.classList.remove('visible');
      if (launcherEl) launcherEl.style.display = 'flex';
      chrome.runtime.sendMessage({
        type: 'TOOLBAR_ACTION',
        payload: { action: 'set_toolbar_visibility', data: { showToolbar: false } }
      }).catch(() => {});
    };
    bar.appendChild(hideBtn);

    return bar;
  }

  // Discrete Launcher Pill
  function createLauncherPill() {
    const pill = document.createElement('div');
    pill.id = 'screenstudio-toolbar-launcher';
    pill.setAttribute('title', 'Show Recording Toolbar (Alt+Shift+H)');
    pill.style.display = 'none';
    pill.innerHTML = `
      <span class="ssp-rec-dot"></span>
      <span id="ssp-launcher-timer">00:00</span>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="18 15 12 9 6 15"/></svg>
    `;

    pill.onclick = () => {
      toolbarEl.style.display = 'flex';
      pill.style.display = 'none';
      chrome.runtime.sendMessage({
        type: 'TOOLBAR_ACTION',
        payload: { action: 'set_toolbar_visibility', data: { showToolbar: true } }
      }).catch(() => {});
    };

    return pill;
  }

  // Annotation Sub-Drawer
  function createAnnotationDrawer() {
    const drawer = document.createElement('div');
    drawer.id = 'screenstudio-annotation-drawer';

    const tools = [
      { id: 'pointer', icon: ICONS.pointer, label: 'Mouse Cursor' },
      { id: 'pen', icon: ICONS.pen, label: 'Pen' },
      { id: 'highlighter', icon: ICONS.highlighter, label: 'Highlighter' },
      { id: 'arrow', icon: ICONS.arrow, label: 'Arrow' },
      { id: 'rect', icon: ICONS.rect, label: 'Rectangle' },
      { id: 'circle', icon: ICONS.circle, label: 'Circle' },
      { id: 'eraser', icon: ICONS.eraser, label: 'Eraser' }
    ];

    tools.forEach(t => {
      const b = document.createElement('button');
      b.className = `ssp-tool-btn ${t.id === activeTool ? 'active' : ''}`;
      b.id = `ssp-tool-${t.id}`;
      b.innerHTML = t.icon;
      b.setAttribute('data-ssp-tooltip', t.label);
      b.onclick = () => selectTool(t.id);
      drawer.appendChild(b);
    });

    const div = document.createElement('div');
    div.className = 'ssp-divider';
    drawer.appendChild(div);

    // Colors
    const swatches = document.createElement('div');
    swatches.className = 'ssp-color-swatches';
    COLOR_PALETTE.forEach(c => {
      const dot = document.createElement('div');
      dot.className = `ssp-color-dot ${c === activeColor ? 'active' : ''}`;
      dot.style.background = c;
      dot.onclick = () => {
        activeColor = c;
        swatches.querySelectorAll('.ssp-color-dot').forEach(d => d.classList.remove('active'));
        dot.classList.add('active');
      };
      swatches.appendChild(dot);
    });
    drawer.appendChild(swatches);

    const div2 = document.createElement('div');
    div2.className = 'ssp-divider';
    drawer.appendChild(div2);

    // Undo
    const undoBtn = document.createElement('button');
    undoBtn.className = 'ssp-tool-btn';
    undoBtn.innerHTML = ICONS.undo;
    undoBtn.setAttribute('data-ssp-tooltip', 'Undo Last Stroke');
    undoBtn.onclick = handleUndo;
    drawer.appendChild(undoBtn);

    // Clear
    const clearBtn = document.createElement('button');
    clearBtn.className = 'ssp-tool-btn';
    clearBtn.innerHTML = ICONS.trash;
    clearBtn.setAttribute('data-ssp-tooltip', 'Clear Canvas');
    clearBtn.onclick = handleClear;
    drawer.appendChild(clearBtn);

    return drawer;
  }

  function selectTool(tool) {
    activeTool = tool;
    drawerEl.querySelectorAll('.ssp-tool-btn').forEach(b => b.classList.remove('active'));
    const btn = drawerEl.querySelector(`#ssp-tool-${tool}`);
    if (btn) btn.classList.add('active');

    if (tool === 'pointer') {
      canvasEl.classList.remove('interactive', 'cursor-pen', 'cursor-eraser');
      eraserRingEl.style.display = 'none';
    } else if (tool === 'eraser') {
      canvasEl.classList.add('interactive', 'cursor-eraser');
      canvasEl.classList.remove('cursor-pen');
      eraserRingEl.style.display = 'block';
    } else {
      canvasEl.classList.add('interactive', 'cursor-pen');
      canvasEl.classList.remove('cursor-eraser');
      eraserRingEl.style.display = 'none';
    }
  }

  // Annotation Canvas Logic
  function initCanvas() {
    ctx = canvasEl.getContext('2d');

    const resize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      let temp = null;
      if (canvasEl.width > 0 && canvasEl.height > 0) {
        temp = ctx.getImageData(0, 0, canvasEl.width, canvasEl.height);
      }
      canvasEl.width = w;
      canvasEl.height = h;
      if (temp) ctx.putImageData(temp, 0, 0);
    };

    window.addEventListener('resize', resize);
    resize();

    // Canvas Mouse Events
    canvasEl.addEventListener('mousedown', startDrawing);
    canvasEl.addEventListener('mousemove', draw);
    window.addEventListener('mouseup', stopDrawing);
    canvasEl.addEventListener('mousemove', (e) => {
      if (activeTool === 'eraser') {
        eraserRingEl.style.left = `${e.clientX}px`;
        eraserRingEl.style.top = `${e.clientY}px`;
      }
    });
  }

  function saveState() {
    if (undoHistory.length >= 20) undoHistory.shift();
    undoHistory.push(ctx.getImageData(0, 0, canvasEl.width, canvasEl.height));
  }

  function startDrawing(e) {
    if (activeTool === 'pointer') return;
    isDrawing = true;
    startX = e.clientX;
    startY = e.clientY;
    saveState();
    snapshot = ctx.getImageData(0, 0, canvasEl.width, canvasEl.height);

    ctx.beginPath();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (activeTool === 'highlighter') {
      ctx.globalAlpha = 0.35;
      ctx.lineWidth = strokeWidth * 3.5;
      ctx.strokeStyle = activeColor;
      ctx.moveTo(startX, startY);
    } else if (activeTool === 'pen') {
      ctx.globalAlpha = 1.0;
      ctx.lineWidth = strokeWidth;
      ctx.strokeStyle = activeColor;
      ctx.moveTo(startX, startY);
    } else if (activeTool === 'eraser') {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.beginPath();
      ctx.arc(startX, startY, eraserSize / 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function draw(e) {
    if (!isDrawing) return;
    const curX = e.clientX;
    const curY = e.clientY;

    if (activeTool === 'pen' || activeTool === 'highlighter') {
      ctx.lineTo(curX, curY);
      ctx.stroke();
    } else if (activeTool === 'eraser') {
      ctx.beginPath();
      ctx.arc(curX, curY, eraserSize / 2, 0, Math.PI * 2);
      ctx.fill();
    } else if (activeTool === 'rect' || activeTool === 'circle' || activeTool === 'arrow') {
      ctx.putImageData(snapshot, 0, 0);
      ctx.globalAlpha = 1.0;
      ctx.lineWidth = strokeWidth;
      ctx.strokeStyle = activeColor;

      if (activeTool === 'rect') {
        const w = curX - startX;
        const h = curY - startY;
        ctx.strokeRect(startX, startY, w, h);
      } else if (activeTool === 'circle') {
        const rx = Math.abs(curX - startX) / 2;
        const ry = Math.abs(curY - startY) / 2;
        const cx = startX + (curX - startX) / 2;
        const cy = startY + (curY - startY) / 2;
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (activeTool === 'arrow') {
        drawArrow(ctx, startX, startY, curX, curY, strokeWidth);
      }
    }
  }

  function stopDrawing() {
    if (!isDrawing) return;
    isDrawing = false;
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1.0;
  }

  function drawArrow(context, fromx, fromy, tox, toy, width) {
    const headlen = 16 + width;
    const angle = Math.atan2(toy - fromy, tox - fromx);

    context.beginPath();
    context.moveTo(fromx, fromy);
    context.lineTo(tox, toy);
    context.stroke();

    context.beginPath();
    context.moveTo(tox, toy);
    context.lineTo(tox - headlen * Math.cos(angle - Math.PI / 6), toy - headlen * Math.sin(angle - Math.PI / 6));
    context.lineTo(tox - headlen * Math.cos(angle + Math.PI / 6), toy - headlen * Math.sin(angle + Math.PI / 6));
    context.closePath();
    context.fillStyle = context.strokeStyle;
    context.fill();
  }

  function handleUndo() {
    if (undoHistory.length > 0) {
      const prev = undoHistory.pop();
      ctx.putImageData(prev, 0, 0);
    } else {
      ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
    }
  }

  function handleClear() {
    saveState();
    ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
  }

  // Draggable Helper
  function makeDraggable(element, handle) {
    let isDragging = false;
    let offset = { x: 0, y: 0 };

    handle.addEventListener('mousedown', (e) => {
      if (e.target.closest('button')) return;
      isDragging = true;
      const rect = element.getBoundingClientRect();
      offset.x = e.clientX - rect.left;
      offset.y = e.clientY - rect.top;
      e.preventDefault();
    });

    window.addEventListener('mousemove', (e) => {
      if (!isDragging) return;
      const x = Math.max(10, Math.min(window.innerWidth - element.offsetWidth - 10, e.clientX - offset.x));
      const y = Math.max(10, Math.min(window.innerHeight - element.offsetHeight - 10, e.clientY - offset.y));
      element.style.left = `${x}px`;
      element.style.top = `${y}px`;
      element.style.bottom = 'auto';
      element.style.right = 'auto';
      element.style.transform = 'none';
    });

    window.addEventListener('mouseup', () => {
      isDragging = false;
    });
  }

  function cleanup() {
    if (clickVisualizerHandler) {
      window.removeEventListener('mousedown', clickVisualizerHandler, true);
      clickVisualizerHandler = null;
    }
    if (cursorSpotlightEl && cursorSpotlightEl.parentNode) {
      cursorSpotlightEl.parentNode.removeChild(cursorSpotlightEl);
      cursorSpotlightEl = null;
    }
    if (webcamStream) {
      webcamStream.getTracks().forEach(t => t.stop());
      webcamStream = null;
    }
    if (hostEl && hostEl.parentNode) {
      hostEl.parentNode.removeChild(hostEl);
      hostEl = null;
    }
    toolbarEl = null;
    drawerEl = null;
    launcherEl = null;
    webcamBubbleEl = null;
    webcamVideoEl = null;
  }

  // Global Shortcut: Alt+Shift+H to toggle toolbar visibility
  window.addEventListener('keydown', (e) => {
    if (e.altKey && e.shiftKey && (e.key === 'H' || e.key === 'h')) {
      if (toolbarEl && launcherEl) {
        const isHidden = toolbarEl.style.display === 'none';
        toolbarEl.style.display = isHidden ? 'flex' : 'none';
        launcherEl.style.display = isHidden ? 'none' : 'flex';
        if (!isHidden && drawerEl) drawerEl.classList.remove('visible');
        chrome.runtime.sendMessage({
          type: 'TOOLBAR_ACTION',
          payload: { action: 'set_toolbar_visibility', data: { showToolbar: isHidden } }
        }).catch(() => {});
      }
    }
  });

  // Listen for Background Messages
  chrome.runtime.onMessage.addListener((msg) => {
    switch (msg.type) {
      case 'RECORDING_STATE_CHANGED':
        if (msg.state.status === 'recording' || msg.state.status === 'paused') {
          initOverlay(msg.state.settings);
        } else if (msg.state.status === 'idle') {
          cleanup();
        }
        break;

      case 'TOOLBAR_TIME_UPDATE':
        const timerTxt = document.getElementById('ssp-timer-txt');
        const launcherTimer = document.getElementById('ssp-launcher-timer');
        if (msg.payload.seconds !== undefined) {
          const m = Math.floor(msg.payload.seconds / 60);
          const s = msg.payload.seconds % 60;
          const formatted = `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
          if (timerTxt) timerTxt.textContent = formatted;
          if (launcherTimer) launcherTimer.textContent = formatted;
        }
        break;

      case 'UPDATE_WEBCAM_STYLE':
        webcamConfig = { ...webcamConfig, ...msg.config };
        if (webcamBubbleEl) applyWebcamClasses(webcamBubbleEl);
        if (webcamVideoEl) webcamVideoEl.classList.toggle('mirrored', webcamConfig.mirror);
        break;

      case 'CLEANUP_RECORDING_WIDGETS':
        cleanup();
        break;
    }
  });

  // Check initial state
  chrome.runtime.sendMessage({ type: 'GET_RECORDING_STATE' }, (state) => {
    if (state && (state.status === 'recording' || state.status === 'paused')) {
      initOverlay(state.settings);
    }
  });
})();
