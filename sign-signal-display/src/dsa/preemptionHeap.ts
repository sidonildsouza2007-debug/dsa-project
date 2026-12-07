import type { VehicleType } from '../../../shared-dsa/dsa';

export type PreemptionState =
  | 'NORMAL'
  | 'PREEMPTING'
  | 'EMERGENCY_ACTIVE'
  | 'RECOVERY';

export type ApproachDirection = 'NORTH' | 'SOUTH' | 'EAST' | 'WEST';

export interface IncomingEmergency {
  id: string;
  vehicleType: VehicleType;
  distanceMeters: number;
  etaSeconds: number;
  direction: ApproachDirection;
  lastUpdated: number;
}

const TIER_RANK: Record<VehicleType, number> = {
  ambulance: 1,
  fire: 2,
  police: 3,
  standard: 10,
};

export function computePreemptionScore(e: IncomingEmergency): number {
  const tier = TIER_RANK[e.vehicleType] ?? 10;
  return tier * 1000 + e.distanceMeters + e.etaSeconds * 5;
}

/**
 * Min-Heap Priority Queue for incoming emergency vehicles.
 */
export class PreemptionMinHeap {
  private heap: IncomingEmergency[] = [];

  push(item: IncomingEmergency): void {
    this.heap.push(item);
    this.bubbleUp(this.heap.length - 1);
  }

  peek(): IncomingEmergency | undefined {
    return this.heap[0];
  }

  toSortedArray(): IncomingEmergency[] {
    return [...this.heap].sort(
      (a, b) => computePreemptionScore(a) - computePreemptionScore(b)
    );
  }

  private bubbleUp(idx: number): void {
    while (idx > 0) {
      const parent = Math.floor((idx - 1) / 2);
      if (
        computePreemptionScore(this.heap[idx]) >=
        computePreemptionScore(this.heap[parent])
      ) {
        break;
      }
      [this.heap[idx], this.heap[parent]] = [this.heap[parent], this.heap[idx]];
      idx = parent;
    }
  }
}
