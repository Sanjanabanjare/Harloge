/* HORLOGE 3D — procedural Swiss-luxury wristwatch built with Three.js.
   No external model: every component is generated geometry with PBR
   materials, image-based studio lighting, and a small physics layer
   (link-chain bracelet, escapement beat, balance wheel, rotor).

   Public API is unchanged: supported / _three / _scene / _size /
   buildWatch / setExplode / cinematicHero / explodeScroll / hero /
   viewer / exploded. buildWatch() additionally returns update(dt),
   setClockOffset(sec) and setLive(on). */
/* ==========================================================================
   Pure helpers — no THREE dependency, so the bracelet layout and the link
   physics can be unit-tested in plain Node.
   ========================================================================== */
const TAU = Math.PI * 2;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/* Bracelet centre-line, defined by hinge angles so that no two neighbouring
   links ever fold more than `maxDeg`. Returns the pivot positions [[y,z],…]
   and the heading θ of every chord. Chords are exactly `pitch` long.
   Rx(θ) takes +Z to (0,-sinθ,cosθ), hence dy = -p·sinθ, dz = p·cosθ.       */
function braceArc(p0, theta0Deg, stepsDeg, pitch) {
  const piv = [p0.slice()], th = [];
  let t = theta0Deg * Math.PI / 180;
  for (let k = 0; k < stepsDeg.length + 1; k++) {
    th.push(t);
    const a = piv[piv.length - 1];
    piv.push([a[0] - pitch * Math.sin(t), a[1] + pitch * Math.cos(t)]);
    if (k < stepsDeg.length) t += stepsDeg[k] * Math.PI / 180;
  }
  piv.pop();                      // last chord only exists to orient the clasp node
  th.pop();
  th.push(th[th.length - 1]);
  return { piv, th };
}

/* ---- Link-chain physics ------------------------------------------------
   Each hinge is a damped torsion spring with a little bending stiffness
   toward its neighbours. It is driven by the *deviation* of the effective
   gravity (gravity minus the acceleration of the strap root, D'Alembert)
   from the pose the bracelet was designed in. Static torque on hinge k is
   τ ∝ -(Δg · n_k): a force along the link normal bends the chain.        */
function makeChain(thetas, mirrorZ) {
  const n = thetas.length;
  const nrm = thetas.map(th => [0, Math.cos(th), (mirrorZ ? -1 : 1) * Math.sin(th)]);
  return { n, d: new Float64Array(n), v: new Float64Array(n), nrm, hop: new Float64Array(n) };
}
const CHAIN = { w0: 10, zeta: 0.15, couple: 38, gain: 0.16, lim: 0.20 };
function chainStep(ch, dg, dt) {
  const n = ch.n, d = ch.d, v = ch.v;
  const SUB = 1 / 120;
  let rem = Math.min(dt, 0.1);
  while (rem > 1e-6) {
    const h = Math.min(SUB, rem); rem -= h;
    for (let k = 0; k < n; k++) {
      const nr = ch.nrm[k];
      const w = (n - k) / n;                                   // more mass hangs below the root
      const target = -CHAIN.gain * w * (dg[0] * nr[0] + dg[1] * nr[1] + dg[2] * nr[2]);
      const prev = k > 0 ? d[k - 1] : 0, next = k < n - 1 ? d[k + 1] : d[k];
      const acc = CHAIN.w0 * CHAIN.w0 * (target - d[k]) - 2 * CHAIN.zeta * CHAIN.w0 * v[k]
                + CHAIN.couple * (prev + next - 2 * d[k]);
      v[k] += acc * h;
    }
    for (let k = 0; k < n; k++) {
      d[k] += v[k] * h;
      if (d[k] > CHAIN.lim) { d[k] = CHAIN.lim; v[k] = 0; }
      else if (d[k] < -CHAIN.lim) { d[k] = -CHAIN.lim; v[k] = 0; }
    }
  }
}

/* Mechanical seconds hand: 8 beats/s (28,800 vph) with a tiny damped
   overshoot on every beat — looks like a real escapement, not a CSS spin. */
function tickSeconds(sec) {
  const b = sec * 8, fl = Math.floor(b), fr = b - fl;
  const e = 1 - Math.exp(-16 * fr) * Math.cos(34 * fr);
  return (fl + e) / 8;
}

/* Gear outline with n teeth (for the visible movement). */
function gearOutline(rIn, rOut, teeth) {
  const pts = [], steps = teeth * 4;
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * TAU, ph = i % 4;
    const r = (ph === 1 || ph === 2) ? rOut : rIn;
    pts.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  return pts;
}

export const Watch3D = {
  _t: null,
  reduced: () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches,

  /* The scroll film ("Noir Lune" in rose gold). Shared by the live scroll
     stage and by scripts/render-frames so both always match. */
  FILM_CFG: { case: 0xe3a587, strap: 0xe3a587, dial: 0x0a0a0c, hands: 'gold', bracelet: true, moon: true },
  FINISHES: { steel:0xd7d9de, rose:0xe3a587, gold:0xdcb86a, titanium:0x9aa0a8, black:0x1a1a1c },
  DIALS:    { black:0x0a0a0c, champagne:0xd9c28f, blue:0x14304a, ivory:0xece2cc, green:0x1e3a2a },
  LEATHERS: { brown:0x3a2a1c, black:0x17171a, tan:0x8a5a34, navy:0x1d2a44 },
  /* merge configurator choices into a watch cfg; keeps chrono/moon/diver/etc. */
  resolveCfg(base, o){
    const c = Object.assign({}, base || {}); o = o || {};
    const num = (tbl, v) => typeof v === 'number' ? v : tbl[v];
    if(o.finish != null){ const k = num(this.FINISHES, o.finish); if(k != null){ c.case = k; c.hands = (k === this.FINISHES.rose || k === this.FINISHES.gold) ? 'gold' : 'steel'; } }
    if(o.dial != null){ const k = num(this.DIALS, o.dial); if(k != null) c.dial = k; }
    if(o.strapType === 'leather'){ c.bracelet = false; c.goldLinks = false; c.strap = num(this.LEATHERS, o.leather != null ? o.leather : 'brown') || this.LEATHERS.brown; }
    else if(o.strapType === 'bracelet'){ c.bracelet = true; }
    if(c.bracelet) c.strap = c.case;            // a bracelet always matches the case metal
    else if(o.leather != null && o.strapType == null){ const k = num(this.LEATHERS, o.leather); if(k != null) c.strap = k; }
    if(o.hands) c.hands = o.hands;
    return c;
  },
  SHOWROOM_SEC: 10 * 3600 + 9 * 60 + 35,           // 10:09:35 — the classic ad pose

  supported(){
    try{ const c=document.createElement('canvas');
      return !!(window.WebGLRenderingContext && (c.getContext('webgl2')||c.getContext('webgl')));
    }catch(e){ return false; }
  },

  async _three(){
    if(this._t) return this._t;
    const THREE = await import('three');
    const { RoomEnvironment } = await import('three/addons/environments/RoomEnvironment.js');
    let OrbitControls = null;
    try{ OrbitControls = (await import('three/addons/controls/OrbitControls.js')).OrbitControls; }catch(e){}
    this._t = { THREE, RoomEnvironment, OrbitControls };
    return this._t;
  },

  /* ---------- photographic studio, as an environment map ----------
     A dark room with large softboxes: an overhead box, two tall strip
     lights (these draw the long clean highlights down polished case flanks
     and bracelet links), a warm front fill, a cool back rim, a floor
     bounce card and a few small hot sources for glints on chamfers.
     Intensities > 1 are kept because PMREM renders into a float target. */
  _studioEnv(THREE){
    const env = new THREE.Scene();
    const room = new THREE.Mesh(new THREE.BoxGeometry(44, 32, 44),
      new THREE.MeshBasicMaterial({ color: 0x0b0c0f, side: THREE.BackSide }));
    env.add(room);
    const box = (w, h, hex, k, x, y, z) => {
      const m = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
      m.color.set(hex).multiplyScalar(k);
      const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
      p.position.set(x, y, z); p.lookAt(0, 0, 0); env.add(p); return p;
    };
    box(15, 15, 0xffffff,  6.0,   0, 12,   0);      // overhead softbox
    box(2.4, 17, 0xfff3e2, 17.0, -11,  2,   2);      // left strip (warm)
    box(2.4, 17, 0xe9f1ff, 13.0,  11,  2,  -1);      // right strip (cool)
    box(13,  7,  0xffe8cf,  2.6,   0,  3,  12);      // front fill
    box(15,  2,  0xdce6ff, 10.0,   0,  6, -12);      // back rim
    box(16, 16,  0xd9c3a0,  0.55,  0, -10,  0);      // floor bounce
    box(1.4, 1.4, 0xffffff, 42.0,  7,  9,  7);       // hot glint sources
    box(1.0, 1.0, 0xfff0d8, 30.0, -8,  7, -4);
    return env;
  },

  _scene(THREE, RoomEnvironment, canvas){
    const renderer = new THREE.WebGLRenderer({ canvas, antialias:true, alpha:true, powerPreference:'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio||1, 1.75));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    let envTex;
    try{ envTex = pmrem.fromScene(this._studioEnv(THREE), 0.03).texture; }
    catch(e){ envTex = pmrem.fromScene(new RoomEnvironment(), 0.06).texture; }
    scene.environment = envTex;
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    // key light (shadow caster): warm, from upper right-front
    const key = new THREE.DirectionalLight(0xfff1dd, 2.4);
    key.position.set(5, 8, 6); key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.left=-8; key.shadow.camera.right=8; key.shadow.camera.top=8; key.shadow.camera.bottom=-8;
    key.shadow.camera.near = 1; key.shadow.camera.far = 30;
    key.shadow.bias = -0.0005; key.shadow.normalBias = 0.02; key.shadow.radius = 3;
    scene.add(key);
    const rim = new THREE.DirectionalLight(0xbcd0ff, 1.2); rim.position.set(-6, 3, -7); scene.add(rim);
    const warm = new THREE.PointLight(0xc9a86a, 12, 30); warm.position.set(-3, 1.5, 4); scene.add(warm);
    scene.add(new THREE.AmbientLight(0xffffff, 0.1));
    const ground = new THREE.Mesh(new THREE.CircleGeometry(14, 48), new THREE.ShadowMaterial({ opacity: 0.42 }));
    ground.rotation.x = -Math.PI/2; ground.position.y = -4.1; ground.receiveShadow = true;
    scene.add(ground);
    return { renderer, scene, camera };
  },

  _size(renderer, camera, canvas){
    const w = canvas.clientWidth || canvas.parentElement.clientWidth, h = canvas.clientHeight || 500;
    renderer.setSize(w, h, false);
    camera.aspect = w/h; camera.updateProjectionMatrix();
  },

  /* ---------- procedural textures ---------- */
  _cv(w, h){ const c = document.createElement('canvas'); c.width = w; c.height = h; return c; },

  /* Fine brushing. rows=true: lines run around a lathe (vary along v);
     rows=false: lines run along a link (vary across u). */
  _brushTexture(THREE, rows){
    const W = rows ? 4 : 512, H = rows ? 1024 : 4;
    const c = this._cv(W, H), g = c.getContext('2d');
    const n = rows ? H : W;
    for(let i=0;i<n;i++){
      const v = Math.round(255 * clamp(0.64 + (Math.random()-0.5)*0.5, 0, 1));
      g.fillStyle = `rgb(${v},${v},${v})`;
      if(rows) g.fillRect(0, i, W, 1); else g.fillRect(i, 0, 1, H);
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
    return t;
  },

  /* Coin-edge fluting for bezel / crown: n ridges around the circumference. */
  _fluteTexture(THREE, n){
    const c = this._cv(1024, 4), g = c.getContext('2d');
    for(let x=0;x<1024;x++){
      const v = Math.round(255 * (0.5 + 0.5*Math.cos(x/1024*TAU*n)));
      g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x, 0, 1, 4);
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
    return t;
  },

  /* ---------- dial: sunburst satin, minute track, printed marks ---------- */
  _dialTexture(THREE, hex, o){
    o = o || {};
    const S = 2048, C = S/2, U = 1024/1.66;            // px per world unit (dial radius 1.66)
    const c = this._cv(S, S), g = c.getContext('2d');
    const col = '#'+new THREE.Color(hex).getHexString();
    g.fillStyle = col; g.fillRect(0,0,S,S);
    // satin sunburst: a few broad soft lobes (light sweeping the dial) + a fine fan of
    // narrow wedges, then thousands of hairline streaks that stop short of the centre
    if(g.createConicGradient){
      const lobes = (n, ph, a, b) => {
        const cg = g.createConicGradient(ph, C, C);
        for(let i=0;i<=n;i++){ const f = i/n, w = 0.5 + 0.5*Math.cos(f*TAU*(n/2));
          cg.addColorStop(f, `rgba(${w>0.5?255:0},${w>0.5?255:0},${w>0.5?255:0},${(w>0.5 ? a*(w-0.5)*2 : b*(0.5-w)*2).toFixed(3)})`); }
        g.fillStyle = cg; g.fillRect(0,0,S,S);
      };
      lobes(8, 0.4, 0.10, 0.14);
      lobes(120, 0.0, 0.028, 0.036);
    }
    g.save(); g.translate(C,C);
    for(let i=0;i<2600;i++){
      g.rotate(TAU/2600);
      const a = 0.008 + Math.random()*0.026;
      g.fillStyle = Math.random()<0.5 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a})`;
      g.fillRect(0, -C, 1.6, C - 36);
    }
    g.restore();
    // chapter ring tint
    g.lineWidth = 0.11*U; g.strokeStyle = 'rgba(0,0,0,0.13)';
    g.beginPath(); g.arc(C, C, 1.605*U, 0, TAU); g.stroke();
    // text colour by luminance
    const k = new THREE.Color(hex);
    const lum = 0.2126*k.r + 0.7152*k.g + 0.0722*k.b;
    const dark = lum > 0.17;                             // light dial → dark ink
    const ink = dark ? 'rgba(22,19,14,' : 'rgba(238,232,218,';
    // minute track
    g.strokeStyle = ink + '0.85)';
    for(let i=0;i<60;i++){
      const five = i%5===0, a = i/60*TAU - Math.PI/2;
      const r1 = 1.632*U, r0 = r1 - (five ? 0.085 : 0.045)*U;
      g.lineWidth = five ? 7 : 3;
      g.beginPath(); g.moveTo(C+Math.cos(a)*r0, C+Math.sin(a)*r0); g.lineTo(C+Math.cos(a)*r1, C+Math.sin(a)*r1); g.stroke();
    }
    // chronograph sub-dials: guilloché rings + tick scale
    const sub = (sx, sz) => {
      const x = C + sx*U, y = C + sz*U, R = 0.4*U;
      g.fillStyle = 'rgba(0,0,0,0.26)'; g.beginPath(); g.arc(x, y, R, 0, TAU); g.fill();
      for(let r=10; r<R-8; r+=7){
        g.strokeStyle = (r/7|0)%2 ? 'rgba(255,255,255,0.075)' : 'rgba(0,0,0,0.22)'; g.lineWidth = 2.5;
        g.beginPath(); g.arc(x, y, r, 0, TAU); g.stroke();
      }
      g.strokeStyle = ink + '0.75)';
      for(let i=0;i<60;i++){
        const a = i/60*TAU, long = i%5===0;
        g.lineWidth = long ? 4 : 2;
        g.beginPath(); g.moveTo(x+Math.cos(a)*(R-(long?30:18)), y+Math.sin(a)*(R-(long?30:18)));
        g.lineTo(x+Math.cos(a)*(R-6), y+Math.sin(a)*(R-6)); g.stroke();
      }
    };
    if(o.chrono){ sub(1.02, 0); sub(-1.02, 0); if(!o.moon) sub(0, 1.02); }
    // vignette
    const vg = g.createRadialGradient(C, C, 0.6*U, C, C, 1.7*U);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.3)');
    g.fillStyle = vg; g.fillRect(0,0,S,S);
    // printed text
    g.textAlign = 'center';
    const serif = "'Cormorant Garamond','Didot','Bodoni MT',Georgia,serif";
    g.fillStyle = ink + '0.94)'; g.font = `600 112px ${serif}`;
    g.fillText(o.minimal ? '' : 'HORLOGE', C, o.chrono ? 816 : 784);
    g.font = `34px ${serif}`; g.fillStyle = ink + '0.62)';
    if(!o.minimal) g.fillText(o.chrono ? 'CHRONOGRAPH' : 'AUTOMATIC', C, o.chrono ? 1320 : 1296);
    g.fillText('GENÈVE', C, o.chrono ? 1400 : 1376);
    if(!o.chrono && !o.moon){ g.font = `26px ${serif}`; g.fillStyle = ink + '0.5)'; g.fillText('SWISS MADE', C, 1846); }
    if(o.roman){
      g.fillStyle = 'rgba(216,178,94,0.96)'; g.font = `700 184px ${serif}`;
      g.fillText('XII', C, 400);
      if(!o.date) g.fillText('III', 1736, 1090);
      if(!(o.moon || o.chrono)) g.fillText('VI', C, 1780);
      g.fillText('IX', 312, 1090);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 16;
    return tex;
  },

  /* Rotating dive bezel insert (60-min scale, lume pip). */
  _bezelTexture(THREE, hex){
    const S = 1024, C = S/2, c = this._cv(S, S), g = c.getContext('2d');
    g.fillStyle = '#'+new THREE.Color(hex).getHexString(); g.fillRect(0,0,S,S);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for(let i=0;i<60;i++){
      const a = i/60*TAU - Math.PI/2, big = i%5===0;
      g.strokeStyle = 'rgba(240,236,224,0.92)'; g.lineWidth = big ? 6 : 3;
      g.beginPath(); g.moveTo(C+Math.cos(a)*(big?392:420), C+Math.sin(a)*(big?392:420));
      g.lineTo(C+Math.cos(a)*470, C+Math.sin(a)*470); g.stroke();
      if(big && i>0 && i%10===0){
        g.save(); g.translate(C+Math.cos(a)*350, C+Math.sin(a)*350); g.rotate(a+Math.PI/2);
        g.fillStyle = 'rgba(240,236,224,0.95)'; g.font = "600 46px Georgia, serif"; g.fillText(String(i), 0, 0); g.restore();
      }
    }
    g.fillStyle = 'rgba(210,240,200,0.95)';
    g.beginPath(); g.moveTo(C, C-478); g.lineTo(C-26, C-420); g.lineTo(C+26, C-420); g.closePath(); g.fill();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
  },

  _dateTexture(THREE){
    const c = this._cv(256, 160), g = c.getContext('2d');
    g.fillStyle = '#f4f1ea'; g.fillRect(0,0,256,160);
    g.fillStyle = '#16140f'; g.textAlign='center'; g.textBaseline='middle';
    g.font = "600 112px 'Cormorant Garamond',Georgia,serif";
    g.fillText(String(new Date().getDate()), 128, 86);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
  },

  _leatherTexture(THREE){
    const c = this._cv(256, 256), g = c.getContext('2d');
    g.fillStyle = '#d6d6d6'; g.fillRect(0,0,256,256);
    for(let i=0;i<5200;i++){
      const v = 150 + Math.random()*90|0, r = 0.6 + Math.random()*1.6;
      g.fillStyle = `rgba(${v},${v},${v},0.55)`; g.beginPath(); g.arc(Math.random()*256, Math.random()*256, r, 0, TAU); g.fill();
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.repeat.set(3, 3); t.anisotropy = 8;
    return t;
  },

  /* Micro-wear for polished metal: faint scratches/speckle lift roughness a
     touch, so mirror surfaces read as real, handled metal rather than CG-perfect. */
  _wearTexture(THREE){
    const c = this._cv(256, 256), g = c.getContext('2d');
    g.fillStyle = '#d2d2d2'; g.fillRect(0, 0, 256, 256);
    for(let i=0;i<2600;i++){
      const v = 200 + Math.random()*30|0; g.fillStyle = `rgba(${v},${v},${v},0.5)`;
      g.fillRect(Math.random()*256, Math.random()*256, 1+Math.random()*2, 1+Math.random()*2);
    }
    for(let i=0;i<46;i++){
      const x = Math.random()*256, y = Math.random()*256, l = 8 + Math.random()*40, a = Math.random()*Math.PI;
      g.strokeStyle = `rgba(255,255,255,${0.12 + Math.random()*0.25})`; g.lineWidth = 1;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a)*l, y + Math.sin(a)*l); g.stroke();
    }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 2); t.anisotropy = 4;
    return t;
  },

  /* Engraved ring on the sloped flange (rehaut) between dial and crystal. */
  _rehautTexture(THREE){
    const c = this._cv(4096, 48), g = c.getContext('2d');
    g.fillStyle = '#101012'; g.fillRect(0, 0, 4096, 48);
    g.fillStyle = 'rgba(205,205,210,0.85)'; g.textBaseline = 'middle';
    g.font = "600 26px 'Cormorant Garamond',Georgia,serif";
    const s = 'HORLOGE  \u00B7  GENÈVE  \u00B7  AUTOMATIC  \u00B7  ';
    const w = Math.max(200, g.measureText(s).width || 600);
    for(let x=10; x<4096; x+=w) g.fillText(s, x, 25);
    const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    return t;
  },

  /* Laser-engraved caseback legend, set on a circle. */
  _backTextTexture(THREE){
    const S = 1024, C = 512, c = this._cv(S, S), g = c.getContext('2d');
    const txt = 'HORLOGE GENÈVE \u00B7 AUTOMATIC \u00B7 SAPPHIRE CRYSTAL \u00B7 300 M \u00B7 SWISS MADE \u00B7 ';
    g.fillStyle = 'rgba(38,38,42,0.92)'; g.font = '600 34px Georgia,serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const n = txt.length, R = 468;
    for(let i=0;i<n;i++){
      const a = i/n*TAU - Math.PI/2;
      g.save(); g.translate(C + Math.cos(a)*R, C + Math.sin(a)*R); g.rotate(a + Math.PI/2); g.fillText(txt[i], 0, 0); g.restore();
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
  },

  /* Brand emblem for the crown and the clasp. */
  _logoTexture(THREE, fg){
    const c = this._cv(256, 256), g = c.getContext('2d');
    g.strokeStyle = fg; g.lineWidth = 8; g.beginPath(); g.arc(128, 128, 104, 0, TAU); g.stroke();
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = "700 130px 'Cormorant Garamond',Georgia,serif";
    g.fillText('H', 128, 138);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
  },

  _stripeTexture(THREE){
    const c = this._cv(256, 256), g = c.getContext('2d');
    g.fillStyle = '#9ea0a6'; g.fillRect(0,0,256,256);
    for(let x=-256;x<512;x+=32){
      const gr = g.createLinearGradient(x,0,x+32,0);
      gr.addColorStop(0,'rgba(255,255,255,0.05)'); gr.addColorStop(0.5,'rgba(255,255,255,0.35)'); gr.addColorStop(1,'rgba(0,0,0,0.12)');
      g.fillStyle = gr; g.fillRect(x,0,32,256);
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  },

  _moonTexture(THREE){
    const c = this._cv(256, 256), g = c.getContext('2d');
    g.fillStyle = '#0c1526'; g.fillRect(0,0,256,256);
    for(let i=0;i<120;i++){ g.fillStyle=`rgba(255,255,255,${Math.random()*0.8})`; g.fillRect(Math.random()*256, Math.random()*140, 2, 2); }
    const m = g.createRadialGradient(150,150,10,150,150,70);
    m.addColorStop(0,'#f4ecd8'); m.addColorStop(0.8,'#d9cfae'); m.addColorStop(1,'rgba(217,207,174,0)');
    g.fillStyle = m; g.beginPath(); g.arc(150,150,70,0,7); g.fill();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  },

  moonPhase(date){
    const synodic=29.530588853;
    const ref=Date.UTC(2000,0,6,18,14)/86400000;
    const days=date.getTime()/86400000;
    let age=(days-ref)%synodic; if(age<0) age+=synodic;
    const illum=(1-Math.cos(2*Math.PI*age/synodic))/2;
    const names=['New Moon','Waxing Crescent','First Quarter','Waxing Gibbous','Full Moon','Waning Gibbous','Last Quarter','Waning Crescent'];
    return {age,illum,name:names[Math.floor((age/synodic*8+0.5))%8]};
  },

  /* ====================================================================
     WATCH FACTORY
     Axes: +Y up (dial faces +Y), 12 o'clock = −Z, 3 o'clock = +X.
     1 unit ≈ 10.5 mm (case Ø ≈ 42 mm).
     ==================================================================== */
  buildWatch(THREE, cfg){
    cfg = cfg || {};
    const self = this;
    const caseC  = cfg.case  != null ? cfg.case  : 0xd7d9de;
    const dialC  = cfg.dial  != null ? cfg.dial  : 0x141416;
    const strapC = cfg.strap != null ? cfg.strap : 0x1b1b1e;
    const chrono = !!cfg.chrono, moon = !!(cfg.moon || cfg.moonphase), minimal = !!cfg.minimal;
    const roman = !!cfg.roman, goldLinks = !!cfg.goldLinks, bracelet = !!cfg.bracelet, diver = !!cfg.diver;
    const dateWin = cfg.date !== false && !chrono && !roman && !minimal;
    const handTone = cfg.hands === 'gold' ? 0xd8b25e : 0xe8eaee;

    const safe = fn => { try{ fn(); }catch(e){ if(typeof console !== 'undefined') console.warn('[Watch3D] decoration skipped:', e); } };
    const wearTex = this._wearTexture(THREE);

    /* ---- materials ---- */
    const lumOf = hex => { const k = new THREE.Color(hex); return 0.2126*k.r + 0.7152*k.g + 0.0722*k.b; };
    const metal = (color, rough, brush) => {
      const m = new THREE.MeshStandardMaterial({ color, metalness:1, roughness:rough, side:THREE.DoubleSide, envMapIntensity:1.0 });
      if(brush){
        m.roughnessMap = self._brushTexture(THREE, brush === 'rows');
        m.bumpMap = m.roughnessMap; m.bumpScale = 0.35;
      } else m.roughnessMap = wearTex;
      return m;
    };
    const darkCase = lumOf(caseC) < 0.12, darkBrace = lumOf(strapC) < 0.12;
    const caseMat = metal(caseC, darkCase ? 0.24 : 0.12);                 // polished
    const caseBrushed = metal(caseC, darkCase ? 0.5 : 0.42, 'rows');       // brushed flanks
    const braceMat = metal(strapC, darkBrace ? 0.24 : 0.12);
    const braceBrushed = metal(strapC, darkBrace ? 0.5 : 0.42, 'cols');
    const braceCenter = goldLinks ? metal(0xd8b25e, 0.14) : braceMat;
    const handMat = metal(handTone, 0.1);
    const accentMat = metal(0xc9a86a, 0.18);
    const pinMat = new THREE.MeshStandardMaterial({ color:0x16171b, metalness:0.85, roughness:0.4 });
    const lumeMat = new THREE.MeshStandardMaterial({ color:0xeaf3d8, emissive:0xb8dcaa, emissiveIntensity:0.35, roughness:0.65 });
    const darkMat = new THREE.MeshStandardMaterial({ color:0x17171a, roughness:0.45, metalness:0.7, side:THREE.DoubleSide });
    const dialMat = new THREE.MeshStandardMaterial({
      map: this._dialTexture(THREE, dialC, { chrono, minimal, roman, moon, date: dateWin }),
      roughness:0.42, metalness:0.3, envMapIntensity:0.5 });
    const strapMat = new THREE.MeshStandardMaterial({ color:strapC, roughness:0.62, metalness:0.02, envMapIntensity:0.5,
      map:this._leatherTexture(THREE), bumpMap:null });
    strapMat.bumpMap = strapMat.map; strapMat.bumpScale = 0.5;

    const G = new THREE.Group();
    const parts = {};
    const add = (mesh, parent) => { mesh.castShadow = true; (parent || G).add(mesh); return mesh; };
    const V2 = pts => pts.map(p => new THREE.Vector2(p[0], p[1]));
    const lathe = (pts, mat, seg) => new THREE.Mesh(new THREE.LatheGeometry(V2(pts), seg || 96), mat);

    /* rounded-rectangle outline, origin at bottom-centre, length along +Y */
    const rrShape = (w, l, r) => {
      const s = new THREE.Shape(), x = w/2; r = Math.max(0.005, Math.min(r, w/2-0.005, l/2-0.005));
      s.moveTo(-x+r, 0); s.lineTo(x-r, 0); s.quadraticCurveTo(x, 0, x, r);
      s.lineTo(x, l-r); s.quadraticCurveTo(x, l, x-r, l); s.lineTo(-x+r, l); s.quadraticCurveTo(-x, l, -x, l-r);
      s.lineTo(-x, r); s.quadraticCurveTo(-x, 0, -x+r, 0);
      return s;
    };
    /* bevelled slab lying along +Z (length l, from z=0), centred in X and Y.
       Extrude groups: 0 = the two big faces, 1 = edges + bevels, so a
       [brushed, polished] material pair gives brushed tops with polished edges. */
    const slab = (w, l, th, r, bevel) => {
      const bs = bevel == null ? 0.03 : bevel, bt = Math.min(0.035, th/3);
      const g = new THREE.ExtrudeGeometry(rrShape(w-2*bs, l-2*bs, r), {
        depth: th - 2*bt, bevelEnabled:true, bevelThickness:bt, bevelSize:bs, bevelSegments:3, curveSegments:5 });
      g.rotateX(Math.PI/2);
      g.computeBoundingBox(); const b = g.boundingBox;
      g.translate(-(b.max.x+b.min.x)/2, -(b.max.y+b.min.y)/2, -b.min.z);
      return g;
    };

    /* ================= CASE ================= */
    const caseGrp = new THREE.Group(); parts.case = caseGrp;
    // brushed flank + polished chamfers (profiles run (radius, y))
    add(lathe([[1.93,-0.34],[1.985,-0.26],[2.0,-0.2],[2.0,0.2],[1.985,0.26]], caseBrushed), caseGrp);
    add(lathe([[2.0,0.2],[1.995,0.27],[1.97,0.322],[1.93,0.345],[1.88,0.35]], caseMat), caseGrp);
    add(lathe([[1.97,-0.36],[1.99,-0.3],[2.0,-0.22]], caseMat), caseGrp);
    // caseback ring
    add(lathe([[1.95,-0.36],[1.94,-0.42],[1.88,-0.46],[1.6,-0.46],[1.52,-0.44]], caseMat), caseGrp);
    // lugs: side profile (z,y) extruded along X
    const lugShape = new THREE.Shape();
    [[1.5,0.32],[1.98,0.32],[2.3,0.26],[2.58,0.1],[2.66,-0.05],[2.58,-0.18],[2.35,-0.27],[1.98,-0.31],[1.5,-0.31]]
      .forEach((p,i)=> i ? lugShape.lineTo(p[0],p[1]) : lugShape.moveTo(p[0],p[1]));
    lugShape.closePath();
    const lugGeo = new THREE.ExtrudeGeometry(lugShape, { depth:0.3, bevelEnabled:true, bevelThickness:0.035, bevelSize:0.035, bevelSegments:3 });
    lugGeo.rotateY(-Math.PI/2);
    lugGeo.computeBoundingBox(); { const b = lugGeo.boundingBox; lugGeo.translate(-(b.max.x+b.min.x)/2, 0, 0); }
    [-1, 1].forEach(sx => [1, -1].forEach(sz => {
      const lug = add(new THREE.Mesh(lugGeo, [caseBrushed, caseMat]), caseGrp);
      lug.position.set(sx*0.87, 0, 0); if(sz < 0) lug.rotation.y = Math.PI;
    }));
    // spring-bar pins between the lugs
    [1, -1].forEach(sz => {
      const pin = add(new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.5, 12), caseMat), caseGrp);
      pin.rotation.z = Math.PI/2; pin.position.set(0, 0.02, sz*2.06);
    });

    /* ================= BEZEL (separate layer) ================= */
    const bezelGrp = new THREE.Group(); parts.bezel = bezelGrp;
    const fluteMat = metal(caseC, darkCase ? 0.24 : 0.14);
    fluteMat.bumpMap = this._fluteTexture(THREE, 120); fluteMat.bumpScale = 1.6;
    add(lathe([[2.01,0.34],[2.012,0.46],[1.99,0.545],[1.965,0.575]], fluteMat), bezelGrp);
    add(lathe([[1.965,0.575],[1.93,0.608],[1.86,0.622],[1.78,0.612],[1.725,0.57],[1.705,0.5],[1.705,0.38]], caseMat), bezelGrp);
    if(diver){
      const insertTint = new THREE.Color(dialC).multiplyScalar(0.55).getHex();
      const ins = new THREE.Mesh(new THREE.RingGeometry(1.74, 1.95, 128),
        new THREE.MeshStandardMaterial({ map:this._bezelTexture(THREE, insertTint), roughness:0.3, metalness:0.1, side:THREE.DoubleSide }));
      ins.geometry.rotateX(-Math.PI/2); ins.position.y = 0.626; add(ins, bezelGrp);
    }
    G.add(caseGrp, bezelGrp);

    /* ================= CROWN & PUSHERS ================= */
    const crownGrp = new THREE.Group(); parts.crown = crownGrp;
    const crownSpin = new THREE.Group(); crownGrp.add(crownSpin); parts.crownSpin = crownSpin;
    const crownBody = lathe([[0,2.34],[0.12,2.34],[0.165,2.31],[0.19,2.26],[0.19,2.06],[0.17,2.0],[0.07,2.0],[0.07,1.9]], caseMat, 48);
    crownBody.rotation.z = -Math.PI/2; add(crownBody, crownSpin);
    const gripMat = metal(caseC, 0.2); gripMat.bumpMap = this._fluteTexture(THREE, 36); gripMat.bumpScale = 1.4;
    const grip = lathe([[0.194,2.07],[0.194,2.25]], gripMat, 72); grip.rotation.z = -Math.PI/2; add(grip, crownSpin);
    const pushers = [];
    if(chrono){
      [0.55, -0.55].forEach(dz => {
        const p = lathe([[0,2.26],[0.09,2.26],[0.11,2.22],[0.11,2.08],[0.075,2.08],[0.075,1.98]], caseMat, 32);
        p.rotation.z = -Math.PI/2; p.position.z = dz; add(p, crownGrp); pushers[dz < 0 ? 0 : 1] = p;   // 0 = start/stop, 1 = reset
        const ring = add(new THREE.Mesh(new THREE.TorusGeometry(0.112, 0.022, 10, 32), accentMat), crownGrp);
        ring.rotation.y = Math.PI/2; ring.position.set(2.1, 0, dz);
      });
    }
    safe(() => {
      const emb = new THREE.Mesh(new THREE.CircleGeometry(0.115, 32), new THREE.MeshStandardMaterial({
        map:this._logoTexture(THREE, '#2a2418'), transparent:true, metalness:0.4, roughness:0.4,
        polygonOffset:true, polygonOffsetFactor:-2 }));
      emb.geometry.rotateY(Math.PI/2); emb.position.set(2.343, 0, 0); crownSpin.add(emb);
    });
    G.add(crownGrp);

    /* ================= MOVEMENT (seen through the back & when exploded) ================= */
    const movGrp = new THREE.Group(); parts.movement = movGrp;
    const plate = add(new THREE.Mesh(new THREE.CylinderGeometry(1.52, 1.52, 0.16, 64),
      new THREE.MeshStandardMaterial({ map:this._stripeTexture(THREE), roughness:0.3, metalness:0.95, envMapIntensity:0.9 })), movGrp);
    plate.position.y = -0.18;
    const rhodium = metal(0xdcdde0, 0.22), goldM = metal(0xd8b25e, 0.2);
    const bridgeGeo = slab(0.5, 1.5, 0.08, 0.2, 0.02);
    [[0.25, 0.45, 0.5, rhodium],[-0.3, -0.5, -0.45, goldM]].forEach(([x, z, ry, m]) => {
      const b = add(new THREE.Mesh(bridgeGeo, [m, m]), movGrp);
      b.position.set(x, -0.07, z); b.rotation.y = ry; b.position.x -= Math.sin(ry)*0.75; b.position.z -= Math.cos(ry)*0.75;
    });
    const screwMat = new THREE.MeshStandardMaterial({ color:0x1d3a8a, metalness:0.9, roughness:0.28 });
    for(let i=0;i<8;i++){
      const a = i/8*TAU + 0.2, s = add(new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.03, 14), screwMat), movGrp);
      s.position.set(Math.cos(a)*1.36, -0.092, Math.sin(a)*1.36);
    }
    const jewelMat = new THREE.MeshStandardMaterial({ color:0x9b1c2e, roughness:0.12, metalness:0.3, emissive:0x2a0509, emissiveIntensity:0.5 });
    for(let i=0;i<5;i++){
      const j = add(new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.2, 18), jewelMat), movGrp);
      const a = i/5*TAU; j.position.set(Math.cos(a)*0.9, -0.1, Math.sin(a)*0.9);
    }
    // gear train (spins slowly)
    const gears = [];
    const mkGear = (x, z, rIn, rOut, teeth, w) => {
      const s = new THREE.Shape(); gearOutline(rIn, rOut, teeth).forEach((p,i)=> i ? s.lineTo(p[0],p[1]) : s.moveTo(p[0],p[1]));
      s.closePath();
      const hole = new THREE.Path(); hole.absarc(0, 0, rIn*0.35, 0, TAU, true); s.holes.push(hole);
      const g = new THREE.ExtrudeGeometry(s, { depth:0.03, bevelEnabled:false });
      g.rotateX(-Math.PI/2);
      const grp = new THREE.Group(); grp.position.set(x, -0.1, z);
      add(new THREE.Mesh(g, goldM), grp); grp.userData.w = w; movGrp.add(grp); gears.push(grp);
    };
    mkGear(-0.7, 0.55, 0.22, 0.28, 14,  1.6);
    mkGear(-0.3, 0.85, 0.16, 0.21, 10, -2.3);
    mkGear( 0.75, -0.6, 0.26, 0.33, 16,  1.2);
    // balance wheel (oscillates) — hairspring omitted
    const balance = new THREE.Group(); balance.position.set(0.55, -0.075, 0.55); parts.balance = balance;
    const bwheel = add(new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.028, 10, 40), goldM), balance); bwheel.rotation.x = Math.PI/2;
    [0, Math.PI/2].forEach(a => { const sp = add(new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.02, 0.03), goldM), balance); sp.rotation.y = a; });
    safe(() => {
      const pts = [];
      for(let i=0;i<=170;i++){ const a = i*0.34, r = 0.045 + i*0.00125; pts.push(new THREE.Vector3(Math.cos(a)*r, 0.012, Math.sin(a)*r)); }
      const hs = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 340, 0.0045, 5, false), rhodium);
      balance.add(hs);
    });
    movGrp.add(balance);
    // skeleton rotor (gold half-disc with a polished weight)
    const rs = new THREE.Shape(); rs.absarc(0, 0, 1.15, -0.25, Math.PI + 0.25, false); rs.closePath();
    const rh = new THREE.Path(); rh.absarc(0, 0, 0.14, 0, TAU, true); rs.holes.push(rh);
    [[-0.6,0.55],[0.1,0.65]].forEach(([x,y]) => { const h = new THREE.Path(); h.absarc(x, y, 0.2, 0, TAU, true); rs.holes.push(h); });
    const rotorGeo = new THREE.ExtrudeGeometry(rs, { depth:0.05, bevelEnabled:true, bevelThickness:0.01, bevelSize:0.01, bevelSegments:2, curveSegments:24 });
    rotorGeo.rotateX(-Math.PI/2);
    const rotor = new THREE.Group(); rotor.position.y = -0.32; parts.rotor = rotor;
    add(new THREE.Mesh(rotorGeo, goldM), rotor); movGrp.add(rotor);
    G.add(movGrp);

    /* ================= CASEBACK (sapphire window) ================= */
    const cbGrp = new THREE.Group(); parts.caseback = cbGrp;
    const backGlass = new THREE.Mesh(new THREE.CircleGeometry(1.5, 64), new THREE.MeshPhysicalMaterial({
      color:0x000000, metalness:0, roughness:0.04, transparent:true, blending:THREE.AdditiveBlending, depthWrite:false, envMapIntensity:1.6 }));
    backGlass.rotation.x = Math.PI/2; backGlass.position.y = -0.44; cbGrp.add(backGlass);
    for(let i=0;i<6;i++){
      const a = i/6*TAU, s = add(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.03, 14), caseMat), cbGrp);
      s.position.set(Math.cos(a)*1.72, -0.46, Math.sin(a)*1.72);
    }
    safe(() => {
      const eng = new THREE.Mesh(new THREE.RingGeometry(1.56, 1.9, 96), new THREE.MeshStandardMaterial({
        map:this._backTextTexture(THREE), transparent:true, roughness:0.5, metalness:0.2, depthWrite:false,
        polygonOffset:true, polygonOffsetFactor:-2, side:THREE.DoubleSide }));
      eng.geometry.rotateX(Math.PI/2); eng.position.y = -0.462; cbGrp.add(eng);
    });
    G.add(cbGrp);

    /* ================= DIAL ================= */
    const dialGrp = new THREE.Group(); parts.dial = dialGrp;
    const dial = new THREE.Mesh(new THREE.CircleGeometry(1.66, 128), dialMat);
    dial.rotation.x = -Math.PI/2; dial.position.y = 0.3; dial.receiveShadow = true; dialGrp.add(dial);
    // rehaut: the sloped flange between dial and crystal
    const rehautMat = new THREE.MeshStandardMaterial({ color:0xffffff, metalness:0.55, roughness:0.4, side:THREE.DoubleSide });
    safe(() => { rehautMat.map = this._rehautTexture(THREE); });
    dialGrp.add(lathe([[1.66,0.3],[1.7,0.335],[1.745,0.37],[1.745,0.34]], rehautMat, 128));
    // applied indices (faceted, with lume inlay)
    const markerGeo = (w, l, h) => {
      const bs = 0.012, g = new THREE.ExtrudeGeometry(rrShape(w-2*bs, l-2*bs, 0.015), {
        depth:h-0.016, bevelEnabled:true, bevelThickness:0.008, bevelSize:bs, bevelSegments:2, curveSegments:3 });
      g.rotateX(Math.PI/2); g.computeBoundingBox(); const b = g.boundingBox;
      g.translate(-(b.max.x+b.min.x)/2, -b.min.y, -(b.max.z+b.min.z)/2); return g;
    };
    const mQuarter = markerGeo(0.085, 0.3, 0.05), mHour = markerGeo(0.064, 0.26, 0.045), mBar = markerGeo(0.05, 0.3, 0.05);
    const lumeQ = new THREE.BoxGeometry(0.036, 0.006, 0.2), lumeH = new THREE.BoxGeometry(0.028, 0.006, 0.17);
    for(let i=0;i<12;i++){
      if(minimal && i%3 !== 0) continue;
      if(roman && i%3 === 0) continue;
      if(dateWin && i === 3) continue;
      const th = i*Math.PI/6, rx = Math.sin(th)*1.4, rz = -Math.cos(th)*1.4;
      const q = i%3 === 0;
      const place = (geo, lg, dx) => {
        const mk = add(new THREE.Mesh(geo, handMat), dialGrp);
        mk.position.set(rx + Math.cos(th)*dx, 0.3, rz + Math.sin(th)*dx); mk.rotation.y = -th;
        const lu = new THREE.Mesh(lg, lumeMat); lu.position.set(rx + Math.cos(th)*dx, 0.3 + (q?0.052:0.047), rz + Math.sin(th)*dx); lu.rotation.y = -th;
        dialGrp.add(lu);
      };
      if(i === 0 && !roman){ place(mBar, lumeH, -0.065); place(mBar, lumeH, 0.065); }   // double baton at XII
      else place(q ? mQuarter : mHour, q ? lumeQ : lumeH, 0);
    }
    // sub-dials
    const ringMat = handMat;
    const subRing = (x, z) => {
      const r = add(new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.026, 12, 48), ringMat), dialGrp);
      r.rotation.x = Math.PI/2; r.position.set(x, 0.31, z); return r;
    };
    const subHand = (x, z, a, len) => {
      const grp = new THREE.Group(); grp.position.set(x, 0.345, z);
      const h = add(new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.014, len), handMat), grp); h.position.z = -len/2 + 0.06;
      const hub = add(new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.02, 14), handMat), grp);
      grp.rotation.y = a; dialGrp.add(grp); return grp;
    };
    if(chrono){
      subRing(1.02, 0); subRing(-1.02, 0);
      parts.chronoMin = subHand(1.02, 0, 0, 0.3);                    // 30-minute counter
      parts.subSeconds = subHand(-1.02, 0, 0, 0.32);                 // running small seconds
      if(!moon){ subRing(0, 1.02); parts.chronoHour = subHand(0, 1.02, 0, 0.3); }   // 12-hour counter
    }
    if(moon){
      const mp = new THREE.Mesh(new THREE.CircleGeometry(0.42, 48), new THREE.MeshStandardMaterial({ map:this._moonTexture(THREE), roughness:0.6 }));
      mp.rotation.x = -Math.PI/2; mp.position.set(0, 0.31, 1.02); dialGrp.add(mp);
      subRing(0, 1.02).scale.setScalar(1.05);
      parts.moonDisc = mp;
      mp.rotation.z = -Math.PI*2*(Watch3D.moonPhase(new Date()).age/29.530588853);
    }
    if(dateWin){
      const frameShape = new THREE.Shape(); const fw = 0.2, fh = 0.15;
      frameShape.moveTo(-fw-0.05, -fh-0.05); frameShape.lineTo(fw+0.05, -fh-0.05); frameShape.lineTo(fw+0.05, fh+0.05); frameShape.lineTo(-fw-0.05, fh+0.05); frameShape.closePath();
      const hole = new THREE.Path(); hole.moveTo(-fw, -fh); hole.lineTo(-fw, fh); hole.lineTo(fw, fh); hole.lineTo(fw, -fh); hole.closePath(); frameShape.holes.push(hole);
      const fg = new THREE.ExtrudeGeometry(frameShape, { depth:0.03, bevelEnabled:true, bevelThickness:0.008, bevelSize:0.008, bevelSegments:2 });
      fg.rotateX(-Math.PI/2);
      const frame = add(new THREE.Mesh(fg, handMat), dialGrp); frame.position.set(1.24, 0.3, 0);
      const dateMesh = new THREE.Mesh(new THREE.PlaneGeometry(fw*2, fh*2),
        new THREE.MeshStandardMaterial({ map:this._dateTexture(THREE), roughness:0.55, metalness:0 }));
      dateMesh.rotation.x = -Math.PI/2; dateMesh.position.set(1.24, 0.303, 0); dialGrp.add(dateMesh);
    }
    G.add(dialGrp);

    /* ================= HANDS ================= */
    const handsGrp = new THREE.Group(); parts.hands = handsGrp;
    /* faceted dauphine hand from stations [z, half-width]; ridge raised along the spine */
    const ridgeH = w => Math.min(0.03, w*0.4);
    const handGeo = (stations, hk, y0) => {
      const pos = [], idx = [];
      stations.forEach(([z, w, yy]) => {
        const base = yy != null ? yy : y0, h = yy != null ? 0 : ridgeH(w);
        pos.push(-w, base, z,  0, base + h, z,  w, base, z); });
      for(let i=0;i<stations.length-1;i++){
        const a = i*3, b = (i+1)*3;
        idx.push(a, a+1, b,  a+1, b+1, b,  a+1, a+2, b+1,  a+2, b+2, b+1);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
      return g;
    };
    const flatMat = m => { const c = m.clone(); c.flatShading = true; c.needsUpdate = true; return c; };
    const handFlat = flatMat(handMat);
    const hourSt = [[0.22,0.04],[0.06,0.085],[-0.02,0.095],[-0.35,0.115],[-0.6,0.09],[-0.82,0.04],[-0.95,0]];
    const minSt  = [[0.24,0.035],[0.05,0.07],[-0.3,0.085],[-0.9,0.07],[-1.35,0.03],[-1.5,0]];
    const lumeSt = st => st.slice(1, -1).filter(s => s[0] < -0.12).map(([z,w]) => [z*0.96, w*0.34, ridgeH(w) + 0.003]);
    const mkHand = (st, y) => {
      const grp = new THREE.Group(); grp.position.y = y;
      add(new THREE.Mesh(handGeo(st, 0.4, 0), handFlat), grp);
      const ls = lumeSt(st); if(ls.length > 1){ const lm = new THREE.Mesh(handGeo(ls, 0, 0), lumeMat); lm.material.side = THREE.DoubleSide; grp.add(lm); }
      handsGrp.add(grp); return grp;
    };
    const hourH = mkHand(hourSt, 0.385), minH = mkHand(minSt, 0.425);
    parts.hourHand = hourH; parts.minHand = minH;
    let secH = null;
    if(!minimal){
      secH = new THREE.Group(); secH.position.y = 0.465;
      const needle = add(new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.012, 1.85), accentMat), secH); needle.position.z = -0.625;
      const cw = add(new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.014, 20), accentMat), secH); cw.position.z = 0.24;
      const dot = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.016, 16), lumeMat); dot.position.z = -1.1; secH.add(dot);
      handsGrp.add(secH); parts.secHand = secH;
      if(chrono){                                   // central chronograph seconds hand (red)
        const redMat = metal(0xc23a2a, 0.25);
        const cs = new THREE.Group(); cs.position.y = 0.478;
        const cn = add(new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.01, 1.7), redMat), cs); cn.position.z = -0.6;
        const ct = add(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.012, 18), redMat), cs); ct.position.z = 0.22;
        handsGrp.add(cs); parts.chronoSec = cs;
      }
    }
    const boss = add(new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.115, 0.1, 24), handMat), handsGrp); boss.position.y = 0.43;
    const bossCap = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.012, 16), darkMat); bossCap.position.y = 0.484; handsGrp.add(bossCap);
    G.add(handsGrp);

    /* ================= SAPPHIRE CRYSTAL ================= =
       Glass is modelled as a pure-reflection shell (black diffuse, additive
       blend, near-zero roughness): it adds the studio's softbox reflections
       and sweeps of light on top of the dial without veiling it, which is
       what a real anti-reflective domed crystal does. (Transmission is
       avoided — it blows out on several GPUs.) */
    const crystalGrp = new THREE.Group(); parts.crystal = crystalGrp;
    const glassMat = new THREE.MeshPhysicalMaterial({ color:0x000000, metalness:0, roughness:0.025, ior:1.52,
      transparent:true, blending:THREE.AdditiveBlending, depthWrite:false, envMapIntensity:2.1,
      iridescence:0.55, iridescenceIOR:1.28, iridescenceThicknessRange:[180, 420] });  // AR-coating colour shift
    const dome = new THREE.Mesh(new THREE.SphereGeometry(3.4, 96, 24, 0, TAU, 0, 0.52), glassMat);
    dome.position.y = 0.5 - 3.4*Math.cos(0.52); crystalGrp.add(dome);
    const edgeMat = new THREE.MeshPhysicalMaterial({ color:0xdfeaf2, metalness:0, roughness:0.1, transparent:true, opacity:0.24,
      envMapIntensity:1.6, depthWrite:false, side:THREE.DoubleSide });
    crystalGrp.add(lathe([[1.69,0.5],[1.72,0.488],[1.725,0.44],[1.7,0.4]], edgeMat, 96));
    if(dateWin) safe(() => {                      // cyclops: a small domed lens on the crystal over the date
      const R = 0.9, phi = 0.316, lg = new THREE.SphereGeometry(R, 40, 10, 0, TAU, 0, phi);
      lg.translate(0, -R*Math.cos(phi), 0);
      const lens = new THREE.Mesh(lg, glassMat);
      const rr = 1.24, yy = -3.4*Math.cos(0.52) + 0.5 + (Math.sqrt(3.4*3.4 - rr*rr) - 3.4*Math.cos(0.52));
      lens.position.set(rr, yy + 0.002, 0); lens.rotation.z = -Math.asin(rr/3.4);
      crystalGrp.add(lens);
    });
    G.add(crystalGrp);

    /* ================= STRAPS ================= */
    parts.strapTop = null; parts.strapBottom = null;
    const chains = [];
    if(bracelet){
      /* --- jubilee-style 5-column link bracelet: individually hinged rows ---
         Every row is a node in a parent→child chain (real hinge at each pin),
         laid out by braceArc() so hinge angles stay under ~22°. */
      const P = 0.56, GAP = 0.04, THICK = 0.17, GX = 0.025;
      const ARC = braceArc([0.02, 2.06], 10, [20,22,22,22,22,22,22,16], P);
      const N = ARC.th.length;                               // 9 nodes: end link, 7 rows, clasp
      const wo = 0.27, wi = 0.23, wc = 0.26, W0 = wo*2 + wi*2 + wc + GX*4;   // 1.36
      const xi = wc/2 + GX + wi/2, xo = wc/2 + GX + wi + GX + wo/2;
      const gOuter = slab(wo, P-GAP, THICK, 0.07), gInner = slab(wi, P-GAP, THICK, 0.06), gCenter = slab(wc, P-GAP, THICK, 0.08);
      const gHalf = slab(wi, P/2-GAP, THICK, 0.05), gEnd = slab(W0, P+0.14-GAP/2, THICK, 0.1);
      const gClaspBase = slab(W0*0.96, 0.95, 0.2, 0.12, 0.035), gClaspTop = slab(W0*0.66, 0.55, 0.05, 0.08, 0.015);
      const gPin = new THREE.CylinderGeometry(0.05, 0.05, 1, 12); gPin.rotateZ(Math.PI/2);
      const gHead = new THREE.CylinderGeometry(0.034, 0.034, 0.03, 12); gHead.rotateZ(Math.PI/2);
      let logoMat = null; safe(() => { logoMat = new THREE.MeshStandardMaterial({ map:this._logoTexture(THREE, '#303034'),
        transparent:true, metalness:0.3, roughness:0.45, polygonOffset:true, polygonOffsetFactor:-2, side:THREE.DoubleSide }); });
      const matsB = [braceBrushed, braceMat], matsC = [braceCenter, braceCenter];
      const taper = 0.74;

      const buildChain = top => {
        const grp = new THREE.Group();
        const flip = new THREE.Group(); if(top) flip.rotation.y = Math.PI; grp.add(flip);
        const nodes = [], rest = []; let parent = flip;
        for(let k=0;k<N;k++){
          const node = new THREE.Group();
          if(k === 0){ node.position.set(0, ARC.piv[0][0], ARC.piv[0][1]); rest.push(ARC.th[0]); }
          else { node.position.set(0, 0, P); rest.push(ARC.th[k] - ARC.th[k-1]); }
          node.rotation.x = rest[k];
          parent.add(node); parent = node; nodes.push(node);
          const wk = lerp(1, taper, k/(N-1));
          const put = (geo, mats, x, z, y) => {
            const m = add(new THREE.Mesh(geo, mats), node); m.position.set(x*wk, y||0, z); m.scale.x = wk; return m;
          };
          if(k === 0){
            put(gEnd, matsB, 0, -0.14);
            put(gHalf, matsB, -xi, P+GAP/2); put(gHalf, matsB, xi, P+GAP/2);
          } else if(k < N-1){
            put(gOuter, matsB, -xo, GAP/2); put(gOuter, matsB, xo, GAP/2); put(gCenter, matsC, 0, GAP/2);
            if(k < N-2){ put(gInner, matsB, -xi, P/2+GAP/2); put(gInner, matsB, xi, P/2+GAP/2); }
            else { put(gHalf, matsB, -xi, P/2+GAP/2); put(gHalf, matsB, xi, P/2+GAP/2); }
          } else {
            put(gClaspBase, [braceMat, braceMat], 0, GAP/2);
            put(gClaspTop, matsB, 0, 0.2, 0.1);
            if(logoMat){ const lg = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.34), logoMat); lg.rotation.x = -Math.PI/2;
              lg.position.set(0, 0.1 + 0.029, 0.2 + 0.275); node.add(lg); }
          }
          if(k > 0){
            const pin = new THREE.Mesh(gPin, pinMat); pin.scale.x = W0*wk - 0.06; node.add(pin);
            [-1, 1].forEach(s => { const hd = new THREE.Mesh(gHead, braceMat); hd.position.set(s*(W0/2*wk + 0.006), 0, 0); node.add(hd); });
          }
        }
        const ch = makeChain(ARC.th, top);
        return { grp, nodes, rest, ch };
      };
      const ct = buildChain(true), cb = buildChain(false);
      parts.strapTop = ct.grp; parts.strapBottom = cb.grp; chains.push(ct, cb);
    } else {
      /* --- leather strap with stitching, keepers and a polished buckle --- */
      const strapCurve = top => new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.12, top?-1.95:1.95), new THREE.Vector3(0, -0.4, top?-2.8:2.8),
        new THREE.Vector3(0, -1.6, top?-3.2:3.2),   new THREE.Vector3(0, -3.0, top?-2.95:2.95),
        new THREE.Vector3(0, -3.75, top?-2.3:2.3) ]);
      const sw = 1.38/2, st = 0.15/2;
      const strapShape = new THREE.Shape();
      strapShape.moveTo(-sw,-st); strapShape.lineTo(sw,-st); strapShape.lineTo(sw,st); strapShape.lineTo(-sw,st); strapShape.closePath();
      const stitchGeo = new THREE.BoxGeometry(0.022, 0.012, 0.075);
      const stitchMat = new THREE.MeshStandardMaterial({ color:0xe6dcc6, roughness:0.8 });
      const mkStrap = top => {
        const curve = strapCurve(top);
        const geo = new THREE.ExtrudeGeometry(strapShape, { extrudePath:curve, steps:64, bevelEnabled:false });
        const grp = new THREE.Group(); add(new THREE.Mesh(geo, strapMat), grp);
        const keeper = add(new THREE.Mesh(new THREE.TorusGeometry(0.84, 0.05, 10, 24), caseMat), grp);
        keeper.position.set(0, -1.35, top?-3.18:3.18); keeper.rotation.y = Math.PI/2; keeper.scale.set(1,1,0.35);
        // stitching, one row each side
        const count = 46, inst = new THREE.InstancedMesh(stitchGeo, stitchMat, count*2), o = new THREE.Object3D();
        const tmp = new THREE.Vector3(), tan = new THREE.Vector3();
        const z0 = new THREE.Vector3(0,0,1);
        for(let i=0;i<count;i++){
          const u = 0.03 + 0.94*i/(count-1); curve.getPointAt(u, tmp); curve.getTangentAt(u, tan);
          tan.normalize();
          // outward surface normal of the (planar, y–z) strap: perpendicular to the tangent, pointing away from the wrist
          const ny = (top ? -1 : 1) * tan.z, nz = (top ? -1 : 1) * -tan.y, off = st + 0.004;
          o.quaternion.setFromUnitVectors(z0, tan);
          [-1, 1].forEach((s, j) => {
            o.position.set(s*(sw-0.1), tmp.y + ny*off, tmp.z + nz*off);
            o.updateMatrix(); inst.setMatrixAt(i*2 + j, o.matrix);
          });
        }
        inst.instanceMatrix.needsUpdate = true; grp.add(inst);
        return grp;
      };
      parts.strapTop = mkStrap(true); parts.strapBottom = mkStrap(false);
      const buckle = add(new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.07, 14, 36), caseMat), parts.strapBottom);
      buckle.position.set(0, -3.72, 2.28); buckle.rotation.x = Math.PI/2 - 0.5; buckle.scale.set(1.12, 1, 1);
      const tang = add(new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.54, 0.05), caseMat), parts.strapBottom);
      tang.position.set(0, -3.6, 2.28); tang.rotation.x = 0.5;
    }
    G.add(parts.strapTop, parts.strapBottom);

    /* ================= CLOCK / PHYSICS ================= */
    const clock = { live:false, frozen:false, base:Watch3D.SHOWROOM_SEC, t:0, offset:0, wind:0, hack:false, hackSod:null };
    const subSecAngle = sp => -(sp/60)*TAU;
    const applyHands = () => {
      let sod;
      if(clock.live){ const d = new Date(); sod = d.getHours()*3600 + d.getMinutes()*60 + d.getSeconds() + d.getMilliseconds()/1000; }
      else sod = clock.base + (clock.frozen ? 0 : clock.t);
      if(clock.hack){ if(clock.hackSod == null) clock.hackSod = sod; sod = clock.hackSod; }   // crown pulled: seconds hand stops
      else clock.hackSod = null;
      const hm = (clock.frozen ? clock.base : sod + clock.offset) + clock.wind;
      hourH.rotation.y = -(((hm/3600) % 12)/12)*TAU;
      minH.rotation.y  = -(((hm/60) % 60)/60)*TAU;
      const sp = tickSeconds(clock.frozen ? (clock.base % 60) + clock.t : sod) % 60;
      if(secH) secH.rotation.y = subSecAngle(sp);
      if(parts.subSeconds) parts.subSeconds.rotation.y = subSecAngle(sp);
    };
    applyHands();

    const accOf = (chain, dt) => {          // acceleration of a strap root in world space (smoothed)
      const p = chain.grp.getWorldPosition(new THREE.Vector3());
      const st = chain.hist || (chain.hist = { p:p.clone(), v:new THREE.Vector3(), a:new THREE.Vector3() });
      if(dt > 1e-4){
        const v = p.clone().sub(st.p).divideScalar(dt);
        const a = v.clone().sub(st.v).divideScalar(dt);
        const m = a.length(); if(m > 25) a.multiplyScalar(25/m);
        st.a.lerp(a, Math.min(1, dt*18)); st.v.copy(v); st.p.copy(p);
      }
      return st.a;
    };
    /* working chronograph: 0 = zeroed, 1 = running, 2 = stopped (like the real thing,
       reset only works when not running) */
    const chr = { state:0, t:0, press:[0, 0] };
    const chronoToggle = () => { if(!chrono) return 0; chr.press[0] = 1; chr.state = chr.state === 1 ? 2 : 1; return chr.state; };
    const chronoReset  = () => { if(!chrono) return chr.state; chr.press[1] = 1; if(chr.state !== 1){ chr.state = 0; chr.t = 0; } return chr.state; };
    const applyChrono = dt => {
      if(!chrono) return;
      if(chr.state === 1) chr.t += dt;
      if(parts.chronoSec)  parts.chronoSec.rotation.y  = -((chr.t % 60)/60)*TAU;
      if(parts.chronoMin)  parts.chronoMin.rotation.y  = -((chr.t/1800) % 1)*TAU;
      if(parts.chronoHour) parts.chronoHour.rotation.y = -((chr.t/43200) % 1)*TAU;
      for(let i=0;i<2;i++){
        if(chr.press[i] > 0) chr.press[i] = Math.max(0, chr.press[i] - dt*6);
        if(pushers[i]) pushers[i].position.x = -0.06*Math.sin(chr.press[i]*Math.PI);   // pusher depresses and springs back
      }
    };
    let crownPulled = false;
    const update = dt => {
      dt = Math.min(Math.max(dt || 0, 0), 0.1);
      if(!clock.hack) clock.t += dt;            // hacking movement: balance + seconds stop while setting
      applyHands(); applyChrono(dt);
      crownSpin.position.x += ((crownPulled ? 0.14 : 0) - crownSpin.position.x) * Math.min(1, dt*10);
      gears.forEach(g => { g.rotation.y += g.userData.w * dt; });
      balance.rotation.y = clock.hack ? balance.rotation.y : Math.sin(clock.t*TAU*2.0) * 1.5;
      rotor.rotation.y += dt * 0.55;
      if(!chains.length) return;
      G.updateWorldMatrix(true, false);
      const e = G.matrixWorld.elements;
      const s2 = e[0]*e[0] + e[1]*e[1] + e[2]*e[2] || 1;
      // gravity expressed in the watch's own frame, minus the designed pose
      const gx = -e[1]/s2, gy = -e[5]/s2 + 1, gz = -e[9]/s2;
      chains.forEach((c, ci) => {
        const a = accOf(c, dt);
        const k = 1/25;                                          // artistic scale: ~25 units/s² ≈ 1 g
        const ax = (e[0]*a.x + e[1]*a.y + e[2]*a.z)/s2, ay = (e[4]*a.x + e[5]*a.y + e[6]*a.z)/s2, az = (e[8]*a.x + e[9]*a.y + e[10]*a.z)/s2;
        chainStep(c.ch, [gx - ax*k, gy - ay*k, gz - az*k], dt);
        for(let i=0;i<c.nodes.length;i++) c.nodes[i].rotation.x = c.rest[i] + c.ch.d[i];
      });
    };

    /* ================= VARIANTS / TIME API ================= */
    const setVariant = v => {
      if(v.case != null){ caseMat.color.set(v.case); caseBrushed.color.set(v.case); fluteMat.color.set(v.case); gripMat.color.set(v.case); }
      if(v.dial != null){
        const old = dialMat.map;
        dialMat.map = this._dialTexture(THREE, new THREE.Color(v.dial).getHex(), { chrono, minimal, roman, moon, date: dateWin });
        dialMat.needsUpdate = true; if(old) old.dispose();
      }
      if(v.strap != null){ strapMat.color.set(v.strap); braceMat.color.set(v.strap); braceBrushed.color.set(v.strap); }
    };
    const setTime = d => { clock.live = true; clock.frozen = false; applyHands(); };
    const setShowroom = () => { clock.live = false; clock.frozen = true; clock.base = Watch3D.SHOWROOM_SEC; clock.offset = 0; applyHands(); };
    /* set the time: pull the crown (seconds stop), then wind — the crown turns with the hands */
    const setCrownPulled = on => { crownPulled = !!on; clock.hack = !!on; applyHands(); };
    const windTime = sec => { clock.wind += sec; crownSpin.rotation.x += sec/900; applyHands(); };
    const setLive = on => { if(on) setTime(); else setShowroom(); };
    const setClockOffset = sec => { clock.offset = sec || 0; applyHands(); };
    return { group:G, parts, setVariant, setTime, setShowroom, setLive, setClockOffset, setCrownPulled, windTime, update,
      mats:{ caseMat, dialMat, strapMat, braceMat, lumeMat }, bracelet, hasChrono:chrono,
      chrono:{ available:chrono, toggle:chronoToggle, reset:chronoReset, state:() => chr.state, time:() => chr.t } };
  },

  /* ---------- layered explode helpers (shared by cinematic scenes) ----------
     NOTE: these offsets define the exploded layout the home-page callouts
     were designed around — keep them stable. */
  _explodeTable(P){
    return [
      [P.crystal, 0, 3.8, 0],
      [P.bezel, 0, 3.0, 0],
      [P.hands, 0, 2.4, 0],
      [P.dial, 0, 1.7, 0],
      [P.movement, 0, 0.85, 0],
      [P.case, 0, 0, 0],
      [P.caseback, 0, -1.5, 0],
      [P.crown, 2.2, 0.5, 0],
      [P.strapTop, 0, -0.6, -2.4],
      [P.strapBottom, 0, -0.6, 2.4],
    ];
  },
  setExplode(P, t){
    this._explodeTable(P).forEach(([g,x,y,z])=>g.position.set(x*t, y*t, z*t));
  },
  _anchors(P){
    return [
      { key:'crystal',  obj:P.crystal },
      { key:'bezel',    obj:P.bezel },
      { key:'dial',     obj:P.dial },
      { key:'hands',    obj:P.hands },
      { key:'movement', obj:P.movement },
      { key:'case',     obj:P.case },
      { key:'caseback', obj:P.caseback },
      { key:'crown',    obj:P.crown },
      { key:'strap',    obj:P.strapTop },
    ].filter(a=>a.obj && a.obj.isGroup);
  },
  _disposeGroup(root){
    root.traverse(o=>{
      if(o.geometry) o.geometry.dispose();
      if(o.material){ (Array.isArray(o.material)?o.material:[o.material]).forEach(m=>{
        for(const k in m){ const v=m[k]; if(v && v.isTexture) v.dispose(); }
        m.dispose();
      });}
    });
  },
  _smooth(a,b,x){ const t=Math.min(1,Math.max(0,(x-a)/(b-a))); return t*t*(3-2*t); },

  /* The scroll film's camera + pose for explode amount t∈[0,1]. ONE function
     used by the live scroll stage AND by scripts/render-frames, so the baked
     fallback frames and the live render are the same shot. */
  scrollPose(THREE, watch, camera, t, aspect){
    const W = watch.group, P = watch.parts;
    this.setExplode(P, t);
    W.rotation.y = t * 0.55;                 // gentle twist as it opens
    W.rotation.x = 0.45 - t * 0.35;          // reclined at first, flat as it opens
    const from = new THREE.Vector3(0, 5.2, 7.6), to = new THREE.Vector3(0, 8.5, 12.5);
    const lookFrom = new THREE.Vector3(0, 0.2, 0), lookTo = new THREE.Vector3(0, 1.0, 0);
    const look = new THREE.Vector3().lerpVectors(lookFrom, lookTo, t);
    const pos = new THREE.Vector3().lerpVectors(from, to, t);
    const k = Math.pow(Math.max(1, 1.5 / Math.max(aspect || 1.6, 0.3)), 0.9);   // narrow screens: pull back
    pos.sub(look).multiplyScalar(k).add(look);
    camera.position.copy(pos); camera.lookAt(look);
  },

  /* scroll progress → explode amount (shared by live stage and frame renderer) */
  scrollEase(p){ const s = p*p*(3-2*p); return p*0.4 + s*0.6; },

  /* ---------- CINEMATIC HERO (home) ---------- */
  async cinematicHero(canvas, o){
    o = o || {};
    const fallback = () => { const f = o.fallbackEl; if(f) f.style.display='block'; };
    if(!this.supported()){ fallback(); return null; }
    try{
      const { THREE, RoomEnvironment } = await this._three();
      const { renderer, scene, camera } = this._scene(THREE, RoomEnvironment, canvas);
      const spot = new THREE.SpotLight(0xffe2b0, 26, 50, 0.55, 0.55, 1.6);
      spot.position.set(7, 11, 5); scene.add(spot);
      const under = new THREE.PointLight(0xc9a86a, 6, 18); under.position.set(0,-2.5,3); scene.add(under);

      const tilt = new THREE.Group(); scene.add(tilt);
      tilt.rotation.x = 0.52; tilt.rotation.z = -0.05; tilt.position.y = 0.4;
      let watch = null, W = null;
      const mount = cfg => {
        if(W){ tilt.remove(W); this._disposeGroup(W); }
        watch = this.buildWatch(THREE, cfg); W = watch.group;
        W.scale.setScalar(0.92); tilt.add(W);
      };
      const slides = o.slides && o.slides.length ? o.slides : [{ cfg:Object.assign({}, this.FILM_CFG) }];
      let cur = 0;
      mount(slides[0].cfg);

      camera.position.set(0, 1.6, 13.6); camera.lookAt(0, 0.2, 0);
      const layoutShift = () => { tilt.position.x = (canvas.clientWidth||0) > 900 ? 1.7 : 0; };
      this._size(renderer, camera, canvas); layoutShift();
      window.addEventListener('resize', ()=>{ this._size(renderer,camera,canvas); layoutShift(); });

      const reduced = this.reduced();
      let tx=0.5, ty=0.4, rx=0.5, ry=0.4;
      let dragRot=0, spin=0.6, dragging=false, lastX=0, idle=0;
      const heroEl = canvas.closest('.hero') || canvas.parentElement;
      canvas.addEventListener('pointermove', e=>{
        const r=canvas.getBoundingClientRect();
        tx=(e.clientX-r.left)/r.width; ty=(e.clientY-r.top)/r.height;
        if(dragging){ dragRot += (e.clientX-lastX)*0.008; lastX=e.clientX; idle=0; }
      });
      canvas.addEventListener('pointerdown', e=>{ dragging=true; lastX=e.clientX; try{canvas.setPointerCapture(e.pointerId);}catch(_){} idle=0; });
      canvas.addEventListener('pointerup', ()=>{ dragging=false; });
      canvas.addEventListener('pointercancel', ()=>{ dragging=false; });

      const go = i => {
        cur = (i+slides.length)%slides.length;
        canvas.style.opacity='0';
        setTimeout(()=>{
          mount(slides[cur].cfg);
          dragRot = 0; spin = 0.6;
          canvas.style.opacity='1';
          if(o.onSlide) o.onSlide(cur, slides[cur]);
        }, 280);
      };
      let auto = null;
      const autoStart = ()=>{ if(reduced||slides.length<2) return; autoStop();
        auto=setInterval(()=>go(cur+1), 7000); };
      const autoStop = ()=>{ if(auto){ clearInterval(auto); auto=null; } };
      autoStart();
      heroEl.addEventListener('pointerdown', autoStop, { once:true });

      let visible=true;
      if('IntersectionObserver' in window)
        new IntersectionObserver(es=>{visible=es[0].isIntersecting;},{threshold:0.02}).observe(heroEl);
      const clock=new THREE.Clock();
      const tick=()=>{
        requestAnimationFrame(tick);
        if(!visible||document.hidden) return;
        const dt=Math.min(clock.getDelta(),0.05);
        rx+=(tx-rx)*0.05; ry+=(ty-ry)*0.05;
        idle+=dt;
        if(!reduced&&!dragging&&idle>2) spin+=dt*0.12;
        W.rotation.y = dragRot + spin + (rx-0.5)*0.7;
        W.rotation.x = (ry-0.5)*0.22;
        const prog=Math.min(1,Math.max(0,window.scrollY/((heroEl.offsetHeight||800)*0.9)));
        tilt.position.y = 0.4 - prog*2.2;
        heroEl.style.setProperty('--hero-fade', (1-prog).toFixed(3));
        if(!reduced){ const te = clock.elapsedTime*0.32; spot.position.set(7*Math.cos(te), 11, 5 + 2*Math.sin(te)); }   // light glides across the steel
        if(!reduced) watch.update(dt);          // ticking hands, escapement, link-chain physics
        renderer.render(scene,camera);
      };
      tick();
      return { go, next:()=>go(cur+1), prev:()=>go(cur-1) };
    }catch(e){ fallback(); return null; }
  },

  /* ---------- SCROLL EXPLODE (home) ----------
     Live, GPU-rendered version of the scroll film. Same pinned stage and
     the same scroll→progress mapping as FrameSequence; the watch twists open
     layer by layer, the hands advance with the scroll, the bracelet swings
     as the layers part. Returns null (and calls onFallback) if WebGL or
     anything else fails, so the caller can fall back to the baked frames. */
  async explodeScroll(canvas, o){
    o = o || {};
    if(!this.supported()){ if(o.onFallback) o.onFallback(); return null; }
    try{
      const { THREE, RoomEnvironment } = await this._three();
      const { renderer, scene, camera } = this._scene(THREE, RoomEnvironment, canvas);
      const spot = new THREE.SpotLight(0xffe2b0, 22, 50, 0.6, 0.55, 1.6);
      spot.position.set(5, 12, 6); scene.add(spot);
      const watch = this.buildWatch(THREE, o.cfg || this.FILM_CFG);
      const W = watch.group, P = watch.parts;
      scene.add(W);
      camera.fov = 30;
      this._size(renderer, camera, canvas);

      // callout anchors: a point (in the layer's own frame) that sits on the visible part
      const ANCH = {
        crystal:[P.crystal,[0,0.93,0]], bezel:[P.bezel,[0,0.62,1.84]], dial:[P.dial,[0,0.3,1.2]],
        hands:[P.hands,[0.35,0.43,-0.45]], movement:[P.movement,[0,-0.1,0.95]], case:[P.case,[0,0,2.0]],
        caseback:[P.caseback,[0.9,-0.46,0.9]], crown:[P.crown,[2.34,0,0]], strap:[P.strapBottom,[0,-2.2,3.3]]
      };
      const v3 = new THREE.Vector3();
      const project = key => {
        const a = ANCH[key]; if(!a) return null;
        a[0].localToWorld(v3.set(a[1][0], a[1][1], a[1][2])); v3.project(camera);
        return { x:v3.x*0.5+0.5, y:-v3.y*0.5+0.5, visible:v3.z<1 };
      };
      const ease = p => this.scrollEase(p);
      const render = p => {
        const t = ease(p);
        this.scrollPose(THREE, watch, camera, t, camera.aspect);
        watch.setClockOffset(p*2400);          // minute hand travels 40 min over the scroll
        spot.position.set(-7 + 15*p, 12, 6);   // a light sweeps across the polished surfaces as you scroll
        renderer.render(scene, camera);
        if(o.onProgress) o.onProgress(p, t, project);
      };

      const reduced = this.reduced();
      const stage = o.stageEl;
      if(reduced){
        watch.setShowroom(); render(1);
        window.addEventListener('resize', ()=>{ this._size(renderer,camera,canvas); render(1); });
        if(o.onReady) o.onReady();
        return { project, setP:render };
      }

      let target = 0, cur = 0, visible = true;
      const measure = () => {                  // identical mapping to FrameSequence._measure
        const r = stage.getBoundingClientRect();
        const total = Math.max(1, r.height - window.innerHeight);
        target = Math.min(1, Math.max(0, -r.top/total));
      };
      window.addEventListener('scroll', measure, { passive:true });
      window.addEventListener('resize', ()=>{ this._size(renderer,camera,canvas); measure(); });
      measure(); cur = target;
      if('IntersectionObserver' in window)
        new IntersectionObserver(es=>{visible=es[0].isIntersecting;},{threshold:0}).observe(stage);
      const clock = new THREE.Clock();
      watch.update(0.016); render(cur);       // first frame immediately
      if(o.onReady) o.onReady();
      (function tick(){
        requestAnimationFrame(tick);
        if(!visible || document.hidden) return;
        const dt = Math.min(clock.getDelta(), 0.05);
        cur += (target-cur)*(1-Math.exp(-dt*7));
        if(Math.abs(target-cur) < 0.0004) cur = target;
        watch.update(dt);
        render(cur);
      })();
      return { project, setP:p=>{ target=p; } };
    }catch(e){ console.warn('[Watch3D] live scroll stage unavailable:', e); if(o.onFallback) o.onFallback(); return null; }
  },

  /* ---------- HERO ---------- */
  async hero(canvas, o){
    o = o || {};
    const fallback = () => { const f = o.fallbackEl; if(f) f.style.display='block'; };
    if(!this.supported()){ fallback(); return; }
    try{
      const { THREE, RoomEnvironment } = await this._three();
      const { renderer, scene, camera } = this._scene(THREE, RoomEnvironment, canvas);
      const watch = this.buildWatch(THREE, o.cfg || this.FILM_CFG);
      const W = watch.group;
      scene.add(W);
      camera.position.set(0, 3.4, 9.2); camera.lookAt(0,-0.4,0);
      this._size(renderer, camera, canvas);
      window.addEventListener('resize', ()=>this._size(renderer,camera,canvas));

      const reduced = this.reduced();
      let tx=0.5, ty=0.35, rx=0.5, ry=0.35;
      let dragRot = 0, spin = 0.5, dragging = false, lastX = 0, idle = 0;
      const heroEl = canvas.closest('.hero') || canvas.parentElement;
      canvas.addEventListener('pointermove', e=>{
        const r = canvas.getBoundingClientRect();
        tx = (e.clientX - r.left)/r.width; ty = (e.clientY - r.top)/r.height;
      });
      canvas.addEventListener('pointerdown', e=>{ dragging=true; lastX=e.clientX; canvas.setPointerCapture(e.pointerId); idle=0; });
      canvas.addEventListener('pointerup', ()=>{ dragging=false; });
      canvas.addEventListener('pointercancel', ()=>{ dragging=false; });
      canvas.addEventListener('pointermove', e=>{ if(dragging){ dragRot += (e.clientX-lastX)*0.008; lastX=e.clientX; idle=0; } });

      let visible = true;
      if('IntersectionObserver' in window){
        new IntersectionObserver(es=>{visible = es[0].isIntersecting;},{threshold:0.02}).observe(heroEl);
      }
      const clock = new THREE.Clock();
      const tick = ()=>{
        requestAnimationFrame(tick);
        if(!visible || document.hidden) return;
        const dt = Math.min(clock.getDelta(), 0.05);
        rx += (tx-rx)*0.045; ry += (ty-ry)*0.045;
        idle += dt;
        if(!reduced && !dragging && idle > 2.5) spin += dt*0.15;
        W.rotation.y = dragRot + spin + (rx-0.5)*0.9;
        W.rotation.x = (ry-0.5)*0.35;
        W.rotation.z = (rx-0.5)*0.06;
        const prog = Math.min(1, Math.max(0, window.scrollY / (heroEl.offsetHeight||800)));
        camera.position.z = 9.2 + prog*4.5;
        camera.position.y = 3.4 - prog*1.2;
        camera.lookAt(0,-0.4+prog*0.6,0);
        W.position.y = -prog*1.4;
        if(!reduced) watch.update(dt);
        renderer.render(scene, camera);
      };
      tick();
    }catch(e){ fallback(); }
  },

  /* ---------- PRODUCT VIEWER ---------- */
  async viewer(canvas, product, o){
    o = o || {};
    const setFallback = () => { if(o.onFallback) o.onFallback(); };
    if(!this.supported()){ setFallback(); return null; }
    try{
      const { THREE, RoomEnvironment, OrbitControls } = await this._three();
      const { renderer, scene, camera } = this._scene(THREE, RoomEnvironment, canvas);
      camera.position.set(0, 7.8, 4.6); camera.lookAt(0,0,0);
      this._size(renderer, camera, canvas);
      window.addEventListener('resize', ()=>this._size(renderer,camera,canvas));

      let controls = null;
      if(OrbitControls && !this.reduced()){
        controls = new OrbitControls(camera, canvas);
        controls.enableDamping = true; controls.dampingFactor = 0.06;
        controls.minDistance = 5; controls.maxDistance = 16;
        controls.maxPolarAngle = Math.PI*0.72; controls.enablePan = false;
        controls.autoRotate = true; controls.autoRotateSpeed = 0.9;
      }
      const views = {
        front:[0, 8.6, 3.4], back:[0, -7.6, 4.4], side:[8.8, 1.6, 1.2],
        wrist:[4.6, 2.2, 7.2], top:[0, 3.2, 9.4], exploded:[0,5.2,13.5]
      };
      let camTween = null;
      let exT=0,exTarget=0,live=false,hotspots=[];
      let watch = null, W = null, anchors = [], lume = null, lightDirty = true;
      let cfgNow = Object.assign({}, product.cfg || {});
      /* (re)build the watch in place: camera, lighting, explode state, live/showroom time survive */
      const mount = cfg => {
        if(W){ scene.remove(W); Watch3D._disposeGroup(W); }
        watch = Watch3D.buildWatch(THREE, cfg);
        if(live) watch.setLive(true); else watch.setShowroom();      // 10:09:35 pose unless live
        W = watch.group; scene.add(W);
        anchors = Watch3D._anchors(watch.parts);
        lume = watch.mats.lumeMat;
        Watch3D.setExplode(watch.parts, exT);
        if(setting) watch.setCrownPulled(true);
        lightDirty = true;
      };
      let setting = false;
      const goView = name => {
        const v = views[name] || views.front;
        if(controls){ controls.autoRotate = false; }
        camTween = { from:camera.position.clone(), to:new THREE.Vector3(v[0],v[1],v[2]), t:0 };
        exTarget=name==='exploded'?1:0;
        if(o.onView) o.onView(name);
      };
      const setExplode=v=>{exTarget=Math.max(0,Math.min(1,v));};
      const setLiveTime=on=>{ live=!!on; watch.setLive(live); if(setting) watch.setCrownPulled(true); if(o.onLiveTime) o.onLiveTime(live); };
      const setHotspots=els=>{hotspots=(els||[]).map((el,i)=>({el,i}));};
      const v3=new THREE.Vector3();

      /* lighting presets + night view (lume glows, room goes dark) */
      const lights = { key:null, rim:null, warm:null, amb:null };
      scene.children.forEach(o => {
        if(o.isDirectionalLight){ if(!lights.key) lights.key = o; else lights.rim = o; }
        else if(o.isPointLight) lights.warm = o; else if(o.isAmbientLight) lights.amb = o;
      });
      const PRESETS = {
        studio:   { key:[0xfff1dd, 2.4], rim:[0xbcd0ff, 1.2], warm:12, amb:0.1,  exp:1.1 },
        dramatic: { key:[0xffe2b8, 3.6], rim:[0x9db8ff, 2.2], warm:4,  amb:0.02, exp:0.92 },
        daylight: { key:[0xffffff, 1.9], rim:[0xdbe8ff, 1.6], warm:6,  amb:0.38, exp:1.22 },
      };
      const ORDER = ['studio', 'dramatic', 'daylight'];
      let preset = 'studio', night = 0, nightTarget = 0;
      const lumeDay = new THREE.Color(0xb8dcaa), lumeNight = new THREE.Color(0x7dffb8);
      const applyLighting = () => {
        const L = PRESETS[preset], k = 1 - 0.9*night;
        if(lights.key){ lights.key.color.setHex(L.key[0]); lights.key.intensity = L.key[1]*k; }
        if(lights.rim){ lights.rim.color.setHex(L.rim[0]); lights.rim.intensity = L.rim[1]*k; }
        if(lights.warm) lights.warm.intensity = L.warm*k;
        if(lights.amb)  lights.amb.intensity = L.amb*k;
        renderer.toneMappingExposure = L.exp*(1 - 0.72*night);
        if(lume){ lume.emissiveIntensity = 0.35 + night*4.4; lume.emissive.copy(lumeDay).lerp(lumeNight, night); }
      };
      const setNight = on => { nightTarget = on ? 1 : 0; };
      const setLighting = name => { if(PRESETS[name]){ preset = name; lightDirty = true; } return preset; };
      const cycleLighting = () => setLighting(ORDER[(ORDER.indexOf(preset)+1) % ORDER.length]);
      /* live configurator: {finish, dial, strapType:'bracelet'|'leather', leather, hands} */
      const configure = opts => { cfgNow = Watch3D.resolveCfg(cfgNow, opts); mount(cfgNow); return Object.assign({}, cfgNow); };
      /* set-time mode: crown pulls out, seconds hand stops, dragging winds the hands */
      let dragX = null;
      const setTimeMode = on => {
        setting = !!on; watch.setCrownPulled(setting);
        if(controls){ controls.enabled = !setting; if(setting) controls.autoRotate = false; }
        canvas.style.cursor = setting ? 'ew-resize' : '';
        dragX = null; return setting;
      };
      canvas.addEventListener('pointerdown', e => { if(!setting) return; dragX = e.clientX; try{ canvas.setPointerCapture(e.pointerId); }catch(_){} });
      canvas.addEventListener('pointermove', e => { if(!setting || dragX == null) return; watch.windTime((e.clientX - dragX) * 36); dragX = e.clientX; });   // 36 s of watch time per px
      const endDrag = () => { dragX = null; };
      canvas.addEventListener('pointerup', endDrag); canvas.addEventListener('pointercancel', endDrag);
      /* transparent-background PNG of the current view */
      const snapshot = () => {
        renderer.render(scene, camera);
        const url = canvas.toDataURL('image/png');
        const a = document.createElement('a');
        a.href = url; a.download = String(product.name || 'horloge').toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.png';
        document.body.appendChild(a); a.click(); a.remove();
        return url;
      };

      mount(cfgNow);
      const clock = new THREE.Clock();
      let visible = true;
      if('IntersectionObserver' in window){
        new IntersectionObserver(es=>{visible=es[0].isIntersecting;},{threshold:0.02}).observe(canvas);
      }
      const reduced = this.reduced();
      (function tick(){
        requestAnimationFrame(tick);
        if(!visible || document.hidden) return;
        const dt = Math.min(clock.getDelta(),0.05);
        if(camTween){
          camTween.t = Math.min(1, camTween.t + dt*1.6);
          const e = 1-Math.pow(1-camTween.t,3);
          camera.position.lerpVectors(camTween.from, camTween.to, e);
          if(camTween.t>=1) camTween=null;
        }
        if(Math.abs(exTarget-exT)>0.001){ exT+=(exTarget-exT)*Math.min(1,dt*4); Watch3D.setExplode(watch.parts,exT); }
        if(!reduced) watch.update(dt); else if(watch.hasChrono) watch.update(dt);
        if(Math.abs(nightTarget-night) > 0.001){ night += (nightTarget-night)*Math.min(1, dt*3); lightDirty = true; }
        else if(night !== nightTarget){ night = nightTarget; lightDirty = true; }
        if(lightDirty){ applyLighting(); lightDirty = false; }
        if(controls) controls.update();
        camera.lookAt(0,0,0);
        const show=exT>0.3;
        hotspots.forEach(({el,i})=>{
          const a=anchors[i]; if(!a) return;
          a.obj.getWorldPosition(v3); v3.y+=0.4; v3.project(camera);
          const r=canvas.getBoundingClientRect();
          el.style.left=((v3.x*0.5+0.5)*r.width)+'px';
          el.style.top=((-v3.y*0.5+0.5)*r.height)+'px';
          el.style.display=(show&&v3.z<1)?'grid':'none';
        });
        renderer.render(scene, camera);
      })();
      const chrono = { get available(){ return !!watch.hasChrono; }, toggle:() => watch.chrono.toggle(), reset:() => watch.chrono.reset(),
        state:() => watch.chrono.state(), time:() => watch.chrono.time() };
      return { setVariant:v => { cfgNow = Object.assign(cfgNow, v.case != null ? { case:v.case } : {}, v.dial != null ? { dial:v.dial } : {}, v.strap != null ? { strap:v.strap } : {}); return watch.setVariant(v); },
        goView, setExplode, setLiveTime, setHotspots,
        configure, setTimeMode, timeMode:() => setting, config:() => Object.assign({}, cfgNow),
        setNight, setLighting, cycleLighting, snapshot, chrono, lighting:()=>preset,
        moonInfo:()=>Watch3D.moonPhase(new Date()), exploded:()=>exT>0.5, liveTime:()=>live };
    }catch(e){ setFallback(); return null; }
  },

  /* ---------- EXPLODED VIEW (craft page) ---------- */
  async exploded(canvas, o){
    o = o || {};
    if(!this.supported()){ if(o.onFallback) o.onFallback(); return null; }
    try{
      const { THREE, RoomEnvironment } = await this._three();
      const { renderer, scene, camera } = this._scene(THREE, RoomEnvironment, canvas);
      const watch = this.buildWatch(THREE, { case:0xd8a07a, strap:0xd8a07a, dial:0x141416, hands:'gold', bracelet:true });
      const W = watch.group, P = watch.parts;
      W.rotation.x = 0.12;
      scene.add(W);
      camera.position.set(0, 3.6, 11.5); camera.lookAt(0,0.4,0);
      this._size(renderer, camera, canvas);
      window.addEventListener('resize', ()=>this._size(renderer,camera,canvas));

      const offs = [
        [P.crystal, 0, 3.6, 0], [P.hands, 0, 2.7, 0], [P.dial, 0, 1.8, 0],
        [P.movement, 0, 0.9, 0], [P.case, 0, 0, 0], [P.caseback, 0, -1.5, 0],
        [P.crown, 1.9, 0.4, 0], [P.strapTop, 0, -0.5, -2.2], [P.strapBottom, 0, -0.5, 2.2],
      ];
      const anchors = [
        { p:P.crystal, n:0 }, { p:P.hands, n:1 }, { p:P.dial, n:2 },
        { p:P.movement, n:3 }, { p:P.case, n:4 }, { p:P.caseback, n:5 },
      ];
      let t = 0, tTarget = 0;
      const range = o.rangeEl;
      if(range) range.addEventListener('input', ()=>{ tTarget = parseFloat(range.value); });
      const spots = (o.hotspots||[]).map((el,i)=>({el, i}));
      const v3 = new THREE.Vector3();
      const clock = new THREE.Clock();
      let visible = true;
      if('IntersectionObserver' in window){
        new IntersectionObserver(es=>{visible=es[0].isIntersecting;},{threshold:0.02}).observe(canvas);
      }
      (function tick(){
        requestAnimationFrame(tick);
        if(!visible || document.hidden) return;
        const dt = Math.min(clock.getDelta(),0.05);
        t += (tTarget - t)*Math.min(1, dt*4);
        offs.forEach(([grp,x,y,z])=>grp.position.set(x*t, y*t, z*t));
        if(!Watch3D.reduced()){ W.rotation.y += dt*0.15; watch.update(dt); }
        const show = t > 0.3;
        spots.forEach(({el,i})=>{
          const a = anchors[i]; if(!a) return;
          a.p.getWorldPosition(v3); v3.y += 0.4;
          v3.project(camera);
          const r = canvas.getBoundingClientRect();
          const x = (v3.x*0.5+0.5)*r.width, y = (-v3.y*0.5+0.5)*r.height;
          el.style.left = x+'px'; el.style.top = y+'px';
          el.style.display = (show && v3.z<1) ? 'grid' : 'none';
        });
        renderer.render(scene, camera);
      })();
      return { setT:v=>{ tTarget=v; if(range) range.value=v; } };
    }catch(e){ if(o.onFallback) o.onFallback(); return null; }
  }
};
