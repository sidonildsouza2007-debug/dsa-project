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

export function playEmergencyAlert(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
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
  public wsConnected = false;

  constructor(onMessage: (msg: CommsMessage) => void, wsUrl?: string) {
    this.onMessageCb = onMessage;

    if (typeof BroadcastChannel !== 'undefined') {
      this.bc = new BroadcastChannel(CHANNEL_NAME);
      this.bc.onmessage = (ev) => {
        if (
          ev.data &&
          (ev.data.kind === 'BEACON' ||
            ev.data.kind === 'EMERGENCY' ||
            ev.data.kind === 'SIGN_STATE' ||
            ev.data.kind === 'WARNING_ALERT' ||
            ev.data.kind === 'ALERT_ACK')
        ) {
          this.onMessageCb(ev.data as CommsMessage);
        }
      };
    }

    if (wsUrl) {
      this.connectWebSocket(wsUrl);
    }
  }

  private connectWebSocket(url: string): void {
    try {
      this.ws = new WebSocket(url);
      this.ws.onopen = () => {
        this.wsConnected = true;
      };
      this.ws.onclose = () => {
        this.wsConnected = false;
      };
      this.ws.onerror = () => {
        this.wsConnected = false;
      };
      this.ws.onmessage = (ev) => {
        try {
          const parsed = JSON.parse(ev.data) as CommsMessage;
          if (
            parsed.kind === 'BEACON' ||
            parsed.kind === 'EMERGENCY' ||
            parsed.kind === 'SIGN_STATE' ||
            parsed.kind === 'WARNING_ALERT' ||
            parsed.kind === 'ALERT_ACK'
          ) {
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
    this.bc?.close();
    this.ws?.close();
  }
}
