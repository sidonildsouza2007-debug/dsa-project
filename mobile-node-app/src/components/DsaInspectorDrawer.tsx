import React from 'react';
import { X, Cpu, Network, Activity } from 'lucide-react';
import type {
  BoundingBox,
  NeighborEdge,
  QuadtreeMetrics,
} from '../../../shared-dsa/dsa';
import type { PacketLog } from '../services/nodeComms';

interface DsaInspectorDrawerProps {
  open: boolean;
  onClose: () => void;
  metrics: QuadtreeMetrics;
  bounds: BoundingBox[];
  neighborGraph: Record<string, NeighborEdge[]>;
  packetLogs: PacketLog[];
}

export const DsaInspectorDrawer: React.FC<DsaInspectorDrawerProps> = ({
  open,
  onClose,
  metrics,
  bounds,
  neighborGraph,
  packetLogs,
}) => {
  if (!open) return null;

  const pruningRatio =
    metrics.totalNodes > 0
      ? Math.round((1 - metrics.candidatesChecked / metrics.totalNodes) * 100)
      : 0;

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <div className="drawer-panel" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-header">
          <div className="drawer-title">
            <Cpu size={18} />
            <span>DSA Inspector</span>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="drawer-section">
          <h3>Quadtree Spatial Index</h3>
          <div className="metrics-grid">
            <div className="metric-box">
              <span className="metric-val">
                {metrics.candidatesChecked} / {metrics.totalNodes}
              </span>
              <span className="metric-lbl">Candidates Checked</span>
            </div>
            <div className="metric-box">
              <span className="metric-val">{Math.max(0, pruningRatio)}%</span>
              <span className="metric-lbl">Pruned by Quadtree</span>
            </div>
            <div className="metric-box">
              <span className="metric-val">{metrics.subdivisionsVisited}</span>
              <span className="metric-lbl">Quadrants Visited</span>
            </div>
            <div className="metric-box">
              <span className="metric-val">{metrics.queryTimeMs} ms</span>
              <span className="metric-lbl">Query Time</span>
            </div>
          </div>
          <p className="muted-note">Active Quadtree cells: {bounds.length}</p>
        </div>

        <div className="drawer-section">
          <h3>
            <Network size={14} /> Neighbor Graph (Adjacency List)
          </h3>
          <div className="code-list">
            {Object.entries(neighborGraph).map(([id, edges]) => (
              <div key={id} className="code-row">
                <strong>{id.slice(0, 8)}</strong> →{' '}
                {edges.length === 0
                  ? 'isolated'
                  : edges
                      .map((e) => `${e.targetId.slice(0, 6)} (${Math.round(e.distance)}m)`)
                      .join(', ')}
              </div>
            ))}
          </div>
        </div>

        <div className="drawer-section">
          <h3>
            <Activity size={14} /> Packet & TTL Logs
          </h3>
          <div className="code-list">
            {packetLogs.length === 0 && (
              <div className="muted-note">No packets logged yet.</div>
            )}
            {packetLogs.slice(0, 20).map((log) => (
              <div key={log.id} className={`log-row log-${log.type.toLowerCase()}`}>
                <span className="log-tag">{log.type}</span>
                <span>{log.summary}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
