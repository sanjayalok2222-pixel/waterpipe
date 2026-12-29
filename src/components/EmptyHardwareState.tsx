import { AlertTriangle, Cpu, Radio, Settings2, Terminal, Unplug, Usb } from 'lucide-react';
import type { SerialStatusInfo } from '../types';

interface EmptyHardwareStateProps {
  serial: SerialStatusInfo;
  onConnectUsb: () => void;
  onDisconnectUsb: () => void;
  onGoToSettings: () => void;
}

export function EmptyHardwareState({
  serial,
  onConnectUsb,
  onDisconnectUsb,
  onGoToSettings,
}: EmptyHardwareStateProps) {
  const isPortOpenWaiting = serial.connected && serial.packetsReceived === 0;
  const rxBytes = serial.rxBytes ?? 0;
  const rawLines = serial.lastRawLines ?? [];

  return (
    <div
      className={`panel-card mb-6 rounded-2xl p-5 ${
        isPortOpenWaiting ? 'border-amber-500/45' : 'border-slate-700/80'
      }`}
    >
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div className="flex items-start gap-4 min-w-0">
          <div
            className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border ${
              isPortOpenWaiting
                ? 'border-amber-500/35 bg-amber-500/12 text-amber-300'
                : 'border-cyan-500/25 bg-cyan-500/10 text-cyan-300'
            }`}
          >
            {isPortOpenWaiting ? <Radio className="h-6 w-6 animate-pulse" /> : <Usb className="h-6 w-6" />}
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-100">
                {isPortOpenWaiting
                  ? `ESP32 Port Open (${serial.portPath ?? 'USB'}) — Waiting for Valid Sensor Data`
                  : 'Connect Your ESP32 via USB (Web Serial)'}
              </h3>
              <span
                className={`rounded border px-2 py-0.5 font-mono text-[10px] font-medium uppercase ${
                  isPortOpenWaiting
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                    : 'border-slate-600/80 bg-slate-800/80 text-slate-300'
                }`}
              >
                {isPortOpenWaiting ? `RX: ${rxBytes} bytes · 0 packets` : 'No Dummy Data Mode'}
              </span>
            </div>

            {isPortOpenWaiting ? (
              <p className="mt-1 text-xs leading-relaxed text-amber-100/85">
                USB serial port is open at <span className="font-mono">{serial.baudRate} baud</span>, but no valid flow packet has arrived yet.
                {rxBytes === 0
                  ? ' Press the EN / RST button on your ESP32, or confirm the firmware is uploaded (and close Arduino IDE Serial Monitor).'
                  : ' Data is arriving! Check the raw serial monitor below — verify JSON keys (m1_flow, m2_flow) and baud rate match.'}
              </p>
            ) : (
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                Plug in your ESP32 running{' '}
                <code className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-cyan-300">
                  firmware/esp32_water_flow/esp32_water_flow.ino
                </code>{' '}
                and click <strong className="text-slate-200">Connect ESP32 (USB)</strong> in Chrome or Edge at{' '}
                <span className="font-mono text-slate-200">{serial.baudRate} baud</span>.
              </p>
            )}

            {serial.lastError && (
              <p className="mt-2 flex items-start gap-1.5 rounded-lg border border-amber-500/30 bg-amber-950/35 px-3 py-2 text-xs text-amber-200">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                <span>{serial.lastError}</span>
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 lg:shrink-0">
          {serial.connected ? (
            <button
              onClick={onDisconnectUsb}
              className="inline-flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-500/15 px-4 py-2 text-xs font-semibold text-red-200 transition hover:bg-red-500/25"
            >
              <Unplug className="h-3.5 w-3.5" />
              Disconnect USB
            </button>
          ) : (
            <button
              onClick={onConnectUsb}
              className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-cyan-500 to-teal-500 px-4 py-2 text-xs font-bold text-slate-950 shadow-lg shadow-cyan-950/30 transition hover:brightness-110"
            >
              <Cpu className="h-3.5 w-3.5" />
              Connect ESP32 (USB)
            </button>
          )}
          <button
            onClick={onGoToSettings}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-800"
          >
            <Settings2 className="h-3.5 w-3.5" />
            Settings
          </button>
        </div>
      </div>

      {/* Live Raw Serial Diagnostic Box when bytes arrive without matching packet */}
      {isPortOpenWaiting && rawLines.length > 0 && (
        <div className="mt-4 rounded-xl border border-slate-800 bg-[#050a12] p-3">
          <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
            <Terminal className="h-3 w-3 text-cyan-400" />
            Live Raw ESP32 Serial Output (last {rawLines.length} lines)
          </div>
          <pre className="max-h-28 overflow-y-auto font-mono text-[11px] leading-relaxed text-emerald-300/90 whitespace-pre-wrap break-all">
            {rawLines.join('\n')}
          </pre>
        </div>
      )}
    </div>
  );
}
