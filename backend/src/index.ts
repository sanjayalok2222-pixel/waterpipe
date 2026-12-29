import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { attachUserIfPresent } from './auth.js';
import { envConfig } from './config.js';
import { closeDb, getDb } from './db.js';
import adminRoutes from './routes/admin.js';
import alertRoutes from './routes/alerts.js';
import authRoutes from './routes/auth.js';
import historyRoutes from './routes/history.js';
import telemetryRoutes from './routes/telemetry.js';
import { serialBridge } from './serialBridge.js';
import { telemetryManager } from './telemetry.js';
import { closeWebSocket, initWebSocket } from './ws.js';

// Initialize SQLite database (WAL mode, migrations, seed defaults)
getDb();

const app = express();

app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
  })
);
app.use(
  cors({
    origin: envConfig.corsOrigin === '*' ? true : [envConfig.corsOrigin, 'http://localhost:5173', 'http://127.0.0.1:5173'],
    credentials: true,
  })
);
app.use(express.json({ limit: '256kb' }));
app.use(cookieParser());
app.use(attachUserIfPresent);

// REST API routes
app.use('/api/auth', authRoutes);
app.use('/api', telemetryRoutes);
app.use('/api/history', historyRoutes);
app.use('/api', alertRoutes);
app.use('/api/admin', adminRoutes);

// Serve built frontend statically in production mode
const frontendDist = path.join(envConfig.projectRoot, 'frontend', 'dist');
if (fs.existsSync(frontendDist)) {
  app.use(express.static(frontendDist));
  app.get(/^(?!\/api|\/ws).*/, (_req, res) => {
    res.sendFile(path.join(frontendDist, 'index.html'));
  });
}

// 404 handler for unknown API routes
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found' });
});

// Central error handler
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[Server] Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

const server = http.createServer(app);

initWebSocket(server, () => ({
  telemetry: telemetryManager.getLiveState(),
  serial: serialBridge.getStatus(),
}));

server.listen(envConfig.port, envConfig.host, () => {
  console.log('==============================================================');
  console.log(' Smart Water Flow Monitoring & Management System — Backend');
  console.log(` HTTP + WebSocket : http://localhost:${envConfig.port}`);
  console.log(` SQLite Database  : ${envConfig.databasePath}`);
  console.log(` ESP32 AutoConnect: ${envConfig.serialAutoConnect ? 'ON' : 'OFF'} (Baud ${envConfig.serialBaudRate})`);
  if (envConfig.usingDefaultJwtSecret) {
    console.warn(' [WARN] Using default JWT_SECRET. Set a random JWT_SECRET in .env for production.');
  }
  if (envConfig.usingDefaultAdminPassword) {
    console.warn(` [WARN] Default admin bootstrap credentials active (${envConfig.adminUsername} / see README). Change password after login.`);
  }
  console.log('==============================================================');
  serialBridge.start();
});

async function shutdown(signal: string): Promise<void> {
  console.log(`\n[Server] Received ${signal}. Closing cleanly...`);
  await serialBridge.stop();
  closeWebSocket();
  server.close(() => {
    closeDb();
    process.exit(0);
  });
  setTimeout(() => {
    closeDb();
    process.exit(1);
  }, 5000).unref();
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
