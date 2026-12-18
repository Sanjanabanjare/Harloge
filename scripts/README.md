# Scroll film — live render + fallback frames

The home page's scroll animation is rendered **live** from the 3D model
(`Watch3D.explodeScroll` in `assets/js/watch3d.js`): same pinned stage and
scroll mapping as before, the watch twists open layer by layer, the hands advance
with the scroll and the bracelet swings as the layers part.

`assets/frames/explode/` (48 JPEGs, 1280x800) is the **fallback** — used only if
WebGL is unavailable or the live render fails. Regenerate it after any change to
the model so the fallback matches the live shot:

1. `npm i three@0.160.0 puppeteer-core`   (one-time; in the project root or /tmp)
2. `CHROME_PATH=/path/to/chrome node scripts/render-frames/render-all.js`

The script serves the project itself (no server needed), loads
`render-frames.html` in headless Chrome with the local Three.js, and writes
`frame-001.jpg` … `frame-048.jpg`. The shot is defined once, in the model file:
`Watch3D.FILM_CFG` (watch config), `Watch3D.scrollPose` (camera + pose),
`Watch3D.scrollEase` (progress curve) — change it there and both paths follow.
