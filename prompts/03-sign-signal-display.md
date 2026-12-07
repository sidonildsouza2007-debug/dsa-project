Build a full-screen web application designed to run on a laptop and act as either a Smart Traffic Signal or a Dynamic Road Sign for emergency vehicle priority.

Core Features & DSA Requirements:
1. Mode Switcher ("Traffic Signal" vs. "Road Sign"): Allow switching the laptop screen cleanly between: 
◦ Traffic Signal Mode: Realistic multi-direction or single-approach signal lights (Red, Yellow, Green, plus an "Emergency Priority Green / Hold" state) with countdown timers and phase queue indicators.
◦ Road Sign Mode: High-contrast electronic road sign displaying warnings/instructions (e.g., "EMERGENCY VEHICLE APPROACHING - CLEAR LANE", "MERGE RIGHT", "SPEED LIMIT", or custom alerts) with directional arrows.
2. Priority Queue Preemption Logic (DSA): Implement a Priority Queue (heap) for incoming emergency vehicles approaching this signal/sign's location or zone. Higher-priority or closer vehicles preempt standard signal timers; when the queue empties or the vehicle passes, smoothly transition back to normal signal/sign operation using a state machine (Normal -> Preempting -> Emergency Active -> Recovery).
3. Simulation & Live Sync: Connect via WebSocket/BroadcastChannel to receive live emergency vehicle telemetry (vehicle ID, type, distance, ETA, direction) AND include a built-in "Manual Test / Simulator" panel (hidden or collapsible for presentation mode) to test multiple overlapping emergencies and watch heap ordering and state transitions in real time.

Optimize typography and contrast so the laptop screen is legible from across a room or table during demos.