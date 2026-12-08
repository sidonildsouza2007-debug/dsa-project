import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8080);
const MAX_PAYLOAD = 64 * 1024;
const RATE_LIMIT_WINDOW_MS = 1000;
const RATE_LIMIT_MAX_MSGS = 60;

const certPath = process.env.TLS_CERT || path.join(__dirname, 'cert.pem');
const keyPath = process.env.TLS_KEY || path.join(__dirname, 'key.pem');
const useTls = fs.existsSync(certPath) && fs.existsSync(keyPath);

let httpsServer = null;
let wss;
if (useTls) {
  httpsServer = https.createServer({
    cert: fs.readFileSync(certPath),
    key: fs.readFileSync(keyPath),
  });
  wss = new WebSocketServer({ server: httpsServer, maxPayload: MAX_PAYLOAD });
} else {
  wss = new WebSocketServer({ port: PORT, host: '0.0.0.0', maxPayload: MAX_PAYLOAD });
}

wss.on('error', (err) => {
  console.error('WebSocketServer error:', err.message);
});

const heartbeatInterval = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, 30000);

wss.on('close', () => {
  clearInterval(heartbeatInterval);
});

const VIRTUAL_ADAPTER_RE = /vEthernet|WSL|Hyper-V|Docker|VirtualBox|VMware|utun|tun|tap|Tailscale|ZeroTier|Loopback/i;
const PREFERRED_ADAPTER_RE = /Wi-Fi|WLAN|Ethernet|eth0|en0/i;

function isPrivateLanIp(ip) {
  if (ip.startsWith('192.168.') || ip.startsWith('10.')) return true;
  const parts = ip.split('.').map(Number);
  return parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31;
}

function getLanIps() {
  const nets = os.networkInterfaces();
  const candidates = [];
  for (const name of Object.keys(nets)) {
    if (VIRTUAL_ADAPTER_RE.test(name)) continue;
    for (const net of nets[name] ?? []) {
      if (net.family === 'IPv4' && !net.internal && !net.address.startsWith('169.254.')) {
        const score =
          (PREFERRED_ADAPTER_RE.test(name) ? 2 : 0) +
          (isPrivateLanIp(net.address) ? 1 : 0);
        candidates.push({ name, address: net.address, score });
      }
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  return candidates;
}

const IP_RATE_LIMIT_MAX_MSGS = 120;
const ipRateMap = new Map();

wss.on('connection', (ws, req) => {
  ws.isAlive = true;
  let msgCount = 0;
  let windowStart = Date.now();
  const clientIp = req.socket?.remoteAddress || 'unknown';

  ws.on('pong', () => {
    ws.isAlive = true;
  });

  ws.on('error', (err) => {
    console.error('Client socket error:', err.message);
  });

  ws.on('message', (data) => {
    const now = Date.now();
    if (now - windowStart > RATE_LIMIT_WINDOW_MS) {
      windowStart = now;
      msgCount = 0;
    }
    msgCount++;
    if (msgCount > RATE_LIMIT_MAX_MSGS) {
      return;
    }

    const ipEntry = ipRateMap.get(clientIp);
    if (!ipEntry || now - ipEntry.windowStart > RATE_LIMIT_WINDOW_MS) {
      ipRateMap.set(clientIp, { windowStart: now, count: 1 });
    } else {
      ipEntry.count++;
      if (ipEntry.count > IP_RATE_LIMIT_MAX_MSGS) {
        return;
      }
    }

    const msg = data.toString();
    try {
      const parsed = JSON.parse(msg);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
      if (typeof parsed.type !== 'string' || !parsed.type) return;
      if (parsed.lat !== undefined && (!Number.isFinite(parsed.lat) || parsed.lat < -90 || parsed.lat > 90)) return;
      if (parsed.lng !== undefined && (!Number.isFinite(parsed.lng) || parsed.lng < -180 || parsed.lng > 180)) return;
    } catch {
      return;
    }

    for (const client of wss.clients) {
      if (client !== ws && client.readyState === 1) {
        client.send(msg);
      }
    }
  });
});

const protocol = useTls ? 'wss' : 'ws';
const candidates = getLanIps();
const primaryIp = candidates[0]?.address || 'localhost';

const logStartup = () => {
  console.log(`WebSocket relay listening (${useTls ? 'TLS / wss://' : 'plain ws://'}):`);
  console.log(`  Local:   ${protocol}://localhost:${PORT}`);
  console.log(`  Network: ${protocol}://${primaryIp}:${PORT}`);
  if (candidates.length > 1) {
    console.log('  Other detected LAN interfaces:');
    for (const c of candidates.slice(1)) {
      console.log(`    - ${c.name}: ${protocol}://${c.address}:${PORT}`);
    }
  }
};

if (httpsServer) {
  httpsServer.listen(PORT, '0.0.0.0', logStartup);
} else {
  logStartup();
}
