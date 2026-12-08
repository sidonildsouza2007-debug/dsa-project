import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Radio,
  TrafficCone,
  Volume2,
} from 'lucide-react';
import { haversineDistance, type CarNode, type VehicleType } from '../../shared-dsa/dsa';
import { VoiceAlertEngine, type WarningAlert } from '../../shared-dsa/voiceAlert';
import {
  computePreemptionScore,
  PreemptionMinHeap,
  type ApproachDirection,
  type IncomingEmergency,
  type PreemptionState,
} from './dsa/preemptionHeap';
import './App.css';

type DisplayMode = 'SIGNAL' | 'SIGN';
type NormalPhase = 'GREEN' | 'YELLOW' | 'RED';

const SIGNAL_LAT = 12.9716;
const SIGNAL_LNG = 77.5946;

const PRESET_SIGNS = [
  { id: 'CLEAR_LANE', text: 'EMERGENCY VEHICLE APPROACHING — CLEAR LANE', badge: 'ALERT' },
  { id: 'MERGE_RIGHT', text: 'MERGE RIGHT', badge: 'MERGE' },
  { id: 'SPEED_40', text: 'SPEED LIMIT 40 KM/H', badge: '40' },
  { id: 'YIELD', text: 'YIELD TO EMERGENCY VEHICLES', badge: 'YIELD' },
];

function DirectionArrow({ dir }: { dir: ApproachDirection }) {
  if (dir === 'NORTH') return <ArrowUp size={56} />;
  if (dir === 'SOUTH') return <ArrowDown size={56} />;
  if (dir === 'EAST') return <ArrowRight size={56} />;
  return <ArrowLeft size={56} />;
}

export function App() {
  const [mode, setMode] = useState<DisplayMode>('SIGNAL');
  const [normalPhase, setNormalPhase] = useState<NormalPhase>('GREEN');
  const [countdown, setCountdown] = useState<number>(12);
  const [preemptionState, setPreemptionState] = useState<PreemptionState>('NORMAL');
  const [emergencies, setEmergencies] = useState<IncomingEmergency[]>([]);
  const [simOpen, setSimOpen] = useState<boolean>(false);
  const [customSign, setCustomSign] = useState<string>(PRESET_SIGNS[1].text);
  const [voiceEnabled, setVoiceEnabled] = useState<boolean>(false);
  const voiceRef = useRef<VoiceAlertEngine>(new VoiceAlertEngine());
  const prevStateRef = useRef<PreemptionState>('NORMAL');
  const bcRef = useRef<BroadcastChannel | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  // Listen to BroadcastChannel + WebSocket relay from mobile-node-app / management-dashboard
  useEffect(() => {
    const handleIncoming = (data: {
      kind?: string;
      node?: CarNode;
      etaSeconds?: number;
      alert?: WarningAlert;
    }) => {
      if (data?.kind === 'WARNING_ALERT' && data.alert) {
        if (data.alert.target === 'ALL' || data.alert.target === 'SIGN') {
          voiceRef.current.enqueue(data.alert);
        }
        return;
      }
      if (data?.kind === 'EMERGENCY' && data?.node) {
        const node = data.node;
        const dist = haversineDistance(SIGNAL_LAT, SIGNAL_LNG, node.lat, node.lng);
        const eta = data.etaSeconds ?? Math.max(5, Math.round(dist / 15));
        setEmergencies((prev) => {
          const filtered = prev.filter((e) => e.id !== node.id);
          return [
            ...filtered,
            {
              id: node.id,
              vehicleType: node.vehicleType,
              distanceMeters: Math.round(dist),
              etaSeconds: eta,
              direction: 'NORTH',
              lastUpdated: Date.now(),
            },
          ];
        });
      }
    };

    let bc: BroadcastChannel | null = null;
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

  // Build Min-Heap from active emergencies
  const { sortedQueue, topEmergency } = useMemo(() => {
    const heap = new PreemptionMinHeap();
    emergencies.forEach((e) => heap.push(e));
    return {
      sortedQueue: heap.toSortedArray(),
      topEmergency: heap.peek(),
    };
  }, [emergencies]);

  // State Machine + Signal Countdown + Vehicle Approach Simulation
  useEffect(() => {
    const timer = setInterval(() => {
      // Advance simulated approaching emergencies & prune passed ones
      setEmergencies((prev) =>
        prev
          .map((e) => ({
            ...e,
            distanceMeters: Math.max(0, e.distanceMeters - 35),
            etaSeconds: Math.max(0, e.etaSeconds - 1),
          }))
          .filter((e) => e.distanceMeters > 0 && Date.now() - e.lastUpdated < 30_000)
      );

      setPreemptionState((curr) => {
        if (emergencies.length > 0) {
          if (curr === 'NORMAL' || curr === 'RECOVERY') return 'PREEMPTING';
          if (curr === 'PREEMPTING') return 'EMERGENCY_ACTIVE';
          return 'EMERGENCY_ACTIVE';
        } else {
          if (curr === 'EMERGENCY_ACTIVE' || curr === 'PREEMPTING') return 'RECOVERY';
          if (curr === 'RECOVERY') return 'NORMAL';
          return 'NORMAL';
        }
      });

      setCountdown((c) => (c > 0 ? c - 1 : 0));
    }, 1000);

    return () => clearInterval(timer);
  }, [emergencies.length]);

  useEffect(() => {
    if (countdown === 0) {
      setNormalPhase((p) => (p === 'GREEN' ? 'YELLOW' : p === 'YELLOW' ? 'RED' : 'GREEN'));
      setCountdown(10);
    }
  }, [countdown]);

  // Speak preemption state transitions
  useEffect(() => {
    const prev = prevStateRef.current;
    if (prev !== preemptionState) {
      if (preemptionState === 'EMERGENCY_ACTIVE') {
        voiceRef.current.enqueue({
          id: `sig-emg-${Date.now()}`,
          severity: 'CRITICAL',
          target: 'SIGN',
          message: 'Priority override active. Emergency vehicle approaching. Yield right of way.',
          timestamp: Date.now(),
        });
      } else if (preemptionState === 'NORMAL' && prev === 'RECOVERY') {
        voiceRef.current.enqueue({
          id: `sig-norm-${Date.now()}`,
          severity: 'ADVISORY',
          target: 'SIGN',
          message: 'Emergency cleared. Normal traffic flow resumed.',
          timestamp: Date.now(),
        });
      }
      prevStateRef.current = preemptionState;
    }
  }, [preemptionState]);

  const injectEmergency = (vehicleType: VehicleType, distanceMeters: number, direction: ApproachDirection) => {
    const id = `${vehicleType.slice(0, 3)}-${Math.random().toString(36).slice(2, 5)}`;
    setEmergencies((prev) => [
      ...prev,
      {
        id,
        vehicleType,
        distanceMeters,
        etaSeconds: Math.max(4, Math.round(distanceMeters / 20)),
        direction,
        lastUpdated: Date.now(),
      },
    ]);
  };

  const activePhase: NormalPhase | 'PREEMPT_GREEN' =
    preemptionState === 'EMERGENCY_ACTIVE' || preemptionState === 'PREEMPTING'
      ? 'PREEMPT_GREEN'
      : normalPhase;

  const activeSignText = topEmergency
    ? 'EMERGENCY VEHICLE APPROACHING — CLEAR LANE'
    : customSign;

  // Broadcast active sign/signal state so mobile-node-app can detect it
  useEffect(() => {
    const payload = JSON.stringify({
      kind: 'SIGN_STATE',
      signId: 'SIG-CENTRAL',
      mode,
      phase: activePhase,
      signText: activeSignText,
      lat: SIGNAL_LAT,
      lng: SIGNAL_LNG,
      timestamp: Date.now(),
    });

    const sendState = () => {
      bcRef.current?.postMessage(JSON.parse(payload));
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(payload);
      }
    };

    const interval = setInterval(sendState, 1500);
    return () => {
      clearInterval(interval);
    };
  }, [mode, activePhase, activeSignText]);

  return (
    <div className={`display-shell state-${preemptionState.toLowerCase()}`}>
      <header className="display-header">
        <div className="header-left">
          <Radio size={20} className="accent" />
          <span className="station-id">CORRIDOR NODE • SIG-CENTRAL</span>
          <span className={`state-pill pill-${preemptionState.toLowerCase()}`}>
            {preemptionState.replace('_', ' ')}
          </span>
        </div>

        <div className="mode-switch">
          <button
            type="button"
            className={voiceEnabled ? 'active' : ''}
            onClick={() => {
              voiceRef.current.unlock();
              setVoiceEnabled(true);
            }}
          >
            <Volume2 size={16} /> {voiceEnabled ? 'Voice On' : 'Enable Audio'}
          </button>
          <button
            type="button"
            className={mode === 'SIGNAL' ? 'active' : ''}
            onClick={() => setMode('SIGNAL')}
          >
            <TrafficCone size={16} /> Traffic Signal
          </button>
          <button
            type="button"
            className={mode === 'SIGN' ? 'active' : ''}
            onClick={() => setMode('SIGN')}
          >
            <AlertTriangle size={16} /> Road Sign
          </button>
          <button
            type="button"
            className="sim-toggle"
            onClick={() => setSimOpen((v) => !v)}
          >
            Simulator {simOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>
        </div>
      </header>

      <main className="display-stage">
        {mode === 'SIGNAL' ? (
          <div className="signal-stage">
            <div className="signal-housing">
              <div className={`lamp red ${activePhase === 'RED' ? 'lit' : ''}`} />
              <div className={`lamp yellow ${activePhase === 'YELLOW' ? 'lit' : ''}`} />
              <div
                className={`lamp green ${
                  activePhase === 'GREEN' || activePhase === 'PREEMPT_GREEN' ? 'lit' : ''
                } ${activePhase === 'PREEMPT_GREEN' ? 'preempt-pulse' : ''}`}
              />
            </div>

            <div className="signal-info">
              <div className="phase-title">
                {activePhase === 'PREEMPT_GREEN' ? 'EMERGENCY PRIORITY GREEN' : `${activePhase} PHASE`}
              </div>
              <div className="countdown-big">
                {activePhase === 'PREEMPT_GREEN' ? 'HOLD' : `${countdown}s`}
              </div>
              {topEmergency && (
                <div className="preempt-banner">
                  <AlertTriangle size={28} />
                  <span>
                    {topEmergency.vehicleType.toUpperCase()} ({topEmergency.id}) •{' '}
                    {topEmergency.distanceMeters}m • ETA {topEmergency.etaSeconds}s
                  </span>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="sign-stage">
            {topEmergency ? (
              <div className="sign-board emergency-sign">
                <DirectionArrow dir={topEmergency.direction} />
                <div className="sign-text">
                  EMERGENCY VEHICLE APPROACHING — CLEAR LANE
                </div>
                <div className="sign-sub">
                  {topEmergency.vehicleType.toUpperCase()} ({topEmergency.id}) •{' '}
                  {topEmergency.distanceMeters}m • ETA {topEmergency.etaSeconds}s
                </div>
              </div>
            ) : (
              <div className="sign-board normal-sign">
                <div className="sign-badge">
                  {PRESET_SIGNS.find((s) => s.text === customSign)?.badge ?? 'SIGN'}
                </div>
                <div className="sign-text">{customSign}</div>
                <div className="sign-sub">NORMAL CORRIDOR OPERATION</div>
              </div>
            )}
          </div>
        )}
      </main>

      {simOpen && (
        <section className="sim-drawer">
          <div className="sim-controls">
            <strong>Manual Test / Simulator:</strong>
            <button type="button" onClick={() => injectEmergency('ambulance', 450, 'NORTH')}>
              + Ambulance (450m N)
            </button>
            <button type="button" onClick={() => injectEmergency('fire', 320, 'EAST')}>
              + Fire Truck (320m E)
            </button>
            <button type="button" onClick={() => injectEmergency('police', 280, 'WEST')}>
              + Police (280m W)
            </button>
            <button type="button" onClick={() => setEmergencies([])}>
              Clear Queue
            </button>
            {mode === 'SIGN' && (
              <select
                value={customSign}
                onChange={(e) => setCustomSign(e.target.value)}
              >
                {PRESET_SIGNS.map((s) => (
                  <option key={s.id} value={s.text}>
                    {s.text}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="heap-view">
            <strong>Preemption Min-Heap ({sortedQueue.length}):</strong>{' '}
            {sortedQueue.length === 0
              ? 'Empty (Normal Cycle)'
              : sortedQueue
                  .map(
                    (e, i) =>
                      `#${i + 1} ${e.id} [${e.vehicleType}, ${e.distanceMeters}m, score=${computePreemptionScore(
                        e
                      )}]`
                  )
                  .join('  →  ')}
          </div>
        </section>
      )}
    </div>
  );
}

export default App;
