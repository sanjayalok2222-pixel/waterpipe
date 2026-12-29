import { AlertTriangle, BellRing, OctagonAlert, Volume2, X } from 'lucide-react';
import type { AlertRecord, LiveTelemetryState } from '../types';

interface AlertBannerProps {
  telemetry: LiveTelemetryState;
  toastAlert: AlertRecord | null;
  onDismissToast: () => void;
  onOpenAlerts: () => void;
}

export function AlertBanner({ telemetry, toastAlert, onDismissToast, onOpenAlerts }: AlertBannerProps) {
  const activeAlarm = telemetry.systemStatus === 'WARNING' || telemetry.systemStatus === 'CRITICAL';

  return (
    <>
      {activeAlarm && (
        <div
          className={`mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 ${
            telemetry.systemStatus === 'CRITICAL'
              ? 'animate-alarm-pulse border-red-500/60 bg-red-950/50 text-red-100'
              : 'animate-warning-pulse border-amber-500/60 bg-amber-950/40 text-amber-100'
          }`}
        >
          <div className="flex items-center gap-3">
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                telemetry.systemStatus === 'CRITICAL' ? 'bg-red-500/25 text-red-300' : 'bg-amber-500/25 text-amber-300'
              }`}
            >
              {telemetry.systemStatus === 'CRITICAL' ? (
                <OctagonAlert className="h-5 w-5" />
              ) : (
                <AlertTriangle className="h-5 w-5" />
              )}
            </div>
            <div>
              <div className="text-sm font-bold tracking-wide uppercase">
                {telemetry.systemStatus === 'CRITICAL'
                  ? 'Critical Alarm — Motor 2 Flow Severely Low'
                  : 'Warning Alarm — Motor 2 Reached Low-Flow Threshold'}
              </div>
              <div className="text-xs opacity-90">
                Measured Motor 2 flow:{' '}
                <strong className="font-mono">{telemetry.m2FlowLpm?.toFixed(1) ?? '--'} L/min</strong> (threshold ≤{' '}
                {telemetry.systemStatus === 'CRITICAL' ? telemetry.motor2CriticalLpm : telemetry.motor2WarningLpm}{' '}
                L/min). Buzzer &amp; Fast2SMS alert pipeline triggered.
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {telemetry.buzzerActive && (
              <span className="inline-flex items-center gap-1 rounded-lg border border-current/30 bg-black/25 px-2.5 py-1 text-[11px] font-semibold uppercase">
                <Volume2 className="h-3.5 w-3.5" />
                ESP32 Buzzer ON
              </span>
            )}
            <button
              onClick={onOpenAlerts}
              className="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-semibold hover:bg-white/20 transition"
            >
              View Alert Log
            </button>
          </div>
        </div>
      )}

      {toastAlert && (
        <div className="animate-fade-in fixed right-5 bottom-5 z-50 w-full max-w-sm rounded-xl border border-amber-500/50 bg-[#101827] p-4 shadow-2xl shadow-black/70">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <BellRing
                className={`mt-0.5 h-5 w-5 shrink-0 ${
                  toastAlert.severity === 'CRITICAL' ? 'text-red-400' : 'text-amber-400'
                }`}
              />
              <div>
                <p className="text-xs font-bold tracking-wider text-amber-300 uppercase">
                  {toastAlert.severity} Alert · {toastAlert.motor}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-slate-200">{toastAlert.message}</p>
                <p className="mt-1.5 text-[11px] text-slate-400">
                  SMS status: <span className="font-mono text-slate-200">{toastAlert.sms_status}</span>
                </p>
              </div>
            </div>
            <button
              onClick={onDismissToast}
              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              aria-label="Dismiss notification"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
