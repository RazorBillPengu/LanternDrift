(() => {
  'use strict';

  /* ---------- Config ---------- */
  const W = 800, H = 500, NS = 'http://www.w3.org/2000/svg';
  const MAX_LEVEL = 8, TIME_LIMIT = 90, START_LIVES = 3;
  const COLORS = ['#ffc857', '#6ec6ff', '#7ef0a8', '#c59bff'];
  const WALLS = [
    [200, 100, 30, 200], [380, 250, 200, 30], [560, 60, 30, 180], [120, 350, 220, 30],
    [650, 330, 30, 150], [330, 60, 150, 30], [450, 380, 30, 110], [60, 150, 80, 30],
    [700, 180, 70, 30], [260, 200, 60, 60]
  ];
  const GATE = { x: 760, y: 250, r: 24 };

  /* ---------- Helpers ---------- */
  const $ = id => document.getElementById(id);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
  const rng = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  const store = {
    get(k, d) { try { const v = localStorage.getItem('ld_' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('ld_' + k, JSON.stringify(v)); } catch (e) { /* ignore */ } }
  };

  function el(tag, attrs) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    world.appendChild(e);
    return e;
  }

  /* ---------- State ---------- */
  const world = $('world'), hole = $('hole'), overlay = $('overlay');
  const keys = {};
  const touch = { x: 0, y: 0 };
  let g = null, mode = 'menu', last = 0;
  let best = store.get('hi', 0), unlocked = store.get('unlocked', 1);

  /* ---------- Overlay ---------- */
  function show(title, html, btn, action) {
    $('ovTitle').textContent = title;
    $('ovBody').innerHTML = html;
    const b = $('ovBtn');
    b.textContent = btn;
    b.onclick = () => { overlay.hidden = true; action(); };
    overlay.hidden = false;
    b.focus();
  }

  const RULES = '<ul>' +
    '<li>Your flame drains every second. Each Light Shard restores 15.</li>' +
    '<li>Touching a Shade costs 20 flame. You are safe for 1.5 seconds after a hit.</li>' +
    '<li>Collect the shard quota to open the gate, then reach it before time or flame runs out.</li>' +
    '<li>Dash (Space) costs 10 flame and recharges in 3 seconds.</li>' +
    '<li>Green lanterns restore flame, and Shades keep away from them.</li>' +
    '</ul>';

  /* ---------- Game flow ---------- */
  function newGame() {
    g = { level: 1, lives: START_LIVES, score: 0 };
    loadLevel();
    mode = 'play';
  }

  function loadLevel() {
    world.textContent = '';
    const n = g.level, rand = rng(n * 97 + 13);
    Object.assign(g, {
      flame: 100, time: TIME_LIMIT, combo: 1, comboT: 0, got: 0, quota: 4 + n,
      dashCd: 0, dashT: 0, inv: 0, clock: 0, x: 40, y: 250, vx: 0, vy: 0
    });

    g.walls = WALLS.slice(0, 3 + n);
    g.walls.forEach(([x, y, w, h]) => el('rect', { x, y, width: w, height: h, rx: 6, class: 'wall' }));

    const free = margin => {
      for (let i = 0; i < 200; i++) {
        const x = 60 + rand() * 680, y = 40 + rand() * 420;
        const hit = g.walls.some(([a, b, w, h]) => x > a - margin && x < a + w + margin && y > b - margin && y < b + h + margin);
        if (!hit && dist(x, y, 40, 250) > 90 && dist(x, y, GATE.x, GATE.y) > 70) return { x, y };
      }
      return { x: 400, y: 250 };
    };

    g.gate = el('circle', { cx: GATE.x, cy: GATE.y, r: GATE.r, class: 'gate' });

    g.lanterns = [0, 1].map(() => {
      const p = free(40);
      return { x: p.x, y: p.y, left: 10, node: el('circle', { cx: p.x, cy: p.y, r: 9, class: 'lamp' }) };
    });

    g.shards = [];
    for (let i = 0; i < g.quota + 3; i++) {
      const p = free(20);
      g.shards.push({ x: p.x, y: p.y, node: el('circle', { cx: p.x, cy: p.y, r: 7, class: 'shard' }) });
    }

    g.ember = null;
    if (n >= 2) {
      const p = free(30);
      g.ember = { x: p.x, y: p.y, node: el('circle', { cx: p.x, cy: p.y, r: 10, class: 'ember' }) };
    }

    g.shades = [];
    const drifters = 1 + Math.ceil(n / 2);
    const chasers = n >= 3 ? Math.floor((n - 1) / 2) : 0;
    const pulsers = n >= 5 ? n - 4 : 0;
    for (let i = 0; i < drifters; i++) {
      const c = free(70);
      g.shades.push({ t: 'drift', cx: c.x, cy: c.y, r: 50 + rand() * 40, a: rand() * 6.28,
        s: (0.5 + rand() * 0.5) * (rand() < 0.5 ? -1 : 1), x: c.x, y: c.y, rad: 12, nm: -9,
        node: el('circle', { r: 12, class: 'shade' }) });
    }
    for (let i = 0; i < chasers; i++) {
      const c = free(60);
      g.shades.push({ t: 'chase', x: c.x, y: c.y, rad: 13, sp: 55 + n * 6, nm: -9,
        node: el('circle', { r: 13, class: 'shade chase' }) });
    }
    for (let i = 0; i < pulsers; i++) {
      const c = free(60);
      g.shades.push({ t: 'pulse', x: c.x, y: c.y, ph: rand() * 6, rad: 20, nm: -9,
        node: el('circle', { r: 20, class: 'shade pulse' }) });
    }

    g.wick = el('circle', { r: 10, fill: COLORS[unlocked - 1] });
  }

  function loseLife(reason) {
    mode = 'menu';
    g.lives--;
    if (g.lives > 0) {
      show('The flame went out', '<p>' + reason + ' You have ' + g.lives + (g.lives === 1 ? ' life' : ' lives') + ' left.</p>',
        'Try this chamber again', () => { loadLevel(); mode = 'play'; });
    } else {
      saveBest();
      show('Game over', '<p>Final score: <b>' + g.score + '</b><br>Best: <b>' + best + '</b></p>', 'Play again', newGame);
    }
  }

  function clearLevel() {
    mode = 'menu';
    const flameBonus = Math.round(g.flame) * 10, timeBonus = Math.round(g.time) * 5;
    g.score += flameBonus + timeBonus;
    const stars = g.flame >= 60 ? 3 : g.flame >= 30 ? 2 : 1;
    let note = '';
    if (stars === 3 && unlocked < COLORS.length && g.level >= unlocked) {
      unlocked++;
      store.set('unlocked', unlocked);
      note = '<p>New lantern colour unlocked!</p>';
    }
    saveBest();
    const starTxt = '\u2605'.repeat(stars) + '\u2606'.repeat(3 - stars);
    const body = '<p style="font-size:1.6rem;color:#ffc857">' + starTxt + '</p>' +
      '<p>Flame bonus ' + flameBonus + ' | Time bonus ' + timeBonus + '<br>Score: <b>' + g.score + '</b></p>' + note;

    if (g.level >= MAX_LEVEL) {
      show('The Great Lantern is lit!', body + '<p>You cleared all ' + MAX_LEVEL + ' chambers.</p>', 'Play again', newGame);
    } else {
      show('Chamber ' + g.level + ' cleared', body, 'Next chamber', () => { g.level++; loadLevel(); mode = 'play'; });
    }
  }

  function saveBest() {
    if (g.score > best) { best = g.score; store.set('hi', best); }
  }

  /* ---------- Input ---------- */
  function inputVec() {
    let ix = (keys.arrowright || keys.d ? 1 : 0) - (keys.arrowleft || keys.a ? 1 : 0) + touch.x;
    let iy = (keys.arrowdown || keys.s ? 1 : 0) - (keys.arrowup || keys.w ? 1 : 0) + touch.y;
    const m = Math.hypot(ix, iy);
    if (m > 1) { ix /= m; iy /= m; }
    return { ix, iy };
  }

  function dash() {
    if (mode !== 'play' || g.flame < 10 || g.dashCd > 0) return;
    let { ix, iy } = inputVec();
    if (!ix && !iy) {
      const sp = Math.hypot(g.vx, g.vy);
      if (sp < 1) return;
      ix = g.vx / sp; iy = g.vy / sp;
    }
    const m = Math.hypot(ix, iy);
    g.vx = (ix / m) * 420; g.vy = (iy / m) * 420;
    g.flame -= 10; g.dashT = 0.4; g.dashCd = 3;
  }

  function pause() {
    if (mode === 'play') {
      mode = 'pause';
      show('Paused', RULES, 'Resume', () => { mode = 'play'; });
    }
  }

  window.addEventListener('keydown', e => {
    const k = e.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
    keys[k] = true;
    if (k === ' ') dash();
    if (k === 'p') pause();
    if (k === 'r' && mode === 'play') loseLife('You restarted the chamber.');
  });
  window.addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });
  window.addEventListener('blur', pause);

  // Touch: drag anywhere on the stage to steer
  const stage = $('stage');
  let origin = null;
  stage.addEventListener('pointerdown', e => { if (e.pointerType === 'touch') origin = { x: e.clientX, y: e.clientY }; });
  stage.addEventListener('pointermove', e => {
    if (!origin) return;
    touch.x = clamp((e.clientX - origin.x) / 40, -1, 1);
    touch.y = clamp((e.clientY - origin.y) / 40, -1, 1);
  });
  const endTouch = () => { origin = null; touch.x = 0; touch.y = 0; };
  stage.addEventListener('pointerup', endTouch);
  stage.addEventListener('pointercancel', endTouch);
  $('dashBtn').addEventListener('click', dash);

  /* ---------- Update ---------- */
  function step(dt) {
    g.clock += dt;
    g.time -= dt;
    g.flame -= dt * (1 + 0.15 * (g.level - 1));
    g.inv = Math.max(0, g.inv - dt);
    g.dashCd = Math.max(0, g.dashCd - dt);
    g.dashT = Math.max(0, g.dashT - dt);
    if ((g.comboT -= dt) <= 0) g.combo = 1;

    // Movement
    const { ix, iy } = inputVec();
    const max = g.dashT > 0 ? 420 : 160;
    g.vx += ix * 900 * dt; g.vy += iy * 900 * dt;
    const sp = Math.hypot(g.vx, g.vy);
    if (sp > max) { g.vx *= max / sp; g.vy *= max / sp; }
    if (!ix && !iy) { const f = Math.max(0, 1 - 4 * dt); g.vx *= f; g.vy *= f; }
    g.x += g.vx * dt; g.y += g.vy * dt;

    // Bounds and walls (soft bounce, no damage)
    if (g.x < 10 || g.x > W - 10) { g.x = clamp(g.x, 10, W - 10); g.vx *= -0.4; }
    if (g.y < 10 || g.y > H - 10) { g.y = clamp(g.y, 10, H - 10); g.vy *= -0.4; }
    for (const [rx, ry, rw, rh] of g.walls) {
      const cx = clamp(g.x, rx, rx + rw), cy = clamp(g.y, ry, ry + rh);
      const d = dist(g.x, g.y, cx, cy);
      if (d < 10) {
        if (d === 0) { g.x = rx - 10; continue; }
        const nx = (g.x - cx) / d, ny = (g.y - cy) / d;
        g.x = cx + nx * 10; g.y = cy + ny * 10;
        const dot = g.vx * nx + g.vy * ny;
        if (dot < 0) { g.vx -= 1.4 * dot * nx; g.vy -= 1.4 * dot * ny; }
      }
    }

    // Shades
    for (const s of g.shades) {
      if (s.t === 'drift') {
        s.a += s.s * dt;
        s.x = s.cx + Math.cos(s.a) * s.r;
        s.y = s.cy + Math.sin(s.a * 1.3) * s.r * 0.7;
      } else if (s.t === 'chase') {
        const d = dist(g.x, g.y, s.x, s.y);
        if (d < 180 && d > 1) { s.x += (g.x - s.x) / d * s.sp * dt; s.y += (g.y - s.y) / d * s.sp * dt; }
      } else {
        s.ph += dt * 2;
        s.rad = 20 + Math.sin(s.ph) * 12;
      }
      for (const l of g.lanterns) {
        const d = dist(s.x, s.y, l.x, l.y);
        if (d < 50 && d > 0) { s.x = l.x + (s.x - l.x) / d * 50; s.y = l.y + (s.y - l.y) / d * 50; }
      }
      const danger = s.t !== 'pulse' || s.rad > 20;
      const d = dist(g.x, g.y, s.x, s.y);
      if (danger && d < s.rad + 10 && g.inv <= 0) {
        g.flame -= 20; g.inv = 1.5; g.combo = 1; g.comboT = 0;
      } else if (danger && g.dashT > 0 && d < s.rad + 28 && g.clock - s.nm > 1) {
        g.score += 50; s.nm = g.clock;
      }
    }

    // Shards
    for (let i = g.shards.length - 1; i >= 0; i--) {
      const s = g.shards[i];
      if (dist(g.x, g.y, s.x, s.y) < 18) {
        g.combo = g.comboT > 0 ? Math.min(4, g.combo + 1) : 1;
        g.comboT = 4;
        g.score += 100 * g.combo;
        g.flame = Math.min(100, g.flame + 15);
        g.got++;
        s.node.remove();
        g.shards.splice(i, 1);
      }
    }
    if (g.ember && dist(g.x, g.y, g.ember.x, g.ember.y) < 20) {
      g.score += 500; g.flame = Math.min(100, g.flame + 30);
      g.ember.node.remove(); g.ember = null;
    }

    // Rest lanterns
    for (const l of g.lanterns) {
      if (l.left > 0 && dist(g.x, g.y, l.x, l.y) < 40) {
        const use = Math.min(dt, l.left);
        l.left -= use;
        g.flame = Math.min(100, g.flame + 5 * use);
        l.node.setAttribute('opacity', 0.3 + 0.7 * (l.left / 10));
      }
    }

    // End conditions
    if (g.got >= g.quota && dist(g.x, g.y, GATE.x, GATE.y) < GATE.r + 4) return clearLevel();
    if (g.flame <= 0) return loseLife('Your flame burned out.');
    if (g.time <= 0) return loseLife('Time ran out.');
  }

  /* ---------- Render ---------- */
  function render() {
    g.wick.setAttribute('cx', g.x);
    g.wick.setAttribute('cy', g.y);
    g.wick.setAttribute('opacity', g.inv > 0 && Math.floor(g.clock * 10) % 2 ? 0.35 : 1);
    const r = Math.max(45, 50 + Math.max(0, g.flame) * 1.1);
    hole.setAttribute('cx', g.x);
    hole.setAttribute('cy', g.y);
    hole.setAttribute('r', r);

    for (const s of g.shades) {
      s.node.setAttribute('cx', s.x);
      s.node.setAttribute('cy', s.y);
      s.node.setAttribute('r', s.rad);
    }
    g.gate.setAttribute('class', g.got >= g.quota ? 'gate open' : 'gate');

    $('hLevel').textContent = g.level + '/' + MAX_LEVEL;
    $('hScore').textContent = g.score;
    $('hHi').textContent = Math.max(best, g.score);
    $('hLives').textContent = g.lives;
    $('hShards').textContent = g.got + '/' + g.quota;
    $('hTime').textContent = Math.max(0, Math.ceil(g.time));
    $('hCombo').textContent = 'x' + g.combo;
    $('flameBar').style.width = clamp(g.flame, 0, 100) + '%';
    $('dashBar').style.width = (100 - (g.dashCd / 3) * 100) + '%';
  }

  /* ---------- Main loop ---------- */
  function frame(t) {
    const dt = Math.min(0.05, (t - last) / 1000);
    last = t;
    if (g) {
      if (mode === 'play') step(dt);
      render();
    }
    requestAnimationFrame(frame);
  }

  $('hHi').textContent = best;
  show('Lantern Drift',
    '<p>The last light in the Hollow Deep is fading. Guide Wick through the dark, collect Light Shards, and reach the gate.</p>' + RULES,
    'Light the lantern', newGame);
  requestAnimationFrame(frame);
})();
