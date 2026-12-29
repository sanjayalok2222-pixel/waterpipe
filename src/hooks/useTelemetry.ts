import { useCallback, useEffect, useRef, useState } from 'react';
import {
  appendAlert,
  appendSample,
  calculateLevels,
  dispatchSmsAlert,
  getAlerts,
  getCurrentHourTotals,
  getHistorySummary,
  getInternalSettings,
  getRecentSamples,
  recordHourlySample,
} from '../services/localStore';
import {
  isWebSerialSupported,
  webSerialClient,
  type Esp32Packet,
  type SerialDiagnostics,
} from '../services/webSerial';
import type { AlertRecord, LiveTelemetryState, SerialStatusInfo, SystemStatus } from '../types';

export interface LiveDataPoint {
  time: string;
  m1Flow: number;
  m2Flow: number;
  totalFlow: number;
}

function buildOfflineTelemetry(): LiveTelemetryState {
  const s = getInternalSettings();
  const summary = getHistorySummary();
  return {
    hardwareConnected: false,
    deviceId: null,
    firmwareVersion: null,
    uptimeSeconds: null,
    systemStatus: 'OFFLINE',
    m1FlowLpm: null,
    m2FlowLpm: null,
    totalFlowLpm: null,
    m1TotalLitres: summary.overall.m1_litres,
    m2TotalLitres: summary.overall.m2_litres,
    totalConsumptionLitres: summary.overall.total_litres,
    m1Level: null,
    m2Level: null,
    levelSteps: s.flow_level_steps,
    motor2LevelOffset: s.motor2_level_offset,
    motor1MaxFlowLpm: s.motor1_max_flow_lpm,
    motor2MaxFlowLpm: s.motor2_max_flow_lpm,
    motor2WarningLpm: s.motor2_warning_lpm,
    motor2CriticalLpm: s.motor2_critical_lpm,
    buzzerActive: false,
    packetsReceived: 0,
    lastUpdatedAt: null,
    currentHourLitres: getCurrentHourTotals(),
  };
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-IN', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function useTelemetry() {
  const [telemetry, setTelemetry] = useState<LiveTelemetryState>(() => buildOfflineTelemetry());
  const [serial, setSerial] = useState<SerialStatusInfo>(() => ({
    connected: false,
    portPath: null,
    baudRate: getInternalSettings().serial_baud_rate,
    autoConnect: false,
    lastError: isWebSerialSupported()
      ? null
      : 'Use Chrome or Edge on desktop for direct USB Web Serial ESP32 connection.',
    lastPacketAt: null,
    packetsReceived: 0,
    rxBytes: 0,
    rxLines: 0,
    lastRawLines: [],
    hasPairedPort: false,
  }));
  const [chartPoints, setChartPoints] = useState<LiveDataPoint[]>(() =>
    getRecentSamples(60).map((s) => ({
      time: formatTime(s.recorded_at),
      m1Flow: s.m1_flow_lpm,
      m2Flow: s.m2_flow_lpm,
      totalFlow: s.total_flow_lpm,
    }))
  );
  const [latestAlerts, setLatestAlerts] = useState<AlertRecord[]>(() => getAlerts(undefined, 25).alerts);
  const [unackedCount, setUnackedCount] = useState<number>(() => getAlerts(undefined, 25).unacknowledgedCount);
  const [toastAlert, setToastAlert] = useState<AlertRecord | null>(null);

  const lastSampleMsRef = useRef(0);
  const lastM1TotalRef = useRef<number | null>(null);
  const lastM2TotalRef = useRef<number | null>(null);
  const packetCountRef = useRef(0);
  const alarmStateRef = useRef<'NORMAL' | 'WARNING' | 'CRITICAL'>('NORMAL');
  const lastSmsMsRef = useRef(0);
  const toastTimerRef = useRef<number | null>(null);

  // Check if user previously paired an ESP32 USB port
  useEffect(() => {
    void webSerialClient.checkPairedPorts().then((has) => {
      setSerial((prev) => ({ ...prev, hasPairedPort: has }));
    });
  }, []);

  // Watchdog: if ESP32 stops sending valid packets for > 10s while port stays open, flip back to waiting
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (lastSampleMsRef.current > 0 && Date.now() - lastSampleMsRef.current > 10_000) {
        setTelemetry((prev) => (prev.hardwareConnected ? buildOfflineTelemetry() : prev));
      }
    }, 2500);
    return () => window.clearInterval(timer);
  }, []);

  const refreshAlerts = useCallback(() => {
    const res = getAlerts(undefined, 25);
    setLatestAlerts(res.alerts);
    setUnackedCount(res.unacknowledgedCount);
  }, []);

  const refreshSettingsView = useCallback(() => {
    const s = getInternalSettings();
    setTelemetry((prev) => ({
      ...prev,
      levelSteps: s.flow_level_steps,
      motor2LevelOffset: s.motor2_level_offset,
      motor1MaxFlowLpm: s.motor1_max_flow_lpm,
      motor2MaxFlowLpm: s.motor2_max_flow_lpm,
      motor2WarningLpm: s.motor2_warning_lpm,
      motor2CriticalLpm: s.motor2_critical_lpm,
      m1Level:
        prev.hardwareConnected && prev.m1FlowLpm !== null
          ? calculateLevels(prev.m1FlowLpm, s.motor1_max_flow_lpm, s.flow_level_steps, s.motor2_level_offset).m1Level
          : prev.m1Level,
      m2Level:
        prev.hardwareConnected && prev.m1FlowLpm !== null
          ? calculateLevels(prev.m1FlowLpm, s.motor1_max_flow_lpm, s.flow_level_steps, s.motor2_level_offset).m2Level
          : prev.m2Level,
      currentHourLitres: getCurrentHourTotals(),
    }));
  }, []);

  const showToast = useCallback((alert: AlertRecord) => {
    setToastAlert(alert);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastAlert(null), 9000);
  }, []);

  const handleDiagnostics = useCallback((diag: SerialDiagnostics) => {
    setSerial((prev) => ({
      ...prev,
      connected: diag.connected,
      portPath: diag.portLabel,
      baudRate: diag.baudRate,
      rxBytes: diag.rxBytes,
      rxLines: diag.rxLines,
      packetsReceived: diag.validPackets,
      lastRawLines: diag.lastRawLines,
      lastError: diag.lastError,
      hasPairedPort: diag.hasPairedPort,
    }));
  }, []);

  const handlePacket = useCallback(
    (packet: Esp32Packet) => {
      const now = new Date();
      const nowMs = now.getTime();
      const nowIso = now.toISOString();
      const s = getInternalSettings();

      const m1Flow = Math.max(0, Number(packet.m1_flow));
      const m2Flow = Math.max(0, Number(packet.m2_flow));
      const totalFlow = Number((m1Flow + m2Flow).toFixed(2));
      const deviceId = (packet.device || 'ESP32-WATER-01').slice(0, 64);

      let deltaM1 = 0;
      let deltaM2 = 0;
      const hasM1Tot = typeof packet.m1_total === 'number' && Number.isFinite(packet.m1_total);
      const hasM2Tot = typeof packet.m2_total === 'number' && Number.isFinite(packet.m2_total);

      if (lastSampleMsRef.current > 0) {
        const dtSec = Math.max(0, Math.min(30, (nowMs - lastSampleMsRef.current) / 1000));
        deltaM1 =
          hasM1Tot && lastM1TotalRef.current !== null && packet.m1_total! >= lastM1TotalRef.current
            ? packet.m1_total! - lastM1TotalRef.current
            : (m1Flow * dtSec) / 60;
        deltaM2 =
          hasM2Tot && lastM2TotalRef.current !== null && packet.m2_total! >= lastM2TotalRef.current
            ? packet.m2_total! - lastM2TotalRef.current
            : (m2Flow * dtSec) / 60;
      }
      if (deltaM1 > 500) deltaM1 = 0;
      if (deltaM2 > 500) deltaM2 = 0;

      lastSampleMsRef.current = nowMs;
      if (hasM1Tot) lastM1TotalRef.current = packet.m1_total!;
      if (hasM2Tot) lastM2TotalRef.current = packet.m2_total!;
      packetCountRef.current += 1;

      const levels = calculateLevels(m1Flow, s.motor1_max_flow_lpm, s.flow_level_steps, s.motor2_level_offset);

      const prevAlarm = alarmStateRef.current;
      let nextAlarm = prevAlarm;
      if (m2Flow <= s.motor2_critical_lpm) {
        nextAlarm = 'CRITICAL';
      } else if (m2Flow <= s.motor2_warning_lpm) {
        nextAlarm = prevAlarm === 'CRITICAL' && m2Flow <= s.motor2_critical_lpm + s.motor2_hysteresis_lpm ? 'CRITICAL' : 'WARNING';
      } else if (m2Flow > s.motor2_warning_lpm + s.motor2_hysteresis_lpm) {
        nextAlarm = 'NORMAL';
      }

      let alarmTriggered = false;
      if (nextAlarm !== prevAlarm) {
        alarmStateRef.current = nextAlarm;
        if (nextAlarm === 'WARNING' || nextAlarm === 'CRITICAL') {
          alarmTriggered = true;
          const threshold = nextAlarm === 'CRITICAL' ? s.motor2_critical_lpm : s.motor2_warning_lpm;
          void webSerialClient.sendCommand({ cmd: 'alarm', active: true, severity: nextAlarm });

          const created = appendAlert({
            motor: 'Motor 2',
            severity: nextAlarm,
            event_type: nextAlarm === 'CRITICAL' ? 'MOTOR2_CRITICAL_LOW_FLOW' : 'MOTOR2_LOW_FLOW_WARNING',
            flow_rate_lpm: m2Flow,
            threshold_lpm: threshold,
            message: `${nextAlarm}: Motor 2 flow dropped to ${m2Flow.toFixed(1)} L/min (≤ ${threshold} L/min). Buzzer ON.`,
            buzzer_triggered: 1,
            sms_status: 'pending',
            acknowledged: 0,
            acknowledged_by: null,
            acknowledged_at: null,
            created_at: nowIso,
          });
          showToast(created);
          refreshAlerts();

          const cooldownMs = s.sms_cooldown_minutes * 60 * 1000;
          if (nowMs - lastSmsMsRef.current >= cooldownMs || nextAlarm === 'CRITICAL') {
            lastSmsMsRef.current = nowMs;
            void dispatchSmsAlert({
              message: `[WaterFlow ${nextAlarm}] Motor 2 at ${m2Flow.toFixed(1)} L/min (limit ${threshold} L/min). Buzzer ON.`,
              alertId: created.id,
            }).then(() => refreshAlerts());
          }
        } else {
          void webSerialClient.sendCommand({ cmd: 'alarm', active: false, severity: 'NORMAL' });
          appendAlert({
            motor: 'Motor 2',
            severity: 'NORMAL',
            event_type: 'MOTOR2_FLOW_RECOVERED',
            flow_rate_lpm: m2Flow,
            threshold_lpm: s.motor2_warning_lpm,
            message: `RECOVERED: Motor 2 flow restored to ${m2Flow.toFixed(1)} L/min. Buzzer OFF.`,
            buzzer_triggered: 0,
            sms_status: 'skipped',
            acknowledged: 0,
            acknowledged_by: null,
            acknowledged_at: null,
            created_at: nowIso,
          });
          refreshAlerts();
        }
      }

      const currentHour = recordHourlySample({
        date: now,
        deltaM1Litres: deltaM1,
        deltaM2Litres: deltaM2,
        m1FlowLpm: m1Flow,
        m2FlowLpm: m2Flow,
        alarmTriggered,
      });

      const summary = getHistorySummary();
      const m1TotalDisplay = hasM1Tot ? Number(packet.m1_total!.toFixed(2)) : summary.overall.m1_litres;
      const m2TotalDisplay = hasM2Tot ? Number(packet.m2_total!.toFixed(2)) : summary.overall.m2_litres;
      const systemStatus: SystemStatus = nextAlarm;

      appendSample({
        id: packetCountRef.current,
        device_id: deviceId,
        m1_flow_lpm: m1Flow,
        m2_flow_lpm: m2Flow,
        total_flow_lpm: totalFlow,
        m1_total_litres: m1TotalDisplay,
        m2_total_litres: m2TotalDisplay,
        m1_level: levels.m1Level,
        m2_level: levels.m2Level,
        system_status: systemStatus,
        buzzer_active: nextAlarm !== 'NORMAL' || packet.buzzer ? 1 : 0,
        recorded_at: nowIso,
      });

      setChartPoints((prev) => {
        const next = [...prev, { time: formatTime(nowIso), m1Flow, m2Flow, totalFlow }];
        return next.length > 60 ? next.slice(next.length - 60) : next;
      });

      setSerial((prev) => ({
        ...prev,
        connected: true,
        lastPacketAt: nowIso,
        packetsReceived: packetCountRef.current,
        lastError: null,
      }));

      setTelemetry({
        hardwareConnected: true,
        deviceId,
        firmwareVersion: packet.fw ?? null,
        uptimeSeconds: typeof packet.uptime === 'number' ? Math.floor(packet.uptime) : null,
        systemStatus,
        m1FlowLpm: Number(m1Flow.toFixed(2)),
        m2FlowLpm: Number(m2Flow.toFixed(2)),
        totalFlowLpm: totalFlow,
        m1TotalLitres: m1TotalDisplay,
        m2TotalLitres: m2TotalDisplay,
        totalConsumptionLitres: Number((m1TotalDisplay + m2TotalDisplay).toFixed(2)),
        m1Level: levels.m1Level,
        m2Level: levels.m2Level,
        levelSteps: s.flow_level_steps,
        motor2LevelOffset: s.motor2_level_offset,
        motor1MaxFlowLpm: s.motor1_max_flow_lpm,
        motor2MaxFlowLpm: s.motor2_max_flow_lpm,
        motor2WarningLpm: s.motor2_warning_lpm,
        motor2CriticalLpm: s.motor2_critical_lpm,
        buzzerActive: nextAlarm !== 'NORMAL' || Boolean(packet.buzzer),
        packetsReceived: packetCountRef.current,
        lastUpdatedAt: nowIso,
        currentHourLitres: currentHour,
      });
    },
    [refreshAlerts, showToast]
  );

  const connectUsb = useCallback(
    async (baudOverride?: number, reusePaired = false) => {
      const baud = baudOverride ?? getInternalSettings().serial_baud_rate;
      await webSerialClient.connect(
        baud,
        {
          onPacket: handlePacket,
          onDiagnostics: handleDiagnostics,
          onDisconnect: (reason) => {
            lastSampleMsRef.current = 0;
            lastM1TotalRef.current = null;
            lastM2TotalRef.current = null;
            alarmStateRef.current = 'NORMAL';
            setSerial((prev) => ({
              ...prev,
              connected: false,
              portPath: null,
              lastError: reason ?? 'ESP32 USB disconnected.',
            }));
            setTelemetry(buildOfflineTelemetry());
          },
        },
        reusePaired
      );

      const s = getInternalSettings();
      setTimeout(() => {
        void webSerialClient.sendCommand({
          cmd: 'config',
          m1_max: s.motor1_max_flow_lpm,
          m2_max: s.motor2_max_flow_lpm,
          m2_warn: s.motor2_warning_lpm,
          m2_crit: s.motor2_critical_lpm,
          hyst: s.motor2_hysteresis_lpm,
        });
      }, 1500);
    },
    [handleDiagnostics, handlePacket]
  );

  const disconnectUsb = useCallback(async () => {
    await webSerialClient.disconnect();
    lastSampleMsRef.current = 0;
    lastM1TotalRef.current = null;
    lastM2TotalRef.current = null;
    alarmStateRef.current = 'NORMAL';
    setSerial((prev) => ({
      ...prev,
      connected: false,
      portPath: null,
      lastError: null,
    }));
    setTelemetry(buildOfflineTelemetry());
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  return {
    telemetry,
    serial,
    wsConnected: telemetry.hardwareConnected,
    chartPoints,
    latestAlerts,
    unackedCount,
    toastAlert,
    webSerialSupported: isWebSerialSupported(),
    connectUsb,
    disconnectUsb,
    dismissToast: () => setToastAlert(null),
    refreshAlerts,
    refreshBootstrap: refreshSettingsView,
  };
}
