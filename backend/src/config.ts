import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..', '..');

dotenv.config({ path: path.join(projectRoot, '.env') });

function toNumber(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function toBool(value: string | undefined, fallback: boolean): boolean {
  if (!value) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase());
}

const rawDbPath = process.env.DATABASE_PATH?.trim() || './data/waterpipe.db';
const resolvedDbPath = path.isAbsolute(rawDbPath)
  ? rawDbPath
  : path.resolve(projectRoot, rawDbPath);

const defaultSecret = crypto
  .createHash('sha256')
  .update(`waterpipe-fallback-secret:${projectRoot}:${process.env.COMPUTERNAME ?? 'local'}`)
  .digest('hex');

export const envConfig = {
  projectRoot,
  port: toNumber(process.env.PORT, 4000),
  host: process.env.HOST?.trim() || '0.0.0.0',
  nodeEnv: process.env.NODE_ENV?.trim() || 'development',
  corsOrigin: process.env.CORS_ORIGIN?.trim() || 'http://localhost:5173',
  databasePath: resolvedDbPath,
  jwtSecret: process.env.JWT_SECRET?.trim() || defaultSecret,
  usingDefaultJwtSecret: !process.env.JWT_SECRET?.trim(),
  sessionHours: toNumber(process.env.SESSION_HOURS, 24),
  adminUsername: process.env.ADMIN_USERNAME?.trim() || 'admin',
  adminPassword: process.env.ADMIN_PASSWORD?.trim() || 'WaterAdmin@2026',
  usingDefaultAdminPassword: !process.env.ADMIN_PASSWORD?.trim(),
  serialPort: process.env.SERIAL_PORT?.trim() || '',
  serialBaudRate: toNumber(process.env.SERIAL_BAUD_RATE, 115200),
  serialAutoConnect: toBool(process.env.SERIAL_AUTO_CONNECT, true),
  motor1MaxFlowLpm: toNumber(process.env.MOTOR1_MAX_FLOW_LPM, 150),
  motor2MaxFlowLpm: toNumber(process.env.MOTOR2_MAX_FLOW_LPM, 150),
  motor2WarningLpm: toNumber(process.env.MOTOR2_WARNING_LPM, 60),
  motor2CriticalLpm: toNumber(process.env.MOTOR2_CRITICAL_LPM, 20),
  motor2HysteresisLpm: toNumber(process.env.MOTOR2_HYSTERESIS_LPM, 3),
  flowLevelSteps: Math.max(10, Math.round(toNumber(process.env.FLOW_LEVEL_STEPS, 30))),
  motor2LevelOffset: Math.max(0, Math.round(toNumber(process.env.MOTOR2_LEVEL_OFFSET, 5))),
  fast2smsApiKey: process.env.FAST2SMS_API_KEY?.trim() || '',
  adminMobileNumber: process.env.ADMIN_MOBILE_NUMBER?.trim() || '',
  smsAlertsEnabled: toBool(process.env.SMS_ALERTS_ENABLED, false),
  smsCooldownMinutes: Math.max(1, toNumber(process.env.SMS_COOLDOWN_MINUTES, 10)),
};
