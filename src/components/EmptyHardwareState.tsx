import { Cpu, Settings2, Terminal, Usb } from 'lucide-react';
import type { SerialStatusInfo } from '../types';

interface EmptyHardwareStateProps {
  serial: SerialStatusInfo;
  onConnectUsb: () => void;
  onGoToSettings: () => void;
}

export function EmptyHardwareState({ serial, onConnectUsb, onGoToSettings }: EmptyHardwareStateProps) {
  return (
    <div className="panel-card mb-6 rounded-2xl border-slate-700/80 p-5">
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div className="flex items-start gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-cyan-500/25 bg-cyan-500/10 text-cyan-300">
            <Usb className="h-6 w-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-100">
                Connect Your ESP32 via USB (Web Serial)
              </h3>
              <span className="rounded border border-slate-600/80 bg-slate-800/80 px-2 py-0.5 font-mono text-[10px] font-medium text-slate-300 uppercase">
                No Dummy Data Mode
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-400">
              Plug in your ESP32 running <code className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-cyan-300">firmware/esp32_water_flow/esp32_water_flow.ino</code> and click{' '}
              <strong className="text-slate-200">Connect ESP32 (USB)</strong> in Chrome or Edge to stream live readings at{' '}
              <span className="font-mono text-slate-200">{serial.baudRate} baud</span> directly to this dashboard.
            </p>
            {serial.lastError && (
              <p className="mt-2 flex items-center gap-1.5 text-xs text-amber-300">
                <Terminal className="h-3.5 w-3.5 shrink-0" />
                {serial.lastError}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 lg:shrink-0">
          <button
            onClick={onConnectUsb}
            className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-cyan-500 to-teal-500 px-4 py-2 text-xs font-bold text-slate-950 shadow-lg shadow-cyan-950/30 transition hover:brightness-110"
          >
            <Cpu className="h-3.5 w-3.5" />
            Connect ESP32 (USB)
          </button>
          <button
            onClick={onGoToSettings}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-800"
          >
            <Settings2 className="h-3.5 w-3.5" />
            Settings
          </button>
        </div>
      </div>
    </div>
  );
}
