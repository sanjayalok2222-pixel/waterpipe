import { getDb, getSettings } from './db.js';
import { alertEngine, type AlarmLevel } from './alerts.js';
import { broadcast } from './ws.js';

export interface Esp32Packet {
  device?: string;
  m1_flow: number;
  m2_flow: number;
  m1_total?: number;
  m2_total?: number;
  m1_pulses?: number;
  m2_pulses?: number;
  alarm?: boolean;
  buzzer?: boolean;
  uptime?: number;
  fw?: string;
}

export type SystemStatus = AlarmLevel | 'OFFLINE';

export interface LiveTelemetryState {
  hardwareConnected: boolean;
  deviceId: string | null;
  firmwareVersion: string | null;
  uptimeSeconds: number | null;
  systemStatus: SystemStatus;
  m1FlowLpm: number | null;
  m2FlowLpm: number | null;
  totalFlowLpm: number | null;
  m1TotalLitres: number | null;
  m2TotalLitres: number | null;
  totalConsumptionLitres: number | null;
  m1Level: number | null;
  m2Level: number | null;
  levelSteps: number;
  motor2LevelOffset: number;
  motor1MaxFlowLpm: number;
  motor2MaxFlowLpm: number;
  motor2WarningLpm: number;
  motor2CriticalLpm: number;
  buzzerActive: boolean;
  packetsReceived: number;
  lastUpdatedAt: string | null;
  currentHourLitres: {
    hourBucket: string;
    m1Litres: number;
    m2Litres: number;
    totalLitres: number;
  };
}

export interface SerialStatusInfo {
  connected: boolean;
  portPath: string | null;
  baudRate: number;
  autoConnect: boolean;
  lastError: string | null;
  lastPacketAt: string | null;
  packetsReceived: number;
}

function getLocalHourInfo(date: Date): { hourBucket: string; dateStr: string; hourNum: number } {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hour = String(date.getHours()).padStart(2, '0');
  return {
    dateStr: `${year}-${month}-${day}`,
    hourNum: date.getHours(),
    hourBucket: `${year}-${month}-${day}T${hour}:00:00`,
  };
}

export function calculateLevels(
  m1FlowLpm: number,
  maxFlowLpm: number,
  steps: number,
  motor2Offset: number
): { m1Level: number; m2Level: number } {
  const safeMax = maxFlowLpm > 0 ? maxFlowLpm : 150;
  const clampedRatio = Math.max(0, Math.min(1, m1FlowLpm / safeMax));
  const m1Level = Math.round(clampedRatio * steps);
  // Motor 2 flow level indicator ALWAYS stays `motor2Offset` (default 5) levels lower than Motor 1
  const m2Level = Math.max(0, m1Level - motor2Offset);
  return { m1Level, m2Level };
}

class TelemetryManager {
  private lastSampleAtMs = 0;
  private lastM1TotalHw: number | null = null;
  private lastM2TotalHw: number | null = null;
  private packetsReceived = 0;
  private currentState: LiveTelemetryState;
  private lastHourBucket = '';
  private pruneCounter = 0;

  constructor() {
    const settings = getSettings();
    const hourInfo = getLocalHourInfo(new Date());
    this.lastHourBucket = hourInfo.hourBucket;

    this.currentState = {
      hardwareConnected: false,
      deviceId: null,
      firmwareVersion: null,
      uptimeSeconds: null,
      systemStatus: 'OFFLINE',
      m1FlowLpm: null,
      m2FlowLpm: null,
      totalFlowLpm: null,
      m1TotalLitres: null,
      m2TotalLitres: null,
      totalConsumptionLitres: null,
      m1Level: null,
      m2Level: null,
      levelSteps: settings.flow_level_steps,
      motor2LevelOffset: settings.motor2_level_offset,
      motor1MaxFlowLpm: settings.motor1_max_flow_lpm,
      motor2MaxFlowLpm: settings.motor2_max_flow_lpm,
      motor2WarningLpm: settings.motor2_warning_lpm,
      motor2CriticalLpm: settings.motor2_critical_lpm,
      buzzerActive: false,
      packetsReceived: 0,
      lastUpdatedAt: null,
      currentHourLitres: this.readHourTotals(hourInfo.hourBucket),
    };
  }

  public syncSettings(): void {
    const settings = getSettings();
    this.currentState.levelSteps = settings.flow_level_steps;
    this.currentState.motor2LevelOffset = settings.motor2_level_offset;
    this.currentState.motor1MaxFlowLpm = settings.motor1_max_flow_lpm;
    this.currentState.motor2MaxFlowLpm = settings.motor2_max_flow_lpm;
    this.currentState.motor2WarningLpm = settings.motor2_warning_lpm;
    this.currentState.motor2CriticalLpm = settings.motor2_critical_lpm;

    if (this.currentState.hardwareConnected && this.currentState.m1FlowLpm !== null) {
      const levels = calculateLevels(
        this.currentState.m1FlowLpm,
        settings.motor1_max_flow_lpm,
        settings.flow_level_steps,
        settings.motor2_level_offset
      );
      this.currentState.m1Level = levels.m1Level;
      this.currentState.m2Level = levels.m2Level;
    }
  }

  public getLiveState(): LiveTelemetryState {
    const settings = getSettings();
    const hourInfo = getLocalHourInfo(new Date());
    const dbTotals = this.readHourTotals(hourInfo.hourBucket);
    const overall = this.readOverallTotals();

    return {
      ...this.currentState,
      levelSteps: settings.flow_level_steps,
      motor2LevelOffset: settings.motor2_level_offset,
      motor1MaxFlowLpm: settings.motor1_max_flow_lpm,
      motor2MaxFlowLpm: settings.motor2_max_flow_lpm,
      motor2WarningLpm: settings.motor2_warning_lpm,
      motor2CriticalLpm: settings.motor2_critical_lpm,
      // Prefer real hardware cumulative totals when live; otherwise report permanent DB totals
      m1TotalLitres: this.currentState.hardwareConnected
        ? this.currentState.m1TotalLitres
        : overall.m1Litres,
      m2TotalLitres: this.currentState.hardwareConnected
        ? this.currentState.m2TotalLitres
        : overall.m2Litres,
      totalConsumptionLitres: this.currentState.hardwareConnected
        ? this.currentState.totalConsumptionLitres
        : overall.totalLitres,
      currentHourLitres: dbTotals,
    };
  }

  public getPacketsReceived(): number {
    return this.packetsReceived;
  }

  public markDisconnected(): void {
    this.currentState.hardwareConnected = false;
    this.currentState.systemStatus = 'OFFLINE';
    this.currentState.m1FlowLpm = null;
    this.currentState.m2FlowLpm = null;
    this.currentState.totalFlowLpm = null;
    this.currentState.m1Level = null;
    this.currentState.m2Level = null;
    this.currentState.buzzerActive = false;
    this.lastSampleAtMs = 0;
    this.lastM1TotalHw = null;
    this.lastM2TotalHw = null;
    alertEngine.resetOnDisconnect();
    broadcast('telemetry', this.getLiveState());
  }

  public ingestEsp32Packet(packet: Esp32Packet, rawJson: string): LiveTelemetryState {
    const now = new Date();
    const nowMs = now.getTime();
    const nowIso = now.toISOString();
    const settings = getSettings();

    const m1Flow = Math.max(0, Number(packet.m1_flow));
    const m2Flow = Math.max(0, Number(packet.m2_flow));
    const totalFlow = Number((m1Flow + m2Flow).toFixed(2));
    const deviceId = (packet.device || 'ESP32-WATER-01').slice(0, 64);

    // Compute exact delta litres from cumulative ESP32 counter or flow-rate integration
    let deltaM1Litres = 0;
    let deltaM2Litres = 0;

    const hasM1Total = typeof packet.m1_total === 'number' && Number.isFinite(packet.m1_total);
    const hasM2Total = typeof packet.m2_total === 'number' && Number.isFinite(packet.m2_total);

    if (this.lastSampleAtMs > 0) {
      const dtSec = Math.max(0, Math.min(30, (nowMs - this.lastSampleAtMs) / 1000));

      if (hasM1Total && this.lastM1TotalHw !== null && packet.m1_total! >= this.lastM1TotalHw) {
        deltaM1Litres = packet.m1_total! - this.lastM1TotalHw;
      } else {
        deltaM1Litres = (m1Flow * dtSec) / 60;
      }

      if (hasM2Total && this.lastM2TotalHw !== null && packet.m2_total! >= this.lastM2TotalHw) {
        deltaM2Litres = packet.m2_total! - this.lastM2TotalHw;
      } else {
        deltaM2Litres = (m2Flow * dtSec) / 60;
      }
    }

    // Sanity guard against corrupted serial spikes
    if (deltaM1Litres > 500) deltaM1Litres = 0;
    if (deltaM2Litres > 500) deltaM2Litres = 0;

    this.lastSampleAtMs = nowMs;
    if (hasM1Total) this.lastM1TotalHw = packet.m1_total!;
    if (hasM2Total) this.lastM2TotalHw = packet.m2_total!;
    this.packetsReceived += 1;

    const levels = calculateLevels(
      m1Flow,
      settings.motor1_max_flow_lpm,
      settings.flow_level_steps,
      settings.motor2_level_offset
    );

    const evaluation = alertEngine.evaluateMotor2(m2Flow);
    const hourInfo = getLocalHourInfo(now);

    const db = getDb();
    // Upsert hourly consumption directly in SQLite so zero data is lost on refresh or restart
    db.prepare(`
      INSERT INTO hourly_consumption (
        hour_bucket, date_str, hour_num,
        m1_litres, m2_litres, total_litres,
        m1_avg_flow, m2_avg_flow,
        m1_min_flow, m2_min_flow,
        m1_max_flow, m2_max_flow,
        m1_flow_sum, m2_flow_sum,
        sample_count, alarm_count,
        recorded_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
      ON CONFLICT(hour_bucket) DO UPDATE SET
        m1_litres = ROUND(hourly_consumption.m1_litres + excluded.m1_litres, 4),
        m2_litres = ROUND(hourly_consumption.m2_litres + excluded.m2_litres, 4),
        total_litres = ROUND(hourly_consumption.total_litres + excluded.total_litres, 4),
        m1_flow_sum = hourly_consumption.m1_flow_sum + excluded.m1_flow_sum,
        m2_flow_sum = hourly_consumption.m2_flow_sum + excluded.m2_flow_sum,
        sample_count = hourly_consumption.sample_count + 1,
        m1_avg_flow = ROUND((hourly_consumption.m1_flow_sum + excluded.m1_flow_sum) / (hourly_consumption.sample_count + 1), 2),
        m2_avg_flow = ROUND((hourly_consumption.m2_flow_sum + excluded.m2_flow_sum) / (hourly_consumption.sample_count + 1), 2),
        m1_min_flow = MIN(hourly_consumption.m1_min_flow, excluded.m1_min_flow),
        m2_min_flow = MIN(hourly_consumption.m2_min_flow, excluded.m2_min_flow),
        m1_max_flow = MAX(hourly_consumption.m1_max_flow, excluded.m1_max_flow),
        m2_max_flow = MAX(hourly_consumption.m2_max_flow, excluded.m2_max_flow),
        alarm_count = hourly_consumption.alarm_count + excluded.alarm_count,
        updated_at = excluded.updated_at
    `).run(
      hourInfo.hourBucket,
      hourInfo.dateStr,
      hourInfo.hourNum,
      deltaM1Litres,
      deltaM2Litres,
      deltaM1Litres + deltaM2Litres,
      m1Flow,
      m2Flow,
      m1Flow,
      m2Flow,
      m1Flow,
      m2Flow,
      m1Flow,
      m2Flow,
      evaluation.alarmTriggeredNow ? 1 : 0,
      nowIso,
      nowIso
    );

    const updatedHour = this.readHourTotals(hourInfo.hourBucket);
    const overall = this.readOverallTotals();

    const m1TotalDisplay = hasM1Total ? Number(packet.m1_total!.toFixed(2)) : overall.m1Litres;
    const m2TotalDisplay = hasM2Total ? Number(packet.m2_total!.toFixed(2)) : overall.m2Litres;

    // Save raw real telemetry sample
    db.prepare(`
      INSERT INTO telemetry_samples (
        device_id, m1_flow_lpm, m2_flow_lpm, total_flow_lpm,
        m1_total_litres, m2_total_litres, m1_level, m2_level,
        system_status, buzzer_active, raw_json, recorded_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      deviceId,
      m1Flow,
      m2Flow,
      totalFlow,
      m1TotalDisplay,
      m2TotalDisplay,
      levels.m1Level,
      levels.m2Level,
      evaluation.status,
      evaluation.buzzerActive || packet.buzzer ? 1 : 0,
      rawJson.slice(0, 500),
      nowIso
    );

    // Periodically prune raw telemetry older than 30 days (hourly_consumption is PERMANENT)
    this.pruneCounter += 1;
    if (this.pruneCounter >= 3600) {
      this.pruneCounter = 0;
      const cutoff = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString();
      db.prepare('DELETE FROM telemetry_samples WHERE recorded_at < ?').run(cutoff);
    }

    this.currentState = {
      hardwareConnected: true,
      deviceId,
      firmwareVersion: packet.fw ?? null,
      uptimeSeconds: typeof packet.uptime === 'number' ? Math.floor(packet.uptime) : null,
      systemStatus: evaluation.status,
      m1FlowLpm: Number(m1Flow.toFixed(2)),
      m2FlowLpm: Number(m2Flow.toFixed(2)),
      totalFlowLpm: totalFlow,
      m1TotalLitres: m1TotalDisplay,
      m2TotalLitres: m2TotalDisplay,
      totalConsumptionLitres: Number((m1TotalDisplay + m2TotalDisplay).toFixed(2)),
      m1Level: levels.m1Level,
      m2Level: levels.m2Level,
      levelSteps: settings.flow_level_steps,
      motor2LevelOffset: settings.motor2_level_offset,
      motor1MaxFlowLpm: settings.motor1_max_flow_lpm,
      motor2MaxFlowLpm: settings.motor2_max_flow_lpm,
      motor2WarningLpm: settings.motor2_warning_lpm,
      motor2CriticalLpm: settings.motor2_critical_lpm,
      buzzerActive: evaluation.buzzerActive || Boolean(packet.buzzer),
      packetsReceived: this.packetsReceived,
      lastUpdatedAt: nowIso,
      currentHourLitres: updatedHour,
    };

    broadcast('telemetry', this.currentState);

    if (this.lastHourBucket !== hourInfo.hourBucket) {
      this.lastHourBucket = hourInfo.hourBucket;
      broadcast('hourly_update', updatedHour);
    }

    return this.currentState;
  }

  public checkHourRollover(): void {
    const info = getLocalHourInfo(new Date());
    if (info.hourBucket !== this.lastHourBucket) {
      this.lastHourBucket = info.hourBucket;
      const totals = this.readHourTotals(info.hourBucket);
      this.currentState.currentHourLitres = totals;
      broadcast('hourly_update', totals);
    }
  }

  public readHourTotals(hourBucket: string): {
    hourBucket: string;
    m1Litres: number;
    m2Litres: number;
    totalLitres: number;
  } {
    const row = getDb()
      .prepare('SELECT m1_litres, m2_litres, total_litres FROM hourly_consumption WHERE hour_bucket = ?')
      .get(hourBucket) as { m1_litres?: number; m2_litres?: number; total_litres?: number } | undefined;

    return {
      hourBucket,
      m1Litres: Number((row?.m1_litres ?? 0).toFixed(2)),
      m2Litres: Number((row?.m2_litres ?? 0).toFixed(2)),
      totalLitres: Number((row?.total_litres ?? 0).toFixed(2)),
    };
  }

  public readOverallTotals(): { m1Litres: number; m2Litres: number; totalLitres: number } {
    const row = getDb()
      .prepare(
        'SELECT COALESCE(SUM(m1_litres), 0) as m1, COALESCE(SUM(m2_litres), 0) as m2, COALESCE(SUM(total_litres), 0) as total FROM hourly_consumption'
      )
      .get() as { m1: number; m2: number; total: number };
    return {
      m1Litres: Number(row.m1.toFixed(2)),
      m2Litres: Number(row.m2.toFixed(2)),
      totalLitres: Number(row.total.toFixed(2)),
    };
  }
}

export const telemetryManager = new TelemetryManager();
