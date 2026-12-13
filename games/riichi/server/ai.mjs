// 日本麻将简易 AI：以向听数为主，牌效率启发式选牌
import { idx, toCounts, shanten, waits } from './riichi.mjs';

function usefulness(t, hand) {
  const i = idx(t);
  const c = toCounts(hand);
  let u = 0;
  if (c[i] >= 2) u += 3;
  if (i < 27) {
    const n = i % 9;
    if (n >= 1 && c[i - 1]) u += 2;
    if (n <= 7 && c[i + 1]) u += 2;
    if (n >= 2 && c[i - 2]) u += 1;
    if (n <= 6 && c[i + 2]) u += 1;
  }
  return u;
}

// 选择一张牌打出；riichi 为真时只能用保持听牌的牌
export function aiDiscard(hand, melds = [], riichi = false) {
  const uniq = [...new Set(hand)];
  let best = null, bestKey = null;
  for (const t of uniq) {
    const rest = hand.slice();
    rest.splice(rest.indexOf(t), 1);
    if (riichi && waits(rest, melds).length === 0) continue;
    const sh = shanten(rest, melds);
    const key = [sh, usefulness(t, hand), Math.random()];
    if (!bestKey || key[0] < bestKey[0] ||
      (key[0] === bestKey[0] && key[1] < bestKey[1]) ||
      (key[0] === bestKey[0] && key[1] === bestKey[1] && key[2] < bestKey[2])) {
      bestKey = key;
      best = t;
    }
  }
  return best || hand[0];
}

export function aiCanRiichi(hand13, melds, score) {
  return score >= 1000 && waits(hand13, melds).length > 0;
}

// AI 是否宣告立直（保守：听牌即立直，除非是役牌单骑等特殊情况——简化处理）
export function aiWantRiichi(hand13, melds, score) {
  return aiCanRiichi(hand13, melds, score);
}
