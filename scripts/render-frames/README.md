# HORLOGE — Scroll Animation Rendering

## Overview

HORLOGE features a cinematic, scroll-driven 3D watch animation on the homepage.

The animation is rendered live from the procedural 3D watch model. As visitors scroll, the watch opens layer by layer, its hands advance, and the bracelet moves with the assembly.

## Rendering Architecture

### Live 3D Rendering

The primary animation uses `Watch3D.explodeScroll` in `assets/js/watch3d.js`.

Features include

- Real-time 3D rendering
- Scroll-synchronized animation
- Layer-by-layer watch assembly visualization
- Animated watch hands
- Dynamic bracelet movement
- Camera and pose transitions

### Fallback Frame Rendering

The fallback sequence is used when WebGL is unavailable or live rendering fails.

| Specification | Value |
|---|---|
| Frame count | 48 |
| Resolution | 1280 × 800 |
| Format | JPEG |
| Asset directory | `assets/frames/explode/` |

## Regenerating Fallback Frames

Regenerate the fallback frames after modifying the 3D watch model or animation configuration.

### 1. Install Dependencies

```bash
npm install three@0.160.0 puppeteer-core
```

### 2. Generate Frames

Provide the path to your Chrome executable.

```bash
CHROME_PATH=/path/to/chrome node scripts/render-frames/render-all.js
```

### 3. Generated Assets

The rendering script produces the following image sequence.

```text
assets/frames/explode/
├── frame-001.jpg
├── frame-002.jpg
├── ...
└── frame-048.jpg
```

## Rendering Workflow

The frame-generation script

1. Starts a local server.
2. Opens the rendering page in headless Chrome.
3. Initializes the Three.js watch scene.
4. Captures each animation frame.
5. Saves the JPEG sequence.

A separate application server is not required.

## Shared Animation Configuration

The live animation and fallback frames share configuration defined in `assets/js/watch3d.js`.

| Configuration | Purpose |
|---|---|
| `Watch3D.FILM_CFG` | Watch animation configuration |
| `Watch3D.scrollPose` | Camera positioning and watch pose |
| `Watch3D.scrollEase` | Animation progress and easing |

Updating the shared configuration and regenerating the fallback frames helps maintain visual consistency across rendering modes.

---

**HORLOGE — Beyond Time**
