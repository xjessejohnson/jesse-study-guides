// Step 3: 12x12 isometric movement prototype. All gameplay logic is kept here.
(() => {
  const root = document.getElementById('game-root');
  const SIZE = 12, TILE_W = 74, TILE_H = 40, HEIGHT_STEP = 14, MOVE_POINTS = 4;
  const state = { camera: 0, unit: { r: 5, c: 5 }, selected: false, range: new Map(), moving: false, facing: 'front' };

  // Three height levels arranged as stepped terraces. Water is impassable; stairs are walkable.
  const heights = Array.from({length: SIZE}, (_, r) => Array.from({length: SIZE}, (_, c) => {
    const d = Math.max(Math.abs(r - 5.5), Math.abs(c - 5.5));
    if (d <= 0.5) return 2;
    if (d <= 2.5) return 1;
    return 0;
  }));
  const terrain = Array.from({length: SIZE}, (_, r) => Array.from({length: SIZE}, (_, c) => {
    if ((r === 8 && c >= 8 && c <= 10) || (c === 9 && r >= 8 && r <= 10)) return 'water';
    if ((r === 7 && c === 8) || (r === 8 && c === 7) || (r === 4 && c === 6)) return 'stairs';
    if ((r + c) % 9 === 0) return 'stone';
    if ((r * 3 + c * 5) % 13 === 0) return 'path';
    return 'grass';
  }));
  terrain[8][9] = 'water';
  const cells = new Map();
  const stage = document.createElement('div'); stage.className = 'stage';
  const map = document.createElement('div'); map.className = 'map-art';
  const board = document.createElement('div'); board.className = 'board';
  const listener = document.createElement('img'); listener.className = 'listener'; listener.src = '../assets/front-idle.webp'; listener.alt = 'The Listener';
  stage.append(map, board, listener);

  root.innerHTML = `
    <section class="game-shell">
      <header class="topbar">
        <div><div class="brand">LICENSURE TACTICS</div><div class="subtitle">Practice. Plan. Prevail.</div></div>
        <div class="top-actions"><button class="control-btn" id="rotate-left" type="button">Q ◀</button><button class="control-btn" id="rotate-right" type="button">E ▶</button></div>
      </header>
      <div class="statusline"><span>Camera: <strong id="camera-label">0°</strong></span><span>Elevation: <strong>3 levels</strong></span><span id="message" class="notice">Tap The Listener to show move range.</span></div>
      <div class="stage-wrap"><div class="stage-frame" id="stage-frame"></div></div>
      <footer class="hud">
        <div class="hero-card"><img class="hero-avatar" src="../assets/portrait.webp" alt=""><div><div class="hero-name">The Listener</div><div class="hero-meta">Level 1 · Movement 4 · Height limit 1</div></div></div>
        <div class="instructions">Tap the Listener to show blue move range. Tap a blue tile to move. You may climb one height level, never two. Rotate with Q / E or the buttons.
          <div class="legend"><span><i class="swatch"></i> Reachable</span><span>◆ Grass / path / stone</span><span>▰ Water blocks movement</span></div>
        </div>
      </footer>
    </section>`;
  document.getElementById('stage-frame').append(stage);
  const message = document.getElementById('message');
  const rotatePrompt = document.createElement('div');
  rotatePrompt.className = 'rotate-prompt';
  rotatePrompt.innerHTML = '<div class="rotate-symbol">↻</div><div class="rotate-title">Turn your device sideways</div><div class="rotate-copy">Licensure Tactics is designed for landscape play. Rotate your phone to see the full battlefield.</div><button class="rotate-action" type="button">Try landscape mode</button>';
  document.body.append(rotatePrompt);
  rotatePrompt.querySelector('button').addEventListener('click', async () => {
    try {
      if (document.documentElement.requestFullscreen && !document.fullscreenElement) await document.documentElement.requestFullscreen();
      if (screen.orientation && screen.orientation.lock) await screen.orientation.lock('landscape');
    } catch (_) { /* Browser requires manual rotation. */ }
  });

  function screenCell(r, c) {
    let rr = r, cc = c;
    for (let i = 0; i < state.camera; i++) [rr, cc] = [cc, SIZE - 1 - rr];
    return { rr, cc };
  }
  function pos(r, c) {
    const {rr, cc} = screenCell(r, c);
    return { x: 450 + (cc - rr) * TILE_W / 2, y: 40 + (cc + rr) * TILE_H / 2 - heights[r][c] * HEIGHT_STEP };
  }
  function facingAsset() {
    const byCamera = ['front','left','back','right'];
    listener.src = '../assets/' + byCamera[state.camera] + '-idle.webp';
  }
  function render() {
    board.innerHTML = ''; cells.clear();
    for (let sum = 0; sum <= (SIZE - 1) * 2; sum++) {
      for (let r = 0; r < SIZE; r++) {
        const c = sum - r; if (c < 0 || c >= SIZE) continue;
        const p = pos(r,c), key = r + ',' + c;
        const tile = document.createElement('button');
        tile.type = 'button'; tile.className = 'tile-hit'; tile.setAttribute('aria-label', `Tile row ${r+1}, column ${c+1}, ${terrain[r][c]}, height ${heights[r][c]}`);
        tile.style.left = (p.x - 56) + 'px'; tile.style.top = (p.y - 60) + 'px';
        const art = document.createElement('img'); art.alt = ''; art.draggable = false;
        const kind = terrain[r][c];
        const lowerNeighbor = neighbors(r,c).some(([nr,nc]) => heights[nr][nc] < heights[r][c]);
        const tileAsset = kind === 'water' ? 'iso-water' : kind === 'stairs' ? 'iso-stairs' : kind === 'stone' ? 'iso-stone' : kind === 'path' ? 'iso-path' : lowerNeighbor ? (heights[r][c] === 1 ? 'iso-cliff-grass' : 'iso-cliff-stone') : 'iso-grass';
        art.src = '../assets/tiles/' + tileAsset + '.webp'; tile.append(art);
        if (state.selected && state.range.has(key)) tile.classList.add('reachable');
        if (state.selected && state.unit.r === r && state.unit.c === c) tile.classList.add('selected');
        if (terrain[r][c] === 'water') tile.classList.add('blocked');
        tile.addEventListener('click', () => onTile(r,c));
        board.append(tile); cells.set(key, tile);
      }
    }
    const u = pos(state.unit.r,state.unit.c);
    listener.style.left = u.x + 'px'; listener.style.top = (u.y + 6) + 'px';
    if (!state.moving) facingAsset();
    document.getElementById('camera-label').textContent = (state.camera * 90) + '°';
  }
  function neighbors(r,c) { return [[r-1,c],[r+1,c],[r,c-1],[r,c+1]].filter(([a,b]) => a>=0 && b>=0 && a<SIZE && b<SIZE); }
  function getRange(startR,startC) {
    const dist = new Map([[startR+','+startC,0]]), queue = [[startR,startC]];
    while (queue.length) {
      const [r,c] = queue.shift(), d = dist.get(r+','+c);
      if (d >= MOVE_POINTS) continue;
      for (const [nr,nc] of neighbors(r,c)) {
        if (terrain[nr][nc] === 'water') continue;
        // A unit can step up or down one level at a time, but cannot jump two levels.
        if (Math.abs(heights[nr][nc] - heights[r][c]) > 1) continue;
        const k = nr+','+nc;
        if (!dist.has(k)) { dist.set(k,d+1); queue.push([nr,nc]); }
      }
    }
    return dist;
  }
  function onTile(r,c) {
    if (state.moving) return;
    if (!state.selected) {
      if (r !== state.unit.r || c !== state.unit.c) { message.textContent = 'Tap The Listener first to select the unit.'; return; }
      state.selected = true; state.range = getRange(r,c); message.textContent = 'Blue tiles show reachable destinations.'; render(); return;
    }
    const key = r+','+c;
    if (r === state.unit.r && c === state.unit.c) { state.selected = false; state.range.clear(); message.textContent = 'Unit deselected.'; render(); return; }
    if (!state.range.has(key)) { message.textContent = 'That tile is out of range, blocked, or two levels away.'; return; }
    moveTo(r,c);
  }
  function findPath(targetR,targetC) {
    const start = state.unit.r+','+state.unit.c, goal = targetR+','+targetC;
    const queue = [[state.unit.r,state.unit.c]], prev = new Map([[start,null]]);
    while(queue.length) {
      const [r,c] = queue.shift(), k=r+','+c; if(k===goal) break;
      for(const [nr,nc] of neighbors(r,c)) {
        const nk=nr+','+nc;
        if(prev.has(nk) || terrain[nr][nc]==='water' || Math.abs(heights[nr][nc]-heights[r][c])>1) continue;
        prev.set(nk,k); queue.push([nr,nc]);
      }
    }
    if(!prev.has(goal)) return [];
    const path=[]; let cur=goal;
    while(cur && cur!==start){const [r,c]=cur.split(',').map(Number);path.unshift([r,c]);cur=prev.get(cur);}
    return path;
  }
  async function moveTo(r,c) {
    const path=findPath(r,c); if(!path.length) return;
    state.moving=true; listener.classList.add('walking'); message.textContent='The Listener is moving…';
    const walkFrames = [1,2,3,4]; let frame = 0;
    for(const [nr,nc] of path) {
      state.unit={r:nr,c:nc}; const p=pos(nr,nc);
      listener.style.left=p.x+'px'; listener.style.top=(p.y+6)+'px';
      listener.src = '../assets/' + ['front','left','back','right'][state.camera] + '-walk-' + walkFrames[frame++ % 4] + '.webp';
      await new Promise(resolve=>setTimeout(resolve,230));
    }
    listener.classList.remove('walking'); state.moving=false; state.selected=false; state.range.clear();
    message.textContent='Movement complete. Tap The Listener to select again.'; render();
  }
  function rotate(delta) {
    if(state.moving) return;
    state.camera=(state.camera+delta+4)%4;
    render(); message.textContent='Camera rotated to '+(state.camera*90)+'°. Facing adjusted.';
  }
  document.getElementById('rotate-left').addEventListener('click',()=>rotate(-1));
  document.getElementById('rotate-right').addEventListener('click',()=>rotate(1));
  window.addEventListener('keydown', e => {
    if(e.key.toLowerCase()==='q'){e.preventDefault();rotate(-1);}
    if(e.key.toLowerCase()==='e'){e.preventDefault();rotate(1);}
  });
  function resize() {
    const frame=document.getElementById('stage-frame');
    const scale=Math.min(frame.clientWidth/900,frame.clientHeight/520);
    stage.style.transform='scale('+scale+')';
    stage.style.left=Math.max(0,(frame.clientWidth-900*scale)/2)+'px';
    stage.style.top=Math.max(0,(frame.clientHeight-520*scale)/2)+'px';
  }
  if('ResizeObserver' in window) new ResizeObserver(resize).observe(document.getElementById('stage-frame'));
  window.addEventListener('resize',resize);
  render(); resize();
})();