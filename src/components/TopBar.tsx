import { useEffect, useState } from 'react';
import { Bell, Menu, Radio, Volume2, VolumeX, Wifi, WifiOff } from 'lucide-react';
import type { SerialStatusInfo, SystemStatus } from '../types';
import { StatusBadge } from './StatusBadge';

interface TopBarProps {
  title: string;
  subtitle: string;
  systemStatus: SystemStatus;
  hardwareConnected: boolean;
  serial: SerialStatusInfo;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onDisconnect?: () => void;
  unackedCount: number;
  onOpenMenu: () => void;
  onOpenAlerts: () => void;
}

export function TopBar({
  title,
  subtitle,
  systemStatus,
  hardwareConnected,
  serial,
  soundEnabled,
  onToggleSound,
  onDisconnect,
  unackedCount,
  onOpenMenu,
  onOpenAlerts,
}: TopBarProps) {
  const [clock, setClock] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const isWaiting = serial.connected && !hardwareConnected;

  return (
    <header className="sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-slate-800/80 bg-[#080e18]/85 px-4 py-3.5 backdrop-blur-md sm:px-6 lg:px-8">
      <div className="flex items-center gap-3 min-w-0">
        <button
          onClick={onOpenMenu}
          className="rounded-lg border border-slate-800 bg-slate-900 p-2 text-slate-300 hover:bg-slate-800 lg:hidden"
          aria-label="Open navigation"
        >
          <Menu className="h-5 w-5" />
        </button>
        <div className="min-w-0">
          <h1 className="truncate text-lg font-bold tracking-tight text-slate-100 sm:text-xl">
            {title}
          </h1>
          <p className="truncate text-xs text-slate-400">{subtitle}</p>
        </div>
      </div>

      <div className="flex items-center gap-2.5 sm:gap-3.5">
        <div className="hidden items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900/70 px-2.5 py-1.5 text-[11px] font-medium md:flex">
          {hardwareConnected ? (
            <>
              <Wifi className="h-3.5 w-3.5 text-emerald-400" />
              <span className="text-emerald-300 font-semibold">CONNECTED</span>
            </>
          ) : isWaiting ? (
            <>
              <Radio className="h-3.5 w-3.5 text-amber-400 animate-pulse" />
              <span className="text-amber-300">Waiting Data</span>
              <span className="font-mono text-[10px] text-amber-200/80">
                ({serial.rxBytes ?? 0}B)
              </span>
              {onDisconnect && (
                <button
                  type="button"
                  onClick={onDisconnect}
                  className="ml-1 rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-red-200 hover:bg-red-500/35"
                >
                  Stop
                </button>
              )}
            </>
          ) : (
            <>
              <WifiOff className="h-3.5 w-3.5 text-slate-400" />
              <span className="text-slate-400">USB Offline</span>
            </>
          )}
        </div>

        <StatusBadge status={systemStatus} size="sm" />

        <div className="hidden items-center gap-1.5 font-mono text-xs text-slate-300 tabular-nums xl:flex">
          <Radio className="h-3.5 w-3.5 text-cyan-400" />
          {clock.toLocaleString('en-IN', {
            day: '2-digit',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: true,
          })}
        </div>

        <button
          onClick={onToggleSound}
          title={soundEnabled ? 'Mute warning alarm sound' : 'Enable warning alarm sound'}
          className={`rounded-lg border p-2 transition ${
            soundEnabled
              ? 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20'
              : 'border-slate-800 bg-slate-900/80 text-slate-500 hover:text-slate-300'
          }`}
          aria-label="Toggle alarm sound"
        >
          {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
        </button>

        <button
          onClick={onOpenAlerts}
          className="relative rounded-lg border border-slate-800 bg-slate-900/80 p-2 text-slate-300 transition hover:border-slate-700 hover:text-slate-100"
          aria-label="View alerts"
        >
          <Bell className="h-4 w-4" />
          {unackedCount > 0 && (
            <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500 px-1 font-mono text-[10px] font-bold text-slate-950">
              {unackedCount > 9 ? '9+' : unackedCount}
            </span>
          )}
        </button>
      </div>
    </header>
  );
}
