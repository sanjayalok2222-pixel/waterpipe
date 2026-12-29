import { useCallback, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Calendar, Database, Download, Droplets, RefreshCw } from 'lucide-react';
import { api } from '../api';
import type { DailyRecord, HistorySummary, HourlyRecord } from '../types';

type TabMode = 'hourly' | 'daily' | 'overall';

export function HistoryPage() {
  const [tab, setTab] = useState<TabMode>('hourly');
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [summary, setSummary] = useState<HistorySummary | null>(null);
  const [hourlyRows, setHourlyRows] = useState<HourlyRecord[]>([]);
  const [dailyRows, setDailyRows] = useState<DailyRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async (dateFilter: string) => {
    setLoading(true);
    setError(null);
    try {
      const [sum, hr, dy] = await Promise.all([
        api.getHistorySummary(),
        api.getHistoryHourly(dateFilter || undefined, 168),
        api.getHistoryDaily(30),
      ]);
      setSummary(sum);
      setHourlyRows(hr.records);
      setDailyRows(dy.records);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load history');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData(selectedDate);
  }, [loadData, selectedDate]);

  const hourlyChartData = hourlyRows.map((r) => ({
    label: selectedDate ? `${String(r.hour_num).padStart(2, '0')}:00` : `${r.date_str.slice(5)} ${String(r.hour_num).padStart(2, '0')}h`,
    m1: Number(r.m1_litres.toFixed(2)),
    m2: Number(r.m2_litres.toFixed(2)),
    total: Number(r.total_litres.toFixed(2)),
  }));

  const dailyChartData = dailyRows.map((r) => ({
    label: r.date_str.slice(5),
    m1: Number(r.m1_litres.toFixed(2)),
    m2: Number(r.m2_litres.toFixed(2)),
    total: Number(r.total_litres.toFixed(2)),
  }));

  const m1Share =
    summary && summary.overall.total_litres > 0
      ? Math.round((summary.overall.m1_litres / summary.overall.total_litres) * 100)
      : 50;

  return (
    <div className="animate-fade-in space-y-6">
      {/* Permanent DB Summary KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="panel-card rounded-2xl p-4">
          <div className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
            Current Hour
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-100 tabular-nums">
            {(summary?.currentHour.total_litres ?? 0).toFixed(2)} <span className="text-xs font-normal text-slate-400">L</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            M1: {(summary?.currentHour.m1_litres ?? 0).toFixed(1)} L · M2: {(summary?.currentHour.m2_litres ?? 0).toFixed(1)} L
          </div>
        </div>

        <div className="panel-card rounded-2xl p-4">
          <div className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
            Today ({summary?.todayDate ?? '—'})
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-cyan-300 tabular-nums">
            {(summary?.today.total_litres ?? 0).toFixed(2)} <span className="text-xs font-normal text-slate-400">L</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {summary?.today.hours_recorded ?? 0} hourly buckets recorded today
          </div>
        </div>

        <div className="panel-card rounded-2xl p-4">
          <div className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
            Overall Lifetime Total
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-teal-300 tabular-nums">
            {(summary?.overall.total_litres ?? 0).toFixed(2)} <span className="text-xs font-normal text-slate-400">L</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {summary?.overall.total_hours_recorded ?? 0} hours across {summary?.overall.total_days_recorded ?? 0} days
          </div>
        </div>

        <div className="panel-card rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              Motor Split (Lifetime)
            </span>
            <Database className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-2 flex items-center justify-between font-mono text-xs text-slate-200 tabular-nums">
            <span className="text-cyan-300">M1: {(summary?.overall.m1_litres ?? 0).toFixed(1)} L</span>
            <span className="text-teal-300">M2: {(summary?.overall.m2_litres ?? 0).toFixed(1)} L</span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full bg-gradient-to-r from-cyan-500 to-teal-400 transition-all"
              style={{ width: `${m1Share}%` }}
            />
          </div>
          <div className="mt-1 text-[10px] text-slate-500">
            Stored permanently in browser localStorage
          </div>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="panel-card flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
        <div className="flex items-center gap-1 rounded-xl border border-slate-800 bg-[#080f1a] p-1">
          {(['hourly', 'daily', 'overall'] as TabMode[]).map((item) => (
            <button
              key={item}
              onClick={() => setTab(item)}
              className={`rounded-lg px-4 py-1.5 text-xs font-semibold capitalize transition ${
                tab === item
                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/35'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              {item}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {tab === 'hourly' && (
            <div className="flex items-center gap-2 rounded-lg border border-slate-700/80 bg-[#080f1a] px-3 py-1.5 text-xs">
              <Calendar className="h-3.5 w-3.5 text-cyan-400" />
              <select
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="bg-transparent text-slate-200 focus:outline-none"
              >
                <option value="" className="bg-slate-900">
                  Recent 168 Hours
                </option>
                {(summary?.availableDates ?? []).map((date) => (
                  <option key={date} value={date} className="bg-slate-900">
                    {date}
                  </option>
                ))}
              </select>
            </div>
          )}

          <button
            onClick={() => void loadData(selectedDate)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>

          <button
            type="button"
            onClick={() => api.exportHistoryCsv(selectedDate || undefined)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/40 bg-red-950/30 px-4 py-3 text-xs text-red-200">
          {error}
        </div>
      )}

      {/* Visualization Card */}
      <div className="panel-card rounded-2xl p-5">
        <div className="mb-4">
          <h3 className="text-base font-semibold text-slate-100">
            {tab === 'hourly'
              ? 'Hourly Water Consumption — Motor 1 vs Motor 2 (Litres)'
              : tab === 'daily'
                ? 'Daily Water Consumption — Last 30 Days (Litres)'
                : 'Overall Cumulative Consumption Summary'}
          </h3>
          <p className="text-xs text-slate-400">
            Automatically persisted every hour in your browser — retained across refreshes and restarts.
          </p>
        </div>

        {(tab === 'hourly' ? hourlyChartData : dailyChartData).length === 0 ? (
          <div className="flex h-[300px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 bg-[#080f1a]/50 text-center">
            <Droplets className="mb-3 h-8 w-8 text-slate-600" />
            <p className="text-sm font-medium text-slate-300">No consumption history recorded yet</p>
            <p className="mt-1 max-w-md text-xs text-slate-500">
              Once your ESP32 sends live flow data over USB, the backend automatically accumulates litres per hour separately for Motor 1 and Motor 2.
            </p>
          </div>
        ) : (
          <div className="h-[310px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={tab === 'hourly' ? hourlyChartData : dailyChartData}
                margin={{ top: 10, right: 12, left: -8, bottom: 4 }}
              >
                <CartesianGrid stroke="#1a293d" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" stroke="#64748b" fontSize={11} tickLine={false} />
                <YAxis stroke="#64748b" fontSize={11} tickLine={false} axisLine={false} unit=" L" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0c1422',
                    border: '1px solid #263c58',
                    borderRadius: '10px',
                    fontSize: '12px',
                    color: '#e2e8f0',
                  }}
                  formatter={(v: number, name: string) => [
                    `${v.toFixed(2)} L`,
                    name === 'm1' ? 'Motor 1' : 'Motor 2',
                  ]}
                />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                <Bar dataKey="m1" name="Motor 1 (L)" fill="#06b6d4" radius={[4, 4, 0, 0]} />
                <Bar dataKey="m2" name="Motor 2 (L)" fill="#14b8a6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Persistent Records Table */}
      <div className="panel-card overflow-hidden rounded-2xl">
        <div className="border-b border-slate-800 px-5 py-4">
          <h3 className="text-sm font-semibold text-slate-100">
            {tab === 'daily' ? 'Daily Historical Records' : 'Hourly Water Consumption Log'}
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#09101c] text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              <tr>
                <th className="px-5 py-3">Date &amp; Time</th>
                <th className="px-4 py-3 text-right">Motor 1 (L)</th>
                <th className="px-4 py-3 text-right">Motor 2 (L)</th>
                <th className="px-4 py-3 text-right">Total (L)</th>
                <th className="px-4 py-3 text-right">M1 Avg (L/m)</th>
                <th className="px-4 py-3 text-right">M2 Avg (L/m)</th>
                <th className="px-4 py-3 text-right">Alarms</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 font-mono tabular-nums">
              {tab === 'daily' ? (
                dailyRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-5 py-8 text-center font-sans text-slate-500">
                      No daily records yet.
                    </td>
                  </tr>
                ) : (
                  [...dailyRows].reverse().map((r) => (
                    <tr key={r.date_str} className="hover:bg-slate-800/30">
                      <td className="px-5 py-3 text-slate-200">{r.date_str}</td>
                      <td className="px-4 py-3 text-right text-cyan-300">{r.m1_litres.toFixed(2)}</td>
                      <td className="px-4 py-3 text-right text-teal-300">{r.m2_litres.toFixed(2)}</td>
                      <td className="px-4 py-3 text-right font-semibold text-slate-100">{r.total_litres.toFixed(2)}</td>
                      <td className="px-4 py-3 text-right text-slate-300">{r.m1_avg_flow.toFixed(1)}</td>
                      <td className="px-4 py-3 text-right text-slate-300">{r.m2_avg_flow.toFixed(1)}</td>
                      <td className="px-4 py-3 text-right">
                        <span className={r.alarm_count > 0 ? 'text-amber-300' : 'text-slate-500'}>
                          {r.alarm_count}
                        </span>
                      </td>
                    </tr>
                  ))
                )
              ) : hourlyRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-8 text-center font-sans text-slate-500">
                    No hourly records stored in database yet.
                  </td>
                </tr>
              ) : (
                [...hourlyRows].reverse().map((r) => (
                  <tr key={r.hour_bucket} className="hover:bg-slate-800/30">
                    <td className="px-5 py-3 text-slate-200">
                      {r.date_str} · {String(r.hour_num).padStart(2, '0')}:00
                    </td>
                    <td className="px-4 py-3 text-right text-cyan-300">{r.m1_litres.toFixed(2)}</td>
                    <td className="px-4 py-3 text-right text-teal-300">{r.m2_litres.toFixed(2)}</td>
                    <td className="px-4 py-3 text-right font-semibold text-slate-100">{r.total_litres.toFixed(2)}</td>
                    <td className="px-4 py-3 text-right text-slate-300">{r.m1_avg_flow.toFixed(1)}</td>
                    <td className="px-4 py-3 text-right text-slate-300">{r.m2_avg_flow.toFixed(1)}</td>
                    <td className="px-4 py-3 text-right">
                      <span className={r.alarm_count > 0 ? 'text-amber-300 font-bold' : 'text-slate-500'}>
                        {r.alarm_count}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
