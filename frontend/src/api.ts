import type {
  AdminSettings,
  AdminUser,
  AlertRecord,
  DailyRecord,
  HistorySummary,
  HourlyRecord,
  LiveTelemetryState,
  SerialPortOption,
  SerialStatusInfo,
  SmsLogRecord,
  TelemetrySample,
} from './types';

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');

export function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(apiUrl(path), {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers ?? {}),
    },
    ...options,
  });

  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await response.json() : null;

  if (!response.ok) {
    const message = (data && (data.error || data.message || data.providerResponse)) || `Request failed (${response.status})`;
    throw new Error(message);
  }

  return data as T;
}

export const api = {
  getLiveTelemetry: () =>
    request<{ telemetry: LiveTelemetryState; serial: SerialStatusInfo }>('/api/telemetry/live'),

  getRecentSamples: (limit = 60) =>
    request<{ samples: TelemetrySample[] }>(`/api/telemetry/recent?limit=${limit}`),

  getHistoryHourly: (date?: string, limit = 168) => {
    const params = new URLSearchParams();
    if (date) params.set('date', date);
    else params.set('limit', String(limit));
    return request<{ records: HourlyRecord[] }>(`/api/history/hourly?${params.toString()}`);
  },

  getHistoryDaily: (days = 30) =>
    request<{ records: DailyRecord[] }>(`/api/history/daily?days=${days}`),

  getHistorySummary: () => request<HistorySummary>('/api/history/summary'),

  getAlerts: (severity?: string, limit = 100) => {
    const params = new URLSearchParams({ limit: String(limit) });
    if (severity && severity !== 'ALL') params.set('severity', severity);
    return request<{ alerts: AlertRecord[]; unacknowledgedCount: number }>(`/api/alerts?${params.toString()}`);
  },

  acknowledgeAlert: (id: number) =>
    request<{ alert: AlertRecord }>(`/api/alerts/${id}/acknowledge`, { method: 'POST' }),

  getSmsLogs: (limit = 50) =>
    request<{ logs: SmsLogRecord[] }>(`/api/sms-logs?limit=${limit}`),

  getCurrentUser: () =>
    request<{ authenticated: boolean; user: AdminUser | null }>('/api/auth/me'),

  login: (username: string, password: string) =>
    request<{ token: string; user: AdminUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),

  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ ok: boolean; message: string }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),

  getSettings: () =>
    request<{ settings: AdminSettings; serial: SerialStatusInfo }>('/api/admin/settings'),

  updateSettings: (payload: Record<string, unknown>) =>
    request<{ settings: AdminSettings; syncedToHardware: boolean }>('/api/admin/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  getSerialPorts: () =>
    request<{ ports: SerialPortOption[]; status: SerialStatusInfo }>('/api/admin/serial/ports'),

  connectSerial: (portPath: string, baudRate?: number) =>
    request<{ ok: boolean; message: string; status: SerialStatusInfo }>('/api/admin/serial/connect', {
      method: 'POST',
      body: JSON.stringify({ portPath, baudRate }),
    }),

  disconnectSerial: () =>
    request<{ ok: boolean; status: SerialStatusInfo }>('/api/admin/serial/disconnect', {
      method: 'POST',
    }),

  testBuzzer: (durationMs = 1500) =>
    request<{ ok: boolean; message: string }>('/api/admin/buzzer/test', {
      method: 'POST',
      body: JSON.stringify({ durationMs }),
    }),

  resetEsp32Totals: () =>
    request<{ ok: boolean; message: string }>('/api/admin/esp32/reset-totals', {
      method: 'POST',
    }),

  sendTestSms: (mobile?: string) =>
    request<{
      status: 'sent' | 'failed' | 'not_configured' | 'disabled';
      httpStatus: number | null;
      providerResponse: string;
      recipient: string;
    }>('/api/admin/sms/test', {
      method: 'POST',
      body: JSON.stringify({ mobile }),
    }),
};
