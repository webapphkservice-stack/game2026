/* 头文字D·秋名山：伪 3D 山路夜跑。
   自动油门，左右转向，空格/漂移键过弯攒漂移分，按名次与漂移分结算金币。 */
const $ = id => document.getElementById(id);

const canvas = $('view');
const ctx = canvas.getContext('2d');

// ---------- 赛道参数 ----------
const SEG_LEN = 200;          // 每段的世界长度
const ROAD_W = 2000;          // 路面半宽（世界单位）
const DRAW_DIST = 240;        // 可见段数
const CAM_HEIGHT = 1150;      // 镜头高度
const FOV = 100;
const CAM_DEPTH = 1 / Math.tan((FOV / 2) * Math.PI / 180);
const PLAYER_Z = CAM_HEIGHT * CAM_DEPTH;
const MAX_SPEED = 12000;
const ACCEL = 5600;
const BRAKE = 5200;
const DRAG = 900;
const ROAD_EDGE = 1.02;       // 路面边界（相对半宽）
const BARRIER = 1.34;         // 护栏位置
const OFFROAD_SPEED = 0.46;   // 越野最高速比例
const MAX_DRIFT = 100000;

const COLORS = {
  skyTop: '#03030a',
  skyBottom: '#1a2136',
  fog: '#0a1020',
  light: { road: '#2c3138', grass: '#0b1512', rumble: '#3c434b', lane: '#d8dce2' },
  dark: { road: '#272c32', grass: '#091310', rumble: '#343a41', lane: '#c6cad1' },
  moon: '#f4ecd4',
  mountainFar: '#111a2b',
  mountainNear: '#0b111d',
};

// ---------- 工具 ----------
function clamp(v, min, max) { return v < min ? min : v > max ? max : v; }
function lerp(a, b, t) { return a + (b - a) * t; }
function easeIn(a, b, p) { return a + (b - a) * p * p; }
function easeInOut(a, b, p) { return a + (b - a) * (-Math.cos(p * Math.PI) / 2 + 0.5); }
function seeded(seed) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}
function formatTime(ms) {
  const total = Math.max(0, ms);
  const m = Math.floor(total / 60000);
  const s = Math.floor((total % 60000) / 1000);
  const cs = Math.floor((total % 1000) / 10);
  return `${m}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}
function roundRect(x, y, w, h, r) {
  const radius = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

// ---------- 赛道生成 ----------
const segments = [];
const sectors = [];
let trackLength = 0;

function lastY() {
  return segments.length ? segments[segments.length - 1].p2.world.y : 0;
}
function addSegment(curve, y) {
  const n = segments.length;
  segments.push({
    index: n,
    curve,
    p1: { world: { x: 0, y: lastY(), z: n * SEG_LEN }, camera: {}, screen: {} },
    p2: { world: { x: 0, y, z: (n + 1) * SEG_LEN }, camera: {}, screen: {} },
    sprites: [],
    cars: [],
    clip: 0,
  });
}
function addRoad(enter, hold, leave, curve, drop) {
  const startY = lastY();
  const endY = startY + drop;
  const total = enter + hold + leave;
  for (let n = 0; n < enter; n++) addSegment(easeIn(0, curve, n / enter), easeInOut(startY, endY, n / total));
  for (let n = 0; n < hold; n++) addSegment(curve, easeInOut(startY, endY, (enter + n) / total));
  for (let n = 0; n < leave; n++) addSegment(easeInOut(curve, 0, n / leave), easeInOut(startY, endY, (enter + hold + n) / total));
}
function addSector(name) {
  sectors.push({ name, at: segments.length * SEG_LEN });
}

function buildTrack() {
  addSector('起点直道');
  addRoad(40, 160, 40, 0, -900);            // 发车直道，缓慢下坡
  addSector('三连发卡');
  addRoad(110, 210, 110, 4.3, -4200);       // 右发卡
  addRoad(70, 90, 70, 0, -1200);
  addRoad(110, 200, 110, -4.6, -4300);      // 左发卡
  addRoad(70, 90, 70, 0, -1100);
  addRoad(100, 180, 100, 4.1, -3800);       // 右发卡
  addSector('下坡 S 弯');
  addRoad(50, 70, 50, 0, -900);
  for (let i = 0; i < 3; i++) {
    addRoad(60, 110, 60, i % 2 === 0 ? 2.7 : -2.7, -1400);
    addRoad(30, 50, 30, 0, -600);
  }
  addSector('长右弯');
  addRoad(120, 300, 120, 2.1, -5200);
  addRoad(70, 80, 70, 0, -1100);
  addSector('末段发卡');
  for (let i = 0; i < 2; i++) {
    addRoad(80, 150, 80, i % 2 === 0 ? -4.4 : 4.4, -2600);
    addRoad(40, 50, 40, 0, -700);
  }
  addSector('终点直道');
  addRoad(50, 60, 50, 0, -800);
  addRoad(60, 190, 60, 0, -1400);
  trackLength = segments.length * SEG_LEN;
  decorate();
}

function decorate() {
  const rand = seeded(20261217);
  for (let i = 12; i < segments.length - 10; i++) {
    const seg = segments[i];
    const curve = Math.abs(seg.curve);
    if (i % 7 === 0) {
      seg.sprites.push({ type: 'tree', offset: -(1.45 + rand() * 0.9), size: 0.8 + rand() * 0.6 });
    }
    if (i % 7 === 4) {
      seg.sprites.push({ type: 'tree', offset: 1.45 + rand() * 0.9, size: 0.8 + rand() * 0.6 });
    }
    if (i % 26 === 6) {
      seg.sprites.push({ type: 'lamp', offset: i % 52 === 6 ? -1.16 : 1.16 });
    }
    if (i % 6 === 3) {
      seg.sprites.push({ type: 'post', offset: -1.2 });
      seg.sprites.push({ type: 'post', offset: 1.2 });
    }
    if (curve > 3.5 && i % 17 === 0) {
      seg.sprites.push({ type: 'sign', offset: 1.3 });
    }
    if (i % 120 === 60) {
      seg.sprites.push({ type: 'sign', offset: -1.32, text: '秋名山' });
    }
  }
}

function findSegment(z) {
  const index = Math.floor(z / SEG_LEN);
  return segments[clamp(index, 0, segments.length - 1)];
}

// ---------- 对手 ----------
const RIVALS = [
  { name: '高桥凉介', body: '#eef1f5', trim: '#2f63c9', window: '#1b2431', finish: 100, phase: 0.4, x: -0.3 },
  { name: '中里毅', body: '#1b1e24', trim: '#9ba5b3', window: '#141a24', finish: 108, phase: 2.1, x: 0.32 },
  { name: '启介', body: '#f2c53d', trim: '#2b2b2b', window: '#1d2431', finish: 116, phase: 4.3, x: 0 },
];

// ---------- 状态 ----------
const state = {
  mode: 'idle', // idle | countdown | racing | done
  connected: false,
  raceId: null,
  countdown: 0,
  elapsed: 0,
  position: 0,
  speed: 0,
  playerX: 0,
  steer: 0,
  drifting: false,
  driftAngle: 0,
  driftScore: 0,
  driftCombo: 1,
  driftIdle: 0,
  crash: 0,
  shake: 0,
  rank: 4,
  rivals: RIVALS.map(r => ({ ...r, z: 0, segment: null, done: false })),
  coins: null,
  reward: null,
  autopilot: false,
  phone: matchMedia('(pointer: coarse)').matches,
  soundOn: true,
};

const input = { left: false, right: false, brake: false, drift: false };
const particles = [];
let cameraDepth = CAM_DEPTH;
let viewW = 0;
let viewH = 0;
let dpr = 1;

function resize() {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  viewW = window.innerWidth;
  viewH = window.innerHeight;
  canvas.width = Math.round(viewW * dpr);
  canvas.height = Math.round(viewH * dpr);
  canvas.style.width = viewW + 'px';
  canvas.style.height = viewH + 'px';
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

// ---------- 音效（简单合成，无外部资源） ----------
const audio = { ctx: null, engine: null, engineGain: null, tire: null, tireGain: null, filter: null };

function initAudio() {
  if (audio.ctx || !state.soundOn) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  const ac = new AC();
  audio.ctx = ac;
  const engine = ac.createOscillator();
  engine.type = 'sawtooth';
  engine.frequency.value = 70;
  const gain = ac.createGain();
  gain.gain.value = 0;
  const filter = ac.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 420;
  engine.connect(filter).connect(gain).connect(ac.destination);
  engine.start();
  audio.engine = engine;
  audio.engineGain = gain;
  audio.filter = filter;

  // 轮胎摩擦声：循环白噪声 + 带通
  const buffer = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const noise = ac.createBufferSource();
  noise.buffer = buffer;
  noise.loop = true;
  const bp = ac.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 2200;
  bp.Q.value = 0.8;
  const ngain = ac.createGain();
  ngain.gain.value = 0;
  noise.connect(bp).connect(ngain).connect(ac.destination);
  noise.start();
  audio.tire = noise;
  audio.tireGain = ngain;
}
function updateAudio() {
  if (!audio.ctx) return;
  const playing = state.mode === 'racing' || state.mode === 'countdown';
  const speedPct = state.speed / MAX_SPEED;
  const target = playing ? 0.02 + speedPct * 0.035 : 0;
  const now = audio.ctx.currentTime;
  audio.engineGain.gain.setTargetAtTime(target, now, 0.08);
  audio.engine.frequency.setTargetAtTime(58 + speedPct * 210, now, 0.06);
  audio.filter.frequency.setTargetAtTime(360 + speedPct * 900, now, 0.1);
  const tireTarget = playing && (state.drifting || (state.playerX > ROAD_EDGE || state.playerX < -ROAD_EDGE)) ? 0.05 : 0;
  audio.tireGain.gain.setTargetAtTime(tireTarget, now, 0.05);
}
function toggleSound() {
  state.soundOn = !state.soundOn;
  initAudio();
  if (audio.ctx) {
    if (state.soundOn) audio.ctx.resume();
    else audio.ctx.suspend();
  }
  $('soundBtn').setAttribute('aria-pressed', String(!state.soundOn));
  $('soundBtn').classList.toggle('muted', !state.soundOn);
}

// ---------- 输入 ----------
function setInput(key, value) {
  if (key in input) input[key] = value;
}
window.addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (['arrowleft', 'a'].includes(k)) { setInput('left', true); e.preventDefault(); }
  if (['arrowright', 'd'].includes(k)) { setInput('right', true); e.preventDefault(); }
  if (['arrowdown', 's'].includes(k)) { setInput('brake', true); e.preventDefault(); }
  if (k === ' ' || k === 'shift') { setInput('drift', true); e.preventDefault(); }
  if (k === 'enter') {
    if (state.mode === 'idle') requestRace();
    else if (state.mode === 'done') requestRace();
  }
  initAudio();
});
window.addEventListener('keyup', e => {
  const k = e.key.toLowerCase();
  if (['arrowleft', 'a'].includes(k)) setInput('left', false);
  if (['arrowright', 'd'].includes(k)) setInput('right', false);
  if (['arrowdown', 's'].includes(k)) setInput('brake', false);
  if (k === ' ' || k === 'shift') setInput('drift', false);
});
window.addEventListener('blur', () => {
  input.left = input.right = input.brake = input.drift = false;
});

function bindTouch(id, key) {
  const el = $(id);
  if (!el) return;
  const down = e => {
    e.preventDefault();
    setInput(key, true);
    el.classList.add('active');
    // 捕获指针，手指滑出按钮后仍能收到抬起事件
    try { el.setPointerCapture(e.pointerId); } catch { /* 老浏览器忽略 */ }
    initAudio();
  };
  const up = e => {
    e.preventDefault();
    setInput(key, false);
    el.classList.remove('active');
  };
  el.addEventListener('pointerdown', down);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('lostpointercapture', up);
  el.addEventListener('contextmenu', e => e.preventDefault());
}

// ---------- 物理 ----------
function resetRace() {
  state.elapsed = 0;
  state.position = 0;
  state.speed = 0;
  state.playerX = 0;
  state.steer = 0;
  state.drifting = false;
  state.driftAngle = 0;
  state.driftScore = 0;
  state.driftCombo = 1;
  state.driftIdle = 0;
  state.crash = 0;
  state.shake = 0;
  state.rank = 4;
  state.reward = null;
  state.lastResult = null;
  particles.length = 0;
  for (const r of state.rivals) {
    r.z = 0;
    r.done = false;
    if (r.segment) { r.segment.cars.length = 0; r.segment = null; }
  }
}

function update(dt) {
  if (state.mode === 'countdown') {
    state.countdown -= dt;
    if (state.countdown <= 0) {
      state.mode = 'racing';
      $('countdown').hidden = true;
      $('raceTime').classList.add('live');
    }
    updateCountdownLabel();
    updateParticles(dt);
    return;
  }
  if (state.mode !== 'racing') {
    updateParticles(dt);
    return;
  }

  state.elapsed += dt;
  const speedPct = state.speed / MAX_SPEED;
  const segment = findSegment(state.position + PLAYER_Z);
  const curve = segment.curve;

  // 转向：键盘/触控平滑，调试时可自动回正
  let steerTarget = (input.left ? -1 : 0) + (input.right ? 1 : 0);
  if (state.autopilot) steerTarget = clamp(-curve * 0.16 - state.playerX * 1.6, -1, 1);
  state.steer += (steerTarget - state.steer) * Math.min(1, dt * 11);

  const wantDrift = input.drift && speedPct > 0.32 && Math.abs(state.steer) > 0.16;
  state.drifting = wantDrift;
  state.driftAngle += ((state.drifting ? state.steer * 0.92 : 0) - state.driftAngle) * Math.min(1, dt * 7);

  // 速度：自动油门，刹车/越野/碰撞会掉速
  if (input.brake) state.speed -= BRAKE * dt;
  else state.speed += ACCEL * (1 - speedPct * 0.55) * dt;
  state.speed -= DRAG * dt;
  const offroad = Math.abs(state.playerX) > ROAD_EDGE;
  if (offroad) state.speed = Math.min(state.speed, MAX_SPEED * OFFROAD_SPEED);
  state.speed = clamp(state.speed, 0, MAX_SPEED);

  // 横向运动：转向 + 离心力；漂移能抵住离心力
  const grip = state.drifting ? 0.32 : 1;
  state.playerX += state.steer * (state.drifting ? 2.9 : 2.2) * speedPct * dt;
  state.playerX -= curve * 0.108 * speedPct * speedPct * grip * dt;
  if (offroad) {
    state.playerX += Math.sign(state.playerX) * 0.35 * dt;
    state.shake = Math.max(state.shake, 0.25);
  }

  // 护栏：撞击掉速并打断漂移
  if (Math.abs(state.playerX) > BARRIER) {
    state.playerX = Math.sign(state.playerX) * BARRIER;
    if (state.crash <= 0 && state.speed > MAX_SPEED * 0.25) {
      state.speed *= 0.55;
      state.crash = 0.6;
      state.driftCombo = 1;
      state.driftIdle = 0;
      state.shake = 1;
      emitSparks();
    }
  }
  state.crash = Math.max(0, state.crash - dt);
  state.shake = Math.max(0, state.shake - dt * 1.8);

  // 漂移计分与连击
  if (state.drifting) {
    state.driftIdle = 0;
    state.driftCombo = Math.min(3, state.driftCombo + dt * 0.55);
    state.driftScore = Math.min(MAX_DRIFT, state.driftScore + speedPct * Math.abs(state.driftAngle) * 220 * state.driftCombo * dt);
    if (Math.random() < speedPct * 0.65) emitSmoke();
  } else {
    state.driftIdle += dt;
    if (state.driftIdle > 1.1) state.driftCombo = 1;
  }

  // 与对手轻微碰撞：各自减速，避免穿模
  const playerSegment = findSegment(state.position + PLAYER_Z);
  for (const rival of state.rivals) {
    if (rival.done) continue;
    if (rival.segment === playerSegment && Math.abs(rival.x - state.playerX) < 0.26) {
      state.speed *= 0.94;
      state.playerX += state.playerX >= rival.x ? 0.03 : -0.03;
    }
  }

  // 前进
  state.position += state.speed * dt;
  updateRivals(dt);
  updateRank();
  updateParticles(dt);
  updateAudio();

  if (state.position + PLAYER_Z >= trackLength) finishRace();
}

function updateRivals(dt) {
  for (const rival of state.rivals) {
    if (rival.done) continue;
    const progress = Math.min(1, state.elapsed / rival.finish);
    rival.z = progress * trackLength;
    if (rival.z + PLAYER_Z >= trackLength) {
      rival.done = true;
      if (rival.segment) rival.segment.cars.length = 0;
      rival.segment = null;
      continue;
    }
    const seg = findSegment(rival.z + PLAYER_Z);
    if (rival.segment !== seg) {
      if (rival.segment) rival.segment.cars.length = 0;
      rival.segment = seg;
      seg.cars.push({ rival });
    }
    // 沿弯道选择走线，并轻微左右摆动
    const target = clamp(-seg.curve * 0.07, -0.72, 0.72) + Math.sin(state.elapsed * 0.6 + rival.phase) * 0.16;
    rival.x += (target - rival.x) * Math.min(1, dt * 1.6);
  }
}

function updateRank() {
  let ahead = 0;
  for (const rival of state.rivals) {
    if (rival.done || rival.z > state.position + PLAYER_Z) ahead++;
  }
  state.rank = 1 + ahead;
}

// ---------- 粒子 ----------
function emitSmoke() {
  const narrow = viewW < 620;
  const baseY = viewH * (narrow ? 0.7 : 0.875);
  const x = viewW / 2 - state.steer * 10 + (Math.random() - 0.5) * 40;
  const y = baseY - 6 + (Math.random() - 0.5) * 10;
  particles.push({ kind: 'smoke', x, y, vx: (Math.random() - 0.5) * 40, vy: -20 - Math.random() * 30, life: 0.7, max: 0.7, size: 16 + Math.random() * 18 });
}
function emitSparks() {
  for (let i = 0; i < 14; i++) {
    particles.push({
      kind: 'spark',
      x: viewW / 2 + Math.sign(state.playerX) * viewW * 0.16,
      y: viewH * 0.82,
      vx: (Math.random() - 0.5) * 340,
      vy: -Math.random() * 260,
      life: 0.5,
      max: 0.5,
      size: 2 + Math.random() * 2,
    });
  }
}
function updateParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) { particles.splice(i, 1); continue; }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += (p.kind === 'spark' ? 620 : -10) * dt;
    p.vx *= 0.99;
  }
}

// ---------- 投影 ----------
function project(p, cameraX, cameraY, cameraZ, depth, width, height) {
  p.camera.x = (p.world.x || 0) - cameraX;
  p.camera.y = (p.world.y || 0) - cameraY;
  p.camera.z = (p.world.z || 0) - cameraZ;
  p.screen.scale = depth / Math.max(1, p.camera.z);
  p.screen.x = (width / 2) + (p.screen.scale * p.camera.x * width / 2);
  p.screen.y = (height / 2) - (p.screen.scale * p.camera.y * height / 2);
  p.screen.w = p.screen.scale * ROAD_W * width / 2;
}

function polygon(x1, y1, x2, y2, x3, y3, x4, y4, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.lineTo(x3, y3);
  ctx.lineTo(x4, y4);
  ctx.closePath();
  ctx.fill();
}

// ---------- 渲染 ----------
const stars = [];
const starRand = seeded(7);
for (let i = 0; i < 150; i++) {
  stars.push({ x: starRand(), y: starRand() * 0.55, r: 0.5 + starRand() * 1.3, a: 0.25 + starRand() * 0.6 });
}

function drawSky(width, height) {
  const sky = ctx.createLinearGradient(0, 0, 0, height * 0.72);
  sky.addColorStop(0, COLORS.skyTop);
  sky.addColorStop(0.55, '#0c1224');
  sky.addColorStop(1, COLORS.skyBottom);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);

  const shift = state.playerX * 24;
  for (const s of stars) {
    ctx.globalAlpha = s.a;
    ctx.fillStyle = '#dfe9ff';
    ctx.fillRect(s.x * width + shift * 0.35, s.y * height, s.r, s.r);
  }
  ctx.globalAlpha = 1;

  // 月亮
  const mx = width * 0.76 + shift * 0.5;
  const my = height * 0.17;
  const glow = ctx.createRadialGradient(mx, my, 0, mx, my, height * 0.19);
  glow.addColorStop(0, 'rgba(244,236,212,.42)');
  glow.addColorStop(0.4, 'rgba(244,236,212,.10)');
  glow.addColorStop(1, 'rgba(244,236,212,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(mx - height * 0.2, my - height * 0.2, height * 0.4, height * 0.4);
  ctx.fillStyle = COLORS.moon;
  ctx.beginPath();
  ctx.arc(mx, my, height * 0.034, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(190,180,150,.35)';
  ctx.beginPath();
  ctx.arc(mx - height * 0.008, my - height * 0.006, height * 0.007, 0, Math.PI * 2);
  ctx.fill();

  // 远山两层
  drawMountains(height * 0.52, height * 0.2, COLORS.mountainFar, shift * 0.6, 0.013);
  drawMountains(height * 0.56, height * 0.15, COLORS.mountainNear, shift, 0.02);
}

function drawMountains(baseY, amplitude, color, shift, freq) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(-40, baseY);
  for (let x = -40; x <= viewW + 40; x += 18) {
    const y = baseY - Math.abs(Math.sin((x + shift) * freq)) * amplitude * (0.55 + Math.abs(Math.sin((x + shift) * freq * 2.3)) * 0.45);
    ctx.lineTo(x, y);
  }
  ctx.lineTo(viewW + 40, baseY);
  ctx.lineTo(viewW + 40, baseY + 200);
  ctx.lineTo(-40, baseY + 200);
  ctx.closePath();
  ctx.fill();
}

function render() {
  const width = viewW;
  const height = viewH;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawSky(width, height);

  const shakeX = (Math.random() - 0.5) * state.shake * 10;
  const shakeY = (Math.random() - 0.5) * state.shake * 8;
  ctx.save();
  ctx.translate(shakeX, shakeY);

  const baseSegment = findSegment(state.position);
  const basePercent = (state.position % SEG_LEN) / SEG_LEN;
  const playerSegment = findSegment(state.position + PLAYER_Z);
  const playerPercent = ((state.position + PLAYER_Z) % SEG_LEN) / SEG_LEN;
  const playerY = lerp(playerSegment.p1.world.y, playerSegment.p2.world.y, playerPercent);
  const cameraY = playerY + CAM_HEIGHT;
  const cameraZ = state.position;
  cameraDepth = CAM_DEPTH;

  let maxy = height;
  let x = 0;
  let dx = -(baseSegment.curve * basePercent);
  const visible = [];

  for (let n = 0; n < DRAW_DIST; n++) {
    const index = baseSegment.index + n;
    if (index >= segments.length) break;
    const segment = segments[index];
    const fog = Math.pow(n / DRAW_DIST, 2.1);
    project(segment.p1, state.playerX * ROAD_W - x, cameraY, cameraZ, cameraDepth, width, height);
    project(segment.p2, state.playerX * ROAD_W - x - dx, cameraY, cameraZ, cameraDepth, width, height);
    x += dx;
    dx += segment.curve;

    if (segment.p1.camera.z <= cameraDepth || segment.p2.screen.y >= maxy) continue;
    segment.clip = maxy;
    drawSegment(segment, fog);
    maxy = segment.p2.screen.y;
    visible.push(segment);
  }

  // 由远到近绘制路边景物与对手，保证遮挡顺序正确
  for (let i = visible.length - 1; i >= 0; i--) {
    const segment = visible[i];
    const fog = Math.pow((segment.index - baseSegment.index) / DRAW_DIST, 2.1);
    for (const sprite of segment.sprites) drawSprite(segment, sprite, fog);
    for (const car of segment.cars) drawRival(segment, car.rival, fog);
  }

  drawHeadlights();
  drawPlayer();
  drawParticles();
  drawSpeedLines();
  ctx.restore();
  drawVignette();
  if (state.crash > 0) {
    ctx.fillStyle = `rgba(255,70,60,${state.crash * 0.12})`;
    ctx.fillRect(0, 0, width, height);
  }
}

function drawSegment(segment, fog) {
  const width = viewW;
  const height = viewH;
  const p1 = segment.p1.screen;
  const p2 = segment.p2.screen;
  const color = segment.index % 2 === 0 ? COLORS.light : COLORS.dark;

  // 山体草地
  ctx.fillStyle = color.grass;
  ctx.fillRect(0, p2.y, width, p1.y - p2.y + 1);

  const r1 = p1.w * 0.12;
  const r2 = p2.w * 0.12;
  const lane1 = p1.w * 0.012;
  const lane2 = p2.w * 0.012;

  // 路肩
  polygon(p1.x - p1.w - r1, p1.y, p1.x - p1.w, p1.y, p2.x - p2.w, p2.y, p2.x - p2.w - r2, p2.y, color.rumble);
  polygon(p1.x + p1.w + r1, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x + p2.w + r2, p2.y, color.rumble);
  // 路面
  polygon(p1.x - p1.w, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x - p2.w, p2.y, color.road);
  // 两侧白色边线
  polygon(p1.x - p1.w, p1.y, p1.x - p1.w + lane1 * 6, p1.y, p2.x - p2.w + lane2 * 6, p2.y, p2.x - p2.w, p2.y, color.lane);
  polygon(p1.x + p1.w, p1.y, p1.x + p1.w - lane1 * 6, p1.y, p2.x + p2.w - lane2 * 6, p2.y, p2.x + p2.w, p2.y, color.lane);
  // 中线虚线
  if (Math.floor(segment.index / 4) % 2 === 0) {
    polygon(p1.x - lane1, p1.y, p1.x + lane1, p1.y, p2.x + lane2, p2.y, p2.x - lane2, p2.y, 'rgba(226,230,236,.5)');
  }

  if (fog > 0.02) {
    ctx.globalAlpha = Math.min(1, fog);
    ctx.fillStyle = COLORS.fog;
    ctx.fillRect(0, p2.y, width, p1.y - p2.y + 1);
    ctx.globalAlpha = 1;
  }
}

function drawSprite(segment, sprite, fog) {
  const p = segment.p1.screen;
  if (!p.w || p.y > segment.clip) return;
  const alpha = Math.max(0, 1 - fog * 1.15);
  if (alpha <= 0.02) return;
  const scale = p.w / ROAD_W;
  const cx = p.x + p.scale * (ROAD_W * sprite.offset) * viewW / 2;
  ctx.save();
  ctx.globalAlpha = alpha;

  if (sprite.type === 'tree') {
    const h = scale * 2600 * sprite.size;
    const w = h * 0.55;
    drawTree(cx, p.y, w, h);
  } else if (sprite.type === 'lamp') {
    drawLamp(cx, p.y, scale);
  } else if (sprite.type === 'sign') {
    drawSign(cx, p.y, scale, sprite.text);
  } else if (sprite.type === 'post') {
    const h = scale * 420;
    ctx.fillStyle = 'rgba(214,220,228,.55)';
    ctx.fillRect(cx - Math.max(1, h * 0.055), p.y - h, Math.max(1.5, h * 0.11), h);
  }
  ctx.restore();
}

function drawTree(cx, baseY, w, h) {
  if (h < 2) return;
  const trunkW = Math.max(1, w * 0.14);
  ctx.fillStyle = '#0b0f0d';
  ctx.fillRect(cx - trunkW / 2, baseY - h * 0.34, trunkW, h * 0.34);
  ctx.fillStyle = '#0f1d1a';
  ctx.beginPath();
  ctx.moveTo(cx, baseY - h);
  ctx.lineTo(cx + w * 0.5, baseY - h * 0.28);
  ctx.lineTo(cx - w * 0.5, baseY - h * 0.28);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(28,46,40,.9)';
  ctx.beginPath();
  ctx.moveTo(cx, baseY - h * 0.92);
  ctx.lineTo(cx + w * 0.32, baseY - h * 0.46);
  ctx.lineTo(cx - w * 0.32, baseY - h * 0.46);
  ctx.closePath();
  ctx.fill();
}

function drawLamp(cx, baseY, scale) {
  const h = scale * 2100;
  if (h < 4) return;
  const poleW = Math.max(1, h * 0.035);
  ctx.fillStyle = 'rgba(120,128,140,.7)';
  ctx.fillRect(cx - poleW / 2, baseY - h, poleW, h);
  ctx.fillRect(cx - poleW / 2, baseY - h, h * 0.16 * Math.sign(cx - viewW / 2 || 1), poleW);
  const lx = cx + h * 0.14 * Math.sign(cx - viewW / 2 || 1);
  const ly = baseY - h;
  const glow = ctx.createRadialGradient(lx, ly, 0, lx, ly, h * 0.22);
  glow.addColorStop(0, 'rgba(255,214,140,.75)');
  glow.addColorStop(1, 'rgba(255,196,96,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(lx, ly, h * 0.22, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffe3a4';
  ctx.beginPath();
  ctx.arc(lx, ly, Math.max(1, h * 0.018), 0, Math.PI * 2);
  ctx.fill();
}

function drawSign(cx, baseY, scale, text) {
  const h = scale * 900;
  if (h < 5) return;
  const w = h * 1.5;
  ctx.fillStyle = 'rgba(120,128,140,.6)';
  ctx.fillRect(cx - h * 0.02, baseY - h, Math.max(1, h * 0.04), h);
  ctx.fillStyle = '#123326';
  ctx.strokeStyle = 'rgba(220,232,225,.7)';
  ctx.lineWidth = Math.max(1, h * 0.02);
  ctx.beginPath();
  ctx.rect(cx - w / 2, baseY - h, w, h * 0.62);
  ctx.fill();
  ctx.stroke();
  if (text && h > 26) {
    ctx.fillStyle = '#e8f1ea';
    ctx.font = `${Math.round(h * 0.3)}px "PingFang SC", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, cx, baseY - h + h * 0.31);
  }
}

function drawRival(segment, rival, fog) {
  const p = segment.p1.screen;
  if (!p.w || p.y > segment.clip) return;
  const scale = p.w / ROAD_W;
  const cx = p.x + p.scale * (ROAD_W * rival.x) * viewW / 2;
  const w = clamp(p.w * 0.36, 6, viewW * 0.34);
  const alpha = clamp(1 - fog * 1.2, 0, 1);
  drawCar(cx, p.y, w, { body: rival.body, trim: rival.trim, window: rival.window }, alpha, 0);
}

function drawCar(cx, baseY, w, palette, alpha, angle, player) {
  if (w < 2 || alpha <= 0.02) return;
  const h = w * 0.62;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(cx, baseY);
  if (angle) ctx.rotate(angle);
  // 车底阴影
  ctx.fillStyle = 'rgba(0,0,0,.5)';
  ctx.beginPath();
  ctx.ellipse(0, 0, w * 0.56, h * 0.1, 0, 0, Math.PI * 2);
  ctx.fill();
  // 轮胎
  ctx.fillStyle = '#0b0c0e';
  roundRect(-w / 2, -h * 0.3, w * 0.16, h * 0.3, w * 0.03);
  ctx.fill();
  roundRect(w / 2 - w * 0.16, -h * 0.3, w * 0.16, h * 0.3, w * 0.03);
  ctx.fill();
  // 车身
  ctx.fillStyle = palette.body;
  roundRect(-w / 2 + w * 0.04, -h * 0.86, w * 0.92, h * 0.62, w * 0.06);
  ctx.fill();
  // 后窗
  ctx.fillStyle = palette.window;
  roundRect(-w * 0.33, -h * 0.84, w * 0.66, h * 0.2, w * 0.03);
  ctx.fill();
  // 尾翼
  ctx.fillStyle = palette.trim;
  ctx.fillRect(-w * 0.42, -h * 0.94, w * 0.84, h * 0.045);
  ctx.fillRect(-w * 0.36, -h * 0.94, w * 0.02, h * 0.09);
  ctx.fillRect(w * 0.34, -h * 0.94, w * 0.02, h * 0.09);
  // 尾灯
  ctx.save();
  ctx.shadowColor = '#ff2d1e';
  ctx.shadowBlur = w * 0.16;
  ctx.fillStyle = '#ff3b2a';
  ctx.fillRect(-w * 0.42, -h * 0.44, w * 0.18, h * 0.07);
  ctx.fillRect(w * 0.24, -h * 0.44, w * 0.18, h * 0.07);
  ctx.restore();
  // 后保险杠
  ctx.fillStyle = palette.trim;
  ctx.fillRect(-w * 0.46, -h * 0.26, w * 0.92, h * 0.05);
  if (player && w > 90) {
    // 车牌：藤原豆腐店（自家用）
    ctx.fillStyle = '#f2efe4';
    ctx.fillRect(-w * 0.16, -h * 0.35, w * 0.32, h * 0.09);
    ctx.fillStyle = '#2a2c30';
    ctx.font = `600 ${Math.max(6, w * 0.032)}px "PingFang SC", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('藤原豆腐店', 0, -h * 0.305);
  }
  ctx.restore();
}

function drawPlayer() {
  if (state.mode === 'idle') return;
  const width = viewW;
  const height = viewH;
  const narrow = width < 620;
  const speedPct = state.speed / MAX_SPEED;
  const bounce = Math.sin(performance.now() / 90) * speedPct * 1.6;
  const cx = width / 2 + state.steer * width * 0.045 + state.driftAngle * width * 0.03;
  const baseY = height * (narrow ? 0.7 : 0.875) + bounce;
  const w = clamp(Math.min(width * 0.3, height * (narrow ? 0.15 : 0.24)), 96, 240);
  drawCar(cx, baseY, w, { body: '#f3f1e8', trim: '#1d1f22', window: '#1a2028' }, 1, state.driftAngle * 0.16, true);
}

function drawHeadlights() {
  const width = viewW;
  const height = viewH;
  const targetX = width / 2 + state.steer * width * 0.08;
  const beam = ctx.createLinearGradient(0, height * 0.8, 0, height * 0.45);
  beam.addColorStop(0, 'rgba(255,240,200,.10)');
  beam.addColorStop(1, 'rgba(255,240,200,0)');
  ctx.fillStyle = beam;
  ctx.beginPath();
  ctx.moveTo(width / 2 - 40, height * 0.84);
  ctx.lineTo(targetX - width * 0.2, height * 0.5);
  ctx.lineTo(targetX + width * 0.2, height * 0.5);
  ctx.lineTo(width / 2 + 40, height * 0.84);
  ctx.closePath();
  ctx.fill();
}

function drawParticles() {
  for (const p of particles) {
    const t = p.life / p.max;
    if (p.kind === 'smoke') {
      ctx.globalAlpha = t * 0.35;
      ctx.fillStyle = '#cfd6dd';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (1.6 - t), 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.globalAlpha = t;
      ctx.fillStyle = '#ffc45c';
      ctx.fillRect(p.x, p.y, p.size, p.size);
    }
  }
  ctx.globalAlpha = 1;
}

function drawSpeedLines() {
  const speedPct = state.speed / MAX_SPEED;
  if (speedPct < 0.62) return;
  const alpha = (speedPct - 0.62) / 0.38;
  ctx.strokeStyle = `rgba(210,225,255,${alpha * 0.16})`;
  ctx.lineWidth = 1;
  for (let i = 0; i < 14; i++) {
    const a = Math.random() * Math.PI * 2;
    const r1 = viewH * (0.36 + Math.random() * 0.18);
    const r2 = r1 + viewH * 0.12;
    const cx = viewW / 2;
    const cy = viewH * 0.56;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1 * 0.6);
    ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2 * 0.6);
    ctx.stroke();
  }
}

function drawVignette() {
  const g = ctx.createRadialGradient(viewW / 2, viewH * 0.52, viewH * 0.3, viewW / 2, viewH * 0.52, viewH * 0.92);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,.55)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, viewW, viewH);
}

// ---------- HUD ----------
const hudCache = { speed: -1, gear: -1, time: '', rank: 0, sector: '', drift: -1, combo: -1 };

function updateCountdownLabel() {
  const el = $('countdown');
  const t = state.countdown;
  if (state.mode !== 'countdown') { el.hidden = true; return; }
  el.hidden = false;
  const text = t > 2.6 ? '3' : t > 1.6 ? '2' : t > 0.6 ? '1' : 'GO!';
  if (el.textContent !== text) {
    el.textContent = text;
    el.classList.toggle('go', text === 'GO!');
    el.animate?.([{ transform: 'scale(1.5)', opacity: 0.2 }, { transform: 'scale(1)', opacity: 1 }], { duration: 300, easing: 'ease-out' });
  }
}

function updateHud() {
  const kmh = Math.round((state.speed / MAX_SPEED) * 190);
  if (kmh !== hudCache.speed) {
    hudCache.speed = kmh;
    $('speed').textContent = String(kmh);
    $('speedBar').style.width = `${(state.speed / MAX_SPEED) * 100}%`;
  }
  const gear = state.speed < 1 ? 'N' : Math.min(6, 1 + Math.floor((state.speed / MAX_SPEED) * 6));
  if (gear !== hudCache.gear) {
    hudCache.gear = gear;
    $('gear').textContent = String(gear);
  }
  const timeText = formatTime(state.elapsed * 1000);
  if (timeText !== hudCache.time) {
    hudCache.time = timeText;
    $('raceTime').textContent = timeText;
  }
  if (state.rank !== hudCache.rank) {
    hudCache.rank = state.rank;
    $('rank').textContent = `${state.rank}/4`;
  }
  const progress = clamp((state.position + PLAYER_Z) / trackLength, 0, 1);
  $('progressFill').style.width = `${progress * 100}%`;
  let sector = sectors[0]?.name || '';
  for (const s of sectors) if (state.position + PLAYER_Z >= s.at) sector = s.name;
  if (sector !== hudCache.sector) {
    hudCache.sector = sector;
    $('sectorName').textContent = sector;
  }
  const drift = Math.floor(state.driftScore);
  if (drift !== hudCache.drift) {
    hudCache.drift = drift;
    $('driftScore').textContent = String(drift);
  }
  const combo = Math.round(state.driftCombo * 10) / 10;
  if (combo !== hudCache.combo) {
    hudCache.combo = combo;
    $('driftCombo').textContent = `×${combo.toFixed(1)}`;
  }
  $('hud').classList.toggle('drifting', state.drifting);
  drawMinimap(progress);
}

function drawMinimap(progress) {
  const map = $('minimap');
  if (!map) return;
  const cssW = map.clientWidth || 128;
  const cssH = map.clientHeight || 76;
  if (map.width !== Math.round(cssW * dpr) || map.height !== Math.round(cssH * dpr)) {
    map.width = Math.round(cssW * dpr);
    map.height = Math.round(cssH * dpr);
  }
  const mctx = map.getContext('2d');
  const w = cssW;
  const h = cssH;
  mctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  mctx.clearRect(0, 0, w, h);
  mctx.strokeStyle = 'rgba(150,170,200,.35)';
  mctx.lineWidth = 2;
  mctx.beginPath();
  minimapPoints.forEach((p, i) => {
    const x = 8 + p.x * (w - 16);
    const y = 8 + p.y * (h - 16);
    if (i === 0) mctx.moveTo(x, y);
    else mctx.lineTo(x, y);
  });
  mctx.stroke();
  const dotAt = frac => {
    const idx = clamp(Math.floor(frac * (minimapPoints.length - 1)), 0, minimapPoints.length - 1);
    const p = minimapPoints[idx];
    return { x: 8 + p.x * (w - 16), y: 8 + p.y * (h - 16) };
  };
  for (const r of state.rivals) {
    if (r.done) continue;
    const d = dotAt(r.z / trackLength);
    mctx.fillStyle = 'rgba(255,140,120,.75)';
    mctx.beginPath();
    mctx.arc(d.x, d.y, 2, 0, Math.PI * 2);
    mctx.fill();
  }
  const me = dotAt(progress);
  mctx.fillStyle = '#ffd166';
  mctx.shadowColor = '#ffd166';
  mctx.shadowBlur = 6;
  mctx.beginPath();
  mctx.arc(me.x, me.y, 2.8, 0, Math.PI * 2);
  mctx.fill();
  mctx.shadowBlur = 0;
}

// 小地图路径：按曲率积分出俯视轨迹
const minimapPoints = [];

// ---------- 流程 ----------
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
  socket = new WebSocket(`${scheme}//${location.host}/initiald/ws`);
  socket.addEventListener('open', () => {
    state.connected = true;
    $('startBtn').disabled = false;
    $('startBtn').textContent = '开始比赛';
    if (startRequested) { startRequested = false; requestRace(); }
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
  if (message.t === 'race') {
    state.raceId = message.raceId;
    resetRace();
    state.mode = 'countdown';
    state.countdown = 3.6;
    $('startScreen').hidden = true;
    $('resultScreen').hidden = true;
    $('raceHud').hidden = false;
    $('countdown').hidden = false;
    updateCountdownLabel();
    if (state.phone && viewH > viewW) toast('手机横屏游玩视野更宽');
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
    if (state.mode === 'idle') $('startBtn').disabled = false;
    return;
  }
}

function requestRace() {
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

function finishRace() {
  state.mode = 'done';
  state.speed = 0;
  state.drifting = false;
  const timeMs = Math.round(state.elapsed * 1000);
  const drift = Math.round(state.driftScore);
  const rank = computeFinalRank(timeMs);
  state.rank = rank;
  $('countdown').hidden = true;
  $('raceHud').hidden = true;
  $('resultScreen').hidden = false;
  $('resultRank').textContent = `第 ${rank} 名`;
  $('resultRank').dataset.rank = String(rank);
  $('resultRankSmall').textContent = `${rank}/4`;
  $('resultTime').textContent = formatTime(timeMs);
  $('resultDrift').textContent = String(drift);
  $('resultReward').textContent = '结算中…';
  $('resultNote').textContent = '';
  $('againBtn').disabled = true;
  state.lastResult = { timeMs, rank, drift };
  const best = loadBest();
  $('resultBest').textContent = best ? `最佳 ${formatTime(best.time)}` : '最佳 --';
  if (!send({ t: 'finish', raceId: state.raceId, timeMs, rank, drift })) {
    $('resultReward').textContent = '连接已断开';
    $('resultNote').textContent = '本局金币未结算，请检查网络后重跑。';
  }
  setTimeout(() => { $('againBtn').disabled = false; }, 1200);
  updateAudio();
}

function computeFinalRank(timeMs) {
  let rank = 1;
  for (const rival of state.rivals) if (timeMs / 1000 > rival.finish) rank++;
  return rank;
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
  $('resultNote').textContent = reward.message
    || (delta > 0
      ? `名次奖励 ${reward.base} + 漂移奖励 ${reward.driftBonus}`
      : '登录后才能领取金币。');
  // 只有服务端认可的成绩才写入本地最佳
  const result = state.lastResult;
  if (result) {
    const best = loadBest();
    if (!best || result.timeMs < best.time) {
      saveBest({ time: result.timeMs, rank: result.rank, drift: result.drift });
      $('resultBest').textContent = '新纪录';
      updateStartBest();
    }
  }
}

function loadBest() {
  try {
    const raw = JSON.parse(localStorage.getItem('initiald.best') || 'null');
    return raw && Number.isFinite(raw.time) ? raw : null;
  } catch { return null; }
}
function saveBest(value) {
  try { localStorage.setItem('initiald.best', JSON.stringify(value)); } catch { /* 隐私模式忽略 */ }
}

function updateStartBest() {
  const best = loadBest();
  $('startBest').textContent = best ? `最佳成绩 ${formatTime(best.time)} · 第 ${best.rank} 名` : '';
}

// ---------- 主循环 ----------
let lastFrame = performance.now();

function frame(now) {
  const dt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;
  update(dt);
  render();
  updateHud();
  if (audio.ctx) updateAudio();
  requestAnimationFrame(frame);
}

// ---------- 启动 ----------
buildTrack();
buildMinimap();
bindUi();
connect();
requestAnimationFrame(frame);
updateHud();
$('startBtn').disabled = true;
$('startBtn').textContent = '连接中…';

function buildMinimap() {
  let heading = Math.PI / 2;
  let x = 0;
  let y = 0;
  const raw = [];
  for (let i = 0; i < segments.length; i += 4) {
    raw.push({ x, y });
    const curve = segments[i].curve;
    heading += curve * 0.012;
    x += Math.cos(heading) * 4;
    y += Math.sin(heading) * 4;
  }
  const xs = raw.map(p => p.x);
  const ys = raw.map(p => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const span = Math.max(spanX, spanY);
  for (const p of raw) {
    minimapPoints.push({
      x: (p.x - minX) / span + (1 - spanX / span) / 2,
      y: (p.y - minY) / span + (1 - spanY / span) / 2,
    });
  }
}

function bindUi() {
  bindTouch('btnLeft', 'left');
  bindTouch('btnRight', 'right');
  bindTouch('btnBrake', 'brake');
  bindTouch('btnDrift', 'drift');

  $('startBtn').addEventListener('click', () => { initAudio(); requestRace(); });
  $('againBtn').addEventListener('click', () => { initAudio(); requestRace(); });
  $('soundBtn').addEventListener('click', () => { initAudio(); toggleSound(); });

  // 分段刻度直接按赛道比例生成
  const marks = $('sectorMarks');
  for (const sector of sectors) {
    const tick = document.createElement('i');
    tick.style.left = `${clamp(sector.at / trackLength, 0, 1) * 100}%`;
    marks.appendChild(tick);
  }
  updateStartBest();

  if (!state.phone) $('touchControls').hidden = true;
  else {
    $('touchControls').hidden = false;
    // 手机端把键位说明换成触控说明
    $('controlChips').innerHTML = '<span class="chip"><b>← →</b> 转向</span><span class="chip"><b>漂移</b> 过弯得分</span><span class="chip"><b>刹车</b> 减速</span>';
  }

  // 调试接口：仅供自动化验收使用
  window.__initiald = {
    state,
    input,
    start: requestRace,
    autopilot: on => { state.autopilot = !!on; },
    finishNow: () => { if (state.mode === 'racing') finishRace(); },
    sectorCount: sectors.length,
  };
}
