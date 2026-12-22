// Licensure Tactics: Step 1, a big explorable village with a camera that follows the hero.
// Everything about how the map looks and how taps work lives in this one file.
//
// Coordinate notes
//   r, c   = grid row and column in the map data.
//   Screen layout: increasing r walks down and to the left, increasing c walks down and to the right.
//   depth  = r + c. Tiles with a smaller depth are farther from the viewer and are drawn first.
//   One tile is drawn as a diamond WD wide and HD tall. One height level is LV pixels tall.
//   The camera is fixed at one angle. It follows the hero and only draws the tiles on screen.
(() => {
  'use strict';

  /* ------------------------------------------------------------------ */
  /* Settings                                                            */
  /* ------------------------------------------------------------------ */
  const ROWS = 40, COLS = 40;
  const WD = 100;            // tile diamond width in world pixels
  const HD = 55;             // tile diamond height (matches the art ratio)
  const LV = 55;             // height of one level (matches the cliff block art)
  const CLIMB_LIMIT = 1;     // largest height change allowed in one step
  const START = { r: 25, c: 20 };
  const ART = '../assets/';  // art lives in the repo-level /assets folder
  const SPRITE_H = 120;      // Listener height in world pixels
  const TREE_H = 122;        // tree height in world pixels
  const FLAT_ART = { g: 'grass', p: 'path', s: 'stone', w: 'water' }; // terrain letter to ground art
  const STEP_MS = 260;       // time to walk one tile on a short trip
  // Long trips walk faster so crossing the whole village never feels slow.
  const stepMs = tilesLeft => Math.max(90, Math.min(STEP_MS, STEP_MS - (tilesLeft - 6) * 8));
  const TILES_ACROSS = 10;   // how many tiles fit across the screen at the default zoom
  const ZOOM_MIN = 0.6, ZOOM_MAX = 2;

  /* ------------------------------------------------------------------ */
  /* Map data                                                            */
  /* Built from rectangles and roads so the whole village is easy to     */
  /* read and change. Terrain: g grass, p path, s stone, w water.        */
  /* Water and trees block movement. Every other tile is walkable.       */
  /* ------------------------------------------------------------------ */
  function mulberry32(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function buildWorld() {
    const grid = fill => Array.from({ length: ROWS }, () => Array(COLS).fill(fill));
    const T = grid('g'), H = grid(0), TREE = grid(false), keep = grid(false);
    const rnd = mulberry32(20261221);
    const inMap = (r, c) => r >= 0 && c >= 0 && r < ROWS && c < COLS;
    const rect = (r0, c0, r1, c1, fn) => {
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (inMap(r, c)) fn(r, c);
    };
    // A road is a strip of path. Where it crosses the stream it becomes stepping stones (a ford).
    const road = (r0, c0, r1, c1) => rect(r0, c0, r1, c1, (r, c) => {
      T[r][c] = T[r][c] === 'w' ? 's' : 'p'; H[r][c] = 0; keep[r][c] = true;
    });

    // The stream winds from north to south on the east side.
    const streamCol = r => Math.round(31 + 1.6 * Math.sin(r / 4.5));
    for (let r = 0; r < ROWS; r++) { T[r][streamCol(r)] = 'w'; T[r][streamCol(r) + 1] = 'w'; }

    // Village square.
    rect(17, 17, 22, 22, (r, c) => { T[r][c] = 's'; keep[r][c] = true; });

    // Roads out of the square.
    road(23, 19, 38, 20);   // south road, where the Listener starts
    road(19, 4, 20, 16);    // west road to the forest
    road(19, 23, 20, 38);   // east road, crosses the stream and runs to the ruined gate
    road(9, 19, 16, 20);    // north road
    road(8, 8, 9, 19);      // branch west to Warden's Hill
    road(8, 21, 9, 38);     // north east road, second ford
    road(33, 21, 34, 38);   // south east road, third ford

    // Warden's Hill in the far north corner: a low ring with a stone top.
    rect(0, 0, 7, 7, (r, c) => { H[r][c] = 1; keep[r][c] = true; });
    rect(1, 1, 5, 5, (r, c) => { H[r][c] = 2; T[r][c] = 's'; });

    // Ruined gate in the east: a stone yard with trees on the north and south edges.
    rect(17, 36, 22, 38, (r, c) => { T[r][c] = 's'; keep[r][c] = true; });
    rect(15, 35, 16, 38, (r, c) => { if (!keep[r][c]) TREE[r][c] = true; });
    rect(23, 35, 24, 38, (r, c) => { if (!keep[r][c]) TREE[r][c] = true; });

    // Old stone floor south of the gate.
    rect(27, 35, 31, 38, (r, c) => { if (!keep[r][c] && rnd() < 0.45) T[r][c] = 's'; });

    // Ponds. They block walking, so roads and clearings go around them.
    const pond = (cr, cc, rr, rc) => rect(0, 0, ROWS - 1, COLS - 1, (r, c) => {
      if (!keep[r][c] && ((r - cr) / rr) ** 2 + ((c - cc) / rc) ** 2 <= 1) { T[r][c] = 'w'; H[r][c] = 0; keep[r][c] = true; }
    });
    pond(33, 8, 3.2, 4.6);
    pond(13, 11, 1.8, 2.6);
    pond(31, 26, 2.2, 2.8);

    // Small grassy mounds for variety.
    for (const m of [[[28, 11], [28, 12], [29, 11]], [[12, 26], [12, 27], [13, 26]], [[36, 28], [36, 29]], [[25, 33], [25, 34], [26, 33]], [[12, 3], [12, 4], [13, 3]]]) {
      for (const [r, c] of m) if (!keep[r][c] && T[r][c] === 'g') H[r][c] = 1;
    }

    // Trees. Dense forest in the west, light groves elsewhere, and a ragged edge around the map.
    const plant = (r0, c0, r1, c1, density) => rect(r0, c0, r1, c1, (r, c) => {
      if (!keep[r][c] && T[r][c] === 'g' && H[r][c] === 0 && !TREE[r][c] && rnd() < density) TREE[r][c] = true;
    });
    plant(22, 1, 38, 15, 0.34);
    plant(9, 1, 17, 8, 0.28);
    plant(10, 24, 17, 28, 0.2);
    plant(24, 22, 38, 30, 0.14);
    plant(0, 0, ROWS - 1, COLS - 1, 0.035);
    for (let i = 0; i < ROWS; i++) {
      for (const [r, c] of [[0, i], [ROWS - 1, i], [i, 0], [i, COLS - 1]]) {
        if (!keep[r][c] && T[r][c] === 'g' && H[r][c] === 0 && rnd() < 0.55) TREE[r][c] = true;
      }
    }
    // The start tile and the square must stay clear.
    TREE[START.r][START.c] = false;

    // Seal off any pocket of grass that no road can reach, so no tile is a dead end.
    const blockedAt = (r, c) => T[r][c] === 'w' || TREE[r][c];
    const reach = floodFrom(START.r, START.c, H, blockedAt);
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      if (!blockedAt(r, c) && !reach[r * COLS + c] && H[r][c] === 0) TREE[r][c] = true;
    }
    return { T, H, TREE };
  }
  function floodFrom(sr, sc, H, blockedAt) {
    const seen = new Uint8Array(ROWS * COLS), queue = [sr * COLS + sc];
    seen[queue[0]] = 1;
    for (let q = 0; q < queue.length; q++) {
      const r = (queue[q] / COLS) | 0, c = queue[q] % COLS;
      for (const [nr, nc] of [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]]) {
        if (nr < 0 || nc < 0 || nr >= ROWS || nc >= COLS) continue;
        const k = nr * COLS + nc;
        if (seen[k] || blockedAt(nr, nc) || Math.abs(H[nr][nc] - H[r][c]) > CLIMB_LIMIT) continue;
        seen[k] = 1; queue.push(k);
      }
    }
    return seen;
  }
  const { T, H, TREE } = buildWorld();

  // Every tile in back to front order, with its world position worked out once.
  const order = [];
  for (let s = 0; s <= ROWS + COLS - 2; s++) {
    for (let r = 0; r < ROWS; r++) {
      const c = s - r;
      if (c < 0 || c >= COLS) continue;
      order.push({ r, c, s, px: (c - r) * WD / 2, py: (c + r) * HD / 2 });
    }
  }
  const orderIndex = new Int32Array(ROWS * COLS);
  order.forEach((t, i) => { orderIndex[t.r * COLS + t.c] = i; });
  const tile = (r, c) => order[orderIndex[r * COLS + c]];

  /* ------------------------------------------------------------------ */
  /* State                                                               */
  /* ------------------------------------------------------------------ */
  const state = {
    unit: { r: START.r, c: START.c },  // logical tile
    vis: { r: START.r, c: START.c, z: H[START.r][START.c] }, // drawn position while walking
    heading: { dr: -1, dc: 0 },        // world direction the Listener faces
    hover: null,
    debug: false
  };
  let anim = null;
  // The camera looks at world point (x, y). While follow is on it glides after the hero.
  const cam = { x: 0, y: 0, follow: true, zoom: 1 };
  const view = { s: 1, ox: 0, oy: 0 };
  let cw = 1, ch = 1, dpr = 1, baseScale = 1;
  const BX0 = -(ROWS - 1) * WD / 2 - WD / 2 - 120, BX1 = (COLS - 1) * WD / 2 + WD / 2 + 120;
  const BY0 = -2 * LV - HD - 60, BY1 = (ROWS + COLS - 2) * HD / 2 + HD / 2 + 90;
  const CAM_DROP = 14;       // the hero sits a little below screen center

  /* ------------------------------------------------------------------ */
  /* Elements                                                            */
  /* ------------------------------------------------------------------ */
  const root = document.getElementById('game-root');
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const toastEl = document.getElementById('message');
  let toastTimer = 0;

  function toast(text, sticky) {
    toastEl.textContent = text;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    if (!sticky) toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2800);
  }

  /* ------------------------------------------------------------------ */
  /* Art loading                                                         */
  /* ------------------------------------------------------------------ */
  const IMAGES = {};
  const MISSING = [];
  function loadImage(key, file) {
    return new Promise(resolve => {
      const img = new Image();
      img.onload = () => { IMAGES[key] = img; resolve(); };
      img.onerror = () => { MISSING.push(file); resolve(); };
      img.src = ART + file;
    });
  }
  function loadAll() {
    const jobs = [];
    const tiles = { grass: 'iso-grass', path: 'iso-path', stone: 'iso-stone', water: 'iso-water',
      'cliff-grass': 'iso-cliff-grass', 'cliff-stone': 'iso-cliff-stone', tree: 'iso-tree' };
    for (const [key, name] of Object.entries(tiles)) jobs.push(loadImage(key, 'tiles/' + name + '.webp'));
    // The right-facing art is a back view, so right is drawn by mirroring the clean left profile.
    for (const dir of ['front', 'back', 'left']) {
      jobs.push(loadImage(dir + '-idle', dir + '-idle.webp'));
      for (let n = 1; n <= 4; n++) jobs.push(loadImage(dir + '-walk-' + n, dir + '-walk-' + n + '.webp'));
    }
    return Promise.all(jobs);
  }

  /* ------------------------------------------------------------------ */
  /* Drawing                                                             */
  /* ------------------------------------------------------------------ */
  // World position of the CENTER OF A TILE'S TOP FACE at elevation z (in levels).
  function worldPos(r, c, z) { return { x: (c - r) * WD / 2, y: (c + r) * HD / 2 - z * LV }; }

  function artMissing(px, py, name) {
    ctx.save();
    ctx.fillStyle = 'rgba(120,120,120,.8)';
    ctx.beginPath();
    ctx.moveTo(px, py - HD / 2); ctx.lineTo(px + WD / 2, py); ctx.lineTo(px, py + HD / 2); ctx.lineTo(px - WD / 2, py);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = '10px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('ART MISSING', px, py - 2); ctx.fillText(name, px, py + 10);
    ctx.restore();
  }
  // Every tile image is scaled so its diamond is exactly WD wide, then its top-face center is placed at (px, py).
  // All art has a 3 pixel transparent margin, so the usable width is (image width - 6).
  function drawBlock(key, cube, px, py) {
    const img = IMAGES[key];
    if (!img) { artMissing(px, py, key); return; }
    const k = (WD / (img.width - 6)) * 1.012;
    const cx = (img.width - 1) / 2;
    const cy = cube ? 3 + (img.width - 6) * 0.55 / 2 : (img.height - 1) / 2;
    ctx.drawImage(img, px - cx * k, py - cy * k, img.width * k, img.height * k);
  }
  function drawTree(px, py) {
    const img = IMAGES.tree;
    if (!img) return;
    const k = TREE_H / (img.height - 6);
    ctx.drawImage(img, px - ((img.width - 1) / 2) * k, py + 8 - (img.height - 4) * k, img.width * k, img.height * k);
  }
  function diamond(px, py, scale) {
    const w = WD / 2 * scale, h = HD / 2 * scale;
    ctx.beginPath();
    ctx.moveTo(px, py - h); ctx.lineTo(px + w, py); ctx.lineTo(px, py + h); ctx.lineTo(px - w, py);
    ctx.closePath();
  }
  function drawColumn(t, now) {
    const { r, c } = t;
    const h = H[r][c], kind = T[r][c];
    const top = { x: t.px, y: t.py - h * LV };
    if (h === 0) {
      drawBlock(FLAT_ART[kind] || 'grass', false, top.x, top.y);
    } else {
      for (let level = 1; level <= h; level++) {
        const topmost = level === h;
        drawBlock(topmost && kind !== 's' ? 'cliff-grass' : 'cliff-stone', true, t.px, t.py - level * LV);
      }
    }
    // Highlights sit on the top face.
    const key = r + ',' + c;
    const pulse = 0.5 + 0.5 * Math.sin(now / 260);
    // Blue shows where The Listener is heading: a full tile at the destination, small marks along the way.
    if (route.target && route.target.r === r && route.target.c === c) {
      diamond(top.x, top.y, 0.92);
      ctx.fillStyle = 'rgba(40,150,255,' + (0.4 + 0.16 * pulse) + ')'; ctx.fill();
      ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(150,215,255,.95)'; ctx.stroke();
    } else if (route.set.has(key)) {
      diamond(top.x, top.y, 0.5);
      ctx.fillStyle = 'rgba(90,185,255,.7)'; ctx.fill();
      ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(190,230,255,.9)'; ctx.stroke();
    }
    if (r === state.unit.r && c === state.unit.c) {
      diamond(top.x, top.y, 0.92);
      ctx.fillStyle = 'rgba(244,212,123,.35)'; ctx.fill();
      ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(255,227,155,.95)'; ctx.stroke();
    }
    if (state.hover && state.hover.r === r && state.hover.c === c && !anim) {
      diamond(top.x, top.y, 0.92);
      ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.stroke();
    }
    if (TREE[r][c]) drawTree(top.x, top.y);
    if (state.debug) {
      ctx.save();
      ctx.font = '600 13px monospace'; ctx.textAlign = 'center'; ctx.lineWidth = 3;
      const label = r + ',' + c + ' h' + h;
      ctx.strokeStyle = 'rgba(0,0,0,.85)'; ctx.strokeText(label, top.x, top.y + 4);
      ctx.fillStyle = '#fff'; ctx.fillText(label, top.x, top.y + 4);
      ctx.restore();
    }
  }

  // Heading to sprite. Left and back are real art, right is the left profile mirrored.
  function spriteFor(walkFrame) {
    const { dr, dc } = state.heading;
    const sx = dc - dr, sy = dc + dr;   // screen direction of the heading
    let dir = 'front', mirror = false;
    if (sy > 0 && sx > 0) { dir = 'left'; mirror = true; }  // down right
    else if (sy > 0) dir = 'front';                         // down left
    else if (sx < 0) dir = 'left';                          // up left
    else dir = 'back';                                      // up right
    return { key: dir + (walkFrame ? '-walk-' + walkFrame : '-idle'), mirror };
  }
  function unitWorld() {
    const p = worldPos(state.vis.r, state.vis.c, state.vis.z);
    return { x: p.x, y: p.y + 6 };
  }
  function drawUnit(alpha, setRect) {
    const u = unitWorld();
    const walkFrame = anim ? 1 + ((anim.i * 2 + (anim.t < 0.5 ? 0 : 1)) % 4) : 0;
    const { key, mirror } = spriteFor(walkFrame);
    ctx.save();
    ctx.globalAlpha = alpha;
    if (alpha === 1) { // soft shadow on the ground
      ctx.fillStyle = 'rgba(0,0,0,.35)';
      ctx.beginPath(); ctx.ellipse(u.x, u.y - 2, WD * 0.26, HD * 0.2, 0, 0, Math.PI * 2); ctx.fill();
    }
    const img = IMAGES[key];
    if (!img) { artMissing(u.x, u.y - 20, key); ctx.restore(); return; }
    const k = SPRITE_H / (img.height - 6);
    ctx.translate(u.x, u.y);
    if (mirror) ctx.scale(-1, 1);
    ctx.drawImage(img, -((img.width - 1) / 2) * k, -(img.height - 4) * k, img.width * k, img.height * k);
    ctx.restore();
    // Tap area for selecting the unit. Kept smaller than the sprite so the tile behind his head stays tappable.
    if (setRect) state.unitRect = { x0: u.x - 0.26 * SPRITE_H, x1: u.x + 0.26 * SPRITE_H, y0: u.y - 0.72 * SPRITE_H, y1: u.y + 6 };
  }
  function unitDepth() {
    if (!anim) return state.unit.r + state.unit.c;
    return Math.max(anim.from.r + anim.from.c, anim.to.r + anim.to.c);
  }
  // True when a tree or a taller block in front of the hero covers part of him.
  function heroIsCovered() {
    const u = unitWorld();
    const r0 = Math.round(state.vis.r), c0 = Math.round(state.vis.c);
    for (let dr = 0; dr <= 3; dr++) for (let dc = 0; dc <= 3; dc++) {
      if (dr + dc === 0) continue;
      const r = r0 + dr, c = c0 + dc;
      if (r >= ROWS || c >= COLS) continue;
      const h = H[r][c];
      if (!TREE[r][c] && h <= state.vis.z + 0.5) continue;
      const t = tile(r, c), x = t.px, y = t.py - h * LV;
      if (Math.abs(x - u.x) > WD * 0.55) continue;
      const top = TREE[r][c] ? y + 8 - TREE_H : y - HD / 2;
      const bottom = TREE[r][c] ? y + 8 : y + HD / 2 + h * LV;
      if (bottom > u.y - SPRITE_H && top < u.y) return true;
    }
    return false;
  }

  // The blue route for this frame: the walk in progress, or a preview under the mouse.
  let route = { set: new Set(), target: null };
  let previewKey = '', previewPath = [];
  function routeInfo() {
    const set = new Set();
    let target = null;
    if (anim) {
      for (let i = anim.i; i < anim.path.length; i++) set.add(anim.path[i][0] + ',' + anim.path[i][1]);
      const last = anim.path[anim.path.length - 1];
      target = { r: last[0], c: last[1] };
    } else if (state.hover && state.hover.type === 'tile') {
      const k = state.hover.r + ',' + state.hover.c + '|' + state.unit.r + ',' + state.unit.c;
      if (k !== previewKey) {
        previewKey = k;
        previewPath = blocked(state.hover.r, state.hover.c) ? [] : findPath(state.unit.r, state.unit.c, state.hover.r, state.hover.c);
      }
      for (const [r, c] of previewPath) set.add(r + ',' + c);
      if (previewPath.length) target = { r: state.hover.r, c: state.hover.c };
    }
    return { set, target };
  }

  let drawnTiles = 0;
  function draw(now) {
    route = routeInfo();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr * view.s, 0, 0, dpr * view.s, dpr * view.ox, dpr * view.oy);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    // The part of the world that is on screen. Tiles outside it are skipped.
    const wx0 = -view.ox / view.s, wx1 = (cw - view.ox) / view.s;
    const wy0 = -view.oy / view.s, wy1 = (ch - view.oy) / view.s;
    const depth = unitDepth();
    let unitDrawn = false;
    drawnTiles = 0;
    for (let i = 0; i < order.length; i++) {
      const t = order[i];
      if (t.px + WD / 2 >= wx0 && t.px - WD / 2 <= wx1 &&
          t.py + HD / 2 + 70 >= wy0 && t.py - H[t.r][t.c] * LV - HD - TREE_H <= wy1) {
        drawColumn(t, now); drawnTiles++;
      }
      if (!unitDrawn && (i === order.length - 1 || order[i + 1].s > depth)) { drawUnit(1, true); unitDrawn = true; }
    }
    // If something in front hides the hero, show his outline through it.
    if (heroIsCovered()) drawUnit(0.38, false);
  }

  /* ------------------------------------------------------------------ */
  /* Camera                                                              */
  /* ------------------------------------------------------------------ */
  function clampCam() {
    const halfW = cw / (2 * view.s);
    const top = (ch / 2 + CAM_DROP) / view.s, bottom = (ch / 2 - CAM_DROP) / view.s;
    cam.x = BX1 - BX0 <= halfW * 2 ? (BX0 + BX1) / 2 : Math.min(BX1 - halfW, Math.max(BX0 + halfW, cam.x));
    cam.y = BY1 - BY0 <= top + bottom ? (BY0 + BY1) / 2 : Math.min(BY1 - bottom, Math.max(BY0 + top, cam.y));
  }
  function applyView() {
    view.s = baseScale * cam.zoom;
    clampCam();
    // Snap to whole device pixels so the tiles do not shimmer while the camera glides.
    view.ox = Math.round((cw / 2 - cam.x * view.s) * dpr) / dpr;
    view.oy = Math.round((ch / 2 + CAM_DROP - cam.y * view.s) * dpr) / dpr;
  }
  function updateCamera(dt) {
    if (cam.follow) {
      const u = unitWorld();
      const k = 1 - Math.exp(-dt * 6);
      cam.x += (u.x - cam.x) * k;
      cam.y += (u.y - 40 - cam.y) * k;
    }
    applyView();
  }
  function snapCamera() {
    const u = unitWorld();
    cam.x = u.x; cam.y = u.y - 40; cam.follow = true;
    applyView();
  }
  function recenter() { cam.zoom = 1; cam.follow = true; }
  function zoomBy(factor) {
    cam.zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, cam.zoom * factor));
  }
  function resize() {
    const rect = root.getBoundingClientRect();
    cw = Math.max(1, rect.width); ch = Math.max(1, rect.height);
    dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
    baseScale = Math.min(1.25, Math.max(0.6, cw / (WD * TILES_ACROSS)));
    applyView();
  }

  /* ------------------------------------------------------------------ */
  /* Picking: screen point to tile                                       */
  /* ------------------------------------------------------------------ */
  function toWorld(sx, sy) { return { x: (sx - view.ox) / view.s, y: (sy - view.oy) / view.s }; }
  // Goes from the front of the map to the back, so a tall block in front hides what is behind it.
  function pick(sx, sy) {
    const w = toWorld(sx, sy);
    const ur = state.unitRect;
    if (ur && w.x >= ur.x0 && w.x <= ur.x1 && w.y >= ur.y0 && w.y <= ur.y1) {
      return { r: state.unit.r, c: state.unit.c, type: 'unit' };
    }
    for (let i = order.length - 1; i >= 0; i--) {
      const t = order[i];
      const dx = Math.abs(w.x - t.px);
      if (dx > WD / 2) continue;
      const h = H[t.r][t.c];
      const py = t.py - h * LV;
      const edge = py + (HD / 2) * (1 - dx / (WD / 2));       // lower edge of the top face at this x
      const topEdge = py - (HD / 2) * (1 - dx / (WD / 2));    // upper edge of the top face at this x
      if (w.y >= topEdge && w.y <= edge) return { r: t.r, c: t.c, type: 'tile' };
      if (h > 0 && w.y > edge && w.y <= edge + h * LV) return { r: t.r, c: t.c, type: 'wall' };
    }
    return null;
  }

  /* ------------------------------------------------------------------ */
  /* Movement rules                                                      */
  /* ------------------------------------------------------------------ */
  function blocked(r, c) { return T[r][c] === 'w' || TREE[r][c]; }
  function canStep(r, c, nr, nc) {
    return !blocked(nr, nc) && Math.abs(H[nr][nc] - H[r][c]) <= CLIMB_LIMIT;
  }
  const STEPS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  // Shortest walk from (fr, fc) to (tr, tc). Returns the tiles to step on, not including the start. Empty if there is no way.
  function findPath(fr, fc, tr, tc) {
    const start = fr * COLS + fc, goal = tr * COLS + tc;
    const prev = new Int32Array(ROWS * COLS).fill(-2);
    const queue = [start];
    prev[start] = -1;
    for (let q = 0; q < queue.length && prev[goal] === -2; q++) {
      const r = (queue[q] / COLS) | 0, c = queue[q] % COLS;
      for (const [dr, dc] of STEPS) {
        const nr = r + dr, nc = c + dc;
        if (nr < 0 || nc < 0 || nr >= ROWS || nc >= COLS) continue;
        const k = nr * COLS + nc;
        if (prev[k] !== -2 || !canStep(r, c, nr, nc)) continue;
        prev[k] = queue[q]; queue.push(k);
      }
    }
    if (prev[goal] === -2) return [];
    const path = [];
    for (let cur = goal; cur !== start; cur = prev[cur]) path.unshift([(cur / COLS) | 0, cur % COLS]);
    return path;
  }
  // Lists any walkable tile that can never be reached from the start. Should be empty.
  function validateMap() {
    const seen = floodFrom(START.r, START.c, H, blocked);
    const lost = [];
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      if (!blocked(r, c) && !seen[r * COLS + c]) lost.push(r + ',' + c);
    }
    if (blocked(START.r, START.c)) console.warn('Licensure Tactics: start tile is blocked.');
    if (lost.length) console.warn('Licensure Tactics: unreachable tiles', lost.join(' '));
    return lost;
  }

  function startMove(path) {
    anim = { path, i: 0, t: 0, t0: 0, dur: stepMs(path.length), from: { r: state.unit.r, c: state.unit.c }, to: { r: path[0][0], c: path[0][1] }, fresh: true };
  }
  function updateAnim(now) {
    if (!anim) return;
    if (anim.fresh) {
      anim.t0 = now; anim.fresh = false;
      state.heading = { dr: anim.to.r - anim.from.r, dc: anim.to.c - anim.from.c };
    }
    anim.t = Math.min(1, (now - anim.t0) / anim.dur);
    const e = anim.t;
    const fz = H[anim.from.r][anim.from.c], tz = H[anim.to.r][anim.to.c];
    state.vis.r = anim.from.r + (anim.to.r - anim.from.r) * e;
    state.vis.c = anim.from.c + (anim.to.c - anim.from.c) * e;
    state.vis.z = fz + (tz - fz) * e + Math.sin(Math.PI * e) * (tz !== fz ? 0.22 : 0.06);
    if (anim.t >= 1) {
      state.unit = { r: anim.to.r, c: anim.to.c };
      state.vis = { r: anim.to.r, c: anim.to.c, z: tz };
      anim.i++;
      if (anim.i >= anim.path.length) {
        anim = null;
      } else {
        anim.from = { r: state.unit.r, c: state.unit.c };
        anim.to = { r: anim.path[anim.i][0], c: anim.path[anim.i][1] };
        anim.t0 = now; anim.t = 0;
        state.heading = { dr: anim.to.r - anim.from.r, dc: anim.to.c - anim.from.c };
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /* Input                                                               */
  /* ------------------------------------------------------------------ */
  // Walk to a tile. There is no distance limit. Asking again mid-walk changes course.
  function walkTo(r, c) {
    const from = anim ? anim.to : state.unit;   // while walking, plan from the tile he is about to reach
    if (r === from.r && c === from.c) return false;
    if (T[r][c] === 'w') { toast('Water blocks movement.'); return false; }
    if (TREE[r][c]) { toast('A tree is in the way.'); return false; }
    const path = findPath(from.r, from.c, r, c);
    if (!path.length) { toast('There is no way to walk there.'); return false; }
    cam.follow = true;
    if (anim) {
      anim.path = anim.path.slice(0, anim.i + 1).concat(path);
      anim.dur = stepMs(anim.path.length - anim.i);
      return true;
    }
    startMove(path);
    return true;
  }
  function onTap(sx, sy) {
    const hit = pick(sx, sy);
    if (!hit || hit.type === 'unit') return;
    if (hit.type === 'wall') { toast('That is a cliff face. Tap the top of a tile.'); return; }
    walkTo(hit.r, hit.c);
  }

  const pointers = new Map();
  let gesture = null;
  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
    gesture = { moved: false, start: { x: e.offsetX, y: e.offsetY }, time: performance.now(), pinch: null };
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      gesture.pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom: cam.zoom };
      gesture.moved = true;
    }
  });
  canvas.addEventListener('pointermove', e => {
    const p = pointers.get(e.pointerId);
    if (!p) { // hover (mouse only)
      if (e.pointerType === 'mouse') { const h = pick(e.offsetX, e.offsetY); state.hover = h && h.type !== 'wall' ? h : null; }
      return;
    }
    const nx = e.offsetX, ny = e.offsetY;
    if (pointers.size === 2 && gesture && gesture.pinch) {
      pointers.set(e.pointerId, { x: nx, y: ny });
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      cam.zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, gesture.pinch.zoom * (dist / gesture.pinch.dist)));
      return;
    }
    if (gesture && !gesture.moved && Math.hypot(nx - gesture.start.x, ny - gesture.start.y) > 8) gesture.moved = true;
    if (gesture && gesture.moved) { // dragging looks around. Recenter or tap a tile to follow the hero again.
      cam.x -= (nx - p.x) / view.s; cam.y -= (ny - p.y) / view.s; cam.follow = false;
    }
    pointers.set(e.pointerId, { x: nx, y: ny });
  });
  function endPointer(e, cancelled) {
    const had = pointers.delete(e.pointerId);
    if (!had || !gesture) return;
    if (!cancelled && !gesture.moved && pointers.size === 0 && performance.now() - gesture.time < 600) onTap(e.offsetX, e.offsetY);
    if (pointers.size === 0) gesture = null;
  }
  canvas.addEventListener('pointerup', e => endPointer(e, false));
  canvas.addEventListener('pointercancel', e => endPointer(e, true));
  canvas.addEventListener('pointerleave', () => { state.hover = null; });
  canvas.addEventListener('wheel', e => { e.preventDefault(); zoomBy(Math.exp(-e.deltaY * 0.0015)); }, { passive: false });

  document.getElementById('recenter').addEventListener('click', recenter);
  const help = document.getElementById('help-panel');
  document.getElementById('help').addEventListener('click', () => { help.hidden = !help.hidden; });
  document.getElementById('help-close').addEventListener('click', () => { help.hidden = true; });
  window.addEventListener('keydown', e => {
    const k = e.key.toLowerCase();
    if (k === 'c' || k === 'f') recenter();
    else if (k === 'd') state.debug = !state.debug;
  });

  // Phone in portrait: a full-screen rotate prompt. Landscape gives a bigger view.
  document.getElementById('hint-landscape').addEventListener('click', async () => {
    try {
      if (document.documentElement.requestFullscreen && !document.fullscreenElement) await document.documentElement.requestFullscreen();
      if (screen.orientation && screen.orientation.lock) await screen.orientation.lock('landscape');
    } catch (_) { /* The browser needs a manual rotation. */ }
  });

  /* ------------------------------------------------------------------ */
  /* Start                                                               */
  /* ------------------------------------------------------------------ */
  let loaded = false; // nothing is drawn until the art is ready, so there is no flash of "ART MISSING" boxes
  let last = 0;
  function loop(now) {
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
    last = now;
    updateAnim(now);
    updateCamera(dt);
    if (loaded) draw(now);
    requestAnimationFrame(loop);
  }
  resize(); snapCamera();
  if ('ResizeObserver' in window) new ResizeObserver(resize).observe(root);
  window.addEventListener('resize', resize);
  toast('Loading art…', true);
  loadAll().then(() => {
    loaded = true;
    if (MISSING.length) { console.warn('Licensure Tactics: missing art', MISSING); toast('Some art is missing: ' + MISSING.length + ' file(s). Check the console.'); }
    else toast('Tap anywhere to walk there. Drag to look around.');
    validateMap();
  });
  requestAnimationFrame(loop);

  // Small hook so tests and the debug overlay can read the game state.
  window.LT = { state, view, cam, ROWS, COLS, START, T, H, TREE, pick, findPath, validateMap, walkTo, recenter,
    tileScreen(r, c) { const t = tile(r, c); return { x: t.px * view.s + view.ox, y: (t.py - H[r][c] * LV) * view.s + view.oy }; },
    unitScreen() { const u = unitWorld(); return { x: u.x * view.s + view.ox, y: (u.y - 40) * view.s + view.oy }; },
    drawnTiles() { return drawnTiles; }, heroIsCovered,
    isMoving() { return !!anim; }, MISSING };
})();
