# Map Component Issues (`DSA Project`)

This document lists the problems identified in the map components:
- `management-dashboard/src/components/LeafletFleetMap.tsx`
- `mobile-node-app/src/components/LeafletMobileMap.tsx`
- `management-dashboard/src/components/FleetMapCanvas.tsx`

---

## 1. `LeafletFleetMap.tsx` — Layer Thrashing & Popup State Loss (High)
- **Location:** `management-dashboard/src/components/LeafletFleetMap.tsx` (lines 71–139)
- **Problem:** The `useEffect` calls `group.clearLayers()` on every update to `centerLat`, `centerLng`, `radiusMeters`, `nodes`, `insideIds`, `trails`, or `signals`, destroying and recreating all Leaflet layers (zone circle, polylines, signal markers, vehicle markers, and emergency rings) on every telemetry tick.
- **Impact:**
  - Causes unnecessary DOM/canvas churn and degraded performance as vehicle/trail counts grow.
  - Closes any currently open marker popup on every telemetry update.
- **Suggested Fix:** Reuse and diff existing Leaflet layer instances via `useRef` maps (similar to `LeafletMobileMap.tsx`) and update them in place with `setLatLng`, `setStyle`, and `setPopupContent`.

## 2. `LeafletFleetMap.tsx` — Unescaped HTML in `bindPopup` (XSS Risk) (High)
- **Location:** `management-dashboard/src/components/LeafletFleetMap.tsx` (lines 110, 134–136)
- **Problem:** `sig.id`, `sig.phase`, `sig.message`, `n.id`, `n.vehicleType`, `n.speed`, and `n.heading` are interpolated directly into HTML strings passed to `.bindPopup(...)` without escaping.
- **Impact:** Malicious or malformed vehicle IDs or signal messages can inject arbitrary HTML/JS into the dashboard.
- **Suggested Fix:** Escape interpolated values with an `escapeHtml` helper (as done in `LeafletMobileMap.tsx`).

## 3. `LeafletFleetMap.tsx` & `LeafletMobileMap.tsx` — Unvalidated Coordinates (`NaN` / `Infinity`) (Medium)
- **Location:**
  - `management-dashboard/src/components/LeafletFleetMap.tsx` (lines 47, 68, 77, 91, 103, 118, 127)
  - `mobile-node-app/src/components/LeafletMobileMap.tsx` (lines 33, 54, 74, 82, 96, 105, 114, 125)
- **Problem:** `lat` and `lng` values are passed directly to Leaflet (`L.map`, `panTo`, `L.circle`, `L.polyline`, `L.circleMarker`) without checking `Number.isFinite(lat) && Number.isFinite(lng)`.
- **Impact:** A single `NaN` or `undefined` coordinate in telemetry throws `Invalid LatLng object` in Leaflet and can crash the map render.
- **Suggested Fix:** Filter or guard all coordinates with `Number.isFinite` before passing them to Leaflet.

## 4. `LeafletFleetMap.tsx` & `LeafletMobileMap.tsx` — Auto-Panning Fights User Interaction (Low)
- **Location:**
  - `management-dashboard/src/components/LeafletFleetMap.tsx` (lines 67–69)
  - `mobile-node-app/src/components/LeafletMobileMap.tsx` (lines 53–55)
- **Problem:** `mapRef.current?.panTo(...)` runs unconditionally whenever `centerLat`/`centerLng` or `selfNode.lat`/`selfNode.lng` changes, overriding manual user panning.
- **Suggested Fix:** Add a "Follow / Auto-center" toggle or pause auto-panning when the user drags the map (`dragstart`).

## 5. `LeafletFleetMap.tsx` & `LeafletMobileMap.tsx` — Missing `invalidateSize()` on Resize (Low)
- **Location:**
  - `management-dashboard/src/components/LeafletFleetMap.tsx` (lines 44–65)
  - `mobile-node-app/src/components/LeafletMobileMap.tsx` (lines 30–51)
- **Problem:** Neither component calls `map.invalidateSize()` when the container resizes or becomes visible (e.g., tab/view switches).
- **Impact:** Tiles can render partially or appear blank until the browser window is resized.
- **Suggested Fix:** Attach a `ResizeObserver` to `containerRef.current` that calls `map.invalidateSize()`.

## 6. `App.tsx` — Tracking Node Trail Capacity Too Small (Updated)
- **Location:** `management-dashboard/src/App.tsx` (line 209)
- **Problem:** `trailsRef.current[node.id]` was initialized with `new RingBuffer<TrailPoint>(14)`, which only retains the last 14 telemetry points per tracked node and truncates vehicle paths quickly on the map.
- **Change Applied:** Increased the `RingBuffer<TrailPoint>` capacity from `14` to `32` points per tracked node.
