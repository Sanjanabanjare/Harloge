# HORLOGE — Scroll Animation Rendering

## Overview

HORLOGE features a cinematic, scroll-driven 3D watch animation on its homepage.

The animation is rendered in real time from the procedural 3D watch model, creating an interactive product visualization experience.

As visitors scroll, the watch opens layer by layer, its hands advance, and the bracelet moves with the assembly.

---

## Rendering Architecture

The animation supports two rendering modes.

### 1. Live 3D Rendering

The primary rendering mode uses the procedural watch model.

- Real-time 3D visualization
- Scroll-synchronized animation
- Animated watch components
- Dynamic camera positioning
- Layer-by-layer exploded views
- Bracelet movement
- Interactive presentation

**Source file**

`assets/js/watch3d.js`

**Rendering function**

`Watch3D.explodeScroll`

### 2. Fallback Frame Rendering

A pre-rendered image sequence provides an alternative when WebGL is unavailable or live rendering fails.

| Property | Specification |
|---|---|
| Frame count | 48 |
| Resolution | 1280 × 800 |
| Format | JPEG |
| Directory | `assets/frames/explode/` |
| Purpose | Rendering fallback |

---

## Project Structure

```text
HORLOGE/
├── assets/
│   ├── js/
│   │   └── watch3d.js
│   └── frames/
│       └── explode/
│           ├── frame-001.jpg
│           ├── frame-002.jpg
│           └── ...
│
└── scripts/
    └── render-frames/
        ├── render-all.js
        └── render-frames.html
```

---

## Regenerating Fallback Frames

Regenerate the image sequence whenever changes are made to the 3D watch model or animation configuration.

### Step 1 — Install Rendering Dependencies

```bash
npm install three@0.160.0 puppeteer-core
```

### Step 2 — Generate Frames

Set the path to your Chrome executable.

```bash
CHROME_PATH=/path/to/chrome node scripts/render-frames/render-all.js
```

### Step 3 — Review Generated Assets

The rendering script generates the image sequence in

```text
assets/frames/explode/
```

Generated files range from `frame-001.jpg` to `frame-048.jpg`.

---

## Rendering Workflow

The frame-generation script

1. Starts a local server.
2. Loads the rendering page in headless Chrome.
3. Initializes the Three.js watch scene.
4. Captures each animation frame.
5. Saves the generated JPEG sequence.

A separate application server is not required during frame generation.

---

## Animation Configuration

The live animation and fallback sequence share configuration defined in `assets/js/watch3d.js`.

| Configuration | Purpose |
|---|---|
| `Watch3D.FILM_CFG` | Watch animation configuration |
| `Watch3D.scrollPose` | Camera positioning and component movement |
| `Watch3D.scrollEase` | Animation progress and easing |

Updating the shared configuration helps maintain visual consistency between live rendering and fallback frames.

---

## Technology Stack

- Three.js
- WebGL
- JavaScript
- Puppeteer Core
- HTML Canvas

---

## Performance & Compatibility

The rendering system combines real-time visualization with pre-rendered fallback assets.

- Scroll-synchronized animation
- Shared animation configuration
- WebGL fallback support
- Pre-rendered JPEG sequence
- Headless browser rendering

---

**HORLOGE — Beyond Time**
