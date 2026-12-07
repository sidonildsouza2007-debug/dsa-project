Build a mobile web/cross-platform application (React Native / Expo or PWA with geolocation) where each phone acts as a "Car Node" inside a configurable tracking radius.

Core Features & DSA Requirements:
1. Node Identity & Telemetry: Assign each phone a unique Node ID, vehicle type ("standard", "ambulance", "fire", "police"), live GPS coordinates, speed, heading, and a heartbeat timestamp.
2. Radius & Spatial Indexing (DSA): Implement a Quadtree (or spatial grid + Haversine distance filter) on the client/sync layer to compute and highlight all cars within a user-selected radius (e.g., 200m, 500m, 1km, 2km). Show time/operation metrics (e.g., candidate nodes checked vs. total nodes).
3. Node-to-Node Communication: Support real-time node updates via a WebSocket/room relay AND simulate/use local peer messaging (BroadcastChannel / WebRTC / LAN relay fallback) so nearby nodes share position beacons, neighbor lists (graph adjacency view), and emergency alerts. Include a Hash Map + TTL cleanup that marks nodes offline if no heartbeat arrives within N seconds.
4. Emergency Mode: Add a toggle for "Emergency Dispatch Active" that broadcasts high-priority position + ETA packets to nearby car nodes, the management dashboard, and nearby signal/sign nodes, with a clear visual/audio alert on receiving nodes.

Include a clean mobile UI with a live map/radar view, radius slider, nearby-node list (showing distance and relay hops), and a "DSA Inspector" drawer showing live Quadtree bounds, neighbor graph links, and packet logs.