import { useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  Bell,
  BellOff,
  CheckCircle2,
  Clock3,
  Droplets,
  Gauge,
  Power,
  Sliders,
  Volume2,
  Waves,
} from 'lucide-react';
import { api } from '../api';
import { EmptyHardwareState } from '../components/EmptyHardwareState';
import { FlowGauge } from '../components/FlowGauge';
import { LevelIndicator } from '../components/LevelIndicator';
import { LiveChart } from '../components/LiveChart';
import { StatusBadge } from '../components/StatusBadge';
import type { LiveDataPoint } from '../hooks/useTelemetry';
import type { AlertRecord, LiveTelemetryState, SerialStatusInfo } from '../types';

interface DashboardPageProps {
  telemetry: LiveTelemetryState;
  serial: SerialStatusInfo;
  savedIp: string;
  chartPoints: LiveDataPoint[];
  latestAlerts: AlertRecord[];
  onConnectWifi: (ip: string) => Promise<void>;
  onConnectUsb: (baudRate?: number) => void;
  onResetEsp32?: () => void;
  onTurnOffAlarm: () => Promise<string>;
  onDisconnectUsb: () => void;
  onGoToSettings: () => void;
  onGoToControl: () => void;
  onGoToHistory: () => void;
  onGoToAlerts: () => void;
}

export function DashboardPage({
  telemetry,
  serial,
  savedIp,
  chartPoints,
  latestAlerts,
  onConnectWifi,
  onConnectUsb,
  onResetEsp32,
  onTurnOffAlarm,
  onDisconnectUsb,
  onGoToSettings,
  onGoToControl,
  onGoToHistory,
  onGoToAlerts,
}: DashboardPageProps) {
  const [actionMsg, setActionMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busyBtn, setBusyBtn] = useState(false);

  const runQuickAction = (fn: () => Promise<string>) => {
    setBusyBtn(true);
    setActionMsg(null);
    void fn()
      .then((msg) => setActionMsg({ ok: true, text: msg }))
      .catch((err) => setActionMsg({ ok: false, text: err instanceof Error ? err.message : 'Action failed' }))
      .finally(() => setBusyBtn(false));
  };
  const m2Status =
    !telemetry.hardwareConnected
      ? 'OFFLINE'
      : telemetry.m2FlowLpm !== null && telemetry.m2FlowLpm <= telemetry.motor2CriticalLpm
        ? 'CRITICAL'
        : telemetry.m2FlowLpm !== null && telemetry.m2FlowLpm <= telemetry.motor2WarningLpm
          ? 'WARNING'
          : 'NORMAL';

  const m1Status = telemetry.hardwareConnected ? 'NORMAL' : 'OFFLINE';

  return (
    <div className="animate-fade-in space-y-6">
      {telemetry.hardwareConnected ? (
        <div className="panel-card mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border-emerald-500/40 bg-emerald-950/20 px-5 py-3">
          <div className="flex items-center gap-3 text-xs">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.9)]" />
            <span className="font-bold tracking-wider text-emerald-300 uppercase">CONNECTED</span>
            <span className="font-mono text-slate-200">
              {serial.mode === 'wifi' ? `Wi-Fi IP: ${serial.portPath}` : `USB Serial: ${serial.portPath ?? 'ESP32'}`}
            </span>
            <span className="hidden text-slate-400 sm:inline">
              · Packets: {telemetry.packetsReceived.toLocaleString()}
              {serial.mode === 'wifi' && serial.latencyMs !== null ? ` · ${serial.latencyMs}ms` : ''}
            </span>
          </div>
          <button
            type="button"
            onClick={onDisconnectUsb}
            className="rounded-lg border border-red-500/35 bg-red-500/12 px-3 py-1 text-[11px] font-semibold text-red-200 transition hover:bg-red-500/20"
          >
            Disconnect
          </button>
        </div>
      ) : (
        <EmptyHardwareState
          serial={serial}
          savedIp={savedIp}
          onConnectWifi={onConnectWifi}
          onConnectUsb={onConnectUsb}
          onResetEsp32={onResetEsp32}
          onDisconnect={onDisconnectUsb}
          onGoToSettings={onGoToSettings}
        />
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {/* Combined Flow Rate */}
        <div className="panel-card rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              Total Flow Rate
            </span>
            <Waves className="h-4 w-4 text-cyan-400" />
          </div>
          <div className="mt-3 font-mono text-2xl font-bold text-slate-100 tabular-nums">
            {telemetry.totalFlowLpm === null ? '--' : telemetry.totalFlowLpm.toFixed(1)}
            <span className="ml-1 text-xs font-medium text-slate-400">L/min</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {telemetry.gpm !== null && telemetry.gpm !== undefined
              ? `GPM: ${telemetry.gpm.toFixed(2)} · Vib Events: ${telemetry.vibEvents ?? 0}`
              : 'Combined M1 + M2 live output'}
          </div>
        </div>

        {/* Water Consumption (Litres) */}
        <div className="panel-card rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              Water Consumption
            </span>
            <Droplets className="h-4 w-4 text-sky-400" />
          </div>
          <div className="mt-3 font-mono text-2xl font-bold text-slate-100 tabular-nums">
            {(telemetry.totalConsumptionLitres ?? 0).toFixed(1)}
            <span className="ml-1 text-xs font-medium text-slate-400">L</span>
          </div>
          <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
            <span>This hour: {telemetry.currentHourLitres.totalLitres.toFixed(1)} L</span>
            <button onClick={onGoToHistory} className="text-cyan-400 hover:underline">
              History
            </button>
          </div>
        </div>

        {/* Motor 1 Flow */}
        <div className="panel-card rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              Motor 1 Flow
            </span>
            <Gauge className="h-4 w-4 text-cyan-400" />
          </div>
          <div className="mt-3 font-mono text-2xl font-bold text-cyan-300 tabular-nums">
            {telemetry.m1FlowLpm === null ? '--' : telemetry.m1FlowLpm.toFixed(1)}
            <span className="ml-1 text-xs font-medium text-slate-400">L/min</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Init config: {telemetry.motor1MaxFlowLpm} L/min
          </div>
        </div>

        {/* Motor 2 Flow */}
        <div
          className={`panel-card rounded-2xl p-4 ${
            m2Status === 'CRITICAL'
              ? 'panel-card-critical'
              : m2Status === 'WARNING'
                ? 'panel-card-warning'
                : ''
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              Motor 2 Flow
            </span>
            {m2Status === 'WARNING' || m2Status === 'CRITICAL' ? (
              <AlertTriangle
                className={`h-4 w-4 ${m2Status === 'CRITICAL' ? 'text-red-400' : 'text-amber-400'}`}
              />
            ) : (
              <Gauge className="h-4 w-4 text-teal-400" />
            )}
          </div>
          <div
            className={`mt-3 font-mono text-2xl font-bold tabular-nums ${
              m2Status === 'CRITICAL'
                ? 'text-red-300'
                : m2Status === 'WARNING'
                  ? 'text-amber-300'
                  : 'text-teal-300'
            }`}
          >
            {telemetry.m2FlowLpm === null ? '--' : telemetry.m2FlowLpm.toFixed(1)}
            <span className="ml-1 text-xs font-medium text-slate-400">L/min</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Warn ≤ {telemetry.motor2WarningLpm} L/min · Level −{telemetry.motor2LevelOffset}
          </div>
        </div>

        {/* System Status */}
        <div className="panel-card rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              System Status
            </span>
            <Volume2
              className={`h-4 w-4 ${telemetry.buzzerActive ? 'text-amber-400 animate-pulse' : 'text-slate-500'}`}
            />
          </div>
          <div className="mt-3">
            <StatusBadge status={telemetry.systemStatus} />
          </div>
          <div className="mt-2 text-[11px] text-slate-500">
            Buzzer:{' '}
            <span className={telemetry.buzzerActive ? 'font-semibold text-amber-300' : 'text-slate-400'}>
              {telemetry.buzzerActive ? 'ACTIVE' : 'STANDBY'}
            </span>
            {telemetry.vibEvents !== null && telemetry.vibEvents !== undefined && (
              <span className={telemetry.vibEvents > 0 ? 'ml-1 font-semibold text-amber-300' : 'ml-1'}>
                · Vib: {telemetry.vibEvents}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Dual Motor Detailed Panels with Radial Gauges + Discrete -5 Level Indicators */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {/* Motor 1 Card */}
        <section className="panel-card rounded-2xl p-5 sm:p-6">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.8)]" />
                <h2 className="text-base font-bold text-slate-100">Motor 1 — Primary Line</h2>
              </div>
              <p className="mt-0.5 text-xs text-slate-400">
                Reference baseline: {telemetry.motor1MaxFlowLpm} L/min · Live ESP32 Sensor 1
              </p>
            </div>
            <StatusBadge status={m1Status} size="sm" pulse={false} />
          </div>

          <div className="flex flex-col items-center justify-around gap-6 sm:flex-row">
            <FlowGauge
              value={telemetry.m1FlowLpm}
              max={telemetry.motor1MaxFlowLpm}
              label="Motor 1"
              accentColor="#06b6d4"
              status={m1Status}
            />
            <LevelIndicator
              level={telemetry.m1Level}
              totalLevels={telemetry.levelSteps}
              label="M1 Level"
              accent="cyan"
              status={m1Status}
            />
          </div>

          <div className="mt-5 grid grid-cols-2 gap-3 border-t border-slate-800/80 pt-4 text-xs sm:grid-cols-3">
            <div>
              <div className="text-slate-500">Total Delivered</div>
              <div className="mt-0.5 font-mono font-semibold text-slate-100 tabular-nums">
                {(telemetry.m1TotalLitres ?? 0).toFixed(2)} L
              </div>
            </div>
            <div>
              <div className="text-slate-500">Current Hour</div>
              <div className="mt-0.5 font-mono font-semibold text-cyan-300 tabular-nums">
                {telemetry.currentHourLitres.m1Litres.toFixed(2)} L
              </div>
            </div>
            <div className="col-span-2 sm:col-span-1">
              <div className="text-slate-500">Initial Capacity</div>
              <div className="mt-0.5 font-mono font-semibold text-slate-200 tabular-nums">
                {telemetry.motor1MaxFlowLpm} L/min
              </div>
            </div>
          </div>
        </section>

        {/* Motor 2 Card */}
        <section
          className={`panel-card rounded-2xl p-5 sm:p-6 ${
            m2Status === 'CRITICAL'
              ? 'panel-card-critical'
              : m2Status === 'WARNING'
                ? 'panel-card-warning'
                : ''
          }`}
        >
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span
                  className={`h-2.5 w-2.5 rounded-full ${
                    m2Status === 'CRITICAL'
                      ? 'bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.8)]'
                      : m2Status === 'WARNING'
                        ? 'bg-amber-400 shadow-[0_0_8px_rgba(245,158,11,0.8)]'
                        : 'bg-teal-400 shadow-[0_0_8px_rgba(45,212,191,0.8)]'
                  }`}
                />
                <h2 className="text-base font-bold text-slate-100">Motor 2 — Secondary Line</h2>
                {telemetry.singleSensorMode && (
                  <span className="rounded border border-cyan-500/35 bg-cyan-500/12 px-2 py-0.5 text-[10px] font-semibold text-cyan-300">
                    M1 − 5 L/min
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-slate-400">
                Alarm at ≤ {telemetry.motor2WarningLpm} L/min (Critical ≤ {telemetry.motor2CriticalLpm} L/min)
              </p>
            </div>
            <StatusBadge status={m2Status} size="sm" />
          </div>

          <div className="flex flex-col items-center justify-around gap-6 sm:flex-row">
            <FlowGauge
              value={telemetry.m2FlowLpm}
              max={telemetry.motor2MaxFlowLpm}
              label="Motor 2"
              accentColor="#14b8a6"
              warningThreshold={telemetry.motor2WarningLpm}
              criticalThreshold={telemetry.motor2CriticalLpm}
              status={m2Status}
            />
            <LevelIndicator
              level={telemetry.m2Level}
              totalLevels={telemetry.levelSteps}
              label="M2 Level"
              accent="teal"
              status={m2Status}
              offsetNote={`−${telemetry.motor2LevelOffset} lvls vs M1`}
            />
          </div>

          <div className="mt-5 grid grid-cols-2 gap-3 border-t border-slate-800/80 pt-4 text-xs sm:grid-cols-3">
            <div>
              <div className="text-slate-500">Total Delivered</div>
              <div className="mt-0.5 font-mono font-semibold text-slate-100 tabular-nums">
                {(telemetry.m2TotalLitres ?? 0).toFixed(2)} L
              </div>
            </div>
            <div>
              <div className="text-slate-500">Current Hour</div>
              <div className="mt-0.5 font-mono font-semibold text-teal-300 tabular-nums">
                {telemetry.currentHourLitres.m2Litres.toFixed(2)} L
              </div>
            </div>
            <div className="col-span-2 sm:col-span-1">
              <div className="text-slate-500">Indicator Delta</div>
              <div className="mt-0.5 flex items-center gap-1 font-mono font-semibold text-amber-300 tabular-nums">
                <ArrowDownRight className="h-3.5 w-3.5" />
                {telemetry.motor2LevelOffset} levels lower
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Quick Hardware Control Panel Strip */}
      <section className="panel-card rounded-2xl px-5 py-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs">
            <Power className={`h-4 w-4 ${telemetry.hardwareConnected ? 'text-emerald-400' : 'text-slate-500'}`} />
            <span className="font-semibold text-slate-200">Quick ESP32 Controls</span>
            <span className="hidden text-slate-500 sm:inline">
              {telemetry.hardwareConnected
                ? `· Connected (${serial.mode === 'wifi' ? serial.portPath : 'USB'})`
                : '· Connect ESP32 to send hardware commands'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyBtn}
              onClick={() => runQuickAction(onTurnOffAlarm)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-red-500/90 px-3 py-1.5 text-[11px] font-bold text-white transition hover:bg-red-400 disabled:opacity-50"
            >
              <BellOff className="h-3.5 w-3.5" />
              Turn Off Alarm
            </button>
            <button
              type="button"
              disabled={!telemetry.hardwareConnected || busyBtn}
              onClick={() =>
                runQuickAction(async () => (await api.setMotorRelay(1, !(telemetry.m1RelayOn ?? true))).message)
              }
              className="rounded-lg border border-cyan-500/35 bg-cyan-500/12 px-3 py-1.5 text-[11px] font-semibold text-cyan-200 transition hover:bg-cyan-500/20 disabled:opacity-40"
            >
              M1 Relay: {telemetry.m1RelayOn === undefined ? '—' : telemetry.m1RelayOn ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              disabled={!telemetry.hardwareConnected || busyBtn}
              onClick={() =>
                runQuickAction(async () => (await api.setMotorRelay(2, !(telemetry.m2RelayOn ?? true))).message)
              }
              className="rounded-lg border border-teal-500/35 bg-teal-500/12 px-3 py-1.5 text-[11px] font-semibold text-teal-200 transition hover:bg-teal-500/20 disabled:opacity-40"
            >
              M2 Relay: {telemetry.m2RelayOn === undefined ? '—' : telemetry.m2RelayOn ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              disabled={!telemetry.hardwareConnected || busyBtn}
              onClick={() => runQuickAction(async () => (await api.testBuzzer(1200)).message)}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-500/35 bg-amber-500/12 px-3 py-1.5 text-[11px] font-semibold text-amber-200 transition hover:bg-amber-500/20 disabled:opacity-40"
            >
              <Volume2 className="h-3.5 w-3.5" />
              Buzz Test
            </button>
            <button
              type="button"
              disabled={!telemetry.hardwareConnected || busyBtn}
              onClick={() =>
                runQuickAction(async () => (await api.setAlarmMute(!telemetry.alarmMuted)).message)
              }
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-[11px] font-medium text-slate-200 transition hover:bg-slate-800 disabled:opacity-40"
            >
              <BellOff className="h-3.5 w-3.5" />
              {telemetry.alarmMuted ? 'Unmute' : 'Silence'}
            </button>
            <button
              type="button"
              onClick={onGoToControl}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 text-[11px] font-semibold text-cyan-300 transition hover:bg-slate-700"
            >
              <Sliders className="h-3.5 w-3.5" />
              Full Panel
            </button>
          </div>
        </div>

        {actionMsg && (
          <div
            className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] ${
              actionMsg.ok
                ? 'border-emerald-500/35 bg-emerald-950/30 text-emerald-200'
                : 'border-amber-500/35 bg-amber-950/30 text-amber-200'
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span>{actionMsg.text}</span>
          </div>
        )}
      </section>

      {/* Live Chart + Recent Alert Feed */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <LiveChart
            points={chartPoints}
            warningThreshold={telemetry.motor2WarningLpm}
            maxFlow={Math.max(telemetry.motor1MaxFlowLpm, telemetry.motor2MaxFlowLpm)}
            hardwareConnected={telemetry.hardwareConnected}
          />
        </div>

        <div className="panel-card flex flex-col rounded-2xl p-5">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-amber-400" />
              <h3 className="text-sm font-semibold text-slate-100">Recent Events</h3>
            </div>
            <button
              onClick={onGoToAlerts}
              className="text-xs font-medium text-cyan-400 hover:text-cyan-300"
            >
              View All
            </button>
          </div>

          {latestAlerts.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 py-10 text-center">
              <Clock3 className="mb-2 h-7 w-7 text-slate-600" />
              <p className="text-xs font-medium text-slate-400">No warning events recorded</p>
              <p className="mt-1 max-w-[210px] text-[11px] text-slate-500">
                Alerts appear automatically when Motor 2 drops to ≤ {telemetry.motor2WarningLpm} L/min.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5 overflow-y-auto max-h-[290px] pr-1">
              {latestAlerts.slice(0, 6).map((alert) => (
                <div
                  key={alert.id}
                  className={`rounded-xl border p-3 text-xs ${
                    alert.severity === 'CRITICAL'
                      ? 'border-red-500/30 bg-red-950/25'
                      : alert.severity === 'WARNING'
                        ? 'border-amber-500/30 bg-amber-950/20'
                        : 'border-emerald-500/20 bg-emerald-950/15'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`font-semibold uppercase tracking-wide text-[10px] ${
                        alert.severity === 'CRITICAL'
                          ? 'text-red-300'
                          : alert.severity === 'WARNING'
                            ? 'text-amber-300'
                            : 'text-emerald-300'
                      }`}
                    >
                      {alert.severity} · {alert.motor}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">
                      {new Date(alert.created_at).toLocaleTimeString('en-IN', {
                        hour: '2-digit',
                        minute: '2-digit',
                        hour12: true,
                      })}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-300">{alert.message}</p>
                  <div className="mt-1.5 flex items-center justify-between text-[10px] text-slate-500">
                    <span>SMS: {alert.sms_status}</span>
                    <span>{alert.acknowledged ? 'Acknowledged' : 'Active'}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
