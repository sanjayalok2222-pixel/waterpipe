import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { AlertRecord, LiveTelemetryState, SerialStatusInfo, TelemetrySample } from '../types';

const INITIAL_TELEMETRY: LiveTelemetryState = {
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
  levelSteps: 30,
  motor2LevelOffset: 5,
  motor1MaxFlowLpm: 150,
  motor2MaxFlowLpm: 150,
  motor2WarningLpm: 60,
  motor2CriticalLpm: 20,
  buzzerActive: false,
  packetsReceived: 0,
  lastUpdatedAt: null,
  currentHourLitres: {
    hourBucket: '',
    m1Litres: 0,
    m2Litres: 0,
    totalLitres: 0,
  },
};

const INITIAL_SERIAL: SerialStatusInfo = {
  connected: false,
  portPath: null,
  baudRate: 115200,
  autoConnect: true,
  lastError: null,
  lastPacketAt: null,
  packetsReceived: 0,
};

export interface LiveDataPoint {
  time: string;
  m1Flow: number;
  m2Flow: number;
  totalFlow: number;
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString('en-IN', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function useTelemetry() {
  const [telemetry, setTelemetry] = useState<LiveTelemetryState>(INITIAL_TELEMETRY);
  const [serial, setSerial] = useState<SerialStatusInfo>(INITIAL_SERIAL);
  const [wsConnected, setWsConnected] = useState(false);
  const [chartPoints, setChartPoints] = useState<LiveDataPoint[]>([]);
  const [latestAlerts, setLatestAlerts] = useState<AlertRecord[]>([]);
  const [unackedCount, setUnackedCount] = useState(0);
  const [toastAlert, setToastAlert] = useState<AlertRecord | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const refreshAlerts = useCallback(async () => {
    try {
      const res = await api.getAlerts(undefined, 25);
      setLatestAlerts(res.alerts);
      setUnackedCount(res.unacknowledgedCount);
    } catch {
      // ignore transient network failure
    }
  }, []);

  const pushPoint = useCallback((m1: number, m2: number, iso: string) => {
    setChartPoints((prev) => {
      const next = [...prev, { time: formatTime(iso), m1Flow: m1, m2Flow: m2, totalFlow: Number((m1 + m2).toFixed(2)) }];
      return next.length > 60 ? next.slice(next.length - 60) : next;
    });
  }, []);

  const bootstrap = useCallback(async () => {
    try {
      const [live, recent] = await Promise.all([api.getLiveTelemetry(), api.getRecentSamples(60)]);
      setTelemetry(live.telemetry);
      setSerial(live.serial);
      setChartPoints(
        recent.samples.map((s: TelemetrySample) => ({
          time: formatTime(s.recorded_at),
          m1Flow: s.m1_flow_lpm,
          m2Flow: s.m2_flow_lpm,
          totalFlow: s.total_flow_lpm,
        }))
      );
      await refreshAlerts();
    } catch {
      // backend may still be starting
    }
  }, [refreshAlerts]);

  useEffect(() => {
    void bootstrap();

    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let unmounted = false;

    const connect = () => {
      if (unmounted) return;
      const explicitWs = (import.meta.env.VITE_WS_URL ?? '').trim();
      const apiBase = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');
      let url: string;
      if (explicitWs) {
        url = explicitWs;
      } else if (apiBase) {
        url = `${apiBase.replace(/^http/, 'ws')}/ws`;
      } else {
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        url = `${protocol}//${window.location.host}/ws`;
      }

      ws = new WebSocket(url);

      ws.onopen = () => {
        if (!unmounted) setWsConnected(true);
      };

      ws.onclose = () => {
        if (!unmounted) {
          setWsConnected(false);
          reconnectTimer = window.setTimeout(connect, 2500);
        }
      };

      ws.onerror = () => {
        ws?.close();
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as { type: string; payload: unknown };
          if (msg.type === 'snapshot') {
            const snap = msg.payload as { telemetry: LiveTelemetryState; serial: SerialStatusInfo };
            setTelemetry(snap.telemetry);
            setSerial(snap.serial);
          } else if (msg.type === 'telemetry') {
            const next = msg.payload as LiveTelemetryState;
            setTelemetry(next);
            if (next.hardwareConnected && next.m1FlowLpm !== null && next.m2FlowLpm !== null && next.lastUpdatedAt) {
              pushPoint(next.m1FlowLpm, next.m2FlowLpm, next.lastUpdatedAt);
            }
          } else if (msg.type === 'serial_status') {
            setSerial(msg.payload as SerialStatusInfo);
          } else if (msg.type === 'alert') {
            const alert = msg.payload as AlertRecord;
            setLatestAlerts((prev) => {
              const filtered = prev.filter((a) => a.id !== alert.id);
              return [alert, ...filtered].slice(0, 25);
            });
            void refreshAlerts();
            if (alert.severity === 'WARNING' || alert.severity === 'CRITICAL') {
              if (!alert.acknowledged) {
                setToastAlert(alert);
                if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
                toastTimerRef.current = window.setTimeout(() => setToastAlert(null), 9000);
              }
            }
          }
        } catch {
          // ignore malformed WS frame
        }
      };
    };

    connect();

    return () => {
      unmounted = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      ws?.close();
    };
  }, [bootstrap, pushPoint, refreshAlerts]);

  return {
    telemetry,
    serial,
    wsConnected,
    chartPoints,
    latestAlerts,
    unackedCount,
    toastAlert,
    dismissToast: () => setToastAlert(null),
    refreshAlerts,
    refreshBootstrap: bootstrap,
  };
}
