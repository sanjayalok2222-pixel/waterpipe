import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCheck,
  MessageSquareWarning,
  OctagonAlert,
  RefreshCw,
  ShieldCheck,
  Volume2,
} from 'lucide-react';
import { api } from '../api';
import type { AdminUser, AlertRecord, SmsLogRecord } from '../types';

interface AlertsPageProps {
  user: AdminUser | null;
  onAlertAcknowledged: () => void;
  onGoToLogin: () => void;
}

export function AlertsPage({ user, onAlertAcknowledged, onGoToLogin }: AlertsPageProps) {
  const [filter, setFilter] = useState('ALL');
  const [alerts, setAlerts] = useState<AlertRecord[]>([]);
  const [smsLogs, setSmsLogs] = useState<SmsLogRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [ackingId, setAckingId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const alertRes = await api.getAlerts(filter, 100);
      setAlerts(alertRes.alerts);
      if (user) {
        const smsRes = await api.getSmsLogs(50);
        setSmsLogs(smsRes.logs);
      }
    } finally {
      setLoading(false);
    }
  }, [filter, user]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAck = async (id: number) => {
    if (!user) {
      onGoToLogin();
      return;
    }
    setAckingId(id);
    try {
      await api.acknowledgeAlert(id);
      await load();
      onAlertAcknowledged();
    } finally {
      setAckingId(null);
    }
  };

  return (
    <div className="animate-fade-in space-y-6">
      <div className="panel-card flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
        <div className="flex items-center gap-1 rounded-xl border border-slate-800 bg-[#080f1a] p-1">
          {['ALL', 'CRITICAL', 'WARNING', 'NORMAL'].map((sev) => (
            <button
              key={sev}
              onClick={() => setFilter(sev)}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                filter === sev
                  ? 'border border-cyan-500/35 bg-cyan-500/20 text-cyan-200'
                  : 'border border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              {sev}
            </button>
          ))}
        </div>

        <button
          onClick={() => void load()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Warning & Alarm Log */}
      <div className="panel-card overflow-hidden rounded-2xl">
        <div className="border-b border-slate-800 px-5 py-4">
          <h3 className="text-sm font-semibold text-slate-100">Warning &amp; Alarm Event History</h3>
          <p className="text-xs text-slate-400">
            Every Motor 2 threshold crossing (≤ 60 L/min warning), buzzer activation, and recovery event is logged permanently.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#09101c] text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              <tr>
                <th className="px-5 py-3">Timestamp</th>
                <th className="px-4 py-3">Severity</th>
                <th className="px-4 py-3">Motor</th>
                <th className="px-4 py-3 text-right">Measured</th>
                <th className="px-4 py-3">Details</th>
                <th className="px-4 py-3">Buzzer</th>
                <th className="px-4 py-3">SMS</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {alerts.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-5 py-10 text-center text-slate-500">
                    No matching alarm events recorded.
                  </td>
                </tr>
              ) : (
                alerts.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-800/30">
                    <td className="px-5 py-3 font-mono text-[11px] text-slate-300 whitespace-nowrap">
                      {new Date(a.created_at).toLocaleString('en-IN', { hour12: true })}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                          a.severity === 'CRITICAL'
                            ? 'bg-red-500/20 text-red-300 border border-red-500/40'
                            : a.severity === 'WARNING'
                              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                              : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                        }`}
                      >
                        {a.severity === 'CRITICAL' ? (
                          <OctagonAlert className="h-3 w-3" />
                        ) : a.severity === 'WARNING' ? (
                          <AlertTriangle className="h-3 w-3" />
                        ) : (
                          <ShieldCheck className="h-3 w-3" />
                        )}
                        {a.severity}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-200">{a.motor}</td>
                    <td className="px-4 py-3 text-right font-mono text-slate-100 tabular-nums">
                      {a.flow_rate_lpm.toFixed(1)} L/m
                    </td>
                    <td className="px-4 py-3 max-w-xs text-slate-300">{a.message}</td>
                    <td className="px-4 py-3">
                      {a.buzzer_triggered ? (
                        <span className="inline-flex items-center gap-1 text-amber-300">
                          <Volume2 className="h-3.5 w-3.5" /> ON
                        </span>
                      ) : (
                        <span className="text-slate-500">OFF</span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px]">
                      <span
                        className={
                          a.sms_status === 'sent'
                            ? 'text-emerald-300'
                            : a.sms_status === 'failed'
                              ? 'text-red-300'
                              : 'text-slate-400'
                        }
                      >
                        {a.sms_status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {a.acknowledged ? (
                        <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400">
                          <CheckCheck className="h-3.5 w-3.5" /> Acked
                        </span>
                      ) : a.severity !== 'NORMAL' ? (
                        <button
                          onClick={() => void handleAck(a.id)}
                          disabled={ackingId === a.id}
                          className="rounded-lg border border-cyan-500/35 bg-cyan-500/15 px-2.5 py-1 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-50"
                        >
                          {ackingId === a.id ? '…' : 'Acknowledge'}
                        </button>
                      ) : (
                        <span className="text-slate-600">—</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Fast2SMS Delivery Log (Admin Only) */}
      <div className="panel-card overflow-hidden rounded-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2">
            <MessageSquareWarning className="h-4 w-4 text-cyan-400" />
            <div>
              <h3 className="text-sm font-semibold text-slate-100">Fast2SMS Delivery Audit Log</h3>
              <p className="text-xs text-slate-400">
                Real HTTP delivery confirmations from Fast2SMS BulkV2 API.
              </p>
            </div>
          </div>
          {!user && (
            <button
              onClick={onGoToLogin}
              className="rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25"
            >
              Admin Sign In to View
            </button>
          )}
        </div>

        {user && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#09101c] text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                <tr>
                  <th className="px-5 py-3">Time</th>
                  <th className="px-4 py-3">Recipient</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Message</th>
                  <th className="px-4 py-3">Provider Response</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {smsLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-8 text-center text-slate-500">
                      No Fast2SMS delivery attempts yet.
                    </td>
                  </tr>
                ) : (
                  smsLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-800/30">
                      <td className="px-5 py-3 font-mono text-[11px] text-slate-300 whitespace-nowrap">
                        {new Date(log.created_at).toLocaleString('en-IN', { hour12: true })}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-200">{log.recipient}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                            log.status === 'sent'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : log.status === 'failed'
                                ? 'bg-red-500/20 text-red-300'
                                : 'bg-slate-700/70 text-slate-300'
                          }`}
                        >
                          {log.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 max-w-xs text-slate-300">{log.message}</td>
                      <td className="px-4 py-3 max-w-xs font-mono text-[11px] text-slate-400">
                        {log.http_status ? `[HTTP ${log.http_status}] ` : ''}
                        {log.provider_response ?? '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
