/* 打击者1945：纵版卷轴空战。
   自动开火，拖动或方向键机动，炸弹清屏；击落波次敌机与四发重爆，按得分结算金币。 */
const $ = id => document.getElementById(id);

const canvas = $('view');
const ctx = canvas.getContext('2d');

// ---------- 逻辑画布 ----------
const FW = 480;                 // 战场逻辑宽度，所有坐标以它为准
let viewW = 0, viewH = 0, dpr = 1;
let fieldW = 480, fieldScale = 1, fieldX = 0, FH = 800;
let padL = 0, padR = 0;         // 战场两侧的逻辑留白（横屏时显示海面）

const clamp = (v, min, max) => (v < min ? min : v > max ? max : v);
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);
const dist2 = (ax, ay, bx, by) => {
  const dx = ax - bx, dy = ay - by;
  return dx * dx + dy * dy;
};
const formatTime = ms => {
  const total = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
};

// ---------- 全局状态 ----------
const state = {
  mode: 'idle',            // idle | countdown | playing | clear | over | done
  connected: false,
  sortieId: null,
  startedAt: 0,            // 本局真实开始时间（含倒计时），用于服务端核对
  time: 0,                 // 战斗内计时（暂停不计）
  countdown: 0,
  pending: 0,              // 结算前演出倒计时
  score: 0,
  kills: 0,
  lives: 3,
  bombs: 2,
  power: 1,
  bossCleared: false,
  bossWarned: false,
  waveIndex: 0,
  spawnQueue: [],
  coins: null,
  reward: null,
  best: null,
  phone: false,
  paused: false,
  shake: 0,
  flash: 0,
  scroll: 0,
  god: false,
  lastResult: null,
  bombFx: 0,
};

const player = {
  x: FW / 2,
  y: 0,
  targetX: FW / 2,
  targetY: 0,
  alive: true,
  invuln: 2.2,
  fireCd: 0,
  bank: 0,
  respawn: 0,
  engine: 0,
  targetActive: false,
};

let enemies = [];
let bullets = [];
let ebullets = [];
let items = [];
let particles = [];
let floaters = [];
let rings = [];          // 炸弹 / 首领爆炸的扩散环
let boss = null;

// ---------- 视口 ----------
function resize() {
  viewW = window.innerWidth;
  viewH = window.innerHeight;
  dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.max(1, Math.round(viewW * dpr));
  canvas.height = Math.max(1, Math.round(viewH * dpr));
  canvas.style.width = `${viewW}px`;
  canvas.style.height = `${viewH}px`;

  // 竖屏铺满；横屏时把战场收成一条居中的纵版空域，两侧留给海面
  const displayW = viewH >= viewW
    ? viewW
    : Math.min(viewW, Math.min(Math.max(360, viewH * 0.68), 560));
  fieldW = displayW;
  fieldScale = displayW / FW;
  fieldX = (viewW - displayW) / 2;
  FH = viewH / fieldScale;
  padL = fieldX / fieldScale;
  padR = (viewW - fieldX - displayW) / fieldScale;

  document.documentElement.style.setProperty('--field-w', `${displayW}px`);
  player.x = clamp(player.x, 26, FW - 26);
  player.y = clamp(player.y || FH - 120, 110, FH - 40);
  player.targetX = clamp(player.targetX, 26, FW - 26);
  player.targetY = clamp(player.targetY, 110, FH - 40);
  buildBackground();
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 120));

// ---------- 背景（海面 / 岛屿 / 云） ----------
let waves = [];
let islands = [];
let clouds = [];
const farShips = [];

function makeIsland(seed) {
  const pts = [];
  const n = 12;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const r = 0.82 + ((Math.sin(seed * 7 + i * 1.7) + 1) / 2) * 0.18;
    pts.push([Math.cos(a) * r, Math.sin(a) * r * 0.66]);
  }
  return pts;
}

function buildBackground() {
  const totalW = FW + padL + padR;
  waves = [];
  for (let i = 0; i < 64; i++) {
    waves.push({
      x: Math.random(),
      y: Math.random() * (FH + 200),
      len: 14 + Math.random() * 52,
      alpha: 0.03 + Math.random() * 0.07,
      speed: 18 + Math.random() * 34,
    });
  }
  if (!islands.length) {
    for (let i = 0; i < 4; i++) {
      islands.push({
        nx: 0.12 + Math.random() * 0.76,
        y: Math.random() * FH,
        size: 20 + Math.random() * 34,
        shape: makeIsland(Math.random() * 10 + i),
        speed: 12 + Math.random() * 16,
        tone: Math.random(),
      });
    }
  } else {
    for (const is of islands) is.y = Math.min(is.y, FH + 80);
  }
  clouds = [];
  for (let i = 0; i < 7; i++) {
    clouds.push({
      nx: Math.random(),
      y: Math.random() * FH,
      w: 110 + Math.random() * 170,
      h: 6 + Math.random() * 10,
      alpha: 0.02 + Math.random() * 0.03,
      speed: 5 + Math.random() * 10,
    });
  }
  farShips.length = 0;
  for (let i = 0; i < 3; i++) {
    farShips.push({ nx: 0.1 + Math.random() * 0.8, y: Math.random() * FH, speed: 6 });
  }
  void totalW;
}

function updateBackground(dt) {
  state.scroll += dt;
  const totalY = FH + 260;
  for (const w of waves) {
    w.y += w.speed * dt;
    if (w.y > FH + 140) {
      w.y = -120;
      w.x = Math.random();
    }
  }
  for (const is of islands) {
    is.y += is.speed * dt;
    if (is.y - is.size > FH + 120) {
      is.y = -is.size - rand(80, 260);
      is.nx = 0.1 + Math.random() * 0.8;
      is.size = 20 + Math.random() * 34;
      is.shape = makeIsland(Math.random() * 10 + is.size);
      is.tone = Math.random();
    }
  }
  for (const c of clouds) {
    c.y += c.speed * dt;
    if (c.y - c.h > FH + 60) {
      c.y = -c.h - rand(60, 220);
      c.nx = Math.random();
    }
  }
  for (const s of farShips) {
    s.y += s.speed * dt;
    if (s.y > FH + 80) {
      s.y = -60;
      s.nx = 0.1 + Math.random() * 0.8;
    }
  }
  void totalY;
}

function drawOcean() {
  const left = -padL;
  const right = FW + padR;
  const g = ctx.createLinearGradient(0, 0, 0, FH);
  g.addColorStop(0, '#07283f');
  g.addColorStop(0.45, '#0a3a58');
  g.addColorStop(1, '#051d30');
  ctx.fillStyle = g;
  ctx.fillRect(left - 4, -4, right - left + 8, FH + 8);

  // 远处海面反光
  const sun = ctx.createRadialGradient(FW * 0.72, FH * 0.08, 10, FW * 0.72, FH * 0.08, FH * 0.5);
  sun.addColorStop(0, 'rgba(159, 220, 255, .12)');
  sun.addColorStop(0.5, 'rgba(159, 220, 255, .03)');
  sun.addColorStop(1, 'rgba(159, 220, 255, 0)');
  ctx.fillStyle = sun;
  ctx.fillRect(left, 0, right - left, FH);

  // 滚动浪线
  const totalW = right - left;
  ctx.lineCap = 'round';
  for (const w of waves) {
    const x = left + w.x * totalW;
    ctx.strokeStyle = `rgba(170, 224, 245, ${w.alpha})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, w.y);
    ctx.lineTo(x + w.len * 0.35, w.y + 1.4);
    ctx.lineTo(x + w.len * 0.7, w.y);
    ctx.stroke();
  }

  // 远处舰影
  for (const s of farShips) {
    const x = left + s.nx * totalW;
    ctx.fillStyle = 'rgba(8, 24, 38, .55)';
    ctx.beginPath();
    ctx.ellipse(x, s.y, 16, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(120, 160, 180, .18)';
    ctx.fillRect(x - 7, s.y - 5, 14, 4);
  }

  // 环礁小岛
  for (const is of islands) drawIsland(is);

  // 高空薄云
  for (const c of clouds) {
    const x = left + c.nx * totalW;
    const grad = ctx.createLinearGradient(x - c.w * 0.5, 0, x + c.w * 0.5, 0);
    grad.addColorStop(0, 'rgba(220, 240, 250, 0)');
    grad.addColorStop(0.3, `rgba(220, 240, 250, ${c.alpha})`);
    grad.addColorStop(0.7, `rgba(220, 240, 250, ${c.alpha})`);
    grad.addColorStop(1, 'rgba(220, 240, 250, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(x, c.y, c.w * 0.5, c.h, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(x + c.w * 0.18, c.y - c.h * 0.5, c.w * 0.24, c.h * 0.55, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // 战场边界微光（横屏留白时给玩家明确的活动范围）
  if (padL > 10) {
    const edge = ctx.createLinearGradient(-padL, 0, 0, 0);
    edge.addColorStop(0, 'rgba(2, 9, 16, .58)');
    edge.addColorStop(1, 'rgba(2, 9, 16, 0)');
    ctx.fillStyle = edge;
    ctx.fillRect(-padL, 0, padL, FH);
    const edge2 = ctx.createLinearGradient(FW, 0, FW + padR, 0);
    edge2.addColorStop(0, 'rgba(2, 9, 16, 0)');
    edge2.addColorStop(1, 'rgba(2, 9, 16, .58)');
    ctx.fillStyle = edge2;
    ctx.fillRect(FW, 0, padR, FH);
  }

  // 宽屏两侧的装饰字
  if (padL > 120) {
    ctx.save();
    ctx.fillStyle = 'rgba(159, 220, 255, .1)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 17px "SF Mono", Menlo, Consolas, monospace';
    ctx.translate(-padL * 0.5, FH * 0.46);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText('S T R I K E R S   1 9 4 5', 0, 0);
    ctx.restore();
    ctx.save();
    ctx.fillStyle = 'rgba(255, 189, 89, .1)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '600 12px "SF Mono", Menlo, Consolas, monospace';
    ctx.translate(FW + padR * 0.5, FH * 0.46);
    ctx.rotate(Math.PI / 2);
    ctx.fillText('P A C I F I C   T H E A T E R', 0, 0);
    ctx.restore();
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(234, 243, 248, .2)';
    ctx.font = '600 10px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText('方向键 / 鼠标移动', -padL * 0.5, FH - 42);
    ctx.fillText('空格投弹', FW + padR * 0.5, FH - 42);
  }
  ctx.strokeStyle = 'rgba(150, 215, 245, .08)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(0, FH);
  ctx.moveTo(FW, 0); ctx.lineTo(FW, FH);
  ctx.stroke();
}

// 把多边形控制点画成平滑闭合曲线，避免小岛出现尖角
function traceIslandShape(shape, scale) {
  const n = shape.length;
  ctx.beginPath();
  let px = shape[n - 1][0] * scale;
  let py = shape[n - 1][1] * scale;
  let cx = (shape[0][0] * scale + px) / 2;
  let cy = (shape[0][1] * scale + py) / 2;
  ctx.moveTo(cx, cy);
  for (let i = 0; i < n; i++) {
    const p = shape[i];
    const q = shape[(i + 1) % n];
    px = p[0] * scale;
    py = p[1] * scale;
    cx = (p[0] + q[0]) / 2 * scale;
    cy = (p[1] + q[1]) / 2 * scale;
    ctx.quadraticCurveTo(px, py, cx, cy);
  }
  ctx.closePath();
}

function drawIsland(is) {
  const { shape, size, y } = is;
  const x = is.nx * FW;
  ctx.save();
  ctx.translate(x, y);

  // 浅滩
  ctx.fillStyle = 'rgba(110, 215, 215, .05)';
  ctx.beginPath();
  ctx.ellipse(0, 0, size * 1.24, size * 0.92, 0, 0, Math.PI * 2);
  ctx.fill();

  // 沙岸
  traceIslandShape(shape, size);
  ctx.fillStyle = is.tone > 0.5 ? '#9a8d6b' : '#a59672';
  ctx.fill();

  // 植被环
  traceIslandShape(shape, size * 0.78);
  ctx.fillStyle = is.tone > 0.5 ? '#2a5a44' : '#32664b';
  ctx.fill();

  // 潟湖
  ctx.fillStyle = 'rgba(58, 154, 158, .62)';
  ctx.beginPath();
  ctx.ellipse(0, 0, size * 0.36, size * 0.23, 0.2, 0, Math.PI * 2);
  ctx.fill();

  // 岸线高光
  ctx.strokeStyle = 'rgba(236, 240, 214, .2)';
  ctx.lineWidth = 1;
  traceIslandShape(shape, size);
  ctx.stroke();
  ctx.restore();
}

// ---------- 音效 ----------
const audio = { ctx: null, master: null, muted: false, lastShoot: 0, lastHit: 0, lastExplode: 0 };

function initAudio() {
  if (audio.ctx) {
    if (audio.ctx.state === 'suspended') audio.ctx.resume();
    return;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  audio.ctx = new AC();
  audio.master = audio.ctx.createGain();
  audio.master.gain.value = audio.muted ? 0 : 0.55;
  audio.master.connect(audio.ctx.destination);
  try { audio.muted = localStorage.getItem('strikers.muted') === '1'; } catch { /* 隐私模式忽略 */ }
  audio.master.gain.value = audio.muted ? 0 : 0.55;
  $('soundBtn').classList.toggle('muted', audio.muted);
  $('soundBtn').setAttribute('aria-pressed', String(audio.muted));
}

function toggleSound() {
  initAudio();
  if (!audio.ctx) return;
  audio.muted = !audio.muted;
  audio.master.gain.value = audio.muted ? 0 : 0.55;
  $('soundBtn').classList.toggle('muted', audio.muted);
  $('soundBtn').setAttribute('aria-pressed', String(audio.muted));
  try { localStorage.setItem('strikers.muted', audio.muted ? '1' : '0'); } catch { /* 隐私模式忽略 */ }
}

function tone(freq, dur, type, gain, slide) {
  if (!audio.ctx || audio.muted) return;
  const t0 = audio.ctx.currentTime;
  const osc = audio.ctx.createOscillator();
  const g = audio.ctx.createGain();
  osc.type = type || 'sine';
  osc.frequency.setValueAtTime(freq, t0);
  if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
  g.gain.setValueAtTime(gain, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g);
  g.connect(audio.master);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

function noiseBurst(dur, gain, freq) {
  if (!audio.ctx || audio.muted) return;
  const t0 = audio.ctx.currentTime;
  const len = Math.max(1, Math.floor(audio.ctx.sampleRate * dur));
  const buffer = audio.ctx.createBuffer(1, len, audio.ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = audio.ctx.createBufferSource();
  src.buffer = buffer;
  const filter = audio.ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = freq || 900;
  const g = audio.ctx.createGain();
  g.gain.setValueAtTime(gain, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(filter);
  filter.connect(g);
  g.connect(audio.master);
  src.start(t0);
}

function sfxShoot() {
  const now = performance.now();
  if (now - audio.lastShoot < 78) return;
  audio.lastShoot = now;
  tone(1250, 0.045, 'triangle', 0.016, -520);
}
function sfxHit() {
  const now = performance.now();
  if (now - audio.lastHit < 55) return;
  audio.lastHit = now;
  tone(300, 0.05, 'square', 0.012, -100);
}
function sfxExplode(big) {
  const now = performance.now();
  if (now - audio.lastExplode < 60) return;
  audio.lastExplode = now;
  noiseBurst(big ? 0.55 : 0.26, big ? 0.22 : 0.1, big ? 500 : 1100);
  tone(big ? 90 : 150, big ? 0.42 : 0.2, 'sine', big ? 0.16 : 0.07, -50);
}
function sfxPickup() {
  tone(880, 0.08, 'sine', 0.05, 220);
  setTimeout(() => tone(1320, 0.1, 'sine', 0.045), 55);
}
function sfxBomb() {
  noiseBurst(0.8, 0.24, 380);
  tone(70, 0.7, 'sine', 0.2, -30);
}
function sfxWarn() {
  tone(660, 0.16, 'square', 0.05);
  setTimeout(() => tone(660, 0.16, 'square', 0.05), 220);
}
function sfxDeath() {
  tone(360, 0.5, 'sawtooth', 0.09, -280);
  noiseBurst(0.7, 0.18, 600);
}

// ---------- 输入 ----------
const input = { keys: new Set(), drag: null, mouseActive: false };
const MOVE_KEYS = new Set(['arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'a', 'd', 'w', 's']);

window.addEventListener('keydown', e => {
  const key = e.key.toLowerCase();
  if (MOVE_KEYS.has(key) || key === ' ') e.preventDefault();
  input.keys.add(key);
  if (key === ' ' || key === 'x') {
    if (!e.repeat) dropBomb();
  }
  if (key === 'enter' && !e.repeat) {
    if (state.mode === 'idle' || state.mode === 'done') { initAudio(); requestSortie(); }
  }
  if (key === 'p' && (state.mode === 'playing' || state.mode === 'countdown')) togglePause();
});
window.addEventListener('keyup', e => input.keys.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => input.keys.clear());

function pointerLogical(e) {
  return {
    x: clamp((e.clientX - fieldX) / fieldScale, 0, FW),
    y: clamp(e.clientY / fieldScale, 0, FH),
  };
}

canvas.addEventListener('pointerdown', e => {
  initAudio();
  if (state.paused) { togglePause(); return; }
  if (state.mode !== 'playing') return;
  if (e.pointerType === 'mouse') {
    input.mouseActive = true;
    const p = pointerLogical(e);
    player.targetX = p.x;
    player.targetY = p.y;
    player.targetActive = true;
  } else {
    input.drag = {
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      px: player.x,
      py: player.y,
    };
    player.targetActive = false;
  }
  try { canvas.setPointerCapture(e.pointerId); } catch { /* 忽略 */ }
});

canvas.addEventListener('pointermove', e => {
  if (state.mode !== 'playing') return;
  if (input.drag && input.drag.id === e.pointerId) {
    const dx = (e.clientX - input.drag.startX) / fieldScale;
    const dy = (e.clientY - input.drag.startY) / fieldScale;
    player.x = clamp(input.drag.px + dx * 1.18, 26, FW - 26);
    player.y = clamp(input.drag.py + dy * 1.18, 110, FH - 40);
    return;
  }
  if (e.pointerType === 'mouse') {
    input.mouseActive = true;
    const p = pointerLogical(e);
    player.targetX = p.x;
    player.targetY = p.y;
    player.targetActive = true;
  }
});

function endDrag(e) {
  if (input.drag && input.drag.id === e.pointerId) input.drag = null;
}
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('pointerleave', e => {
  if (e.pointerType === 'mouse') input.mouseActive = false;
});

// ---------- 玩家 ----------
function addPlayerBullet(x, y, angle, dmg) {
  bullets.push({
    x, y,
    vx: Math.sin(angle) * 760,
    vy: -Math.cos(angle) * 760,
    dmg,
    life: 0.95,
    r: 3,
  });
}

function firePlayer() {
  const p = state.power;
  const y = player.y - 24;
  if (p <= 1) {
    addPlayerBullet(player.x - 7, y, 0, 14);
    addPlayerBullet(player.x + 7, y, 0, 14);
  } else if (p === 2) {
    addPlayerBullet(player.x - 9, y, 0, 15);
    addPlayerBullet(player.x, y - 3, 0, 15);
    addPlayerBullet(player.x + 9, y, 0, 15);
  } else if (p === 3) {
    addPlayerBullet(player.x - 8, y, 0, 15);
    addPlayerBullet(player.x + 8, y, 0, 15);
    addPlayerBullet(player.x - 13, y + 3, -0.055, 12);
    addPlayerBullet(player.x + 13, y + 3, 0.055, 12);
  } else {
    addPlayerBullet(player.x - 6, y, 0, 17);
    addPlayerBullet(player.x + 6, y, 0, 17);
    addPlayerBullet(player.x - 14, y + 2, -0.08, 13);
    addPlayerBullet(player.x + 14, y + 2, 0.08, 13);
    addPlayerBullet(player.x - 19, y + 6, -0.16, 11);
    addPlayerBullet(player.x + 19, y + 6, 0.16, 11);
  }
  sfxShoot();
}

function updatePlayer(dt) {
  if (!player.alive) return;
  player.invuln = Math.max(0, player.invuln - dt);
  player.engine += dt;

  let mx = 0, my = 0;
  if (input.keys.has('arrowleft') || input.keys.has('a')) mx -= 1;
  if (input.keys.has('arrowright') || input.keys.has('d')) mx += 1;
  if (input.keys.has('arrowup') || input.keys.has('w')) my -= 1;
  if (input.keys.has('arrowdown') || input.keys.has('s')) my += 1;
  if (mx || my) {
    player.targetActive = false;
    input.mouseActive = false;
    const slow = input.keys.has('shift') ? 0.48 : 1;
    const speed = 335 * slow;
    const norm = Math.hypot(mx, my) || 1;
    player.x = clamp(player.x + (mx / norm) * speed * dt, 26, FW - 26);
    player.y = clamp(player.y + (my / norm) * speed * dt, 110, FH - 40);
  } else if (input.mouseActive && player.targetActive) {
    const k = Math.min(1, dt * 17);
    player.x = clamp(lerp(player.x, player.targetX, k), 26, FW - 26);
    player.y = clamp(lerp(player.y, player.targetY, k), 110, FH - 40);
  }

  const bankTarget = clamp((player.x - FW / 2) / (FW / 2), -1, 1) * 0.32;
  player.bank = lerp(player.bank, bankTarget, Math.min(1, dt * 6));

  player.fireCd -= dt;
  if (player.fireCd <= 0) {
    player.fireCd = 0.105;
    firePlayer();
  }

  // 尾流
  if (Math.random() < dt * 30) {
    particles.push({
      x: player.x + rand(-3, 3), y: player.y + 18,
      vx: rand(-10, 10), vy: rand(30, 70),
      life: 0.4, maxLife: 0.4, size: rand(1.4, 3), color: 'rgba(170, 220, 245,',
    });
  }
}

function playerHit() {
  if (state.mode !== 'playing' || !player.alive || player.invuln > 0 || state.god) return;
  state.lives -= 1;
  state.power = Math.max(1, state.power - 1);
  state.shake = Math.max(state.shake, 15);
  state.flash = Math.max(state.flash, 0.3);
  explode(player.x, player.y, 1.4, true);
  clearEnemyBullets();
  sfxDeath();
  player.alive = false;
  updateBombButton();

  if (state.lives <= 0) {
    state.mode = 'over';
    state.pending = 1.9;
  } else {
    player.respawn = 1.25;
  }
}

function respawnPlayer() {
  player.x = FW / 2;
  player.y = FH - 110;
  player.targetX = player.x;
  player.targetY = player.y;
  player.targetActive = false;
  player.alive = true;
  player.invuln = 2.6;
  player.fireCd = 0.2;
  state.flash = 0.18;
}

// ---------- 敌机 ----------
function spawnScout(x, y, opts = {}) {
  enemies.push({
    kind: 'scout', x, y, baseX: x,
    hp: 36, maxHp: 36, r: 15, score: 100,
    t: 0, vx: opts.vx || 0, vy: opts.vy || 148, ax: opts.ax || 0,
    sine: opts.amp ? { amp: opts.amp, freq: opts.freq || 2.1 } : null,
    phase: Math.random() * Math.PI * 2,
    fireCd: 0.9 + Math.random() * 1.2, fireEvery: 2.2,
    flash: 0, dead: false, tone: Math.random(),
  });
}

function spawnDive(x, y, opts = {}) {
  enemies.push({
    kind: 'dive', x, y,
    hp: 70, maxHp: 70, r: 17, score: 200,
    t: 0, vx: opts.vx || 0, vy: opts.vy || 135, ax: opts.ax || 0,
    sine: null,
    phase: Math.random() * Math.PI * 2,
    fireCd: 1.2 + Math.random(), fireEvery: 2.6,
    flash: 0, dead: false, tone: Math.random(),
  });
}

function spawnHeavy(x, y) {
  enemies.push({
    kind: 'heavy', x, y, baseX: x,
    hp: 420, maxHp: 420, r: 35, score: 800,
    t: 0, vx: 0, vy: 62, ax: 0,
    sine: { amp: 34, freq: 0.9 },
    phase: Math.random() * Math.PI * 2,
    fireCd: 2.2, fireEvery: 1.9,
    flash: 0, dead: false, tone: 0,
  });
}

function spawnTransport(x, y) {
  enemies.push({
    kind: 'transport', x, y,
    hp: 520, maxHp: 520, r: 32, score: 600,
    t: 0, vx: 78, vy: 0, ax: 0,
    sine: { amp: 12, freq: 0.8 },
    phase: 0,
    fireCd: 0, fireEvery: 0,
    medalCd: 1.1,
    flash: 0, dead: false, tone: 0,
  });
}

function updateEnemies(dt) {
  for (const e of enemies) {
    if (e.kind === 'boss') { updateBoss(e, dt); continue; }
    e.t += dt;
    e.flash = Math.max(0, e.flash - dt * 4.5);

    if (e.sine) {
      e.x = e.baseX + Math.sin(e.t * e.sine.freq + e.phase) * e.sine.amp;
      e.y += e.vy * dt;
    } else {
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      e.vx += e.ax * dt;
    }

    if (e.kind === 'transport') {
      e.medalCd -= dt;
      if (e.medalCd <= 0 && e.x > 30 && e.x < FW - 30) {
        e.medalCd = 1.35;
        spawnItem(e.x, e.y + 18, 'medal');
      }
    }

    if (e.fireEvery && player.alive && e.y > 40 && e.y < FH * 0.72 && e.x > -20 && e.x < FW + 20) {
      e.fireCd -= dt;
      if (e.fireCd <= 0) {
        e.fireCd = e.fireEvery;
        fireEnemy(e);
      }
    }

    const out = e.kind === 'transport'
      ? e.x > FW + 90 || e.x < -110
      : e.y > FH + 110 || e.x < -120 || e.x > FW + 120;
    if (out && e.t > 1.2) e.dead = true;
  }
  enemies = enemies.filter(e => !e.dead);
}

function fireEnemy(e) {
  if (ebullets.length > 250) return;
  const aimed = Math.atan2(player.y - e.y, player.x - e.x);
  if (e.kind === 'scout') {
    for (let i = -1; i <= 1; i++) enemyBullet(e.x, e.y + 14, aimed + i * 0.13, 152, '#ff7a55');
  } else if (e.kind === 'dive') {
    for (let i = -1; i <= 1; i++) enemyBullet(e.x, e.y + 12, aimed + i * 0.19, 148, '#ff8a5f');
  } else if (e.kind === 'heavy') {
    for (let i = -2; i <= 2; i++) enemyBullet(e.x, e.y + 20, aimed + i * 0.16, 138, '#ff6f4a');
  }
}

function enemyBullet(x, y, angle, speed, color) {
  ebullets.push({
    x, y,
    vx: Math.sin(angle) * speed,
    vy: Math.cos(angle) * speed,
    r: 4.8,
    color,
    life: 8,
  });
}

// ---------- 波次脚本 ----------
function queue(delay, fn) {
  state.spawnQueue.push({ at: state.time + delay, fn });
}

function vFormation(cx, dir) {
  for (let i = 0; i < 5; i++) {
    const off = i - 2;
    queue(Math.abs(off) * 0.16, () => {
      spawnScout(cx + off * 34, -38 - Math.abs(off) * 26, {
        vx: dir * 22, vy: 142, amp: 18, freq: 2.2,
      });
    });
  }
}

function diveTrio(sx, dir) {
  for (let i = 0; i < 3; i++) {
    queue(i * 0.34, () => {
      spawnDive(sx, -30 - i * 16, { vx: dir * 118, vy: 128, ax: -dir * 10 });
    });
  }
}

function columns() {
  for (let i = 0; i < 4; i++) {
    queue(i * 0.3, () => spawnScout(110, -30 - i * 30, { vy: 155, amp: 26, freq: 1.7 }));
    queue(0.15 + i * 0.3, () => spawnScout(370, -30 - i * 30, { vy: 155, amp: 26, freq: 1.7 }));
  }
}

function heavyEscort(x) {
  queue(0, () => spawnHeavy(x, -70));
  queue(0.4, () => spawnScout(x - 64, -56, { vy: 150, amp: 14, freq: 2.4 }));
  queue(0.55, () => spawnScout(x + 64, -56, { vy: 150, amp: 14, freq: 2.4 }));
}

function arcSweep() {
  for (let i = 0; i < 7; i++) {
    queue(i * 0.12, () => {
      spawnScout(70 + i * 57, -40 - Math.abs(i - 3) * 12, {
        vy: 128, amp: 30, freq: 1.45 + i * 0.04,
      });
    });
  }
}

function diveLine() {
  for (let i = 0; i < 6; i++) {
    const fromLeft = i % 2 === 0;
    queue(i * 0.24, () => {
      spawnDive(fromLeft ? -55 : FW + 55, -30 - i * 12, {
        vx: fromLeft ? 128 : -128, vy: 138, ax: 0,
      });
    });
  }
}

function transportRun() {
  queue(0, () => spawnTransport(-72, 168));
}

function sineSwarm() {
  for (let i = 0; i < 8; i++) {
    queue(i * 0.17, () => {
      spawnScout(90 + i * 43, -36, {
        vy: 118, amp: 44, freq: 1.5 + (i % 3) * 0.22,
      });
    });
  }
}

function finalSwarm() {
  for (let i = 0; i < 5; i++) {
    queue(i * 0.13, () => spawnScout(80 + i * 80, -36, { vy: 175, amp: 16, freq: 2.6 }));
    queue(0.45 + i * 0.13, () => spawnScout(440 - i * 80, -80, { vy: 172, amp: 16, freq: 2.4 }));
  }
}

function patrolPair(dir) {
  for (let i = 0; i < 2; i++) {
    queue(i * 0.28, () => {
      spawnScout(dir > 0 ? -24 : FW + 24, 70 + i * 46, {
        vx: dir * 112, vy: 66,
      });
    });
  }
}

const WAVES = [
  { at: 1.0, run: () => vFormation(150, 1) },
  { at: 4.6, run: () => patrolPair(1) },
  { at: 7.4, run: () => vFormation(FW - 150, -1) },
  { at: 10.8, run: () => patrolPair(-1) },
  { at: 13.8, run: () => diveTrio(-45, 1) },
  { at: 16.8, run: () => patrolPair(1) },
  { at: 19.6, run: () => diveTrio(FW + 45, -1) },
  { at: 22.8, run: () => patrolPair(-1) },
  { at: 25.4, run: columns },
  { at: 33.2, run: () => heavyEscort(FW / 2) },
  { at: 41.4, run: arcSweep },
  { at: 49.4, run: diveLine },
  { at: 56.6, run: transportRun },
  { at: 64.6, run: () => { heavyEscort(140); heavyEscort(340); } },
  { at: 73.4, run: sineSwarm },
  { at: 81.2, run: diveLine },
  { at: 88.4, run: finalSwarm },
];
const BOSS_AT = 96;
state.bossSpawned = false;
state.warnTime = -99;

function updateWaves() {
  while (state.waveIndex < WAVES.length && state.time >= WAVES[state.waveIndex].at) {
    WAVES[state.waveIndex].run();
    state.waveIndex += 1;
  }
  if (!state.bossWarned && state.time >= BOSS_AT - 3.4) {
    state.bossWarned = true;
    state.warnTime = state.time;
    sfxWarn();
  }
  if (!state.bossSpawned && state.time >= BOSS_AT) {
    state.bossSpawned = true;
    spawnBoss();
  }
  for (let i = state.spawnQueue.length - 1; i >= 0; i--) {
    if (state.time >= state.spawnQueue[i].at) {
      const task = state.spawnQueue[i];
      state.spawnQueue.splice(i, 1);
      task.fn();
    }
  }
}

// ---------- 首领：四发重爆 ----------
function spawnBoss() {
  boss = {
    kind: 'boss', x: FW / 2, y: -170,
    hp: 8200, maxHp: 8200, r: 88, score: 10000,
    t: 0, entering: true, fireCd: 1.8, ringCd: 3.2,
    flash: 0, dead: false, phase: 1, escort: 0,
    turretTurn: 0,
  };
  enemies.push(boss);
  state.shake = Math.max(state.shake, 5);
}

function updateBoss(b, dt) {
  if (b.dead) return;
  b.t += dt;
  b.flash = Math.max(0, b.flash - dt * 3.2);

  if (b.entering) {
    b.y += 105 * dt;
    if (b.y >= 260) {
      b.y = 260;
      b.entering = false;
      b.t = 0;
    }
    return;
  }

  b.x = FW / 2 + Math.sin(b.t * 0.5) * 128;
  b.y = 260 + Math.sin(b.t * 1.15) * 10;

  if (b.t > 0.9) {
    b.fireCd -= dt;
    if (b.fireCd <= 0) {
      b.fireCd = b.phase === 2 ? 0.78 : 1.12;
      bossTurretFire(b);
    }
    b.ringCd -= dt;
    if (b.ringCd <= 0) {
      b.ringCd = b.phase === 2 ? 2.5 : 3.5;
      bossRing(b);
    }
  }

  const frac = b.hp / b.maxHp;
  if (frac < 0.66 && b.escort < 1) {
    b.escort = 1;
    bossEscorts();
  }
  if (frac < 0.33 && b.escort < 2) {
    b.escort = 2;
    b.phase = 2;
    bossEscorts();
    sfxWarn();
    state.shake = Math.max(state.shake, 8);
  }

  // 受损冒烟
  if (frac < 0.55 && Math.random() < dt * 16) {
    particles.push({
      x: b.x + rand(-80, 80), y: b.y + rand(-20, 30),
      vx: rand(-14, 14), vy: rand(-10, 24),
      life: rand(0.6, 1.3), maxLife: 1.3, size: rand(3, 7),
      color: 'rgba(38, 36, 34,', smoke: true,
    });
  }
}

function bossTurretFire(b) {
  if (ebullets.length > 260) return;
  b.turretTurn += 1;
  const fromLeft = b.turretTurn % 2 === 0;
  const tx = b.x + (fromLeft ? -70 : 70);
  const ty = b.y + 8;
  const aimed = Math.atan2(player.y - ty, player.x - tx);
  const count = b.phase === 2 ? 7 : 5;
  for (let i = 0; i < count; i++) {
    enemyBullet(tx, ty, aimed + (i - (count - 1) / 2) * 0.13, 150, '#ff8a5c');
  }
}

function bossRing(b) {
  if (ebullets.length > 240) return;
  const n = b.phase === 2 ? 22 : 16;
  const off = b.t * 0.65;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + off;
    ebullets.push({
      x: b.x, y: b.y + 10,
      vx: Math.cos(a) * 108,
      vy: Math.sin(a) * 108 + 28,
      r: 4.6,
      color: '#ffb066',
      life: 9,
    });
  }
}

function bossEscorts() {
  spawnScout(Math.max(50, boss.x - 120), -30, { vy: 165, amp: 12, freq: 2.4 });
  spawnScout(Math.min(FW - 50, boss.x + 120), -30, { vy: 165, amp: 12, freq: 2.4 });
  queue(0.25, () => spawnDive(-40, 40, { vx: 130, vy: 120 }));
  queue(0.4, () => spawnDive(FW + 40, 40, { vx: -130, vy: 120 }));
}

// ---------- 伤害与击坠 ----------
function damageEnemy(e, dmg) {
  if (!e || e.dead) return;
  e.hp -= dmg;
  e.flash = 1;
  if (e.hp <= 0) {
    if (e.kind === 'boss') bossDefeated(e);
    else killEnemy(e);
  }
}

function killEnemy(e) {
  e.dead = true;
  state.score += e.score;
  state.kills += 1;
  const big = e.kind === 'heavy' || e.kind === 'transport';
  explode(e.x, e.y, big ? 1.6 : 0.85, false);
  sfxExplode(big);
  addFloater(e.x, e.y, `+${e.score}`);

  if (e.kind === 'heavy') {
    spawnItem(e.x, e.y, state.power < 4 ? 'power' : 'bomb');
    if (state.kills % 3 === 0) spawnItem(e.x + 20, e.y + 10, 'medal');
  } else if (e.kind === 'transport') {
    for (let i = -1; i <= 1; i++) spawnItem(e.x + i * 24, e.y + 8, 'medal');
  } else if (Math.random() < (e.kind === 'dive' ? 0.22 : 0.12)) {
    spawnItem(e.x, e.y, 'medal');
  }
}

function bossDefeated(b) {
  if (b.dead) return;
  b.dead = true;
  b.hp = 0;
  state.score += b.score;
  state.kills += 1;
  state.bossCleared = true;
  state.shake = 28;
  state.flash = 0.55;
  state.bombFx = 1.2;
  sfxExplode(true);
  const sortie = state.sortieId;
  for (let i = 0; i < 14; i++) {
    const ox = rand(-96, 96), oy = rand(-42, 42);
    setTimeout(() => {
      // 新一局开始后不再播放上一局首领的余爆
      if (state.sortieId !== sortie) return;
      if (state.mode === 'clear' || state.mode === 'playing') explode(b.x + ox, b.y + oy, rand(0.8, 1.7), false);
    }, i * 110);
  }
  rings.push({ x: b.x, y: b.y, r: 20, max: 430, life: 1.2, maxLife: 1.2, color: '255, 214, 130' });
  clearEnemyBullets();
  // 残余敌机一并清场，避免结算演出里停在半空
  for (const e of enemies) {
    if (!e.dead && e.kind !== 'boss') {
      e.dead = true;
      explode(e.x, e.y, 0.7, false);
    }
  }
  boss = null;
  state.mode = 'clear';
  state.pending = 3.0;
  updateBombButton();
}

// ---------- 道具 ----------
function spawnItem(x, y, kind) {
  items.push({
    x, y, kind,
    vx: rand(-18, 18), vy: -36, t: 0, dead: false,
  });
}

function updateItems(dt) {
  for (const it of items) {
    it.t += dt;
    it.vy = Math.min(92, it.vy + 170 * dt);
    it.x += it.vx * dt;
    it.y += it.vy * dt;
    it.vx *= Math.max(0, 1 - dt * 1.8);
    if (player.alive && state.mode === 'playing') {
      const d = Math.hypot(player.x - it.x, player.y - it.y);
      if (d < 118) {
        const k = (1 - d / 118) * 7.5;
        it.x += (player.x - it.x) * k * dt;
        it.y += (player.y - it.y) * k * dt;
      }
      if (d < 19) collectItem(it);
    }
    if (it.y > FH + 34 || it.x < -40 || it.x > FW + 40) it.dead = true;
  }
  items = items.filter(it => !it.dead);
}

function collectItem(it) {
  it.dead = true;
  sfxPickup();
  if (it.kind === 'medal') {
    state.score += 250;
    addFloater(it.x, it.y, '+250');
  } else if (it.kind === 'power') {
    if (state.power < 4) {
      state.power += 1;
      addFloater(it.x, it.y, `火力 P${state.power}`, '#ffd27d');
    } else {
      state.score += 300;
      addFloater(it.x, it.y, '+300');
    }
  } else if (it.kind === 'bomb') {
    if (state.bombs < 3) {
      state.bombs += 1;
      addFloater(it.x, it.y, '炸弹 +1', '#9fdcff');
      updateBombButton();
    } else {
      state.score += 300;
      addFloater(it.x, it.y, '+300');
    }
  }
}

// ---------- 炸弹 ----------
function dropBomb() {
  if (state.mode !== 'playing' || !player.alive || state.bombs <= 0 || state.paused) return;
  state.bombs -= 1;
  state.bombFx = 1.15;
  state.shake = 22;
  state.flash = 0.4;
  sfxBomb();
  clearEnemyBullets();
  rings.push({
    x: player.x, y: player.y, r: 24,
    max: Math.max(FW, FH) * 0.95,
    life: 0.95, maxLife: 0.95, color: '255, 240, 190',
  });
  for (const e of enemies) {
    if (e.dead) continue;
    if (e.kind === 'boss') damageEnemy(e, 1500);
    else damageEnemy(e, 9999);
  }
  updateBombButton();
}

function clearEnemyBullets() {
  for (const b of ebullets) {
    if (Math.random() < 0.3) sparks(b.x, b.y, 2, '#ffd7a0');
  }
  ebullets.length = 0;
}

// ---------- 粒子与浮字 ----------
function explode(x, y, scale, isPlayer) {
  const count = Math.round(20 * scale);
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = rand(40, 210) * scale;
    particles.push({
      x, y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp - 20,
      life: rand(0.28, 0.72),
      maxLife: 0.72,
      size: rand(1.6, 5.2) * scale,
      color: Math.random() < 0.5 ? '255, 196, 92,' : '255, 108, 56,',
    });
  }
  for (let i = 0; i < Math.round(8 * scale); i++) {
    particles.push({
      x: x + rand(-12, 12), y: y + rand(-12, 12),
      vx: rand(-30, 30), vy: rand(-55, 5),
      life: rand(0.5, 1.1), maxLife: 1.1,
      size: rand(4, 11) * scale,
      color: '36, 38, 40,',
      smoke: true,
    });
  }
  rings.push({
    x, y, r: 6 * scale, max: 70 * scale,
    life: 0.42, maxLife: 0.42,
    color: isPlayer ? '255, 120, 90' : '255, 206, 130',
  });
}

function sparks(x, y, n, color) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    particles.push({
      x, y,
      vx: Math.cos(a) * rand(30, 110),
      vy: Math.sin(a) * rand(30, 110),
      life: rand(0.14, 0.34), maxLife: 0.34,
      size: rand(1, 2.6),
      color: color === '#ffe8a8' ? '255, 232, 168,' : '255, 215, 160,',
    });
  }
}

function addFloater(x, y, text, color) {
  floaters.push({ x, y, text, color: color || '#ffe6b0', life: 0.9, maxLife: 0.9 });
}

function updateFx(dt) {
  for (const p of particles) {
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= (1 - dt * 1.4);
    p.vy = p.vy * (1 - dt * 1.4) + (p.smoke ? -8 : 90) * dt;
  }
  particles = particles.filter(p => p.life > 0);

  for (const r of rings) {
    r.life -= dt;
    r.r = lerp(r.r, r.max, Math.min(1, dt * 7));
  }
  rings = rings.filter(r => r.life > 0);

  for (const f of floaters) {
    f.life -= dt;
    f.y -= 34 * dt;
  }
  floaters = floaters.filter(f => f.life > 0);

  state.shake = Math.max(0, state.shake - dt * 42);
  state.flash = Math.max(0, state.flash - dt * 2.4);
  state.bombFx = Math.max(0, state.bombFx - dt);
}

// ---------- 碰撞 ----------
function bulletHitsEnemy(b, e) {
  // 首领翼展很宽，机翼范围内也要判定命中
  if (e.kind === 'boss' && Math.abs(b.x - e.x) < 112 && Math.abs(b.y - e.y) < 38) return true;
  const rr = e.r + b.r;
  return dist2(b.x, b.y, e.x, e.y) < rr * rr;
}

function checkCollisions() {
  // 玩家子弹 → 敌机
  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i];
    for (const e of enemies) {
      if (e.dead) continue;
      if (bulletHitsEnemy(b, e)) {
        damageEnemy(e, b.dmg);
        sparks(b.x, b.y, 3, '#ffe8a8');
        sfxHit();
        bullets.splice(i, 1);
        break;
      }
    }
  }

  if (!player.alive || state.mode !== 'playing' || state.paused) return;

  // 敌弹 → 玩家（小判定点）
  for (let i = ebullets.length - 1; i >= 0; i--) {
    const b = ebullets[i];
    const rr = b.r + 5;
    if (dist2(player.x, player.y, b.x, b.y) < rr * rr) {
      ebullets.splice(i, 1);
      playerHit();
      if (!player.alive) return;
    }
  }

  // 撞机
  for (const e of enemies) {
    if (e.dead) continue;
    const rr = e.r * 0.78 + 8;
    if (dist2(player.x, player.y, e.x, e.y) < rr * rr) {
      playerHit();
      return;
    }
  }
}

// ---------- 子弹推进 ----------
function updateBullets(dt) {
  for (const b of bullets) {
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.life -= dt;
  }
  bullets = bullets.filter(b => b.life > 0 && b.y > -30 && b.x > -30 && b.x < FW + 30);
}

function updateEnemyBullets(dt) {
  for (const b of ebullets) {
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.life -= dt;
  }
  ebullets = ebullets.filter(b => b.life > 0 && b.y > -40 && b.y < FH + 50 && b.x > -50 && b.x < FW + 50);
}

// ---------- 暂停 ----------
function togglePause() {
  if (state.mode !== 'playing' && state.mode !== 'countdown') return;
  state.paused = !state.paused;
  updateBombButton();
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden && state.mode === 'playing' && !state.paused) togglePause();
});

// ---------- 主更新 ----------
function update(dt) {
  updateBackground(dt);
  updateFx(dt);

  if (state.mode === 'idle' || state.mode === 'done') return;
  if (state.paused) return;

  if (state.mode === 'countdown') {
    state.countdown -= dt;
    if (state.countdown <= 0) {
      state.countdown = 0;
      state.mode = 'playing';
      player.fireCd = 0.15;
      updateBombButton();
    }
    return;
  }

  if (state.mode === 'playing') {
    state.time += dt;
    updatePlayer(dt);
    updateWaves();
    updateEnemies(dt);
    updateBullets(dt);
    updateEnemyBullets(dt);
    updateItems(dt);
    checkCollisions();

    if (!player.alive && state.mode === 'playing') {
      player.respawn -= dt;
      if (player.respawn <= 0) respawnPlayer();
    }
    return;
  }

  if (state.mode === 'clear' || state.mode === 'over') {
    state.pending -= dt;
    updateBullets(dt);
    updateEnemyBullets(dt);
    updateItems(dt);
    if (state.pending <= 0) finishSortie();
  }
}

// ---------- 绘制：玩家 ----------
function drawPlayerPlane() {
  const blink = player.invuln > 0 && Math.floor(state.time * 16) % 2 === 0;
  ctx.save();
  ctx.translate(player.x, player.y);
  ctx.rotate(player.bank * 0.26);
  if (blink) ctx.globalAlpha = 0.42;

  // 双尾撑尾焰
  const flame = 0.7 + Math.sin(state.time * 40) * 0.3;
  for (const sx of [-13, 13]) {
    ctx.fillStyle = `rgba(255, 176, 74, ${0.18 + flame * 0.22})`;
    ctx.beginPath();
    ctx.moveTo(sx - 3, 19);
    ctx.lineTo(sx + 3, 19);
    ctx.lineTo(sx, 30 + flame * 6);
    ctx.closePath();
    ctx.fill();
  }

  // 主翼
  ctx.fillStyle = '#7d99ac';
  ctx.beginPath();
  ctx.moveTo(0, -8);
  ctx.lineTo(-14, -2);
  ctx.lineTo(-35, 3);
  ctx.lineTo(-35, 8);
  ctx.lineTo(-8, 6);
  ctx.lineTo(8, 6);
  ctx.lineTo(35, 8);
  ctx.lineTo(35, 3);
  ctx.lineTo(14, -2);
  ctx.closePath();
  ctx.fill();
  // 翼尖识别带
  ctx.fillStyle = '#ffce6e';
  ctx.fillRect(-35, 3.4, 7, 4.4);
  ctx.fillRect(28, 3.4, 7, 4.4);

  // 双尾撑
  ctx.fillStyle = '#9db8c9';
  for (const sx of [-13, 13]) {
    ctx.beginPath();
    ctx.moveTo(sx - 3.2, -17);
    ctx.lineTo(sx + 3.2, -17);
    ctx.lineTo(sx + 3.8, 20);
    ctx.lineTo(sx - 3.8, 20);
    ctx.closePath();
    ctx.fill();
  }

  // 平尾
  ctx.fillStyle = '#8aa6b8';
  ctx.beginPath();
  ctx.moveTo(-20, 18);
  ctx.lineTo(20, 18);
  ctx.lineTo(17, 24);
  ctx.lineTo(-17, 24);
  ctx.closePath();
  ctx.fill();

  // 中央机身
  ctx.fillStyle = '#c8dbe8';
  ctx.beginPath();
  ctx.moveTo(0, -27);
  ctx.quadraticCurveTo(6, -20, 6, -6);
  ctx.lineTo(5, 16);
  ctx.lineTo(-5, 16);
  ctx.lineTo(-6, -6);
  ctx.quadraticCurveTo(-6, -20, 0, -27);
  ctx.closePath();
  ctx.fill();
  // 机头黄鼻
  ctx.fillStyle = '#ffc95e';
  ctx.beginPath();
  ctx.moveTo(0, -27);
  ctx.lineTo(4.2, -19);
  ctx.lineTo(-4.2, -19);
  ctx.closePath();
  ctx.fill();

  // 座舱
  ctx.fillStyle = '#173d59';
  ctx.beginPath();
  ctx.ellipse(0, -8, 3.4, 7, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(159, 220, 255, .55)';
  ctx.beginPath();
  ctx.ellipse(-1.2, -10, 1.3, 2.8, 0.2, 0, Math.PI * 2);
  ctx.fill();

  // 机翼圆环徽记
  ctx.strokeStyle = 'rgba(234, 243, 248, .75)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(-23, 4.5, 3.2, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(23, 4.5, 3.2, 0, Math.PI * 2);
  ctx.stroke();

  // 双螺旋桨盘
  ctx.strokeStyle = 'rgba(220, 244, 255, .5)';
  ctx.lineWidth = 1;
  for (const sx of [-13, 13]) {
    ctx.beginPath();
    ctx.ellipse(sx, -18, 11, 2.2, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

// ---------- 绘制：敌机 ----------
function drawEnemy(e) {
  if (e.dead) return;
  ctx.save();
  ctx.translate(e.x, e.y);
  const bank = clamp((e.vx || 0) / 220, -1, 1) * 0.35;
  ctx.rotate(bank);

  if (e.kind === 'scout') drawScoutShape(e);
  else if (e.kind === 'dive') drawDiveShape(e);
  else if (e.kind === 'heavy') drawHeavyShape(e);
  else if (e.kind === 'transport') drawTransportShape(e);
  else if (e.kind === 'boss') drawBossShape(e);

  // 首领持续挨弹时不叠白色闪光，避免整只变白
  if (e.flash > 0.15 && e.kind !== 'boss') {
    ctx.globalAlpha = Math.min(0.55, e.flash * 0.42);
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(0, 0, e.r * 1.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

function drawScoutShape(e) {
  // 平尾
  ctx.fillStyle = '#b3a27d';
  ctx.beginPath();
  ctx.moveTo(-12, -15);
  ctx.lineTo(12, -15);
  ctx.lineTo(9, -9);
  ctx.lineTo(-9, -9);
  ctx.closePath();
  ctx.fill();
  // 机翼
  ctx.fillStyle = e.tone > 0.5 ? '#c9bb92' : '#bfae87';
  ctx.beginPath();
  ctx.moveTo(0, -11);
  ctx.lineTo(-18, -3);
  ctx.lineTo(-27, 2);
  ctx.lineTo(-27, 6);
  ctx.lineTo(-6, 4);
  ctx.lineTo(6, 4);
  ctx.lineTo(27, 6);
  ctx.lineTo(27, 2);
  ctx.lineTo(18, -3);
  ctx.closePath();
  ctx.fill();
  // 机身（机头朝下）
  ctx.fillStyle = '#a94333';
  ctx.beginPath();
  ctx.moveTo(0, 18);
  ctx.quadraticCurveTo(5, 9, 4.4, -4);
  ctx.lineTo(3, -14);
  ctx.lineTo(-3, -14);
  ctx.lineTo(-4.4, -4);
  ctx.quadraticCurveTo(-5, 9, 0, 18);
  ctx.closePath();
  ctx.fill();
  // 座舱
  ctx.fillStyle = '#2c1d12';
  ctx.beginPath();
  ctx.ellipse(0, 5, 2.6, 4.6, 0, 0, Math.PI * 2);
  ctx.fill();
  // 日之丸
  ctx.fillStyle = '#d94f43';
  ctx.beginPath();
  ctx.arc(-15, 0, 4, 0, Math.PI * 2);
  ctx.arc(15, 0, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 230, 190, .32)';
  ctx.beginPath();
  ctx.arc(-15, 0, 1.5, 0, Math.PI * 2);
  ctx.arc(15, 0, 1.5, 0, Math.PI * 2);
  ctx.fill();
  // 螺旋桨
  ctx.strokeStyle = 'rgba(240, 240, 230, .42)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.ellipse(0, 19, 9, 1.8, 0, 0, Math.PI * 2);
  ctx.stroke();
}

function drawDiveShape(e) {
  // 平尾
  ctx.fillStyle = '#9a6a4c';
  ctx.beginPath();
  ctx.moveTo(-14, -16);
  ctx.lineTo(14, -16);
  ctx.lineTo(10, -9);
  ctx.lineTo(-10, -9);
  ctx.closePath();
  ctx.fill();
  // 机翼
  ctx.fillStyle = '#b06a44';
  ctx.beginPath();
  ctx.moveTo(0, -12);
  ctx.lineTo(-21, -3);
  ctx.lineTo(-31, 3);
  ctx.lineTo(-31, 7);
  ctx.lineTo(-7, 5);
  ctx.lineTo(7, 5);
  ctx.lineTo(31, 7);
  ctx.lineTo(31, 3);
  ctx.lineTo(21, -3);
  ctx.closePath();
  ctx.fill();
  // 机身（机头朝下）
  ctx.fillStyle = '#7e4630';
  ctx.beginPath();
  ctx.moveTo(0, 20);
  ctx.quadraticCurveTo(6, 10, 5, -4);
  ctx.lineTo(3.4, -16);
  ctx.lineTo(-3.4, -16);
  ctx.lineTo(-5, -4);
  ctx.quadraticCurveTo(-6, 10, 0, 20);
  ctx.closePath();
  ctx.fill();
  // 座舱
  ctx.fillStyle = '#241a12';
  ctx.beginPath();
  ctx.ellipse(0, 5, 3, 5.4, 0, 0, Math.PI * 2);
  ctx.fill();
  // 翼下炸弹
  ctx.fillStyle = '#3a3129';
  ctx.beginPath();
  ctx.ellipse(-18, 3, 3, 6, 0, 0, Math.PI * 2);
  ctx.ellipse(18, 3, 3, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  // 识别色
  ctx.fillStyle = '#d9a15a';
  ctx.beginPath();
  ctx.arc(-18, 0, 3.4, 0, Math.PI * 2);
  ctx.arc(18, 0, 3.4, 0, Math.PI * 2);
  ctx.fill();
  // 螺旋桨
  ctx.strokeStyle = 'rgba(240, 240, 230, .4)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.ellipse(0, 21, 10, 2, 0, 0, Math.PI * 2);
  ctx.stroke();
}

function drawHeavyShape(e) {
  // 大翼
  ctx.fillStyle = '#4c5c4b';
  ctx.beginPath();
  ctx.moveTo(0, -22);
  ctx.lineTo(-28, -10);
  ctx.lineTo(-49, 2);
  ctx.lineTo(-49, 9);
  ctx.lineTo(-14, 8);
  ctx.lineTo(14, 8);
  ctx.lineTo(49, 9);
  ctx.lineTo(49, 2);
  ctx.lineTo(28, -10);
  ctx.closePath();
  ctx.fill();
  // 四台发动机
  ctx.fillStyle = '#39473a';
  for (const ex of [-38, -20, 20, 38]) {
    ctx.beginPath();
    ctx.ellipse(ex, 3, 5, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(230, 238, 226, .35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(ex, 12, 8, 1.8, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  // 机身
  ctx.fillStyle = '#65745f';
  ctx.beginPath();
  ctx.moveTo(0, 30);
  ctx.quadraticCurveTo(9, 16, 8, -8);
  ctx.lineTo(5, -26);
  ctx.lineTo(-5, -26);
  ctx.lineTo(-8, -8);
  ctx.quadraticCurveTo(-9, 16, 0, 30);
  ctx.closePath();
  ctx.fill();
  // 尾翼
  ctx.fillStyle = '#4c5c4b';
  ctx.beginPath();
  ctx.moveTo(-16, -18);
  ctx.lineTo(16, -18);
  ctx.lineTo(12, -25);
  ctx.lineTo(-12, -25);
  ctx.closePath();
  ctx.fill();
  // 座舱与炮塔
  ctx.fillStyle = '#1d271c';
  ctx.beginPath();
  ctx.ellipse(0, 16, 4, 7, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#cfd8c2';
  ctx.beginPath();
  ctx.arc(-26, 4, 4.4, 0, Math.PI * 2);
  ctx.arc(26, 4, 4.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#2c352a';
  ctx.fillRect(-27.4, 5, 2.8, 9);
  ctx.fillRect(24.6, 5, 2.8, 9);
  // 识别色带
  ctx.fillStyle = '#c8a35a';
  ctx.fillRect(-47, 2.4, 10, 3.4);
  ctx.fillRect(37, 2.4, 10, 3.4);
}

function drawTransportShape(e) {
  // 运输机横穿画面，机头朝行进方向
  ctx.rotate(e.vx >= 0 ? Math.PI / 2 : -Math.PI / 2);
  ctx.fillStyle = '#5a6b58';
  ctx.beginPath();
  ctx.moveTo(0, -20);
  ctx.lineTo(-34, -6);
  ctx.lineTo(-34, 1);
  ctx.lineTo(-10, 2);
  ctx.lineTo(10, 2);
  ctx.lineTo(34, 1);
  ctx.lineTo(34, -6);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#74856c';
  ctx.beginPath();
  ctx.moveTo(0, 26);
  ctx.quadraticCurveTo(8, 12, 7, -8);
  ctx.lineTo(5, -24);
  ctx.lineTo(-5, -24);
  ctx.lineTo(-7, -8);
  ctx.quadraticCurveTo(-8, 12, 0, 26);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#39463a';
  for (const ex of [-20, 20]) {
    ctx.beginPath();
    ctx.ellipse(ex, -2, 4.6, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(230, 238, 226, .3)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(ex, -10, 7, 1.6, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = '#26311f';
  ctx.beginPath();
  ctx.ellipse(0, 12, 3.6, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  // 空投舱门灯
  const pulse = 0.5 + Math.sin(state.time * 5) * 0.5;
  ctx.fillStyle = `rgba(255, 200, 92, ${0.35 + pulse * 0.5})`;
  ctx.beginPath();
  ctx.arc(0, 20, 3, 0, Math.PI * 2);
  ctx.fill();
}

function drawBossShape(b) {
  // 四发重爆「富岳」：机身朝下，机翼横跨战场
  ctx.fillStyle = '#3d443c';
  ctx.beginPath();
  ctx.moveTo(0, -44);
  ctx.lineTo(-42, -30);
  ctx.lineTo(-86, -16);
  ctx.lineTo(-125, -2);
  ctx.lineTo(-125, 12);
  ctx.lineTo(-62, 18);
  ctx.lineTo(-24, 14);
  ctx.lineTo(24, 14);
  ctx.lineTo(62, 18);
  ctx.lineTo(125, 12);
  ctx.lineTo(125, -2);
  ctx.lineTo(86, -16);
  ctx.lineTo(42, -30);
  ctx.closePath();
  ctx.fill();

  // 机翼装甲线
  ctx.strokeStyle = 'rgba(18, 22, 18, .5)';
  ctx.lineWidth = 1.4;
  for (const wx of [-92, -68, 68, 92]) {
    ctx.beginPath();
    ctx.moveTo(wx, -8);
    ctx.lineTo(wx - 4, 14);
    ctx.stroke();
  }

  // 六台发动机与螺旋桨
  for (const ex of [-104, -76, -48, 48, 76, 104]) {
    ctx.fillStyle = '#2b3029';
    ctx.beginPath();
    ctx.ellipse(ex, 8, 8, 17, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(225, 235, 218, .4)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(ex, 22, 14, 2.4, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 中央机身
  ctx.fillStyle = '#59604f';
  ctx.beginPath();
  ctx.moveTo(0, 62);
  ctx.quadraticCurveTo(18, 34, 16, -10);
  ctx.lineTo(12, -58);
  ctx.lineTo(-12, -58);
  ctx.lineTo(-16, -10);
  ctx.quadraticCurveTo(-18, 34, 0, 62);
  ctx.closePath();
  ctx.fill();

  // 尾翼
  ctx.fillStyle = '#3d443c';
  ctx.beginPath();
  ctx.moveTo(-30, -44);
  ctx.lineTo(30, -44);
  ctx.lineTo(24, -56);
  ctx.lineTo(-24, -56);
  ctx.closePath();
  ctx.fill();

  // 座舱：弱点红光
  const pulse = 0.55 + Math.sin(state.time * 6) * 0.45;
  ctx.fillStyle = `rgba(255, 112, 74, ${0.5 + pulse * 0.4})`;
  ctx.beginPath();
  ctx.ellipse(0, 24, 8, 13, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 230, 180, .8)';
  ctx.beginPath();
  ctx.ellipse(0, 22, 3, 6, 0, 0, Math.PI * 2);
  ctx.fill();

  // 两侧炮塔
  for (const tx of [-70, 70]) {
    ctx.fillStyle = '#8f9682';
    ctx.beginPath();
    ctx.arc(tx, 12, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2b2f28';
    ctx.fillRect(tx - 5.5, 18, 3.2, 14);
    ctx.fillRect(tx + 2.3, 18, 3.2, 14);
  }

  // 机翼圆日
  ctx.fillStyle = 'rgba(190, 64, 52, .9)';
  for (const rx of [-96, 96]) {
    ctx.beginPath();
    ctx.arc(rx, 4, 11, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(250, 226, 180, .35)';
  for (const rx of [-96, 96]) {
    ctx.beginPath();
    ctx.arc(rx, 4, 4, 0, Math.PI * 2);
    ctx.fill();
  }
}

// ---------- 绘制：子弹 / 道具 / 粒子 ----------
function drawPlayerBullets() {
  for (const b of bullets) {
    ctx.strokeStyle = 'rgba(255, 236, 160, .9)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(b.x, b.y);
    ctx.lineTo(b.x - b.vx * 0.018, b.y - b.vy * 0.018);
    ctx.stroke();
    ctx.fillStyle = '#fff8d8';
    ctx.beginPath();
    ctx.arc(b.x, b.y, 2, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawEnemyBullets() {
  for (const b of ebullets) {
    // 尾迹
    ctx.strokeStyle = 'rgba(255, 110, 80, .3)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(b.x, b.y);
    ctx.lineTo(b.x - b.vx * 0.035, b.y - b.vy * 0.035);
    ctx.stroke();
    // 外晕
    ctx.fillStyle = 'rgba(255, 96, 66, .26)';
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r + 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = b.color;
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff1d8';
    ctx.beginPath();
    ctx.arc(b.x - 0.8, b.y - 0.8, b.r * 0.48, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawItems() {
  for (const it of items) {
    const bob = Math.sin(it.t * 5) * 2;
    ctx.save();
    ctx.translate(it.x, it.y + bob);
    if (it.kind === 'medal') {
      ctx.fillStyle = 'rgba(255, 200, 92, .18)';
      ctx.beginPath();
      ctx.arc(0, 0, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffcf6a';
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(-8, -5, 16, 10, 3) : ctx.rect(-8, -5, 16, 10);
      ctx.fill();
      ctx.fillStyle = '#e09a2f';
      ctx.fillRect(-4, -5, 2, 10);
      ctx.fillStyle = 'rgba(255, 255, 235, .8)';
      ctx.fillRect(-6, -3.5, 12, 1.6);
    } else if (it.kind === 'power') {
      ctx.fillStyle = 'rgba(255, 120, 90, .2)';
      ctx.beginPath();
      ctx.arc(0, 0, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#d94f3f';
      ctx.beginPath();
      ctx.arc(0, 0, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff3e8';
      ctx.font = '800 13px "SF Mono", Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('P', 0, 0.5);
    } else {
      ctx.fillStyle = 'rgba(120, 210, 255, .2)';
      ctx.beginPath();
      ctx.arc(0, 0, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2f7fa8';
      ctx.beginPath();
      ctx.arc(0, 0, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e8f8ff';
      ctx.font = '800 12px "SF Mono", Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('B', 0, 0.5);
    }
    ctx.restore();
  }
}

function drawParticles() {
  for (const p of particles) {
    const a = clamp(p.life / p.maxLife, 0, 1);
    ctx.fillStyle = `rgba(${p.color}${p.smoke ? a * 0.24 : a * 0.95})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * (p.smoke ? 1 + (1 - a) * 1.6 : a + 0.35), 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawRings() {
  for (const r of rings) {
    const a = clamp(r.life / r.maxLife, 0, 1);
    ctx.strokeStyle = `rgba(${r.color}, ${a * 0.65})`;
    ctx.lineWidth = 2 + a * 4;
    ctx.beginPath();
    ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function drawFloaters() {
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const f of floaters) {
    const a = clamp(f.life / f.maxLife, 0, 1);
    ctx.globalAlpha = a;
    ctx.fillStyle = f.color;
    ctx.font = '700 12px "SF Mono", Menlo, monospace';
    ctx.fillText(f.text, f.x, f.y);
  }
  ctx.globalAlpha = 1;
}

// ---------- 主渲染 ----------
function render() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#04121f';
  ctx.fillRect(0, 0, viewW, viewH);

  ctx.setTransform(dpr * fieldScale, 0, 0, dpr * fieldScale, dpr * fieldX, 0);
  ctx.save();
  if (state.shake > 0.5) {
    ctx.translate(rand(-1, 1) * state.shake, rand(-1, 1) * state.shake);
  }

  drawOcean();
  drawItems();
  for (const e of enemies) drawEnemy(e);
  if (player.alive) drawPlayerPlane();
  drawEnemyBullets();
  drawPlayerBullets();
  drawParticles();
  drawRings();
  drawFloaters();

  if (state.bombFx > 0) {
    // 炸弹冲击波
    const a = state.bombFx / 1.15;
    ctx.fillStyle = `rgba(255, 245, 215, ${a * 0.16})`;
    ctx.fillRect(-padL, 0, FW + padL + padR, FH);
  }

  ctx.restore();
  drawHud();
  drawOverlays();

  if (state.flash > 0) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = `rgba(255, 250, 235, ${Math.min(0.5, state.flash)})`;
    ctx.fillRect(0, 0, viewW, viewH);
  }
}

// ---------- HUD ----------
function drawMiniPlane(x, y, scale, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, -7);
  ctx.lineTo(2, -1);
  ctx.lineTo(8, 1);
  ctx.lineTo(8, 3.4);
  ctx.lineTo(2, 3);
  ctx.lineTo(1.4, 6);
  ctx.lineTo(-1.4, 6);
  ctx.lineTo(-2, 3);
  ctx.lineTo(-8, 3.4);
  ctx.lineTo(-8, 1);
  ctx.lineTo(-2, -1);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawHud() {
  if (state.mode === 'idle' || state.mode === 'done') return;
  const top = 84;

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = 'rgba(234, 243, 248, .5)';
  ctx.font = '600 9.5px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('SCORE', 16, top);
  ctx.fillStyle = '#eef6fb';
  ctx.font = '700 23px "SF Mono", Menlo, Consolas, monospace';
  ctx.fillText(String(state.score).padStart(6, '0'), 16, top + 13);

  if (state.best && state.best.score > 0) {
    ctx.fillStyle = 'rgba(255, 189, 89, .6)';
    ctx.font = '600 9.5px "SF Mono", Menlo, monospace';
    ctx.fillText(`HI ${String(state.best.score).padStart(6, '0')}`, 16, top + 42);
  }

  // 空域推进
  const progress = state.bossSpawned ? 1 : clamp(state.time / BOSS_AT, 0, 1);
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(234, 243, 248, .55)';
  ctx.font = '600 9.5px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(
    state.bossSpawned
      ? (boss ? 'BOSS · 四发重爆「富岳」' : '空域肃清')
      : `空域推进 ${Math.floor(progress * 100)}%`,
    FW / 2, top + 1,
  );
  ctx.fillStyle = 'rgba(234, 243, 248, .14)';
  ctx.fillRect(FW / 2 - 70, top + 20, 140, 3);
  ctx.fillStyle = state.bossSpawned ? '#ff7a56' : '#ffbd59';
  ctx.fillRect(FW / 2 - 70, top + 20, 140 * progress, 3);

  // 生命
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(234, 243, 248, .45)';
  ctx.font = '600 9px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('LIVES', FW - 16, top);
  for (let i = 0; i < state.lives; i++) {
    drawMiniPlane(FW - 24 - i * 19, top + 27, 0.9, '#9fdcff');
  }
  // 炸弹
  ctx.fillStyle = 'rgba(234, 243, 248, .45)';
  ctx.fillText('BOMB', FW - 16, top + 42);
  for (let i = 0; i < state.bombs; i++) {
    ctx.fillStyle = '#ffbd59';
    ctx.beginPath();
    ctx.arc(FW - 24 - i * 15, top + 62, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(20, 14, 4, .55)';
    ctx.beginPath();
    ctx.arc(FW - 24 - i * 15, top + 62, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }

  // 火力等级
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(234, 243, 248, .5)';
  ctx.font = '600 9.5px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('POWER', 16, FH - 42);
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i < state.power ? '#ffbd59' : 'rgba(234, 243, 248, .16)';
    ctx.fillRect(16 + i * 15, FH - 27, 11, 5);
  }
  ctx.fillStyle = 'rgba(234, 243, 248, .35)';
  ctx.font = '600 9px "SF Mono", Menlo, monospace';
  ctx.fillText(`P${state.power}`, 80, FH - 40);

  // 首领血条
  if (boss && !boss.dead) {
    const ratio = clamp(boss.hp / boss.maxHp, 0, 1);
    const bx = 62, by = top + 86, bw = FW - 124;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255, 214, 160, .9)';
    ctx.font = '600 9.5px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText('四发重爆「富岳」', FW / 2, by - 14);
    ctx.fillStyle = 'rgba(2, 10, 18, .66)';
    ctx.fillRect(bx, by, bw, 7);
    const grad = ctx.createLinearGradient(bx, 0, bx + bw, 0);
    grad.addColorStop(0, '#ff4f3a');
    grad.addColorStop(0.6, '#ff8a4f');
    grad.addColorStop(1, '#ffc46a');
    ctx.fillStyle = grad;
    ctx.fillRect(bx, by, bw * ratio, 7);
    ctx.strokeStyle = 'rgba(255, 189, 89, .4)';
    ctx.lineWidth = 1;
    ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, 6);
  }
}

// ---------- 覆盖层 ----------
function centerText(text, y, size, color, weight) {
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `${weight || 900} ${size}px "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif`;
  ctx.fillStyle = color;
  ctx.fillText(text, FW / 2, y);
}

function drawOverlays() {
  if (state.paused) {
    ctx.fillStyle = 'rgba(2, 9, 16, .66)';
    ctx.fillRect(-padL, 0, FW + padL + padR, FH);
    centerText('已暂停', FH / 2 - 12, 34, '#eef6fb');
    centerText('点击屏幕继续', FH / 2 + 30, 13, 'rgba(234, 243, 248, .6)', 600);
    return;
  }

  if (state.mode === 'countdown') {
    const n = Math.ceil(state.countdown - 0.45);
    const label = n > 0 ? String(n) : '出击！';
    const frac = state.countdown - Math.floor(state.countdown);
    const scale = 1 + frac * 0.1;
    ctx.save();
    ctx.translate(FW / 2, FH * 0.44);
    ctx.scale(scale, scale);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 72px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillStyle = n > 0 ? '#ffd58a' : '#ffe9b8';
    ctx.shadowColor = 'rgba(255, 189, 89, .55)';
    ctx.shadowBlur = 26;
    ctx.fillText(label, 0, 0);
    ctx.shadowBlur = 0;
    ctx.restore();
    centerText('太平洋 · 第 1 波', FH * 0.44 + 74, 12, 'rgba(234, 243, 248, .55)', 600);
  }

  // 首领来袭警告
  const warning = state.bossWarned && (
    (state.time >= BOSS_AT - 3.4 && state.time < BOSS_AT + 0.4) || (boss && boss.entering)
  );
  if (warning) {
    const blink = Math.floor(state.time * 6) % 2 === 0;
    if (blink) {
      ctx.fillStyle = 'rgba(255, 70, 50, .12)';
      ctx.fillRect(-padL, FH * 0.3, FW + padL + padR, 86);
    }
    centerText('WARNING', FH * 0.34, 30, blink ? '#ff6a52' : '#ffd0c6', 900);
    centerText('大型敌机接近', FH * 0.34 + 34, 12.5, 'rgba(255, 214, 190, .8)', 600);
  }

  if (state.mode === 'clear') {
    ctx.fillStyle = 'rgba(2, 9, 16, .4)';
    ctx.fillRect(-padL, 0, FW + padL + padR, FH);
    centerText('MISSION COMPLETE', FH * 0.4, 30, '#ffd47f');
    centerText('太平洋空域已肃清', FH * 0.4 + 36, 13, 'rgba(255, 226, 176, .75)', 600);
    centerText(`得分 ${state.score}`, FH * 0.4 + 74, 15, 'rgba(234, 243, 248, .7)', 700);
  } else if (state.mode === 'over') {
    ctx.fillStyle = 'rgba(2, 9, 16, .45)';
    ctx.fillRect(-padL, 0, FW + padL + padR, FH);
    centerText('GAME OVER', FH * 0.4, 34, '#ff8271');
    centerText('机体被击落，返航整备', FH * 0.4 + 40, 13, 'rgba(255, 205, 195, .72)', 600);
    centerText(`得分 ${state.score}`, FH * 0.4 + 78, 15, 'rgba(234, 243, 248, .7)', 700);
  }
}

// ---------- 流程 / 联机 ----------
let socket = null;
let startRequested = false;

function send(message) {
  if (socket && socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(message));
    return true;
  }
  return false;
}

function toast(text) {
  const el = $('toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove('show'), 2200);
}

function connect() {
  const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
  socket = new WebSocket(`${scheme}//${location.host}/strikers/ws`);
  socket.addEventListener('open', () => {
    state.connected = true;
    $('startBtn').disabled = false;
    $('startBtn').textContent = '开始出击';
    if (startRequested) {
      startRequested = false;
      requestSortie();
    }
  });
  socket.addEventListener('close', () => {
    state.connected = false;
    $('startBtn').disabled = true;
    $('startBtn').textContent = '连接中…';
    setTimeout(connect, 2500);
  });
  socket.addEventListener('message', event => {
    let message;
    try { message = JSON.parse(event.data); } catch { return; }
    onMessage(message);
  });
}

function onMessage(message) {
  if (message.t === 'balance') {
    state.coins = message.coins;
    $('coins').textContent = String(message.coins);
    return;
  }
  if (message.t === 'sortie') {
    state.sortieId = message.sortieId;
    state.startedAt = Date.now();
    resetGame();
    state.mode = 'countdown';
    state.countdown = 3.4;
    $('startScreen').hidden = true;
    $('resultScreen').hidden = true;
    updateBombButton();
    if (state.phone && viewH > viewW) toast('竖屏更适合纵版空战，拖动屏幕移动');
    return;
  }
  if (message.t === 'reward') {
    state.reward = message;
    if (typeof message.balance === 'number') {
      state.coins = message.balance;
      $('coins').textContent = String(message.balance);
    } else if (message.delta > 0 && state.coins != null) {
      state.coins += message.delta;
      $('coins').textContent = String(state.coins);
    }
    renderReward();
    return;
  }
  if (message.t === 'invalid') {
    state.reward = { delta: 0, invalid: true, message: message.message };
    renderReward();
    return;
  }
  if (message.t === 'error') {
    toast(message.message || '服务端拒绝了本次请求');
    // 出击被拒（例如间隔太短）时把界面恢复到可重试状态
    if (state.mode === 'done') {
      $('resultScreen').hidden = false;
      $('againBtn').disabled = false;
    } else {
      $('startScreen').hidden = false;
    }
    $('startBtn').disabled = false;
    $('startBtn').textContent = '开始出击';
    return;
  }
}

function requestSortie() {
  if (state.mode !== 'idle' && state.mode !== 'done') return;
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    startRequested = true;
    $('startBtn').disabled = true;
    $('startBtn').textContent = '连接中…';
    return;
  }
  startRequested = false;
  $('resultScreen').hidden = true;
  $('startBtn').disabled = true;
  send({ t: 'start' });
}

function resetGame() {
  state.score = 0;
  state.kills = 0;
  state.lives = 3;
  state.bombs = 2;
  state.power = 1;
  state.time = 0;
  state.countdown = 0;
  state.pending = 0;
  state.bossCleared = false;
  state.bossWarned = false;
  state.bossSpawned = false;
  state.warnTime = -99;
  state.waveIndex = 0;
  state.spawnQueue.length = 0;
  state.paused = false;
  state.reward = null;
  state.flash = 0;
  state.shake = 0;
  state.bombFx = 0;
  state.god = false;
  state.lastResult = null;

  enemies = [];
  bullets = [];
  ebullets = [];
  items = [];
  particles = [];
  floaters = [];
  rings = [];
  boss = null;
  input.drag = null;

  player.x = FW / 2;
  player.y = FH - 112;
  player.targetX = player.x;
  player.targetY = player.y;
  player.targetActive = false;
  player.alive = true;
  player.invuln = 2.2;
  player.respawn = 0;
  player.bank = 0;
  player.fireCd = 0.2;
  updateBombButton();
}

function finishSortie() {
  if (state.mode !== 'clear' && state.mode !== 'over') return;
  const bossClear = state.bossCleared;
  state.mode = 'done';
  state.paused = false;
  input.drag = null;
  updateBombButton();

  const score = Math.round(state.score);
  const timeMs = Math.max(0, Date.now() - state.startedAt);
  state.lastResult = { score, kills: state.kills, timeMs, boss: bossClear };

  const title = $('resultTitle');
  title.textContent = bossClear ? '任务完成' : '机体击落';
  title.className = `result-title ${bossClear ? 'clear' : 'over'}`;
  $('resultSub').textContent = bossClear ? '四发重爆「富岳」已被击落' : '太平洋上空，战机坠海';
  $('resultScore').textContent = String(score);
  $('resultKills').textContent = String(state.kills);
  $('resultTime').textContent = formatTime(timeMs);
  $('resultBoss').textContent = bossClear ? '击破' : '未击破';
  $('resultReward').textContent = '结算中…';
  $('resultNote').textContent = '';
  $('againBtn').disabled = true;
  $('resultScreen').hidden = false;

  if (!send({
    t: 'finish',
    sortieId: state.sortieId,
    score,
    kills: state.kills,
    boss: bossClear,
    timeMs,
  })) {
    $('resultReward').textContent = '连接已断开';
    $('resultNote').textContent = '本局金币未结算，请检查网络后再出击。';
  }
  setTimeout(() => { $('againBtn').disabled = false; }, 1400);
}

function renderReward() {
  const reward = state.reward;
  if (!reward) return;
  if (reward.invalid) {
    $('resultReward').textContent = '成绩无效';
    $('resultNote').textContent = reward.message || '这一局没有被计入。';
    return;
  }
  const delta = Number(reward.delta) || 0;
  $('resultReward').textContent = delta > 0 ? `金币 +${delta}` : '本局无金币';
  if (reward.message) {
    $('resultNote').textContent = reward.message;
  } else if (delta > 0) {
    const parts = [`击坠得分 ${reward.base || 0}`];
    if (reward.bossBonus > 0) parts.push(`首领击破 ${reward.bossBonus}`);
    $('resultNote').textContent = parts.join(' + ');
  } else {
    $('resultNote').textContent = '登录后才能领取金币。';
  }

  // 服务端认可的成绩才写入本地最佳
  const result = state.lastResult;
  if (result) {
    const best = loadBest();
    if (!best || result.score > best.score) {
      saveBest({ score: result.score, boss: result.boss });
      state.best = { score: result.score, boss: result.boss };
      updateStartBest();
      $('resultSub').textContent = `${$('resultSub').textContent} · 新纪录`;
    }
  }
}

function loadBest() {
  try {
    const raw = JSON.parse(localStorage.getItem('strikers.best') || 'null');
    return raw && Number.isFinite(raw.score) ? raw : null;
  } catch { return null; }
}
function saveBest(value) {
  try { localStorage.setItem('strikers.best', JSON.stringify(value)); } catch { /* 隐私模式忽略 */ }
}
function updateStartBest() {
  const best = state.best || loadBest();
  state.best = best;
  $('startBest').textContent = best && best.score > 0
    ? `最佳 ${best.score} 分${best.boss ? ' · 首领击破' : ''}`
    : '';
}

function updateBombButton() {
  const inBattle = state.mode === 'countdown' || state.mode === 'playing'
    || state.mode === 'clear' || state.mode === 'over';
  $('bombWrap').hidden = !(state.phone && inBattle && !state.paused);
  $('bombCount').textContent = String(state.bombs);
  $('btnBomb').disabled = state.mode !== 'playing' || state.bombs <= 0;
}

function bindUi() {
  state.phone = (window.matchMedia && matchMedia('(pointer: coarse)').matches)
    || /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);

  $('startBtn').addEventListener('click', () => { initAudio(); requestSortie(); });
  $('againBtn').addEventListener('click', () => { initAudio(); requestSortie(); });
  $('soundBtn').addEventListener('click', () => { initAudio(); toggleSound(); });
  $('btnBomb').addEventListener('pointerdown', e => {
    e.preventDefault();
    e.stopPropagation();
    initAudio();
    dropBomb();
  });

  if (state.phone) {
    $('controlChips').innerHTML = '<span class="chip"><b>拖动</b> 移动</span>'
      + '<span class="chip"><b>自动</b> 射击</span>'
      + '<span class="chip"><b>炸弹键</b> 清屏</span>';
  }
  updateStartBest();
  updateBombButton();

  // 调试接口：仅供自动化验收使用
  window.__strikers = {
    state,
    player,
    get enemies() { return enemies; },
    get boss() { return boss; },
    get ebullets() { return ebullets; },
    start: requestSortie,
    god: on => { state.god = !!on; },
    hit: playerHit,
    bomb: dropBomb,
    spawnBoss,
    winNow: () => { if (state.mode === 'playing' && boss) damageEnemy(boss, 999999); },
    finishNow: () => {
      if (state.mode === 'playing') {
        state.mode = 'over';
        state.pending = 0.1;
      }
    },
  };
}

// ---------- 主循环 ----------
let lastFrame = performance.now();

function frame(now) {
  const dt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;
  update(dt);
  render();
  requestAnimationFrame(frame);
}

// ---------- 启动 ----------
resize();
bindUi();
connect();
requestAnimationFrame(frame);
$('startBtn').disabled = true;
$('startBtn').textContent = '连接中…';
