export type AlertSeverity = 'CRITICAL' | 'HIGH' | 'ADVISORY';
export type AlertTarget = 'ALL' | 'MOBILE' | 'SIGN' | 'ZONE';

export interface WarningAlert {
  id: string;
  severity: AlertSeverity;
  target: AlertTarget;
  message: string;
  zoneId?: string;
  timestamp: number;
}

const SEVERITY_RANK: Record<AlertSeverity, number> = {
  CRITICAL: 1,
  HIGH: 2,
  ADVISORY: 3,
};

/**
 * Min-Heap Priority Queue + Hash Map Cooldown Voice Alert Engine
 * using Web Speech API with Web Audio API chime fallback.
 */
export class VoiceAlertEngine {
  private heap: WarningAlert[] = [];
  private cooldownMap = new Map<string, number>();
  private cooldownMs: number;
  private isSpeaking = false;
  private currentSeverity: AlertSeverity | null = null;
  private utteranceToken = 0;
  private audioCtx: AudioContext | null = null;

  public enabled = false;
  public muted = false;
  public volume = 1.0;
  public rate = 1.05;

  constructor(cooldownMs = 8000) {
    this.cooldownMs = cooldownMs;
  }

  unlock(): void {
    this.enabled = true;
    this.playChime('ADVISORY');
  }

  dispose(): void {
    this.utteranceToken++;
    this.isSpeaking = false;
    this.currentSeverity = null;
    this.heap = [];
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
  }

  enqueue(alert: WarningAlert): boolean {
    const key = `${alert.severity}:${alert.message}`;
    const now = Date.now();
    for (const [k, ts] of this.cooldownMap.entries()) {
      if (now - ts >= this.cooldownMs) {
        this.cooldownMap.delete(k);
      }
    }
    const lastSpoken = this.cooldownMap.get(key);
    if (lastSpoken !== undefined && now - lastSpoken < this.cooldownMs) {
      return false;
    }

    // Interrupt lower-priority speech if a CRITICAL alert arrives
    if (
      alert.severity === 'CRITICAL' &&
      this.isSpeaking &&
      this.currentSeverity !== 'CRITICAL' &&
      typeof window !== 'undefined' &&
      'speechSynthesis' in window
    ) {
      this.utteranceToken++;
      window.speechSynthesis.cancel();
      this.isSpeaking = false;
    }

    if (this.heap.length >= 20) {
      return false;
    }
    this.heap.push(alert);
    this.bubbleUp(this.heap.length - 1);
    this.processNext();
    return true;
  }

  private processNext(): void {
    if (this.isSpeaking || this.heap.length === 0) return;
    const next = this.pop();
    if (!next) return;

    if (!this.enabled || this.muted) {
      return;
    }

    const key = `${next.severity}:${next.message}`;
    this.cooldownMap.set(key, Date.now());

    this.isSpeaking = true;
    this.currentSeverity = next.severity;
    this.playChime(next.severity);

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        const token = ++this.utteranceToken;
        const utter = new SpeechSynthesisUtterance(next.message);
        utter.volume = this.volume;
        utter.rate = this.rate;
        utter.onend = () => {
          if (token !== this.utteranceToken) return;
          this.isSpeaking = false;
          this.currentSeverity = null;
          this.processNext();
        };
        utter.onerror = () => {
          if (token !== this.utteranceToken) return;
          this.isSpeaking = false;
          this.currentSeverity = null;
          this.processNext();
        };
        window.speechSynthesis.speak(utter);
        return;
      } catch {
        // Fallback below
      }
    }

    setTimeout(() => {
      this.isSpeaking = false;
      this.currentSeverity = null;
      this.processNext();
    }, 1200);
  }

  private playChime(severity: AlertSeverity): void {
    try {
      if (!this.audioCtx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        this.audioCtx = new AudioCtx();
      }
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume();
      }
      const ctx = this.audioCtx;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = severity === 'CRITICAL' ? 'sawtooth' : 'sine';
      osc.frequency.setValueAtTime(severity === 'CRITICAL' ? 880 : 520, ctx.currentTime);
      gain.gain.setValueAtTime(0.08 * this.volume, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.25);
    } catch {
      // Ignore audio errors
    }
  }

  private pop(): WarningAlert | undefined {
    if (this.heap.length === 0) return undefined;
    const top = this.heap[0];
    const last = this.heap.pop()!;
    if (this.heap.length > 0) {
      this.heap[0] = last;
      this.sinkDown(0);
    }
    return top;
  }

  private compareAlerts(a: WarningAlert, b: WarningAlert): number {
    const rankDiff = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
    if (rankDiff !== 0) return rankDiff;
    return a.timestamp - b.timestamp;
  }

  private bubbleUp(idx: number): void {
    while (idx > 0) {
      const parent = Math.floor((idx - 1) / 2);
      if (this.compareAlerts(this.heap[idx], this.heap[parent]) >= 0) {
        break;
      }
      [this.heap[idx], this.heap[parent]] = [this.heap[parent], this.heap[idx]];
      idx = parent;
    }
  }

  private sinkDown(idx: number): void {
    const len = this.heap.length;
    while (true) {
      let smallest = idx;
      const l = 2 * idx + 1;
      const r = 2 * idx + 2;
      if (l < len && this.compareAlerts(this.heap[l], this.heap[smallest]) < 0) {
        smallest = l;
      }
      if (r < len && this.compareAlerts(this.heap[r], this.heap[smallest]) < 0) {
        smallest = r;
      }
      if (smallest === idx) break;
      [this.heap[idx], this.heap[smallest]] = [this.heap[smallest], this.heap[idx]];
      idx = smallest;
    }
  }
}
