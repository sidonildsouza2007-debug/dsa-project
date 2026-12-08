export type VehicleType = 'standard' | 'ambulance' | 'fire' | 'police';

export interface CarNode {
  id: string;
  vehicleType: VehicleType;
  lat: number;
  lng: number;
  speed: number; // km/h
  heading: number; // degrees 0-360
  lastHeartbeat: number; // epoch ms
  emergencyActive: boolean;
  etaSeconds?: number;
  status: 'online' | 'offline';
}

export interface BoundingBox {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

export interface QuadtreeMetrics {
  totalNodes: number;
  candidatesChecked: number;
  subdivisionsVisited: number;
  queryTimeMs: number;
}

export interface QuadtreeQueryResult {
  nodes: Array<{ node: CarNode; distance: number }>;
  metrics: QuadtreeMetrics;
  bounds: BoundingBox[];
}

const EARTH_RADIUS_M = 6371000;

export function haversineDistance(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_M * c;
}

function metersToLatDeg(meters: number): number {
  return (meters / EARTH_RADIUS_M) * (180 / Math.PI);
}

function metersToLngDeg(meters: number, lat: number): number {
  const cosLat = Math.max(1e-6, Math.abs(Math.cos((lat * Math.PI) / 180)));
  return (
    (meters / (EARTH_RADIUS_M * cosLat)) *
    (180 / Math.PI)
  );
}

export class Quadtree {
  private boundary: BoundingBox;
  private capacity: number;
  private depth: number;
  private maxDepth: number;
  private nodes: CarNode[] = [];
  private divided = false;
  private ne?: Quadtree;
  private nw?: Quadtree;
  private se?: Quadtree;
  private sw?: Quadtree;

  constructor(boundary: BoundingBox, capacity = 4, depth = 0, maxDepth = 12) {
    this.boundary = boundary;
    this.capacity = capacity;
    this.depth = depth;
    this.maxDepth = maxDepth;
  }

  private contains(node: CarNode): boolean {
    return (
      node.lat >= this.boundary.minLat &&
      node.lat <= this.boundary.maxLat &&
      node.lng >= this.boundary.minLng &&
      node.lng <= this.boundary.maxLng
    );
  }

  private intersects(range: BoundingBox): boolean {
    return !(
      range.minLat > this.boundary.maxLat ||
      range.maxLat < this.boundary.minLat ||
      range.minLng > this.boundary.maxLng ||
      range.maxLng < this.boundary.minLng
    );
  }

  private subdivide(): void {
    const midLat = (this.boundary.minLat + this.boundary.maxLat) / 2;
    const midLng = (this.boundary.minLng + this.boundary.maxLng) / 2;

    this.ne = new Quadtree(
      { minLat: midLat, maxLat: this.boundary.maxLat, minLng: midLng, maxLng: this.boundary.maxLng },
      this.capacity,
      this.depth + 1,
      this.maxDepth
    );
    this.nw = new Quadtree(
      { minLat: midLat, maxLat: this.boundary.maxLat, minLng: this.boundary.minLng, maxLng: midLng },
      this.capacity,
      this.depth + 1,
      this.maxDepth
    );
    this.se = new Quadtree(
      { minLat: this.boundary.minLat, maxLat: midLat, minLng: midLng, maxLng: this.boundary.maxLng },
      this.capacity,
      this.depth + 1,
      this.maxDepth
    );
    this.sw = new Quadtree(
      { minLat: this.boundary.minLat, maxLat: midLat, minLng: this.boundary.minLng, maxLng: midLng },
      this.capacity,
      this.depth + 1,
      this.maxDepth
    );
    this.divided = true;
  }

  insert(node: CarNode): boolean {
    if (!Number.isFinite(node.lat) || !Number.isFinite(node.lng)) return false;
    if (!this.contains(node)) return false;

    if ((this.nodes.length < this.capacity && !this.divided) || this.depth >= this.maxDepth) {
      this.nodes.push(node);
      return true;
    }

    if (!this.divided) {
      this.subdivide();
      for (const existing of this.nodes) {
        this.ne!.insert(existing) ||
          this.nw!.insert(existing) ||
          this.se!.insert(existing) ||
          this.sw!.insert(existing);
      }
      this.nodes = [];
    }

    return (
      this.ne!.insert(node) ||
      this.nw!.insert(node) ||
      this.se!.insert(node) ||
      this.sw!.insert(node)
    );
  }

  getAllBounds(): BoundingBox[] {
    const bounds: BoundingBox[] = [this.boundary];
    if (this.divided) {
      bounds.push(
        ...this.ne!.getAllBounds(),
        ...this.nw!.getAllBounds(),
        ...this.se!.getAllBounds(),
        ...this.sw!.getAllBounds()
      );
    }
    return bounds;
  }

  queryRadius(
    centerLat: number,
    centerLng: number,
    radiusMeters: number,
    totalNodesCount: number,
    includeBounds = false
  ): QuadtreeQueryResult {
    const start = performance.now();
    const dLat = metersToLatDeg(radiusMeters);
    const dLng = metersToLngDeg(radiusMeters, centerLat);
    const range: BoundingBox = {
      minLat: centerLat - dLat,
      maxLat: centerLat + dLat,
      minLng: centerLng - dLng,
      maxLng: centerLng + dLng,
    };

    const found: Array<{ node: CarNode; distance: number }> = [];
    let candidatesChecked = 0;
    let subdivisionsVisited = 0;

    const search = (qt: Quadtree) => {
      if (!qt.intersects(range)) return;
      subdivisionsVisited++;

      for (const n of qt.nodes) {
        candidatesChecked++;
        const dist = haversineDistance(centerLat, centerLng, n.lat, n.lng);
        if (dist <= radiusMeters) {
          found.push({ node: n, distance: dist });
        }
      }

      if (qt.divided) {
        search(qt.ne!);
        search(qt.nw!);
        search(qt.se!);
        search(qt.sw!);
      }
    };

    search(this);
    found.sort((a, b) => a.distance - b.distance);

    return {
      nodes: found,
      metrics: {
        totalNodes: totalNodesCount,
        candidatesChecked,
        subdivisionsVisited,
        queryTimeMs: Number((performance.now() - start).toFixed(3)),
      },
      bounds: includeBounds ? this.getAllBounds() : [],
    };
  }
}

export class TTLNodeMap {
  private map = new Map<string, CarNode>();

  upsert(node: CarNode): void {
    this.map.set(node.id, { ...node, status: 'online' });
  }

  pruneOffline(ttlMs: number, now = Date.now()): string[] {
    const expired: string[] = [];
    for (const [id, node] of this.map.entries()) {
      if (now - node.lastHeartbeat > ttlMs) {
        this.map.delete(id);
        expired.push(id);
      }
    }
    return expired;
  }

  getOnline(): CarNode[] {
    return Array.from(this.map.values()).filter((n) => n.status === 'online');
  }

  getAll(): CarNode[] {
    return Array.from(this.map.values());
  }
}

export interface NeighborEdge {
  targetId: string;
  distance: number;
  hops: number;
}

export function buildNeighborGraph(
  nodes: CarNode[],
  radiusMeters: number
): Record<string, NeighborEdge[]> {
  const adj: Record<string, NeighborEdge[]> = {};
  if (nodes.length === 0) return adj;

  const uniqueNodes = new Map<string, CarNode>();
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const n of nodes) {
    uniqueNodes.set(n.id, n);
    if (n.lat < minLat) minLat = n.lat;
    if (n.lat > maxLat) maxLat = n.lat;
    if (n.lng < minLng) minLng = n.lng;
    if (n.lng > maxLng) maxLng = n.lng;
  }

  const qt = new Quadtree({
    minLat: minLat - 0.01,
    maxLat: maxLat + 0.01,
    minLng: minLng - 0.01,
    maxLng: maxLng + 0.01,
  });
  for (const n of uniqueNodes.values()) {
    adj[n.id] = [];
    qt.insert(n);
  }

  for (const n of uniqueNodes.values()) {
    const res = qt.queryRadius(n.lat, n.lng, radiusMeters, uniqueNodes.size);
    for (const { node: other, distance } of res.nodes) {
      if (other.id !== n.id) {
        adj[n.id].push({ targetId: other.id, distance, hops: 1 });
      }
    }
  }
  return adj;
}

/**
 * Generic binary Min-Heap Priority Queue.
 */
export class MinHeap<T> {
  private heap: T[] = [];
  private compare: (a: T, b: T) => number;

  constructor(compare: (a: T, b: T) => number) {
    this.compare = compare;
  }

  get size(): number {
    return this.heap.length;
  }

  push(item: T): void {
    this.heap.push(item);
    this.bubbleUp(this.heap.length - 1);
  }

  peek(): T | undefined {
    return this.heap[0];
  }

  pop(): T | undefined {
    if (this.heap.length === 0) return undefined;
    const top = this.heap[0];
    const last = this.heap.pop()!;
    if (this.heap.length > 0) {
      this.heap[0] = last;
      this.sinkDown(0);
    }
    return top;
  }

  toSortedArray(): T[] {
    return [...this.heap].sort(this.compare);
  }

  private bubbleUp(idx: number): void {
    while (idx > 0) {
      const parent = Math.floor((idx - 1) / 2);
      if (this.compare(this.heap[idx], this.heap[parent]) >= 0) break;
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
      if (l < len && this.compare(this.heap[l], this.heap[smallest]) < 0) smallest = l;
      if (r < len && this.compare(this.heap[r], this.heap[smallest]) < 0) smallest = r;
      if (smallest === idx) break;
      [this.heap[idx], this.heap[smallest]] = [this.heap[smallest], this.heap[idx]];
      idx = smallest;
    }
  }
}
