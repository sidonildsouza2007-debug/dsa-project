import { WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT || 8080);
const wss = new WebSocketServer({ port: PORT, host: '0.0.0.0' });

wss.on('connection', (ws) => {
  ws.on('message', (data) => {
    const msg = data.toString();
    // Broadcast to all other connected clients
    for (const client of wss.clients) {
      if (client !== ws && client.readyState === 1) {
        client.send(msg);
      }
    }
  });
});

console.log(`WebSocket relay listening on ws://0.0.0.0:${PORT}`);
