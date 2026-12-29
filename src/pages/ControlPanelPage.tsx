import { useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  BellOff,
  BellRing,
  CheckCircle2,
  Cpu,
  Database,
  Globe,
  Loader2,
  Power,
  RotateCcw,
  Sliders,
  Terminal,
  Trash2,
  Unplug,
  Usb,
  Volume2,
  Wifi,
} from 'lucide-react';
import { api } from '../api';
import { StatusBadge } from '../components/StatusBadge';
import { getInternalSettings } from '../services/localStore';
import {
  clearSupabaseKey,
  getSupabaseConfig,
  saveSupabaseConfig,
  testSupabaseConnection,
} from '../services/supabaseClient';
import type { LiveTelemetryState, SerialStatusInfo } from '../types';

interface ControlPanelPageProps {
  telemetry: LiveTelemetryState;
  serial: SerialStatusInfo;
  savedIp: string;
  webSerialSupported: boolean;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onConnectWifi: (ip: string) => Promise<void>;
  onConnectUsb: () => Promise<void>;
  onDisconnect: () => Promise<void>;
  onSettingsChanged: () => void;
}

export function ControlPanelPage({
  telemetry,
  serial,
  savedIp,
  webSerialSupported,
  soundEnabled,
  onToggleSound,
  onConnectWifi,
  onConnectUsb,
  onDisconnect,
  onSettingsChanged,
}: ControlPanelPageProps) {
  const initial = getInternalSettings();
  const initialSb = getSupabaseConfig();
  const [ipInput, setIpInput] = useState(savedIp || '192.168.4.1');
  const [sbUrl, setSbUrl] = useState(initialSb.url);
  const [sbKey, setSbKey] = useState('');
  const [sbKeySaved, setSbKeySaved] = useState(Boolean(initialSb.anonKey));
  const [m1Max, setM1Max] = useState(String(initial.motor1_max_flow_lpm));
  const [m2Max, setM2Max] = useState(String(initial.motor2_max_flow_lpm));
  const [m2Warn, setM2Warn] = useState(String(initial.motor2_warning_lpm));
  const [m2Crit, setM2Crit] = useState(String(initial.motor2_critical_lpm));
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const runAction = async (key: string, fn: () => Promise<string>) => {
    setBusy(key);
    setNotice(null);
    try {
      const msg = await fn();
      setNotice({ kind: 'ok', text: msg });
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Action failed' });
    } finally {
      setBusy(null);
    }
  };

  const handleIpConnect = (e: FormEvent) => {
    e.preventDefault();
    void runAction('wifi', async () => {
      await onConnectWifi(ipInput.trim());
      return `Connected live to ESP32 at ${ipInput.trim()}!`;
    });
  };

  const handleSyncThresholds = (e: FormEvent) => {
    e.preventDefault();
    void runAction('config', async () => {
      const res = await api.updateSettings({
        motor1_max_flow_lpm: Number(m1Max),
        motor2_max_flow_lpm: Number(m2Max),
        motor2_warning_lpm: Number(m2Warn),
        motor2_critical_lpm: Number(m2Crit),
      });
      onSettingsChanged();
      return res.syncedToHardware
        ? 'Thresholds saved and synced LIVE to ESP32!'
        : 'Thresholds saved locally. Connect ESP32 to push live.';
    });
  };

  const m1On = telemetry.m1RelayOn ?? null;
  const m2On = telemetry.m2RelayOn ?? null;
  const rawLines = serial.lastRawLines ?? [];
  const connected = serial.connected;
  const live = telemetry.hardwareConnected;

  return (
    <div className="animate-fade-in space-y-6">
      {notice && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs ${
            notice.kind === 'ok'
              ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
              : 'border-red-500/40 bg-red-950/30 text-red-200'
          }`}
        >
          {notice.kind === 'ok' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {/* 1. Connection Bridge Card */}
      <section className="panel-card rounded-2xl p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Wifi className="h-5 w-5 text-cyan-400" />
            <div>
              <h2 className="text-base font-bold text-slate-100">ESP32 Connection Manager</h2>
              <p className="text-xs text-slate-400">
                Connect directly via Wi-Fi IP Address or USB Serial cable for full live control.
              </p>
            </div>
          </div>
          <StatusBadge status={telemetry.systemStatus} size="sm" />
        </div>

        <form onSubmit={handleIpConnect} className="flex flex-col gap-2.5 sm:flex-row">
          <div className="relative flex-1">
            <Globe className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-cyan-400" />
            <input
              type="text"
              value={ipInput}
              onChange={(e) => setIpInput(e.target.value)}
              placeholder="192.168.1.45 or 192.168.4.1"
              className="w-full rounded-xl border border-slate-700 bg-[#070d18] py-2.5 pr-4 pl-10 font-mono text-sm text-slate-100 placeholder-slate-500 focus:border-cyan-500/70 focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => setIpInput('192.168.4.1')}
            className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-mono text-slate-300 hover:bg-slate-800"
          >
            AP 192.168.4.1
          </button>
          <button
            type="submit"
            disabled={busy !== null}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-teal-500 px-5 py-2.5 text-xs font-bold text-slate-950 hover:brightness-110 disabled:opacity-50"
          >
            {busy === 'wifi' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wifi className="h-4 w-4" />}
            Connect IP
          </button>
          <button
            type="button"
            onClick={() =>
              void runAction('usb', async () => {
                await onConnectUsb();
                return 'USB Serial port opened — awaiting ESP32 packets.';
              })
            }
            disabled={busy !== null || !webSerialSupported}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-cyan-500/35 bg-cyan-500/12 px-4 py-2.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-40"
          >
            <Usb className="h-4 w-4" />
            USB Serial
          </button>
          {connected && (
            <button
              type="button"
              onClick={() =>
                void runAction('disc', async () => {
                  await onDisconnect();
                  return 'Disconnected from ESP32.';
                })
              }
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-red-500/40 bg-red-500/15 px-4 py-2.5 text-xs font-semibold text-red-200 hover:bg-red-500/25"
            >
              <Unplug className="h-4 w-4" />
              Disconnect
            </button>
          )}
        </form>

        {/* Live Telemetry Diagnostics Strip */}
        <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl border border-slate-800 bg-[#080f1a] p-3.5 text-xs sm:grid-cols-3 lg:grid-cols-6">
          <div>
            <div className="text-[10px] text-slate-500 uppercase">Link Mode</div>
            <div className="mt-0.5 font-mono font-semibold text-slate-200">
              {serial.mode === 'wifi' ? 'Wi-Fi IP' : serial.mode === 'usb' ? 'USB Serial' : 'Offline'}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-slate-500 uppercase">Device / FW</div>
            <div className="mt-0.5 truncate font-mono font-semibold text-slate-200">
              {telemetry.deviceId ?? '—'}{telemetry.firmwareVersion ? ` v${telemetry.firmwareVersion}` : ''}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-slate-500 uppercase">Latency</div>
            <div className="mt-0.5 font-mono font-semibold text-cyan-300">
              {serial.mode === 'wifi' && serial.latencyMs !== null ? `${serial.latencyMs} ms` : '—'}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-slate-500 uppercase">Packets</div>
            <div className="mt-0.5 font-mono font-semibold text-slate-200">
              {serial.packetsReceived.toLocaleString()}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-slate-500 uppercase">Uptime</div>
            <div className="mt-0.5 font-mono font-semibold text-slate-200">
              {telemetry.uptimeSeconds !== null ? `${telemetry.uptimeSeconds}s` : '—'}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-slate-500 uppercase">Last Error</div>
            <div className={`mt-0.5 truncate font-mono ${serial.lastError ? 'text-amber-300' : 'text-emerald-400'}`}>
              {serial.lastError ? 'Check log' : 'None'}
            </div>
          </div>
        </div>
      </section>

      {/* 2. Dual Motor Relay Controls + Alarm / Buzzer Console */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Motor Pump Relays */}
        <section className="panel-card rounded-2xl p-5 sm:p-6">
          <div className="mb-4 flex items-center gap-2.5">
            <Power className="h-5 w-5 text-cyan-400" />
            <div>
              <h2 className="text-base font-bold text-slate-100">Motor Pump Relay Controls</h2>
              <p className="text-xs text-slate-400">
                Directly switch ESP32 GPIO 32 (Motor 1) &amp; GPIO 33 (Motor 2) pump relays.
              </p>
            </div>
          </div>

          <div className="space-y-3">
            {/* Motor 1 */}
            <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#080f1a] p-4">
              <div>
                <div className="text-sm font-semibold text-slate-100">Motor 1 — Primary Pump</div>
                <div className="mt-0.5 font-mono text-xs text-cyan-300">
                  Flow: {telemetry.m1FlowLpm === null ? '--' : telemetry.m1FlowLpm.toFixed(1)} L/min · Relay:{' '}
                  <span className={m1On === null ? 'text-slate-400' : m1On ? 'text-emerald-300' : 'text-red-300'}>
                    {m1On === null ? 'UNKNOWN' : m1On ? 'ON' : 'OFF'}
                  </span>
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={!live || busy !== null}
                  onClick={() => void runAction('m1on', async () => (await api.setMotorRelay(1, true)).message)}
                  className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2 text-xs font-bold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-40"
                >
                  ON
                </button>
                <button
                  type="button"
                  disabled={!live || busy !== null}
                  onClick={() => void runAction('m1off', async () => (await api.setMotorRelay(1, false)).message)}
                  className="rounded-lg border border-red-500/40 bg-red-500/15 px-3.5 py-2 text-xs font-bold text-red-200 hover:bg-red-500/25 disabled:opacity-40"
                >
                  OFF
                </button>
              </div>
            </div>

            {/* Motor 2 */}
            <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#080f1a] p-4">
              <div>
                <div className="text-sm font-semibold text-slate-100">Motor 2 — Secondary Pump</div>
                <div className="mt-0.5 font-mono text-xs text-teal-300">
                  Flow: {telemetry.m2FlowLpm === null ? '--' : telemetry.m2FlowLpm.toFixed(1)} L/min · Relay:{' '}
                  <span className={m2On === null ? 'text-slate-400' : m2On ? 'text-emerald-300' : 'text-red-300'}>
                    {m2On === null ? 'UNKNOWN' : m2On ? 'ON' : 'OFF'}
                  </span>
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={!live || busy !== null}
                  onClick={() => void runAction('m2on', async () => (await api.setMotorRelay(2, true)).message)}
                  className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2 text-xs font-bold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-40"
                >
                  ON
                </button>
                <button
                  type="button"
                  disabled={!live || busy !== null}
                  onClick={() => void runAction('m2off', async () => (await api.setMotorRelay(2, false)).message)}
                  className="rounded-lg border border-red-500/40 bg-red-500/15 px-3.5 py-2 text-xs font-bold text-red-200 hover:bg-red-500/25 disabled:opacity-40"
                >
                  OFF
                </button>
              </div>
            </div>
          </div>

          {!live && (
            <p className="mt-3 text-[11px] text-slate-500">
              Connect your ESP32 above to enable real-time Motor 1 &amp; Motor 2 pump relay switching.
            </p>
          )}
        </section>

        {/* Buzzer & Alarm Control */}
        <section className="panel-card rounded-2xl p-5 sm:p-6">
          <div className="mb-4 flex items-center gap-2.5">
            <BellRing className="h-5 w-5 text-amber-400" />
            <div>
              <h2 className="text-base font-bold text-slate-100">Buzzer &amp; Warning Alarm Controls</h2>
              <p className="text-xs text-slate-400">
                Test, silence, or override the ESP32 physical buzzer (GPIO 25) and OLED warning display.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              disabled={!live || busy !== null}
              onClick={() => void runAction('buzz', async () => (await api.testBuzzer(1500)).message)}
              className="flex items-center justify-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/15 py-3 text-xs font-bold text-amber-200 hover:bg-amber-500/25 disabled:opacity-40"
            >
              <Volume2 className="h-4 w-4" />
              Test ESP32 Buzzer (1.5s)
            </button>

            <button
              type="button"
              disabled={!live || busy !== null}
              onClick={() =>
                void runAction('mute', async () => (await api.setAlarmMute(!telemetry.alarmMuted)).message)
              }
              className="flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-900 py-3 text-xs font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-40"
            >
              <BellOff className="h-4 w-4 text-cyan-400" />
              {telemetry.alarmMuted ? 'Unmute ESP32 Buzzer' : 'Silence ESP32 Buzzer'}
            </button>

            <button
              type="button"
              disabled={!live || busy !== null}
              onClick={() =>
                void runAction('warnOn', async () => (await api.setRemoteAlarm(true, 'WARNING')).message)
              }
              className="flex items-center justify-center gap-2 rounded-xl border border-red-500/35 bg-red-500/12 py-3 text-xs font-semibold text-red-200 hover:bg-red-500/20 disabled:opacity-40"
            >
              <AlertTriangle className="h-4 w-4" />
              Trigger Warning Test
            </button>

            <button
              type="button"
              disabled={!live || busy !== null}
              onClick={() =>
                void runAction('warnOff', async () => (await api.setRemoteAlarm(false, 'NORMAL')).message)
              }
              className="flex items-center justify-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/12 py-3 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-40"
            >
              <CheckCircle2 className="h-4 w-4" />
              Clear Remote Alarm
            </button>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-3 text-xs">
            <span className="text-slate-400">
              Web Browser Alarm Sound:{' '}
              <strong className={soundEnabled ? 'text-emerald-300' : 'text-slate-500'}>
                {soundEnabled ? 'ON' : 'MUTED'}
              </strong>
            </span>
            <button
              type="button"
              onClick={onToggleSound}
              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-[11px] font-medium text-slate-200 hover:bg-slate-800"
            >
              Toggle Sound
            </button>
          </div>
        </section>
      </div>

      {/* 3. Live Threshold Sync + Maintenance */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <form onSubmit={handleSyncThresholds} className="panel-card rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <Sliders className="h-5 w-5 text-cyan-400" />
            <div>
              <h2 className="text-base font-bold text-slate-100">Quick Threshold Sync</h2>
              <p className="text-xs text-slate-400">
                Adjust Motor 1/2 capacities and Motor 2 warning limit — syncs immediately to ESP32.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-slate-300">M1 Max (L/min)</label>
              <input
                type="number"
                value={m1Max}
                onChange={(e) => setM1Max(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-[#080f1a] px-3 py-2 font-mono text-sm text-slate-100 focus:border-cyan-500/60 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-300">M2 Max (L/min)</label>
              <input
                type="number"
                value={m2Max}
                onChange={(e) => setM2Max(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-[#080f1a] px-3 py-2 font-mono text-sm text-slate-100 focus:border-cyan-500/60 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-amber-300">M2 Warning (≤ L/min)</label>
              <input
                type="number"
                value={m2Warn}
                onChange={(e) => setM2Warn(e.target.value)}
                className="w-full rounded-xl border border-amber-500/40 bg-[#080f1a] px-3 py-2 font-mono text-sm text-amber-200 focus:border-amber-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-red-300">M2 Critical (≤ L/min)</label>
              <input
                type="number"
                value={m2Crit}
                onChange={(e) => setM2Crit(e.target.value)}
                className="w-full rounded-xl border border-red-500/40 bg-[#080f1a] px-3 py-2 font-mono text-sm text-red-200 focus:border-red-400 focus:outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={busy !== null}
            className="w-full rounded-xl bg-gradient-to-r from-cyan-500 to-teal-500 py-2.5 text-xs font-bold text-slate-950 hover:brightness-110 disabled:opacity-50"
          >
            Save &amp; Sync Thresholds to ESP32
          </button>
        </form>

        {/* System Console & Maintenance */}
        <section className="panel-card rounded-2xl p-5 sm:p-6 flex flex-col justify-between gap-4">
          <div>
            <div className="mb-3 flex items-center gap-2.5">
              <Terminal className="h-5 w-5 text-emerald-400" />
              <div>
                <h2 className="text-base font-bold text-slate-100">Live ESP32 Data Console</h2>
                <p className="text-xs text-slate-400">Raw JSON / Serial responses received from hardware.</p>
              </div>
            </div>
            <pre className="h-32 overflow-y-auto rounded-xl border border-slate-800 bg-[#050a12] p-3 font-mono text-[11px] leading-relaxed text-emerald-300/90 whitespace-pre-wrap break-all">
              {rawLines.length > 0 ? rawLines.join('\n') : 'No live packets received yet. Connect ESP32 above.'}
            </pre>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!live || busy !== null}
              onClick={() => void runAction('reset', async () => (await api.resetEsp32Totals()).message)}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-40"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset ESP32 Totalizer
            </button>
            <button
              type="button"
              onClick={() =>
                void runAction('clear', async () => {
                  api.clearBrowserHistory();
                  onSettingsChanged();
                  return 'Local browser history & alerts cleared.';
                })
              }
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-red-500/35 bg-red-500/12 px-3 py-2 text-xs font-semibold text-red-200 hover:bg-red-500/20"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear Browser History
            </button>
          </div>
          {serial.lastError && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-950/30 px-3 py-2 text-[11px] text-amber-200">
              <Cpu className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
              <span>{serial.lastError}</span>
            </div>
          )}
        </section>
      </div>
      {/* 4. Supabase Cloud Backend */}
      <section className="panel-card rounded-2xl p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Database className="h-5 w-5 text-emerald-400" />
            <div>
              <h2 className="text-base font-bold text-slate-100">Supabase Cloud Backend (Live Sync)</h2>
              <p className="text-xs text-slate-400">
                Store ESP32 readings, hourly history, alerts &amp; relay commands permanently in Supabase and sync across phones &amp; PCs.
              </p>
            </div>
          </div>
          <span
            className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
              sbKeySaved
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-amber-500/40 bg-amber-500/15 text-amber-300'
            }`}
          >
            {sbKeySaved ? 'KEY CONFIGURED' : 'API KEY NEEDED'}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs text-slate-300">Supabase Project URL</label>
            <input
              type="text"
              value={sbUrl}
              onChange={(e) => setSbUrl(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-[#080f1a] px-3 py-2 font-mono text-xs text-slate-100 focus:border-emerald-500/60 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-300">
              Anon Public / Publishable API Key (<code className="text-cyan-300">eyJ...</code> or <code className="text-cyan-300">sb_publishable_...</code>)
            </label>
            <input
              type="password"
              value={sbKey}
              onChange={(e) => setSbKey(e.target.value)}
              placeholder={sbKeySaved ? 'Saved — leave blank to keep existing key' : 'Paste from Supabase → Project Settings → API Keys'}
              className="w-full rounded-xl border border-slate-700 bg-[#080f1a] px-3 py-2 font-mono text-xs text-slate-100 placeholder-slate-500 focus:border-emerald-500/60 focus:outline-none"
            />
          </div>
        </div>

        <p className="mt-2.5 text-[11px] leading-relaxed text-slate-400">
          Note: <code className="text-slate-200">gbuudacrywivaumeadkz</code> is your Project ID. Copy the full <strong className="text-slate-200">anon public</strong> key from{' '}
          <strong className="text-slate-200">Supabase Dashboard → Project Settings → API Keys</strong>, and run{' '}
          <code className="text-cyan-300">supabase/schema.sql</code> once in the SQL Editor.
        </p>

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() =>
              void runAction('sbSave', async () => {
                saveSupabaseConfig(sbUrl, sbKey || getSupabaseConfig().anonKey);
                setSbKey('');
                setSbKeySaved(Boolean(getSupabaseConfig().anonKey));
                const check = await testSupabaseConnection();
                if (!check.ok) throw new Error(check.message);
                return check.message;
              })
            }
            className="rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 px-4 py-2 text-xs font-bold text-slate-950 hover:brightness-110 disabled:opacity-50"
          >
            Save &amp; Connect Supabase
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() =>
              void runAction('sbTest', async () => {
                const check = await testSupabaseConnection();
                if (!check.ok) throw new Error(check.message);
                return check.message;
              })
            }
            className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
          >
            Test Connection
          </button>
          {sbKeySaved && (
            <button
              type="button"
              onClick={() => {
                clearSupabaseKey();
                setSbKeySaved(false);
                setNotice({ kind: 'ok', text: 'Saved Supabase API key cleared from this browser.' });
              }}
              className="rounded-xl border border-red-500/35 bg-red-500/12 px-3.5 py-2 text-xs font-semibold text-red-200 hover:bg-red-500/20"
            >
              Clear Key
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
