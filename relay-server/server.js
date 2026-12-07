import os from 'node:os';
import { WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT || 8080);
const wss = new WebSocketServer({ port: PORT, host: '0.0.0.0' });

function getLanIp() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] ?? []) {
      if (net.family === 'IPv4' && !net.internal) {
        return net.address;
      }
    }
  }
  return 'localhost';
}

wss.on('connection', (ws) => {
  ws.on('message', (data) => {
    const msg = data.toString();
    for (const client of wss.clients) {
      if (client !== ws && client.readyState === 1) {
        client.send(msg);
      }
    }
  });
});

const lanIp = getLanIp();
console.log(`WebSocket relay listening on:`);
console.log(`  Local:   ws://localhost:${PORT}`);
console.log(`  Network: ws://${lanIp}:${PORT}`);
