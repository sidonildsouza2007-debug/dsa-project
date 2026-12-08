import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Cpu,
  Navigation,
  Radio,
  ShieldAlert,
  Sliders,
  Volume2,
} from 'lucide-react';
import {
  buildNeighborGraph,
  Quadtree,
  TTLNodeMap,
  type BoundingBox,
  type CarNode,
  type VehicleType,
} from '../../shared-dsa/dsa';
import { VoiceAlertEngine, type WarningAlert } from '../../shared-dsa/voiceAlert';
import { DsaInspectorDrawer } from './components/DsaInspectorDrawer';
import { LeafletMobileMap } from './components/LeafletMobileMap';
import { RadarView } from './components/RadarView';
import {
  NodeComms,
  playEmergencyAlert,
  type CommsMessage,
  type PacketLog,
} from './services/nodeComms';
import './App.css';

const DEFAULT_LAT = 12.9716;
const DEFAULT_LNG = 77.5946;
const TTL_MS = 10_000;

function createNodeId(): string {
  return `car-${Math.random().toString(36).slice(2, 6)}`;
}

function createSimulatedPeers(centerLat: number, centerLng: number): CarNode[] {
  const now = Date.now();
  return [
    {
      id: 'amb-01',
      vehicleType: 'ambulance',
      lat: centerLat + 0.0022,
      lng: centerLng + 0.0018,
      speed: 58,
      heading: 210,
      lastHeartbeat: now,
      status: 'online',
      emergencyActive: false,
    },
    {
      id: 'pol-07',
      vehicleType: 'police',
      lat: centerLat - 0.0016,
      lng: centerLng + 0.0024,
      speed: 44,
      heading: 315,
      lastHeartbeat: now,
      status: 'online',
      emergencyActive: false,
    },
    {
      id: 'car-92a',
      vehicleType: 'standard',
      lat: centerLat + 0.0045,
      lng: centerLng - 0.0038,
      speed: 32,
      heading: 90,
      lastHeartbeat: now,
      status: 'online',
      emergencyActive: false,
    },
    {
      id: 'fire-03',
      vehicleType: 'fire',
      lat: centerLat - 0.0085,
      lng: centerLng - 0.006,
      speed: 50,
      heading: 45,
      lastHeartbeat: now,
      status: 'online',
      emergencyActive: false,
    },
  ];
}

export function App() {
  const [nodeId] = useState<string>(createNodeId);
  const [vehicleType, setVehicleType] = useState<VehicleType>('standard');
  const [lat, setLat] = useState<number>(DEFAULT_LAT);
  const [lng, setLng] = useState<number>(DEFAULT_LNG);
  const [speed, setSpeed] = useState<number>(36);
  const [heading, setHeading] = useState<number>(45);
  const [emergencyActive, setEmergencyActive] = useState<boolean>(false);
  const [radiusMeters, setRadiusMeters] = useState<number>(500);
  const [showQuadtree, setShowQuadtree] = useState<boolean>(true);
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(false);
  const [simulateMovement, setSimulateMovement] = useState<boolean>(true);
  const [gpsStatus, setGpsStatus] = useState<'simulated' | 'live'>('simulated');
  const [emergencyBanner, setEmergencyBanner] = useState<string | null>(null);
  const [detectedSign, setDetectedSign] = useState<{
    signId: string;
    mode: 'SIGNAL' | 'SIGN';
    phase: string;
    signText: string;
  } | null>(null);
  const [packetLogs, setPacketLogs] = useState<PacketLog[]>([]);
  const [voiceEnabled, setVoiceEnabled] = useState<boolean>(false);
  const [muteAdvisories, setMuteAdvisories] = useState<boolean>(false);
  const muteAdvisoriesRef = useRef<boolean>(muteAdvisories);
  useEffect(() => {
    muteAdvisoriesRef.current = muteAdvisories;
  }, [muteAdvisories]);
  const [useStreetMap, setUseStreetMap] = useState<boolean>(true);
  const [activeWarning, setActiveWarning] = useState<WarningAlert | null>(null);
  const [tick, setTick] = useState<number>(0);

  const ttlMapRef = useRef<TTLNodeMap>(new TTLNodeMap());
  const commsRef = useRef<NodeComms | null>(null);
  const voiceRef = useRef<VoiceAlertEngine>(new VoiceAlertEngine());

  const addLog = (
    type: PacketLog['type'],
    fromId: string,
    summary: string
  ) => {
    setPacketLogs((prev) => [
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: Date.now(),
        type,
        fromId,
        summary,
      },
      ...prev.slice(0, 49),
    ]);
  };

  const selfNode: CarNode = useMemo(
    () => ({
      id: nodeId,
      vehicleType,
      lat,
      lng,
      speed,
      heading,
      lastHeartbeat: Date.now(),
      status: 'online',
      emergencyActive,
    }),
    [nodeId, vehicleType, lat, lng, speed, heading, emergencyActive]
  );

  // Seed simulated peers on mount
  useEffect(() => {
    const peers = createSimulatedPeers(DEFAULT_LAT, DEFAULT_LNG);
    peers.forEach((p) => ttlMapRef.current.upsert(p));
    setTick((t) => t + 1);
  }, []);

  // Optional live geolocation
  useEffect(() => {
    if (!('geolocation' in navigator)) return;
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setLat(pos.coords.latitude);
        setLng(pos.coords.longitude);
        if (pos.coords.speed !== null) {
          setSpeed(Math.round(pos.coords.speed * 3.6));
        }
        if (pos.coords.heading !== null && Number.isFinite(pos.coords.heading)) {
          setHeading(Math.round(pos.coords.heading));
        }
        setGpsStatus('live');
        setSimulateMovement(false);

        const liveNode: CarNode = {
          id: nodeId,
          vehicleType,
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          speed: pos.coords.speed !== null ? Math.round(pos.coords.speed * 3.6) : speed,
          heading:
            pos.coords.heading !== null && Number.isFinite(pos.coords.heading)
              ? Math.round(pos.coords.heading)
              : heading,
          lastHeartbeat: Date.now(),
          status: 'online',
          emergencyActive,
        };
        if (emergencyActive) {
          const etaSeconds = Math.max(15, Math.round((radiusMeters / Math.max(liveNode.speed, 10)) * 3.6));
          commsRef.current?.broadcast({ kind: 'EMERGENCY', node: liveNode, etaSeconds });
        } else {
          commsRef.current?.broadcast({ kind: 'BEACON', node: liveNode });
        }
      },
      () => {
        setGpsStatus('simulated');
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, []);

  // Peer comms (BroadcastChannel + optional WebSocket)
  useEffect(() => {
    const wsHost = import.meta.env.VITE_SERVER_HOST || window.location.hostname;
    const comms = new NodeComms((msg: CommsMessage) => {
      if (msg.kind === 'SIGN_STATE') {
        setDetectedSign({
          signId: msg.signId,
          mode: msg.mode,
          phase: msg.phase,
          signText: msg.signText,
        });
        return;
      }
      if (msg.kind === 'WARNING_ALERT') {
        const alert = msg.alert;
        if (alert.target === 'ALL' || alert.target === 'MOBILE' || alert.target === 'ZONE') {
          if (muteAdvisoriesRef.current && alert.severity === 'ADVISORY') return;
          setActiveWarning(alert);
          if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
            try {
              navigator.vibrate([200, 100, 200]);
            } catch {
              // Ignore vibration errors
            }
          }
          voiceRef.current.enqueue(alert);
        }
        return;
      }
      if (msg.kind === 'ALERT_ACK') return;
      if (msg.node.id === nodeId) return;
      ttlMapRef.current.upsert(msg.node);
      if (msg.kind === 'EMERGENCY') {
        playEmergencyAlert();
        setEmergencyBanner(
          `EMERGENCY: ${msg.node.vehicleType.toUpperCase()} (${msg.node.id}) • ETA ${msg.etaSeconds}s`
        );
        addLog(
          'EMERGENCY',
          msg.node.id,
          `ETA ${msg.etaSeconds}s at (${msg.node.lat.toFixed(4)}, ${msg.node.lng.toFixed(4)})`
        );
      } else {
        addLog(
          'BEACON',
          msg.node.id,
          `${msg.node.vehicleType} • ${msg.node.speed} km/h`
        );
      }
      setTick((t) => t + 1);
    }, `ws://${wsHost}:8080`);
    commsRef.current = comms;
    return () => comms.close();
  }, [nodeId]);

  // Smooth heading-based movement + heartbeat broadcast + TTL cleanup
  useEffect(() => {
    const interval = setInterval(() => {
      if (simulateMovement) {
        const rad = (heading * Math.PI) / 180;
        const step = (speed / 3600) * 0.005;
        setLat((prev) => prev + Math.cos(rad) * step);
        setLng((prev) => prev + Math.sin(rad) * step);
        setHeading((h) => (h + 2) % 360);
      }

      const currentSelf: CarNode = {
        id: nodeId,
        vehicleType,
        lat,
        lng,
        speed,
        heading,
        lastHeartbeat: Date.now(),
        status: 'online',
        emergencyActive,
      };

      if (emergencyActive) {
        const etaSeconds = Math.max(15, Math.round((radiusMeters / Math.max(speed, 10)) * 3.6));
        commsRef.current?.broadcast({
          kind: 'EMERGENCY',
          node: currentSelf,
          etaSeconds,
        });
      } else {
        commsRef.current?.broadcast({
          kind: 'BEACON',
          node: currentSelf,
        });
      }

      const expired = ttlMapRef.current.pruneOffline(TTL_MS);
      expired.forEach((id: string) => {
        addLog('TTL_EXPIRE', id, `Node offline (no heartbeat > ${TTL_MS / 1000}s)`);
      });

      setTick((t) => t + 1);
    }, 600);

    return () => clearInterval(interval);
  }, [nodeId, vehicleType, lat, lng, speed, heading, emergencyActive, radiusMeters, simulateMovement]);

  // Spatial indexing with Quadtree + Neighbor Graph
  const { allNodes, nearbyNodes, nearbyIds, metrics, bounds, neighborGraph } = useMemo(() => {
    const peers = ttlMapRef.current.getAll();
    const nodes = [selfNode, ...peers];

    const worldBounds: BoundingBox = {
      minLat: selfNode.lat - 0.05,
      maxLat: selfNode.lat + 0.05,
      minLng: selfNode.lng - 0.05,
      maxLng: selfNode.lng + 0.05,
    };

    const qt = new Quadtree(worldBounds, 2);
    nodes.forEach((n) => qt.insert(n));

    const result = qt.queryRadius(selfNode.lat, selfNode.lng, radiusMeters, nodes.length);
    const nearbySet = new Set(result.nodes.map((entry) => entry.node.id));
    const graph = buildNeighborGraph(nodes, radiusMeters);

    const nearbyWithDist = result.nodes
      .filter((entry) => entry.node.id !== selfNode.id)
      .map((entry) => ({
        node: entry.node,
        distance: entry.distance,
        hops: 1,
      }))
      .sort((a, b) => a.distance - b.distance);

    return {
      allNodes: nodes,
      nearbyNodes: nearbyWithDist,
      nearbyIds: nearbySet,
      metrics: result.metrics,
      bounds: qt.getAllBounds(),
      neighborGraph: graph,
    };
  }, [selfNode, radiusMeters, tick]);

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div className="brand">
          <Radio size={18} className="brand-icon" />
          <div>
            <h1>Car Node</h1>
            <span className="node-meta tabular-nums">
              {nodeId}
              <span className={`conn-pill ${commsRef.current?.wsConnected ? 'ok' : 'wait'}`}>
                {commsRef.current?.wsConnected ? 'LAN Sync' : 'Local'}
              </span>
            </span>
            <label className="checkbox-lbl">
            <input
              type="checkbox"
              checked={muteAdvisories}
              onChange={(e) => setMuteAdvisories(e.target.checked)}
            />
            Mute Advisories
          </label>

          <label className="checkbox-lbl">
            <input
              type="checkbox"
              checked={useStreetMap}
              onChange={(e) => setUseStreetMap(e.target.checked)}
            />
            Street Map
          </label>
        </div>
          <label className="checkbox-lbl">
            <input
              type="checkbox"
              checked={muteAdvisories}
              onChange={(e) => setMuteAdvisories(e.target.checked)}
            />
            Mute Advisories
          </label>

          <label className="checkbox-lbl">
            <input
              type="checkbox"
              checked={useStreetMap}
              onChange={(e) => setUseStreetMap(e.target.checked)}
            />
            Street Map
          </label>
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            className="inspector-btn"
            onClick={() => {
              voiceRef.current.unlock();
              setVoiceEnabled(true);
            }}
            type="button"
          >
            <Volume2 size={16} />
            <span>{voiceEnabled ? 'Voice On' : 'Enable Audio'}</span>
          </button>
          <button
            className="inspector-btn"
            onClick={() => setInspectorOpen(true)}
            type="button"
          >
            <Cpu size={16} />
            <span>DSA</span>
          </button>
        </div>
      </header>

      {activeWarning && (
        <div className="emergency-banner" role="alert">
          <AlertTriangle size={16} />
          <span>
            [{activeWarning.severity}] {activeWarning.message}
          </span>
          <button
            onClick={() => {
              commsRef.current?.broadcast({
                kind: 'ALERT_ACK',
                alertId: activeWarning.id,
                nodeId,
                timestamp: Date.now(),
              });
              setActiveWarning(null);
            }}
            type="button"
          >
            Acknowledge
          </button>
        </div>
      )}

      {emergencyBanner && (
        <div className="emergency-banner" role="alert">
          <AlertTriangle size={16} />
          <span>{emergencyBanner}</span>
          <button onClick={() => setEmergencyBanner(null)} type="button">
            Dismiss
          </button>
          <label className="checkbox-lbl">
            <input
              type="checkbox"
              checked={muteAdvisories}
              onChange={(e) => setMuteAdvisories(e.target.checked)}
            />
            Mute Advisories
          </label>

          <label className="checkbox-lbl">
            <input
              type="checkbox"
              checked={useStreetMap}
              onChange={(e) => setUseStreetMap(e.target.checked)}
            />
            Street Map
          </label>
        </div>
      )}

      {gpsStatus === 'simulated' && (
        <div className="gps-fallback-banner">
          <span>Simulated GPS active (HTTP/LAN fallback). Steer node:</span>
          <div className="steer-pad">
            <button type="button" onClick={() => setLat((v) => v + 0.0005)}>N</button>
            <button type="button" onClick={() => setLat((v) => v - 0.0005)}>S</button>
            <button type="button" onClick={() => setLng((v) => v + 0.0005)}>E</button>
            <button type="button" onClick={() => setLng((v) => v - 0.0005)}>W</button>
            <label className="checkbox-lbl">
            <input
              type="checkbox"
              checked={muteAdvisories}
              onChange={(e) => setMuteAdvisories(e.target.checked)}
            />
            Mute Advisories
          </label>

          <label className="checkbox-lbl">
            <input
              type="checkbox"
              checked={useStreetMap}
              onChange={(e) => setUseStreetMap(e.target.checked)}
            />
            Street Map
          </label>
        </div>
          <label className="checkbox-lbl">
            <input
              type="checkbox"
              checked={muteAdvisories}
              onChange={(e) => setMuteAdvisories(e.target.checked)}
            />
            Mute Advisories
          </label>

          <label className="checkbox-lbl">
            <input
              type="checkbox"
              checked={useStreetMap}
              onChange={(e) => setUseStreetMap(e.target.checked)}
            />
            Street Map
          </label>
        </div>
      )}

      {detectedSign && (
        <div className="sign-detect-banner">
          <strong>{detectedSign.signId} ({detectedSign.mode}):</strong>{' '}
          <span>
            {detectedSign.mode === 'SIGNAL'
              ? `Phase: ${detectedSign.phase}`
              : detectedSign.signText}
          </span>
          <label className="checkbox-lbl">
            <input
              type="checkbox"
              checked={muteAdvisories}
              onChange={(e) => setMuteAdvisories(e.target.checked)}
            />
            Mute Advisories
          </label>

          <label className="checkbox-lbl">
            <input
              type="checkbox"
              checked={useStreetMap}
              onChange={(e) => setUseStreetMap(e.target.checked)}
            />
            Street Map
          </label>
        </div>
      )}

      <section className="controls-card">
        <div className="control-row">
          <label htmlFor="vehicle-type">Vehicle Type</label>
          <select
            id="vehicle-type"
            value={vehicleType}
            onChange={(e) => setVehicleType(e.target.value as VehicleType)}
          >
            <option value="standard">Standard</option>
            <option value="ambulance">Ambulance</option>
            <option value="fire">Fire</option>
            <option value="police">Police</option>
          </select>
          <label className="checkbox-lbl">
            <input
              type="checkbox"
              checked={muteAdvisories}
              onChange={(e) => setMuteAdvisories(e.target.checked)}
            />
            Mute Advisories
          </label>

          <label className="checkbox-lbl">
            <input
              type="checkbox"
              checked={useStreetMap}
              onChange={(e) => setUseStreetMap(e.target.checked)}
            />
            Street Map
          </label>
        </div>

        <div className="control-row">
          <label htmlFor="radius-slider">
            <Sliders size={14} /> Radius: <strong>{radiusMeters}m</strong>
          </label>
          <input
            id="radius-slider"
            type="range"
            min={200}
            max={2000}
            step={100}
            value={radiusMeters}
            onChange={(e) => setRadiusMeters(Number(e.target.value))}
          />
          <label className="checkbox-lbl">
            <input
              type="checkbox"
              checked={muteAdvisories}
              onChange={(e) => setMuteAdvisories(e.target.checked)}
            />
            Mute Advisories
          </label>

          <label className="checkbox-lbl">
            <input
              type="checkbox"
              checked={useStreetMap}
              onChange={(e) => setUseStreetMap(e.target.checked)}
            />
            Street Map
          </label>
        </div>

        <div className="toggle-row">
          <button
            type="button"
            className={`emergency-toggle ${emergencyActive ? 'active' : ''}`}
            onClick={() => setEmergencyActive((v) => !v)}
          >
            <ShieldAlert size={16} />
            <span>
              {emergencyActive
                ? 'Emergency Dispatch Active'
                : 'Activate Emergency Dispatch'}
            </span>
          </button>

          <label className="checkbox-lbl">
            <input
              type="checkbox"
              checked={showQuadtree}
              onChange={(e) => setShowQuadtree(e.target.checked)}
            />
            Quadtree Grid
          </label>

          <label className="checkbox-lbl">
            <input
              type="checkbox"
              checked={simulateMovement}
              onChange={(e) => setSimulateMovement(e.target.checked)}
            />
            Simulate Motion
          </label>
          <label className="checkbox-lbl">
            <input
              type="checkbox"
              checked={muteAdvisories}
              onChange={(e) => setMuteAdvisories(e.target.checked)}
            />
            Mute Advisories
          </label>

          <label className="checkbox-lbl">
            <input
              type="checkbox"
              checked={useStreetMap}
              onChange={(e) => setUseStreetMap(e.target.checked)}
            />
            Street Map
          </label>
        </div>
      </section>

      <section className="radar-card">
        {useStreetMap ? (
          <LeafletMobileMap
            selfNode={selfNode}
            allNodes={allNodes}
            nearbyIds={nearbyIds}
            radiusMeters={radiusMeters}
          />
        ) : (
          <RadarView
            selfNode={selfNode}
            allNodes={allNodes}
            nearbyIds={nearbyIds}
            radiusMeters={radiusMeters}
            bounds={bounds}
            neighborGraph={neighborGraph}
            showQuadtree={showQuadtree}
          />
        )}
        <div className="telemetry-strip">
          <span>
            <Navigation size={13} /> {lat.toFixed(4)}, {lng.toFixed(4)}
          </span>
          <span>{speed} km/h • {heading}°</span>
          <span>
            Checked {metrics.candidatesChecked}/{metrics.totalNodes} ({metrics.queryTimeMs}ms)
          </span>
          <label className="checkbox-lbl">
            <input
              type="checkbox"
              checked={muteAdvisories}
              onChange={(e) => setMuteAdvisories(e.target.checked)}
            />
            Mute Advisories
          </label>

          <label className="checkbox-lbl">
            <input
              type="checkbox"
              checked={useStreetMap}
              onChange={(e) => setUseStreetMap(e.target.checked)}
            />
            Street Map
          </label>
        </div>
      </section>

      <section className="nearby-card">
        <h2>Nearby Nodes ({nearbyNodes.length})</h2>
        {nearbyNodes.length === 0 ? (
          <p className="muted-note">No nodes within {radiusMeters}m.</p>
        ) : (
          <ul className="nearby-list">
            {nearbyNodes.map(({ node, distance, hops }) => (
              <li key={node.id} className="nearby-item">
                <div>
                  <strong>{node.id}</strong>
                  <span className={`badge badge-${node.vehicleType}`}>
                    {node.vehicleType}
                  </span>
                  <label className="checkbox-lbl">
            <input
              type="checkbox"
              checked={muteAdvisories}
              onChange={(e) => setMuteAdvisories(e.target.checked)}
            />
            Mute Advisories
          </label>

          <label className="checkbox-lbl">
            <input
              type="checkbox"
              checked={useStreetMap}
              onChange={(e) => setUseStreetMap(e.target.checked)}
            />
            Street Map
          </label>
        </div>
                <div className="nearby-stats">
                  <span>{Math.round(distance)}m</span>
                  <span>{hops} hop</span>
                  <label className="checkbox-lbl">
            <input
              type="checkbox"
              checked={muteAdvisories}
              onChange={(e) => setMuteAdvisories(e.target.checked)}
            />
            Mute Advisories
          </label>

          <label className="checkbox-lbl">
            <input
              type="checkbox"
              checked={useStreetMap}
              onChange={(e) => setUseStreetMap(e.target.checked)}
            />
            Street Map
          </label>
        </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <DsaInspectorDrawer
        open={inspectorOpen}
        onClose={() => setInspectorOpen(false)}
        metrics={metrics}
        bounds={bounds}
        neighborGraph={neighborGraph}
        packetLogs={packetLogs}
      />
    </div>
  );
}

export default App;
