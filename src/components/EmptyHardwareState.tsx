import { useState, type FormEvent } from 'react';
import { AlertTriangle, Globe, Loader2, Radio, Settings2, Terminal, Unplug, Usb, Wifi } from 'lucide-react';
import type { SerialStatusInfo } from '../types';

interface EmptyHardwareStateProps {
  serial: SerialStatusInfo;
  savedIp: string;
  onConnectWifi: (ip: string) => Promise<void>;
  onConnectUsb: (baudRate?: number) => void;
  onResetEsp32?: () => void;
  onDisconnect: () => void;
  onGoToSettings: () => void;
}

export function EmptyHardwareState({
  serial,
  savedIp,
  onConnectWifi,
  onConnectUsb,
  onResetEsp32,
  onDisconnect,
  onGoToSettings,
}: EmptyHardwareStateProps) {
  const [ipInput, setIpInput] = useState(savedIp || '192.168.4.1');
  const [usbBaud, setUsbBaud] = useState(serial.baudRate || 115200);
  const [connecting, setConnecting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const isPortOpenWaiting = serial.connected && serial.packetsReceived === 0;
  const rxBytes = serial.rxBytes ?? 0;
  const rawLines = serial.lastRawLines ?? [];
  const activeError = localError || serial.lastError;

  const handleIpSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setConnecting(true);
    setLocalError(null);
    try {
      await onConnectWifi(ipInput.trim());
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Failed to connect to ESP32 IP');
    } finally {
      setConnecting(false);
    }
  };

  return (
    <div
      className={`panel-card mb-6 rounded-2xl p-5 ${
        isPortOpenWaiting ? 'border-amber-500/45' : 'border-cyan-500/25'
      }`}
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div className="flex items-start gap-4 min-w-0">
            <div
              className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border ${
                isPortOpenWaiting
                  ? 'border-amber-500/35 bg-amber-500/12 text-amber-300'
                  : 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300'
              }`}
            >
              {isPortOpenWaiting ? <Radio className="h-6 w-6 animate-pulse" /> : <Wifi className="h-6 w-6" />}
            </div>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-slate-100">
                  {isPortOpenWaiting
                    ? `Connected (${serial.portPath ?? 'ESP32'}) — Waiting for Live Flow Data`
                    : 'Connect ESP32 by IP Address (Wi-Fi) or USB'}
                </h3>
                <span
                  className={`rounded border px-2 py-0.5 font-mono text-[10px] font-medium uppercase ${
                    isPortOpenWaiting
                      ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                      : 'border-slate-600/80 bg-slate-800/80 text-slate-300'
                  }`}
                >
                  {isPortOpenWaiting ? `RX: ${rxBytes}B · 0 packets` : 'Real Hardware Only'}
                </span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                Enter the <strong className="text-slate-200">IP address shown on your ESP32 display</strong> (or{' '}
                <code className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-cyan-300">192.168.4.1</code> in{' '}
                <code className="text-slate-300">AquaPulse-ESP32</code> hotspot mode) to stream live Motor 1 &amp; Motor 2 telemetry in real time.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
            {serial.connected && (
              <>
                {serial.mode === 'usb' && onResetEsp32 && (
                  <button
                    type="button"
                    onClick={onResetEsp32}
                    className="rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25"
                  >
                    Reset ESP32
                  </button>
                )}
                <button
                  type="button"
                  onClick={onDisconnect}
                  className="inline-flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-500/15 px-3.5 py-2 text-xs font-semibold text-red-200 transition hover:bg-red-500/25"
                >
                  <Unplug className="h-3.5 w-3.5" />
                  Disconnect
                </button>
              </>
            )}
            <select
              value={usbBaud}
              onChange={(e) => setUsbBaud(Number(e.target.value))}
              aria-label="USB baud rate"
              className="rounded-lg border border-slate-700 bg-[#070d18] px-2.5 py-2 font-mono text-xs text-slate-200 focus:border-cyan-500/60 focus:outline-none"
            >
              <option value={115200}>115200</option>
              <option value={9600}>9600</option>
              <option value={57600}>57600</option>
              <option value={230400}>230400</option>
            </select>
            <button
              type="button"
              onClick={() => onConnectUsb(usbBaud)}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-800"
            >
              <Usb className="h-3.5 w-3.5 text-cyan-400" />
              USB Serial
            </button>
            <button
              type="button"
              onClick={onGoToSettings}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-300 transition hover:bg-slate-800"
            >
              <Settings2 className="h-3.5 w-3.5" />
              Settings
            </button>
          </div>
        </div>

        {/* Prominent IP Address Connect Form */}
        <form onSubmit={(e) => void handleIpSubmit(e)} className="flex flex-col gap-2.5 sm:flex-row">
          <div className="relative flex-1">
            <Globe className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-cyan-400" />
            <input
              type="text"
              value={ipInput}
              onChange={(e) => setIpInput(e.target.value)}
              placeholder="ESP32 IP Address (e.g. 192.168.1.45 or 192.168.4.1)"
              className="w-full rounded-xl border border-slate-700 bg-[#070d18] py-2.5 pr-4 pl-10 font-mono text-sm text-slate-100 placeholder-slate-500 focus:border-cyan-500/70 focus:ring-1 focus:ring-cyan-500/40 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={connecting}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-teal-500 px-5 py-2.5 text-xs font-bold text-slate-950 shadow-lg shadow-cyan-950/35 transition hover:brightness-110 disabled:opacity-60 sm:shrink-0"
          >
            {connecting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wifi className="h-4 w-4" />}
            {connecting ? 'Connecting…' : 'Connect ESP32 IP'}
          </button>
        </form>

        {activeError && (
          <div className="flex items-start gap-2 rounded-xl border border-amber-500/35 bg-amber-950/35 px-3.5 py-2.5 text-xs leading-relaxed text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <span>{activeError}</span>
          </div>
        )}

        {rawLines.length > 0 && (
          <div className="rounded-xl border border-slate-800 bg-[#050a12] p-3">
            <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
              <Terminal className="h-3 w-3 text-cyan-400" />
              Live Raw ESP32 Output (send this format if values show --)
            </div>
            <pre className="max-h-24 overflow-y-auto font-mono text-[11px] leading-relaxed text-emerald-300/90 whitespace-pre-wrap break-all">
              {rawLines.join('\n')}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}
