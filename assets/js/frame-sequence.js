/* ============================================================================
   FrameSequence — Apple-style scroll-scrubbed image sequence (one component).

   How it works: N pre-rendered frames live on disk. A tall scroll container
   (~400vh) holds a sticky full-screen <canvas>. As the user scrolls through
   the container we map scroll progress -> frame index and paint that frame.
   Painting happens only inside requestAnimationFrame, and only when the
   frame index actually changed — never directly in the scroll handler.

   ----------------------------------------------------------------------------
   SCROLL → FRAME MAPPING  (read this to adjust the speed)
   ----------------------------------------------------------------------------
   progress p = clamp((scrollY - stageTop) / (stageHeight - viewportHeight), 0, 1)
   frame    = round(p * (frameCount - 1))

   • p = 0 (stage just entered) → first frame (assembled watch)
   • p = 1 (stage about to leave) → last frame (fully exploded)

   TO CHANGE THE SPEED: change the stage height in CSS (.explode-stage).
     - Feels too FAST (frames whip by)?  Make the stage TALLER
       (e.g. 400vh → 650vh). Same frames, more scroll distance each.
     - Feels too SLOW (draggy)?          Make the stage SHORTER
       (e.g. 400vh → 250vh).
   Frame COUNT only affects smoothness (more frames = silkier), not speed.
   ========================================================================== */
(function (global) {
  'use strict';

  function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }

  function FrameSequence(opts) {
    this.stage   = opts.stage;                 // tall scroll container element
    this.canvas  = opts.canvas;                // sticky <canvas>
    this.count   = opts.count;                 // total frames on disk
    this.file    = opts.file;                  // fn(i) -> url for frame i (0-based)
    this.loader  = opts.loader || null;        // loading overlay element (optional)
    this.onProgress = opts.onProgress || null; // fn(p) — progress bar, captions…
    this.mobileStep = opts.mobileStep || 2;    // stride under 768px
    this.reduced = window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.ctx = this.canvas.getContext('2d');
    this.frames = [];      // HTMLImageElements in playback order
    this.target = -1;      // frame index the scroll wants
    this.current = -2;     // frame index currently painted
    this.scrollQueued = false;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
  }

  /* Which frame files to load (mobile loads every Nth frame). */
  FrameSequence.prototype._playlist = function () {
    var step = (window.innerWidth < 768) ? this.mobileStep : 1;
    var list = [];
    for (var i = 0; i < this.count; i += step) list.push(i);
    // always end on the true last frame so the payoff is exact
    if (list[list.length - 1] !== this.count - 1) list.push(this.count - 1);
    return list;
  };

  /* Preload every frame; update the loader; resolve with Image elements. */
  FrameSequence.prototype._preload = function (list) {
    var self = this;
    var done = 0;
    var pct = this.loader ? this.loader.querySelector('[data-pct]') : null;
    var bar = this.loader ? this.loader.querySelector('[data-bar]') : null;
    function tick() {
      done++;
      var p = done / list.length;
      if (pct) pct.textContent = Math.round(p * 100) + '%';
      if (bar) bar.style.transform = 'scaleX(' + p.toFixed(3) + ')';
    }
    return Promise.all(list.map(function (fi) {
      return new Promise(function (resolve) {
        var im = new Image();
        var finish = function () { tick(); resolve(im); };
        im.onload = function () {
          // decode off-thread so the first paint doesn't jank
          if (im.decode) im.decode().then(finish, finish); else finish();
        };
        im.onerror = finish; // never hang the sequence on one bad frame
        im.src = self.file(fi);
      });
    }));
  };

  /* Size the backing store to the viewport (cover) — keeps frame aspect. */
  FrameSequence.prototype._fit = function () {
    var w = this.canvas.clientWidth || window.innerWidth;
    var h = this.canvas.clientHeight || window.innerHeight;
    var bw = Math.round(w * this.dpr), bh = Math.round(h * this.dpr);
    if (this.canvas.width !== bw || this.canvas.height !== bh) {
      this.canvas.width = bw; this.canvas.height = bh;
      this.current = -2; // force repaint at the new size
    }
  };

  /* Paint one frame with "cover" math: fill the canvas, keep aspect ratio. */
  FrameSequence.prototype._draw = function (img) {
    var cw = this.canvas.width, ch = this.canvas.height;
    var iw = img.naturalWidth || cw, ih = img.naturalHeight || ch;
    var s = Math.max(cw / iw, ch / ih);
    var dw = iw * s, dh = ih * s;
    this.ctx.drawImage(img, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
  };

  /* Scroll → frame index. Called from rAF after a scroll, never in it. */
  FrameSequence.prototype._measure = function () {
    var r = this.stage.getBoundingClientRect();
    var total = Math.max(1, r.height - window.innerHeight);
    var p = clamp01(-r.top / total);
    this.target = Math.round(p * (this.frames.length - 1));
    if (this.onProgress) this.onProgress(p);
  };

  FrameSequence.prototype.init = function () {
    var self = this;
    this._fit();

    return this._preload(this._playlist()).then(function (imgs) {
      self.frames = imgs.filter(function (im) { return im.naturalWidth > 0; });
      if (!self.frames.length) { self._fail(); return self; }
      if (self.loader) self.loader.style.display = 'none';

      if (self.reduced) {
        // Reduced motion: one static frame (the fully-exploded payoff),
        // no scroll listener, no rAF loop.
        self._draw(self.frames[self.frames.length - 1]);
        if (self.onProgress) self.onProgress(1);
        window.addEventListener('resize', function () {
          self._fit(); self._draw(self.frames[self.frames.length - 1]);
        });
        return self;
      }

      window.addEventListener('scroll', function () { self.scrollQueued = true; }, { passive: true });
      window.addEventListener('resize', function () { self._fit(); });
      self._measure(); // paint the correct frame immediately

      (function tick() {
        requestAnimationFrame(tick);
        if (document.hidden) return;
        if (self.scrollQueued) { self.scrollQueued = false; self._measure(); }
        // Repaint ONLY when the frame index actually changed:
        if (self.target !== self.current && self.target >= 0) {
          self.current = self.target;
          self._draw(self.frames[self.current]);
        }
      })();
      return self;
    });
  };

  /* Total load failure: hide the canvas, the static legend below still
     carries the content. */
  FrameSequence.prototype._fail = function () {
    if (this.loader) {
      this.loader.innerHTML = '<span>Animation unavailable offline.</span>';
    }
    this.canvas.style.display = 'none';
  };

  global.FrameSequence = FrameSequence;
})(window);
