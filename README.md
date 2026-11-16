# ScreenStudio Pro - Professional Screen & Camera Recorder (Chrome Extension)

> **Made By [Reikuro404](https://github.com/reikuro404)**  
> GitHub: [https://github.com/reikuro404](https://github.com/reikuro404)

[![Made By Reikuro404](https://img.shields.io/badge/Made%20By-Reikuro404-blue?style=for-the-badge&logo=github)](https://github.com/reikuro404)
[![GitHub](https://img.shields.io/badge/GitHub-reikuro404-181717?style=for-the-badge&logo=github)](https://github.com/reikuro404)

ScreenStudio Pro is a professional, full-featured Screen & Camera Recorder built natively as a **Google Chrome Extension (Manifest V3)**. Inspired by the advanced capabilities of FreeTools, it provides full offline, hardware-accelerated screen recording, floating webcam bubbles, live drawing annotations, dual-audio mixing, in-browser MP4 muxing, a precision video trimmer, and persistent local storage.

---

## 🌟 Key Features

### 1. 🎥 Versatile Recording Modes
- **Screen + Camera (PiP / Picture-in-Picture)**: Capture desktop, browser window, or app with a real-time floating webcam bubble composited onto the video.
- **Screen Only**: Crisp desktop capture with optional system audio.
- **Current Active Tab**: Seamless tab-specific recording with browser audio loopback.
- **Camera Only**: High-definition webcam recording studio.

### 2. 🫧 Floating Draggable Webcam Bubble
- **Customizable Geometries**:
  - `Circle` (Classic rounded bubble)
  - `Squircle` (Smooth modern rounded square)
  - `Square` (Sharp geometric profile)
  - `16:9 Rect` (Widescreen video box)
- **Size Presets**: Small (160px), Medium (240px), Large (320px), Extra Large (400px).
- **Custom Accent Borders**: Blue (`#3b82f6`), Emerald (`#10b981`), Rose (`#ef4444`), Amber (`#f59e0b`), Purple (`#8b5cf6`), Cyan (`#06b6d4`), and White (`#ffffff`).
- **Mirror / Flip**: One-click horizontal flip for a natural webcam mirror view.
- **Draggable**: Drag anywhere on the screen with smooth position updates.

### 3. 🎙️ Dual-Channel Audio Mixing
- **Microphone**: High-fidelity capture with Web Audio API noise suppression, acoustic echo cancellation, and auto-gain control.
- **System / Tab Audio**: Full system and tab sound mixing.
- **Live VU Meter**: Reactive audio level visualizer showing microphone volume in real time.
- **Instant Mute / Unmute**: Toggle microphone on the fly from the floating toolbar without interrupting video capture.

### 4. ✏️ Floating Toolbar & Fullscreen Drawing Annotations
- Injected into active web pages without interfering with page content.
- **Live Toolbar**:
  - Blinking recording indicator with live timer (`00:00:00`).
  - Pause & Resume.
  - Finish & Stop button.
  - Mic & Webcam toggles.
  - Collapsible micro-pill to minimize screen clutter.
- **Annotation Tools**:
  - `Pen`: Smooth anti-aliased freehand drawing.
  - `Highlighter`: Fluorescent semi-transparent highlighter marker.
  - `Arrow`: Pointed pointer arrows.
  - `Rectangle & Circle`: Geometric shapes.
  - `Eraser`: Real-time cursor eraser ring.
  - `Undo` & `Clear All`.
  - 9-color vibrant palette + stroke width slider.

### 5. ✂️ Built-in Video Trimmer & Canvas Framing Studio
- Custom HTML5 Video Player with playback speeds (`0.5x`, `1.0x`, `1.25x`, `1.5x`, `2.0x`).
- **Dual-handle interactive range scrubber**: Set custom start and end cut points.
- **Screen Studio Canvas Framing**:
  - 5 High-end background gradients: Midnight Mesh, Sunset Glow, Cyberpunk, Emerald Luxe, Modern Slate.
  - Interactive padding (0, 32px, 56px) and corner radius (0, 16px, 28px).
  - Deep blurred drop shadow effect with live preview and frame-accurate video rendering.

### 6. 🚀 Universal Export & Sharing Suite (Zero Server Required)
- **WhatsApp-Optimized MP4**: Faststart, non-fragmented standard MP4 with H.264 video and AAC audio.
- **WhatsApp & Discord Compressor (< 16MB)**: 1-click preset that automatically adjusts bitrates and scales to 720p HD so videos fit under messaging file size limits.
- **Animated GIF Export**: Pure client-side animated GIF generator (GIF89a with Netscape looping) perfect for GitHub PRs, Slack, and Jira tickets.
- **Instant WebM Download**: Raw zero-latency stream download.
- **Snapshot Extractor & Clipboard**: Capture full-resolution PNG frames and paste directly into Slack/Docs.
- **Direct Social & Messaging Sharing**: Native OS share sheet integration (`navigator.share`) and 1-click WhatsApp Web launch.

### 7. 🖱️ Live Click Ripples & Cursor Spotlight
- Animated expanding pulse rings on mouse clicks so viewers never lose track of actions.
- Translucent cursor spotlight halo following the mouse pointer.
- Toggleable from the extension popup and settings page.

### 7. 🗄️ Local IndexedDB Recording Library
- All recordings are safely stored in browser IndexedDB (supporting multi-gigabyte video blobs).
- Never lose a recording if a tab is accidentally closed.
- Browse, replay, rename, or delete past recordings anytime.

---

## ⌨️ Global Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Alt + Shift + R` | **Start / Stop Recording** |
| `Alt + Shift + P` | **Pause / Resume Recording** |

*(You can customize these shortcuts at `chrome://extensions/shortcuts`)*

---

## 🛠️ Installation Guide

1. Open Google Chrome (or any Chromium browser like Brave, Edge, Opera).
2. Navigate to `chrome://extensions/` in your address bar.
3. Enable **Developer mode** via the toggle switch in the top-right corner.
4. Click the **Load unpacked** button in the top-left.
5. Select this folder: `C:\My Projects\ScreenRecorder`.
6. Pin **ScreenStudio Pro** to your Chrome toolbar for 1-click access!

---

## 📁 Project Architecture

```
ScreenRecorder/
├── manifest.json            # Chrome Extension Manifest V3 configuration
├── background/
│   └── service-worker.js    # Background state manager, badge timer, shortcut relay
├── content/
│   ├── content.js           # Injected floating toolbar, webcam bubble, drawing canvas
│   └── content.css          # Injected UI styles and animations
├── popup/
│   ├── popup.html           # 1-Click launcher UI & quick configuration
│   ├── popup.css            # Dark mode glassmorphic styling
│   └── popup.js             # Mode selection, live mic visualizer, preferences
├── studio/
│   ├── studio.html          # Full workspace: Live compositing, Video player, Trimmer, Library
│   ├── studio.css           # Studio dark aesthetic
│   └── studio.js            # Video compositor, MediaRecorder engine, Export suite
├── options/
│   ├── options.html         # Settings & options page
│   ├── options.css          # Settings styling
│   └── options.js           # IndexedDB storage calculator & preference persistence
├── lib/
│   ├── db.js                # IndexedDB storage engine for recordings & metadata
│   ├── mp4-muxer.js         # Pure JS ISO-BMFF MP4 container builder & WebCodecs transcoder
│   └── lucide-icons.js      # Crisp vector icons SVG library
└── icons/
    ├── icon16.png
    ├── icon32.png
    ├── icon48.png
    └── icon128.png
```

---

## 🔒 Privacy & Offline First

ScreenStudio Pro operates **100% locally on your computer**:
- No external network requests.
- No analytics or tracking.
- All recordings are saved in your browser's private local IndexedDB.

---

## 👨‍💻 Author & Credits

**Made By [Reikuro404](https://github.com/reikuro404)**
- **GitHub**: [https://github.com/reikuro404](https://github.com/reikuro404)
- **Profile**: [@reikuro404](https://github.com/reikuro404)
