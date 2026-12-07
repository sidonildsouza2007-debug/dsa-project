import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { CarNode } from '../../../shared-dsa/dsa';

interface LeafletMobileMapProps {
  selfNode: CarNode;
  allNodes: CarNode[];
  nearbyIds: Set<string>;
  radiusMeters: number;
}

const VEHICLE_COLORS: Record<CarNode['vehicleType'], string> = {
  standard: '#38bdf8',
  ambulance: '#f43f5e',
  fire: '#fb923c',
  police: '#818cf8',
};

export const LeafletMobileMap: React.FC<LeafletMobileMapProps> = ({
  selfNode,
  allNodes,
  nearbyIds,
  radiusMeters,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [selfNode.lat, selfNode.lng],
      zoom: 15,
      zoomControl: false,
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
    mapRef.current?.panTo([selfNode.lat, selfNode.lng], { animate: true });
  }, [selfNode.lat, selfNode.lng]);

  useEffect(() => {
    const group = layerGroupRef.current;
    if (!group) return;
    group.clearLayers();

    L.circle([selfNode.lat, selfNode.lng], {
      radius: radiusMeters,
      color: '#22d3ee',
      weight: 1.5,
      fillColor: '#22d3ee',
      fillOpacity: 0.06,
    }).addTo(group);

    allNodes.forEach((n) => {
      const isSelf = n.id === selfNode.id;
      const inside = nearbyIds.has(n.id);
      if (n.emergencyActive) {
        L.circleMarker([n.lat, n.lng], {
          radius: 12,
          color: '#f43f5e',
          weight: 2,
          dashArray: '3 2',
          fillOpacity: 0,
        }).addTo(group);
      }

      L.circleMarker([n.lat, n.lng], {
        radius: isSelf ? 8 : inside ? 6 : 4,
        color: isSelf ? '#22d3ee' : '#0b101b',
        weight: 2,
        fillColor: VEHICLE_COLORS[n.vehicleType],
        fillOpacity: isSelf || inside ? 0.95 : 0.45,
      })
        .bindPopup(`<strong>${n.id}</strong> (${n.vehicleType})<br/>${n.speed} km/h`)
        .addTo(group);
    });
  }, [selfNode, allNodes, nearbyIds, radiusMeters]);

  return (
    <div
      ref={containerRef}
      style={{
        width: '100%',
        height: 290,
        borderRadius: 12,
        overflow: 'hidden',
        border: '1px solid rgba(255,255,255,0.1)',
      }}
    />
  );
};
