import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { envConfig } from './config.js';

export interface SystemSettings {
  id: number;
  motor1_max_flow_lpm: number;
  motor2_max_flow_lpm: number;
  motor2_warning_lpm: number;
  motor2_critical_lpm: number;
  motor2_hysteresis_lpm: number;
  flow_level_steps: number;
  motor2_level_offset: number;
  serial_port: string;
  serial_baud_rate: number;
  serial_auto_connect: number;
  sms_alerts_enabled: number;
  sms_recipient_mobile: string;
  fast2sms_api_key: string;
  sms_cooldown_minutes: number;
  updated_at: string;
}

export interface UserRecord {
  id: number;
  username: string;
  password_hash: string;
  role: string;
  full_name: string;
  mobile_number: string;
  must_change_password: number;
  created_at: string;
  updated_at: string;
}

let dbInstance: DatabaseSync | null = null;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, keyBuf.length);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;

  const dir = path.dirname(envConfig.databasePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(envConfig.databasePath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec('PRAGMA busy_timeout = 5000;');

  migrate(db);
  seedDefaults(db);

  dbInstance = db;
  return db;
}

function migrate(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'admin',
      full_name TEXT NOT NULL DEFAULT 'System Administrator',
      mobile_number TEXT NOT NULL DEFAULT '',
      must_change_password INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      motor1_max_flow_lpm REAL NOT NULL DEFAULT 150,
      motor2_max_flow_lpm REAL NOT NULL DEFAULT 150,
      motor2_warning_lpm REAL NOT NULL DEFAULT 60,
      motor2_critical_lpm REAL NOT NULL DEFAULT 20,
      motor2_hysteresis_lpm REAL NOT NULL DEFAULT 3,
      flow_level_steps INTEGER NOT NULL DEFAULT 30,
      motor2_level_offset INTEGER NOT NULL DEFAULT 5,
      serial_port TEXT NOT NULL DEFAULT '',
      serial_baud_rate INTEGER NOT NULL DEFAULT 115200,
      serial_auto_connect INTEGER NOT NULL DEFAULT 1,
      sms_alerts_enabled INTEGER NOT NULL DEFAULT 0,
      sms_recipient_mobile TEXT NOT NULL DEFAULT '',
      fast2sms_api_key TEXT NOT NULL DEFAULT '',
      sms_cooldown_minutes INTEGER NOT NULL DEFAULT 10,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS telemetry_samples (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      device_id TEXT NOT NULL,
      m1_flow_lpm REAL NOT NULL,
      m2_flow_lpm REAL NOT NULL,
      total_flow_lpm REAL NOT NULL,
      m1_total_litres REAL NOT NULL,
      m2_total_litres REAL NOT NULL,
      m1_level INTEGER NOT NULL,
      m2_level INTEGER NOT NULL,
      system_status TEXT NOT NULL,
      buzzer_active INTEGER NOT NULL DEFAULT 0,
      raw_json TEXT,
      recorded_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_telemetry_recorded_at
      ON telemetry_samples(recorded_at DESC);

    CREATE TABLE IF NOT EXISTS hourly_consumption (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hour_bucket TEXT NOT NULL UNIQUE,
      date_str TEXT NOT NULL,
      hour_num INTEGER NOT NULL,
      m1_litres REAL NOT NULL DEFAULT 0,
      m2_litres REAL NOT NULL DEFAULT 0,
      total_litres REAL NOT NULL DEFAULT 0,
      m1_avg_flow REAL NOT NULL DEFAULT 0,
      m2_avg_flow REAL NOT NULL DEFAULT 0,
      m1_min_flow REAL NOT NULL DEFAULT 0,
      m2_min_flow REAL NOT NULL DEFAULT 0,
      m1_max_flow REAL NOT NULL DEFAULT 0,
      m2_max_flow REAL NOT NULL DEFAULT 0,
      m1_flow_sum REAL NOT NULL DEFAULT 0,
      m2_flow_sum REAL NOT NULL DEFAULT 0,
      sample_count INTEGER NOT NULL DEFAULT 0,
      alarm_count INTEGER NOT NULL DEFAULT 0,
      recorded_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_hourly_date_str
      ON hourly_consumption(date_str DESC, hour_num DESC);

    CREATE TABLE IF NOT EXISTS alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      motor TEXT NOT NULL,
      severity TEXT NOT NULL,
      event_type TEXT NOT NULL,
      flow_rate_lpm REAL NOT NULL,
      threshold_lpm REAL NOT NULL,
      message TEXT NOT NULL,
      buzzer_triggered INTEGER NOT NULL DEFAULT 0,
      sms_status TEXT NOT NULL DEFAULT 'skipped',
      acknowledged INTEGER NOT NULL DEFAULT 0,
      acknowledged_by TEXT,
      acknowledged_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_alerts_created_at
      ON alerts(created_at DESC);

    CREATE TABLE IF NOT EXISTS sms_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      alert_id INTEGER,
      recipient TEXT NOT NULL,
      message TEXT NOT NULL,
      provider TEXT NOT NULL DEFAULT 'fast2sms',
      status TEXT NOT NULL,
      http_status INTEGER,
      provider_response TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (alert_id) REFERENCES alerts(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sms_logs_created_at
      ON sms_logs(created_at DESC);

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor TEXT NOT NULL,
      action TEXT NOT NULL,
      details TEXT,
      ip_address TEXT,
      created_at TEXT NOT NULL
    );
  `);
}

function seedDefaults(db: DatabaseSync): void {
  const now = new Date().toISOString();

  const existingSettings = db.prepare('SELECT id FROM system_settings WHERE id = 1').get();
  if (!existingSettings) {
    db.prepare(`
      INSERT INTO system_settings (
        id, motor1_max_flow_lpm, motor2_max_flow_lpm,
        motor2_warning_lpm, motor2_critical_lpm, motor2_hysteresis_lpm,
        flow_level_steps, motor2_level_offset,
        serial_port, serial_baud_rate, serial_auto_connect,
        sms_alerts_enabled, sms_recipient_mobile, fast2sms_api_key, sms_cooldown_minutes,
        updated_at
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      envConfig.motor1MaxFlowLpm,
      envConfig.motor2MaxFlowLpm,
      envConfig.motor2WarningLpm,
      envConfig.motor2CriticalLpm,
      envConfig.motor2HysteresisLpm,
      envConfig.flowLevelSteps,
      envConfig.motor2LevelOffset,
      envConfig.serialPort,
      envConfig.serialBaudRate,
      envConfig.serialAutoConnect ? 1 : 0,
      envConfig.smsAlertsEnabled ? 1 : 0,
      envConfig.adminMobileNumber,
      envConfig.fast2smsApiKey,
      envConfig.smsCooldownMinutes,
      now
    );
  }

  const userCountRow = db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number };
  if (Number(userCountRow.cnt) === 0) {
    db.prepare(`
      INSERT INTO users (
        username, password_hash, role, full_name, mobile_number, must_change_password, created_at, updated_at
      ) VALUES (?, ?, 'admin', 'System Administrator', ?, ?, ?, ?)
    `).run(
      envConfig.adminUsername,
      hashPassword(envConfig.adminPassword),
      envConfig.adminMobileNumber,
      envConfig.usingDefaultAdminPassword ? 1 : 0,
      now,
      now
    );
  }
}

export function getSettings(): SystemSettings {
  const db = getDb();
  const row = db.prepare('SELECT * FROM system_settings WHERE id = 1').get();
  return row as unknown as SystemSettings;
}

export function logAudit(actor: string, action: string, details?: string, ip?: string): void {
  try {
    getDb()
      .prepare('INSERT INTO audit_logs (actor, action, details, ip_address, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(actor, action, details ?? null, ip ?? null, new Date().toISOString());
  } catch (err) {
    console.error('[Audit] Failed to write audit log:', err);
  }
}

export function closeDb(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}
