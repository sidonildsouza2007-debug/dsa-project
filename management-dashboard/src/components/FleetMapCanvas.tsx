import React from 'react';
import type { BoundingBox, CarNode, NeighborEdge } from '../../../shared-dsa/dsa';
import type { SignalDisplay, TrailPoint } from '../dsa/dashboardDsa';

interface FleetMapCanvasProps {
  centerLat: number;
  centerLng: number;
  radiusMeters: number;
  nodes: CarNode[];
  insideIds: Set<string>;
  bounds: BoundingBox[];
  neighborGraph: Record<string, NeighborEdge[]>;
  trails: Record<string, TrailPoint[]>;
  signals: SignalDisplay[];
  showQuadtree: boolean;
  showGraph: boolean;
}

const VEHICLE_COLORS: Record<CarNode['vehicleType'], string> = {
  standard: '#38bdf8',
  ambulance: '#f43f5e',
  fire: '#fb923c',
  police: '#818cf8',
};

const PHASE_COLORS: Record<SignalDisplay['phase'], string> = {
  GREEN: '#22c55e',
  YELLOW: '#eab308',
  RED: '#ef4444',
  PREEMPT_GREEN: '#06b6d4',
};

export const FleetMapCanvas: React.FC<FleetMapCanvasProps> = ({
  centerLat,
  centerLng,
  radiusMeters,
  nodes,
  insideIds,
  bounds,
  neighborGraph,
  trails,
  signals,
  showQuadtree,
  showGraph,
}) => {
  const width = 560;
  const height = 400;
  const cx = width / 2;
  const cy = height / 2;
  const maxMeters = Math.max(radiusMeters * 1.6, 1200);
  const scale = (Math.min(width, height) / 2 - 20) / maxMeters;

  const project = (lat: number, lng: number) => {
    const dLatM = (lat - centerLat) * 111320;
    const dLngM = (lng - centerLng) * 111320 * Math.cos((centerLat * Math.PI) / 180);
    return {
      x: cx + dLngM * scale,
      y: cy - dLatM * scale,
    };
  };

  const radiusPx = radiusMeters * scale;
  const nodePos = new Map<string, { x: number; y: number }>();
  nodes.forEach((n) => nodePos.set(n.id, project(n.lat, n.lng)));

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="fleet-svg">
      {/* Zone Radius Ring */}
      <circle cx={cx} cy={cy} r={radiusPx} className="zone-ring" />
      <circle cx={cx} cy={cy} r={4} fill="#38bdf8" />

      {/* Quadtree Cells */}
      {showQuadtree &&
        bounds.map((b, i) => {
          const tl = project(b.maxLat, b.minLng);
          const br = project(b.minLat, b.maxLng);
          const w = Math.max(0, br.x - tl.x);
          const h = Math.max(0, br.y - tl.y);
          if (w > width * 2 || h > height * 2) return null;
          return <rect key={i} x={tl.x} y={tl.y} width={w} height={h} className="qt-cell" />;
        })}

      {/* Neighbor Graph Edges */}
      {showGraph &&
        Object.entries(neighborGraph).map(([fromId, edges]) => {
          const p1 = nodePos.get(fromId);
          if (!p1) return null;
          return edges.map((edge) => {
            if (fromId > edge.targetId) return null;
            const p2 = nodePos.get(edge.targetId);
            if (!p2) return null;
            return (
              <line
                key={`${fromId}-${edge.targetId}`}
                x1={p1.x}
                y1={p1.y}
                x2={p2.x}
                y2={p2.y}
                className="graph-link"
              />
            );
          });
        })}

      {/* RingBuffer Trails */}
      {nodes.map((n) => {
        const pts = trails[n.id] ?? [];
        if (pts.length < 2) return null;
        const d = pts
          .map((pt, idx) => {
            const p = project(pt.lat, pt.lng);
            return `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
          })
          .join(' ');
        return (
          <path
            key={`trail-${n.id}`}
            d={d}
            fill="none"
            stroke={VEHICLE_COLORS[n.vehicleType]}
            strokeOpacity={0.45}
            strokeWidth={2}
          />
        );
      })}

      {/* Signal / Sign Displays */}
      {signals.map((sig) => {
        const p = project(sig.lat, sig.lng);
        return (
          <g key={sig.id} transform={`translate(${p.x}, ${p.y})`}>
            <rect
              x={-8}
              y={-8}
              width={16}
              height={16}
              rx={3}
              fill={PHASE_COLORS[sig.phase]}
              stroke="#0f172a"
              strokeWidth={2}
            />
            <text x={11} y={4} className="map-label signal-label">
              {sig.id} ({sig.phase === 'PREEMPT_GREEN' ? 'PREEMPT' : sig.phase})
            </text>
          </g>
        );
      })}

      {/* Car Nodes */}
      {nodes.map((n) => {
        const p = nodePos.get(n.id);
        if (!p) return null;
        const inside = insideIds.has(n.id);
        return (
          <g key={n.id} transform={`translate(${p.x}, ${p.y})`}>
            {n.emergencyActive && (
              <circle r={13} fill="none" stroke="#f43f5e" strokeWidth={2} strokeDasharray="3 2" />
            )}
            <circle
              r={inside ? 6 : 4.5}
              fill={VEHICLE_COLORS[n.vehicleType]}
              opacity={inside ? 1 : 0.45}
              stroke={inside ? '#f8fafc' : 'none'}
              strokeWidth={1.5}
            />
            <text x={8} y={3} className="map-label">
              {n.id}
            </text>
          </g>
        );
      })}
    </svg>
  );
};
