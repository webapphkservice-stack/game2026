/** 房间与对局的网络协议（前后端共用）。 */
import type { Card } from './cards';

export type ActionType = 'check' | 'call' | 'raise' | 'fold' | 'allin';

export type RoomState = 'waiting' | 'playing';

export type HandPhase = 'dealing' | 'betting' | 'showdown' | 'handover';

export interface RoomSeatView {
  readonly seat: number;
  readonly playerId: string | null;
  readonly name: string;
  readonly avatar: number;
  readonly chips: number;
  readonly isBot: boolean;
  readonly ready: boolean;
  readonly connected: boolean;
  readonly host: boolean;
}

export interface RoomView {
  readonly code: string;
  readonly hostId: string;
  readonly state: RoomState;
  readonly maxPlayers: number;
  readonly baseBet: number;
  readonly turnSeconds: number;
  readonly carryPot: number;
  readonly seats: readonly RoomSeatView[];
}

export interface SeatView {
  readonly seat: number;
  readonly playerId: string | null;
  readonly name: string;
  readonly avatar: number;
  readonly isBot: boolean;
  readonly trustee: boolean;
  readonly chips: number;
  readonly connected: boolean;
  /** 本轮已下的注。 */
  readonly bet: number;
  /** 本局累计投入。 */
  readonly totalBet: number;
  readonly folded: boolean;
  readonly allIn: boolean;
  readonly ready: boolean;
  /** 五个位置；null 表示未发出或不可见。 */
  readonly cards: readonly (Card | null)[];
  readonly score: number | null;
  readonly pattern: string | null;
  readonly winner: boolean;
  readonly delta: number | null;
}

export interface MyActions {
  readonly canCheck: boolean;
  readonly canCall: boolean;
  readonly callAmount: number;
  readonly canRaise: boolean;
  readonly canFold: boolean;
  readonly canAllIn: boolean;
  /** 加注后的本轮总额下限。 */
  readonly raiseMin: number;
  /** 加注后的本轮总额上限。 */
  readonly raiseMax: number;
  /** 我本轮已经下的注。 */
  readonly myBet: number;
}

export interface ResultHand {
  readonly seat: number;
  readonly name: string;
  readonly avatar: number;
  readonly cards: readonly Card[];
  readonly score: number;
  readonly pattern: string;
  readonly folded: boolean;
  readonly delta: number;
}

export interface HandResult {
  readonly handNo: number;
  readonly pot: number;
  readonly winners: readonly number[];
  readonly hands: readonly ResultHand[];
  /** 同分粘锅。 */
  readonly sticky: boolean;
  readonly carryPot: number;
  readonly note: string;
}

export interface GameView {
  readonly handNo: number;
  readonly phase: HandPhase;
  /** 每人已发到第几张：0、3、4、5。 */
  readonly dealStage: number;
  readonly bettingRound: number;
  readonly seats: readonly SeatView[];
  readonly pot: number;
  readonly carryIn: number;
  readonly unit: number;
  readonly currentBet: number;
  readonly turnSeat: number | null;
  readonly turnEndsAt: number | null;
  readonly dealerSeat: number;
  readonly openerSeat: number;
  readonly mySeat: number;
  readonly myActions: MyActions | null;
  readonly lastAction: { readonly seat: number; readonly text: string } | null;
  readonly message: string | null;
  readonly result: HandResult | null;
  readonly nextHandAt: number | null;
  readonly baseBet: number;
  readonly turnSeconds: number;
}

export type ClientMessage =
  | { readonly t: 'hello'; readonly sessionId: string; readonly name: string }
  | { readonly t: 'create'; readonly name: string }
  | { readonly t: 'quick'; readonly name: string }
  | { readonly t: 'join'; readonly code: string; readonly name: string }
  | { readonly t: 'leave' }
  | { readonly t: 'ready'; readonly ready: boolean }
  | { readonly t: 'addBot' }
  | { readonly t: 'removePlayer'; readonly seat: number }
  | { readonly t: 'start' }
  | { readonly t: 'stop' }
  | { readonly t: 'action'; readonly action: ActionType; readonly amount?: number }
  | { readonly t: 'trustee'; readonly on: boolean }
  | { readonly t: 'ping'; readonly at: number };

export type ServerMessage =
  | { readonly t: 'welcome'; readonly sessionId: string; readonly playerId: string; readonly name: string }
  | {
      readonly t: 'room';
      readonly room: RoomView | null;
      readonly game: GameView | null;
      readonly playerId: string;
    }
  | { readonly t: 'game'; readonly game: GameView }
  | { readonly t: 'toast'; readonly text: string; readonly tone?: 'info' | 'success' | 'error' }
  | { readonly t: 'error'; readonly message: string }
  | { readonly t: 'pong'; readonly at: number };
