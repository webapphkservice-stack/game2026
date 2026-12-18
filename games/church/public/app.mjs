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
  { text: '慈爱和诚实彼此相遇，公义和平安彼此相亲。', source: '诗篇 85:10' },
  { text: '你们要将一切的忧虑卸给神，因为他顾念你们。', source: '彼得前书 5:7' },
  { text: '耶和华是我的牧者，我必不至缺乏。他使我躺卧在青草地上，领我在可安歇的水边。', source: '诗篇 23:1-2' },
  { text: '但那等候耶和华的必从新得力。他们必如鹰展翅上腾，奔跑却不困倦，行走却不疲乏。', source: '以赛亚书 40:31' },
  { text: '我必安然躺下睡觉，因为独有你耶和华使我安然居住。', source: '诗篇 4:8' },
  { text: '我留下平安给你们，我将我的平安赐给你们。你们心里不要忧愁，也不要胆怯。', source: '约翰福音 14:27' },
  { text: '使人和睦的人有福了，因为他们必称为神的儿子。', source: '马太福音 5:9' },
  { text: '我要向山举目，我的帮助从何而来？我的帮助从造天地的耶和华而来。', source: '诗篇 121:1-2' },
  { text: '如今常存的有信、有望、有爱，这三样其中最大的是爱。', source: '哥林多前书 13:13' },
  { text: '耶和华靠近伤心的人，拯救灵性痛悔的人。', source: '诗篇 34:18' },
  { text: '在指望中要喜乐，在患难中要忍耐，祷告要恒切。', source: '罗马书 12:12' },
  { text: '你不要害怕，因为我与你同在；不要惊惶，因为我是你的神。我必坚固你，我必帮助你。', source: '以赛亚书 41:10' },
  { text: '他的怒气不过是转眼之间，他的恩典乃是一生之久；一宿虽然有哭泣，早晨便必欢呼。', source: '诗篇 30:5' },
  { text: '圣灵所结的果子，就是仁爱、喜乐、和平、忍耐、恩慈、良善、信实、温柔、节制。', source: '加拉太书 5:22-23' },
  { text: '你的话是我脚前的灯，是我路上的光。', source: '诗篇 119:105' },
  { text: '爱里没有惧怕；爱既完全，就把惧怕除去。', source: '约翰一书 4:18' },
  { text: '不要为明天忧虑，因为明天自有明天的忧虑；一天的难处一天当就够了。', source: '马太福音 6:34' },
  { text: '住在至高者隐密处的，必住在全能者的荫下。他是我的避难所，是我的山寨，是我所倚靠的。', source: '诗篇 91:1-2' },
  { text: '凡事都有定期，天下万务都有定时。', source: '传道书 3:1' },
  { text: '只要你行公义，好怜悯，存谦卑的心，与你的神同行。', source: '弥迦书 6:8' },
  { text: '愿清晨的光照在你的窗前，愿你今日所遇皆温柔，所行皆安心。', source: '今日默想' },
  { text: '愿你在疲乏时得歇息，在迷惘时见微光，在孤独时被记得。', source: '今日默想' },
  { text: '愿你的心如同烛火，不喧哗，却足以照亮身旁的一小片黑夜。', source: '今日默想' }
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
  audio: null,
  room: null,
  roomChatDraft: '',
  ceremonyType: 'wedding',
  participantDraft: [],
  lastRoomStage: null,
  lastCeremonyKey: null,
  pendingInvite: new URLSearchParams(location.search).get('room') || '',
  pendingMessages: [],
  openCeremonyOnNextState: false,
  selectedReading: 0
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
  // 仅缓存建房/加入，避免断线时把移动、重复动作等旧消息一并补发。
  if (message && (message.t === 'createRoom' || message.t === 'joinRoom')) {
    if (message.t === 'joinRoom') state.pendingMessages = state.pendingMessages.filter(item => item.t !== 'joinRoom');
    state.pendingMessages.push({ ...message });
    toast('正在连接，连接后自动进入房间…');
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

  ws.onopen = () => {
    state.connected = true;
    const pending = state.pendingMessages.splice(0);
    for (const message of pending) send(message);
  };
  ws.onmessage = event => {
    let message;
    try { message = JSON.parse(event.data); } catch { return; }
    onMessage(message);
  };
  ws.onclose = () => {
    state.connected = false;
    if (state.room?.code) state.pendingInvite = state.room.code;
    state.room = null;
    updateRoomHUD();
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
      state.room = m.room || null;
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
      if (state.room) handleRoomState(state.room, true);
      else if (state.pendingInvite) {
        const code = state.pendingInvite.trim().toUpperCase();
        state.pendingInvite = '';
        send({ t: 'joinRoom', code });
      }
      break;
    case 'room_state':
      handleRoomState(m.room, false);
      break;
    case 'room_left':
      state.room = null;
      state.pendingInvite = '';
      state.roomChatDraft = '';
      state.lastRoomStage = null;
      try {
        const url = new URL(location.href);
        url.searchParams.delete('room');
        history.replaceState(null, '', url);
      } catch { /* ignore */ }
      updateRoomHUD();
      if (state.modal === 'room' || state.modal === 'ceremony') openModal('roomHome');
      break;
    case 'ritual':
      playRitualEffect(m.effect, m.type);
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
      renderCandles(true);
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
      state.openCeremonyOnNextState = false;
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
function ritualPosition(player) {
  const c = state.room?.ceremony;
  if (!c) return null;
  if (player.id === state.room.pastorId) return { x: .5, y: .455 };
  const index = c.participantIds.indexOf(player.id);
  if (index < 0) return null;
  if (c.type === 'wedding') return { x: index === 0 ? .455 : .545, y: .515 };
  return { x: .55, y: .515 };
}
function positionPersonNode(node, player) {
  const ritual = ritualPosition(player);
  const seatedX = player.seat !== null && Number.isInteger(player.seat) ? seatPosition(player.seat).x / 100 : player.x;
  const x = ritual ? ritual.x : seatedX;
  const y = ritual ? ritual.y : player.y;
  node.style.left = (x * 100) + '%';
  node.style.top = (y * 100) + '%';
  node.style.zIndex = String(Math.round(y * 1000));
  node.classList.toggle('at-altar', !!ritual);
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
// 蜡烛围着烛台摆放：越靠下表示越靠前，光线也更亮。
function candleAnchor() {
  return isPortraitLayout() ? { x: 42.5, y: 66 } : { x: 13.6, y: 67.5 };
}
function renderCandles(fresh) {
  let layer = world.querySelector('.candle-layer');
  if (!layer) {
    layer = document.createElement('div');
    layer.className = 'candle-layer';
    world.appendChild(layer);
  }
  layer.textContent = '';

  const anchor = candleAnchor();
  const portrait = isPortraitLayout();
  const total = state.candles.length;

  // 竖屏时教堂左侧烛台被裁切，补一个 CSS 绘制的烛台，蜡烛才不是悬空的。
  if (portrait) {
    const stand = document.createElement('span');
    stand.className = 'candle-stand';
    stand.style.left = anchor.x + '%';
    stand.style.top = (anchor.y + 5.8) + '%';
    stand.innerHTML = '<i></i>';
    layer.appendChild(stand);
  }

  const halo = document.createElement('span');
  halo.className = 'candle-halo' + (total ? ' lit' : '') + (fresh && total ? ' ignite' : '');
  halo.style.setProperty('--halo-strength', String(Math.min(.95, .34 + total * .035)));
  halo.style.left = anchor.x + '%';
  halo.style.top = anchor.y + '%';
  halo.style.width = portrait ? '24%' : '30%';
  halo.style.height = portrait ? '18%' : '34%';
  layer.appendChild(halo);

  const list = state.candles.slice(-24);
  list.forEach((candle, index) => {
    const node = document.createElement('span');
    node.className = `votive c${candle.color}` + (fresh && index === list.length - 1 ? ' fresh' : '');
    // 黄金角螺旋散布：数量少时不重叠，数量多时自然围成一圈。
    const angle = index * 2.39996;
    const radius = Math.sqrt(index + .5) * (portrait ? .95 : 1.02);
    const x = anchor.x + Math.cos(angle) * radius;
    const y = anchor.y + Math.sin(angle) * radius * .92;
    node.style.left = x + '%';
    node.style.top = y + '%';
    node.style.zIndex = String(Math.round(y * 10));
    // 越靠前的蜡烛越大，形成一点纵深。
    node.style.setProperty('--s', (0.86 + Math.max(0, Math.min(1, (y - anchor.y + 4.6) / 9.2)) * .34).toFixed(2));
    node.title = `${candle.name} 点亮的烛光`;
    node.innerHTML = '<i class="votive-glow"></i><i class="votive-wax"></i><i class="votive-flame"></i>';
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
  seats: ['选择座位', 'TAKE A SEAT'],
  roomHome: ['聚会房间', 'FELLOWSHIP ROOM'],
  room: ['聚会房间', 'FELLOWSHIP ROOM'],
  ceremonySetup: ['开始仪式', 'CEREMONY'],
  ceremony: ['仪式进行中', 'CEREMONY']
};
function openModal(type) {
  state.modal = type;
  const meta = MODAL_META[type] || ['教堂', 'SANCTUARY'];
  $('modalTitle').textContent = meta[0];
  $('modalEyebrow').textContent = meta[1];
  modalMask.querySelector('.modal').classList.toggle('wide', ['prayers', 'chat', 'scripture', 'room', 'roomHome', 'ceremony'].includes(type));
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
  else if (state.modal === 'roomHome') renderRoomHome();
  else if (state.modal === 'room') renderRoom();
  else if (state.modal === 'ceremonySetup') renderCeremonySetup();
  else if (state.modal === 'ceremony') renderCeremony();
}
function renderCandle() {
  const lit = state.candles.length;
  modalBody.innerHTML = `
    <p class="modal-intro">烛光象征盼望与思念。${lit ? `此刻烛台上已有 ${lit} 盏烛光在亮着。` : '为平安点起第一盏烛光吧。'}选择一份心意，在烛台前静静点亮。</p>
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
  modalBody.innerHTML = `<p class="modal-intro">暂停片刻，选一段文字安静阅读。共 ${VERSES.length} 段经文与默想。</p><div class="scripture-list">${VERSES.map((verse, i) => `
    <button class="scripture-item" data-reading="${i}"><strong>${escapeHTML(verse.source)}</strong><span>${escapeHTML(verse.text)}</span></button>`).join('')}</div>`;
  modalBody.querySelectorAll('[data-reading]').forEach(button => button.addEventListener('click', () => {
    state.readingIndex = Number(button.dataset.reading);
    state.modal = 'reading';
    $('modalTitle').textContent = '安静阅读';
    renderReading(state.readingIndex);
  }));
}
function renderReading(index) {
  state.readingIndex = index;
  const verse = VERSES[index] || VERSES[0];
  const hasPrev = index > 0;
  const hasNext = index < VERSES.length - 1;
  modalBody.innerHTML = `<div class="reading-view"><p>${escapeHTML(verse.text)}</p><footer>—— ${escapeHTML(verse.source)}</footer>
    <div class="form-actions">${hasPrev ? '<button class="secondary-btn" id="prevReading">上一段</button>' : ''}<button class="secondary-btn" id="backScripture">返回经文列表</button>${hasNext ? '<button class="secondary-btn" id="nextReading">下一段</button>' : ''}<button class="primary-btn" id="readingPray">安静祈祷</button></div></div>`;
  $('backScripture').addEventListener('click', () => { state.modal = 'scripture'; $('modalTitle').textContent = '经文与默想'; renderScriptureList(); });
  $('prevReading')?.addEventListener('click', () => renderReading(index - 1));
  $('nextReading')?.addEventListener('click', () => renderReading(index + 1));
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

/* ---------- 聚会房间与仪式 ---------- */
const STAGE_LABELS = {
  consent: '确认意愿', vows: '写下誓词', rings: '交换戒指', water: '洗礼滴水', blessing: '送上祝福', complete: '仪式完成'
};
const STAGE_ORDER = ['consent', 'vows', 'rings', 'water', 'blessing', 'complete'];
const CEREMONY_NAMES = { wedding: '婚礼', baptism: '洗礼祝福' };

function roomMember(id) { return state.room?.members.find(m => m.id === id) || null; }
function roomName(id) { return roomMember(id)?.name || (id === state.myId ? '我' : '访客'); }
function amIHost() { return !!state.room && state.room.hostId === state.myId; }
function amIPastor() { return !!state.room && state.room.pastorId === state.myId; }
function myParticipation() {
  const c = state.room?.ceremony;
  return c && c.participantIds.includes(state.myId) ? c : null;
}
function isCeremonyActive(c) { return !!c && c.stage !== 'complete'; }
function canManageCeremony() { return amIHost() || amIPastor(); }
function ceremonyNeedsMyAction(c) {
  if (!c || c.stage === 'complete') return false;
  const participant = c.participantIds.includes(state.myId);
  const pastor = state.myId === state.room?.pastorId;
  if (c.stage === 'consent') return participant && !c.consents.includes(state.myId);
  if (c.stage === 'vows') return participant && !c.vows.some(v => v.id === state.myId);
  if (c.stage === 'rings') return participant && !c.rings.includes(state.myId);
  if (c.stage === 'water') return pastor;
  if (c.stage === 'blessing') return pastor;
  return false;
}
function ceremonyProgress(c) {
  if (!c) return '';
  return JSON.stringify({
    stage: c.stage,
    consents: c.consents,
    vows: (c.vows || []).map(v => [v.id, v.text]),
    rings: c.rings,
    water: c.water,
    blessing: c.blessing
  });
}
function roomInviteUrl(code) { return `${location.origin}${location.pathname}?room=${encodeURIComponent(code)}`; }
function updateRoomHUD() {
  const room = state.room;
  $('roomPill').hidden = !room;
  $('roomBtn').classList.toggle('active', !!room);
  $('roomBtnLabel').textContent = room ? '房间' : '聚会';
  if (!room) {
    $('ritualBanner').hidden = true;
    return;
  }
  $('roomCodeLabel').textContent = room.code;
  const c = room.ceremony;
  $('roomStageLabel').textContent = c ? (CEREMONY_NAMES[c.type] + ' · ' + STAGE_LABELS[c.stage]) : `${room.members.length} 位成员`;
  const banner = $('ritualBanner');
  if (c) {
    banner.hidden = false;
    $('ritualTitle').textContent = c.type === 'wedding' ? '婚礼仪式' : '洗礼祝福';
    $('ritualCaption').textContent = `${STAGE_LABELS[c.stage]} · ${c.participantIds.map(roomName).join('、')}`;
    $('ritualSymbol').textContent = c.type === 'wedding' ? '♡' : '✦';
  } else banner.hidden = true;
}
function handleRoomState(room, initial) {
  if (!room || !Array.isArray(room.members)) return;
  const previous = state.room;
  const previousHadCeremony = !!previous?.ceremony;
  const previousStage = previous?.ceremony?.stage || null;
  const previousKey = previous?.ceremony ? `${previous.ceremony.startedAt}:${previous.ceremony.stage}` : null;
  const previousProgress = previous?.ceremony ? ceremonyProgress(previous.ceremony) : '';
  const c = room.ceremony;
  const justJoinedRoom = !previous && (!state.modal || state.modal === 'roomHome');
  state.room = room;
  renderPlayers(false);
  updateRoomHUD();
  if (justJoinedRoom && !c) openModal('room');
  try {
    const url = new URL(location.href);
    url.searchParams.set('room', room.code);
    history.replaceState(null, '', url);
  } catch { /* 隐私模式下可忽略地址栏更新 */ }

  const nextKey = c ? `${c.startedAt}:${c.stage}` : null;
  if (state.openCeremonyOnNextState && c) {
    state.openCeremonyOnNextState = false;
    openModal('ceremony');
  } else if (c && nextKey !== previousKey && ceremonyNeedsMyAction(c) && state.modal !== 'ceremonySetup') {
    openModal('ceremony');
  }
  // 无本人待办时不强制打断浏览；顶部横幅始终可回到仪式。

  if (state.modal === 'room') {
    // 仅聊天变化时局部追加记录，避免重绘整个面板导致按钮点击落空。
    const structureChanged = !previous || previous.hostId !== room.hostId || previous.pastorId !== room.pastorId ||
      previous.ceremony !== room.ceremony && (!!previous.ceremony !== !!c || previous.ceremony?.stage !== c?.stage) ||
      previous.members.length !== room.members.length ||
      previous.members.some((m, i) => m.id !== room.members[i]?.id || m.host !== room.members[i]?.host || m.pastor !== room.members[i]?.pastor);
    if (!structureChanged && $('roomChatLog')) updateRoomChatLog();
    else renderRoom();
  } else if (state.modal === 'ceremony') {
    if (!c) {
      state.vowDraft = '';
      state.blessingDraft = '';
      openModal('room');
      toast('本次仪式已结束或取消');
    } else if (previousStage !== c.stage || previousProgress !== ceremonyProgress(c)) {
      const active = document.activeElement;
      const typing = active && ['TEXTAREA', 'INPUT'].includes(active.tagName);
      if (!typing || previousStage !== c.stage) renderCeremony();
    }
  }
  if (previousHadCeremony && !c) {
    state.vowDraft = '';
    state.blessingDraft = '';
  }
}
function leaveRoom() {
  if (!state.room) { closeModal(); return; }
  if (isCeremonyActive(state.room.ceremony) && myParticipation()) {
    if (!window.confirm('你正在参与仪式。离开会取消本次仪式，确定离开吗？')) return;
  }
  send({ t: 'leaveRoom' });
}
function copyRoomCode() {
  if (!state.room) return;
  const text = roomInviteUrl(state.room.code);
  const done = () => toast('邀请链接已复制，发给朋友即可加入');
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
  } else fallbackCopy(text, done);
}
function fallbackCopy(text, done) {
  const input = document.createElement('textarea');
  input.value = text;
  input.style.position = 'fixed';
  input.style.opacity = '0';
  document.body.appendChild(input);
  input.select();
  try { document.execCommand('copy'); done(); } catch { toast('请手动复制房间码：' + state.room.code); }
  input.remove();
}
function renderRoomHome() {
  const invite = (state.pendingInvite || new URLSearchParams(location.search).get('room') || '').toUpperCase();
  modalBody.innerHTML = `
    <p class="modal-intro">创建一个私人聚会房间，把 6 位房间码或邀请链接发给朋友。牧师可主持婚礼与洗礼祝福；房间最多 12 人。</p>
    <div class="room-join-row"><input id="joinCode" type="text" maxlength="6" value="${escapeHTML(invite)}" placeholder="输入房间码" autocomplete="off" aria-label="6 位房间码"><button class="primary-btn" id="joinRoomBtn">加入</button></div>
    <div class="ceremony-notice">仪式是玩家之间的游戏内纪念与祝福，不具有法律效力，也不代表任何特定教派的正式圣事。</div>
    <div class="form-actions"><button class="secondary-btn" data-close>返回教堂</button><button class="primary-btn" id="createRoomBtn">创建聚会房间</button></div>`;
  $('createRoomBtn').addEventListener('click', () => send({ t: 'createRoom' }));
  const join = () => {
    const code = $('joinCode').value.trim().toUpperCase();
    if (code.length !== 6) { toast('请输入 6 位房间码'); return; }
    send({ t: 'joinRoom', code });
  };
  $('joinRoomBtn').addEventListener('click', join);
  $('joinCode').addEventListener('keydown', event => { if (event.key === 'Enter') join(); });
}
function updateRoomChatLog() {
  const log = $('roomChatLog');
  if (!log || !state.room) return;
  log.innerHTML = state.room.chat.length ? state.room.chat.map(message => `
    <div class="room-chat-line${message.system ? ' system' : ''}">${message.system ? escapeHTML(message.text) : `<b>${escapeHTML(message.name)}</b>${escapeHTML(message.text)}`}</div>`).join('') : '<div class="empty-state">房间里还很安静，和朋友打个招呼吧。</div>';
  log.scrollTop = log.scrollHeight;
}
function renderRoom() {
  const room = state.room;
  if (!room) { renderRoomHome(); return; }
  const c = room.ceremony;
  const canStart = amIPastor() && !isCeremonyActive(c);
  const canTransfer = amIHost() && (!c || c.stage === 'complete');
  modalBody.innerHTML = `
    <div class="room-code-box"><code>${escapeHTML(room.code)}</code><button id="copyInvite">复制邀请链接</button></div>
    <div class="room-members">${room.members.map(member => `
      <div class="room-member">
        <span class="person-avatar">${escapeHTML(member.name.slice(0, 1))}</span>
        <div class="member-name"><strong>${escapeHTML(member.name)}${member.id === state.myId ? '（我）' : ''}</strong><small>${member.host ? '房主' : member.pastor ? '主持牧师' : '访客'}</small></div>
        ${member.host ? '<span class="role-badge host">房主</span>' : ''}${member.pastor ? '<span class="role-badge">牧师</span>' : ''}
        ${canTransfer && !member.pastor ? `<button class="mini-btn" data-pastor="${escapeHTML(member.id)}">设为牧师</button>` : ''}
      </div>`).join('')}</div>
    ${c ? `<div class="ceremony-notice"><b>${CEREMONY_NAMES[c.type]} · ${STAGE_LABELS[c.stage]}</b><br>参与者：${c.participantIds.map(roomName).map(escapeHTML).join('、')}<div class="form-actions"><button class="primary-btn" id="openCeremony">${c.stage === 'complete' ? '查看纪念卡' : '进入仪式'}</button></div></div>` : ''}
    <div class="room-actions">
      ${canStart ? `<button class="primary-btn" id="startCeremony">${c ? '开始新仪式' : '主持仪式'}</button>` : ''}
      ${!amIPastor() && !c ? '<span class="ceremony-notice">房主尚未指定牧师；房主也可以亲自担任牧师。</span>' : ''}
      <button class="secondary-btn" id="leaveRoomBtn">离开房间</button>
    </div>
    <label class="field-label">房间交流</label>
    <div class="room-chat-log" id="roomChatLog"></div>
    <form class="room-chat-form" id="roomChatForm"><input id="roomChatInput" type="text" maxlength="80" placeholder="只对房间成员说…" value="${escapeHTML(state.roomChatDraft)}" autocomplete="off"><button class="primary-btn" type="submit">发送</button></form>`;
  updateRoomChatLog();
  $('copyInvite').addEventListener('click', copyRoomCode);
  $('leaveRoomBtn').addEventListener('click', leaveRoom);
  $('openCeremony')?.addEventListener('click', () => openModal('ceremony'));
  $('startCeremony')?.addEventListener('click', () => {
    state.ceremonyType = 'wedding';
    state.participantDraft = [];
    openModal('ceremonySetup');
  });
  modalBody.querySelectorAll('[data-pastor]').forEach(button => button.addEventListener('click', () => {
    send({ t: 'assignPastor', targetId: button.dataset.pastor });
  }));
  const input = $('roomChatInput');
  input.addEventListener('input', () => { state.roomChatDraft = input.value; });
  $('roomChatForm').addEventListener('submit', event => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    if (send({ t: 'roomChat', text })) { state.roomChatDraft = ''; input.value = ''; }
  });
}
function renderCeremonySetup() {
  const room = state.room;
  if (!room || !amIPastor()) { openModal('room'); return; }
  const count = state.ceremonyType === 'wedding' ? 2 : 1;
  if (!Array.isArray(state.participantDraft)) state.participantDraft = [];
  state.participantDraft = state.participantDraft.filter(id => room.members.some(m => m.id === id && id !== room.pastorId));
  modalBody.innerHTML = `
    <p class="modal-intro">选择仪式类型与参与者。仪式需要参与者本人确认；婚礼需要两位不同的参与者，洗礼需要一位候选人。</p>
    <div class="ceremony-type-grid">
      <button class="ceremony-type ${state.ceremonyType === 'wedding' ? 'selected' : ''}" data-type="wedding"><span class="ceremony-icon">♡</span><strong>婚礼</strong><small>双方确认、誓词、戒指与祝福</small></button>
      <button class="ceremony-type ${state.ceremonyType === 'baptism' ? 'selected' : ''}" data-type="baptism"><span class="ceremony-icon">✦</span><strong>洗礼祝福</strong><small>本人确认、誓词、滴水与祝福</small></button>
    </div>
    <label class="field-label">${state.ceremonyType === 'wedding' ? '选择两位参与者（不能是牧师本人）' : '选择候选人（不能是牧师本人）'}</label>
    <div class="participant-picker">${room.members.filter(m => m.id !== room.pastorId).map(member => {
      const selected = state.participantDraft.includes(member.id);
      return `<button class="participant-option ${selected ? 'selected' : ''}" data-participant="${escapeHTML(member.id)}"><span class="person-avatar">${escapeHTML(member.name.slice(0, 1))}</span><span>${escapeHTML(member.name)}</span>${selected ? '<span class="check-mark">✓</span>' : ''}</button>`;
    }).join('') || '<div class="empty-state">还没有其他成员。请先邀请朋友进入房间。</div>'}</div>
    <div class="ceremony-notice">参与者离场或拒绝确认会取消当前仪式。仪式文案属于游戏内纪念与祝福。</div>
    <div class="form-actions"><button class="secondary-btn" id="setupBack">返回房间</button><button class="primary-btn" id="startCeremonyConfirm">开始仪式</button></div>`;
  modalBody.querySelectorAll('[data-type]').forEach(button => button.addEventListener('click', () => {
    state.ceremonyType = button.dataset.type;
    state.participantDraft = [];
    renderCeremonySetup();
  }));
  modalBody.querySelectorAll('[data-participant]').forEach(button => button.addEventListener('click', () => {
    const id = button.dataset.participant;
    if (state.participantDraft.includes(id)) state.participantDraft = state.participantDraft.filter(x => x !== id);
    else if (state.participantDraft.length < count) state.participantDraft.push(id);
    else { toast(state.ceremonyType === 'wedding' ? '婚礼需要选择两位参与者' : '洗礼只能选择一位候选人'); return; }
    renderCeremonySetup();
  }));
  $('setupBack').addEventListener('click', () => openModal('room'));
  $('startCeremonyConfirm').addEventListener('click', () => {
    if (state.participantDraft.length !== count) { toast(`请选择 ${count} 位参与者`); return; }
    if (send({ t: 'startCeremony', type: state.ceremonyType, participantIds: state.participantDraft.slice() })) {
      state.participantDraft = [];
      state.openCeremonyOnNextState = true;
    }
  });
}
function stageSteps(c) {
  const stages = c.type === 'wedding' ? STAGE_ORDER.filter(s => s !== 'water') : STAGE_ORDER.filter(s => s !== 'rings');
  const current = stages.indexOf(c.stage);
  return `<div class="ceremony-steps" aria-label="仪式进度">${stages.map((stage, i) => `<span class="${i < current || c.stage === 'complete' ? 'done' : i === current ? 'current' : ''}" title="${STAGE_LABELS[stage]}"></span>`).join('')}</div>`;
}
function participantStatus(c) {
  return `<div class="ceremony-people">${c.participantIds.map(id => {
    let done = false;
    if (c.stage === 'consent') done = c.consents.includes(id);
    else if (c.stage === 'vows') done = c.vows.some(v => v.id === id);
    else if (c.stage === 'rings') done = c.rings.includes(id);
    else done = true;
    return `<span class="ceremony-person ${done ? 'done' : ''}">${escapeHTML(roomName(id))}${done ? ' · ✓' : ''}</span>`;
  }).join('')}</div>`;
}
function renderCeremony() {
  const room = state.room;
  const c = room?.ceremony;
  if (!room || !c) { openModal('room'); return; }
  const participation = c.participantIds.includes(state.myId);
  const pastor = state.myId === room.pastorId;
  const names = c.participantIds.map(roomName);
  const title = c.type === 'wedding' ? '婚礼仪式' : '洗礼祝福';
  $('modalTitle').textContent = c.stage === 'complete' ? '仪式完成' : '仪式进行中';
  let content = '';

  if (c.stage === 'consent') {
    content = `<div class="ceremony-stage"><span class="stage-kicker">CONSENT</span><h3>确认意愿</h3><p>${c.type === 'wedding' ? '两位参与者，请确认你愿意共同举行这场婚礼纪念仪式。' : '候选人，请确认你愿意接受这场洗礼祝福。'}</p>${participantStatus(c)}
      ${participation && !c.consents.includes(state.myId) ? `<div class="form-actions" style="justify-content:center"><button class="secondary-btn" id="declineCeremony">暂不举行</button><button class="primary-btn" id="acceptCeremony">我愿意</button></div>` : '<p class="vow-progress">等待参与者确认…</p>'}</div>`;
  } else if (c.stage === 'vows') {
    const ownVow = c.vows.find(v => v.id === state.myId);
    if (ownVow && state.vowDraft === undefined) state.vowDraft = ownVow.text;
    content = `<div class="ceremony-stage"><span class="stage-kicker">VOWS</span><h3>写下誓词</h3><p>请写下想对彼此、对自己或对未来说出的话。</p>${participantStatus(c)}
      ${participation ? `<form id="vowForm"><textarea id="vowText" maxlength="100" placeholder="我愿…">${escapeHTML(state.vowDraft || ownVow?.text || '')}</textarea><span class="char-count">最多 100 字</span><div class="form-actions"><button class="primary-btn" type="submit">${ownVow ? '更新誓词' : '提交誓词'}</button></div></form>` : '<p class="vow-progress">等待参与者写下誓词…</p>'}
      <div>${c.vows.map(v => `<div class="vow-text"><small>${escapeHTML(roomName(v.id))} 的誓词</small><br>${escapeHTML(v.text)}</div>`).join('')}</div></div>`;
  } else if (c.stage === 'rings') {
    content = `<div class="ceremony-stage"><span class="stage-kicker">RINGS</span><h3>交换戒指</h3><p>以戒指作为约定的记号，愿彼此珍惜、彼此扶持。</p>${participantStatus(c)}
      ${participation ? (c.rings.includes(state.myId) ? '<p class="vow-progress">你已完成戒指确认，等待另一方…</p>' : '<button class="primary-btn" id="confirmRing">交换戒指并确认</button>') : '<p class="vow-progress">等待两位参与者完成戒指确认…</p>'}</div>`;
  } else if (c.stage === 'water') {
    content = `<div class="ceremony-stage"><span class="stage-kicker">BAPTISM</span><h3>洗礼滴水</h3><p>清水象征洁净、新生与平安。请牧师为候选人完成滴水祝福。</p>${participantStatus(c)}
      ${pastor ? '<button class="primary-btn" id="confirmWater">完成滴水祝福</button>' : '<p class="vow-progress">等待牧师完成滴水…</p>'}</div>`;
  } else if (c.stage === 'blessing') {
    if (state.blessingDraft === undefined) state.blessingDraft = c.blessing || '';
    content = `<div class="ceremony-stage"><span class="stage-kicker">BLESSING</span><h3>送上祝福</h3><p>${c.type === 'wedding' ? '戒指已交换，请牧师为两位新人送上祝福。' : '滴水已完成，请牧师为候选人送上祝福。'}</p>
      ${pastor ? `<form id="blessForm"><textarea id="blessText" maxlength="160" placeholder="愿你们…">${escapeHTML(state.blessingDraft || c.blessing || '')}</textarea><span class="char-count">最多 160 字</span><div class="form-actions"><button class="primary-btn" type="submit">完成并送上祝福</button></div></form>` : '<p class="vow-progress">等待牧师送上祝福…</p>'}</div>`;
  } else if (c.stage === 'complete') {
    content = `<div class="ceremony-complete">${c.type === 'wedding' ? '<div class="complete-rings"><i></i><i></i></div>' : '<div class="complete-baptism">✦</div>'}<h3>${c.type === 'wedding' ? '礼成 · 愿彼此珍惜' : '祝福已完成'}</h3>
      <div class="ceremony-certificate"><div class="cert-names">${names.map(escapeHTML).join(c.type === 'wedding' ? ' & ' : '')}</div><div class="cert-blessing">${escapeHTML(c.blessing || '愿平安与喜乐常伴。')}</div><div class="cert-date">游戏内纪念 · ${new Date(c.completedAt || Date.now()).toLocaleString('zh-CN')}<br>主持：${escapeHTML(roomName(room.pastorId))}</div></div>
      <p class="ceremony-notice">这是游戏内的纪念与祝福，不具有法律效力，也不代表正式宗教圣事。</p><div class="form-actions" style="justify-content:center"><button class="primary-btn" data-close>留下纪念</button>${canManageCeremony() ? '<button class="secondary-btn" id="resetCeremony">结束并收起</button>' : ''}</div></div>`;
  }

  modalBody.innerHTML = `${stageSteps(c)}<div class="ceremony-notice" style="margin-bottom:14px">${escapeHTML(title)} · ${names.map(escapeHTML).join('、')}</div>${content}
    ${canManageCeremony() && c.stage !== 'complete' ? '<div class="form-actions"><button class="secondary-btn" id="cancelCeremony">取消本次仪式</button></div>' : ''}`;

  $('acceptCeremony')?.addEventListener('click', () => send({ t: 'ceremonyConsent', accept: true }));
  $('declineCeremony')?.addEventListener('click', () => {
    if (window.confirm('确定暂不举行并取消本次仪式吗？')) send({ t: 'ceremonyConsent', accept: false });
  });
  $('confirmRing')?.addEventListener('click', () => send({ t: 'ceremonyRing' }));
  $('confirmWater')?.addEventListener('click', () => send({ t: 'ceremonyWater' }));
  $('cancelCeremony')?.addEventListener('click', () => {
    if (window.confirm('确定取消当前仪式吗？已提交的誓词将被清空。')) send({ t: 'ceremonyReset' });
  });
  $('resetCeremony')?.addEventListener('click', () => send({ t: 'ceremonyReset' }));
  const vowText = $('vowText');
  if (vowText) {
    vowText.addEventListener('input', () => { state.vowDraft = vowText.value; });
    $('vowForm').addEventListener('submit', event => {
      event.preventDefault();
      const text = vowText.value.trim();
      if (!text) { toast('请先写下誓词'); return; }
      if (send({ t: 'ceremonyVow', text })) { state.vowDraft = ''; vowText.blur(); }
    });
  }
  const blessText = $('blessText');
  if (blessText) {
    blessText.addEventListener('input', () => { state.blessingDraft = blessText.value; });
    $('blessForm').addEventListener('submit', event => {
      event.preventDefault();
      const text = blessText.value.trim();
      if (!text) { toast('请先写下祝福'); return; }
      if (send({ t: 'ceremonyBless', text })) { state.blessingDraft = ''; blessText.blur(); }
    });
  }
}
function playRitualEffect(effect, type) {
  const layer = $('ritualEffect');
  layer.textContent = '<span class="light-ray"></span>';
  layer.hidden = false;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!reduce && effect !== 'start') {
    const count = effect === 'complete' ? 34 : 16;
    for (let i = 0; i < count; i++) {
      const item = document.createElement('i');
      item.className = type === 'baptism' && effect === 'water' ? 'drop' : 'petal';
      item.style.left = (35 + Math.random() * 30) + '%';
      item.style.animationDelay = (Math.random() * .7) + 's';
      item.style.setProperty('--drift', (Math.random() * 260 - 130) + 'px');
      layer.appendChild(item);
    }
  }
  clearTimeout(playRitualEffect.timer);
  playRitualEffect.timer = setTimeout(() => { layer.hidden = true; layer.textContent = ''; }, 4600);
  if (effect === 'complete') playBell();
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
  else if (action === 'room') openModal(state.room ? 'room' : 'roomHome');
}));
$('roomPill').addEventListener('click', () => openModal(state.room ? 'room' : 'roomHome'));
$('ritualOpen').addEventListener('click', () => openModal(state.room?.ceremony ? 'ceremony' : 'room'));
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
    room: () => state.room,
    openRoom: () => openModal(state.room ? 'room' : 'roomHome'),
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
