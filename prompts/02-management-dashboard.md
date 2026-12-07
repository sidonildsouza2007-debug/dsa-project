Build a modern web management dashboard (React / Next.js or Vite + Tailwind) to monitor and control the radius-based car tracking and emergency vehicle priority system.

Core Features & DSA Requirements:
1. Live Fleet & Radius Map: Display all active mobile car nodes on an interactive map or coordinate canvas, with selectable center points/zones and radius rings. Use a spatial index (Quadtree or grid bucket visualizer) to highlight nodes inside vs. outside the active radius and display query counts.
2. Node Network & Trail History: Visualize node-to-node communication links as a graph (adjacency list/matrix inspector) and store each car's recent positions in a fixed-size Ring Buffer (sliding window) to draw smooth trails and detect sudden stops or speed spikes.
3. Emergency Priority Queue & Corridor Control: Maintain a live Priority Queue (Min/Max Heap) of active emergency vehicles ranked by priority tier, proximity to intersections/signals, and estimated arrival time. Allow operators to trigger test emergencies, adjust priority weights, or override signal states.
4. Signal & Sign Fleet Status: List connected laptop sign/signal displays, show their current signal phase or sign message, and log priority preemption events (when an emergency vehicle preempts a normal cycle and when normal timing resumes).

Provide a clean layout with a main map/network canvas, side panels for the Priority Queue and Node Table, and a DSA/event log console.