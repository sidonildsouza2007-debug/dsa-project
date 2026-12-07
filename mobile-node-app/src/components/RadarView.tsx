import React from 'react';
import type { BoundingBox, CarNode, NeighborEdge } from '../../../shared-dsa/dsa';

interface RadarViewProps {
  selfNode: CarNode;
  allNodes: CarNode[];
  nearbyIds: Set<string>;
  radiusMeters: number;
  bounds: BoundingBox[];
  neighborGraph: Record<string, NeighborEdge[]>;
  showQuadtree: boolean;
}

const VEHICLE_COLORS: Record<CarNode['vehicleType'], string> = {
  standard: '#38bdf8',
  ambulance: '#f43f5e',
  fire: '#fb923c',
  police: '#818cf8',
};

export const RadarView: React.FC<RadarViewProps> = ({
  selfNode,
  allNodes,
  nearbyIds,
  radiusMeters,
  bounds,
  neighborGraph,
  showQuadtree,
}) => {
  const size = 320;
  const center = size / 2;
  const maxDisplayMeters = Math.max(radiusMeters * 1.35, 300);

  const project = (lat: number, lng: number) => {
    const dLatM = (lat - selfNode.lat) * 111320;
    const dLngM =
      (lng - selfNode.lng) * 111320 * Math.cos((selfNode.lat * Math.PI) / 180);
    const scale = (size / 2 - 16) / maxDisplayMeters;
    return {
      x: center + dLngM * scale,
      y: center - dLatM * scale,
    };
  };

  const radiusPx = ((size / 2 - 16) / maxDisplayMeters) * radiusMeters;
  const nodePos = new Map<string, { x: number; y: number }>();
  allNodes.forEach((n) => nodePos.set(n.id, project(n.lat, n.lng)));

  return (
    <div className="radar-container">
      <svg viewBox={`0 0 ${size} ${size}`} className="radar-svg">
        {/* Background rings */}
        <circle cx={center} cy={center} r={radiusPx * 0.5} className="radar-ring" />
        <circle cx={center} cy={center} r={radiusPx} className="radar-ring-active" />

        {/* Quadtree bounds */}
        {showQuadtree &&
          bounds.map((b, idx) => {
            const topLeft = project(b.maxLat, b.minLng);
            const bottomRight = project(b.minLat, b.maxLng);
            const w = Math.max(0, bottomRight.x - topLeft.x);
            const h = Math.max(0, bottomRight.y - topLeft.y);
            if (w > size * 2 || h > size * 2) return null;
            return (
              <rect
                key={idx}
                x={topLeft.x}
                y={topLeft.y}
                width={w}
                height={h}
                className="qt-bound"
              />
            );
          })}

        {/* Neighbor graph edges */}
        {Object.entries(neighborGraph).map(([fromId, edges]) => {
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
                className="graph-edge"
              />
            );
          });
        })}

        {/* Nodes */}
        {allNodes.map((n) => {
          const p = nodePos.get(n.id);
          if (!p) return null;
          const isSelf = n.id === selfNode.id;
          const inRadius = nearbyIds.has(n.id);
          const color =
            n.status === 'offline' ? '#475569' : VEHICLE_COLORS[n.vehicleType];

          return (
            <g key={n.id} transform={`translate(${p.x}, ${p.y})`}>
              {n.emergencyActive && n.status === 'online' && (
                <circle r={12} className="emergency-pulse" />
              )}
              <circle
                r={isSelf ? 6 : inRadius ? 5 : 3.5}
                fill={color}
                stroke={isSelf ? '#ffffff' : inRadius ? '#e2e8f0' : 'none'}
                strokeWidth={isSelf ? 2 : 1}
              />
              {(isSelf || inRadius || n.emergencyActive) && (
                <text y={-9} textAnchor="middle" className="node-label">
                  {isSelf ? 'YOU' : n.id.slice(0, 6)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
};
