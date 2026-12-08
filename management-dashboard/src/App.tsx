import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Cpu,
  Megaphone,
  Network,
  Radio,
  ShieldAlert,
  TrafficCone,
  Volume2,
} from 'lucide-react';
import {
  buildNeighborGraph,
  haversineDistance,
  Quadtree,
  TTLNodeMap,
  type BoundingBox,
  type CarNode,
} from '../../shared-dsa/dsa';
import {
  VoiceAlertEngine,
  type AlertSeverity,
  type AlertTarget,
  type WarningAlert,
} from '../../shared-dsa/voiceAlert';
import { FleetMapCanvas } from './components/FleetMapCanvas';
import { LeafletFleetMap } from './components/LeafletFleetMap';
import {
  computePriorityScore,
  EmergencyPriorityQueue,
  RingBuffer,
  type PriorityWeights,
  type SignalDisplay,
  type TrailPoint,
} from './dsa/dashboardDsa';
import './App.css';

interface ZoneCenter {
  id: string;
  name: string;
  lat: number;
  lng: number;
}

interface AlertRule {
  id: string;
  name: string;
  enabled: boolean;
  thresholdMeters: number;
}

interface AlertHistoryItem {
  alert: WarningAlert;
  acks: string[];
}
interface LogEntry {
  id: string;
  time: string;
  kind: 'PREEMPT' | 'RESUME' | 'ANOMALY' | 'EMERGENCY' | 'INFO';
  text: string;
}

const ZONES: ZoneCenter[] = [
  { id: 'central', name: 'Central Junction', lat: 12.9716, lng: 77.5946 },
  { id: 'north', name: 'North Corridor', lat: 12.9758, lng: 77.5955 },
  { id: 'east', name: 'East Avenue', lat: 12.971, lng: 77.6002 },
];

const INITIAL_SIGNALS: SignalDisplay[] = [
  {
    id: 'SIG-CENTRAL',
    name: 'Central Junction',
    lat: 12.9716,
    lng: 77.5946,
    phase: 'GREEN',
    message: 'NORMAL CYCLE',
    preemptedBy: null,
    manualOverride: false,
  },
  {
    id: 'SIG-NORTH',
    name: 'North Corridor',
    lat: 12.9752,
    lng: 77.5952,
    phase: 'RED',
    message: 'NORMAL CYCLE',
    preemptedBy: null,
    manualOverride: false,
  },
  {
    id: 'SIG-EAST',
    name: 'East Avenue',
    lat: 12.9712,
    lng: 77.5992,
    phase: 'GREEN',
    message: 'NORMAL CYCLE',
    preemptedBy: null,
    manualOverride: false,
  },
];

function createInitialFleet(): CarNode[] {
  const now = Date.now();
  return [
    {
      id: 'amb-01',
      vehicleType: 'ambulance',
      lat: 12.9735,
      lng: 77.596,
      speed: 62,
      heading: 205,
      lastHeartbeat: now,
      status: 'online',
      emergencyActive: true,
    },
    {
      id: 'fire-03',
      vehicleType: 'fire',
      lat: 12.9685,
      lng: 77.591,
      speed: 54,
      heading: 45,
      lastHeartbeat: now,
      status: 'online',
      emergencyActive: false,
    },
    {
      id: 'pol-07',
      vehicleType: 'police',
      lat: 12.9702,
      lng: 77.5978,
      speed: 48,
      heading: 310,
      lastHeartbeat: now,
      status: 'online',
      emergencyActive: false,
    },
    {
      id: 'car-104',
      vehicleType: 'standard',
      lat: 12.9742,
      lng: 77.5924,
      speed: 34,
      heading: 120,
      lastHeartbeat: now,
      status: 'online',
      emergencyActive: false,
    },
    {
      id: 'car-208',
      vehicleType: 'standard',
      lat: 12.9665,
      lng: 77.5998,
      speed: 28,
      heading: 270,
      lastHeartbeat: now,
      status: 'online',
      emergencyActive: false,
    },
  ];
}

export function App() {
  const [zoneId, setZoneId] = useState<string>('central');
  const [radiusMeters, setRadiusMeters] = useState<number>(800);
  const [showQuadtree, setShowQuadtree] = useState<boolean>(true);
  const [showGraph, setShowGraph] = useState<boolean>(true);
  const [useStreetMap, setUseStreetMap] = useState<boolean>(true);
  const [weights, setWeights] = useState<PriorityWeights>({
    tierWeight: 1,
    distanceWeight: 1,
    etaWeight: 1,
  });
  const [signals, setSignals] = useState<SignalDisplay[]>(INITIAL_SIGNALS);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [voiceEnabled, setVoiceEnabled] = useState<boolean>(false);
  const [alertSeverity, setAlertSeverity] = useState<AlertSeverity>('HIGH');
  const [alertTarget, setAlertTarget] = useState<AlertTarget>('ALL');
  const [alertMessage, setAlertMessage] = useState<string>(
    'Emergency vehicle approaching intersection, clear lane.'
  );
  const [alertHistory, setAlertHistory] = useState<AlertHistoryItem[]>([]);
  const [rules, setRules] = useState<AlertRule[]>([
    { id: 'rule-1', name: 'Emergency < 300m of Signal', enabled: true, thresholdMeters: 300 },
    { id: 'rule-2', name: 'High Speed > 80 km/h', enabled: true, thresholdMeters: 80 },
  ]);
  const [tick, setTick] = useState<number>(0);

  const ttlMapRef = useRef<TTLNodeMap>(new TTLNodeMap());
  const trailsRef = useRef<Record<string, RingBuffer<TrailPoint>>>({});
  const lastSpeedRef = useRef<Record<string, number>>({});
  const voiceRef = useRef<VoiceAlertEngine>(new VoiceAlertEngine());
  const bcRef = useRef<BroadcastChannel | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  const activeZone = ZONES.find((z) => z.id === zoneId) ?? ZONES[0];

  const pushLog = (kind: LogEntry['kind'], text: string) => {
    const time = new Date().toLocaleTimeString();
    setLogs((prev) => [
      { id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, time, kind, text },
      ...prev.slice(0, 59),
    ]);
  };

  const recordTrailPoint = (node: CarNode) => {
    if (!trailsRef.current[node.id]) {
      trailsRef.current[node.id] = new RingBuffer<TrailPoint>(32);
    }
    trailsRef.current[node.id].push({
      lat: node.lat,
      lng: node.lng,
      speed: node.speed,
      timestamp: node.lastHeartbeat,
    });

    const prevSpeed = lastSpeedRef.current[node.id];
    if (prevSpeed !== undefined) {
      const delta = node.speed - prevSpeed;
      if (delta <= -25) {
        pushLog('ANOMALY', `${node.id} sudden stop (${prevSpeed} → ${node.speed} km/h)`);
      } else if (delta >= 25) {
        pushLog('ANOMALY', `${node.id} speed spike (${prevSpeed} → ${node.speed} km/h)`);
      }
    }
    lastSpeedRef.current[node.id] = node.speed;
  };

  // Seed fleet + listen to BroadcastChannel from mobile-node-app
  useEffect(() => {
    const initial = createInitialFleet();
    initial.forEach((n) => {
      ttlMapRef.current.upsert(n);
      recordTrailPoint(n);
    });
    pushLog('INFO', 'Dashboard initialized with 5 fleet nodes & 3 signal displays.');

    let bc: BroadcastChannel | null = null;
    const handleIncoming = (data: {
      kind?: string;
      node?: CarNode;
      alertId?: string;
      nodeId?: string;
    }) => {
      if (data?.kind === 'ALERT_ACK' && data.alertId && data.nodeId) {
        const ackNodeId = data.nodeId;
        setAlertHistory((prev) =>
          prev.map((item) =>
            item.alert.id === data.alertId && !item.acks.includes(ackNodeId)
              ? { ...item, acks: [...item.acks, ackNodeId] }
              : item
          )
        );
        return;
      }
      if (data?.node) {
        const incoming = data.node;
        ttlMapRef.current.upsert(incoming);
        recordTrailPoint(incoming);
        if (data.kind === 'EMERGENCY') {
          pushLog('EMERGENCY', `Live emergency beacon from ${incoming.id} (${incoming.vehicleType})`);
        }
        setTick((t) => t + 1);
      }
    };

    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel('dsa-car-node-mesh');
      bc.onmessage = (ev) => handleIncoming(ev.data);
      bcRef.current = bc;
    }

    const wsHost = import.meta.env.VITE_SERVER_HOST || window.location.hostname;
    const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${wsProtocol}//${wsHost}:8080`;
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let reconnectDelay = 1000;
    let closed = false;

    const connectWs = () => {
      if (closed) return;
      try {
        ws = new WebSocket(wsUrl);
        wsRef.current = ws;
        ws.onopen = () => {
          reconnectDelay = 1000;
        };
        ws.onerror = () => {
          // Handled by onclose
        };
        ws.onclose = () => {
          if (!closed) {
            reconnectTimer = setTimeout(() => {
              reconnectDelay = Math.min(reconnectDelay * 2, 16000);
              connectWs();
            }, reconnectDelay);
          }
        };
        ws.onmessage = (ev) => {
          try {
            handleIncoming(JSON.parse(ev.data));
          } catch {
            // Ignore malformed packets
          }
        };
      } catch {
        // Ignore WebSocket connection errors if relay is not running
      }
    };

    connectWs();

    return () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      bc?.close();
      ws?.close();
    };
  }, []);

  // Fleet simulation tick + signal preemption check
  useEffect(() => {
    const timer = setInterval(() => {
      const nodes = ttlMapRef.current.getOnline();
      nodes.forEach((n) => {
        const rad = (n.heading * Math.PI) / 180;
        const step = (n.speed / 3600) * 0.018;
        const nextSpeed = Math.max(
          0,
          Math.min(90, n.speed + Math.round((Math.random() - 0.5) * 10))
        );
        const updated: CarNode = {
          ...n,
          lat: n.lat + Math.cos(rad) * step,
          lng: n.lng + Math.sin(rad) * step,
          speed: nextSpeed,
          heading: (n.heading + Math.round((Math.random() - 0.5) * 14) + 360) % 360,
          lastHeartbeat: Date.now(),
        };
        ttlMapRef.current.upsert(updated);
        recordTrailPoint(updated);
      });

      const expiredIds = ttlMapRef.current.pruneOffline(15000);
      for (const id of expiredIds) {
        delete trailsRef.current[id];
        delete lastSpeedRef.current[id];
      }

      const emergencies = ttlMapRef.current.getOnline().filter((n) => n.emergencyActive);
      setSignals((prevSignals) =>
        prevSignals.map((sig) => {
          if (sig.manualOverride) return sig;
          const closest = emergencies
            .map((e) => ({
              node: e,
              dist: haversineDistance(sig.lat, sig.lng, e.lat, e.lng),
            }))
            .sort((a, b) => a.dist - b.dist)[0];

          if (closest && closest.dist <= 650) {
            if (sig.preemptedBy !== closest.node.id) {
              pushLog(
                'PREEMPT',
                `${sig.id} preempted by ${closest.node.id} (${Math.round(closest.dist)}m away)`
              );
            }
            return {
              ...sig,
              phase: 'PREEMPT_GREEN',
              message: `CLEAR CORRIDOR: ${closest.node.vehicleType.toUpperCase()}`,
              preemptedBy: closest.node.id,
            };
          }

          if (sig.preemptedBy !== null) {
            pushLog('RESUME', `${sig.id} resumed normal timing cycle`);
          }
          return {
            ...sig,
            phase: sig.phase === 'PREEMPT_GREEN' ? 'GREEN' : sig.phase,
            message: 'NORMAL CYCLE',
            preemptedBy: null,
          };
        })
      );

      setTick((t) => t + 1);
    }, 2000);

    return () => clearInterval(timer);
  }, []);

  const broadcastWarning = (
    severity: AlertSeverity,
    target: AlertTarget,
    message: string
  ) => {
    const alert: WarningAlert = {
      id: `alt-${Date.now().toString(36)}`,
      severity,
      target,
      message,
      zoneId,
      timestamp: Date.now(),
    };
    const payload = { kind: 'WARNING_ALERT', alert };
    bcRef.current?.postMessage(payload);
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
    voiceRef.current.enqueue(alert);
    setAlertHistory((prev) => [{ alert, acks: [] }, ...prev.slice(0, 19)]);
    pushLog('EMERGENCY', `Broadcast [${severity} → ${target}]: ${message}`);
  };

  const triggerTestEmergency = () => {
    const id = `emg-${Math.random().toString(36).slice(2, 5)}`;
    const node: CarNode = {
      id,
      vehicleType: 'fire',
      lat: activeZone.lat + 0.003,
      lng: activeZone.lng - 0.0025,
      speed: 68,
      heading: 135,
      lastHeartbeat: Date.now(),
      status: 'online',
      emergencyActive: true,
    };
    ttlMapRef.current.upsert(node);
    recordTrailPoint(node);
    pushLog('EMERGENCY', `Operator triggered test emergency: ${id} (FIRE)`);
    setTick((t) => t + 1);
  };

  const overrideSignal = (sigId: string) => {
    const target = signals.find((s) => s.id === sigId);
    if (target) {
      const nextOverride = !target.manualOverride;
      pushLog(
        'INFO',
        `${target.id} manual override ${nextOverride ? 'ENABLED (RED)' : 'RELEASED'}`
      );
    }
    setSignals((prev) =>
      prev.map((s) => {
        if (s.id !== sigId) return s;
        const nextOverride = !s.manualOverride;
        return {
          ...s,
          manualOverride: nextOverride,
          phase: nextOverride ? 'RED' : 'GREEN',
          message: nextOverride ? 'OPERATOR HOLD' : 'NORMAL CYCLE',
          preemptedBy: null,
        };
      })
    );
  };

  const {
    allNodes,
    insideIds,
    metrics,
    bounds,
    neighborGraph,
    trailsSnapshot,
    emergencyQueue,
  } = useMemo(() => {
    const nodes = ttlMapRef.current.getOnline();
    const world: BoundingBox = {
      minLat: activeZone.lat - 0.05,
      maxLat: activeZone.lat + 0.05,
      minLng: activeZone.lng - 0.05,
      maxLng: activeZone.lng + 0.05,
    };
    const qt = new Quadtree(world, 2);
    nodes.forEach((n) => qt.insert(n));

    const result = qt.queryRadius(activeZone.lat, activeZone.lng, radiusMeters, nodes.length);
    const inSet = new Set(result.nodes.map((r) => r.node.id));
    const graph = buildNeighborGraph(nodes, radiusMeters);

    const trailsSnap: Record<string, TrailPoint[]> = {};
    nodes.forEach((n) => {
      trailsSnap[n.id] = trailsRef.current[n.id]?.toArray() ?? [];
    });

    const pq = new EmergencyPriorityQueue();
    nodes
      .filter((n) => n.emergencyActive)
      .forEach((n) => {
        const nearestSig = signals
          .map((s) => ({
            id: s.id,
            dist: haversineDistance(n.lat, n.lng, s.lat, s.lng),
          }))
          .sort((a, b) => a.dist - b.dist)[0];

        const dist = nearestSig?.dist ?? 500;
        const eta = Math.max(5, Math.round((dist / Math.max(n.speed, 15)) * 3.6));
        pq.push({
          node: n,
          targetSignalId: nearestSig?.id ?? 'SIG-CENTRAL',
          distanceMeters: dist,
          etaSeconds: eta,
          priorityScore: computePriorityScore(n.vehicleType, dist, eta, weights),
        });
      });

    return {
      allNodes: nodes,
      insideIds: inSet,
      metrics: result.metrics,
      bounds: qt.getAllBounds(),
      neighborGraph: graph,
      trailsSnapshot: trailsSnap,
      emergencyQueue: pq.toSortedArray(),
    };
  }, [activeZone, radiusMeters, signals, weights, tick]);

  return (
    <div className="dash-shell">
      <header className="dash-header">
        <div className="dash-title">
          <Radio size={20} className="accent" />
          <div>
            <h1>Fleet & Emergency Corridor Dashboard</h1>
            <span className="sub">
              Quadtree: {metrics.candidatesChecked}/{metrics.totalNodes} checked ({metrics.queryTimeMs}ms) •{' '}
              {insideIds.size} in zone
            </span>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            className="btn-sm"
            onClick={() => {
              voiceRef.current.unlock();
              setVoiceEnabled(true);
            }}
            type="button"
          >
            <Volume2 size={15} style={{ verticalAlign: 'middle', marginRight: 4 }} />
            {voiceEnabled ? 'Voice On' : 'Enable Audio'}
          </button>
          <button className="btn-emergency" onClick={triggerTestEmergency} type="button">
            <ShieldAlert size={16} />
            <span>Trigger Test Emergency</span>
          </button>
        </div>
      </header>

      <div className="dash-grid">
        {/* Main Map & Controls */}
        <section className="panel map-panel">
          <div className="panel-toolbar">
            <div className="toolbar-group">
              <label htmlFor="zone-select">Zone:</label>
              <select
                id="zone-select"
                value={zoneId}
                onChange={(e) => setZoneId(e.target.value)}
              >
                {ZONES.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="toolbar-group">
              <label htmlFor="dash-radius">Radius: {radiusMeters}m</label>
              <input
                id="dash-radius"
                type="range"
                min={300}
                max={2000}
                step={100}
                value={radiusMeters}
                onChange={(e) => setRadiusMeters(Number(e.target.value))}
              />
            </div>
            <label className="chk">
              <input
                type="checkbox"
                checked={showQuadtree}
                onChange={(e) => setShowQuadtree(e.target.checked)}
              />
              Quadtree
            </label>
            <label className="chk">
              <input
                type="checkbox"
                checked={showGraph}
                onChange={(e) => setShowGraph(e.target.checked)}
              />
              Mesh Graph
            </label>
            <label className="chk">
              <input
                type="checkbox"
                checked={useStreetMap}
                onChange={(e) => setUseStreetMap(e.target.checked)}
              />
              Street Map
            </label>
          </div>

          {useStreetMap ? (
            <LeafletFleetMap
              centerLat={activeZone.lat}
              centerLng={activeZone.lng}
              radiusMeters={radiusMeters}
              nodes={allNodes}
              insideIds={insideIds}
              trails={trailsSnapshot}
              signals={signals}
            />
          ) : (
            <FleetMapCanvas
              centerLat={activeZone.lat}
              centerLng={activeZone.lng}
              radiusMeters={radiusMeters}
              nodes={allNodes}
              insideIds={insideIds}
              bounds={bounds}
              neighborGraph={neighborGraph}
              trails={trailsSnapshot}
              signals={signals}
              showQuadtree={showQuadtree}
              showGraph={showGraph}
            />
          )}
        </section>

        {/* Side Panels: Priority Queue & Signal Fleet */}
        <aside className="side-col">
          <section className="panel">
            <h2>
              <AlertTriangle size={15} /> Emergency Priority Queue (Min-Heap)
            </h2>
            <div className="weights-row">
              <label>
                Tier W: {weights.tierWeight}
                <input
                  type="range"
                  min={0.5}
                  max={3}
                  step={0.5}
                  value={weights.tierWeight}
                  onChange={(e) =>
                    setWeights((w) => ({ ...w, tierWeight: Number(e.target.value) }))
                  }
                />
              </label>
              <label>
                Dist W: {weights.distanceWeight}
                <input
                  type="range"
                  min={0.5}
                  max={3}
                  step={0.5}
                  value={weights.distanceWeight}
                  onChange={(e) =>
                    setWeights((w) => ({ ...w, distanceWeight: Number(e.target.value) }))
                  }
                />
              </label>
            </div>
            {emergencyQueue.length === 0 ? (
              <p className="muted">No active emergencies in queue.</p>
            ) : (
              <ul className="list">
                {emergencyQueue.map((item, idx) => (
                  <li key={item.node.id} className="list-item emergency-item">
                    <div>
                      <strong>
                        #{idx + 1} {item.node.id}
                      </strong>{' '}
                      <span className="tag">{item.node.vehicleType}</span>
                      <div className="meta">
                        → {item.targetSignalId} • {Math.round(item.distanceMeters)}m • ETA{' '}
                        {item.etaSeconds}s
                      </div>
                    </div>
                    <span className="score">{Math.round(item.priorityScore)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="panel">
            <h2>Quick Connect (Mobile Node)</h2>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <img
                src={`https://api.qrserver.com/v1/create-qr-code/?size=96x96&data=${encodeURIComponent(
                  `http://${import.meta.env.VITE_SERVER_HOST || window.location.hostname}:5173`
                )}`}
                alt="Mobile Node QR"
                width={84}
                height={84}
                style={{ borderRadius: 6, background: '#fff', padding: 4 }}
              />
              <div style={{ fontSize: 12 }}>
                <div className="meta" style={{ marginBottom: 6 }}>
                  Scan on phone (same Wi-Fi):
                </div>
                <code style={{ color: '#38bdf8', wordBreak: 'break-all' }}>
                  http://{import.meta.env.VITE_SERVER_HOST || window.location.hostname}:5173
                </code>
                <div style={{ marginTop: 6 }}>
                  <button
                    className="btn-sm"
                    type="button"
                    onClick={() =>
                      navigator.clipboard?.writeText(
                        `http://${import.meta.env.VITE_SERVER_HOST || window.location.hostname}:5173`
                      )
                    }
                  >
                    Copy URL
                  </button>
                </div>
              </div>
            </div>
          </section>

          <section className="panel">
            <h2>
              <TrafficCone size={15} /> Signal & Sign Fleet
            </h2>
            <ul className="list">
              {signals.map((sig) => (
                <li key={sig.id} className="list-item">
                  <div>
                    <strong>{sig.id}</strong>{' '}
                    <span className={`phase phase-${sig.phase.toLowerCase()}`}>
                      {sig.phase}
                    </span>
                    <div className="meta">{sig.message}</div>
                  </div>
                  <button
                    className="btn-sm"
                    onClick={() => overrideSignal(sig.id)}
                    type="button"
                  >
                    {sig.manualOverride ? 'Release' : 'Override'}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>

      {/* Alerts & Voice Broadcast Panel */}
      <section className="panel">
        <h2>
          <Megaphone size={15} /> Alerts & Voice Broadcast
        </h2>
        <div className="panel-toolbar">
          <select
            value={alertSeverity}
            onChange={(e) => setAlertSeverity(e.target.value as AlertSeverity)}
          >
            <option value="CRITICAL">CRITICAL</option>
            <option value="HIGH">HIGH</option>
            <option value="ADVISORY">ADVISORY</option>
          </select>
          <select
            value={alertTarget}
            onChange={(e) => setAlertTarget(e.target.value as AlertTarget)}
          >
            <option value="ALL">All Nodes</option>
            <option value="MOBILE">Mobile Car Nodes</option>
            <option value="SIGN">Sign / Signal Displays</option>
            <option value="ZONE">Active Zone</option>
          </select>
          <input
            type="text"
            value={alertMessage}
            onChange={(e) => setAlertMessage(e.target.value)}
            style={{
              flex: 1,
              minWidth: 200,
              background: '#0f172a',
              color: '#e2e8f0',
              border: '1px solid #334155',
              borderRadius: 6,
              padding: '6px 8px',
            }}
          />
          <button
            className="btn-emergency"
            type="button"
            onClick={() => broadcastWarning(alertSeverity, alertTarget, alertMessage)}
          >
            Broadcast Voice Alert
          </button>
        </div>

        <div className="bottom-grid" style={{ marginTop: 8 }}>
          <div>
            <strong style={{ fontSize: 12 }}>Automated Alert Rules</strong>
            <ul className="list" style={{ marginTop: 6 }}>
              {rules.map((r) => (
                <li key={r.id} className="list-item">
                  <span>{r.name}</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      className="btn-sm"
                      type="button"
                      onClick={() =>
                        setRules((prev) =>
                          prev.map((x) => (x.id === r.id ? { ...x, enabled: !x.enabled } : x))
                        )
                      }
                    >
                      {r.enabled ? 'Enabled' : 'Disabled'}
                    </button>
                    <button
                      className="btn-sm"
                      type="button"
                      onClick={() => setRules((prev) => prev.filter((x) => x.id !== r.id))}
                    >
                      Delete
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <strong style={{ fontSize: 12 }}>Alert History & Acks ({alertHistory.length})</strong>
            <div className="log-console" style={{ height: 110, marginTop: 6 }}>
              {alertHistory.map(({ alert, acks }) => (
                <div key={alert.id} className="log-line">
                  <span className="log-kind">[{alert.severity}→{alert.target}]</span>{' '}
                  {alert.message} <span className="log-time">(Acks: {acks.length})</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Bottom Row: Node Table + Adjacency & Event Log Console */}
      <div className="bottom-grid">
        <section className="panel">
          <h2>
            <Network size={15} /> Active Fleet & Adjacency Links ({allNodes.length})
          </h2>
          <table className="node-table">
            <thead>
              <tr>
                <th>Node</th>
                <th>Type</th>
                <th>Speed</th>
                <th>Zone</th>
                <th>Neighbors</th>
              </tr>
            </thead>
            <tbody>
              {allNodes.map((n) => (
                <tr key={n.id}>
                  <td>{n.id}</td>
                  <td>{n.vehicleType}</td>
                  <td>{n.speed} km/h</td>
                  <td>{insideIds.has(n.id) ? 'Inside' : 'Outside'}</td>
                  <td>{(neighborGraph[n.id] ?? []).length}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="panel">
          <h2>
            <Activity size={15} /> DSA & Preemption Event Console
          </h2>
          <div className="log-console">
            {logs.map((l) => (
              <div key={l.id} className={`log-line log-${l.kind.toLowerCase()}`}>
                <span className="log-time">[{l.time}]</span>{' '}
                <span className="log-kind">{l.kind}</span> {l.text}
              </div>
            ))}
          </div>
          <div className="muted" style={{ marginTop: 6 }}>
            <Cpu size={12} style={{ verticalAlign: 'middle' }} /> Quadtree cells: {bounds.length}
          </div>
        </section>
      </div>
    </div>
  );
}

export default App;
