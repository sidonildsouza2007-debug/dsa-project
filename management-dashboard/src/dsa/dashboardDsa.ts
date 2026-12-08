import type { CarNode, VehicleType } from '../../../shared-dsa/dsa';

export interface TrailPoint {
  lat: number;
  lng: number;
  speed: number;
  timestamp: number;
}

export class RingBuffer<T> {
  private buffer: Array<T | undefined>;
  private capacity: number;
  private head = 0;
  private count = 0;

  constructor(capacity = 12) {
    this.capacity = Math.max(1, Math.floor(capacity));
    this.buffer = new Array<T | undefined>(this.capacity);
  }

  push(item: T): void {
    const idx = (this.head + this.count) % this.capacity;
    if (this.count < this.capacity) {
      this.buffer[idx] = item;
      this.count++;
    } else {
      this.buffer[this.head] = item;
      this.head = (this.head + 1) % this.capacity;
    }
  }

  toArray(): T[] {
    const out: T[] = [];
    for (let i = 0; i < this.count; i++) {
      out.push(this.buffer[(this.head + i) % this.capacity] as T);
    }
    return out;
  }
}

export interface EmergencyQueueItem {
  node: CarNode;
  targetSignalId: string;
  distanceMeters: number;
  etaSeconds: number;
  priorityScore: number; // Lower score = higher priority in Min-Heap
}

export interface PriorityWeights {
  tierWeight: number;
  distanceWeight: number;
  etaWeight: number;
}

const VEHICLE_TIER: Record<VehicleType, number> = {
  ambulance: 1,
  fire: 2,
  police: 3,
  standard: 10,
};

export function computePriorityScore(
  vehicleType: VehicleType,
  distanceMeters: number,
  etaSeconds: number,
  weights: PriorityWeights
): number {
  const tier = VEHICLE_TIER[vehicleType] ?? 10;
  return (
    tier * 100 * weights.tierWeight +
    (distanceMeters / 10) * weights.distanceWeight +
    etaSeconds * weights.etaWeight
  );
}

/**
 * Min-Heap Priority Queue for active emergency vehicles.
 */
export class EmergencyPriorityQueue {
  private heap: EmergencyQueueItem[] = [];

  push(item: EmergencyQueueItem): void {
    this.heap.push(item);
    this.bubbleUp(this.heap.length - 1);
  }

  pop(): EmergencyQueueItem | undefined {
    if (this.heap.length === 0) return undefined;
    const top = this.heap[0];
    const last = this.heap.pop()!;
    if (this.heap.length > 0) {
      this.heap[0] = last;
      this.sinkDown(0);
    }
    return top;
  }

  toSortedArray(): EmergencyQueueItem[] {
    return [...this.heap].sort((a, b) => a.priorityScore - b.priorityScore);
  }

  private bubbleUp(idx: number): void {
    while (idx > 0) {
      const parent = Math.floor((idx - 1) / 2);
      if (this.heap[idx].priorityScore >= this.heap[parent].priorityScore) break;
      [this.heap[idx], this.heap[parent]] = [this.heap[parent], this.heap[idx]];
      idx = parent;
    }
  }

  private sinkDown(idx: number): void {
    const len = this.heap.length;
    while (true) {
      let smallest = idx;
      const left = 2 * idx + 1;
      const right = 2 * idx + 2;
      if (left < len && this.heap[left].priorityScore < this.heap[smallest].priorityScore) {
        smallest = left;
      }
      if (right < len && this.heap[right].priorityScore < this.heap[smallest].priorityScore) {
        smallest = right;
      }
      if (smallest === idx) break;
      [this.heap[idx], this.heap[smallest]] = [this.heap[smallest], this.heap[idx]];
      idx = smallest;
    }
  }
}

export type SignalPhase = 'GREEN' | 'YELLOW' | 'RED' | 'PREEMPT_GREEN';

export interface SignalDisplay {
  id: string;
  name: string;
  lat: number;
  lng: number;
  phase: SignalPhase;
  message: string;
  preemptedBy: string | null;
  manualOverride: boolean;
}
