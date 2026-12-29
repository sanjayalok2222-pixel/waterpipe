import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Radio } from 'lucide-react';
import type { LiveDataPoint } from '../hooks/useTelemetry';

interface LiveChartProps {
  points: LiveDataPoint[];
  warningThreshold: number;
  maxFlow: number;
  hardwareConnected: boolean;
}

export function LiveChart({ points, warningThreshold, maxFlow, hardwareConnected }: LiveChartProps) {
  return (
    <div className="panel-card rounded-2xl p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-slate-100">
            Live Flow Rate Comparison — Motor 1 vs Motor 2
          </h3>
          <p className="text-xs text-slate-400">
            Real-time telemetry stream from ESP32 USB Serial (L/min) · Warning limit at {warningThreshold} L/min
          </p>
        </div>

        <div className="flex items-center gap-4 text-xs">
          <span className="flex items-center gap-1.5 text-slate-300">
            <span className="h-2.5 w-2.5 rounded-full bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.6)]" />
            Motor 1
          </span>
          <span className="flex items-center gap-1.5 text-slate-300">
            <span className="h-2.5 w-2.5 rounded-full bg-teal-400 shadow-[0_0_8px_rgba(45,212,191,0.6)]" />
            Motor 2
          </span>
          <span className="flex items-center gap-1.5 text-amber-300">
            <span className="h-0.5 w-3.5 bg-amber-400" />
            Warn ({warningThreshold})
          </span>
        </div>
      </div>

      {points.length === 0 ? (
        <div className="flex h-[290px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-700/80 bg-[#080f1a]/60 text-center">
          <Radio className="mb-3 h-8 w-8 text-slate-500" />
          <p className="text-sm font-medium text-slate-300">
            {hardwareConnected ? 'Receiving first packets from ESP32…' : 'No Live Sensor Samples Yet'}
          </p>
          <p className="mt-1 max-w-md text-xs text-slate-500">
            Simulated or dummy readings are disabled. Connect your ESP32 over USB to populate real-time Motor 1 and Motor 2 waveforms.
          </p>
        </div>
      ) : (
        <div className="h-[290px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={points} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
              <defs>
                <linearGradient id="m1Fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#06b6d4" stopOpacity={0.32} />
                  <stop offset="95%" stopColor="#06b6d4" stopOpacity={0.01} />
                </linearGradient>
                <linearGradient id="m2Fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#14b8a6" stopOpacity={0.28} />
                  <stop offset="95%" stopColor="#14b8a6" stopOpacity={0.01} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="#1a293d" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="time"
                stroke="#64748b"
                fontSize={11}
                tickLine={false}
                axisLine={{ stroke: '#1e2f46' }}
                minTickGap={28}
              />
              <YAxis
                stroke="#64748b"
                fontSize={11}
                tickLine={false}
                axisLine={false}
                domain={[0, Math.max(maxFlow, 150)]}
                unit=" L"
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0c1422',
                  border: '1px solid #263c58',
                  borderRadius: '10px',
                  fontSize: '12px',
                  color: '#e2e8f0',
                }}
                formatter={(value: number, name: string) => [
                  `${value.toFixed(1)} L/min`,
                  name === 'm1Flow' ? 'Motor 1' : 'Motor 2',
                ]}
              />
              <ReferenceLine
                y={warningThreshold}
                stroke="#f59e0b"
                strokeDasharray="6 4"
                strokeWidth={1.5}
                label={{
                  value: `WARN ${warningThreshold} L/m`,
                  position: 'insideTopRight',
                  fill: '#fbbf24',
                  fontSize: 10,
                }}
              />
              <Area
                type="monotone"
                dataKey="m1Flow"
                stroke="#22d3ee"
                strokeWidth={2.2}
                fillOpacity={1}
                fill="url(#m1Fill)"
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="m2Flow"
                stroke="#2dd4bf"
                strokeWidth={2.2}
                fillOpacity={1}
                fill="url(#m2Fill)"
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
