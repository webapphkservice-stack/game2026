import type { PlayGame } from '@egret/engine/play';
import { Sprite } from '@egret/engine';
import { createBrowserTextInput, type BrowserTextInput } from '@egret/engine/web/text-input';
import type { ActionType, ClientMessage, GameView, RoomView, ServerMessage } from '@shared/types';
import { Net, type NetStatus } from './net';
import { C } from './ui/theme';
import { addPill, addText, updateButtonFeedback } from './ui/widgets';
import { buildLobbyScreen } from './screens/lobby';
import { buildRoomScreen } from './screens/room';
import { TableScreen } from './screens/table';

const SESSION_KEY = 'tdk.session';
const NAME_KEY = 'tdk.name';
const SOUND_KEY = 'tdk.sound';

function loadSession(): string {
  let id = localStorage.getItem(SESSION_KEY);
  if (!id) {
    id = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `s-${Date.now()}-${Math.random()}`;
    localStorage.setItem(SESSION_KEY, id);
  }
  return id;
}

function loadName(): string {
  const saved = localStorage.getItem(NAME_KEY)?.trim();
  if (saved) return saved.slice(0, 12);
  const name = `玩家${Math.floor(1000 + Math.random() * 9000)}`;
  localStorage.setItem(NAME_KEY, name);
  return name;
}

export class App {
  game!: PlayGame;
  readonly net = new Net();
  readonly sessionId = loadSession();
  name = loadName();

  room: RoomView | null = null;
  view: GameView | null = null;
  previousView: GameView | null = null;
  playerId = '';
  status: NetStatus = 'connecting';
  soundOn = localStorage.getItem(SOUND_KEY) !== 'off';

  roomCodeDraft = '';

  private root: Sprite | null = null;
  private table: TableScreen | null = null;
  private textInput: BrowserTextInput | null = null;
  private pendingJoin: string | null = null;
  private layoutKey = '';
  private rendering = false;
  private wasOpen = false;
  private lastNotice = '';

  init(game: PlayGame): void {
    this.game = game;
    this.roomCodeDraft = new URL(location.href).searchParams.get('room')?.toUpperCase().slice(0, 4) ?? '';
    this.pendingJoin = this.roomCodeDraft || null;

    this.textInput = createBrowserTextInput({
      canvas: game.canvas,
      logicalWidth: game.screen.width,
      logicalHeight: game.screen.height,
      zIndex: 30,
    });

    this.net.onMessage = (message) => this.handleMessage(message);
    this.net.onStatus = (status) => this.handleStatus(status);
    this.net.setHandshake(this.sessionId, this.name);
    this.net.connect();

    this.layoutKey = this.currentLayoutKey();
    this.render();
  }

  /* -------------------------------------------------------------- 布局 */

  get landscape(): boolean {
    return this.game ? this.game.orientation === 'landscape' : true;
  }

  private currentLayoutKey(): string {
    if (!this.game) return '';
    const { screen, safe } = this.game;
    return `${this.game.orientation}-${screen.width}x${screen.height}-${safe.x},${safe.y},${safe.width},${safe.height}`;
  }

  arrange(): void {
    if (!this.game) return;
    const canvas = this.game.canvas;
    const rect = canvas.getBoundingClientRect();
    if (Math.abs(rect.width - window.innerWidth) > 1 || Math.abs(rect.height - window.innerHeight) > 1) {
      canvas.style.position = 'absolute';
      canvas.style.left = '0px';
      canvas.style.top = '0px';
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
    }
    const key = this.currentLayoutKey();
    if (key === this.layoutKey) return;
    this.layoutKey = key;
    this.textInput?.resize(this.game.screen.width, this.game.screen.height);
    this.render();
  }

  update(dt: number): void {
    this.arrange();
    updateButtonFeedback(this.game);
    this.table?.update(dt);
  }

  /* -------------------------------------------------------------- 网络 */

  send(message: ClientMessage): void {
    this.net.send(message);
  }

  private handleStatus(status: NetStatus): void {
    this.status = status;
    if (status === 'open') {
      if (this.wasOpen) this.toast('已重新连接');
      this.wasOpen = true;
      this.render();
      return;
    }
    if (status === 'closed' && this.wasOpen) {
      this.toast('连接断开，正在重连…', 'error');
    }
    this.render();
  }

  private handleMessage(message: ServerMessage): void {
    switch (message.t) {
      case 'welcome': {
        this.playerId = message.playerId;
        if (this.pendingJoin) {
          const code = this.pendingJoin;
          this.pendingJoin = null;
          this.send({ t: 'join', code, name: this.name });
        }
        break;
      }
      case 'room': {
        this.previousView = this.view;
        this.room = message.room;
        this.view = message.game;
        if (!message.room) this.previousView = null;
        this.render();
        break;
      }
      case 'game': {
        this.previousView = this.view;
        this.view = message.game;
        if (this.room) this.render();
        break;
      }
      case 'toast': {
        this.toast(message.text, message.tone === 'error' ? 'error' : 'info');
        break;
      }
      case 'error': {
        this.toast(message.message, 'error');
        break;
      }
      default:
        break;
    }
  }

  toast(text: string, tone: 'info' | 'error' | 'success' = 'info'): void {
    if (!this.game) return;
    if (text === this.lastNotice) return;
    this.lastNotice = text;
    window.setTimeout(() => {
      if (this.lastNotice === text) this.lastNotice = '';
    }, 1200);
    this.game.toast(text, {
      seconds: 2.8,
      color: tone === 'error' ? 0xffb3ab : tone === 'success' ? 0xa9f0c8 : C.cream,
      background: 0x0a211a,
      backgroundAlpha: 0.94,
      borderColor: tone === 'error' ? 0xd9544d : C.goldDeep,
      placement: { anchor: 'top', offsetY: 16, maxWidth: 620, fontSize: 20 },
    });
  }

  playSound(name: 'click' | 'coin' | 'pop' | 'win' | 'lose' | 'bounce'): void {
    if (!this.soundOn || !this.game) return;
    this.game.sfx.play(name);
  }

  toggleSound(): void {
    this.soundOn = !this.soundOn;
    localStorage.setItem(SOUND_KEY, this.soundOn ? 'on' : 'off');
    if (this.soundOn) this.playSound('click');
    this.render();
  }

  /* -------------------------------------------------------------- 操作 */

  createRoom(): void {
    this.persistName();
    this.send({ t: 'create', name: this.name });
  }

  quickGame(): void {
    this.persistName();
    this.send({ t: 'quick', name: this.name });
  }

  joinRoom(code: string): void {
    const cleaned = code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    if (cleaned.length < 4) {
      this.toast('请输入 4 位房号', 'error');
      return;
    }
    this.persistName();
    this.send({ t: 'join', code: cleaned, name: this.name });
  }

  leaveRoom(): void {
    this.send({ t: 'leave' });
    this.room = null;
    this.view = null;
    this.previousView = null;
    this.render();
  }

  requestLeave(): void {
    if (this.room?.state === 'playing' && this.view && this.view.phase !== 'handover') {
      this.toast('本局结束后才能离开牌桌', 'error');
      return;
    }
    this.leaveRoom();
  }

  setReady(ready: boolean): void {
    this.send({ t: 'ready', ready });
  }

  addBot(): void {
    this.send({ t: 'addBot' });
  }

  removeSeat(seat: number): void {
    this.send({ t: 'removePlayer', seat });
  }

  startGame(): void {
    this.send({ t: 'start' });
  }

  stopGame(): void {
    this.send({ t: 'stop' });
  }

  action(action: ActionType, amount?: number): void {
    this.send({ t: 'action', action, amount });
    this.playSound(action === 'fold' ? 'bounce' : action === 'raise' || action === 'allin' ? 'coin' : 'click');
    this.render();
  }

  trustee(on: boolean): void {
    this.send({ t: 'trustee', on });
    this.toast(on ? '已开启托管，电脑将代你操作' : '已取消托管', 'success');
  }

  copyInvite(): void {
    if (!this.room) return;
    const url = `${location.origin}${location.pathname}?room=${this.room.code}`;
    const done = () => this.toast('邀请链接已复制，发给好友即可入座', 'success');
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(url).then(done).catch(() => this.showInvite(url));
    } else {
      this.showInvite(url);
    }
  }

  private showInvite(url: string): void {
    this.toast(`邀请链接：${url}`);
  }

  private persistName(): void {
    const name = this.name.trim().slice(0, 12);
    this.name = name || this.name;
    localStorage.setItem(NAME_KEY, this.name);
    this.net.setHandshake(this.sessionId, this.name);
  }

  /* -------------------------------------------------------------- 文本输入 */

  editName(x: number, y: number, w: number, h: number): void {
    this.openInput({
      x,
      y,
      width: w,
      height: h,
      value: this.name,
      placeholder: '输入你的绰号',
      maxLength: 12,
      label: '昵称',
      onCommit: (value) => {
        this.name = value.trim().slice(0, 12) || this.name;
        this.persistName();
        this.render();
      },
    });
  }

  editRoomCode(x: number, y: number, w: number, h: number): void {
    this.openInput({
      x,
      y,
      width: w,
      height: h,
      value: this.roomCodeDraft,
      placeholder: '4 位房号',
      maxLength: 4,
      label: '房号',
      textAlign: 'center',
      onChange: (value) => {
        this.roomCodeDraft = value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
      },
      onCommit: (value) => {
        this.roomCodeDraft = value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
        this.render();
      },
    });
  }

  private openInput(options: {
    x: number;
    y: number;
    width: number;
    height: number;
    value: string;
    placeholder: string;
    maxLength: number;
    label: string;
    textAlign?: 'left' | 'center';
    onChange?: (value: string) => void;
    onCommit: (value: string) => void;
  }): void {
    if (!this.textInput) return;
    this.textInput.cancel();
    this.textInput.open({
      x: options.x,
      y: options.y,
      width: options.width,
      height: options.height,
      value: options.value,
      placeholder: options.placeholder,
      label: options.label,
      maxLength: options.maxLength,
      locale: 'zh-CN',
      fontSize: Math.round(options.height * 0.38),
      color: C.cream,
      placeholderColor: C.dim,
      backgroundColor: C.panelLight,
      textAlign: options.textAlign ?? 'left',
      padding: Math.round(options.height * 0.2),
      select: 'all',
      enterKeyHint: 'done',
      onChange: (change) => {
        if (options.onChange && !change.composing) options.onChange(change.value);
      },
      onCommit: (value) => options.onCommit(value),
      onCancel: () => this.render(),
    });
  }

  /* -------------------------------------------------------------- 渲染 */

  render(): void {
    if (!this.game || !this.textInput) return;
    if (this.rendering) return;
    this.rendering = true;
    try {
      if (this.textInput.getSnapshot().state === 'open') this.textInput.cancel();
      this.clearRoot();
      const root = this.game.sprite(undefined, this.game.ui);
      this.root = root;
      this.paintBackground(root);

      if (this.room && this.room.state === 'playing' && this.view) {
        this.table = new TableScreen(this, root);
        this.table.build();
      } else if (this.room) {
        this.table = null;
        buildRoomScreen(this, root);
      } else {
        this.table = null;
        buildLobbyScreen(this, root);
      }

      if (this.status !== 'open') {
        addPill(this.game, root, {
          x: 20,
          y: 58,
          text: this.status === 'connecting' ? '正在连接牌桌…' : '连接断开，重连中…',
          size: 15,
          color: 0x2a1b12,
          textColor: C.gold,
          border: C.goldDeep,
        });
      }
    } finally {
      this.rendering = false;
    }
  }

  private clearRoot(): void {
    if (!this.root || !this.game) return;
    const root = this.root;
    this.root = null;
    while (root.numChildren > 0) this.game.remove(root.getChildAt(0));
    this.game.remove(root);
    this.table = null;
  }

  private paintBackground(root: Sprite): void {
    const game = this.game;
    const w = game.screen.width;
    const h = game.screen.height;
    const bg = game.sprite((graphics) => {
      graphics
        .beginRadialGradientFill(w / 2, h * 0.44, Math.max(w, h) * 0.72, [
          { offset: 0, color: C.feltTop, alpha: 1 },
          { offset: 0.52, color: 0x124434, alpha: 1 },
          { offset: 1, color: C.feltDeep, alpha: 1 },
        ])
        .drawRect(0, 0, w, h)
        .endFill();
    }, root);
    bg.x = 0;
    bg.y = 0;

    const vignette = game.sprite((graphics) => {
      graphics
        .beginRadialGradientFill(w / 2, h / 2, Math.max(w, h) * 0.62, [
          { offset: 0, color: C.black, alpha: 0 },
          { offset: 0.66, color: C.black, alpha: 0.06 },
          { offset: 1, color: C.black, alpha: 0.66 },
        ])
        .drawRect(0, 0, w, h)
        .endFill();
    }, root);
    vignette.x = 0;
    vignette.y = 0;

    // 毡面暗纹
    const lines = game.sprite((graphics) => {
      graphics.lineStyle(1, 0xffffff, 0.025);
      for (let x = -h; x < w; x += 46) {
        graphics.moveTo(x, 0);
        graphics.lineTo(x + h, h);
      }
    }, root);
    lines.x = 0;
    lines.y = 0;

    addText(game, root, '东北填大坑', w - 14, h - 26, {
      size: 13,
      color: 0xffffff,
      align: 'right',
      baseline: 'middle',
    }).alpha = 0.18;
  }
}
