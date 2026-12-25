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
  const BASE = 56;            // size of the original village grid
  const OFF = 27;             // the castle land north of the village is joined on, shifted by this much
  let ROWS = BASE, COLS = BASE;   // grows to BASE + OFF once the castle land is joined
  const WD = 100;            // tile diamond width in world pixels
  const HD = 55;             // tile diamond height (matches the art ratio)
  const LV = 55;             // height of one level (matches the cliff block art)
  const CLIMB_LIMIT = 1;     // largest height change allowed in one step
  const START = { r: 52, c: 47 };   // bottom of the map, far from the castle at the top
  const ART = '../assets/';  // art lives in the repo-level /assets folder
  const SPRITE_H = 76;       // character height in world pixels, sized to the isometric tile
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
    const FENCE = grid(false), LAKE = grid(false), BUSH = grid(false);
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
    // Extra ponds read as square puddles beside the lake, so they stay grass.
    // The one lake is drawn later as a single shoreline.

    // Small grassy mounds for variety.
    for (const m of [[[28, 11], [28, 12], [29, 11]], [[12, 26], [12, 27], [13, 26]], [[36, 28], [36, 29]], [[25, 33], [25, 34], [26, 33]], [[12, 3], [12, 4], [13, 3]]]) {
      for (const [r, c] of m) if (!keep[r][c] && T[r][c] === 'g') H[r][c] = 1;
    }

    // Trees. Dense forest in the west, light groves elsewhere, and a ragged edge around the map.
    const plant = (r0, c0, r1, c1, density) => rect(r0, c0, r1, c1, (r, c) => {
      if (!keep[r][c] && T[r][c] === 'g' && H[r][c] === 0 && !TREE[r][c] && rnd() < density) TREE[r][c] = true;
    });
    plant(22, 1, 38, 15, 0.42);
    plant(9, 1, 17, 8, 0.36);
    plant(10, 24, 17, 28, 0.28);
    plant(24, 22, 38, 30, 0.22);
    plant(0, 0, ROWS - 1, COLS - 1, 0.07);
    for (let i = 0; i < ROWS; i++) {
      for (const [r, c] of [[0, i], [ROWS - 1, i], [i, 0], [i, COLS - 1]]) {
        if (!keep[r][c] && T[r][c] === 'g' && H[r][c] === 0 && rnd() < 0.55) TREE[r][c] = true;
      }
    }
    // The start tile and the square must stay clear.
    TREE[START.r][START.c] = false;


    // Expanded southern and eastern wilds, added when the village grew.
    road(38, 19, 52, 20);
    road(46, 21, 47, 52);
    road(40, 40, 52, 41);
    // A lake in the new south-east, large enough for fish to swim across.
    // Square in grid space, so the shore follows the tile edges like the rest of the low-bit art.
    rect(37, 26, 44, 36, (r, c) => {
      if (keep[r][c]) return;
      T[r][c] = 'w'; H[r][c] = 0; keep[r][c] = true; LAKE[r][c] = true;
    });
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (LAKE[r][c]) { TREE[r][c] = false; BUSH[r][c] = false; }
    // The stream and old ponds were square water tiles. Keep only the lake as water.
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (T[r][c] === 'w' && !LAKE[r][c]) T[r][c] = 'g';
    // More vegetation in the new land and thicker groves.
    plant(40, 1, 54, 16, 0.38);
    plant(41, 42, 54, 54, 0.32);
    plant(40, 22, 44, 36, 0.22);
    plant(4, 40, 14, 54, 0.3);

    // The Listener starts at the bottom of the map, on a small clearing joined to the south-east road.
    rect(START.r - 2, START.c - 2, START.r + 2, START.c + 2, (r, c) => {
      if (T[r][c] === 'w') return;
      TREE[r][c] = false; H[r][c] = 0; keep[r][c] = true;
    });
    rect(START.r, 41, START.r, START.c, (r, c) => { if (T[r][c] !== 'w') { T[r][c] = 'p'; TREE[r][c] = false; H[r][c] = 0; keep[r][c] = true; } });
    rect(46, START.c, START.r, START.c, (r, c) => { if (T[r][c] !== 'w') { T[r][c] = 'p'; TREE[r][c] = false; H[r][c] = 0; keep[r][c] = true; } });

    // Seal off any pocket of grass that no road can reach, so no tile is a dead end.
    const blockedAt = (r, c) => T[r][c] === 'w' || TREE[r][c] || FENCE[r][c];
    const reach = floodFrom(START.r, START.c, H, blockedAt);
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      if (!blockedAt(r, c) && !reach[r * COLS + c] && H[r][c] === 0) TREE[r][c] = true;
    }

    // Randomized fences. Each load picks a new layout. A fence is a real obstacle.
    const fenceSeed = (Date.now() ^ (Math.random() * 0x7fffffff)) >>> 0;
    const frnd = mulberry32(fenceSeed);
    const goals = [START, { r: 19, c: 19 }, { r: 3, c: 3 }, { r: 19, c: 37 }, { r: 48, c: 20 }, { r: 46, c: 48 }];
    const fenceBlocked = (r, c) => T[r][c] === 'w' || TREE[r][c] || FENCE[r][c];
    const allReachable = () => {
      const seen = floodFrom(START.r, START.c, H, fenceBlocked);
      for (const g of goals) {
        if (!inMap(g.r, g.c) || fenceBlocked(g.r, g.c) || !seen[g.r * COLS + g.c]) return false;
      }
      for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
        if (!fenceBlocked(r, c) && !seen[r * COLS + c] && H[r][c] === 0) return false;
      }
      return true;
    };
    let placed = 0;
    for (let attempt = 0; attempt < 80 && placed < 14; attempt++) {
      const horiz = frnd() < 0.5;
      const len = 3 + Math.floor(frnd() * 4);
      const r0 = 2 + Math.floor(frnd() * (ROWS - 6));
      const c0 = 2 + Math.floor(frnd() * (COLS - 6));
      const cells = [];
      let ok = true;
      for (let i = 0; i < len; i++) {
        const r = horiz ? r0 : r0 + i;
        const c = horiz ? c0 + i : c0;
        if (!inMap(r, c) || keep[r][c] || TREE[r][c] || FENCE[r][c] || T[r][c] !== 'g' || H[r][c] !== 0) { ok = false; break; }
        if (Math.abs(r - START.r) + Math.abs(c - START.c) < 3) { ok = false; break; }
        cells.push([r, c]);
      }
      if (!ok || cells.length < 3) continue;
      for (const [r, c] of cells) FENCE[r][c] = true;
      if (!allReachable()) {
        for (const [r, c] of cells) FENCE[r][c] = false;
      } else placed++;
    }

    // Bushes as extra vegetation, decorative and walkable.
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      if (!keep[r][c] && !TREE[r][c] && !FENCE[r][c] && T[r][c] === 'g' && H[r][c] === 0 && rnd() < 0.06) BUSH[r][c] = true;
    }
    return { T, H, TREE, FENCE, LAKE, BUSH, fenceSeed };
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
  const built = buildWorld();
  // Join the castle land to the village. The village moves by OFF rows and columns, and the
  // empty corners beside it are filled with grass, so the whole map is one square grid.
  const FLAME = [];
  function expandWorld(w) {
    const N = BASE + OFF;
    const mk = fill => Array.from({ length: N }, () => Array(N).fill(fill));
    const out = { T: mk('g'), H: mk(0), TREE: mk(false), FENCE: mk(false), LAKE: mk(false), BUSH: mk(false), FLAME: mk(false), HOUSE: mk(false) };
    for (let r = 0; r < BASE; r++) for (let c = 0; c < BASE; c++) {
      for (const k of ['T', 'H', 'TREE', 'FENCE', 'LAKE', 'BUSH']) out[k][r + OFF][c + OFF] = w[k][r][c];
    }
    return out;
  }
  const expanded = expandWorld(built);
  ROWS = BASE + OFF; COLS = BASE + OFF;
  START.r += OFF; START.c += OFF;
  const { T, H, TREE, FENCE, LAKE, BUSH, HOUSE } = expanded;
  const FLAME_GRID = expanded.FLAME;
  const fenceSeed = built.fenceSeed;

  // Castle grounds: a ring of flames keeps the Listener out. The castle is the final boss.
  const CASTLE_BLOCK = Array.from({ length: ROWS }, () => Array(COLS).fill(false));
  const flames = [];
  (function setupCastleGrounds() {
    const cr = -5.2 + OFF, cc = -4.4 + OFF;
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const d = Math.hypot(r - cr, c - cc);
      if (d < 6.4) { CASTLE_BLOCK[r][c] = true; TREE[r][c] = false; FENCE[r][c] = false; }
      else if (d < 8.3) {
        FLAME_GRID[r][c] = true; TREE[r][c] = false; FENCE[r][c] = false; BUSH[r][c] = false;
        flames.push({ r, c, phase: (r * 1.7 + c * 2.3) % 6.28 });
      }
    }
    // Open the old north tree border so the village joins the castle land.
    for (let i = 0; i < BASE; i++) {
      for (const [r, c] of [[OFF, i + OFF], [i + OFF, OFF]]) {
        if (TREE[r] && TREE[r][c] && Math.hypot(r - cr, c - cc) > 9) TREE[r][c] = false;
      }
    }
  })();

  // A dirt road to the castle: it leaves the village's north road, runs west along the front of
  // the stone platform, then climbs the platform toward the castle gate and stops at the flames. The flames block the Listener, so
  // the road reads as the route to the final boss that is closed off for now.
  const CASTLE_ROAD = new Set();
  (function planCastleRoad() {
    const add = (r, c) => { if (!FLAME_GRID[r][c] && !CASTLE_BLOCK[r][c]) CASTLE_ROAD.add(r + ',' + c); };
    for (let c = 27; c <= 46; c++) { add(35, c); add(36, c); }   // west from the north road, along the front of the stone platform
    // Climb the stone platform on the line of the castle gate and stop at the flames in front of it.
    for (const [r, c] of [[34, 32], [34, 33], [33, 31], [33, 32], [32, 30], [32, 31], [31, 29], [31, 30], [30, 28], [30, 29], [29, 27], [29, 28]]) add(r, c);
  })();

  // A small town on the western joined land: houses, a well, paths, and villagers.
  const houses = [];
  const villagers = [];
  const TOWN = { r: 54, c: 13 };
  (function buildTown() {
    const clear = (r, c) => {
      if (r < 0 || c < 0 || r >= ROWS || c >= COLS) return;
      TREE[r][c] = false; FENCE[r][c] = false; BUSH[r][c] = false; H[r][c] = 0;
      if (T[r][c] === 'w') return;
    };
    // Town square and streets.
    for (let r = TOWN.r - 2; r <= TOWN.r + 2; r++) for (let c = TOWN.c - 2; c <= TOWN.c + 2; c++) { clear(r, c); T[r][c] = 's'; }
    const path = (r0, c0, r1, c1) => {
      for (let r = Math.min(r0, r1); r <= Math.max(r0, r1); r++) for (let c = Math.min(c0, c1); c <= Math.max(c0, c1); c++) {
        clear(r, c); if (T[r][c] !== 's') T[r][c] = 'p';
      }
    };
    path(TOWN.r, TOWN.c + 3, TOWN.r, 46);          // east street to the village south road
    path(TOWN.r - 8, TOWN.c, TOWN.r + 8, TOWN.c);  // north-south street
    path(TOWN.r, TOWN.c - 7, TOWN.r, TOWN.c - 3);
    const spots = [
      { r: TOWN.r - 6, c: TOWN.c - 4, kind: 'house-a' },
      { r: TOWN.r - 6, c: TOWN.c + 4, kind: 'house-b' },
      { r: TOWN.r + 6, c: TOWN.c - 4, kind: 'house-b' },
      { r: TOWN.r + 6, c: TOWN.c + 4, kind: 'house-a' },
      { r: TOWN.r - 5, c: TOWN.c - 8, kind: 'house-b' },
      { r: TOWN.r + 5, c: TOWN.c + 8, kind: 'house-a' },
      { r: TOWN.r + 1, c: TOWN.c + 1, kind: 'well' }
    ];
    for (const sp of spots) {
      const rad = sp.kind === 'well' ? 0 : 1;
      for (let r = sp.r - rad; r <= sp.r + rad; r++) for (let c = sp.c - rad; c <= sp.c + rad; c++) {
        if (r < 0 || c < 0 || r >= ROWS || c >= COLS) continue;
        clear(r, c); HOUSE[r][c] = true;
        if (T[r][c] === 'p' || T[r][c] === 's') T[r][c] = 'g';
      }
      houses.push(sp);
    }
    // Gardens and trees around the town, for a lived-in look.
    for (let r = TOWN.r - 11; r <= TOWN.r + 11; r++) for (let c = TOWN.c - 11; c <= TOWN.c + 12; c++) {
      if (r < 1 || c < 1 || r >= ROWS - 1 || c >= COLS - 1) continue;
      if (HOUSE[r][c] || T[r][c] !== 'g' || TREE[r][c] || FENCE[r][c]) continue;
      const edge = Math.max(Math.abs(r - TOWN.r), Math.abs(c - TOWN.c));
      if (edge >= 9 && ((r * 7 + c * 3) % 5 === 0)) TREE[r][c] = true;
      else if (edge >= 4 && ((r * 5 + c * 11) % 7 === 0)) BUSH[r][c] = true;
    }
  })();


  // Fish swim back and forth across the lake, turning at random times and at the shore.
  const fish = [];
  function lakeCells() {
    const cells = [];
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (LAKE[r][c]) cells.push([r, c]);
    return cells;
  }
  function spawnFish() {
    const cells = lakeCells();
    fish.length = 0;
    if (!cells.length) return;
    for (let i = 0; i < 7; i++) {
      const [r, c] = cells[Math.floor(Math.random() * cells.length)];
      fish.push({
        r, c,
        dir: Math.random() < 0.5 ? 1 : -1,
        axis: Math.random() < 0.5 ? 'c' : 'r',
        speed: 0.35 + Math.random() * 0.45,
        turnIn: 0.8 + Math.random() * 2.4,
        phase: Math.random() * 6
      });
    }
  }
  spawnFish();
  function updateFish(dt) {
    for (const f of fish) {
      f.turnIn -= dt;
      if (f.turnIn <= 0) {
        f.dir *= -1;
        if (Math.random() < 0.35) f.axis = f.axis === 'c' ? 'r' : 'c';
        f.turnIn = 0.7 + Math.random() * 2.8;
        f.speed = 0.3 + Math.random() * 0.55;
      }
      const step = f.speed * dt * f.dir;
      let nr = f.r, nc = f.c;
      if (f.axis === 'c') nc += step; else nr += step;
      const rr = Math.round(nr), cc = Math.round(nc);
      if (rr < 0 || cc < 0 || rr >= ROWS || cc >= COLS || !LAKE[rr][cc]) {
        f.dir *= -1;
        f.turnIn = 0.6 + Math.random() * 1.8;
      } else {
        f.r = nr; f.c = nc;
      }
    }
  }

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
    heading: { dr: -1, dc: 0 },        // world direction the character faces
    character: 'male',                // 'male' or 'female', chosen at the start
    hover: null,
    debug: false
  };
  let anim = null;
  // The camera looks at world point (x, y). While follow is on it glides after the hero.
  const cam = { x: 0, y: 0, follow: true, zoom: 1 };
  const view = { s: 1, ox: 0, oy: 0 };
  let cw = 1, ch = 1, dpr = 1, baseScale = 1;
  const BX0 = -(ROWS - 1) * WD / 2 - WD / 2 - 120, BX1 = (COLS - 1) * WD / 2 + WD / 2 + 120;
  const BY0 = -2 * LV - HD - 1600, BY1 = (ROWS + COLS - 2) * HD / 2 + HD / 2 + 90;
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
  let LAYER_META = null;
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
    jobs.push(loadImage('fence', 'tiles/iso-fence.webp'));
    jobs.push(loadImage('bush', 'tiles/iso-bush.webp'));
    jobs.push(loadImage('castle', 'tiles/evil-castle.png'));
    for (const n of ['dead-tree', 'deer', 'rabbit', 'bird-perched', 'bird-flying', 'house-a', 'house-b', 'well', 'fire', 'villager-a', 'villager-b', 'villager-c', 'villager-d']) jobs.push(loadImage(n, 'tactics-sprites/scenery/' + n + '.png'));
    for (const who of ['male', 'female']) {
      for (const dir of ['front', 'back', 'left']) {
        const base = 'tactics-sprites/layers/' + who + '-' + dir;
        jobs.push(loadImage(who + '-' + dir + '-body', base + '-body.png'));
        jobs.push(loadImage(who + '-' + dir + '-legA', base + '-legA.png'));
        jobs.push(loadImage(who + '-' + dir + '-legB', base + '-legB.png'));
      }
    }
    jobs.push(fetch(ART + 'tactics-sprites/layers/meta.json').then(r => r.json()).then(m => { LAYER_META = m; }).catch(() => { LAYER_META = null; }));
    // New painted sprites live in assets/tactics-sprites. Right-facing views mirror the left profile.
    for (const who of ['male', 'female']) {
      for (const dir of ['front', 'back', 'left']) {
        jobs.push(loadImage(who + '-' + dir + '-idle', 'tactics-sprites/' + who + '-' + dir + '-idle.webp'));
        for (let n = 1; n <= 4; n++) jobs.push(loadImage(who + '-' + dir + '-walk-' + n, 'tactics-sprites/' + who + '-' + dir + '-walk-' + n + '.webp'));
      }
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

  function drawBush(px, py) {
    const img = IMAGES.bush;
    if (!img) return;
    const k = 54 / (img.height - 6);
    ctx.drawImage(img, px - ((img.width - 1) / 2) * k, py + 10 - (img.height - 4) * k, img.width * k, img.height * k);
  }
  function drawFence(px, py, r, c) {
    const img = IMAGES.fence;
    if (!img) return;
    const k = 62 / (img.height - 6);
    const horiz = (c > 0 && FENCE[r][c - 1]) || (c + 1 < COLS && FENCE[r][c + 1]);
    ctx.save();
    ctx.translate(px, py);
    if (!horiz) ctx.scale(-1, 1);
    ctx.drawImage(img, -((img.width - 1) / 2) * k, 8 - (img.height - 4) * k, img.width * k, img.height * k);
    ctx.restore();
  }
  function drawFishSprite(x, y, dir, phase) {
    ctx.save();
    ctx.translate(x, y + Math.sin(phase) * 1.6);
    ctx.scale(dir * 1.15, 1.15);
    ctx.fillStyle = 'rgba(10, 30, 50, 0.28)';
    ctx.beginPath(); ctx.ellipse(1, 7, 16, 4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffb24a';
    ctx.strokeStyle = '#7a3d10';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(0, 0, 16, 7, 0, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#e07a22';
    ctx.beginPath();
    ctx.moveTo(-13, 0); ctx.lineTo(-24, -8); ctx.lineTo(-21, 0); ctx.lineTo(-24, 8); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#f6d27a';
    ctx.beginPath();
    ctx.moveTo(-2, -6); ctx.lineTo(3, -13); ctx.lineTo(7, -5); ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fff6e4';
    ctx.beginPath(); ctx.arc(9, -1.6, 2.3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1a1208';
    ctx.beginPath(); ctx.arc(9.6, -1.6, 1.2, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  function drawFishOnTile(r, c, px, py, now) {
    for (const f of fish) {
      if (Math.round(f.r) !== r || Math.round(f.c) !== c) continue;
      const p = worldPos(f.r, f.c, 0);
      drawFishSprite(p.x, p.y + 2, f.dir, now / 180 + f.phase);
    }
  }
  // Land around the castle, beyond the north corner. One diamond-shaped plateau in grid space,
  // so its outline is straight isometric edges with no inward notches where it meets the map.
  const CASTLE = { r: -5.2 + OFF, c: -4.4 + OFF };   // where the castle stands, in joined-map coordinates
  // A square in grid space draws as a diamond on screen, matching the map's own outline.
  const PLATEAU_BACK = -27 + OFF, PLATEAU_FRONT = 13 + OFF;
  function onPlateau(r, c) {
    if (r >= OFF && c >= OFF) return false;
    return r >= PLATEAU_BACK && c >= PLATEAU_BACK && r <= PLATEAU_FRONT && c <= PLATEAU_FRONT;
  }
  const plateauTiles = [];
  for (let sum = 0; sum <= ROWS + COLS; sum++) {
    for (let r = 0; r < ROWS; r++) {
      const c = sum - r;
      if (c < 0 || c >= COLS) continue;
      if (onPlateau(r, c)) plateauTiles.push({ r, c, px: (c - r) * WD / 2, py: (c + r) * HD / 2 });
    }
  }
  // Scenery and animals beyond the map edge, placed once per load.
  const wildRnd = mulberry32((Date.now() ^ 0x5bd1e995 ^ Math.floor(Math.random() * 1e9)) >>> 0);
  const plateauProps = [];   // dead trees and a few live trees on the castle plateau
  (function plantPlateau() {
    const spots = [];
    for (const t of plateauTiles) {
      // Keep the castle and its rocky ridge clear, and leave a grassy margin at the plateau rim.
      const dc = Math.hypot(t.r - CASTLE.r, t.c - CASTLE.c);
      if (dc < 6.2) continue;
      if (CASTLE_ROAD.has(t.r + ',' + t.c)) continue;
      if ([...CASTLE_ROAD].some(k => { const [r, c] = k.split(',').map(Number); return Math.hypot(t.r - r, t.c - c) < 1.6; })) continue;
      if (t.r <= PLATEAU_BACK + 1 || t.c <= PLATEAU_BACK + 1 || t.r >= PLATEAU_FRONT - 1 || t.c >= PLATEAU_FRONT - 1) continue;
      spots.push(t);
    }
    for (let i = spots.length - 1; i > 0; i--) { const j = Math.floor(wildRnd() * (i + 1)); [spots[i], spots[j]] = [spots[j], spots[i]]; }
    const taken = [];
    for (const t of spots) {
      if (taken.some(q => Math.hypot(q.r - t.r, q.c - t.c) < 2.3)) continue;
      const live = wildRnd() < 0.22;
      plateauProps.push({ r: t.r + (wildRnd() - 0.5) * 0.4, c: t.c + (wildRnd() - 0.5) * 0.4, kind: live ? 'tree' : 'dead', flip: wildRnd() < 0.5, scale: 0.82 + wildRnd() * 0.36 });
      taken.push(t);
      if (plateauProps.length >= 46) break;
    }
  })();

  function drawSpriteAt(key, x, y, height, flip, anchor) {
    const img = IMAGES[key];
    if (!img) return;
    const k = height / img.height;
    ctx.save();
    ctx.translate(x, y);
    if (flip) ctx.scale(-1, 1);
    // anchor: fraction of the image height that sits on the ground point
    ctx.drawImage(img, -img.width * k / 2, -img.height * k * anchor, img.width * k, img.height * k);
    ctx.restore();
  }
  function drawGroundShadow(x, y, rx, alpha) {
    ctx.save();
    ctx.fillStyle = 'rgba(8, 14, 6, ' + alpha + ')';
    ctx.beginPath(); ctx.ellipse(x, y, rx, rx * 0.42, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  // Lowest opaque pixel of the castle sprite in each image column. A flame whose base sits
  // above that edge is behind the castle, so it is drawn before the castle and hidden by it.
  let castleSilBottom = null;
  function castleSilhouette() {
    if (castleSilBottom) return castleSilBottom;
    const img = IMAGES.castle;
    if (!img) return null;
    const cv = document.createElement('canvas');
    cv.width = img.width; cv.height = img.height;
    const c2 = cv.getContext('2d', { willReadFrequently: true });
    c2.drawImage(img, 0, 0);
    const data = c2.getImageData(0, 0, img.width, img.height).data;
    const bot = new Int16Array(img.width).fill(-1);
    for (let x = 0; x < img.width; x++) {
      for (let y = img.height - 1; y >= 0; y--) {
        if (data[(y * img.width + x) * 4 + 3] > 30) { bot[x] = y; break; }
      }
    }
    castleSilBottom = bot;
    return bot;
  }
  function flameBehindCastle(r, c) {
    const img = IMAGES.castle;
    const bot = castleSilhouette();
    if (!img || !bot) return false;
    const k = 900 / img.height;
    const dw = img.width * k, dh = 900;
    const seat = worldPos(CASTLE.r, CASTLE.c, 0);
    const left = seat.x - dw / 2, top = seat.y - dh + dh * 0.18;
    const base = worldPos(r, c, H[r][c]);
    const baseY = base.y + 10;
    const ix = Math.round((base.x - left) / k);
    if (ix < 0 || ix >= img.width || bot[ix] < 0) return false;
    return baseY < top + bot[ix] * k - 2;
  }
  function drawFlamesBehindCastle(now) {
    for (const f of flames) {
      if (!flameBehindCastle(f.r, f.c)) continue;
      const top = worldPos(f.r, f.c, H[f.r][f.c]);
      drawFlame(f.r, f.c, top.x, top.y, now);
    }
  }

  function drawDistantCastle(now) {
    const img = IMAGES.castle;
    const grass = IMAGES.grass;
    ctx.save();
    // The castle land is part of the joined grid now, so the ground pass paints it.
    // Props behind the castle first, then the castle, then props in front of it.
    const castleDepth = CASTLE.r + CASTLE.c + 3.2;
    const behind = plateauProps.filter(p => p.r + p.c <= castleDepth).sort((a, b) => (a.r + a.c) - (b.r + b.c));
    const front = plateauProps.filter(p => p.r + p.c > castleDepth).sort((a, b) => (a.r + a.c) - (b.r + b.c));
    const drawProp = p => {
      const w = worldPos(p.r, p.c, 0);
      if (p.kind === 'dead') {
        drawGroundShadow(w.x + 6, w.y + 4, 30 * p.scale, 0.28);
        drawSpriteAt('dead-tree', w.x, w.y + 8, 150 * p.scale, p.flip, 0.985);
      } else {
        drawTree(w.x, w.y);
      }
    };
    for (const p of behind) drawProp(p);
    // Flames on the far side of the ring go behind the castle, so they never burn through it.
    drawFlamesBehindCastle(now);
    if (img) {
      const h = 900;
      const k = h / img.height;
      const dw = img.width * k, dh = img.height * k;
      // The painted ridge base overlaps the north land.
      const seat = worldPos(CASTLE.r, CASTLE.c, 0);
      ctx.drawImage(img, seat.x - dw / 2, seat.y - dh + dh * 0.18, dw, dh);
    }
    for (const p of front) drawProp(p);
    ctx.restore();
    drawPlateauWildlife(0);
  }

  /* ------------------------------------------------------------------ */
  /* Wildlife: deer and rabbits wander the grass, birds perch in trees   */
  /* and fly between them. All decorative, none of it blocks movement.   */
  /* Placement is random on every load.                                  */
  /* ------------------------------------------------------------------ */
  const wildlife = [];
  const birds = [];
  (function spawnWildlife() {
    const open = [];
    for (let r = 1; r < ROWS - 1; r++) for (let c = 1; c < COLS - 1; c++) {
      if (T[r][c] !== 'g' || TREE[r][c] || FENCE[r][c] || H[r][c] !== 0) continue;
      if (Math.abs(r - START.r) + Math.abs(c - START.c) < 3) continue;
      // Prefer open ground, so animals are not hidden inside dense forest.
      let near = 0;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (TREE[r + dr] && TREE[r + dr][c + dc]) near++;
      if (near > 1) continue;
      open.push([r, c]);
    }
    const far = (list, r, c, d) => list.every(a => Math.hypot(a.r - r, a.c - c) >= d);
    const placed = [];
    const addGround = (kind, count, size) => {
      let n = 0;
      for (let tries = 0; tries < 400 && n < count; tries++) {
        const [r, c] = open[Math.floor(wildRnd() * open.length)];
        if (!far(placed, r, c, 5)) continue;
        placed.push({ r, c });
        wildlife.push({ kind, r, c, hr: r, hc: c, tr: r, tc: c, wait: wildRnd() * 4, speed: kind === 'deer' ? 0.55 : 0.9,
          flip: wildRnd() < 0.5, size: size * (0.9 + wildRnd() * 0.2), phase: wildRnd() * 6, hop: 0, moving: false, act: 'idle' });
        n++;
      }
    };
    addGround('deer', 7, 60);
    addGround('rabbit', 7, 52);
    // Deer on the castle plateau, grazing among the dead trees.
    let pn = 0;
    for (let tries = 0; tries < 300 && pn < 4; tries++) {
      const t = plateauTiles[Math.floor(wildRnd() * plateauTiles.length)];
      if (Math.hypot(t.r - CASTLE.r, t.c - CASTLE.c) < 7) continue;
      if (t.r <= PLATEAU_BACK + 2 || t.c <= PLATEAU_BACK + 2) continue;
      if (plateauProps.some(p => Math.hypot(p.r - t.r, p.c - t.c) < 1.6)) continue;
      if (!far(placed, t.r, t.c, 4)) continue;
      placed.push({ r: t.r, c: t.c });
      wildlife.push({ kind: 'deer', plateau: true, r: t.r, c: t.c, hr: t.r, hc: t.c, tr: t.r, tc: t.c, wait: wildRnd() * 4,
        speed: 0.45, flip: wildRnd() < 0.5, size: 60, phase: wildRnd() * 6, hop: 0, moving: false });
      pn++;
    }
    // Perched birds: sit in the canopy of random trees.
    const trees = [];
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (TREE[r][c]) trees.push([r, c]);
    const perchSpots = trees.map(([r, c]) => ({ r, c, plateau: false }))
      .concat(plateauProps.filter(p => p.kind === 'dead' || p.kind === 'tree').map(p => ({ r: p.r, c: p.c, plateau: true, dead: p.kind === 'dead', scale: p.scale })));
    let perched = 0;
    for (let tries = 0; tries < 600 && perched < 16; tries++) {
      const s = perchSpots[Math.floor(wildRnd() * perchSpots.length)];
      if (birds.some(b => Math.hypot(b.home.r - s.r, b.home.c - s.c) < 3)) continue;
      birds.push({ mode: 'perch', home: s, r: s.r, c: s.c, flip: wildRnd() < 0.5, phase: wildRnd() * 6,
        timer: 4 + wildRnd() * 10, size: 21 + wildRnd() * 3, ox: (wildRnd() < 0.5 ? -1 : 1) * (16 + wildRnd() * 10) });
      perched++;
    }
    // Flying birds travel between trees.
    for (let i = 0; i < 5; i++) {
      const s = perchSpots[Math.floor(wildRnd() * perchSpots.length)];
      birds.push({ mode: 'fly', home: s, r: s.r, c: s.c, from: { r: s.r, c: s.c }, to: { r: s.r, c: s.c }, t: 1,
        flip: false, phase: wildRnd() * 6, timer: wildRnd() * 2, size: 22, alt: 0 });
    }
  })();

  function groundOpen(r, c) {
    const rr = Math.round(r), cc = Math.round(c);
    if (rr < 0 || cc < 0 || rr >= ROWS || cc >= COLS) return false;
    return T[rr][cc] === 'g' && !TREE[rr][cc] && !FENCE[rr][cc] && H[rr][cc] === 0 && !FLAME_GRID[rr][cc] && !HOUSE[rr][cc] && !CASTLE_BLOCK[rr][cc];
  }
  function plateauOpen(r, c) {
    const rr = Math.round(r), cc = Math.round(c);
    if (rr < 0 || cc < 0 || rr >= ROWS || cc >= COLS) return false;
    if (FLAME_GRID[rr][cc] || CASTLE_BLOCK[rr][cc] || HOUSE[rr][cc]) return false;
    if (Math.hypot(r - CASTLE.r, c - CASTLE.c) < 9.2) return false;
    return !plateauProps.some(p => Math.hypot(p.r - r, p.c - c) < 1.1);
  }
  function updateWildlife(dt) {
    for (const a of wildlife) {
      a.phase += dt;
      if (!a.moving) {
        a.wait -= dt;
        if (a.wait > 0) {
          // While standing, deer graze or lift their heads to look around.
          if (a.kind === 'deer' && a.actUntil !== undefined) {
            a.actUntil -= dt;
            if (a.actUntil <= 0) {
              a.act = a.act === 'graze' ? 'look' : 'graze';
              if (a.act === 'look' && wildRnd() < 0.6) a.flip = !a.flip;
              a.actUntil = 1.2 + wildRnd() * 2.2;
            }
          }
          continue;
        }
        a.act = 'walk';
        // Wander a short way from home, staying on open ground.
        for (let tries = 0; tries < 8; tries++) {
          const ang = wildRnd() * Math.PI * 2, d = 0.8 + wildRnd() * 2.2;
          const nr = a.hr + Math.cos(ang) * d, nc = a.hc + Math.sin(ang) * d;
          if (a.plateau ? plateauOpen(nr, nc) : groundOpen(nr, nc)) {
            a.tr = nr; a.tc = nc; a.moving = true;
            const w = worldPos(nr, nc, 0), h = worldPos(a.r, a.c, 0);
            if (Math.abs(w.x - h.x) > 1) a.flip = w.x < h.x;
            break;
          }
        }
        if (!a.moving) a.wait = 1 + wildRnd() * 2;
        continue;
      }
      const dr = a.tr - a.r, dc = a.tc - a.c;
      const dist = Math.hypot(dr, dc);
      const step = a.speed * dt;
      if (dist <= step) {
        a.r = a.tr; a.c = a.tc; a.moving = false;
        if (a.kind === 'deer') { a.act = wildRnd() < 0.6 ? 'graze' : 'look'; a.actUntil = 1.5 + wildRnd() * 2; a.wait = 2.5 + wildRnd() * 4; }
        else { a.act = 'idle'; a.wait = 0.35 + wildRnd() * 0.9; }
      } else {
        a.r += dr / dist * step; a.c += dc / dist * step;
      }
    }
    for (const b of birds) {
      b.phase += dt;
      if (b.mode === 'perch') {
        b.timer -= dt;
        // Every so often a perched bird flutters to another nearby tree.
        if (b.timer <= 0) {
          b.mode = 'fly'; b.from = { r: b.r, c: b.c }; b.t = 0; b.flyingPerch = true;
          b.to = pickBirdTarget(b);
          b.timer = 0;
        }
        continue;
      }
      if (b.t >= 1) {
        b.timer -= dt;
        if (b.timer > 0) continue;
        if (b.flyingPerch) {
          b.mode = 'perch'; b.flyingPerch = false; b.home = { r: b.to.r, c: b.to.c, plateau: b.to.plateau, dead: b.to.dead, scale: b.to.scale };
          b.timer = 6 + wildRnd() * 12;
          continue;
        }
        b.from = { r: b.r, c: b.c }; b.to = pickBirdTarget(b); b.t = 0;
      }
      const dist = Math.hypot(b.to.r - b.from.r, b.to.c - b.from.c);
      b.t = Math.min(1, b.t + dt * (b.flyingPerch ? 0.55 : 0.32) * (6 / Math.max(3, dist)));
      const e = b.t * b.t * (3 - 2 * b.t);
      b.r = b.from.r + (b.to.r - b.from.r) * e;
      b.c = b.from.c + (b.to.c - b.from.c) * e;
      const w0 = worldPos(b.from.r, b.from.c, 0), w1 = worldPos(b.to.r, b.to.c, 0);
      if (Math.abs(w1.x - w0.x) > 1) b.flip = w1.x < w0.x;
      if (b.t >= 1 && !b.flyingPerch) b.timer = 0.2;
      if (b.t >= 1 && b.flyingPerch) b.timer = 0;
    }
  }
  function pickBirdTarget(b) {
    const trees = [];
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (TREE[r][c]) trees.push({ r, c });
    for (const p of plateauProps) trees.push({ r: p.r, c: p.c, plateau: true, dead: p.kind === 'dead', scale: p.scale });
    let best = null;
    for (let tries = 0; tries < 12; tries++) {
      const s = trees[Math.floor(Math.random() * trees.length)];
      const d = Math.hypot(s.r - b.r, s.c - b.c);
      if (d > 3 && d < 16) { best = s; break; }
      if (!best) best = s;
    }
    return best || { r: b.r, c: b.c };
  }
  function perchHeight(spot) {
    if (spot && spot.plateau && spot.dead) return 150 * (spot.scale || 1) * 0.62;
    return TREE_H * 0.66;
  }
  function drawAnimal(a, now) {
    const w = worldPos(a.r, a.c, 0);
    let bob = a.moving ? Math.abs(Math.sin(a.phase * (a.kind === 'rabbit' ? 11 : 5))) * (a.kind === 'rabbit' ? 12 : 1.6) : Math.sin(a.phase * 1.3) * 0.6;
    let dip = 0;
    if (!a.moving && a.kind === 'deer' && a.act === 'graze') dip = 5 + Math.sin(a.phase * 3) * 1.5;
    if (!a.moving && a.kind === 'rabbit') bob = Math.abs(Math.sin(a.phase * 2.2)) * 1.5;
    drawGroundShadow(w.x + 3, w.y + 5, a.size * 0.42 * (1 - bob / 60), 0.26);
    drawSpriteAt(a.kind, w.x, w.y + 6 - bob + dip, a.size, a.flip, 0.985);
  }
  function drawBird(b) {
    const w = worldPos(b.r, b.c, 0);
    if (b.mode === 'perch') {
      const lift = perchHeight(b.home) * 0.9;
      const sway = Math.sin(b.phase * 2.2) * 0.8;
      // Sit toward the edge of the canopy so the bird is not buried in the leaves.
      drawSpriteAt('bird-perched', w.x + (b.ox || 18), w.y + 10 - lift + sway, b.size, b.flip, 1);
    } else {
      const arc = Math.sin(Math.PI * Math.min(1, b.t));
      const canopy = TREE_H * 0.72;
      const lift = b.flyingPerch
        ? Math.max(canopy, perchHeight(b.home) * (1 - b.t) + perchHeight(b.to || b.home) * b.t) + arc * 34
        : TREE_H * 1.05 + 36 + Math.sin(b.phase * 1.7) * 6;
      const flap = Math.floor(b.phase * 9) % 2 === 0;
      drawSpriteAt(flap ? 'bird-flying' : 'bird-flying', w.x, w.y - lift, b.size, b.flip, 0.6);
    }
  }
  // Ground animals are drawn with the tile they stand on so trees in front cover them.
  function drawWildlifeOnTile(r, c, now) {
    for (const a of wildlife) {
      if (a.plateau) continue;
      if (Math.round(a.r) === r && Math.round(a.c) === c) drawAnimal(a, now);
    }
  }
  function drawPlateauWildlife(now) {
    const list = wildlife.filter(a => a.plateau).sort((a, b) => (a.r + a.c) - (b.r + b.c));
    for (const a of list) drawAnimal(a, now);
  }
  function drawBirds() {
    const list = birds.slice().sort((a, b) => (a.r + a.c) - (b.r + b.c));
    for (const b of list) drawBird(b);
  }

  function lakeOutline(scale) {
    const cells = lakeCells();
    if (!cells.length) return null;
    let cr = 0, cc = 0;
    for (const [r, c] of cells) { cr += r; cc += c; }
    cr /= cells.length; cc /= cells.length;
    const pts = [];
    const N = 48;
    for (let i = 0; i < N; i++) {
      const ang = (i / N) * Math.PI * 2;
      const dr = Math.sin(ang), dc = Math.cos(ang);
      let best = 0;
      for (const [r, c] of cells) {
        const vr = r - cr, vc = c - cc;
        const proj = vr * dr + vc * dc;
        if (proj > best) best = proj;
      }
      const wobble = 1 + 0.06 * Math.sin(ang * 3 + 0.7) + 0.035 * Math.sin(ang * 5 + 1.9);
      const rad = (best + 0.72) * scale * wobble;
      pts.push(worldPos(cr + dr * rad, cc + dc * rad, 0));
    }
    return pts;
  }
  function fillOutline(pts) {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y + 6);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y + 6);
    ctx.closePath();
    ctx.fill();
  }
  function drawLakeSurface() {
    const shore = lakeOutline(1.16);
    const water = lakeOutline(1.0);
    if (!shore || !water) return;
    ctx.save();
    ctx.fillStyle = '#8d7a4e';
    fillOutline(shore);
    ctx.fillStyle = '#c2ae78';
    fillOutline(lakeOutline(1.08));
    const g = ctx.createLinearGradient(0, water[0].y - 80, 0, water[0].y + 220);
    g.addColorStop(0, '#3f8fbf');
    g.addColorStop(0.45, '#2f78ad');
    g.addColorStop(1, '#245f92');
    ctx.fillStyle = g;
    fillOutline(water);
    // Soft painted ripples, not tile seams.
    ctx.strokeStyle = 'rgba(190, 230, 245, 0.28)';
    ctx.lineWidth = 2;
    let cx = 0, cy = 0;
    for (const p of water) { cx += p.x; cy += p.y; }
    cx /= water.length; cy /= water.length;
    for (let i = 0; i < 5; i++) {
      ctx.beginPath();
      ctx.ellipse(cx - 40 + i * 28, cy - 10 + (i % 2) * 16, 34, 8, -0.2, 0.2, Math.PI - 0.3);
      ctx.stroke();
    }
    ctx.restore();
  }
  function drawAllFish(now) {
    for (const f of fish) {
      const p = worldPos(f.r, f.c, 0);
      drawFishSprite(p.x, p.y + 4, f.dir, now / 180 + f.phase);
    }
  }


  function flameRand(r, c, k) {
    let x = (Math.imul(r + 17, 374761393) + Math.imul(c + 31, 668265263) + Math.imul(k, 1274126177)) | 0;
    x = Math.imul(x ^ (x >>> 13), 1274126177);
    return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
  }
  function drawFlame(r, c, px, py, now) {
    const img = IMAGES.fire;
    if (!img) return;
    const ph = (r * 1.7 + c * 2.3);
    // Each flame gets its own size, width, flicker speed and lean, so the ring does not read as copies.
    const v1 = flameRand(r, c, 1), v2 = flameRand(r, c, 2), v3 = flameRand(r, c, 3);
    const speed = 62 + v3 * 70;
    const flick = 1 + (0.05 + v2 * 0.06) * Math.sin(now / speed + ph) + 0.035 * Math.sin(now / (speed * 0.52) + ph * 2);
    const h = (60 + v1 * 30) * flick;
    drawGroundShadow(px, py + 4, 26, 0.25);
    // Warm glow on the ground.
    ctx.save();
    const g = ctx.createRadialGradient(px, py, 4, px, py, 46);
    g.addColorStop(0, 'rgba(255,150,40,' + (0.28 + 0.08 * Math.sin(now / 110 + ph)) + ')');
    g.addColorStop(1, 'rgba(255,90,20,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.ellipse(px, py, 46, 24, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    const wide = 0.82 + v2 * 0.3;
    ctx.save();
    ctx.translate(px + (v3 - 0.5) * 8, py + 10);
    ctx.scale((((r + c) & 1) === 0 ? -1 : 1) * wide, 1);
    const fk = h / img.height;
    ctx.drawImage(img, -img.width * fk / 2, -img.height * fk * 0.96, img.width * fk, img.height * fk);
    ctx.restore();
  }
  function drawHouse(hs) {
    const w = worldPos(hs.r, hs.c, 0);
    if (hs.kind === 'well') {
      drawGroundShadow(w.x, w.y + 6, 34, 0.25);
      drawSpriteAt('well', w.x, w.y + 18, 104, false, 0.9);
    } else {
      drawGroundShadow(w.x + 8, w.y + 10, 70, 0.22);
      drawSpriteAt(hs.kind, w.x, w.y + 34, 230, false, 0.93);
    }
  }
  function drawVillagersOnTile(r, c, now) {
    for (const v of villagers) {
      if (Math.round(v.r) === r && Math.round(v.c) === c) drawVillager(v, now);
    }
  }
  function drawVillager(v, now) {
    const w = worldPos(v.r, v.c, 0);
    const bob = v.moving ? Math.abs(Math.sin(v.phase * 7)) * 2.2 : 0;
    drawGroundShadow(w.x + 2, w.y + 4, 13, 0.28);
    drawSpriteAt(v.sprite, w.x, w.y + 6 - bob, 72, v.flip, 0.98);
  }



  // Scatter trees, bushes and dead trees over the newly joined land so it feels like the rest of the map.
  (function dressJoinedLand() {
    const inOld = (r, c) => r >= OFF && c >= OFF;
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      if (inOld(r, c)) continue;
      if (FLAME_GRID[r][c] || CASTLE_BLOCK[r][c] || HOUSE[r][c]) continue;
      if (T[r][c] !== 'g' || TREE[r][c]) continue;
      if (Math.hypot(r - TOWN.r, c - TOWN.c) < 12) continue;
      const nearCastle = Math.hypot(r - (-5.2 + OFF), c - (-4.4 + OFF));
      if (nearCastle < 10) continue;
      const edge = r <= 1 || c <= 1 || r >= ROWS - 2 || c >= COLS - 2;
      const roll = wildRnd();
      if (roll < (edge ? 0.42 : 0.10)) TREE[r][c] = true;
      else if (roll < (edge ? 0.5 : 0.16)) BUSH[r][c] = true;
    }
  })();


  // Any walkable pocket that the roads cannot reach is filled with trees, so nothing is a dead end.
  (function sealJoinedLand() {
    const isBlocked = (r, c) => T[r][c] === 'w' || TREE[r][c] || FENCE[r][c] || FLAME_GRID[r][c] || HOUSE[r][c] || CASTLE_BLOCK[r][c];
    const seen = floodFrom(START.r, START.c, H, isBlocked);
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      if (!isBlocked(r, c) && !seen[r * COLS + c]) TREE[r][c] = true;
    }
  })();

  // The lake is one clean, square, tile-edged rectangle. Clear every tree and bush (the bush art
  // includes rocks) on the lake and on the ring of shore tiles around it, and flatten any raised
  // shore tile so no cliff wall cuts into the water's edge.
  (function clearLakeShore() {
    let r0 = ROWS, r1 = -1, c0 = COLS, c1 = -1;
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (LAKE[r][c]) {
      r0 = Math.min(r0, r); r1 = Math.max(r1, r); c0 = Math.min(c0, c); c1 = Math.max(c1, c);
    }
    if (r1 < 0) return;
    for (let r = r0 - 1; r <= r1 + 1; r++) for (let c = c0 - 1; c <= c1 + 1; c++) {
      if (r < 0 || c < 0 || r >= ROWS || c >= COLS) continue;
      TREE[r][c] = false; BUSH[r][c] = false;
      if (!LAKE[r][c]) H[r][c] = 0;
    }
  })();

  // Villagers stroll the town streets, pausing now and then.
  // Paint the castle road after every tree, fence and bush pass, so nothing grows on it.
  (function paveCastleRoad() {
    for (const k of CASTLE_ROAD) {
      const [r, c] = k.split(',').map(Number);
      if (FLAME_GRID[r][c] || CASTLE_BLOCK[r][c] || T[r][c] === 'w') continue;
      T[r][c] = 'p'; TREE[r][c] = false; FENCE[r][c] = false; BUSH[r][c] = false;
    }
  })();

  (function spawnVillagers() {
    const sprites = ['villager-a', 'villager-b', 'villager-c', 'villager-d', 'villager-a', 'villager-c'];
    const spots = [];
    for (let r = TOWN.r - 9; r <= TOWN.r + 9; r++) for (let c = TOWN.c - 8; c <= TOWN.c + 14; c++) {
      if (r < 0 || c < 0 || r >= ROWS || c >= COLS) continue;
      if ((T[r][c] === 'p' || T[r][c] === 's') && !HOUSE[r][c]) spots.push([r, c]);
    }
    for (let i = 0; i < sprites.length && spots.length; i++) {
      const [r, c] = spots[Math.floor(wildRnd() * spots.length)];
      villagers.push({ sprite: sprites[i], r, c, tr: r, tc: c, moving: false, wait: wildRnd() * 2, phase: wildRnd() * 6, flip: wildRnd() < 0.5, speed: 0.9 + wildRnd() * 0.4 });
    }
  })();
  function villagerOpen(r, c) {
    if (r < 0 || c < 0 || r >= ROWS || c >= COLS) return false;
    return (T[r][c] === 'p' || T[r][c] === 's') && !HOUSE[r][c] && !blocked(r, c);
  }
  function updateVillagers(dt) {
    for (const v of villagers) {
      v.phase += dt;
      if (!v.moving) {
        v.wait -= dt;
        if (v.wait > 0) continue;
        const opts = [];
        const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
        for (const [dr, dc] of dirs) {
          const nr = Math.round(v.r) + dr, nc = Math.round(v.c) + dc;
          if (villagerOpen(nr, nc)) opts.push([nr, nc]);
        }
        if (!opts.length) { v.wait = 1; continue; }
        const [nr, nc] = opts[Math.floor(Math.random() * opts.length)];
        v.tr = nr; v.tc = nc; v.moving = true;
        const w = worldPos(nr, nc, 0), h = worldPos(v.r, v.c, 0);
        if (Math.abs(w.x - h.x) > 1) v.flip = w.x < h.x;
        continue;
      }
      const dr = v.tr - v.r, dc = v.tc - v.c;
      const dist = Math.hypot(dr, dc);
      const step = v.speed * dt;
      if (dist <= step) { v.r = v.tr; v.c = v.tc; v.moving = false; v.wait = Math.random() < 0.25 ? 1 + Math.random() * 2.5 : 0.05; }
      else { v.r += dr / dist * step; v.c += dc / dist * step; }
    }
  }

  function drawGround(t) {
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
      // Raised road tiles keep their cliff sides, but the top shows the same dirt as the flat roads.
      if (kind === 'p') drawBlock('path', false, top.x, top.y);
    }
  }
  function drawProps(t, now) {
    const { r, c } = t;
    const h = H[r][c];
    const top = { x: t.px, y: t.py - h * LV };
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
    // The standing marker is drawn with the character so it stays under the feet while walking.
    // state.unit only updates when a step finishes, so a marker tied to it trails behind.
    if (state.hover && state.hover.r === r && state.hover.c === c && !anim) {
      diamond(top.x, top.y, 0.92);
      ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.stroke();
    }
    if (TREE[r][c]) drawTree(top.x, top.y);
    if (BUSH[r][c]) drawBush(top.x, top.y);
    if (FENCE[r][c]) drawFence(top.x, top.y, r, c);
    // Flames behind the castle were already drawn under it; the rest draw here, over the ground in front.
    if (FLAME_GRID[r][c] && !flameBehindCastle(r, c)) drawFlame(r, c, top.x, top.y, now);
    for (const hs of houses) {
      const fr = hs.kind === 'well' ? hs.r : hs.r + 1;
      const fc = hs.kind === 'well' ? hs.c : hs.c + 1;
      if (fr === r && fc === c) drawHouse(hs);
    }
    drawVillagersOnTile(r, c, now);
    drawWildlifeOnTile(r, c, now);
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
    const who = state.character === 'female' ? 'female' : 'male';
    return { key: who + '-' + dir + (walkFrame ? '-walk-' + walkFrame : '-idle'), mirror };
  }
  function unitWorld() {
    const p = worldPos(state.vis.r, state.vis.c, state.vis.z);
    return { x: p.x, y: p.y + 6 };
  }
  // Sprite files are padded: 8 px above the hair, 4 px below the soles.
  const SPRITE_TOP_PAD = 8, SPRITE_FOOT_PAD = 4;
  function groundPoint() {
    // Tile-top center, without the walk hop, so the contact shadow stays on the ground.
    const p = worldPos(state.vis.r, state.vis.c, groundZ());
    return { x: p.x, y: p.y + 6 };
  }
  function groundZ() {
    if (!anim) return H[state.unit.r][state.unit.c];
    const fz = H[anim.from.r][anim.from.c], tz = H[anim.to.r][anim.to.c];
    return fz + (tz - fz) * anim.t;
  }
  const FOOT = {};
  function alphaAt(data, w, x, y) { return data[(y * w + x) * 4 + 3]; }
  function measureFeet(img, key) {
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    const data = g.getImageData(0, 0, c.width, c.height).data;
    const W = c.width, H = c.height;
    let low = -1;
    for (let y = H - 1; y >= 0 && low < 0; y--) {
      for (let x = 0; x < W; x++) {
        if (alphaAt(data, W, x, y) > 40) { low = y; break; }
      }
    }
    if (low < 0) return { sole: img.height, footX: img.width / 2 };
    // Lowest opaque row of each column, used to separate the two boots.
    const lowcol = new Array(W).fill(-1);
    for (let x = 0; x < W; x++) {
      for (let y = H - 1; y > 140; y--) {
        if (alphaAt(data, W, x, y) > 40) { lowcol[x] = y; break; }
      }
    }
    const groups = [];
    for (let x = 0; x < W; x++) {
      if (lowcol[x] < 185) continue;
      if (!groups.length || x > groups[groups.length - 1].x1 + 3) groups.push({ x0: x, x1: x });
      else groups[groups.length - 1].x1 = x;
    }
    const boots = [];
    for (const gp of groups) {
      let sole = -1;
      for (let x = gp.x0; x <= gp.x1; x++) if (lowcol[x] > sole) sole = lowcol[x];
      if (sole < low - 12) continue; // cape hem, not a boot
      let sx = 0, n = 0;
      for (let y = Math.max(0, sole - 3); y <= sole; y++) {
        for (let x = gp.x0; x <= gp.x1; x++) {
          if (alphaAt(data, W, x, y) > 40) { sx += x; n++; }
        }
      }
      boots.push({ sole, cx: n ? sx / n : (gp.x0 + gp.x1) / 2 });
    }
    let footX = img.width / 2;
    const walking = key.indexOf('-walk-') !== -1;
    if (boots.length) {
      const deepest = Math.max(...boots.map(b => b.sole));
      // While walking, lock the shadow to the planted boot (the lowest sole).
      // Averaging both boots puts the shadow in the gap between a stride.
      const planted = walking ? boots.filter(b => b.sole >= deepest) : boots.filter(b => b.sole >= deepest - 1);
      footX = planted.reduce((s, b) => s + b.cx, 0) / planted.length;
    } else {
      let sx = 0, n = 0;
      for (let y = Math.max(0, low - 5); y <= low; y++) {
        for (let x = 0; x < W; x++) {
          if (alphaAt(data, W, x, y) > 40) { sx += x; n++; }
        }
      }
      if (n) footX = sx / n;
    }
    return { sole: low + 1, footX };
  }
  function feetOf(key, img) {
    if (!FOOT[key]) FOOT[key] = measureFeet(img, key);
    return FOOT[key];
  }
  function drawStandMarker(x, y) {
    ctx.save();
    diamond(x, y - 6, 0.92);
    ctx.fillStyle = 'rgba(244,212,123,.32)'; ctx.fill();
    ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(255,227,155,.95)'; ctx.stroke();
    ctx.restore();
  }
  function drawContactShadow(x, y) {
    ctx.save();
    // Contact shadow locked under the planted sole. Centered on the sole line
    // so the dark core touches the boot instead of sitting below it like a puddle.
    const cy = y - 1;
    ctx.fillStyle = 'rgba(6,8,4,.38)';
    ctx.beginPath();
    ctx.ellipse(x, cy, WD * 0.15, HD * 0.07, 0, 0, Math.PI * 2);
    ctx.fill();
    const g = ctx.createRadialGradient(x, cy, 0.4, x, cy, WD * 0.11);
    g.addColorStop(0, 'rgba(2,3,2,.92)');
    g.addColorStop(0.45, 'rgba(4,6,3,.7)');
    g.addColorStop(1, 'rgba(4,6,3,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(x, cy, WD * 0.11, HD * 0.055, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const TILE_LEN = Math.hypot(WD / 2, HD / 2);
  const STRIDE = TILE_LEN / 3; // three planted steps per tile, matched to the boot travel
  const LAYER_PIX = {};
  const POSE_CANVAS = {};
  function layerPixels(key) {
    if (LAYER_PIX[key]) return LAYER_PIX[key];
    const img = IMAGES[key];
    if (!img) return null;
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    LAYER_PIX[key] = g.getImageData(0, 0, c.width, c.height);
    return LAYER_PIX[key];
  }
  const POSE_PAD = 48;
  function poseLeg(src, dx, dy, yHip, yCuff) {
    const W = src.width, H = src.height;
    const OW = W + POSE_PAD * 2, OH = H + POSE_PAD * 2;
    const out = new ImageData(OW, OH);
    const s = src.data, d = out.data;
    const span = Math.max(1, yCuff - yHip);
    // Side view keeps painted pants above the hip. Start the swing there so the
    // shin stays visible between the shorts and a boot that steps forward and up.
    const yRoot = (yHip >= 174 && src.height > 200 && yCuff >= 188) ? Math.min(yHip, 166) : yHip;
    const put = (nx, ny, si) => {
      if (nx < 0 || ny < 0 || nx >= OW || ny >= OH) return;
      const di = (ny * OW + nx) * 4;
      d[di] = s[si]; d[di + 1] = s[si + 1]; d[di + 2] = s[si + 2]; d[di + 3] = s[si + 3];
    };
    // Boot stays rigid and follows the sole target.
    for (let y = yCuff; y < H; y++) {
      const ny = Math.round(y + dy) + POSE_PAD;
      for (let x = 0; x < W; x++) {
        const si = (y * W + x) * 4;
        if (s[si + 3] <= 40) continue;
        put(Math.round(x + dx) + POSE_PAD, ny, si);
      }
    }
    // Shin is laid along the line from the hip to the moved cuff, so an upward
    // step angles the leg instead of squashing it into a flat cuff.
    const restLen = span;
    const tx = dx, ty = (yCuff + dy) - yRoot;
    const lineLen = Math.hypot(tx, ty) || 1;
    const steps = Math.max(span, Math.ceil(lineLen));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const sy = Math.round(yRoot + t * (yCuff - yRoot));
      if (sy < 0 || sy >= H) continue;
      const ny = Math.round(yRoot + t * ((yCuff + dy) - yRoot)) + POSE_PAD;
      const sxOff = t * tx;
      for (let x = 0; x < W; x++) {
        const si = (sy * W + x) * 4;
        if (s[si + 3] <= 40) continue;
        put(Math.round(x + sxOff) + POSE_PAD, ny, si);
      }
    }
    // Keep the thigh above the hip fixed.
    for (let y = 0; y < yRoot; y++) {
      const ny = y + POSE_PAD;
      for (let x = 0; x < W; x++) {
        const si = (y * W + x) * 4;
        if (s[si + 3] <= 40) continue;
        put(x + POSE_PAD, ny, si);
      }
    }
    return out;
  }
  function blit(dst, src, ox, oy) {
    ox = ox || 0; oy = oy || 0;
    const d = dst.data, s = src.data;
    if (!ox && !oy && dst.width === src.width && dst.height === src.height) {
      for (let i = 0; i < s.length; i += 4) {
        if (s[i + 3] <= 40) continue;
        d[i] = s[i]; d[i + 1] = s[i + 1]; d[i + 2] = s[i + 2]; d[i + 3] = s[i + 3];
      }
      return;
    }
    for (let y = 0; y < src.height; y++) {
      const dy = y + oy;
      if (dy < 0 || dy >= dst.height) continue;
      for (let x = 0; x < src.width; x++) {
        const dx = x + ox;
        if (dx < 0 || dx >= dst.width) continue;
        const si = (y * src.width + x) * 4;
        if (s[si + 3] <= 40) continue;
        const di = (dy * dst.width + dx) * 4;
        d[di] = s[si]; d[di + 1] = s[si + 1]; d[di + 2] = s[si + 2]; d[di + 3] = s[si + 3];
      }
    }
  }
  function poseCanvas(view, dxA, dyA, dxB, dyB, topB) {
    const body = layerPixels(view + '-body');
    const legA = layerPixels(view + '-legA');
    const legB = layerPixels(view + '-legB');
    const meta = LAYER_META && LAYER_META[view];
    if (!body || !legA || !legB || !meta) return null;
    let c = POSE_CANVAS[view];
    if (!c) {
      c = document.createElement('canvas');
      c.width = body.width + POSE_PAD * 2; c.height = body.height + POSE_PAD * 2;
      POSE_CANVAS[view] = c;
    }
    const g = c.getContext('2d');
    const out = g.createImageData(c.width, c.height);
    const pA = poseLeg(legA, dxA, dyA, meta.hip, meta.cuff);
    const pB = poseLeg(legB, dxB, dyB, meta.hip, meta.cuff);
    if (topB) { blit(out, pA); blit(out, pB); }
    else { blit(out, pB); blit(out, pA); }
    blit(out, body, POSE_PAD, POSE_PAD);
    g.putImageData(out, 0, 0);
    return c;
  }

  function walkPolyline() {
    if (!anim) return null;
    const origin = anim.origin || anim.from;
    const pts = [{ r: origin.r, c: origin.c }];
    for (const step of anim.path) pts.push({ r: step[0], c: step[1] });
    return pts;
  }
  function pointOnPath(pts, dist) {
    const segLen = TILE_LEN;
    if (pts.length < 2) {
      const p = worldPos(pts[0].r, pts[0].c, 0);
      return { x: p.x, y: p.y + 6 };
    }
    const total = (pts.length - 1) * segLen;
    const dirOf = (a, b) => {
      const pa = worldPos(a.r, a.c, 0), pb = worldPos(b.r, b.c, 0);
      const dx = pb.x - pa.x, dy = pb.y - pa.y;
      const len = Math.hypot(dx, dy) || 1;
      return { x: dx / len, y: dy / len };
    };
    if (dist <= 0) {
      const p = worldPos(pts[0].r, pts[0].c, 0);
      const u = dirOf(pts[0], pts[1]);
      return { x: p.x + u.x * dist, y: p.y + 6 + u.y * dist };
    }
    if (dist >= total) {
      const last = pts[pts.length - 1];
      const p = worldPos(last.r, last.c, 0);
      const u = dirOf(pts[pts.length - 2], last);
      const extra = dist - total;
      return { x: p.x + u.x * extra, y: p.y + 6 + u.y * extra };
    }
    const idx = Math.min(pts.length - 2, Math.floor(dist / segLen));
    const local = dist - idx * segLen;
    const a = worldPos(pts[idx].r, pts[idx].c, 0);
    const b = worldPos(pts[idx + 1].r, pts[idx + 1].c, 0);
    const t = local / segLen;
    return { x: a.x + (b.x - a.x) * t, y: a.y + 6 + (b.y - a.y) * t };
  }
  function walkDistance() {
    if (!anim) return 0;
    return (anim.i + anim.t) * TILE_LEN;
  }
  // Foot targets in world space. The planted boot stays on its landing point
  // while the body advances, and the other boot swings to its next landing.
  function footTargets() {
    const pts = walkPolyline();
    const s = walkDistance();
    const S = STRIDE;
    const m = Math.floor((s + 1e-6) / S);
    const u = Math.min(1, Math.max(0, (s - m * S) / S));
    const plantedDist = m * S + S / 2;
    const swingFrom = (m - 1) * S + S / 2;
    const swingTo = (m + 1) * S + S / 2;
    const planted = pointOnPath(pts, plantedDist);
    const swing = pointOnPath(pts, swingFrom + (swingTo - swingFrom) * u);
    const lift = 3.2 * Math.sin(Math.PI * u);
    const plantedIsA = (m % 2) === 0;
    return { planted, swing, lift, plantedIsA, u, m };
  }

  function drawUnit(alpha, setRect) {
    const u = unitWorld();
    const gnd = groundPoint();
    const { key, mirror } = spriteFor(0);
    const view = key.replace(/-idle$/, '');
    ctx.save();
    ctx.globalAlpha = alpha;
    let img = IMAGES[key];
    let posed = null;
    let plantedWorld = null;
    const meta = LAYER_META && LAYER_META[view];
    if (anim && meta && IMAGES[view + '-body']) {
      const feet = footTargets();
      const k = SPRITE_H / (meta.h - SPRITE_TOP_PAD - SPRITE_FOOT_PAD);
      const cx = (meta.w - 1) / 2;
      const soleAnchor = 228;
      const toSprite = (world) => {
        let sx = (world.x - u.x) / k;
        const sy = (world.y - u.y) / k;
        if (mirror) sx = -sx;
        return { x: sx, y: sy };
      };
      const rest = (restPair) => ({
        x: restPair[0] - cx,
        y: restPair[1] - soleAnchor
      });
      const pSpr = toSprite(feet.planted);
      const sSpr = toSprite(feet.swing);
      const rA = rest(meta.restA);
      const rB = rest(meta.restB);
      // Longitudinal offsets are measured from the body. Each boot keeps its
      // own rest position, so front and back views keep the left and right
      // feet on their own sides instead of crossing through the center.
      let dxA, dyA, dxB, dyB, liftA = 0, liftB = 0;
      let plantRest;
      if (feet.plantedIsA) {
        dxA = pSpr.x; dyA = pSpr.y;
        dxB = sSpr.x; dyB = sSpr.y;
        liftB = feet.lift;
        plantRest = rA;
      } else {
        dxB = pSpr.x; dyB = pSpr.y;
        dxA = sSpr.x; dyA = sSpr.y;
        liftA = feet.lift;
        plantRest = rB;
      }
      posed = poseCanvas(view, dxA, dyA - liftA, dxB, dyB - liftB, !feet.plantedIsA);
      const plantSx = plantRest.x + pSpr.x;
      const plantSy = plantRest.y + pSpr.y;
      const screenSx = mirror ? -plantSx : plantSx;
      plantedWorld = { x: u.x + screenSx * k, y: u.y + plantSy * k };
      window.__pose = { view, mirror, dxA, dyA, dxB, dyB, plantedWorld };
      if (posed) img = posed;
    }
    if (!img) { artMissing(u.x, u.y - 20, key); ctx.restore(); return; }
    const bodyH = (meta ? meta.h : img.height) - SPRITE_TOP_PAD - SPRITE_FOOT_PAD;
    const k = SPRITE_H / bodyH;
    if (alpha === 1) {
      drawStandMarker(gnd.x, gnd.y);
      if (plantedWorld) drawContactShadow(plantedWorld.x, plantedWorld.y);
      else {
        const feet = feetOf(key, img);
        let footDx = (feet.footX - img.width / 2) * k;
        if (mirror) footDx = -footDx;
        drawContactShadow(gnd.x + footDx, gnd.y);
      }
    }
    ctx.translate(u.x, u.y);
    if (mirror) ctx.scale(-1, 1);
    const sole = 228;
    const pad = posed ? POSE_PAD : 0;
    const baseW = posed && meta ? meta.w : img.width;
    ctx.drawImage(img, -(pad + baseW / 2) * k, -(sole + pad) * k, img.width * k, img.height * k);
    ctx.restore();
    if (setRect) state.unitRect = { x0: u.x - 0.28 * SPRITE_H, x1: u.x + 0.28 * SPRITE_H, y0: u.y - SPRITE_H, y1: u.y + 4 };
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
        drawGround(t); drawnTiles++;
      }
    }
    // The lake is drawn as its own square water tiles in the ground pass.
    drawAllFish(now);
    drawDistantCastle(now);
    // The castle sprite's grassy skirt is painted after the ground, and it covers the raised
    // road tiles nearest the flames. Repaint those dirt tops so the road stays visible up to the fire.
    for (let i = 0; i < order.length; i++) {
      const t = order[i];
      if (H[t.r][t.c] > 0 && T[t.r][t.c] === 'p') drawBlock('path', false, t.px, t.py - H[t.r][t.c] * LV);
    }
    for (let i = 0; i < order.length; i++) {
      const t = order[i];
      if (t.px + WD / 2 >= wx0 && t.px - WD / 2 <= wx1 &&
          t.py + HD / 2 + 70 >= wy0 && t.py - H[t.r][t.c] * LV - HD - TREE_H <= wy1) {
        drawProps(t, now);
      }
      if (!unitDrawn && (i === order.length - 1 || order[i + 1].s > depth)) { drawUnit(1, true); unitDrawn = true; }
    }
    // If something in front hides the hero, show his outline through it.
    if (heroIsCovered()) drawUnit(0.38, false);
    drawBirds();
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
  function blocked(r, c) { return T[r][c] === 'w' || TREE[r][c] || FENCE[r][c] || FLAME_GRID[r][c] || HOUSE[r][c] || CASTLE_BLOCK[r][c]; }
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
    anim = { path, i: 0, t: 0, t0: 0, dur: stepMs(path.length), from: { r: state.unit.r, c: state.unit.c }, to: { r: path[0][0], c: path[0][1] }, fresh: true, origin: { r: state.unit.r, c: state.unit.c } };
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
    // Stay on the ground plane. The old sine hop lifted the feet and made walking look like floating.
    state.vis.z = fz + (tz - fz) * e;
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
    if (FENCE[r][c]) { toast('A fence blocks the way. Walk around it.'); return false; }
    const path = findPath(from.r, from.c, r, c);
    if (!path.length) { toast('There is no way to walk there.'); return false; }
    cam.follow = true;
    if (anim) {
      anim.path = anim.path.slice(0, anim.i + 1).concat(path);
      anim.dur = anim.dur; // keep the pace of this walk steady from tile to tile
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
  /* Character choice and inventory                                      */
  /* ------------------------------------------------------------------ */
  const CHAR_KEY = 'lt-character';
  const selectEl = document.getElementById('char-select');
  const inventoryEl = document.getElementById('inventory');
  const inventoryOpen = document.getElementById('inventory-open');
  const inventoryWho = document.getElementById('inventory-who');

  function savedCharacter() {
    try {
      const v = localStorage.getItem(CHAR_KEY);
      return v === 'male' || v === 'female' ? v : null;
    } catch (_) { return null; }
  }
  function applyCharacter(who) {
    state.character = who === 'female' ? 'female' : 'male';
    inventoryWho.textContent = state.character === 'female' ? 'Female explorer' : 'Male explorer';
  }
  function showSelect() {
    selectEl.hidden = false;
    // Do not focus a choice, so neither portrait looks preselected.
  }
  function chooseCharacter(who) {
    applyCharacter(who);
    try { localStorage.setItem(CHAR_KEY, state.character); } catch (_) { /* Session still keeps the choice. */ }
    selectEl.hidden = true;
  }
  selectEl.querySelectorAll('.char-option').forEach(btn => {
    btn.addEventListener('click', () => chooseCharacter(btn.dataset.character));
  });
  const remembered = savedCharacter();
  if (remembered) applyCharacter(remembered);
  else showSelect();

  function setInventory(open) {
    inventoryEl.hidden = !open;
    inventoryOpen.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) document.getElementById('inventory-close').focus();
    else inventoryOpen.focus();
  }
  inventoryOpen.addEventListener('click', () => setInventory(inventoryEl.hidden));
  document.getElementById('inventory-close').addEventListener('click', () => setInventory(false));
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !inventoryEl.hidden) setInventory(false);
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
    updateFish(dt);
    updateWildlife(dt);
    updateVillagers(dt);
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
  window.LT = { flames, houses, villagers, FLAME_GRID, HOUSE, CASTLE_BLOCK, TOWN, wildlife, birds, plateauProps, state, view, cam, ROWS, COLS, START, T, H, TREE, FENCE, LAKE, BUSH, fish, fenceSeed, pick, findPath, validateMap, walkTo, recenter,
    tileScreen(r, c) { const t = tile(r, c); return { x: t.px * view.s + view.ox, y: (t.py - H[r][c] * LV) * view.s + view.oy }; },
    unitScreen() { const u = unitWorld(); return { x: u.x * view.s + view.ox, y: (u.y - 40) * view.s + view.oy }; },
    drawnTiles() { return drawnTiles; }, heroIsCovered,
    isMoving() { return !!anim; }, MISSING,
    character() { return state.character; }, SPRITE_H, debugFeet() { if (!anim) return null; const f = footTargets(); return { f, u: unitWorld(), s: walkDistance(), anim: { i: anim.i, t: anim.t, origin: anim.origin, path: anim.path } }; } };
})();
