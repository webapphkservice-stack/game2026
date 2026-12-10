// 美国麻将 AI 机器人决策（服务端）
import { CARD, tileName, isJoker, isFlower } from './mahjong.mjs';

const SUITS = ['w', 'p', 's'];

// 牌是否属于某行牌型的槽需求（用于保留/打出判断）
function tileFitLines(hand) {
  // 每行计算"可填张数"（Joker 不算，评估自然牌贴合度）
  const scores = [];
  for (const line of CARD) {
    let fit = 0;
    for (const slot of line.slots) {
      let c = 0;
      for (const t of hand) {
        if (isJoker(t)) continue;
        if (slot.f) { if (isFlower(t)) c++; continue; }
        if (slot.t) { if (t === slot.t) c++; continue; }
        if (t[0] === slot.s) {
          if (line.evenOnly && +t[1] % 2 !== 0) continue;
          if (line.nineOnly && +t[1] % 3 !== 0) continue;
          c++;
        }
      }
      fit += Math.min(slot.n, c);
    }
    scores.push({ line, fit });
  }
  return scores.sort((a, b) => b.fit - a.fit);
}

// AI 当前目标行（fit 最高）
function pickLine(hand, melds = []) {
  const scores = tileFitLines(hand).filter(s => !(s.line.concealed && melds.length > 0));
  return scores[0]?.line || CARD[0];
}

// 一张牌对目标行的贴合度（0-3：3=槽精确需求）
function tileValue(t, line) {
  if (isJoker(t)) return 10; // Joker 是宝
  for (const slot of line.slots) {
    if (slot.f) { if (isFlower(t)) return Math.min(3, slot.n); continue; }
    if (slot.t) {
      if (t === slot.t) return Math.min(3, slot.n);
      continue;
    }
    if (t[0] === slot.s) {
      if (line.evenOnly && +t[1] % 2 !== 0) continue;
      if (line.nineOnly && +t[1] % 3 !== 0) continue;
      return Math.min(3, slot.n);
    }
  }
  return 0;
}

// 选出要打出的牌：目标行贴合度最低的（同分先打字牌孤张/边张）
export function aiDiscard(hand, melds) {
  const line = pickLine(hand, melds);
  let best = null, bestV = Infinity;
  const jokers = hand.filter(isJoker).length;
  for (const t of [...new Set(hand)]) {
    if (isJoker(t)) continue; // Joker 永不打
    let v = tileValue(t, line);
    // 若手有 Joker，非目标行牌先打
    if (jokers > 0) v -= 0.5;
    if (t[0] === 'z' && v <= 1) v -= 1;
    if (v < bestV) { bestV = v; best = t; }
  }
  return best || hand[0];
}

// 查尔斯顿换牌：传 3 张与目标行贴合度最低的（不可传 Joker）
export function aiCharleston(hand, dir) {
  const line = pickLine(hand);
  const scored = [...new Set(hand)]
    .filter(t => !isJoker(t))
    .map(t => ({ t, v: tileValue(t, line) + (isFlower(t) ? 0.5 : 0) }))
    .sort((a, b) => a.v - b.v);
  const tiles = scored.slice(0, 3).map(x => x.t);
  return { t: 'charleston', tiles };
}

// 他人打出后：是否碰 / 杠 / 昆 / 胡
export function aiRespond(hand, melds, actions, tile) {
  if (actions.hu) return 'hu';
  if (isJoker(tile) || isFlower(tile)) return 'pass';
  const line = pickLine(hand, melds);
  const v = tileValue(tile, line);
  // 牌属于目标行且槽需求 >=3 才叫
  if (v >= 3) {
    if (actions.quint) return 'quint';
    if (actions.gang) return 'gang';
    if (actions.peng) return 'peng';
  }
  return 'pass';
}

// 自己回合：自摸胡 / 暗杠 / 补杠 / 打牌
export function aiTurn(hand, melds, options) {
  if (options.hu) return { a: 'hu' };
  if (options.bugang && options.bugang.length) {
    const line = pickLine(hand, melds);
    const t = options.bugang[0];
    if (tileValue(t, line) >= 3) return { a: 'bugang', tile: t };
  }
  if (options.angang && options.angang.length) {
    const line = pickLine(hand, melds);
    for (const t of options.angang) {
      if (tileValue(t, line) >= 3) return { a: 'angang', tile: t };
    }
  }
  return { a: 'discard', tile: aiDiscard(hand, melds) };
}
