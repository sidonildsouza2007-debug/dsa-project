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

const isValidLatLng = (lat: number, lng: number): boolean =>
  Number.isFinite(lat) && Number.isFinite(lng);

export const LeafletMobileMap: React.FC<LeafletMobileMapProps> = ({
  selfNode,
  allNodes,
  nearbyIds,
  radiusMeters,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const userDraggedRef = useRef<boolean>(false);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const initLat = isValidLatLng(selfNode.lat, selfNode.lng) ? selfNode.lat : 0;
    const initLng = isValidLatLng(selfNode.lat, selfNode.lng) ? selfNode.lng : 0;
    const map = L.map(containerRef.current, {
      center: [initLat, initLng],
      zoom: 15,
      zoomControl: false,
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
    };
  }, []);

  useEffect(() => {
    if (!userDraggedRef.current && isValidLatLng(selfNode.lat, selfNode.lng)) {
      mapRef.current?.panTo([selfNode.lat, selfNode.lng], { animate: true });
    }
  }, [selfNode.lat, selfNode.lng]);

  const radiusCircleRef = useRef<L.Circle | null>(null);
  const markersRef = useRef<Map<string, L.CircleMarker>>(new Map());
  const emergencyRingsRef = useRef<Map<string, L.CircleMarker>>(new Map());

  const escapeHtml = (str: string) =>
    str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  useEffect(() => {
    const group = layerGroupRef.current;
    if (!group) return;

    if (isValidLatLng(selfNode.lat, selfNode.lng)) {
      if (!radiusCircleRef.current) {
        radiusCircleRef.current = L.circle([selfNode.lat, selfNode.lng], {
          radius: radiusMeters,
          color: '#22d3ee',
          weight: 1.5,
          fillColor: '#22d3ee',
          fillOpacity: 0.06,
        }).addTo(group);
      } else {
        radiusCircleRef.current.setLatLng([selfNode.lat, selfNode.lng]);
        radiusCircleRef.current.setRadius(radiusMeters);
      }
    }

    const activeIds = new Set<string>();
    allNodes.forEach((n) => {
      if (!isValidLatLng(n.lat, n.lng)) return;
      activeIds.add(n.id);
      const isSelf = n.id === selfNode.id;
      const inside = nearbyIds.has(n.id);
      const popupHtml = `<strong>${escapeHtml(n.id)}</strong> (${escapeHtml(n.vehicleType)})<br/>${Math.round(n.speed)} km/h`;

      const existingRing = emergencyRingsRef.current.get(n.id);
      if (n.emergencyActive) {
        if (!existingRing) {
          const ring = L.circleMarker([n.lat, n.lng], {
            radius: 12,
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
          radius: isSelf ? 8 : inside ? 6 : 4,
          color: isSelf ? '#22d3ee' : '#0b101b',
          weight: 2,
          fillColor: VEHICLE_COLORS[n.vehicleType],
          fillOpacity: isSelf || inside ? 0.95 : 0.45,
        })
          .bindPopup(popupHtml)
          .addTo(group);
        markersRef.current.set(n.id, marker);
      } else {
        existingMarker.setLatLng([n.lat, n.lng]);
        existingMarker.setStyle({
          radius: isSelf ? 8 : inside ? 6 : 4,
          color: isSelf ? '#22d3ee' : '#0b101b',
          fillColor: VEHICLE_COLORS[n.vehicleType],
          fillOpacity: isSelf || inside ? 0.95 : 0.45,
        });
        existingMarker.setPopupContent(popupHtml);
      }
    });

    for (const [id, marker] of markersRef.current.entries()) {
      if (!activeIds.has(id)) {
        group.removeLayer(marker);
        markersRef.current.delete(id);
      }
    }
    for (const [id, ring] of emergencyRingsRef.current.entries()) {
      if (!activeIds.has(id)) {
        group.removeLayer(ring);
        emergencyRingsRef.current.delete(id);
      }
    }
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
