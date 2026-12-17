/* 静谧教堂：多人场景、移动落座与安静互动。所有文本插入前统一转义。 */
const $ = (id) => document.getElementById(id);
const world = $('world');
const seatLayer = $('seatLayer');
const playerLayer = $('playerLayer');
const sanctuary = $('sanctuary');
const modalMask = $('modalMask');
const modalBody = $('modalBody');

const ROWS = [65.8, 70.8, 76.1, 81.9, 88.1, 94.2];
const SEAT_X = [29.2, 38.0, 62.0, 70.8];
const SEATS = [];
ROWS.forEach((y, row) => SEAT_X.forEach((x, col) => SEATS.push({ id: row * 4 + col, x, y, row })));
const ROBES = 8;
const VERSES = [
  { text: '你们要安静，要知道我是神。', source: '诗篇 46:10' },
  { text: '凡劳苦担重担的人，可以到我这里来，我就使你们得安息。', source: '马太福音 11:28' },
  { text: '应当一无挂虑，只要凡事借着祷告、祈求和感谢，将你们所要的告诉神。', source: '腓立比书 4:6' },
  { text: '愿你赐我平安，如同清晨的光，安静而坚定。', source: '今日默想' },
  { text: '慈爱和诚实彼此相遇，公义和平安彼此相亲。', source: '诗篇 85:10' },
  { text: '你们要将一切的忧虑卸给神，因为他顾念你们。', source: '彼得前书 5:7' }
];
const CANDLE_NAMES = ['温暖烛光', '平安烛光', '思念烛光', '希望烛光'];

const state = {
  myId: null,
  players: [],
  candles: [],
  prayers: [],
  chat: [],
  coins: null,
  connected: false,
  tab: 'prayers',
  modal: null,
  selectedColor: 0,
  offering: 10,
  offeringPending: false,
  mySeat: null,
  praying: false,
  target: null,
  lastMoveSent: 0,
  lastMove: null,
  lastFrame: performance.now(),
  reconnectTimer: null,
  audio: null
};
let ws = null;
let toastTimer = null;
let lastFocused = null;

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>'"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[ch]));
}
function formatTime(at) {
  try {
    return new Date(at).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  } catch { return ''; }
}
function me() { return state.players.find(p => p.id === state.myId) || null; }
function send(message) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(message));
    return true;
  }
  toast('尚未连接教堂，请稍候');
  return false;
}
function toast(text) {
  $('toast').textContent = text;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 2800);
}

/* ---------- 连接与消息 ---------- */
function connect() {
  clearTimeout(state.reconnectTimer);
  $('connection').classList.remove('online');
  $('connection').textContent = '正在连接教堂…';
  const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
  try { ws = new WebSocket(proto + location.host + '/church/ws'); }
  catch { scheduleReconnect(); return; }

  ws.onopen = () => { state.connected = true; };
  ws.onmessage = event => {
    let message;
    try { message = JSON.parse(event.data); } catch { return; }
    onMessage(message);
  };
  ws.onclose = () => {
    state.connected = false;
    $('connection').classList.remove('online');
    $('connection').textContent = '连接已断开，正在重新连接…';
    scheduleReconnect();
  };
  ws.onerror = () => { try { ws.close(); } catch { /* ignore */ } };
}
function scheduleReconnect() {
  clearTimeout(state.reconnectTimer);
  state.reconnectTimer = setTimeout(connect, 2200);
}
function onMessage(m) {
  switch (m.t) {
    case 'welcome':
      state.myId = m.id;
      state.players = Array.isArray(m.players) ? m.players : [];
      state.candles = Array.isArray(m.candles) ? m.candles : [];
      state.prayers = Array.isArray(m.prayers) ? m.prayers : [];
      state.chat = Array.isArray(m.chat) ? m.chat : [];
      if (typeof m.coins === 'number') state.coins = m.coins;
      state.connected = true;
      $('connection').classList.add('online');
      syncLocalFlags();
      renderSeats();
      renderPlayers(true);
      renderCandles();
      renderPrayerNotes();
      renderPanel();
      updateHUD();
      fetchCoins();
      break;
    case 'coins':
      if (Number.isFinite(m.coins)) state.coins = m.coins;
      updateHUD();
      break;
    case 'presence':
      state.players = Array.isArray(m.players) ? m.players : state.players;
      syncLocalFlags();
      renderSeats();
      renderPlayers(false);
      renderPanel();
      updateHUD();
      break;
    case 'move': {
      const player = state.players.find(p => p.id === m.id);
      if (player && Number.isFinite(m.x) && Number.isFinite(m.y)) {
        player.targetX = Math.max(.06, Math.min(.94, m.x));
        player.targetY = Math.max(.48, Math.min(.96, m.y));
      }
      break;
    }
    case 'pose': {
      const player = state.players.find(p => p.id === m.id);
      if (player) player.pose = m.pose === 'pray' ? 'pray' : 'idle';
      if (m.id === state.myId) state.praying = m.pose === 'pray';
      renderPlayers(false);
      updateHUD();
      break;
    }
    case 'chat':
      if (m.message) {
        state.chat.push(m.message);
        if (state.chat.length > 20) state.chat.shift();
        updateChatPreview();
        if (state.modal === 'chat') renderChatLog(true);
      }
      break;
    case 'candles':
      state.candles = Array.isArray(m.candles) ? m.candles : [];
      renderCandles();
      renderPanel();
      break;
    case 'prayers':
      state.prayers = Array.isArray(m.prayers) ? m.prayers : [];
      renderPrayerNotes();
      renderPanel();
      if (state.modal === 'prayers') renderPrayerList();
      break;
    case 'bell':
      playBell();
      toast(m.name ? `${m.name} 敲响了钟声，愿平安归于这里` : '钟声响起，愿平安归于这里');
      break;
    case 'toast':
      toast(m.text || '操作完成');
      if (state.offeringPending) {
        state.offeringPending = false;
        if (state.modal === 'offering') closeModal();
        fetchCoins();
      }
      break;
    case 'error':
      toast(m.message || '操作未完成');
      if (state.offeringPending) {
        state.offeringPending = false;
        if (state.modal === 'offering') renderOffering();
      }
      break;
    default:
      break;
  }
}
function syncLocalFlags() {
  const local = me();
  state.mySeat = local && Number.isInteger(local.seat) ? local.seat : null;
  state.praying = !!local && local.pose === 'pray';
  if (state.mySeat !== null) state.target = null;
}
async function fetchCoins() {
  try {
    const response = await fetch('/api/auth/me', { credentials: 'include' });
    if (!response.ok) return;
    const data = await response.json();
    if (data && typeof data.coins === 'number') {
      state.coins = data.coins;
      updateHUD();
    }
  } catch { /* 金币暂不可用不影响公共场景 */ }
}

/* ---------- 场景与角色 ---------- */
function isPortraitLayout() {
  return world.classList.contains('portrait');
}
function seatPosition(seat) {
  const s = SEATS[seat];
  if (!s) return { x: 50, y: 80 };
  // 竖屏采用 cover 构图，两侧会被裁切；座位同步收进可见的中央区域。
  if (isPortraitLayout()) {
    const xs = [36, 43, 57, 64];
    return { ...s, x: xs[s.id % 4] };
  }
  return s;
}
function layoutWorld() {
  const rect = sanctuary.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const scale = Math.max(rect.width / 1200, rect.height / 760);
  world.style.width = `${Math.round(1200 * scale)}px`;
  world.style.height = `${Math.round(760 * scale)}px`;
  world.classList.toggle('portrait', rect.width / rect.height < 1.05);
  renderSeats();
  renderPlayers(false);
  renderCandles();
  renderPrayerNotes();
}
function renderSeats() {
  seatLayer.textContent = '';
  for (const seat of SEATS) {
    const occupied = state.players.some(p => p.seat === seat.id);
    const button = document.createElement('button');
    button.className = 'seat-hit' + (occupied ? ' occupied' : ' available-mobile') + (state.mySeat === seat.id ? ' mine' : '');
    const pos = seatPosition(seat);
    button.style.left = pos.x + '%';
    button.style.top = pos.y + '%';
    button.dataset.seat = seat.id;
    button.setAttribute('aria-label', occupied ? `座位 ${seat.id + 1} 已有人` : `坐在第 ${seat.row + 1} 排座位 ${seat.id + 1}`);
    button.disabled = occupied;
    button.innerHTML = `<span class="seat-number">${seat.id + 1}</span>`;
    button.addEventListener('click', event => {
      event.stopPropagation();
      if (state.mySeat === seat.id) { standUp(); return; }
      if (send({ t: 'sit', seat: seat.id })) toast('正在落座…');
    });
    seatLayer.appendChild(button);
  }
}
function ensurePersonNode(player) {
  let node = playerLayer.querySelector(`[data-player="${CSS.escape(player.id)}"]`);
  if (node) return node;
  node = document.createElement('div');
  node.className = 'person';
  node.dataset.player = player.id;
  node.innerHTML = '<div class="person-body"><i class="person-head"></i></div><span class="nameplate"></span>';
  playerLayer.appendChild(node);
  return node;
}
function renderPlayers(resetPositions) {
  const alive = new Set(state.players.map(p => p.id));
  for (const node of playerLayer.querySelectorAll('.person')) {
    if (!alive.has(node.dataset.player)) node.remove();
  }
  for (const player of state.players) {
    if (!Number.isFinite(player.x)) player.x = .5;
    if (!Number.isFinite(player.y)) player.y = .78;
    if (player.seat !== null && Number.isInteger(player.seat)) {
      const pos = seatPosition(player.seat);
      player.x = pos.x / 100;
      player.y = pos.y / 100;
      player.targetX = player.x;
      player.targetY = player.y;
    } else if (!Number.isFinite(player.targetX)) {
      player.targetX = player.x;
      player.targetY = player.y;
    }
    if (resetPositions) {
      player.targetX = player.x;
      player.targetY = player.y;
    }
    const node = ensurePersonNode(player);
    const isLocal = player.id === state.myId;
    node.className = `person c${player.color % ROBES}${player.pose === 'pray' ? ' praying' : ''}${player.seat !== null ? ' seated' : ''}${isLocal ? ' local' : ''}`;
    node.querySelector('.nameplate').textContent = isLocal ? `${player.name}（我）` : player.name;
    positionPersonNode(node, player);
  }
}
function positionPersonNode(node, player) {
  const x = player.seat !== null && Number.isInteger(player.seat) ? seatPosition(player.seat).x / 100 : player.x;
  node.style.left = (x * 100) + '%';
  node.style.top = (player.y * 100) + '%';
  node.style.zIndex = String(Math.round(player.y * 1000));
}
function updatePlayers(now, dt) {
  for (const player of state.players) {
    if (player.id === state.myId && state.target && state.mySeat === null) {
      const dx = state.target.x - player.x;
      const dy = state.target.y - player.y;
      const distance = Math.hypot(dx, dy);
      if (distance < .006) {
        player.x = state.target.x;
        player.y = state.target.y;
        state.target = null;
        sendMove(player, true);
      } else {
        const speed = .20; // 每秒跨越舞台高度的比例
        const step = Math.min(distance, speed * dt);
        player.x += dx / distance * step;
        player.y += dy / distance * step;
        if (state.connected && now - state.lastMoveSent > 100) sendMove(player, false);
      }
      const node = ensurePersonNode(player);
      positionPersonNode(node, player);
    } else if (player.id !== state.myId && player.targetX !== undefined) {
      const dx = player.targetX - player.x;
      const dy = player.targetY - player.y;
      const distance = Math.hypot(dx, dy);
      if (distance > .001) {
        const step = Math.min(distance, .24 * dt);
        player.x += dx / distance * step;
        player.y += dy / distance * step;
        const node = ensurePersonNode(player);
        positionPersonNode(node, player);
      }
    }
  }
}
function sendMove(player, force) {
  const now = performance.now();
  if (!force && now - state.lastMoveSent < 100) return;
  state.lastMoveSent = now;
  const x = Math.round(player.x * 1000) / 1000;
  const y = Math.round(player.y * 1000) / 1000;
  if (!force && state.lastMove && Math.hypot(x - state.lastMove.x, y - state.lastMove.y) < .004) return;
  state.lastMove = { x, y };
  send({ t: 'move', x, y });
}
function walkTo(event) {
  if (!state.connected || event.target.closest('button, .person, .modal')) return;
  if (state.mySeat !== null) {
    send({ t: 'sit', seat: null });
    state.mySeat = null;
  }
  if (state.praying) {
    state.praying = false;
    send({ t: 'pray', active: false });
  }
  const rect = world.getBoundingClientRect();
  const x = (event.clientX - rect.left) / rect.width;
  const y = (event.clientY - rect.top) / rect.height;
  if (x < .07 || x > .93 || y < .49 || y > .965) return;
  const player = me();
  if (!player) return;
  player.seat = null;
  state.target = { x: Math.max(.07, Math.min(.93, x)), y: Math.max(.49, Math.min(.965, y)) };
  const marker = document.createElement('div');
  marker.className = 'move-marker';
  marker.style.left = (state.target.x * 100) + '%';
  marker.style.top = (state.target.y * 100) + '%';
  world.appendChild(marker);
  setTimeout(() => marker.remove(), 1200);
}
function standUp() {
  if (state.mySeat === null) { toast('你已经站着了，点击地面可以走动'); return; }
  if (send({ t: 'sit', seat: null })) toast('已起身，可沿中央通道安静走动');
}
function togglePray() {
  const next = !state.praying;
  if (send({ t: 'pray', active: next })) {
    state.praying = next;
    const player = me();
    if (player) player.pose = next ? 'pray' : 'idle';
    renderPlayers(false);
    updateHUD();
    if (next) toast('安静片刻，愿你心得安息');
  }
}
function findNearestSeat() {
  const player = me();
  if (!player) return 0;
  let best = null;
  for (const seat of SEATS) {
    if (state.players.some(p => p.seat === seat.id)) continue;
    const distance = Math.hypot(seat.x / 100 - player.x, seat.y / 100 - player.y);
    if (!best || distance < best.distance) best = { ...seat, distance };
  }
  return best ? best.id : null;
}

/* ---------- 蜡烛与心愿的场景标记 ---------- */
function renderCandles() {
  let layer = world.querySelector('.candle-layer');
  if (!layer) {
    layer = document.createElement('div');
    layer.className = 'candle-layer';
    world.appendChild(layer);
  }
  layer.textContent = '';
  state.candles.slice(-24).forEach((candle, index) => {
    const node = document.createElement('span');
    node.className = `votive c${candle.color}`;
    const angle = index * 2.399;
    const radius = 8 + Math.sqrt(index) * 1.45;
    const baseX = isPortraitLayout() ? 36 : 14.2;
    node.style.left = (baseX + Math.cos(angle) * radius * .62) + '%';
    node.style.top = (54.2 + Math.sin(angle) * radius * .28) + '%';
    node.title = `${escapeHTML(candle.name)} 点亮的烛光`;
    layer.appendChild(node);
  });
}
function renderPrayerNotes() {
  let layer = world.querySelector('.prayer-notes-layer');
  if (!layer) {
    layer = document.createElement('div');
    layer.className = 'prayer-notes-layer';
    world.appendChild(layer);
  }
  layer.textContent = '';
  state.prayers.slice(-5).forEach((prayer, index) => {
    const button = document.createElement('button');
    button.className = 'wall-note';
    button.style.left = ((isPortraitLayout() ? 62 : 82.8) + (index % 3) * 1.1) + '%';
    button.style.top = (47.2 + Math.floor(index / 3) * 4.1) + '%';
    button.style.setProperty('--tilt', `${index % 2 ? 3 : -3}deg`);
    button.textContent = prayer.text.slice(0, 18);
    button.title = '查看心愿墙';
    button.addEventListener('click', event => { event.stopPropagation(); openModal('prayers'); });
    layer.appendChild(button);
  });
}

/* ---------- 侧栏与 HUD ---------- */
function updateHUD() {
  $('onlineCount').textContent = String(state.players.length || 1);
  $('coins').textContent = state.coins === null ? '--' : String(state.coins);
  $('prayBtn').classList.toggle('active', state.praying);
  $('prayBtn').querySelector('span').textContent = state.praying ? '结束祈祷' : '祈祷';
  $('standBtn').classList.toggle('active', state.mySeat !== null);
  $('standBtn').querySelector('span').textContent = state.mySeat !== null ? '起身' : '落座';
  document.querySelectorAll('.panel-tabs button').forEach(button => {
    const active = button.dataset.tab === state.tab;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', active ? 'true' : 'false');
  });
}
function updateChatPreview() {
  const last = state.chat[state.chat.length - 1];
  $('chatPreview').textContent = last ? `${last.name}：${last.text}` : '和身边的人说句话';
}
function renderPanel() {
  const list = $('panelList');
  if (state.tab === 'prayers') {
    if (!state.prayers.length) {
      list.innerHTML = '<div class="empty-state"><svg><use href="#i-heart"/></svg><br>还没有心愿<br>留下第一份安静的祈愿</div>';
    } else {
      list.innerHTML = state.prayers.slice().reverse().map(prayer => `
        <article class="prayer-card">
          <p>${escapeHTML(prayer.text)}</p>
          <div class="prayer-meta"><span>${escapeHTML(prayer.name)}</span><time>${formatTime(prayer.at)}</time>${prayer.mine ? '<span class="mine">我的</span>' : ''}</div>
        </article>`).join('');
    }
  } else if (state.tab === 'candles') {
    if (!state.candles.length) {
      list.innerHTML = '<div class="empty-state"><svg><use href="#i-candle"/></svg><br>烛台还未点亮<br>为平安点一支蜡烛</div>';
    } else {
      list.innerHTML = state.candles.slice().reverse().map(candle => `
        <article class="candle-card"><i class="candle-dot"></i><div><p>${escapeHTML(candle.name)} · ${CANDLE_NAMES[candle.color] || '平安烛光'}</p><time>${formatTime(candle.at)}</time></div></article>`).join('');
    }
  } else {
    list.innerHTML = state.players.map(player => `
      <article class="person-card"><span class="person-avatar">${escapeHTML(player.name.slice(0, 1))}</span><div><strong>${escapeHTML(player.name)}${player.id === state.myId ? '（我）' : ''}</strong><small>${player.pose === 'pray' ? '正在安静祈祷' : player.seat !== null ? '正在座位上休憩' : '在教堂中'}</small></div></article>`).join('') || '<div class="empty-state">暂无信众</div>';
  }
  updateChatPreview();
  updateHUD();
}

/* ---------- 弹窗 ---------- */
const MODAL_META = {
  candle: ['点一支蜡烛', 'LIGHT A CANDLE'],
  prayers: ['心愿墙', 'PRAYER WALL'],
  scripture: ['经文与默想', 'SCRIPTURE'],
  chat: ['安静交流', 'FELLOWSHIP'],
  offering: ['自愿奉献', 'OFFERING'],
  seats: ['选择座位', 'TAKE A SEAT']
};
function openModal(type) {
  state.modal = type;
  const meta = MODAL_META[type] || ['教堂', 'SANCTUARY'];
  $('modalTitle').textContent = meta[0];
  $('modalEyebrow').textContent = meta[1];
  modalMask.querySelector('.modal').classList.toggle('wide', type === 'prayers' || type === 'chat' || type === 'scripture');
  lastFocused = document.activeElement;
  modalMask.hidden = false;
  renderModal();
  document.body.style.overflow = 'hidden';
  setTimeout(() => {
    const autofocus = modalBody.querySelector('textarea, input[type="text"]');
    (autofocus || $('modalClose')).focus({ preventScroll: true });
  }, 60);
}
function closeModal() {
  modalMask.hidden = true;
  state.modal = null;
  modalBody.textContent = '';
  if (lastFocused && lastFocused.isConnected) lastFocused.focus({ preventScroll: true });
}
function renderModal() {
  if (!state.modal) return;
  if (state.modal === 'candle') renderCandle();
  else if (state.modal === 'prayers') renderPrayerList();
  else if (state.modal === 'scripture') renderScriptureList();
  else if (state.modal === 'reading') renderReading(state.readingIndex || 0);
  else if (state.modal === 'chat') renderChat();
  else if (state.modal === 'offering') renderOffering();
  else if (state.modal === 'seats') renderSeatPicker();
}
function renderCandle() {
  modalBody.innerHTML = `
    <p class="modal-intro">烛光象征盼望与思念。选择一份心意，在烛台前静静点亮。</p>
    <div class="color-options">${CANDLE_NAMES.map((name, i) => `<button class="color-option ${state.selectedColor === i ? 'selected' : ''}" data-color="${i}"><i></i><span>${name}</span></button>`).join('')}</div>
    <div class="form-actions"><button class="secondary-btn" data-close>稍后</button><button class="primary-btn" id="confirmCandle"><svg><use href="#i-candle"/></svg>点亮烛光</button></div>`;
  modalBody.querySelectorAll('[data-color]').forEach(button => button.addEventListener('click', () => {
    state.selectedColor = Number(button.dataset.color);
    modalBody.querySelectorAll('[data-color]').forEach(b => b.classList.toggle('selected', b === button));
  }));
  $('confirmCandle').addEventListener('click', () => {
    if (send({ t: 'candle', color: state.selectedColor })) {
      closeModal();
      toast('烛光已点亮，愿平安与你同在');
    }
  });
}
function prayerFormHTML() {
  return `
    <form id="prayerForm">
      <label class="field-label" for="prayerText">写下你的心愿或感谢</label>
      <textarea id="prayerText" maxlength="100" placeholder="愿家人平安，愿心中有光…" required></textarea>
      <span class="char-count"><b id="prayerCount">0</b>/100</span>
      <label class="check-row"><input type="checkbox" id="prayerAnon">以匿名访客显示</label>
      <div class="form-actions"><button type="submit" class="primary-btn">留下心愿</button></div>
    </form>`;
}
function renderPrayerList() {
  modalBody.innerHTML = `
    <p class="modal-intro">这些心愿由来到教堂的人共同留下。请以温柔与尊重对待每一份祈愿。</p>
    <div id="modalPrayerList">${state.prayers.length ? state.prayers.slice().reverse().map(prayer => `
      <article class="prayer-card" data-prayer-id="${escapeHTML(prayer.id)}">
        <p>${escapeHTML(prayer.text)}</p>
        <div class="prayer-meta"><span>${escapeHTML(prayer.name)}</span><time>${formatTime(prayer.at)}</time>${prayer.mine ? `<span class="mine">我的</span><button class="delete" data-delete-prayer="${escapeHTML(prayer.id)}" aria-label="删除我的心愿"><svg><use href="#i-trash"/></svg></button>` : ''}</div>
      </article>`).join('') : '<div class="empty-state">还没有心愿，愿你成为第一个留下祈愿的人。</div>'}</div>
    ${prayerFormHTML()}`;
  const text = $('prayerText');
  text.addEventListener('input', () => { $('prayerCount').textContent = String(Array.from(text.value).length); });
  $('prayerForm').addEventListener('submit', event => {
    event.preventDefault();
    const value = text.value.trim();
    if (!value) { toast('请先写下心愿'); return; }
    if (send({ t: 'prayer', text: value, anon: $('prayerAnon').checked })) {
      text.value = '';
      $('prayerCount').textContent = '0';
      toast('心愿已留下');
    }
  });
  modalBody.querySelectorAll('[data-delete-prayer]').forEach(button => button.addEventListener('click', () => {
    const id = button.dataset.deletePrayer;
    if (window.confirm('确定删除这条心愿吗？')) send({ t: 'removePrayer', id });
  }));
}
function renderScriptureList() {
  modalBody.innerHTML = `<p class="modal-intro">暂停片刻，选一段文字安静阅读。</p><div class="scripture-list">${VERSES.map((verse, i) => `
    <button class="scripture-item" data-reading="${i}"><strong>${escapeHTML(verse.source)}</strong><span>${escapeHTML(verse.text)}</span></button>`).join('')}</div>`;
  modalBody.querySelectorAll('[data-reading]').forEach(button => button.addEventListener('click', () => {
    state.readingIndex = Number(button.dataset.reading);
    state.modal = 'reading';
    $('modalTitle').textContent = '安静阅读';
    renderReading(state.readingIndex);
  }));
}
function renderReading(index) {
  const verse = VERSES[index] || VERSES[0];
  modalBody.innerHTML = `<div class="reading-view"><p>${escapeHTML(verse.text)}</p><footer>—— ${escapeHTML(verse.source)}</footer><div class="form-actions"><button class="secondary-btn" id="backScripture">返回经文列表</button><button class="primary-btn" id="readingPray">安静祈祷</button></div></div>`;
  $('backScripture').addEventListener('click', () => { state.modal = 'scripture'; $('modalTitle').textContent = '经文与默想'; renderScriptureList(); });
  $('readingPray').addEventListener('click', () => { closeModal(); if (!state.praying) togglePray(); });
}
function renderChat() {
  modalBody.innerHTML = `
    <p class="modal-intro">轻声交流，保持尊重。消息仅保留最近 20 条。</p>
    <div class="chat-log" id="chatLog"></div>
    <form class="chat-compose" id="chatForm"><input type="text" id="chatText" maxlength="80" placeholder="写下想说的话…" autocomplete="off"><button class="primary-btn" type="submit" aria-label="发送"><svg><use href="#i-send"/></svg></button></form>`;
  renderChatLog(true);
  $('chatForm').addEventListener('submit', event => {
    event.preventDefault();
    const input = $('chatText');
    const text = input.value.trim();
    if (!text) return;
    if (send({ t: 'chat', text })) input.value = '';
  });
}
function renderChatLog(scrollBottom) {
  const log = $('chatLog');
  if (!log) return;
  const nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 90;
  log.innerHTML = state.chat.length ? state.chat.map(message => `
    <div class="chat-message"><div class="chat-author">${escapeHTML(message.name)} · ${formatTime(message.at)}</div><p>${escapeHTML(message.text)}</p></div>`).join('') : '<div class="empty-state">安静的教堂里，还没有交流。<br>可以轻声说一句“愿你平安”。</div>';
  if (scrollBottom || nearBottom) log.scrollTop = log.scrollHeight;
}
function renderOffering() {
  const balance = state.coins === null ? '正在读取…' : `${state.coins} 金币`;
  modalBody.innerHTML = `
    <p class="modal-intro">奉献完全自愿，不包含任何游戏收益、返还或奖励。请量力而行。</p>
    <div class="offering-note">当前余额：<b id="offeringBalance">${balance}</b><br>奉献将用于支持教堂空间的维护（游戏内表现）。</div>
    <div class="amount-options">${[10, 50, 100].map(amount => `<button class="amount-option ${state.offering === amount ? 'selected' : ''}" data-amount="${amount}">${amount}<small>金币</small></button>`).join('')}</div>
    <div class="form-actions"><button class="secondary-btn" data-close>取消</button><button class="primary-btn" id="confirmOffering" ${state.offeringPending ? 'disabled' : ''}>${state.offeringPending ? '正在处理…' : `确认奉献 ${state.offering} 金币`}</button></div>`;
  modalBody.querySelectorAll('[data-amount]').forEach(button => button.addEventListener('click', () => {
    state.offering = Number(button.dataset.amount);
    renderOffering();
  }));
  $('confirmOffering').addEventListener('click', async () => {
    if (state.offeringPending) return;
    if (state.coins !== null && state.coins < state.offering) { toast('金币余额不足'); return; }
    state.offeringPending = true;
    renderOffering();
    const ok = send({ t: 'offering', amount: state.offering });
    if (!ok) { state.offeringPending = false; renderOffering(); return; }
    // 成功由 coins + toast 消息确认；若网关扣款失败，error 会恢复按钮。
    setTimeout(() => {
      if (state.offeringPending) {
        state.offeringPending = false;
        if (state.modal === 'offering') renderOffering();
      }
    }, 12000);
  });
}
function renderSeatPicker() {
  modalBody.innerHTML = `<p class="modal-intro">选择一个空座位。也可以直接点击场景中的座位。</p><div class="scripture-list">${ROWS.map((_, row) => {
    const first = row * 4;
    return `<button class="scripture-item" data-row-seat="${first}"><strong>第 ${row + 1} 排</strong><span>${SEATS.slice(first, first + 4).map(s => state.players.some(p => p.seat === s.id) ? '已有人' : `座位 ${s.id + 1} 空闲`).join(' · ')}</span></button>`;
  }).join('')}</div>`;
  modalBody.querySelectorAll('[data-row-seat]').forEach(button => button.addEventListener('click', () => {
    const first = Number(button.dataset.rowSeat);
    const available = SEATS.slice(first, first + 4).find(s => !state.players.some(p => p.seat === s.id));
    if (!available) { toast('这一排已坐满'); return; }
    if (send({ t: 'sit', seat: available.id })) { closeModal(); toast('正在落座…'); }
  }));
}

/* ---------- 钟声（WebAudio 合成，无需外部音频） ---------- */
function ensureAudio() {
  if (state.audio) {
    if (state.audio.state === 'suspended') state.audio.resume().catch(() => {});
    return state.audio;
  }
  const Context = window.AudioContext || window.webkitAudioContext;
  if (!Context) return null;
  try { state.audio = new Context(); } catch { return null; }
  return state.audio;
}
function playBell() {
  const context = ensureAudio();
  if (!context) return;
  const now = context.currentTime;
  [523.25, 783.99, 1046.5].forEach((frequency, index) => {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = index === 0 ? 'sine' : 'triangle';
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(index === 0 ? .13 : .035, now + .018);
    gain.gain.exponentialRampToValueAtTime(.0001, now + 3.8 - index * .4);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(now);
    oscillator.stop(now + 4);
  });
}

/* ---------- 事件绑定 ---------- */
sanctuary.addEventListener('click', walkTo);
document.querySelectorAll('[data-action]').forEach(button => button.addEventListener('click', () => {
  ensureAudio();
  const action = button.dataset.action;
  if (action === 'pray') togglePray();
  else if (action === 'stand') {
    if (state.mySeat !== null) standUp();
    else {
      const seat = findNearestSeat();
      if (seat === null) toast('目前没有空座位');
      else if (send({ t: 'sit', seat })) toast('正在落座…');
    }
  } else if (action === 'candle') openModal('candle');
  else if (action === 'scripture') openModal('scripture');
  else if (action === 'prayers') openModal('prayers');
  else if (action === 'chat') openModal('chat');
  else if (action === 'offering') openModal('offering');
}));
$('candleHotspot').addEventListener('click', event => { event.stopPropagation(); openModal('candle'); });
$('wallHotspot').addEventListener('click', event => { event.stopPropagation(); openModal('prayers'); });
$('bookHotspot').addEventListener('click', event => { event.stopPropagation(); openModal('scripture'); });
$('bellBtn').addEventListener('click', () => { ensureAudio(); if (send({ t: 'bell' })) toast('钟声传向远方…'); });
$('openChat').addEventListener('click', () => openModal('chat'));
document.querySelectorAll('.panel-tabs button').forEach(button => button.addEventListener('click', () => {
  state.tab = button.dataset.tab;
  renderPanel();
}));
$('modalClose').addEventListener('click', closeModal);
modalMask.addEventListener('click', event => {
  if (event.target === modalMask || event.target.closest('[data-close]')) closeModal();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !modalMask.hidden) closeModal();
  if (event.key === 'Tab' && !modalMask.hidden) {
    const focusable = Array.from(modalMask.querySelectorAll('button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex="0"]')).filter(el => el.offsetParent !== null);
    if (!focusable.length) { event.preventDefault(); $('modalClose').focus(); return; }
    const first = focusable[0], last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }
});
document.addEventListener('pointerdown', ensureAudio, { once: true, passive: true });
document.addEventListener('visibilitychange', () => { if (!document.hidden && (!ws || ws.readyState > 1)) connect(); });

// 每日经文按日期选择，避免每次刷新都变化。
const dayIndex = Math.floor(Date.now() / 86400000) % VERSES.length;
$('dailyVerse').textContent = VERSES[dayIndex].text;
$('verseSource').textContent = VERSES[dayIndex].source;

// 自动全屏：保留用户手势兜底，不强制横屏。
(function autoFullscreen() {
  if (!matchMedia('(pointer: coarse)').matches || innerWidth > 900 || !document.documentElement.requestFullscreen) return;
  let tried = false;
  function enter() {
    if (tried || document.fullscreenElement) return;
    tried = true;
    const promise = document.documentElement.requestFullscreen();
    if (promise && promise.catch) promise.catch(() => {});
  }
  document.addEventListener('touchend', enter, { capture: true, passive: true, once: true });
  enter();
})();

function frame(now) {
  const dt = Math.min(.05, Math.max(.001, (now - state.lastFrame) / 1000));
  state.lastFrame = now;
  updatePlayers(now, dt);
  requestAnimationFrame(frame);
}

if (new URLSearchParams(location.search).has('debug')) {
  window.__church = {
    state, SEATS,
    send, openModal, closeModal,
    players: () => state.players,
    seat: id => send({ t: 'sit', seat: id }),
    pray: active => send({ t: 'pray', active }),
    toast
  };
}
renderSeats();
renderPlayers(true);
renderPanel();
updateHUD();
updateChatPreview();
layoutWorld();
if (window.ResizeObserver) new ResizeObserver(layoutWorld).observe(sanctuary);
else window.addEventListener('resize', layoutWorld);
connect();
requestAnimationFrame(frame);
