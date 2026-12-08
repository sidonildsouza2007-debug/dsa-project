import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { CarNode } from '../../../shared-dsa/dsa';
import type { SignalDisplay, TrailPoint } from '../dsa/dashboardDsa';

interface LeafletFleetMapProps {
  centerLat: number;
  centerLng: number;
  radiusMeters: number;
  nodes: CarNode[];
  insideIds: Set<string>;
  trails: Record<string, TrailPoint[]>;
  signals: SignalDisplay[];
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

const isValidLatLng = (lat: number, lng: number): boolean =>
  Number.isFinite(lat) && Number.isFinite(lng);

const escapeHtml = (str: string): string =>
  str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export const LeafletFleetMap: React.FC<LeafletFleetMapProps> = ({
  centerLat,
  centerLng,
  radiusMeters,
  nodes,
  insideIds,
  trails,
  signals,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const userDraggedRef = useRef<boolean>(false);

  const radiusCircleRef = useRef<L.Circle | null>(null);
  const trailsRef = useRef<Map<string, L.Polyline>>(new Map());
  const signalsRef = useRef<Map<string, L.CircleMarker>>(new Map());
  const markersRef = useRef<Map<string, L.CircleMarker>>(new Map());
  const emergencyRingsRef = useRef<Map<string, L.CircleMarker>>(new Map());

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const initLat = isValidLatLng(centerLat, centerLng) ? centerLat : 0;
    const initLng = isValidLatLng(centerLat, centerLng) ? centerLng : 0;
    const map = L.map(containerRef.current, {
      center: [initLat, initLng],
      zoom: 15,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; OpenStreetMap &copy; CARTO',
      maxZoom: 19,
    }).addTo(map);

    map.on('dragstart', () => {
      userDraggedRef.current = true;
    });

    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize();
    });
    resizeObserver.observe(containerRef.current);

    layerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      resizeObserver.disconnect();
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
      radiusCircleRef.current = null;
      trailsRef.current.clear();
      signalsRef.current.clear();
      markersRef.current.clear();
      emergencyRingsRef.current.clear();
    };
  }, []);

  useEffect(() => {
    if (!userDraggedRef.current && isValidLatLng(centerLat, centerLng)) {
      mapRef.current?.panTo([centerLat, centerLng], { animate: true });
    }
  }, [centerLat, centerLng]);

  useEffect(() => {
    const group = layerGroupRef.current;
    if (!group) return;

    // Zone radius circle
    if (isValidLatLng(centerLat, centerLng)) {
      if (!radiusCircleRef.current) {
        radiusCircleRef.current = L.circle([centerLat, centerLng], {
          radius: radiusMeters,
          color: '#38bdf8',
          weight: 2,
          dashArray: '6 4',
          fillColor: '#38bdf8',
          fillOpacity: 0.06,
        }).addTo(group);
      } else {
        radiusCircleRef.current.setLatLng([centerLat, centerLng]);
        radiusCircleRef.current.setRadius(radiusMeters);
      }
    }

    // Trails from RingBuffer
    const activeTrailIds = new Set<string>();
    nodes.forEach((n) => {
      const pts = (trails[n.id] ?? []).filter((p) => isValidLatLng(p.lat, p.lng));
      if (pts.length >= 2) {
        activeTrailIds.add(n.id);
        const latLngs = pts.map((p) => [p.lat, p.lng] as [number, number]);
        const existingTrail = trailsRef.current.get(n.id);
        if (!existingTrail) {
          const line = L.polyline(latLngs, {
            color: VEHICLE_COLORS[n.vehicleType],
            weight: 2.5,
            opacity: 0.55,
          }).addTo(group);
          trailsRef.current.set(n.id, line);
        } else {
          existingTrail.setLatLngs(latLngs);
          existingTrail.setStyle({ color: VEHICLE_COLORS[n.vehicleType] });
        }
      }
    });
    for (const [id, line] of trailsRef.current.entries()) {
      if (!activeTrailIds.has(id)) {
        group.removeLayer(line);
        trailsRef.current.delete(id);
      }
    }

    // Signal markers
    const activeSignalIds = new Set<string>();
    signals.forEach((sig) => {
      if (!isValidLatLng(sig.lat, sig.lng)) return;
      activeSignalIds.add(sig.id);
      const popupHtml = `<strong>${escapeHtml(sig.id)}</strong><br/>Phase: ${escapeHtml(sig.phase)}<br/>${escapeHtml(sig.message)}`;
      const existingSignal = signalsRef.current.get(sig.id);
      if (!existingSignal) {
        const marker = L.circleMarker([sig.lat, sig.lng], {
          radius: 8,
          color: '#0f172a',
          weight: 2,
          fillColor: PHASE_COLORS[sig.phase],
          fillOpacity: 0.95,
        })
          .bindPopup(popupHtml)
          .addTo(group);
        signalsRef.current.set(sig.id, marker);
      } else {
        existingSignal.setLatLng([sig.lat, sig.lng]);
        existingSignal.setStyle({ fillColor: PHASE_COLORS[sig.phase] });
        existingSignal.setPopupContent(popupHtml);
      }
    });
    for (const [id, marker] of signalsRef.current.entries()) {
      if (!activeSignalIds.has(id)) {
        group.removeLayer(marker);
        signalsRef.current.delete(id);
      }
    }

    // Vehicle markers
    const activeNodeIds = new Set<string>();
    nodes.forEach((n) => {
      if (!isValidLatLng(n.lat, n.lng)) return;
      activeNodeIds.add(n.id);
      const inside = insideIds.has(n.id);
      const popupHtml = `<strong>${escapeHtml(n.id)}</strong> (${escapeHtml(n.vehicleType)})<br/>Speed: ${escapeHtml(String(n.speed))} km/h<br/>Heading: ${escapeHtml(String(n.heading))}°`;

      const existingRing = emergencyRingsRef.current.get(n.id);
      if (n.emergencyActive) {
        if (!existingRing) {
          const ring = L.circleMarker([n.lat, n.lng], {
            radius: 13,
            color: '#f43f5e',
            weight: 2,
            dashArray: '3 2',
            fillOpacity: 0,
          }).addTo(group);
          emergencyRingsRef.current.set(n.id, ring);
        } else {
          existingRing.setLatLng([n.lat, n.lng]);
        }
      } else if (existingRing) {
        group.removeLayer(existingRing);
        emergencyRingsRef.current.delete(n.id);
      }

      const existingMarker = markersRef.current.get(n.id);
      if (!existingMarker) {
        const marker = L.circleMarker([n.lat, n.lng], {
          radius: inside ? 7 : 5,
          color: inside ? '#f8fafc' : '#0f172a',
          weight: 1.5,
          fillColor: VEHICLE_COLORS[n.vehicleType],
          fillOpacity: inside ? 0.95 : 0.45,
        })
          .bindPopup(popupHtml)
          .addTo(group);
        markersRef.current.set(n.id, marker);
      } else {
        existingMarker.setLatLng([n.lat, n.lng]);
        existingMarker.setStyle({
          radius: inside ? 7 : 5,
          color: inside ? '#f8fafc' : '#0f172a',
          fillColor: VEHICLE_COLORS[n.vehicleType],
          fillOpacity: inside ? 0.95 : 0.45,
        });
        existingMarker.setPopupContent(popupHtml);
      }
    });
    for (const [id, marker] of markersRef.current.entries()) {
      if (!activeNodeIds.has(id)) {
        group.removeLayer(marker);
        markersRef.current.delete(id);
      }
    }
    for (const [id, ring] of emergencyRingsRef.current.entries()) {
      if (!activeNodeIds.has(id)) {
        group.removeLayer(ring);
        emergencyRingsRef.current.delete(id);
      }
    }
  }, [centerLat, centerLng, radiusMeters, nodes, insideIds, trails, signals]);

  return (
    <div
      ref={containerRef}
      style={{
        width: '100%',
        height: 400,
        borderRadius: 10,
        overflow: 'hidden',
        border: '1px solid #1e293b',
      }}
    />
  );
};
