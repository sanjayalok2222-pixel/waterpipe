import type { Server } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';

let wss: WebSocketServer | null = null;

export interface WsMessage {
  type: 'snapshot' | 'telemetry' | 'serial_status' | 'alert' | 'hourly_update' | 'settings_updated';
  payload: unknown;
  timestamp: string;
}

export function initWebSocket(server: Server, getInitialSnapshot: () => unknown): WebSocketServer {
  wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (socket) => {
    const initial: WsMessage = {
      type: 'snapshot',
      payload: getInitialSnapshot(),
      timestamp: new Date().toISOString(),
    };
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(initial));
    }

    socket.on('error', (err) => {
      console.error('[WS] Client socket error:', err.message);
    });
  });

  // Heartbeat every 30s to clean stale connections
  const interval = setInterval(() => {
    if (!wss) return;
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.ping();
      }
    }
  }, 30_000);
  interval.unref();

  return wss;
}

export function broadcast(type: WsMessage['type'], payload: unknown): void {
  if (!wss || wss.clients.size === 0) return;
  const serialized = JSON.stringify({
    type,
    payload,
    timestamp: new Date().toISOString(),
  } satisfies WsMessage);

  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(serialized);
    }
  }
}

export function closeWebSocket(): void {
  if (wss) {
    wss.close();
    wss = null;
  }
}
