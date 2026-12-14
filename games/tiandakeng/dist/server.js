// src/index.ts
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";

// ../shared/cards.ts
var SUITS = [
  { suit: "spade", symbol: "\u2660", red: false, key: "S" },
  { suit: "heart", symbol: "\u2665", red: true, key: "H" },
  { suit: "club", symbol: "\u2663", red: false, key: "C" },
  { suit: "diamond", symbol: "\u2666", red: true, key: "D" }
];
var RANKS = [
  { rank: 10, label: "10" },
  { rank: 11, label: "J" },
  { rank: 12, label: "Q" },
  { rank: 13, label: "K" },
  { rank: 14, label: "A" }
];
function createDeck() {
  const cards = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      cards.push({
        id: `${suit.key}${rank.rank}`,
        suit: suit.suit,
        rank: rank.rank,
        label: rank.label,
        symbol: suit.symbol,
        red: suit.red
      });
    }
  }
  cards.push({ id: "BJ", suit: "joker", rank: 15, label: "\u5927\u738B", symbol: "\u738B", joker: "big", red: true });
  cards.push({ id: "SJ", suit: "joker", rank: 15, label: "\u5C0F\u738B", symbol: "\u738B", joker: "small", red: false });
  return cards;
}
function shuffle(items, random = Math.random) {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}
function cardPoints(card) {
  return card.suit === "joker" ? 15 : card.rank;
}
function exposeStrength(card) {
  if (card.joker === "big") return 15.2;
  if (card.joker === "small") return 15.1;
  return card.rank;
}
function scoreHand(cards) {
  const base = cards.reduce((sum, card) => sum + cardPoints(card), 0);
  const jokers = cards.filter((card) => card.suit === "joker").length;
  const counts = /* @__PURE__ */ new Map();
  for (const card of cards) {
    if (card.suit === "joker") continue;
    counts.set(card.rank, (counts.get(card.rank) ?? 0) + 1);
  }
  let maxCount = 0;
  for (const count of counts.values()) maxCount = Math.max(maxCount, count);
  let bonus = 0;
  const patterns = [];
  if (jokers >= 2) {
    bonus += 30;
    patterns.push("\u53CC\u738B");
  }
  if (maxCount >= 4) {
    bonus += 40;
    patterns.push("\u56DB\u6761");
  } else if (maxCount === 3) {
    bonus += 30;
    patterns.push("\u4E09\u6761");
  }
  if (patterns.length === 0 && maxCount === 2) patterns.push("\u5BF9\u5B50");
  return {
    points: base + bonus,
    base,
    bonus,
    pattern: patterns.length > 0 ? patterns.join(" \xB7 ") : "\u6563\u724C"
  };
}

// src/bot.ts
var AVERAGE_CARD = 12.3;
function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
function chooseRaise(ctx, strong) {
  const min = Math.min(ctx.minTarget, ctx.maxTarget);
  const max = Math.max(ctx.minTarget, ctx.maxTarget);
  if (max <= min) return max;
  const steps = Math.max(1, Math.floor((max - min) / ctx.unit));
  const span = strong ? steps : Math.min(steps, 2);
  const picked = min + Math.floor(Math.random() * (span + 1)) * ctx.unit;
  return clamp(picked, min, max);
}
function decideBot(ctx) {
  const known = ctx.cards.slice(0, ctx.dealStage);
  const knownPoints = known.reduce((sum, card) => sum + cardPoints(card), 0);
  const estimate = knownPoints + (5 - ctx.dealStage) * AVERAGE_CARD + (Math.random() - 0.5) * 5;
  const aggression = ctx.aggression;
  const strong = estimate >= 76 / aggression;
  const medium = estimate >= 66 / aggression;
  const toCall = Math.max(0, ctx.currentBet - ctx.myBet);
  if (toCall >= ctx.chips) {
    if (strong || medium && Math.random() < 0.45) return { action: "allin" };
    return { action: "fold" };
  }
  if (toCall <= 0) {
    if (strong) {
      if (ctx.canRaise && Math.random() < 0.55 * aggression) {
        return { action: "raise", target: chooseRaise(ctx, true) };
      }
      return { action: "check" };
    }
    if (medium) {
      if (ctx.canRaise && Math.random() < 0.22 * aggression) {
        return { action: "raise", target: chooseRaise(ctx, false) };
      }
      return { action: "check" };
    }
    if (ctx.canRaise && Math.random() < 0.08 * aggression) {
      return { action: "raise", target: chooseRaise(ctx, false) };
    }
    return { action: "check" };
  }
  if (strong) {
    if (ctx.canRaise && Math.random() < 0.4 * aggression) {
      return { action: "raise", target: chooseRaise(ctx, true) };
    }
    return { action: "call" };
  }
  if (medium) {
    const pricey = toCall > ctx.unit * 5;
    if (pricey && Math.random() < 0.4) return { action: "fold" };
    if (ctx.canRaise && Math.random() < 0.1 * aggression) {
      return { action: "raise", target: chooseRaise(ctx, false) };
    }
    return { action: "call" };
  }
  if (toCall >= ctx.unit * 2 && Math.random() < 0.78) return { action: "fold" };
  if (Math.random() < 0.45) return { action: "call" };
  if (ctx.canRaise && Math.random() < 0.05 * aggression) {
    return { action: "raise", target: chooseRaise(ctx, false) };
  }
  return { action: "fold" };
}
var BOT_NAMES = [
  "\u8D75\u5927\u5F6A",
  "\u94B1\u4E8C\u4E2B",
  "\u5B59\u8001\u852B",
  "\u674E\u94C1\u67F1",
  "\u738B\u7FE0\u82B1",
  "\u5218\u80FD\u80FD",
  "\u9A6C\u5927\u54C8",
  "\u5468\u5C0F\u62A0",
  "\u5434\u8001\u56DB",
  "\u90D1\u5927\u52C7"
];
var BOT_LINES = {
  check: ["\u8FC7", "\u4E0D\u8981", "\u770B\u770B\u518D\u8BF4", "\u8BA9\u4E00\u624B"],
  call: ["\u8DDF\u4E86", "\u8DDF\u4E00\u624B", "\u8D70\u7740", "\u8DDF\u5230\u5E95"],
  raise: ["\u52A0\u6CE8\uFF0C\u6574\uFF01", "\u6765\u70B9\u72E0\u7684", "\u5F80\u4E0A\u62AC\u4E00\u62AC", "\u52A0\uFF01"],
  fold: ["\u8FD9\u724C\u4E0D\u8981\u4E86", "\u4E0D\u8DDF\u4E86", "\u592A\u8D35\u4E86\uFF0C\u64A4", "\u4F60\u4EEC\u73A9"],
  allin: ["\u5168\u62BC\uFF01\u68AD\u54C8\uFF01", "\u4E00\u628A\u5B9A\u8F93\u8D62", "\u5168\u4E0B\uFF01"],
  win: ["\u54C8\u54C8\uFF0C\u8FD9\u628A\u6211\u7684", "\u627F\u8BA9\u627F\u8BA9", "\u8FD0\u6C14\u597D\uFF0C\u8FD0\u6C14\u597D"],
  lose: ["\u54CE\u5440\uFF0C\u5DEE\u4E00\u70B9", "\u4E0B\u628A\u518D\u6765", "\u624B\u6C14\u4E0D\u884C"]
};
function botName(index) {
  return BOT_NAMES[index % BOT_NAMES.length];
}
function botLine(kind) {
  const lines = BOT_LINES[kind];
  return lines[Math.floor(Math.random() * lines.length)];
}
function botAggression(seat) {
  return [1.1, 0.9, 1.02, 0.96][seat % 4];
}

// src/room.ts
var MAX_PLAYERS = 4;
var DEAL_MS = 1300;
var STAGE_MS = 1100;
var SHOWDOWN_MS = 1500;
var RESULT_MS = 5200;
var BOT_MIN_MS = 650;
var BOT_MAX_MS = 1500;
var AVATARS = 8;
function send(socket, message) {
  if (!socket || socket.readyState !== 1) return;
  try {
    socket.send(JSON.stringify(message));
  } catch {
  }
}
function handSeatCards(cards) {
  return cards.slice();
}
function settleCoins(handSeats) {
  const entries = [];
  for (const handSeat of handSeats) {
    const player = handSeat.player;
    if (player.isBot || !player.username) continue;
    const delta = player.chips - handSeat.startChips;
    if (!delta) continue;
    entries.push({ user: player.username, delta });
  }
  if (!entries.length) return;
  console.error("[settle]", JSON.stringify(entries));
  const gateway = process.env.GATEWAY_URL || "http://127.0.0.1:8080";
  fetch(`${gateway}/api/coins/settle`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-internal-key": process.env.INTERNAL_KEY || "" },
    body: JSON.stringify({ game: "tiandakeng", entries })
  }).catch(() => {
  });
}
var Room = class {
  code;
  seats = new Array(MAX_PLAYERS).fill(null);
  hostId = "";
  state = "waiting";
  baseBet = 10;
  turnSeconds = 25;
  carryPot = 0;
  handNo = 0;
  phase = "handover";
  dealStage = 0;
  bettingRound = 0;
  pot = 0;
  carryIn = 0;
  unit = 10;
  currentBet = 0;
  turnSeat = null;
  turnEndsAt = null;
  dealerSeat = 0;
  openerSeat = 0;
  lastAction = null;
  result = null;
  nextHandAt = null;
  message = null;
  handSeats = [];
  transitionTimer = null;
  turnTimer = null;
  botTimer = null;
  disposed = false;
  onDispose;
  constructor(code, onDispose) {
    this.code = code;
    this.onDispose = onDispose;
  }
  /* ---------------------------------------------------------------- 座位 */
  get humanCount() {
    return this.seats.filter((player) => player && !player.isBot).length;
  }
  get seatedCount() {
    return this.seats.filter((player) => player !== null).length;
  }
  seatOf(playerId) {
    return this.seats.findIndex((player) => player?.id === playerId);
  }
  addPlayer(player, seat) {
    if (this.state !== "waiting") return false;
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
  attachPlayer(player) {
    const seat = this.seatOf(player.id);
    if (seat < 0) return;
    this.seats[seat] = player;
    player.roomCode = this.code;
    player.seat = seat;
    this.broadcast();
  }
  removePlayer(seat) {
    const player = this.seats[seat];
    if (!player) return;
    if (this.state === "playing" && this.phase !== "showdown" && this.phase !== "handover") {
      const handSeat = this.handSeats.find((entry) => entry.player.id === player.id);
      if (handSeat && !handSeat.folded) {
        handSeat.folded = true;
        handSeat.acted = true;
        this.lastAction = { seat, text: `${player.name} \u79BB\u5F00\u4E86\u724C\u684C` };
        const contenders = this.handSeats.filter((entry) => !entry.folded);
        if (contenders.length <= 1) {
          this.finishHand(contenders[0]?.seat ?? null, "\u5176\u4F59\u73A9\u5BB6\u79BB\u5F00\u724C\u684C");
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
  detachSeat(seat, player) {
    this.seats[seat] = null;
    player.roomCode = null;
    player.seat = -1;
    player.ready = false;
    if (this.hostId === player.id) {
      const next = this.seats.find((entry) => entry && !entry.isBot);
      this.hostId = next?.id ?? "";
    }
  }
  setReady(playerId, ready) {
    const seat = this.seatOf(playerId);
    if (seat < 0) return;
    const player = this.seats[seat];
    if (!player || player.isBot) return;
    player.ready = ready;
    this.broadcast();
  }
  addBot() {
    if (this.state !== "waiting") return false;
    const seat = this.seats.findIndex((slot) => slot === null);
    if (seat < 0) return false;
    const bot = {
      id: `bot-${Math.random().toString(36).slice(2, 10)}`,
      name: "",
      avatar: Math.floor(Math.random() * AVATARS),
      socket: null,
      connected: true,
      roomCode: this.code,
      seat,
      isBot: true,
      trustee: false,
      chips: 1e3,
      ready: true,
      leaving: false,
      lastSeen: Date.now()
    };
    bot.name = botName(seat);
    this.seats[seat] = bot;
    this.broadcast();
    return true;
  }
  /* ---------------------------------------------------------------- 开局 */
  startGame() {
    if (this.state !== "waiting") return false;
    const seated = this.seats.filter((player) => player !== null);
    if (seated.length < 2) return false;
    if (seated.some((player) => !player.isBot && player.id !== this.hostId && !player.ready)) return false;
    this.state = "playing";
    this.handNo = 0;
    this.result = null;
    for (const player of seated) player.ready = true;
    this.startHand();
    return true;
  }
  stopGame() {
    this.clearTimers();
    this.state = "waiting";
    this.handSeats = [];
    this.result = null;
    this.turnSeat = null;
    this.turnEndsAt = null;
    this.carryPot = 0;
    this.pot = 0;
    this.phase = "handover";
    this.nextHandAt = null;
    this.message = null;
    for (const player of this.seats) if (player && !player.isBot) player.ready = false;
    this.broadcast();
  }
  startHand() {
    this.clearTimers();
    if (this.state !== "playing") return;
    const seated = this.seats.filter((player) => player !== null);
    if (seated.length < 2) {
      this.stopGame();
      return;
    }
    const notes = [];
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
    this.phase = "dealing";
    for (const player of seated) {
      if (player.chips < this.unit * 2) {
        player.chips = 1e3;
        notes.push(`${player.name} \u7B79\u7801\u4E0D\u8DB3\uFF0C\u7CFB\u7EDF\u8865\u8DB3\u5230 1000`);
      }
    }
    const deck = shuffle(createDeck());
    this.handSeats = seated.map((player, index) => {
      const cards = [];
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
        startChips: player.chips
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
    if (this.carryIn > 0) notes.push(`\u7C98\u9505\u5E95\u6C60 ${this.carryIn} \u5DF2\u5E76\u5165\u672C\u5C40\uFF0C\u6CE8\u989D\u7FFB\u500D\u4E3A ${this.unit}`);
    this.message = notes.length > 0 ? notes.join("\uFF1B") : null;
    for (const note of notes) this.toast(note);
    this.broadcast();
    this.transition(DEAL_MS, () => {
      if (this.state !== "playing" || this.phase !== "dealing") return;
      this.beginBetting(3);
    });
  }
  beginBetting(stage) {
    if (this.state !== "playing") return;
    this.phase = "betting";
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
      this.finishHand(contenders[0]?.seat ?? null, "\u5176\u4F59\u73A9\u5BB6\u5DF2\u5F03\u724C");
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
  computeOpener(stage) {
    const cardIndex = Math.max(2, Math.min(stage - 1, 4));
    let best = null;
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
  nextPayableFrom(seat) {
    for (let offset = 0; offset < MAX_PLAYERS; offset += 1) {
      const candidate = (seat + offset) % MAX_PLAYERS;
      const handSeat = this.handSeats.find((entry) => entry.seat === candidate);
      if (handSeat && !handSeat.folded && handSeat.player.chips > 0) return candidate;
    }
    return seat;
  }
  beginTurn(seat) {
    this.clearTurnTimers();
    const handSeat = this.handSeats.find((entry) => entry.seat === seat);
    if (!handSeat || handSeat.folded || handSeat.player.chips <= 0) {
      this.advanceTurn(seat);
      return;
    }
    this.turnSeat = seat;
    this.turnEndsAt = Date.now() + this.turnSeconds * 1e3;
    this.broadcast();
    this.turnTimer = setTimeout(() => {
      if (this.disposed || this.phase !== "betting" || this.turnSeat !== seat) return;
      const check = this.canCheck(handSeat);
      this.applyAction(seat, check ? "check" : "fold", void 0, true);
      this.toast(`${handSeat.player.name} \u8D85\u65F6${check ? "\u8FC7\u724C" : "\u5F03\u724C"}`);
    }, this.turnSeconds * 1e3);
    if (handSeat.player.isBot || handSeat.player.trustee) {
      const delay = BOT_MIN_MS + Math.random() * (BOT_MAX_MS - BOT_MIN_MS);
      this.botTimer = setTimeout(() => {
        if (this.disposed || this.phase !== "betting" || this.turnSeat !== seat) return;
        this.playBot(handSeat);
      }, delay);
    }
  }
  /** 托管开关：开启时若正轮到该玩家行动，立即由机器人代打 */
  setTrustee(playerId, on) {
    const player = this.seats.find((entry) => entry && entry.id === playerId);
    if (!player || player.isBot) return;
    player.trustee = on;
    this.broadcast();
    if (!on || this.phase !== "betting" || this.turnSeat !== player.seat) return;
    const handSeat = this.handSeats.find((entry) => entry.seat === player.seat);
    if (!handSeat || handSeat.folded || player.chips <= 0) return;
    const delay = BOT_MIN_MS + Math.random() * (BOT_MAX_MS - BOT_MIN_MS);
    setTimeout(() => {
      if (this.disposed || this.phase !== "betting" || this.turnSeat !== player.seat) return;
      this.playBot(handSeat);
    }, delay);
  }
  playBot(handSeat) {
    const diff = Math.max(0, this.currentBet - handSeat.betRound);
    const maxTarget = Math.min(this.currentBet + this.unit * 5, handSeat.betRound + handSeat.player.chips);
    const minTarget = Math.min(this.currentBet + this.unit, handSeat.betRound + handSeat.player.chips);
    const canRaise = !handSeat.raised && handSeat.player.chips > diff && minTarget > this.currentBet && maxTarget > this.currentBet;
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
      aggression: botAggression(handSeat.seat)
    });
    if (decision.action === "raise" && decision.target === void 0) {
      this.applyAction(handSeat.seat, "call", void 0, true);
      return;
    }
    this.applyAction(
      handSeat.seat,
      decision.action,
      decision.action === "raise" ? decision.target : void 0,
      true
    );
  }
  canCheck(handSeat) {
    return handSeat.betRound >= this.currentBet;
  }
  action(playerId, action, amount) {
    if (this.state !== "playing" || this.phase !== "betting") return { ok: false, error: "\u73B0\u5728\u4E0D\u662F\u4E0B\u6CE8\u65F6\u95F4" };
    const seat = this.seatOf(playerId);
    if (seat < 0) return { ok: false, error: "\u4F60\u4E0D\u5728\u724C\u684C\u4E0A" };
    if (this.turnSeat !== seat) return { ok: false, error: "\u8FD8\u6CA1\u8F6E\u5230\u4F60" };
    const handSeat = this.handSeats.find((entry) => entry.seat === seat);
    if (!handSeat || handSeat.folded || handSeat.player.chips <= 0) return { ok: false, error: "\u5F53\u524D\u65E0\u6CD5\u64CD\u4F5C" };
    return this.applyAction(seat, action, amount, false);
  }
  applyAction(seat, action, amount, fromBot) {
    if (this.phase !== "betting" || this.turnSeat !== seat) return { ok: false, error: "\u8FD8\u6CA1\u8F6E\u5230\u4F60" };
    const handSeat = this.handSeats.find((entry) => entry.seat === seat);
    if (!handSeat || handSeat.folded) return { ok: false, error: "\u5F53\u524D\u65E0\u6CD5\u64CD\u4F5C" };
    const player = handSeat.player;
    const chips = player.chips;
    const name = player.name;
    if (action === "check") {
      if (!this.canCheck(handSeat)) return { ok: false, error: "\u6709\u4E0B\u6CE8\u65F6\u4E0D\u80FD\u8FC7\u724C" };
      handSeat.acted = true;
      this.lastAction = { seat, text: `${name} \u8FC7\u724C` };
    } else if (action === "call") {
      const diff = Math.max(0, this.currentBet - handSeat.betRound);
      const pay = Math.min(diff, chips);
      this.pay(handSeat, pay);
      handSeat.acted = true;
      this.lastAction = {
        seat,
        text: pay > 0 ? `${name} \u8DDF\u6CE8 ${pay}${player.chips === 0 ? "\uFF0C\u5168\u62BC" : ""}` : `${name} \u8FC7\u724C`
      };
    } else if (action === "fold") {
      handSeat.folded = true;
      handSeat.acted = true;
      this.lastAction = { seat, text: `${name} \u5F03\u724C` };
    } else if (action === "allin") {
      if (chips <= 0) return { ok: false, error: "\u6CA1\u6709\u7B79\u7801" };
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
        text: `${name} \u5168\u62BC ${pay}${handSeat.betRound > wasBet ? `\uFF08\u6CE8\u989D ${handSeat.betRound}\uFF09` : ""}`
      };
    } else if (action === "raise") {
      if (handSeat.raised) return { ok: false, error: "\u672C\u8F6E\u5DF2\u7ECF\u52A0\u6CE8\u8FC7\u4E86" };
      const diff = Math.max(0, this.currentBet - handSeat.betRound);
      const minTarget = Math.min(this.currentBet + this.unit, handSeat.betRound + chips);
      const maxTarget = Math.min(this.currentBet + this.unit * 5, handSeat.betRound + chips);
      const requested = amount === void 0 ? minTarget : Number(amount);
      if (!Number.isFinite(requested)) return { ok: false, error: "\u52A0\u6CE8\u91D1\u989D\u65E0\u6548" };
      let target = Math.round(requested / this.unit) * this.unit;
      if (target <= this.currentBet) target = minTarget;
      target = Math.max(minTarget, Math.min(maxTarget, target));
      if (target <= this.currentBet) return { ok: false, error: "\u7B79\u7801\u4E0D\u591F\u52A0\u6CE8" };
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
        text: `${name} \u52A0\u6CE8\u5230 ${handSeat.betRound}${player.chips === 0 ? "\uFF08\u5168\u62BC\uFF09" : ""}`
      };
    } else {
      return { ok: false, error: "\u672A\u77E5\u64CD\u4F5C" };
    }
    if (fromBot && Math.random() < 0.55) {
      const kind = action === "fold" ? "fold" : action === "raise" ? "raise" : action === "allin" ? "allin" : action === "call" ? "call" : "check";
      this.toast(`${name}\uFF1A${botLine(kind)}`);
    }
    if (handSeat.player.chips <= 0) handSeat.allIn = true;
    if (this.pot <= 0) this.pot = this.handSeats.reduce((sum, entry) => sum + entry.totalBet, 0);
    const contenders = this.handSeats.filter((entry) => !entry.folded);
    if (contenders.length === 1) {
      this.finishHand(contenders[0].seat, "\u5176\u4F59\u73A9\u5BB6\u5F03\u724C");
      return { ok: true };
    }
    if (this.isBettingComplete()) {
      this.completeBetting();
      return { ok: true };
    }
    this.advanceTurn(seat);
    return { ok: true };
  }
  pay(handSeat, amount) {
    const pay = Math.max(0, Math.min(amount, handSeat.player.chips));
    handSeat.player.chips -= pay;
    handSeat.betRound += pay;
    handSeat.totalBet += pay;
    this.pot += pay;
  }
  isBettingComplete() {
    const contenders = this.handSeats.filter((entry) => !entry.folded);
    const payable = contenders.filter((entry) => entry.player.chips > 0);
    if (payable.length === 0) return true;
    return payable.every((entry) => entry.acted && entry.betRound >= this.currentBet);
  }
  advanceTurn(fromSeat) {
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
  completeBetting() {
    this.clearTurnTimers();
    this.turnSeat = null;
    this.turnEndsAt = null;
    const stage = this.dealStage;
    if (stage < 5) {
      this.phase = "dealing";
      this.broadcast();
      this.transition(STAGE_MS, () => {
        if (this.state !== "playing" || this.phase !== "dealing") return;
        this.beginBetting(stage + 1);
      });
      return;
    }
    this.showdown();
  }
  /* ---------------------------------------------------------------- 结算 */
  finishHand(winnerSeat, note) {
    this.clearTurnTimers();
    this.turnSeat = null;
    this.turnEndsAt = null;
    this.phase = "showdown";
    const hands = this.handSeats.map((handSeat) => {
      const score = scoreHand(handSeat.cards);
      return {
        seat: handSeat.seat,
        name: handSeat.player.name,
        avatar: handSeat.player.avatar,
        cards: handSeatCards(handSeat.cards),
        score: score.points,
        pattern: score.pattern,
        folded: handSeat.folded,
        delta: 0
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
      note
    };
    this.message = note;
    settleCoins(this.handSeats);
    this.broadcast();
    this.transition(SHOWDOWN_MS, () => this.beginHandover());
  }
  showdown() {
    this.clearTurnTimers();
    this.turnSeat = null;
    this.turnEndsAt = null;
    this.phase = "showdown";
    const contenders = this.handSeats.filter((handSeat) => !handSeat.folded);
    let bestPoints = -1;
    let bestSeats = [];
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
    const hands = this.handSeats.map((handSeat) => {
      const score = scoreHand(handSeat.cards);
      return {
        seat: handSeat.seat,
        name: handSeat.player.name,
        avatar: handSeat.player.avatar,
        cards: handSeatCards(handSeat.cards),
        score: score.points,
        pattern: score.pattern,
        folded: handSeat.folded,
        delta: handSeat.player.chips - handSeat.startChips
      };
    });
    const note = sticky ? `\u70B9\u6570\u76F8\u540C\uFF0C\u7C98\u9505\uFF01\u5E95\u6C60 ${this.pot} \u6EDA\u5165\u4E0B\u4E00\u5C40` : `${hands.find((hand) => hand.seat === bestSeats[0])?.name ?? ""} \u4EE5 ${bestPoints} \u5206\u8D62\u4E0B\u5E95\u6C60 ${this.pot}`;
    this.result = {
      handNo: this.handNo,
      pot: this.pot,
      winners: bestSeats,
      hands,
      sticky,
      carryPot: sticky ? this.pot : 0,
      note
    };
    this.carryPot = sticky ? this.pot : 0;
    this.message = note;
    if (!sticky) settleCoins(this.handSeats);
    this.broadcast();
    this.transition(SHOWDOWN_MS, () => this.beginHandover());
  }
  beginHandover() {
    if (this.state !== "playing") return;
    this.phase = "handover";
    this.nextHandAt = Date.now() + RESULT_MS;
    this.broadcast();
    this.transition(RESULT_MS, () => {
      if (this.state !== "playing") return;
      this.pruneLeaving();
      const seated = this.seats.filter((player) => player !== null);
      if (seated.length < 2) {
        this.stopGame();
        return;
      }
      this.startHand();
    });
  }
  pruneLeaving() {
    for (let seat = 0; seat < MAX_PLAYERS; seat += 1) {
      const player = this.seats[seat];
      if (player && player.leaving) this.detachSeat(seat, player);
    }
  }
  /* ---------------------------------------------------------------- 视图 */
  roomView() {
    const seats = this.seats.map((player, seat) => ({
      seat,
      playerId: player?.id ?? null,
      name: player?.name ?? "",
      avatar: player?.avatar ?? seat,
      chips: player?.chips ?? 0,
      isBot: player?.isBot ?? false,
      trustee: player?.trustee ?? false,
      ready: player?.isBot ? true : player?.ready ?? false,
      connected: player?.isBot ? true : player?.connected ?? false,
      host: player?.id === this.hostId
    }));
    return {
      code: this.code,
      hostId: this.hostId,
      state: this.state,
      maxPlayers: MAX_PLAYERS,
      baseBet: this.baseBet,
      turnSeconds: this.turnSeconds,
      carryPot: this.carryPot,
      seats
    };
  }
  gameView(playerId) {
    if (this.state !== "playing" || this.handSeats.length === 0) return null;
    const mySeat = this.seatOf(playerId);
    const resultHands = /* @__PURE__ */ new Map();
    if (this.result) for (const hand of this.result.hands) resultHands.set(hand.seat, hand);
    const seats = this.seats.map((player, seat) => {
      const handSeat = this.handSeats.find((entry) => entry.seat === seat);
      if (!player || !handSeat) {
        return {
          seat,
          playerId: player?.id ?? null,
          name: player?.name ?? "",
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
          delta: null
        };
      }
      const reveal = this.phase === "showdown" || this.phase === "handover";
      const cards = handSeat.cards.map((card, index) => {
        if (index >= this.dealStage) return null;
        if (seat === mySeat) return card;
        if (index >= 2) return card;
        if (reveal && !handSeat.folded) return card;
        return null;
      });
      const resultHand = resultHands.get(seat);
      let score = null;
      let pattern = null;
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
        delta: reveal && resultHand ? resultHand.delta : null
      };
    });
    let myActions = null;
    if (this.phase === "betting" && this.turnSeat === mySeat) {
      const handSeat = this.handSeats.find((entry) => entry.seat === mySeat);
      if (handSeat && !handSeat.folded && handSeat.player.chips > 0) {
        const diff = Math.max(0, this.currentBet - handSeat.betRound);
        const chips = handSeat.player.chips;
        const minTarget = Math.min(this.currentBet + this.unit, handSeat.betRound + chips);
        const maxTarget = Math.min(this.currentBet + this.unit * 5, handSeat.betRound + chips);
        const canRaise = !handSeat.raised && chips > diff && minTarget > this.currentBet && maxTarget > this.currentBet;
        myActions = {
          canCheck: diff === 0,
          canCall: diff > 0,
          callAmount: Math.min(diff, chips),
          canRaise,
          canFold: true,
          canAllIn: chips > 0,
          raiseMin: minTarget,
          raiseMax: maxTarget,
          myBet: handSeat.betRound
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
      turnSeconds: this.turnSeconds
    };
  }
  broadcast() {
    if (this.disposed) return;
    const room = this.roomView();
    for (const player of this.seats) {
      if (!player || player.isBot || !player.socket) continue;
      send(player.socket, { t: "room", room, game: this.gameView(player.id), playerId: player.id });
    }
  }
  toast(text) {
    for (const player of this.seats) {
      if (!player || player.isBot || !player.socket) continue;
      send(player.socket, { t: "toast", text });
    }
  }
  /* ---------------------------------------------------------------- 计时 */
  transition(ms, callback) {
    if (this.transitionTimer) clearTimeout(this.transitionTimer);
    this.transitionTimer = setTimeout(() => {
      if (this.disposed) return;
      callback();
    }, ms);
  }
  clearTurnTimers() {
    if (this.turnTimer) clearTimeout(this.turnTimer);
    if (this.botTimer) clearTimeout(this.botTimer);
    this.turnTimer = null;
    this.botTimer = null;
  }
  clearTimers() {
    if (this.transitionTimer) clearTimeout(this.transitionTimer);
    this.transitionTimer = null;
    this.clearTurnTimers();
  }
  dispose() {
    this.disposed = true;
    this.clearTimers();
    this.onDispose(this);
  }
};

// src/index.ts
var PORT = Number(process.env.PORT ?? 8787);
var HOST = process.env.HOST ?? "0.0.0.0";
var here = path.dirname(fileURLToPath(import.meta.url));
var MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".map": "application/json; charset=utf-8"
};
function findClientDist() {
  const candidates = [
    path.resolve(process.cwd(), "client/dist"),
    path.resolve(process.cwd(), "../client/dist"),
    path.resolve(here, "../client/dist"),
    path.resolve(here, "../../client/dist")
  ];
  for (const candidate of candidates) {
    if (existsSync(path.join(candidate, "index.html"))) return candidate;
  }
  return null;
}
var clientDist = findClientDist();
async function serveStatic(req, res) {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (url.pathname === "/api/health") {
    res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size, players: players.size }));
    return;
  }
  if (!clientDist) {
    res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
    res.end("\u586B\u5927\u5751\u670D\u52A1\u5DF2\u542F\u52A8\u3002\u5F00\u53D1\u6A21\u5F0F\u8BF7\u8BBF\u95EE Vite \u5730\u5740\uFF08\u9ED8\u8BA4 http://localhost:5173\uFF09\u3002");
    return;
  }
  const relative = decodeURIComponent(url.pathname).replace(/^\/+/, "");
  const target = path.resolve(clientDist, relative || "index.html");
  if (!target.startsWith(clientDist)) {
    res.writeHead(403);
    res.end("forbidden");
    return;
  }
  try {
    const body = await readFile(target);
    const ext = path.extname(target).toLowerCase();
    res.writeHead(200, {
      "content-type": MIME[ext] ?? "application/octet-stream",
      "cache-control": ext === ".html" ? "no-cache" : "public, max-age=3600"
    });
    res.end(body);
  } catch {
    if (path.extname(target)) {
      res.writeHead(404);
      res.end("not found");
      return;
    }
    try {
      const body = await readFile(path.join(clientDist, "index.html"));
      res.writeHead(200, { "content-type": MIME[".html"], "cache-control": "no-cache" });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end("not found");
    }
  }
}
var players = /* @__PURE__ */ new Map();
var rooms = /* @__PURE__ */ new Map();
var CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function createCode() {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    let code = "";
    for (let i = 0; i < 4; i += 1) {
      code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return Math.random().toString(36).slice(2, 6).toUpperCase();
}
function cleanName(raw, fallback) {
  const text = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
  return (text || fallback).slice(0, 12);
}
function newPlayer(id, name) {
  return {
    id,
    name,
    avatar: Math.floor(Math.random() * 8),
    socket: null,
    connected: true,
    roomCode: null,
    seat: -1,
    isBot: false,
    trustee: false,
    chips: 1e3,
    ready: false,
    leaving: false,
    lastSeen: Date.now()
  };
}
function disposeRoom(room) {
  for (const player of room.seats) {
    if (!player) continue;
    player.roomCode = null;
    player.seat = -1;
  }
  room.dispose();
  rooms.delete(room.code);
}
function leaveRoom(player) {
  if (!player.roomCode) return;
  const room = rooms.get(player.roomCode);
  player.roomCode = null;
  if (!room) return;
  const seat = room.seatOf(player.id);
  if (seat >= 0) room.removePlayer(seat);
  if (room.seatedCount === 0) disposeRoom(room);
}
function send2(socket, message) {
  if (!socket || socket.readyState !== 1) return;
  try {
    socket.send(JSON.stringify(message));
  } catch {
  }
}
function sendState(player, room) {
  send2(player.socket, {
    t: "room",
    room: room ? room.roomView() : null,
    game: room ? room.gameView(player.id) : null,
    playerId: player.id
  });
}
function createRoomFor(player) {
  leaveRoom(player);
  const code = createCode();
  const room = new Room(code, (disposed) => {
    rooms.delete(disposed.code);
  });
  rooms.set(code, room);
  room.addPlayer(player);
  return room;
}
var server = http.createServer((req, res) => {
  void serveStatic(req, res);
});
var wss = new WebSocketServer({ server, path: "/ws" });
wss.on("connection", (socket, req) => {
  const connection = { player: null, socket, username: null };
  try {
    if (req?.headers["x-user"]) connection.username = decodeURIComponent(String(req.headers["x-user"])) || null;
  } catch {
    connection.username = null;
  }
  socket.on("message", (raw) => {
    let message;
    try {
      message = JSON.parse(String(raw));
    } catch {
      send2(socket, { t: "error", message: "\u6D88\u606F\u683C\u5F0F\u4E0D\u6B63\u786E" });
      return;
    }
    try {
      handleMessage(connection, message);
    } catch (error) {
      console.error("[message]", error);
      send2(socket, { t: "error", message: "\u670D\u52A1\u5668\u5904\u7406\u5931\u8D25\uFF0C\u8BF7\u91CD\u8BD5" });
    }
  });
  socket.on("close", () => {
    const player = connection.player;
    if (!player) return;
    player.connected = false;
    player.lastSeen = Date.now();
    if (player.socket === socket) player.socket = null;
    const room = player.roomCode ? rooms.get(player.roomCode) : null;
    if (room) room.broadcast();
  });
  socket.on("error", () => {
  });
});
function handleMessage(connection, message) {
  const { socket } = connection;
  if (message.t === "hello") {
    const sessionId = String(message.sessionId ?? "").slice(0, 64);
    if (!sessionId) {
      send2(socket, { t: "error", message: "\u7F3A\u5C11\u4F1A\u8BDD\u6807\u8BC6" });
      return;
    }
    let player2 = players.get(sessionId);
    if (!player2) {
      player2 = newPlayer(sessionId, cleanName(message.name, "\u4E1C\u5317\u8001\u94C1"));
      players.set(sessionId, player2);
    }
    if (!player2.username && connection.username) player2.username = connection.username;
    if (player2.socket && player2.socket !== socket && player2.socket.readyState === 1) {
      try {
        player2.socket.close(4e3, "\u65B0\u7684\u8FDE\u63A5\u5DF2\u63A5\u7BA1");
      } catch {
      }
    }
    player2.name = cleanName(message.name, player2.name);
    player2.socket = socket;
    player2.connected = true;
    player2.lastSeen = Date.now();
    connection.player = player2;
    send2(socket, { t: "welcome", sessionId: player2.id, playerId: player2.id, name: player2.name });
    const room = player2.roomCode ? rooms.get(player2.roomCode) : null;
    if (room && room.seatOf(player2.id) >= 0) {
      room.attachPlayer(player2);
      sendState(player2, room);
    } else {
      player2.roomCode = null;
      sendState(player2, null);
    }
    return;
  }
  const player = connection.player;
  if (!player) {
    send2(socket, { t: "error", message: "\u8BF7\u5148\u5EFA\u7ACB\u4F1A\u8BDD" });
    return;
  }
  player.lastSeen = Date.now();
  switch (message.t) {
    case "create": {
      player.name = cleanName(message.name, player.name);
      player.ready = false;
      createRoomFor(player);
      send2(socket, { t: "toast", text: `\u623F\u95F4 ${player.roomCode} \u5DF2\u521B\u5EFA\uFF0C\u628A\u623F\u53F7\u53D1\u7ED9\u597D\u53CB\u5427`, tone: "success" });
      return;
    }
    case "quick": {
      player.name = cleanName(message.name, player.name);
      player.ready = true;
      const room = createRoomFor(player);
      while (room.seatedCount < 4) {
        if (!room.addBot()) break;
      }
      for (const seat of room.seats) if (seat && !seat.isBot) seat.ready = true;
      if (!room.startGame()) {
        send2(socket, { t: "error", message: "\u5F00\u5C40\u5931\u8D25\uFF0C\u8BF7\u91CD\u8BD5" });
      }
      return;
    }
    case "join": {
      const code = String(message.code ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4);
      const room = rooms.get(code);
      if (!room) {
        send2(socket, { t: "error", message: "\u623F\u95F4\u4E0D\u5B58\u5728\uFF0C\u68C0\u67E5\u4E00\u4E0B\u623F\u53F7" });
        return;
      }
      if (player.roomCode === code && room.seatOf(player.id) >= 0) {
        sendState(player, room);
        return;
      }
      if (room.state !== "waiting") {
        send2(socket, { t: "error", message: "\u8FD9\u5C40\u5DF2\u7ECF\u5F00\u59CB\u4E86\uFF0C\u7B49\u4E0B\u4E00\u5C40\u5427" });
        return;
      }
      player.name = cleanName(message.name, player.name);
      player.ready = false;
      leaveRoom(player);
      if (!room.addPlayer(player)) {
        send2(socket, { t: "error", message: "\u623F\u95F4\u6EE1\u4E86" });
        return;
      }
      send2(socket, { t: "toast", text: `\u5DF2\u52A0\u5165\u623F\u95F4 ${code}`, tone: "success" });
      return;
    }
    case "leave": {
      if (!player.roomCode) {
        sendState(player, null);
        return;
      }
      const room = rooms.get(player.roomCode);
      leaveRoom(player);
      sendState(player, null);
      if (room) room.toast(`${player.name} \u79BB\u5F00\u4E86\u623F\u95F4`);
      return;
    }
    case "ready": {
      const room = player.roomCode ? rooms.get(player.roomCode) : null;
      if (room) room.setReady(player.id, Boolean(message.ready));
      return;
    }
    case "addBot": {
      const room = player.roomCode ? rooms.get(player.roomCode) : null;
      if (!room) return;
      if (room.hostId !== player.id) {
        send2(socket, { t: "error", message: "\u53EA\u6709\u623F\u4E3B\u53EF\u4EE5\u6DFB\u52A0\u673A\u5668\u4EBA" });
        return;
      }
      if (!room.addBot()) send2(socket, { t: "error", message: "\u6CA1\u6709\u7A7A\u4F4D\u4E86" });
      return;
    }
    case "removePlayer": {
      const room = player.roomCode ? rooms.get(player.roomCode) : null;
      if (!room) return;
      if (room.hostId !== player.id) {
        send2(socket, { t: "error", message: "\u53EA\u6709\u623F\u4E3B\u53EF\u4EE5\u79FB\u51FA\u73A9\u5BB6" });
        return;
      }
      const seat = Number(message.seat);
      const target = room.seats[seat];
      if (!target || target.id === player.id) return;
      room.removePlayer(seat);
      if (!target.isBot && target.socket) {
        target.roomCode = null;
        sendState(target, null);
        send2(target.socket, { t: "toast", text: "\u4F60\u5DF2\u88AB\u623F\u4E3B\u79FB\u51FA\u623F\u95F4" });
      }
      return;
    }
    case "start": {
      const room = player.roomCode ? rooms.get(player.roomCode) : null;
      if (!room) return;
      if (room.hostId !== player.id) {
        send2(socket, { t: "error", message: "\u53EA\u6709\u623F\u4E3B\u53EF\u4EE5\u5F00\u5C40" });
        return;
      }
      if (!room.startGame()) {
        send2(socket, { t: "error", message: "\u81F3\u5C11\u9700\u8981 2 \u4EBA\uFF0C\u4E14\u6240\u6709\u73A9\u5BB6\u90FD\u5DF2\u51C6\u5907" });
      }
      return;
    }
    case "stop": {
      const room = player.roomCode ? rooms.get(player.roomCode) : null;
      if (!room) return;
      if (room.hostId !== player.id) {
        send2(socket, { t: "error", message: "\u53EA\u6709\u623F\u4E3B\u53EF\u4EE5\u7ED3\u675F\u5BF9\u5C40" });
        return;
      }
      room.stopGame();
      room.toast("\u623F\u4E3B\u7ED3\u675F\u4E86\u672C\u573A\u5BF9\u5C40");
      return;
    }
    case "action": {
      const room = player.roomCode ? rooms.get(player.roomCode) : null;
      if (!room) return;
      const result = room.action(player.id, message.action, message.amount);
      if (!result.ok && result.error) send2(socket, { t: "error", message: result.error });
      return;
    }
    case "trustee": {
      const room = player.roomCode ? rooms.get(player.roomCode) : null;
      if (!room) return;
      room.setTrustee(player.id, message.on === true);
      return;
    }
    case "ping": {
      send2(socket, { t: "pong", at: message.at });
      return;
    }
    default:
      return;
  }
}
setInterval(() => {
  const now = Date.now();
  for (const room of [...rooms.values()]) {
    const humans = room.seats.filter((player) => Boolean(player && !player.isBot));
    if (humans.length === 0) {
      disposeRoom(room);
      continue;
    }
    const anyConnected = humans.some((player) => player.connected);
    const stale = humans.every((player) => !player.connected && now - player.lastSeen > 5 * 60 * 1e3);
    if (!anyConnected && stale) disposeRoom(room);
  }
  for (const [id, player] of players) {
    if (!player.roomCode && !player.connected && now - player.lastSeen > 30 * 60 * 1e3) {
      players.delete(id);
    }
  }
}, 3e4);
server.listen(PORT, HOST, () => {
  console.log(`[\u586B\u5927\u5751] \u670D\u52A1\u5DF2\u542F\u52A8\uFF1Ahttp://localhost:${PORT}`);
  for (const address of Object.values(os.networkInterfaces()).flat()) {
    if (!address || address.internal || address.family !== "IPv4") continue;
    console.log(`[\u586B\u5927\u5751] \u5C40\u57DF\u7F51\u8BBF\u95EE\uFF1Ahttp://${address.address}:${PORT}`);
  }
  if (!clientDist) {
    console.log("[\u586B\u5927\u5751] \u672A\u627E\u5230 client/dist\uFF0C\u5F00\u53D1\u6A21\u5F0F\u8BF7\u7528 npm run dev \u5E76\u8BBF\u95EE Vite \u5730\u5740");
  }
});
