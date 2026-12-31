import { useCallback, useEffect, useRef, useState } from 'react';
import { esp32WifiClient, getSavedEsp32Ip, type WifiStatusSnapshot } from '../services/esp32Wifi';
import {
  pushAlertToSupabase,
  pushTelemetryToSupabase,
  subscribeToCloudTelemetry,
} from '../services/supabaseClient';
import {
  appendAlert,
  appendSample,
  calculateLevels,
  dispatchTelegramAlert,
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

function playBeep(critical: boolean): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = critical ? 'sawtooth' : 'square';
    osc.frequency.value = critical ? 920 : 660;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (critical ? 0.22 : 0.16));
    osc.onended = () => void ctx.close();
  } catch {
    // autoplay blocked until user gesture
  }
}

export function useTelemetry() {
  const [telemetry, setTelemetry] = useState<LiveTelemetryState>(() => buildOfflineTelemetry());
  const [savedIp, setSavedIp] = useState<string>(() => getSavedEsp32Ip());
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [serial, setSerial] = useState<SerialStatusInfo>(() => ({
    connected: false,
    mode: 'none',
    ipAddress: null,
    latencyMs: null,
    portPath: null,
    baudRate: getInternalSettings().serial_baud_rate,
    autoConnect: false,
    lastError: null,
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
  const lastStorageWriteMsRef = useRef(0);
  const lastM1TotalRef = useRef<number | null>(null);
  const lastM2TotalRef = useRef<number | null>(null);
  const packetCountRef = useRef(0);
  const alarmArmedRef = useRef(false);
  const alarmStateRef = useRef<'NORMAL' | 'WARNING' | 'CRITICAL'>('NORMAL');
  const lastSmsMsRef = useRef(0);
  const toastTimerRef = useRef<number | null>(null);
  const soundEnabledRef = useRef(soundEnabled);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    void webSerialClient.checkPairedPorts().then((has) => {
      setSerial((prev) => ({ ...prev, hasPairedPort: has }));
    });
  }, []);

  // Blink browser tab title + optional beep while Motor 2 WARNING / CRITICAL is active
  useEffect(() => {
    const baseTitle = 'AquaPulse SCADA — Smart Water Flow Monitor';
    if (telemetry.systemStatus !== 'WARNING' && telemetry.systemStatus !== 'CRITICAL') {
      document.title = baseTitle;
      return;
    }

    let toggle = false;
    const isCrit = telemetry.systemStatus === 'CRITICAL';
    const interval = window.setInterval(() => {
      toggle = !toggle;
      document.title = toggle
        ? isCrit
          ? '🚨 PIPE LEAKAGE! M2 CRITICAL!'
          : '⚠️ PIPE LEAKAGE WARNING!'
        : baseTitle;
      if (toggle && soundEnabledRef.current) {
        playBeep(isCrit);
      }
    }, isCrit ? 650 : 1200);

    return () => {
      window.clearInterval(interval);
      document.title = baseTitle;
    };
  }, [telemetry.systemStatus]);

  // Keep connection solidly CONNECTED while USB/Wi-Fi port stays open.
  // Only mark offline if port is closed AND no cloud sample arrived for > 45s.
  useEffect(() => {
    const timer = window.setInterval(() => {
      const portStillOpen = webSerialClient.isConnected() || esp32WifiClient.isConnected();
      if (!portStillOpen && lastSampleMsRef.current > 0 && Date.now() - lastSampleMsRef.current > 45_000) {
        setTelemetry((prev) => (prev.hardwareConnected ? buildOfflineTelemetry() : prev));
      }
    }, 5000);
    return () => window.clearInterval(timer);
  }, []);

  // Subscribe to Supabase Realtime when viewing remotely (no local USB/Wi-Fi connected)
  useEffect(() => {
    const unsubscribe = subscribeToCloudTelemetry((row) => {
      if (webSerialClient.isConnected() || esp32WifiClient.isConnected()) return;
      const nowIso = row.recorded_at || new Date().toISOString();
      lastSampleMsRef.current = Date.now();
      packetCountRef.current += 1;
      const s = getInternalSettings();
      const status: SystemStatus =
        row.system_status === 'CRITICAL' || row.system_status === 'WARNING' || row.system_status === 'NORMAL'
          ? row.system_status
          : 'NORMAL';
      setChartPoints((prev) => {
        const next = [
          ...prev,
          { time: formatTime(nowIso), m1Flow: row.m1_flow_lpm, m2Flow: row.m2_flow_lpm, totalFlow: row.total_flow_lpm },
        ];
        return next.length > 60 ? next.slice(next.length - 60) : next;
      });
      setTelemetry({
        hardwareConnected: true,
        deviceId: row.device_id,
        firmwareVersion: null,
        uptimeSeconds: null,
        systemStatus: status,
        m1FlowLpm: Number(row.m1_flow_lpm.toFixed(2)),
        m2FlowLpm: Number(row.m2_flow_lpm.toFixed(2)),
        totalFlowLpm: Number(row.total_flow_lpm.toFixed(2)),
        m1TotalLitres: Number(row.m1_total_litres.toFixed(2)),
        m2TotalLitres: Number(row.m2_total_litres.toFixed(2)),
        totalConsumptionLitres: Number((row.m1_total_litres + row.m2_total_litres).toFixed(2)),
        m1Level: row.m1_level,
        m2Level: row.m2_level,
        levelSteps: s.flow_level_steps,
        motor2LevelOffset: s.motor2_level_offset,
        motor1MaxFlowLpm: s.motor1_max_flow_lpm,
        motor2MaxFlowLpm: s.motor2_max_flow_lpm,
        motor2WarningLpm: s.motor2_warning_lpm,
        motor2CriticalLpm: s.motor2_critical_lpm,
        buzzerActive: Boolean(row.buzzer_active),
        m1RelayOn: row.m1_relay_on,
        m2RelayOn: row.m2_relay_on,
        packetsReceived: packetCountRef.current,
        lastUpdatedAt: nowIso,
        currentHourLitres: getCurrentHourTotals(),
      });
    });
    return unsubscribe;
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

  const handleSerialDiagnostics = useCallback((diag: SerialDiagnostics) => {
    setSerial((prev) => ({
      ...prev,
      connected: diag.connected,
      mode: diag.connected ? 'usb' : prev.mode === 'wifi' ? prev.mode : 'none',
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

  const handleWifiStatus = useCallback((wifi: WifiStatusSnapshot) => {
    setSerial((prev) => ({
      ...prev,
      connected: wifi.connected,
      mode: wifi.connected ? 'wifi' : prev.mode === 'usb' ? prev.mode : 'none',
      ipAddress: wifi.baseUrl,
      portPath: wifi.baseUrl ? wifi.baseUrl.replace(/^https?:\/\//, '') : null,
      latencyMs: wifi.latencyMs,
      packetsReceived: wifi.validPackets > 0 ? wifi.validPackets : prev.packetsReceived,
      lastRawLines: wifi.lastRawResponse ? [wifi.lastRawResponse] : prev.lastRawLines,
      lastError: wifi.lastError,
    }));
  }, []);

  const handlePacket = useCallback(
    (packet: Esp32Packet) => {
      const now = new Date();
      const nowMs = now.getTime();
      const nowIso = now.toISOString();
      const s = getInternalSettings();

      const m1Flow = Math.max(0, Number(packet.m1_flow));
      // Mirror Motor 1 flow reading to Motor 2 with -5 L/min offset while M2 sensor is unplugged
      const m2Flow = packet.single_sensor
        ? Math.max(0, Number((m1Flow - 5).toFixed(2)))
        : Math.max(0, Number(packet.m2_flow));
      const totalFlow = packet.single_sensor
        ? Number(m1Flow.toFixed(2))
        : Number((m1Flow + m2Flow).toFixed(2));
      const deviceId = (packet.device || 'ESP32-WATER-01').slice(0, 64);

      let deltaM1 = 0;
      let deltaM2 = 0;
      const hasM1Tot = typeof packet.m1_total === 'number' && Number.isFinite(packet.m1_total);
      const hasM2Tot = typeof packet.m2_total === 'number' && Number.isFinite(packet.m2_total);
      const hasWaterTot = typeof packet.water_total === 'number' && Number.isFinite(packet.water_total);

      if (hasWaterTot && packet.single_sensor) {
        if (lastM1TotalRef.current !== null && packet.water_total! >= lastM1TotalRef.current) {
          deltaM1 = packet.water_total! - lastM1TotalRef.current;
        }
        // Mirror real consumption delta to Motor 2 while running single M1 sensor
        deltaM2 = deltaM1;
      } else if (lastSampleMsRef.current > 0) {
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
      if (hasWaterTot) lastM1TotalRef.current = packet.water_total!;
      else if (hasM1Tot) lastM1TotalRef.current = packet.m1_total!;
      if (hasM2Tot) lastM2TotalRef.current = packet.m2_total!;
      packetCountRef.current += 1;

      const levels = calculateLevels(m1Flow, s.motor1_max_flow_lpm, s.flow_level_steps, s.motor2_level_offset);

      // Arm alarm ONLY after M2 runs above warning threshold (+hysteresis) so
      // idle 0.0 L/min never makes the buzzer ring continuously!
      if (!alarmArmedRef.current && m2Flow > s.motor2_warning_lpm + s.motor2_hysteresis_lpm) {
        alarmArmedRef.current = true;
      }

      const prevAlarm = alarmStateRef.current;
      let nextAlarm = prevAlarm;
      if (!alarmArmedRef.current) {
        nextAlarm = 'NORMAL';
      } else if (m2Flow <= s.motor2_critical_lpm) {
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
          void esp32WifiClient.sendAlarm(true, nextAlarm);
          void webSerialClient.sendCommand({ cmd: 'alarm', active: true, severity: nextAlarm });

          const created = appendAlert({
            motor: 'Motor 2',
            severity: nextAlarm,
            event_type: nextAlarm === 'CRITICAL' ? 'MOTOR2_PIPE_LEAKAGE_CRITICAL' : 'MOTOR2_PIPE_LEAKAGE_WARNING',
            flow_rate_lpm: m2Flow,
            threshold_lpm: threshold,
            message: `PIPE LEAKAGE DETECTED (${nextAlarm}): Motor 2 flow dropped to ${m2Flow.toFixed(1)} L/min (≤ ${threshold} L/min). Check pipeline immediately! Buzzer ON.`,
            buzzer_triggered: 1,
            sms_status: 'pending',
            acknowledged: 0,
            acknowledged_by: null,
            acknowledged_at: null,
            created_at: nowIso,
          });
          void pushAlertToSupabase(created);
          showToast(created);
          refreshAlerts();

          const cooldownMs = s.telegram_cooldown_minutes * 60 * 1000;
          if (nowMs - lastSmsMsRef.current >= cooldownMs || nextAlarm === 'CRITICAL') {
            lastSmsMsRef.current = nowMs;
            void dispatchTelegramAlert({
              message: `🚨 <b>PIPE LEAKAGE DETECTED! (${nextAlarm})</b>\nMotor 2 flow dropped to <b>${m2Flow.toFixed(1)} L/min</b> (limit ≤ ${threshold} L/min).\nPlease inspect the water pipe for leakage immediately.\nBuzzer: ON\nTime: ${new Date().toLocaleTimeString('en-IN', { hour12: true })}`,
              alertId: created.id,
            }).then(() => refreshAlerts());
          }
        } else {
          void esp32WifiClient.sendAlarm(false, 'NORMAL');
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

      // Throttle localStorage history & sample writes to keep UI blazing fast (60fps)
      const shouldPersist = alarmTriggered || nowMs - lastStorageWriteMsRef.current >= 3000;
      let currentHour = getCurrentHourTotals();
      let m1TotalDisplay = hasWaterTot ? Number(packet.water_total!.toFixed(2)) : hasM1Tot ? Number(packet.m1_total!.toFixed(2)) : 0;
      let m2TotalDisplay = packet.single_sensor ? m1TotalDisplay : hasM2Tot ? Number(packet.m2_total!.toFixed(2)) : 0;

      if (shouldPersist) {
        lastStorageWriteMsRef.current = nowMs;
        currentHour = recordHourlySample({
          date: now,
          deltaM1Litres: deltaM1,
          deltaM2Litres: deltaM2,
          m1FlowLpm: m1Flow,
          m2FlowLpm: m2Flow,
          alarmTriggered,
        });
        if (!hasWaterTot && !hasM1Tot) {
          const summary = getHistorySummary();
          m1TotalDisplay = summary.overall.m1_litres;
          if (!packet.single_sensor && !hasM2Tot) m2TotalDisplay = summary.overall.m2_litres;
        }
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
          system_status: nextAlarm,
          buzzer_active: nextAlarm !== 'NORMAL' || packet.buzzer ? 1 : 0,
          recorded_at: nowIso,
        });
      }

      const totalConsumptionDisplay = hasWaterTot && packet.single_sensor
        ? Number(packet.water_total!.toFixed(2))
        : Number((m1TotalDisplay + m2TotalDisplay).toFixed(2));
      const systemStatus: SystemStatus = nextAlarm;

      setChartPoints((prev) => {
        const next = [...prev, { time: formatTime(nowIso), m1Flow, m2Flow, totalFlow }];
        return next.length > 40 ? next.slice(next.length - 40) : next;
      });

      setSerial((prev) => ({
        ...prev,
        connected: true,
        lastPacketAt: nowIso,
        packetsReceived: packetCountRef.current,
        lastError: null,
      }));

      const nextState: LiveTelemetryState = {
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
        totalConsumptionLitres: totalConsumptionDisplay,
        m1Level: levels.m1Level,
        m2Level: levels.m2Level,
        levelSteps: s.flow_level_steps,
        motor2LevelOffset: s.motor2_level_offset,
        motor1MaxFlowLpm: s.motor1_max_flow_lpm,
        motor2MaxFlowLpm: s.motor2_max_flow_lpm,
        motor2WarningLpm: s.motor2_warning_lpm,
        motor2CriticalLpm: s.motor2_critical_lpm,
        buzzerActive: nextAlarm !== 'NORMAL' || Boolean(packet.buzzer),
        m1RelayOn: packet.m1_relay,
        m2RelayOn: packet.m2_relay,
        alarmMuted: packet.alarm_muted,
        gpm: packet.gpm ?? null,
        vibEvents: packet.vib_events ?? null,
        singleSensorMode: Boolean(packet.single_sensor),
        packetsReceived: packetCountRef.current,
        lastUpdatedAt: nowIso,
        currentHourLitres: currentHour,
      };
      setTelemetry(nextState);
      void pushTelemetryToSupabase(nextState);
    },
    [refreshAlerts, showToast]
  );

  const resetConnectionRefs = () => {
    lastSampleMsRef.current = 0;
    lastM1TotalRef.current = null;
    lastM2TotalRef.current = null;
    alarmArmedRef.current = false;
    alarmStateRef.current = 'NORMAL';
  };

  const connectWifi = useCallback(
    async (ipInput: string) => {
      // Cleanly disconnect USB if active before switching to Wi-Fi IP
      if (webSerialClient.isConnected()) {
        await webSerialClient.disconnect();
      }
      resetConnectionRefs();
      setSavedIp(ipInput.trim());

      await esp32WifiClient.connect(ipInput, {
        onPacket: handlePacket,
        onStatus: handleWifiStatus,
        onDisconnect: (reason) => {
          resetConnectionRefs();
          setSerial((prev) => ({
            ...prev,
            connected: false,
            mode: 'none',
            ipAddress: null,
            portPath: null,
            latencyMs: null,
            lastError: reason ?? 'Lost Wi-Fi connection to ESP32.',
          }));
          setTelemetry(buildOfflineTelemetry());
        },
      });
    },
    [handlePacket, handleWifiStatus]
  );

  const connectUsb = useCallback(
    async (baudOverride?: number, reusePaired = false) => {
      if (esp32WifiClient.isConnected()) {
        esp32WifiClient.disconnect();
      }
      resetConnectionRefs();

      const baud = baudOverride ?? getInternalSettings().serial_baud_rate;
      await webSerialClient.connect(
        baud,
        {
          onPacket: handlePacket,
          onDiagnostics: handleSerialDiagnostics,
          onDisconnect: (reason) => {
            resetConnectionRefs();
            setSerial((prev) => ({
              ...prev,
              connected: false,
              mode: 'none',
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
    [handlePacket, handleSerialDiagnostics]
  );

  const disconnectAll = useCallback(async () => {
    esp32WifiClient.disconnect();
    await webSerialClient.disconnect();
    resetConnectionRefs();
    setSerial((prev) => ({
      ...prev,
      connected: false,
      mode: 'none',
      ipAddress: null,
      portPath: null,
      latencyMs: null,
      lastError: null,
    }));
    setTelemetry(buildOfflineTelemetry());
  }, []);

  const turnOffAlarm = useCallback(async (): Promise<string> => {
    // Disarm & reset web alarm immediately so blinking + beep stop right now!
    alarmArmedRef.current = false;
    alarmStateRef.current = 'NORMAL';
    setToastAlert(null);
    setTelemetry((prev) => ({
      ...prev,
      systemStatus: prev.hardwareConnected ? 'NORMAL' : 'OFFLINE',
      buzzerActive: false,
      alarmMuted: true,
    }));

    const wifiOk = (await esp32WifiClient.sendAlarm(false, 'NORMAL')) || (await esp32WifiClient.sendMute(true));
    const usbOk =
      !wifiOk &&
      ((await webSerialClient.sendCommand({ cmd: 'alarm', active: false, severity: 'NORMAL' })) ||
        (await webSerialClient.sendCommand({ cmd: 'mute', state: true })));

    // Also silence active alerts in local log so notification badge clears
    const res = getAlerts(undefined, 100);
    if (res.unacknowledgedCount > 0) {
      for (const a of res.alerts) {
        if (!a.acknowledged && (a.severity === 'WARNING' || a.severity === 'CRITICAL')) {
          a.acknowledged = 1;
          a.acknowledged_by = 'dashboard';
          a.acknowledged_at = new Date().toISOString();
        }
      }
      try {
        window.localStorage.setItem('aquapulse_alerts_v1', JSON.stringify(res.alerts));
      } catch {
        // ignore
      }
      refreshAlerts();
    }

    if (wifiOk) return 'Alarm OFF — ESP32 buzzer silenced over Wi-Fi IP.';
    if (usbOk) return 'Alarm OFF — ESP32 buzzer silenced over USB Serial.';
    return 'Dashboard alarm turned OFF & silenced.';
  }, [refreshAlerts]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  return {
    telemetry,
    serial,
    savedIp,
    soundEnabled,
    setSoundEnabled,
    chartPoints,
    latestAlerts,
    unackedCount,
    toastAlert,
    webSerialSupported: isWebSerialSupported(),
    connectWifi,
    connectUsb,
    disconnectUsb: disconnectAll,
    turnOffAlarm,
    resetEsp32Usb: () => webSerialClient.pulseReset(),
    dismissToast: () => setToastAlert(null),
    refreshAlerts,
    refreshBootstrap: refreshSettingsView,
  };
}
