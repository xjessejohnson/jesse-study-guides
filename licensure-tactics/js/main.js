// Licensure Tactics: Step 3 movement prototype (canvas renderer).
// Everything about how the map looks and how taps work lives in this one file.
//
// Coordinate notes
//   r, c      = grid row and column in the map data (world space).
//   rr, cc    = the same tile after the camera rotation (screen space).
//   depth     = rr + cc. Tiles with a smaller depth are farther from the viewer and are drawn first.
//   One tile is drawn as a diamond WD wide and HD tall. One height level is LV pixels tall.
(() => {
  'use strict';

  /* ------------------------------------------------------------------ */
  /* Settings                                                            */
  /* ------------------------------------------------------------------ */
  const SIZE = 12;
  const WD = 100;            // tile diamond width in world pixels
  const HD = 55;             // tile diamond height (matches the art ratio)
  const LV = 55;             // height of one level (matches the cliff block art)
  const CLIMB_LIMIT = 1;    // largest height change allowed in one step
  const START = { r: 8, c: 4 };
  const ART = '../assets/';  // art lives in the repo-level /assets folder
  const SPRITE_H = 120;      // Listener height in world pixels
  const TREE_H = 122;        // tree height in world pixels
  const FLAT_ART = { g: 'grass', p: 'path', s: 'stone', w: 'water' }; // terrain letter to ground art
  const STEP_MS = 260;       // time to walk one tile on a short trip
  // Long trips walk faster so crossing the whole map never feels slow.
  const stepMs = tilesLeft => Math.max(120, Math.min(STEP_MS, STEP_MS - (tilesLeft - 6) * 12));

  /* ------------------------------------------------------------------ */
  /* Map data                                                            */
  /* Heights: 0 to 2.  Terrain: g grass, p path, s stone, w water, T tree */
  /* Water and trees block movement. Every other tile is walkable.       */
  /* ------------------------------------------------------------------ */
  const HEIGHT_ROWS = [
    '222110000000',
    '222110000000',
    '222110000000',
    '111110000000',
    '111110000000',
    '000000000000',
    '000000000000',
    '000000000000',
    '000000000120',
    '000000000110',
    '000000000000',
    '000000000000'
  ];
  const TERRAIN_ROWS = [
    'sssggggwgggg',
    'sssggggwggTg',
    'sssggggwgggg',
    'ggggggTwgggg',
    'gggggggwggTg',
    'gggggggwgggg',
    'ggTggppspppg',   // the stone tile in the stream is a ford (stepping stones)
    'gggggpgwgggg',
    'gggggpgwggsg',
    'gTgggpTwgggg',
    'ggggTggwgggg',
    'gggggggwgggg'
  ];
  const H = HEIGHT_ROWS.map(row => row.split('').map(Number));
  const T = TERRAIN_ROWS.map(row => row.split('').map(ch => (ch === 'T' ? 'g' : ch)));
  const TREE = TERRAIN_ROWS.map(row => row.split('').map(ch => ch === 'T'));

  /* ------------------------------------------------------------------ */
  /* State                                                               */
  /* ------------------------------------------------------------------ */
  const state = {
    camera: 0,                         // 0, 1, 2, 3 = 0, 90, 180, 270 degrees
    unit: { r: START.r, c: START.c },  // logical tile
    vis: { r: START.r, c: START.c, z: H[START.r][START.c] }, // drawn position while walking
    heading: { dr: 1, dc: 0 },         // world direction the Listener faces
    reach: new Map(),                  // every tile The Listener can walk to from where he stands (no distance limit)
    hover: null,
    debug: false
  };
  let anim = null;
  let order = [];
  let bounds = { x: 0, y: 0, w: 1, h: 1 };
  const view = { s: 1, ox: 0, oy: 0, auto: true };
  let cw = 1, ch = 1, dpr = 1;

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
  /* Camera rotation helpers                                             */
  /* ------------------------------------------------------------------ */
  function rotate(r, c, cam) {
    let rr = r, cc = c;
    for (let i = 0; i < cam; i++) [rr, cc] = [cc, SIZE - 1 - rr];
    return [rr, cc];
  }
  function rebuildOrder() {
    order = [];
    for (let s = 0; s <= 2 * (SIZE - 1); s++) {
      for (let rr = 0; rr < SIZE; rr++) {
        const cc = s - rr;
        if (cc < 0 || cc >= SIZE) continue;
        const [r, c] = rotate(rr, cc, (4 - state.camera) % 4); // undo the rotation
        order.push({ r, c, rr, cc, s });
      }
    }
  }
  // World position of the CENTER OF A TILE'S TOP FACE at elevation z (in levels).
  function worldPos(rr, cc, z) {
    return { x: (cc - rr) * WD / 2, y: (cc + rr) * HD / 2 - z * LV };
  }
  function tileTop(r, c) {
    const [rr, cc] = rotate(r, c, state.camera);
    return worldPos(rr, cc, H[r][c]);
  }
  function computeBounds() {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const t of order) {
      const base = worldPos(t.rr, t.cc, 0);
      const top = worldPos(t.rr, t.cc, H[t.r][t.c]);
      x0 = Math.min(x0, base.x - WD / 2); x1 = Math.max(x1, base.x + WD / 2);
      y1 = Math.max(y1, base.y + HD / 2);
      y0 = Math.min(y0, top.y - HD / 2 - (TREE[t.r][t.c] ? TREE_H : 0));
    }
    bounds = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  /* ------------------------------------------------------------------ */
  /* Drawing                                                             */
  /* ------------------------------------------------------------------ */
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
    const { r, c, rr, cc } = t;
    const h = H[r][c], kind = T[r][c];
    const top = worldPos(rr, cc, h);
    if (h === 0) {
      drawBlock(FLAT_ART[kind] || 'grass', false, top.x, top.y);
    } else {
      for (let level = 1; level <= h; level++) {
        const p = worldPos(rr, cc, level);
        const topmost = level === h;
        drawBlock(topmost && kind !== 's' ? 'cliff-grass' : 'cliff-stone', true, p.x, p.y);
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
      const label = r + ',' + c + ' h' + h + (state.reach.has(key) ? ' *' : '');
      ctx.strokeStyle = 'rgba(0,0,0,.85)'; ctx.strokeText(label, top.x, top.y + 4);
      ctx.fillStyle = '#fff'; ctx.fillText(label, top.x, top.y + 4);
      ctx.restore();
    }
  }

  // Heading to sprite. Left and back are real art, right is the left profile mirrored.
  function spriteFor(walkFrame) {
    let dr = state.heading.dr, dc = state.heading.dc;
    for (let i = 0; i < state.camera; i++) [dr, dc] = [dc, -dr];
    const sx = dc - dr, sy = dc + dr;   // screen direction of the heading
    let dir = 'front', mirror = false;
    if (sy > 0 && sx > 0) { dir = 'left'; mirror = true; }  // down right
    else if (sy > 0) dir = 'front';                         // down left
    else if (sx < 0) dir = 'left';                          // up left
    else dir = 'back';                                      // up right
    return { key: dir + (walkFrame ? '-walk-' + walkFrame : '-idle'), mirror };
  }
  function unitScreen() {
    // Rotation is applied to the interpolated grid position by rotating the float coordinates.
    let rr = state.vis.r, cc = state.vis.c;
    for (let i = 0; i < state.camera; i++) [rr, cc] = [cc, SIZE - 1 - rr];
    const p = worldPos(rr, cc, state.vis.z);
    return { x: p.x, y: p.y + 6, rr, cc };
  }
  function drawUnit(now) {
    const u = unitScreen();
    const walkFrame = anim ? 1 + ((anim.i * 2 + (anim.t < 0.5 ? 0 : 1)) % 4) : 0;
    const { key, mirror } = spriteFor(walkFrame);
    // soft shadow on the ground
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,.35)';
    ctx.beginPath(); ctx.ellipse(u.x, u.y - 2, WD * 0.26, HD * 0.2, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    const img = IMAGES[key];
    if (!img) { artMissing(u.x, u.y - 20, key); return; }
    const k = SPRITE_H / (img.height - 6);
    ctx.save();
    ctx.translate(u.x, u.y);
    if (mirror) ctx.scale(-1, 1);
    ctx.drawImage(img, -((img.width - 1) / 2) * k, -(img.height - 4) * k, img.width * k, img.height * k);
    ctx.restore();
    // Tap area for selecting the unit. Kept smaller than the sprite so the tile behind his head stays tappable.
    u.rect = { x0: u.x - 0.26 * SPRITE_H, x1: u.x + 0.26 * SPRITE_H, y0: u.y - 0.72 * SPRITE_H, y1: u.y + 6 };
    state.unitRect = u.rect;
  }
  function unitDepth() {
    if (!anim) return rotate(state.unit.r, state.unit.c, state.camera).reduce((a, b) => a + b, 0);
    const a = rotate(anim.from.r, anim.from.c, state.camera), b = rotate(anim.to.r, anim.to.c, state.camera);
    return Math.max(a[0] + a[1], b[0] + b[1]);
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

  function draw(now) {
    route = routeInfo();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr * view.s, 0, 0, dpr * view.s, dpr * view.ox, dpr * view.oy);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const depth = unitDepth();
    let unitDrawn = false;
    for (let i = 0; i < order.length; i++) {
      drawColumn(order[i], now);
      if (!unitDrawn && (i === order.length - 1 || order[i + 1].s > depth)) { drawUnit(now); unitDrawn = true; }
    }
  }

  /* ------------------------------------------------------------------ */
  /* View: fit, pan, zoom                                                */
  /* ------------------------------------------------------------------ */
  function fit() {
    const padT = 56, padB = 10, padX = 10;
    const availW = cw - padX * 2, availH = ch - padT - padB;
    const s = Math.min(availW / bounds.w, availH / bounds.h, 2);
    view.s = s;
    view.ox = padX + (availW - bounds.w * s) / 2 - bounds.x * s;
    view.oy = padT + (availH - bounds.h * s) / 2 - bounds.y * s;
    view.auto = true;
  }
  function zoomAt(sx, sy, factor) {
    const s = Math.min(4, Math.max(0.2, view.s * factor));
    const k = s / view.s;
    view.ox = sx - (sx - view.ox) * k;
    view.oy = sy - (sy - view.oy) * k;
    view.s = s;
    view.auto = false;
  }
  function resize() {
    const rect = root.getBoundingClientRect();
    cw = Math.max(1, rect.width); ch = Math.max(1, rect.height);
    dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
    if (view.auto) fit();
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
      const h = H[t.r][t.c];
      const p = worldPos(t.rr, t.cc, h);
      const dx = Math.abs(w.x - p.x);
      if (dx > WD / 2) continue;
      const edge = p.y + (HD / 2) * (1 - dx / (WD / 2));       // lower edge of the top face at this x
      const topEdge = p.y - (HD / 2) * (1 - dx / (WD / 2));    // upper edge of the top face at this x
      if (w.y >= topEdge && w.y <= edge) return { r: t.r, c: t.c, type: 'tile' };
      if (h > 0 && w.y > edge && w.y <= edge + h * LV) return { r: t.r, c: t.c, type: 'wall' };
    }
    return null;
  }

  /* ------------------------------------------------------------------ */
  /* Movement rules                                                      */
  /* ------------------------------------------------------------------ */
  function neighbors(r, c) {
    return [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]].filter(([a, b]) => a >= 0 && b >= 0 && a < SIZE && b < SIZE);
  }
  function blocked(r, c) { return T[r][c] === 'w' || TREE[r][c]; }
  function canStep(r, c, nr, nc) {
    return !blocked(nr, nc) && Math.abs(H[nr][nc] - H[r][c]) <= CLIMB_LIMIT;
  }
  function getRange(sr, sc, limit) {
    const dist = new Map([[sr + ',' + sc, 0]]);
    const queue = [[sr, sc]];
    while (queue.length) {
      const [r, c] = queue.shift();
      const d = dist.get(r + ',' + c);
      if (d >= limit) continue;
      for (const [nr, nc] of neighbors(r, c)) {
        const k = nr + ',' + nc;
        if (dist.has(k) || !canStep(r, c, nr, nc)) continue;
        dist.set(k, d + 1); queue.push([nr, nc]);
      }
    }
    return dist;
  }
  // Shortest walk from (fr, fc) to (tr, tc). Returns the tiles to step on, not including the start. Empty if there is no way.
  function findPath(fr, fc, tr, tc) {
    const start = fr + ',' + fc, goal = tr + ',' + tc;
    const prev = new Map([[start, null]]);
    const queue = [[fr, fc]];
    while (queue.length) {
      const [r, c] = queue.shift();
      if (r + ',' + c === goal) break;
      for (const [nr, nc] of neighbors(r, c)) {
        const nk = nr + ',' + nc;
        if (prev.has(nk) || !canStep(r, c, nr, nc)) continue;
        prev.set(nk, r + ',' + c); queue.push([nr, nc]);
      }
    }
    if (!prev.has(goal)) return [];
    const path = [];
    let cur = goal;
    while (cur && cur !== start) { const [r, c] = cur.split(',').map(Number); path.unshift([r, c]); cur = prev.get(cur); }
    return path;
  }
  // Warns in the console if any walkable tile can never be reached from the start.
  function validateMap() {
    const all = getRange(START.r, START.c, 999);
    const lost = [];
    for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) {
      if (!blocked(r, c) && !all.has(r + ',' + c)) lost.push(r + ',' + c);
    }
    if (blocked(START.r, START.c)) console.warn('Licensure Tactics: start tile is blocked.');
    if (lost.length) console.warn('Licensure Tactics: unreachable tiles', lost.join(' '));
    return lost;
  }

  function startMove(path) {
    anim = { path, i: 0, t: 0, t0: 0, dur: stepMs(path.length), from: { r: state.unit.r, c: state.unit.c }, to: { r: path[0][0], c: path[0][1] }, fresh: true };
    toast('Walking. Tap elsewhere to change course.');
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
        state.reach = getRange(state.unit.r, state.unit.c, 999);
        toast('Tap anywhere to keep walking.');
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
  // Tap anywhere to walk there. There is no distance limit. Tapping again mid-walk changes course.
  function onTap(sx, sy) {
    const hit = pick(sx, sy);
    if (!hit || hit.type === 'unit') return;
    if (hit.type === 'wall') { toast('That is a cliff face. Tap the top of a tile.'); return; }
    const from = anim ? anim.to : state.unit;   // while walking, plan from the tile he is about to reach
    if (hit.r === from.r && hit.c === from.c) return;
    if (T[hit.r][hit.c] === 'w') { toast('Water blocks movement.'); return; }
    if (TREE[hit.r][hit.c]) { toast('A tree is in the way.'); return; }
    const path = findPath(from.r, from.c, hit.r, hit.c);
    if (!path.length) { toast('There is no way to walk there.'); return; }
    if (anim) {
      anim.path = anim.path.slice(0, anim.i + 1).concat(path);
      anim.dur = stepMs(anim.path.length - anim.i);
      return;
    }
    startMove(path);
  }

  const pointers = new Map();
  let gesture = null;
  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
    gesture = { moved: false, start: { x: e.offsetX, y: e.offsetY }, time: performance.now(), pinch: null };
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      gesture.pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), s: view.s };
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
      const target = gesture.pinch.s * (dist / gesture.pinch.dist);
      zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, target / view.s);
      return;
    }
    if (gesture && !gesture.moved && Math.hypot(nx - gesture.start.x, ny - gesture.start.y) > 8) gesture.moved = true;
    if (gesture && gesture.moved) { view.ox += nx - p.x; view.oy += ny - p.y; view.auto = false; }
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
  canvas.addEventListener('wheel', e => { e.preventDefault(); zoomAt(e.offsetX, e.offsetY, Math.exp(-e.deltaY * 0.0015)); }, { passive: false });

  document.getElementById('fit').addEventListener('click', fit);
  const help = document.getElementById('help-panel');
  document.getElementById('help').addEventListener('click', () => { help.hidden = !help.hidden; });
  document.getElementById('help-close').addEventListener('click', () => { help.hidden = true; });
  window.addEventListener('keydown', e => {
    const k = e.key.toLowerCase();
    if (k === 'f') fit();
    else if (k === 'd') state.debug = !state.debug;
  });

  // Phone in portrait: a small, dismissible hint. Landscape gives a larger map.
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
  function loop(now) {
    updateAnim(now);
    if (loaded) draw(now);
    requestAnimationFrame(loop);
  }
  rebuildOrder(); computeBounds(); state.reach = getRange(state.unit.r, state.unit.c, 999); resize();
  if ('ResizeObserver' in window) new ResizeObserver(resize).observe(root);
  window.addEventListener('resize', resize);
  toast('Loading art…', true);
  loadAll().then(() => {
    loaded = true;
    if (MISSING.length) { console.warn('Licensure Tactics: missing art', MISSING); toast('Some art is missing: ' + MISSING.length + ' file(s). Check the console.'); }
    else toast('Tap anywhere on the map to walk there.');
    validateMap();
  });
  requestAnimationFrame(loop);

  // Small hook so tests and the debug overlay can read the game state.
  window.LT = { state, view, pick, tileTop, getRange, validateMap, findPath,
    tileScreen(r, c) { const p = tileTop(r, c); return { x: p.x * view.s + view.ox, y: p.y * view.s + view.oy }; },
    unitScreen() { const u = unitScreen(); return { x: u.x * view.s + view.ox, y: (u.y - 40) * view.s + view.oy }; },
    isMoving() { return !!anim; }, MISSING };
})();
