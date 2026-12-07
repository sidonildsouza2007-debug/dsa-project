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

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [centerLat, centerLng],
      zoom: 15,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; OpenStreetMap &copy; CARTO',
      maxZoom: 19,
    }).addTo(map);

    layerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    mapRef.current?.panTo([centerLat, centerLng], { animate: true });
  }, [centerLat, centerLng]);

  useEffect(() => {
    const group = layerGroupRef.current;
    if (!group) return;
    group.clearLayers();

    // Zone radius circle
    L.circle([centerLat, centerLng], {
      radius: radiusMeters,
      color: '#38bdf8',
      weight: 2,
      dashArray: '6 4',
      fillColor: '#38bdf8',
      fillOpacity: 0.06,
    }).addTo(group);

    // Trails from RingBuffer
    nodes.forEach((n) => {
      const pts = trails[n.id] ?? [];
      if (pts.length >= 2) {
        L.polyline(
          pts.map((p) => [p.lat, p.lng] as [number, number]),
          {
            color: VEHICLE_COLORS[n.vehicleType],
            weight: 2.5,
            opacity: 0.55,
          }
        ).addTo(group);
      }
    });

    // Signal markers
    signals.forEach((sig) => {
      L.circleMarker([sig.lat, sig.lng], {
        radius: 8,
        color: '#0f172a',
        weight: 2,
        fillColor: PHASE_COLORS[sig.phase],
        fillOpacity: 0.95,
      })
        .bindPopup(`<strong>${sig.id}</strong><br/>Phase: ${sig.phase}<br/>${sig.message}`)
        .addTo(group);
    });

    // Vehicle markers
    nodes.forEach((n) => {
      const inside = insideIds.has(n.id);
      if (n.emergencyActive) {
        L.circleMarker([n.lat, n.lng], {
          radius: 13,
          color: '#f43f5e',
          weight: 2,
          dashArray: '3 2',
          fillOpacity: 0,
        }).addTo(group);
      }

      L.circleMarker([n.lat, n.lng], {
        radius: inside ? 7 : 5,
        color: inside ? '#f8fafc' : '#0f172a',
        weight: 1.5,
        fillColor: VEHICLE_COLORS[n.vehicleType],
        fillOpacity: inside ? 0.95 : 0.45,
      })
        .bindPopup(
          `<strong>${n.id}</strong> (${n.vehicleType})<br/>Speed: ${n.speed} km/h<br/>Heading: ${n.heading}°`
        )
        .addTo(group);
    });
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
