import type { ClientMessage, ServerMessage } from '@shared/types';

export type NetStatus = 'connecting' | 'open' | 'closed';

/** 带自动重连的 WebSocket 客户端。 */
export class Net {
  onMessage: (message: ServerMessage) => void = () => {};
  onStatus: (status: NetStatus) => void = () => {};

  private socket: WebSocket | null = null;
  private queue: ClientMessage[] = [];
  private retryTimer: number | null = null;
  private attempts = 0;
  private handshake: ClientMessage | null = null;
  private started = false;

  setHandshake(sessionId: string, name: string): void {
    this.handshake = { t: 'hello', sessionId, name };
  }

  connect(): void {
    this.started = true;
    this.open();
  }

  private open(): void {
    if (!this.started) return;
    if (this.socket && (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING)) {
      return;
    }
    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    this.onStatus('connecting');
    const protocol = location.protocol === 'https:' ? 'wss' : 'ws';
    const base = location.pathname.replace(/\/[^/]*$/, '/');
    const url = `${protocol}://${location.host}${base}ws`;
    let socket: WebSocket;
    try {
      socket = new WebSocket(url);
    } catch {
      this.scheduleRetry();
      return;
    }
    this.socket = socket;

    socket.onopen = () => {
      this.attempts = 0;
      this.onStatus('open');
      if (this.handshake) socket.send(JSON.stringify(this.handshake));
      const pending = this.queue;
      this.queue = [];
      for (const message of pending) socket.send(JSON.stringify(message));
    };

    socket.onmessage = (event) => {
      try {
        const parsed = JSON.parse(String(event.data)) as ServerMessage;
        this.onMessage(parsed);
      } catch {
        // 忽略无法解析的消息。
      }
    };

    socket.onclose = () => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.onStatus('closed');
      this.scheduleRetry();
    };

    socket.onerror = () => {
      try {
        socket.close();
      } catch {
        // 忽略。
      }
    };
  }

  private scheduleRetry(): void {
    if (!this.started || this.retryTimer !== null) return;
    this.attempts += 1;
    const delay = Math.min(5000, 800 + this.attempts * 700);
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = null;
      this.open();
    }, delay);
  }

  send(message: ClientMessage): void {
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify(message));
      return;
    }
    this.queue.push(message);
    this.open();
  }

  get connected(): boolean {
    return this.socket?.readyState === WebSocket.OPEN;
  }
}
