import type { CarNode } from '../../../shared-dsa/dsa';
import type { WarningAlert } from '../../../shared-dsa/voiceAlert';

export interface PacketLog {
  id: string;
  timestamp: number;
  type: 'BEACON' | 'EMERGENCY' | 'TTL_EXPIRE' | 'RELAY';
  fromId: string;
  summary: string;
}

export type CommsMessage =
  | { kind: 'BEACON'; node: CarNode }
  | { kind: 'EMERGENCY'; node: CarNode; etaSeconds: number }
  | {
      kind: 'SIGN_STATE';
      signId: string;
      mode: 'SIGNAL' | 'SIGN';
      phase: string;
      signText: string;
      lat: number;
      lng: number;
      timestamp: number;
    }
  | { kind: 'WARNING_ALERT'; alert: WarningAlert }
  | { kind: 'ALERT_ACK'; alertId: string; nodeId: string; timestamp: number };

const CHANNEL_NAME = 'dsa-car-node-mesh';
let sharedAudioCtx: AudioContext | null = null;

export function playEmergencyAlert(): void {
  try {
    if (!sharedAudioCtx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume();
    }
    const ctx = sharedAudioCtx;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.18);
    osc.frequency.exponentialRampToValueAtTime(660, ctx.currentTime + 0.36);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.4);
  } catch {
    // Ignore audio errors if blocked by browser autoplay policy
  }
}

export class NodeComms {
  private bc: BroadcastChannel | null = null;
  private ws: WebSocket | null = null;
  private onMessageCb: (msg: CommsMessage) => void;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectDelay = 1000;
  private closed = false;
  public wsConnected = false;
  public lastError: string | null = null;
  private onErrorCb?: (err: string | null) => void;

  constructor(
    onMessage: (msg: CommsMessage) => void,
    wsUrl?: string,
    onError?: (err: string | null) => void,
  ) {
    this.onMessageCb = onMessage;
    this.onErrorCb = onError;

    if (typeof BroadcastChannel !== 'undefined') {
      this.bc = new BroadcastChannel(CHANNEL_NAME);
      this.bc.onmessage = (ev) => {
        if (this.isValidCommsMessage(ev.data)) {
          this.onMessageCb(ev.data);
        }
      };
    }

    if (wsUrl) {
      const normalizedUrl =
        typeof window !== 'undefined' &&
        window.location.protocol === 'https:' &&
        wsUrl.startsWith('ws://')
          ? wsUrl.replace(/^ws:\/\//, 'wss://')
          : wsUrl;
      this.connectWebSocket(normalizedUrl);
    }
  }

  private isValidCommsMessage(data: unknown): data is CommsMessage {
    if (!data || typeof data !== 'object') return false;
    const msg = data as Record<string, unknown>;
    if (msg.kind === 'BEACON' || msg.kind === 'EMERGENCY') {
      const node = msg.node as Record<string, unknown> | undefined;
      return (
        !!node &&
        typeof node.id === 'string' &&
        node.id.length > 0 &&
        typeof node.lat === 'number' &&
        Number.isFinite(node.lat) &&
        typeof node.lng === 'number' &&
        Number.isFinite(node.lng)
      );
    }
    return (
      msg.kind === 'SIGN_STATE' ||
      msg.kind === 'WARNING_ALERT' ||
      msg.kind === 'ALERT_ACK'
    );
  }

  private connectWebSocket(url: string): void {
    if (this.closed) return;
    try {
      this.ws = new WebSocket(url);
      this.ws.onopen = () => {
        this.wsConnected = true;
        this.lastError = null;
        this.onErrorCb?.(null);
        this.reconnectDelay = 1000;
      };
      this.ws.onclose = () => {
        this.wsConnected = false;
        if (!this.closed) {
          this.reconnectTimer = setTimeout(() => {
            this.reconnectDelay = Math.min(this.reconnectDelay * 2, 16000);
            this.connectWebSocket(url);
          }, this.reconnectDelay);
        }
      };
      this.ws.onerror = () => {
        this.wsConnected = false;
        const msg = url.startsWith('wss://')
          ? `WSS connection to ${url} failed. If using a self-signed cert, open ${url.replace(/^wss:\/\//, 'https://')} in your browser and accept the certificate.`
          : `WebSocket connection to ${url} failed. Ensure relay-server is running.`;
        this.lastError = msg;
        this.onErrorCb?.(msg);
      };
      this.ws.onmessage = (ev) => {
        try {
          const parsed: unknown = JSON.parse(ev.data);
          if (this.isValidCommsMessage(parsed)) {
            this.onMessageCb(parsed);
          }
        } catch {
          // Ignore malformed packets
        }
      };
    } catch {
      this.wsConnected = false;
    }
  }

  broadcast(msg: CommsMessage): void {
    this.bc?.postMessage(msg);
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  close(): void {
    this.closed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.bc?.close();
    this.ws?.close();
  }
}
