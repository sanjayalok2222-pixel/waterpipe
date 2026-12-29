import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  BellRing,
  CheckCircle2,
  Cpu,
  Database,
  KeyRound,
  RotateCcw,
  Save,
  Send,
  Smartphone,
  Usb,
  Volume2,
} from 'lucide-react';
import { api } from '../api';
import {
  clearSupabaseKey,
  getSupabaseConfig,
  saveSupabaseConfig,
  testSupabaseConnection,
} from '../services/supabaseClient';
import type { AdminSettings, AdminUser, SerialStatusInfo } from '../types';

interface SettingsPageProps {
  user: AdminUser;
  serial: SerialStatusInfo;
  savedIp: string;
  webSerialSupported: boolean;
  onConnectWifi: (ip: string) => Promise<void>;
  onConnectUsb: (baudRate?: number) => Promise<void>;
  onDisconnectUsb: () => Promise<void>;
  onSettingsChanged: () => void;
}

export function SettingsPage({
  user,
  serial,
  savedIp,
  webSerialSupported,
  onConnectWifi,
  onConnectUsb,
  onDisconnectUsb,
  onSettingsChanged,
}: SettingsPageProps) {
  const [settings, setSettings] = useState<AdminSettings | null>(null);
  const [baudRate, setBaudRate] = useState(115200);
  const [ipInput, setIpInput] = useState(savedIp || '192.168.4.1');

  const [m1Max, setM1Max] = useState('150');
  const [m2Max, setM2Max] = useState('150');
  const [m2Warn, setM2Warn] = useState('60');
  const [m2Crit, setM2Crit] = useState('60');
  const [levelSteps, setLevelSteps] = useState('30');
  const [levelOffset, setLevelOffset] = useState('5');
  const [tgEnabled, setTgEnabled] = useState(false);
  const [chatId, setChatId] = useState('');
  const [tgBotToken, setTgBotToken] = useState('');
  const [cooldownMin, setCooldownMin] = useState('5');

  // Supabase backend API key state
  const initSb = getSupabaseConfig();
  const [sbUrl, setSbUrl] = useState(initSb.url);
  const [sbKey, setSbKey] = useState('');
  const [sbKeySaved, setSbKeySaved] = useState(Boolean(initSb.anonKey));

  const [currPass, setCurrPass] = useState('');
  const [newPass, setNewPass] = useState('');

  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const sRes = await api.getSettings();
      setSettings(sRes.settings);
      setM1Max(String(sRes.settings.motor1_max_flow_lpm));
      setM2Max(String(sRes.settings.motor2_max_flow_lpm));
      setM2Warn(String(sRes.settings.motor2_warning_lpm));
      setM2Crit(String(sRes.settings.motor2_critical_lpm));
      setLevelSteps(String(sRes.settings.flow_level_steps));
      setLevelOffset(String(sRes.settings.motor2_level_offset));
      setTgEnabled(sRes.settings.telegram_alerts_enabled);
      setChatId(sRes.settings.telegram_chat_id);
      setCooldownMin(String(sRes.settings.telegram_cooldown_minutes));
      setBaudRate(sRes.settings.serial_baud_rate);
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Failed to load settings' });
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      const payload: Record<string, unknown> = {
        motor1_max_flow_lpm: Number(m1Max),
        motor2_max_flow_lpm: Number(m2Max),
        motor2_warning_lpm: Number(m2Warn),
        motor2_critical_lpm: Number(m2Crit),
        flow_level_steps: Number(levelSteps),
        motor2_level_offset: Number(levelOffset),
        serial_baud_rate: Number(baudRate),
        telegram_alerts_enabled: tgEnabled,
        telegram_chat_id: chatId.trim(),
        telegram_cooldown_minutes: Number(cooldownMin),
      };
      if (tgBotToken.trim()) payload.telegram_bot_token = tgBotToken.trim();

      const res = await api.updateSettings(payload);
      setSettings(res.settings);
      setTgBotToken('');
      setNotice({
        kind: 'ok',
        text: res.syncedToHardware
          ? 'Settings saved and synced to ESP32 over USB Web Serial!'
          : 'Settings saved permanently in browser storage. (Will sync to ESP32 when connected.)',
      });
      onSettingsChanged();
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Failed to save settings' });
    } finally {
      setBusy(false);
    }
  };

  const handleConnectWifi = async () => {
    setBusy(true);
    setNotice(null);
    try {
      await onConnectWifi(ipInput.trim());
      setNotice({ kind: 'ok', text: `Connected live to ESP32 at ${ipInput.trim()}!` });
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Failed to connect to ESP32 IP' });
    } finally {
      setBusy(false);
    }
  };

  const handleConnect = async () => {
    setBusy(true);
    setNotice(null);
    try {
      await onConnectUsb(baudRate);
      setNotice({ kind: 'ok', text: `Connected to ESP32 via Web Serial at ${baudRate} baud!` });
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Web Serial connection cancelled or failed' });
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    try {
      await onDisconnectUsb();
      setNotice({ kind: 'ok', text: 'ESP32 USB connection closed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleTestBuzzer = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await api.testBuzzer(1500);
      setNotice({ kind: 'ok', text: res.message });
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Buzzer test failed' });
    } finally {
      setBusy(false);
    }
  };

  const handleResetTotals = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await api.resetEsp32Totals();
      setNotice({ kind: 'ok', text: res.message });
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Reset command failed' });
    } finally {
      setBusy(false);
    }
  };

  const handleTestTelegram = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await api.sendTestTelegram(chatId.trim() || undefined);
      setNotice({
        kind: res.status === 'sent' ? 'ok' : 'err',
        text: `Telegram result: ${res.status.toUpperCase()} — ${res.providerResponse}`,
      });
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Telegram test failed' });
    } finally {
      setBusy(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      const res = await api.changePassword(currPass, newPass);
      setCurrPass('');
      setNewPass('');
      setNotice({ kind: 'ok', text: res.message });
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Password change failed' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="animate-fade-in space-y-6">
      {user.must_change_password && (
        <div className="rounded-xl border border-amber-500/50 bg-amber-950/35 px-4 py-3 text-xs text-amber-200">
          Security reminder: You are currently using the bootstrap admin password. Update it below.
        </div>
      )}

      {notice && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs ${
            notice.kind === 'ok'
              ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
              : 'border-red-500/40 bg-red-950/30 text-red-200'
          }`}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice.text}</span>
        </div>
      )}

      {/* ESP32 USB Web Serial Connection Panel */}
      <section className="panel-card rounded-2xl p-5 sm:p-6">
        <div className="mb-4 flex items-center gap-2.5">
          <Usb className="h-5 w-5 text-cyan-400" />
          <div>
            <h2 className="text-base font-bold text-slate-100">ESP32 Direct USB Link (Web Serial API)</h2>
            <p className="text-xs text-slate-400">
              Connect your ESP32 directly from Chrome or Edge over USB — no local backend server required.
            </p>
          </div>
        </div>

        <div className="mb-4 flex flex-col gap-2.5 sm:flex-row">
          <input
            type="text"
            value={ipInput}
            onChange={(e) => setIpInput(e.target.value)}
            placeholder="ESP32 IP Address (e.g. 192.168.1.45 or 192.168.4.1)"
            className="flex-1 rounded-xl border border-slate-700 bg-[#080f1a] px-3.5 py-2.5 font-mono text-sm text-slate-100 placeholder-slate-500 focus:border-cyan-500/60 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void handleConnectWifi()}
            disabled={busy}
            className="rounded-xl bg-gradient-to-r from-cyan-500 to-teal-500 px-5 py-2.5 text-xs font-bold text-slate-950 hover:brightness-110 disabled:opacity-50"
          >
            Connect ESP32 IP
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="md:col-span-2 flex items-center gap-3 rounded-xl border border-slate-800 bg-[#080f1a] px-4 py-3 text-xs">
            <Cpu className="h-4 w-4 text-cyan-400 shrink-0" />
            <div>
              <div className="font-semibold text-slate-200">
                {serial.connected && serial.packetsReceived > 0
                  ? `ESP32 LIVE — ${serial.portPath ?? 'USB Serial'}`
                  : serial.connected
                    ? `Port Open (${serial.portPath ?? 'USB'}) — Waiting for Valid Packets`
                    : webSerialSupported
                      ? 'Ready — Browser Web Serial API Supported'
                      : 'Not Supported — Open in Chrome or Edge Desktop'}
              </div>
              <div className="mt-0.5 text-slate-500">
                Packets: {serial.packetsReceived.toLocaleString()} · RX Bytes: {(serial.rxBytes ?? 0).toLocaleString()}
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">Baud Rate</label>
            <select
              value={baudRate}
              onChange={(e) => setBaudRate(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-700 bg-[#080f1a] px-3 py-2.5 font-mono text-xs text-slate-100 focus:border-cyan-500/60 focus:outline-none"
            >
              {[9600, 57600, 115200, 230400, 460800].map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-slate-800 pt-4">
          {serial.connected ? (
            <button
              type="button"
              onClick={() => void handleDisconnect()}
              disabled={busy}
              className="rounded-lg border border-red-500/40 bg-red-500/15 px-3.5 py-2 text-xs font-semibold text-red-200 hover:bg-red-500/25"
            >
              Disconnect USB
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleConnect()}
              disabled={busy || !webSerialSupported}
              className="rounded-lg bg-gradient-to-r from-cyan-500 to-teal-500 px-4 py-2 text-xs font-bold text-slate-950 hover:brightness-110 disabled:opacity-40"
            >
              Connect ESP32 (USB)
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleTestBuzzer()}
            disabled={busy || !serial.connected}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/35 bg-amber-500/15 px-3.5 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-40"
          >
            <Volume2 className="h-3.5 w-3.5" />
            Test Buzzer
          </button>
          <button
            type="button"
            onClick={() => void handleResetTotals()}
            disabled={busy || !serial.connected}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-40"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset ESP32 Totalizer
          </button>
        </div>
      </section>

      {/* Main Thresholds & Telegram Configuration Form */}
      <form onSubmit={(e) => void handleSaveSettings(e)} className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <section className="panel-card rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <BellRing className="h-5 w-5 text-amber-400" />
            <div>
              <h2 className="text-base font-bold text-slate-100">Motor Capacity &amp; Alarm Thresholds</h2>
              <p className="text-xs text-slate-400">
                Changes save permanently and sync live to the ESP32 display &amp; buzzer logic.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-slate-300">Motor 1 Max Flow (L/min)</label>
              <input
                type="number"
                step="0.5"
                value={m1Max}
                onChange={(e) => setM1Max(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-[#080f1a] px-3 py-2 font-mono text-sm text-slate-100 focus:border-cyan-500/60 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-300">Motor 2 Max Flow (L/min)</label>
              <input
                type="number"
                step="0.5"
                value={m2Max}
                onChange={(e) => setM2Max(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-[#080f1a] px-3 py-2 font-mono text-sm text-slate-100 focus:border-cyan-500/60 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-amber-300">Motor 2 Warning Threshold (≤ L/min)</label>
              <input
                type="number"
                step="0.5"
                value={m2Warn}
                onChange={(e) => setM2Warn(e.target.value)}
                className="w-full rounded-xl border border-amber-500/40 bg-[#080f1a] px-3 py-2 font-mono text-sm text-amber-200 focus:border-amber-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-red-300">Motor 2 Critical Threshold (≤ L/min)</label>
              <input
                type="number"
                step="0.5"
                value={m2Crit}
                onChange={(e) => setM2Crit(e.target.value)}
                className="w-full rounded-xl border border-red-500/40 bg-[#080f1a] px-3 py-2 font-mono text-sm text-red-200 focus:border-red-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-300">Level Indicator Steps</label>
              <input
                type="number"
                min={10}
                max={100}
                value={levelSteps}
                onChange={(e) => setLevelSteps(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-[#080f1a] px-3 py-2 font-mono text-sm text-slate-100 focus:border-cyan-500/60 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-300">Motor 2 Level Offset (−lvls vs M1)</label>
              <input
                type="number"
                min={0}
                max={20}
                value={levelOffset}
                onChange={(e) => setLevelOffset(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-[#080f1a] px-3 py-2 font-mono text-sm text-slate-100 focus:border-cyan-500/60 focus:outline-none"
              />
            </div>
          </div>
        </section>

        <section className="panel-card rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Smartphone className="h-5 w-5 text-sky-400" />
              <div>
                <h2 className="text-base font-bold text-slate-100">Telegram Bot Alerts</h2>
                <p className="text-xs text-slate-400">
                  Sends instant Telegram messages directly from the browser when Motor 2 hits ≤ {m2Warn} L/min.
                </p>
              </div>
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={tgEnabled}
                onChange={(e) => setTgEnabled(e.target.checked)}
                className="h-4 w-4 rounded border-slate-600 accent-sky-500"
              />
              Enable Telegram
            </label>
          </div>

          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-xs text-slate-300">Telegram Chat ID (from @userinfobot)</label>
              <input
                type="text"
                value={chatId}
                onChange={(e) => setChatId(e.target.value)}
                placeholder="e.g. 123456789"
                className="w-full rounded-xl border border-slate-700 bg-[#080f1a] px-3 py-2 font-mono text-sm text-slate-100 placeholder-slate-500 focus:border-sky-500/60 focus:outline-none"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-xs">
                <label className="text-slate-300">Telegram Bot Token (from @BotFather)</label>
                <span className="font-mono text-[10px] text-slate-400">
                  {settings?.telegram_bot_token_configured
                    ? `Saved: ${settings.telegram_bot_token_masked}`
                    : 'Not configured'}
                </span>
              </div>
              <input
                type="password"
                value={tgBotToken}
                onChange={(e) => setTgBotToken(e.target.value)}
                placeholder={
                  settings?.telegram_bot_token_configured
                    ? 'Leave blank to keep existing bot token'
                    : 'Paste bot token (e.g. 7123456789:AAH...)'
                }
                className="w-full rounded-xl border border-slate-700 bg-[#080f1a] px-3 py-2 font-mono text-sm text-slate-100 placeholder-slate-500 focus:border-sky-500/60 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-300">Alert Cooldown (minutes)</label>
              <input
                type="number"
                min={1}
                max={180}
                value={cooldownMin}
                onChange={(e) => setCooldownMin(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-[#080f1a] px-3 py-2 font-mono text-sm text-slate-100 focus:border-sky-500/60 focus:outline-none"
              />
            </div>
          </div>

          <p className="rounded-lg border border-slate-800 bg-[#080f1a]/70 px-3 py-2 text-[11px] text-slate-400">
            Quick setup: Message <code className="text-sky-300">@BotFather</code> → <code>/newbot</code> to get your token, press <strong>Start</strong> in your new bot chat, get your Chat ID from <code className="text-sky-300">@userinfobot</code>, then click <strong>Send Test Telegram</strong>.
          </p>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() => void handleTestTelegram()}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/35 bg-sky-500/15 px-3.5 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-500/25 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              Send Test Telegram
            </button>

            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-teal-500 px-5 py-2 text-xs font-bold text-slate-950 transition hover:brightness-110 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              Save All Settings
            </button>
          </div>
        </section>
      </form>

      {/* Backend API Key (Supabase Cloud) */}
      <section className="panel-card rounded-2xl p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Database className="h-5 w-5 text-emerald-400" />
            <div>
              <h2 className="text-base font-bold text-slate-100">Backend API Key (Supabase Cloud)</h2>
              <p className="text-xs text-slate-400">
                Save your Supabase project URL &amp; anon/publishable API key for live cloud sync, hourly history &amp; alerts.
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
            {sbKeySaved ? 'API KEY SAVED' : 'KEY NEEDED'}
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
              Backend API Key (<code className="text-cyan-300">anon public</code>: <code className="text-cyan-300">eyJ...</code> / <code className="text-cyan-300">sb_publishable_...</code>)
            </label>
            <input
              type="password"
              value={sbKey}
              onChange={(e) => setSbKey(e.target.value)}
              placeholder={sbKeySaved ? 'Saved — leave blank to keep existing API key' : 'Paste Supabase anon public / publishable API key'}
              className="w-full rounded-xl border border-slate-700 bg-[#080f1a] px-3 py-2 font-mono text-xs text-slate-100 placeholder-slate-500 focus:border-emerald-500/60 focus:outline-none"
            />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              setNotice(null);
              void (async () => {
                try {
                  saveSupabaseConfig(sbUrl, sbKey || getSupabaseConfig().anonKey);
                  setSbKey('');
                  setSbKeySaved(Boolean(getSupabaseConfig().anonKey));
                  const check = await testSupabaseConnection();
                  setNotice({ kind: check.ok ? 'ok' : 'err', text: check.message });
                } catch (err) {
                  setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Failed to save Supabase key' });
                } finally {
                  setBusy(false);
                }
              })();
            }}
            className="rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 px-4 py-2 text-xs font-bold text-slate-950 hover:brightness-110 disabled:opacity-50"
          >
            Save &amp; Connect Backend
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              setNotice(null);
              void testSupabaseConnection()
                .then((check) => setNotice({ kind: check.ok ? 'ok' : 'err', text: check.message }))
                .finally(() => setBusy(false));
            }}
            className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
          >
            Test Backend Connection
          </button>
          {sbKeySaved && (
            <button
              type="button"
              onClick={() => {
                clearSupabaseKey();
                setSbKeySaved(false);
                setNotice({ kind: 'ok', text: 'Supabase API key cleared.' });
              }}
              className="rounded-xl border border-red-500/35 bg-red-500/12 px-3.5 py-2 text-xs font-semibold text-red-200 hover:bg-red-500/20"
            >
              Clear Key
            </button>
          )}
        </div>
      </section>

      {/* Change Admin Password */}
      <section className="panel-card rounded-2xl p-5 sm:p-6">
        <div className="mb-4 flex items-center gap-2.5">
          <KeyRound className="h-5 w-5 text-cyan-400" />
          <div>
            <h2 className="text-base font-bold text-slate-100">Change Administrator Password</h2>
            <p className="text-xs text-slate-400">Account: <strong className="text-slate-200">{user.username}</strong></p>
          </div>
        </div>
        <form onSubmit={(e) => void handleChangePassword(e)} className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <input
            type="password"
            required
            value={currPass}
            onChange={(e) => setCurrPass(e.target.value)}
            placeholder="Current password"
            className="rounded-xl border border-slate-700 bg-[#080f1a] px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-cyan-500/60 focus:outline-none"
          />
          <input
            type="password"
            required
            minLength={8}
            value={newPass}
            onChange={(e) => setNewPass(e.target.value)}
            placeholder="New password (min 8 chars)"
            className="rounded-xl border border-slate-700 bg-[#080f1a] px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-cyan-500/60 focus:outline-none"
          />
          <button
            type="submit"
            disabled={busy}
            className="rounded-xl border border-cyan-500/40 bg-cyan-500/15 px-4 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25"
          >
            Update Password
          </button>
        </form>
      </section>
    </div>
  );
}
