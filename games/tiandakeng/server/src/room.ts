import type { WebSocket } from 'ws';
import {
  cardPoints,
  createDeck,
  exposeStrength,
  scoreHand,
  shuffle,
  type Card,
} from '../../shared/cards';
import type {
  ActionType,
  GameView,
  HandPhase,
  HandResult,
  ResultHand,
  RoomSeatView,
  RoomView,
  SeatView,
  ServerMessage,
} from '../../shared/types';
import { botAggression, botLine, botName, decideBot } from './bot';

export interface Player {
  readonly id: string;
  name: string;
  avatar: number;
  socket: WebSocket | null;
  connected: boolean;
  roomCode: string | null;
  seat: number;
  readonly isBot: boolean;
  username?: string | null;
  trustee: boolean;
  chips: number;
  ready: boolean;
  leaving: boolean;
  lastSeen: number;
}

interface HandSeat {
  readonly seat: number;
  readonly player: Player;
  readonly cards: Card[];
  folded: boolean;
  allIn: boolean;
  betRound: number;
  totalBet: number;
  acted: boolean;
  raised: boolean;
  startChips: number;
}

export const MAX_PLAYERS = 4;
const DEAL_MS = 1300;
const STAGE_MS = 1100;
const SHOWDOWN_MS = 1500;
const RESULT_MS = 5200;
const BOT_MIN_MS = 650;
const BOT_MAX_MS = 1500;
const AVATARS = 8;

function send(socket: WebSocket | null, message: ServerMessage): void {
  if (!socket || socket.readyState !== 1) return;
  try {
    socket.send(JSON.stringify(message));
  } catch {
    // 连接已断开，忽略。
  }
}

function handSeatCards(cards: readonly Card[]): Card[] {
  return cards.slice();
}

// 金币结算：真人账户按本局筹码变化 1:1 上报网关（赢+输-）
function settleCoins(handSeats: readonly HandSeat[]): void {
  const entries: { user: string; delta: number }[] = [];
  for (const handSeat of handSeats) {
    const player = handSeat.player;
    if (player.isBot || !player.username) continue;
    const delta = player.chips - handSeat.startChips;
    if (!delta) continue;
    entries.push({ user: player.username, delta });
  }
  if (!entries.length) return;
  console.error('[settle]', JSON.stringify(entries));
  const gateway = process.env.GATEWAY_URL || 'http://127.0.0.1:8080';
  fetch(`${gateway}/api/coins/settle`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-internal-key': process.env.INTERNAL_KEY || '' },
    body: JSON.stringify({ game: 'tiandakeng', entries }),
  }).catch(() => {
    // 上报失败不影响对局
  });
}

export class Room {
  readonly code: string;
  readonly seats: (Player | null)[] = new Array(MAX_PLAYERS).fill(null);
  hostId = '';
  state: 'waiting' | 'playing' = 'waiting';
  baseBet = 10;
  turnSeconds = 25;
  carryPot = 0;

  handNo = 0;
  phase: HandPhase = 'handover';
  dealStage = 0;
  bettingRound = 0;
  pot = 0;
  carryIn = 0;
  unit = 10;
  currentBet = 0;
  turnSeat: number | null = null;
  turnEndsAt: number | null = null;
  dealerSeat = 0;
  openerSeat = 0;
  lastAction: { seat: number; text: string } | null = null;
  result: HandResult | null = null;
  nextHandAt: number | null = null;
  message: string | null = null;

  private handSeats: HandSeat[] = [];
  private transitionTimer: ReturnType<typeof setTimeout> | null = null;
  private turnTimer: ReturnType<typeof setTimeout> | null = null;
  private botTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;
  private readonly onDispose: (room: Room) => void;

  constructor(code: string, onDispose: (room: Room) => void) {
    this.code = code;
    this.onDispose = onDispose;
  }

  /* ---------------------------------------------------------------- 座位 */

  get humanCount(): number {
    return this.seats.filter((player) => player && !player.isBot).length;
  }

  get seatedCount(): number {
    return this.seats.filter((player) => player !== null).length;
  }

  seatOf(playerId: string): number {
    return this.seats.findIndex((player) => player?.id === playerId);
  }

  addPlayer(player: Player, seat?: number): boolean {
    if (this.state !== 'waiting') return false;
    let target = seat ?? this.seats.findIndex((slot) => slot === null);
    if (target < 0 || target >= MAX_PLAYERS) return false;
    if (this.seats[target]) target = this.seats.findIndex((slot) => slot === null);
    if (target < 0) return false;
    this.seats[target] = player;
    player.roomCode = this.code;
    player.seat = target;
    player.leaving = false;
    if (!this.hostId) this.hostId = player.id;
    this.broadcast();
    return true;
  }

  attachPlayer(player: Player): void {
    const seat = this.seatOf(player.id);
    if (seat < 0) return;
    this.seats[seat] = player;
    player.roomCode = this.code;
    player.seat = seat;
    this.broadcast();
  }

  removePlayer(seat: number): void {
    const player = this.seats[seat];
    if (!player) return;
    if (this.state === 'playing' && this.phase !== 'showdown' && this.phase !== 'handover') {
      const handSeat = this.handSeats.find((entry) => entry.player.id === player.id);
      if (handSeat && !handSeat.folded) {
        handSeat.folded = true;
        handSeat.acted = true;
        this.lastAction = { seat, text: `${player.name} 离开了牌桌` };
        const contenders = this.handSeats.filter((entry) => !entry.folded);
        if (contenders.length <= 1) {
          this.finishHand(contenders[0]?.seat ?? null, '其余玩家离开牌桌');
        } else if (this.turnSeat === seat) {
          this.advanceTurn(seat);
        } else if (this.isBettingComplete()) {
          this.completeBetting();
        }
      }
      player.leaving = true;
      this.broadcast();
      return;
    }
    this.detachSeat(seat, player);
    this.broadcast();
  }

  private detachSeat(seat: number, player: Player): void {
    this.seats[seat] = null;
    player.roomCode = null;
    player.seat = -1;
    player.ready = false;
    if (this.hostId === player.id) {
      const next = this.seats.find((entry) => entry && !entry.isBot);
      this.hostId = next?.id ?? '';
    }
  }

  setReady(playerId: string, ready: boolean): void {
    const seat = this.seatOf(playerId);
    if (seat < 0) return;
    const player = this.seats[seat];
    if (!player || player.isBot) return;
    player.ready = ready;
    this.broadcast();
  }

  addBot(): boolean {
    if (this.state !== 'waiting') return false;
    const seat = this.seats.findIndex((slot) => slot === null);
    if (seat < 0) return false;
    const bot: Player = {
      id: `bot-${Math.random().toString(36).slice(2, 10)}`,
      name: '',
      avatar: Math.floor(Math.random() * AVATARS),
      socket: null,
      connected: true,
      roomCode: this.code,
      seat,
      isBot: true,
      trustee: false,
      chips: 1000,
      ready: true,
      leaving: false,
      lastSeen: Date.now(),
    };
    bot.name = botName(seat);
    this.seats[seat] = bot;
    this.broadcast();
    return true;
  }

  /* ---------------------------------------------------------------- 开局 */

  startGame(): boolean {
    if (this.state !== 'waiting') return false;
    const seated = this.seats.filter((player): player is Player => player !== null);
    if (seated.length < 2) return false;
    if (seated.some((player) => !player.isBot && player.id !== this.hostId && !player.ready)) return false;
    this.state = 'playing';
    this.handNo = 0;
    this.result = null;
    for (const player of seated) player.ready = true;
    this.startHand();
    return true;
  }

  stopGame(): void {
    this.clearTimers();
    this.state = 'waiting';
    this.handSeats = [];
    this.result = null;
    this.turnSeat = null;
    this.turnEndsAt = null;
    this.carryPot = 0;
    this.pot = 0;
    this.phase = 'handover';
    this.nextHandAt = null;
    this.message = null;
    for (const player of this.seats) if (player && !player.isBot) player.ready = false;
    this.broadcast();
  }

  private startHand(): void {
    this.clearTimers();
    if (this.state !== 'playing') return;

    const seated = this.seats.filter((player): player is Player => player !== null);
    if (seated.length < 2) {
      this.stopGame();
      return;
    }

    const notes: string[] = [];
    this.unit = this.carryPot > 0 ? this.baseBet * 2 : this.baseBet;
    this.carryIn = this.carryPot;
    this.pot = this.carryPot;
    this.carryPot = 0;
    this.handNo += 1;
    this.dealStage = 0;
    this.bettingRound = 0;
    this.currentBet = 0;
    this.turnSeat = null;
    this.turnEndsAt = null;
    this.lastAction = null;
    this.result = null;
    this.nextHandAt = null;
    this.phase = 'dealing';

    for (const player of seated) {
      if (player.chips < this.unit * 2) {
        player.chips = 1000;
        notes.push(`${player.name} 筹码不足，系统补足到 1000`);
      }
    }

    const deck = shuffle(createDeck());
    this.handSeats = seated.map((player, index) => {
      const cards: Card[] = [];
      for (let i = 0; i < 5; i += 1) cards.push(deck[index + i * seated.length]);
      return {
        seat: player.seat,
        player,
        cards,
        folded: false,
        allIn: false,
        betRound: 0,
        totalBet: 0,
        acted: false,
        raised: false,
        startChips: player.chips,
      };
    });

    for (const handSeat of this.handSeats) {
      const ante = Math.min(this.unit, handSeat.player.chips);
      handSeat.player.chips -= ante;
      handSeat.totalBet += ante;
      handSeat.betRound = 0;
      if (handSeat.player.chips <= 0) handSeat.allIn = true;
      this.pot += ante;
    }

    if (this.carryIn > 0) notes.push(`粘锅底池 ${this.carryIn} 已并入本局，注额翻倍为 ${this.unit}`);
    this.message = notes.length > 0 ? notes.join('；') : null;
    for (const note of notes) this.toast(note);

    this.broadcast();
    this.transition(DEAL_MS, () => {
      if (this.state !== 'playing' || this.phase !== 'dealing') return;
      this.beginBetting(3);
    });
  }

  private beginBetting(stage: number): void {
    if (this.state !== 'playing') return;
    this.phase = 'betting';
    this.dealStage = stage;
    this.bettingRound = stage - 2;
    this.currentBet = 0;
    this.lastAction = null;
    for (const handSeat of this.handSeats) {
      handSeat.betRound = 0;
      handSeat.acted = false;
      handSeat.raised = false;
    }

    const contenders = this.handSeats.filter((handSeat) => !handSeat.folded);
    if (contenders.length <= 1) {
      this.finishHand(contenders[0]?.seat ?? null, '其余玩家已弃牌');
      return;
    }

    this.openerSeat = this.computeOpener(stage);
    const payable = contenders.filter((handSeat) => handSeat.player.chips > 0);
    if (payable.length === 0) {
      this.completeBetting();
      return;
    }
    this.beginTurn(this.nextPayableFrom(this.openerSeat));
  }

  private computeOpener(stage: number): number {
    const cardIndex = Math.max(2, Math.min(stage - 1, 4));
    let best: HandSeat | null = null;
    let bestStrength = -1;
    for (const handSeat of this.handSeats) {
      if (handSeat.folded) continue;
      const card = handSeat.cards[cardIndex];
      if (!card) continue;
      const strength = exposeStrength(card);
      if (strength > bestStrength) {
        best = handSeat;
        bestStrength = strength;
      } else if (strength === bestStrength && best) {
        const bestDistance = (best.seat - this.dealerSeat + MAX_PLAYERS) % MAX_PLAYERS;
        const distance = (handSeat.seat - this.dealerSeat + MAX_PLAYERS) % MAX_PLAYERS;
        if (distance < bestDistance) best = handSeat;
      }
    }
    return best?.seat ?? this.dealerSeat;
  }

  private nextPayableFrom(seat: number): number {
    for (let offset = 0; offset < MAX_PLAYERS; offset += 1) {
      const candidate = (seat + offset) % MAX_PLAYERS;
      const handSeat = this.handSeats.find((entry) => entry.seat === candidate);
      if (handSeat && !handSeat.folded && handSeat.player.chips > 0) return candidate;
    }
    return seat;
  }

  private beginTurn(seat: number): void {
    this.clearTurnTimers();
    const handSeat = this.handSeats.find((entry) => entry.seat === seat);
    if (!handSeat || handSeat.folded || handSeat.player.chips <= 0) {
      this.advanceTurn(seat);
      return;
    }
    this.turnSeat = seat;
    this.turnEndsAt = Date.now() + this.turnSeconds * 1000;
    this.broadcast();

    this.turnTimer = setTimeout(() => {
      if (this.disposed || this.phase !== 'betting' || this.turnSeat !== seat) return;
      const check = this.canCheck(handSeat);
      this.applyAction(seat, check ? 'check' : 'fold', undefined, true);
      this.toast(`${handSeat.player.name} 超时${check ? '过牌' : '弃牌'}`);
    }, this.turnSeconds * 1000);

    if (handSeat.player.isBot || handSeat.player.trustee) {
      const delay = BOT_MIN_MS + Math.random() * (BOT_MAX_MS - BOT_MIN_MS);
      this.botTimer = setTimeout(() => {
        if (this.disposed || this.phase !== 'betting' || this.turnSeat !== seat) return;
        this.playBot(handSeat);
      }, delay);
    }
  }

  /** 托管开关：开启时若正轮到该玩家行动，立即由机器人代打 */
  setTrustee(playerId: string, on: boolean): void {
    const player = this.seats.find((entry) => entry && entry.id === playerId);
    if (!player || player.isBot) return;
    player.trustee = on;
    this.broadcast();
    if (!on || this.phase !== 'betting' || this.turnSeat !== player.seat) return;
    const handSeat = this.handSeats.find((entry) => entry.seat === player.seat);
    if (!handSeat || handSeat.folded || player.chips <= 0) return;
    const delay = BOT_MIN_MS + Math.random() * (BOT_MAX_MS - BOT_MIN_MS);
    setTimeout(() => {
      if (this.disposed || this.phase !== 'betting' || this.turnSeat !== player.seat) return;
      this.playBot(handSeat);
    }, delay);
  }

  private playBot(handSeat: HandSeat): void {
    const diff = Math.max(0, this.currentBet - handSeat.betRound);
    const maxTarget = Math.min(this.currentBet + this.unit * 5, handSeat.betRound + handSeat.player.chips);
    const minTarget = Math.min(this.currentBet + this.unit, handSeat.betRound + handSeat.player.chips);
    const canRaise =
      !handSeat.raised &&
      handSeat.player.chips > diff &&
      minTarget > this.currentBet &&
      maxTarget > this.currentBet;
    const decision = decideBot({
      cards: handSeat.cards,
      dealStage: this.dealStage,
      pot: this.pot,
      currentBet: this.currentBet,
      myBet: handSeat.betRound,
      chips: handSeat.player.chips,
      unit: this.unit,
      round: this.bettingRound,
      minTarget,
      maxTarget,
      canRaise,
      playersInHand: this.handSeats.filter((entry) => !entry.folded).length,
      aggression: botAggression(handSeat.seat),
    });
    if (decision.action === 'raise' && decision.target === undefined) {
      this.applyAction(handSeat.seat, 'call', undefined, true);
      return;
    }
    this.applyAction(
      handSeat.seat,
      decision.action,
      decision.action === 'raise' ? decision.target : undefined,
      true,
    );
  }

  private canCheck(handSeat: HandSeat): boolean {
    return handSeat.betRound >= this.currentBet;
  }

  action(playerId: string, action: ActionType, amount?: number): { ok: boolean; error?: string } {
    if (this.state !== 'playing' || this.phase !== 'betting') return { ok: false, error: '现在不是下注时间' };
    const seat = this.seatOf(playerId);
    if (seat < 0) return { ok: false, error: '你不在牌桌上' };
    if (this.turnSeat !== seat) return { ok: false, error: '还没轮到你' };
    const handSeat = this.handSeats.find((entry) => entry.seat === seat);
    if (!handSeat || handSeat.folded || handSeat.player.chips <= 0) return { ok: false, error: '当前无法操作' };
    return this.applyAction(seat, action, amount, false);
  }

  private applyAction(
    seat: number,
    action: ActionType,
    amount: number | undefined,
    fromBot: boolean,
  ): { ok: boolean; error?: string } {
    if (this.phase !== 'betting' || this.turnSeat !== seat) return { ok: false, error: '还没轮到你' };
    const handSeat = this.handSeats.find((entry) => entry.seat === seat);
    if (!handSeat || handSeat.folded) return { ok: false, error: '当前无法操作' };
    const player = handSeat.player;
    const chips = player.chips;
    const name = player.name;

    if (action === 'check') {
      if (!this.canCheck(handSeat)) return { ok: false, error: '有下注时不能过牌' };
      handSeat.acted = true;
      this.lastAction = { seat, text: `${name} 过牌` };
    } else if (action === 'call') {
      const diff = Math.max(0, this.currentBet - handSeat.betRound);
      const pay = Math.min(diff, chips);
      this.pay(handSeat, pay);
      handSeat.acted = true;
      this.lastAction = {
        seat,
        text: pay > 0 ? `${name} 跟注 ${pay}${player.chips === 0 ? '，全押' : ''}` : `${name} 过牌`,
      };
    } else if (action === 'fold') {
      handSeat.folded = true;
      handSeat.acted = true;
      this.lastAction = { seat, text: `${name} 弃牌` };
    } else if (action === 'allin') {
      if (chips <= 0) return { ok: false, error: '没有筹码' };
      const pay = chips;
      const wasBet = handSeat.betRound;
      this.pay(handSeat, pay);
      handSeat.allIn = true;
      handSeat.acted = true;
      if (handSeat.betRound > this.currentBet) {
        this.currentBet = handSeat.betRound;
        for (const other of this.handSeats) {
          if (other.seat !== seat && !other.folded && other.player.chips > 0) other.acted = false;
        }
      }
      this.lastAction = {
        seat,
        text: `${name} 全押 ${pay}${handSeat.betRound > wasBet ? `（注额 ${handSeat.betRound}）` : ''}`,
      };
    } else if (action === 'raise') {
      if (handSeat.raised) return { ok: false, error: '本轮已经加注过了' };
      const diff = Math.max(0, this.currentBet - handSeat.betRound);
      const minTarget = Math.min(this.currentBet + this.unit, handSeat.betRound + chips);
      const maxTarget = Math.min(this.currentBet + this.unit * 5, handSeat.betRound + chips);
      const requested = amount === undefined ? minTarget : Number(amount);
      if (!Number.isFinite(requested)) return { ok: false, error: '加注金额无效' };
      let target = Math.round(requested / this.unit) * this.unit;
      if (target <= this.currentBet) target = minTarget;
      target = Math.max(minTarget, Math.min(maxTarget, target));
      if (target <= this.currentBet) return { ok: false, error: '筹码不够加注' };
      const pay = target - handSeat.betRound;
      this.pay(handSeat, pay);
      handSeat.raised = true;
      handSeat.acted = true;
      this.currentBet = handSeat.betRound;
      for (const other of this.handSeats) {
        if (other.seat !== seat && !other.folded && other.player.chips > 0) other.acted = false;
      }
      this.lastAction = {
        seat,
        text: `${name} 加注到 ${handSeat.betRound}${player.chips === 0 ? '（全押）' : ''}`,
      };
    } else {
      return { ok: false, error: '未知操作' };
    }

    if (fromBot && Math.random() < 0.55) {
      const kind =
        action === 'fold' ? 'fold' : action === 'raise' ? 'raise' : action === 'allin' ? 'allin' : action === 'call' ? 'call' : 'check';
      this.toast(`${name}：${botLine(kind)}`);
    }

    if (handSeat.player.chips <= 0) handSeat.allIn = true;
    if (this.pot <= 0) this.pot = this.handSeats.reduce((sum, entry) => sum + entry.totalBet, 0);

    const contenders = this.handSeats.filter((entry) => !entry.folded);
    if (contenders.length === 1) {
      this.finishHand(contenders[0].seat, '其余玩家弃牌');
      return { ok: true };
    }

    if (this.isBettingComplete()) {
      this.completeBetting();
      return { ok: true };
    }

    this.advanceTurn(seat);
    return { ok: true };
  }

  private pay(handSeat: HandSeat, amount: number): void {
    const pay = Math.max(0, Math.min(amount, handSeat.player.chips));
    handSeat.player.chips -= pay;
    handSeat.betRound += pay;
    handSeat.totalBet += pay;
    this.pot += pay;
  }

  private isBettingComplete(): boolean {
    const contenders = this.handSeats.filter((entry) => !entry.folded);
    const payable = contenders.filter((entry) => entry.player.chips > 0);
    if (payable.length === 0) return true;
    return payable.every((entry) => entry.acted && entry.betRound >= this.currentBet);
  }

  private advanceTurn(fromSeat: number): void {
    for (let offset = 1; offset <= MAX_PLAYERS; offset += 1) {
      const seat = (fromSeat + offset) % MAX_PLAYERS;
      const handSeat = this.handSeats.find((entry) => entry.seat === seat);
      if (handSeat && !handSeat.folded && handSeat.player.chips > 0) {
        this.beginTurn(seat);
        return;
      }
    }
    this.completeBetting();
  }

  private completeBetting(): void {
    this.clearTurnTimers();
    this.turnSeat = null;
    this.turnEndsAt = null;
    const stage = this.dealStage;
    if (stage < 5) {
      this.phase = 'dealing';
      this.broadcast();
      this.transition(STAGE_MS, () => {
        if (this.state !== 'playing' || this.phase !== 'dealing') return;
        this.beginBetting(stage + 1);
      });
      return;
    }
    this.showdown();
  }

  /* ---------------------------------------------------------------- 结算 */

  private finishHand(winnerSeat: number | null, note: string): void {
    this.clearTurnTimers();
    this.turnSeat = null;
    this.turnEndsAt = null;
    this.phase = 'showdown';

    const hands: ResultHand[] = this.handSeats.map((handSeat) => {
      const score = scoreHand(handSeat.cards);
      return {
        seat: handSeat.seat,
        name: handSeat.player.name,
        avatar: handSeat.player.avatar,
        cards: handSeatCards(handSeat.cards),
        score: score.points,
        pattern: score.pattern,
        folded: handSeat.folded,
        delta: 0,
      };
    });

    const winners = winnerSeat === null ? [] : [winnerSeat];
    if (winnerSeat !== null) {
      const winner = this.handSeats.find((entry) => entry.seat === winnerSeat);
      if (winner) {
        winner.player.chips += this.pot;
        this.dealerSeat = winnerSeat;
      }
    }

    const withDelta = hands.map((hand) => {
      const handSeat = this.handSeats.find((entry) => entry.seat === hand.seat);
      return { ...hand, delta: (handSeat?.player.chips ?? 0) - (handSeat?.startChips ?? 0) };
    });

    this.result = {
      handNo: this.handNo,
      pot: this.pot,
      winners,
      hands: withDelta,
      sticky: false,
      carryPot: 0,
      note,
    };
    this.message = note;
    settleCoins(this.handSeats);
    this.broadcast();
    this.transition(SHOWDOWN_MS, () => this.beginHandover());
  }

  private showdown(): void {
    this.clearTurnTimers();
    this.turnSeat = null;
    this.turnEndsAt = null;
    this.phase = 'showdown';

    const contenders = this.handSeats.filter((handSeat) => !handSeat.folded);
    let bestPoints = -1;
    let bestSeats: number[] = [];
    for (const handSeat of contenders) {
      const points = scoreHand(handSeat.cards).points;
      if (points > bestPoints) {
        bestPoints = points;
        bestSeats = [handSeat.seat];
      } else if (points === bestPoints) {
        bestSeats.push(handSeat.seat);
      }
    }

    const sticky = bestSeats.length !== 1;
    if (!sticky) {
      const winner = this.handSeats.find((entry) => entry.seat === bestSeats[0]);
      if (winner) {
        winner.player.chips += this.pot;
        this.dealerSeat = winner.seat;
      }
    }

    const hands: ResultHand[] = this.handSeats.map((handSeat) => {
      const score = scoreHand(handSeat.cards);
      return {
        seat: handSeat.seat,
        name: handSeat.player.name,
        avatar: handSeat.player.avatar,
        cards: handSeatCards(handSeat.cards),
        score: score.points,
        pattern: score.pattern,
        folded: handSeat.folded,
        delta: handSeat.player.chips - handSeat.startChips,
      };
    });

    const note = sticky
      ? `点数相同，粘锅！底池 ${this.pot} 滚入下一局`
      : `${hands.find((hand) => hand.seat === bestSeats[0])?.name ?? ''} 以 ${bestPoints} 分赢下底池 ${this.pot}`;

    this.result = {
      handNo: this.handNo,
      pot: this.pot,
      winners: bestSeats,
      hands,
      sticky,
      carryPot: sticky ? this.pot : 0,
      note,
    };
    this.carryPot = sticky ? this.pot : 0;
    this.message = note;
    if (!sticky) settleCoins(this.handSeats);
    this.broadcast();
    this.transition(SHOWDOWN_MS, () => this.beginHandover());
  }

  private beginHandover(): void {
    if (this.state !== 'playing') return;
    this.phase = 'handover';
    this.nextHandAt = Date.now() + RESULT_MS;
    this.broadcast();
    this.transition(RESULT_MS, () => {
      if (this.state !== 'playing') return;
      this.pruneLeaving();
      const seated = this.seats.filter((player) => player !== null);
      if (seated.length < 2) {
        this.stopGame();
        return;
      }
      this.startHand();
    });
  }

  private pruneLeaving(): void {
    for (let seat = 0; seat < MAX_PLAYERS; seat += 1) {
      const player = this.seats[seat];
      if (player && player.leaving) this.detachSeat(seat, player);
    }
  }

  /* ---------------------------------------------------------------- 视图 */

  roomView(): RoomView {
    const seats: RoomSeatView[] = this.seats.map((player, seat) => ({
      seat,
      playerId: player?.id ?? null,
      name: player?.name ?? '',
      avatar: player?.avatar ?? seat,
      chips: player?.chips ?? 0,
      isBot: player?.isBot ?? false,
      trustee: player?.trustee ?? false,
      ready: player?.isBot ? true : (player?.ready ?? false),
      connected: player?.isBot ? true : (player?.connected ?? false),
      host: player?.id === this.hostId,
    }));
    return {
      code: this.code,
      hostId: this.hostId,
      state: this.state,
      maxPlayers: MAX_PLAYERS,
      baseBet: this.baseBet,
      turnSeconds: this.turnSeconds,
      carryPot: this.carryPot,
      seats,
    };
  }

  gameView(playerId: string): GameView | null {
    if (this.state !== 'playing' || this.handSeats.length === 0) return null;
    const mySeat = this.seatOf(playerId);
    const resultHands = new Map<number, ResultHand>();
    if (this.result) for (const hand of this.result.hands) resultHands.set(hand.seat, hand);

    const seats: SeatView[] = this.seats.map((player, seat) => {
      const handSeat = this.handSeats.find((entry) => entry.seat === seat);
      if (!player || !handSeat) {
        return {
          seat,
          playerId: player?.id ?? null,
          name: player?.name ?? '',
          avatar: player?.avatar ?? seat,
          isBot: player?.isBot ?? false,
          trustee: player?.trustee ?? false,
          chips: player?.chips ?? 0,
          connected: player?.connected ?? false,
          bet: 0,
          totalBet: 0,
          folded: false,
          allIn: false,
          ready: player?.ready ?? false,
          cards: [null, null, null, null, null],
          score: null,
          pattern: null,
          winner: false,
          delta: null,
        };
      }
      const reveal = this.phase === 'showdown' || this.phase === 'handover';
      const cards: (Card | null)[] = handSeat.cards.map((card, index) => {
        if (index >= this.dealStage) return null;
        if (seat === mySeat) return card;
        if (index >= 2) return card;
        if (reveal && !handSeat.folded) return card;
        return null;
      });
      const resultHand = resultHands.get(seat);
      let score: number | null = null;
      let pattern: string | null = null;
      if (reveal && resultHand) {
        score = resultHand.folded ? null : resultHand.score;
        pattern = resultHand.folded ? null : resultHand.pattern;
      } else if (seat === mySeat && this.dealStage >= 3) {
        const known = handSeat.cards.slice(0, this.dealStage);
        const computed = scoreHand(known);
        score = computed.points;
        pattern = computed.pattern;
      }
      return {
        seat,
        playerId: player.id,
        name: player.name,
        avatar: player.avatar,
        isBot: player.isBot,
        trustee: player.trustee,
        chips: player.chips,
        connected: player.isBot ? true : player.connected,
        bet: handSeat.betRound,
        totalBet: handSeat.totalBet,
        folded: handSeat.folded,
        allIn: handSeat.allIn,
        ready: true,
        cards,
        score,
        pattern,
        winner: this.result?.winners.includes(seat) ?? false,
        delta: reveal && resultHand ? resultHand.delta : null,
      };
    });

    let myActions: GameView['myActions'] = null;
    if (this.phase === 'betting' && this.turnSeat === mySeat) {
      const handSeat = this.handSeats.find((entry) => entry.seat === mySeat);
      if (handSeat && !handSeat.folded && handSeat.player.chips > 0) {
        const diff = Math.max(0, this.currentBet - handSeat.betRound);
        const chips = handSeat.player.chips;
        const minTarget = Math.min(this.currentBet + this.unit, handSeat.betRound + chips);
        const maxTarget = Math.min(this.currentBet + this.unit * 5, handSeat.betRound + chips);
        const canRaise =
          !handSeat.raised &&
          chips > diff &&
          minTarget > this.currentBet &&
          maxTarget > this.currentBet;
        myActions = {
          canCheck: diff === 0,
          canCall: diff > 0,
          callAmount: Math.min(diff, chips),
          canRaise,
          canFold: true,
          canAllIn: chips > 0,
          raiseMin: minTarget,
          raiseMax: maxTarget,
          myBet: handSeat.betRound,
        };
      }
    }

    return {
      handNo: this.handNo,
      phase: this.phase,
      dealStage: this.dealStage,
      bettingRound: this.bettingRound,
      seats,
      pot: this.pot,
      carryIn: this.carryIn,
      unit: this.unit,
      currentBet: this.currentBet,
      turnSeat: this.turnSeat,
      turnEndsAt: this.turnEndsAt,
      dealerSeat: this.dealerSeat,
      openerSeat: this.openerSeat,
      mySeat,
      myActions,
      lastAction: this.lastAction,
      message: this.message,
      result: this.result,
      nextHandAt: this.nextHandAt,
      baseBet: this.baseBet,
      turnSeconds: this.turnSeconds,
    };
  }

  broadcast(): void {
    if (this.disposed) return;
    const room = this.roomView();
    for (const player of this.seats) {
      if (!player || player.isBot || !player.socket) continue;
      send(player.socket, { t: 'room', room, game: this.gameView(player.id), playerId: player.id });
    }
  }

  toast(text: string): void {
    for (const player of this.seats) {
      if (!player || player.isBot || !player.socket) continue;
      send(player.socket, { t: 'toast', text });
    }
  }

  /* ---------------------------------------------------------------- 计时 */

  private transition(ms: number, callback: () => void): void {
    if (this.transitionTimer) clearTimeout(this.transitionTimer);
    this.transitionTimer = setTimeout(() => {
      if (this.disposed) return;
      callback();
    }, ms);
  }

  private clearTurnTimers(): void {
    if (this.turnTimer) clearTimeout(this.turnTimer);
    if (this.botTimer) clearTimeout(this.botTimer);
    this.turnTimer = null;
    this.botTimer = null;
  }

  private clearTimers(): void {
    if (this.transitionTimer) clearTimeout(this.transitionTimer);
    this.transitionTimer = null;
    this.clearTurnTimers();
  }

  dispose(): void {
    this.disposed = true;
    this.clearTimers();
    this.onDispose(this);
  }
}
