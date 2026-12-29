import type {
  AdminSettings,
  AdminUser,
  AlertRecord,
  DailyRecord,
  HistorySummary,
  HourlyRecord,
  SmsLogRecord,
  TelemetrySample,
} from '../types';

const KEYS = {
  settings: 'aquapulse_settings_v1',
  hourly: 'aquapulse_hourly_v1',
  samples: 'aquapulse_samples_v1',
  alerts: 'aquapulse_alerts_v1',
  smsLogs: 'aquapulse_sms_logs_v1',
  authCreds: 'aquapulse_admin_creds_v1',
  session: 'aquapulse_admin_session_v1',
};

interface InternalSettings {
  settings_version?: number;
  motor1_max_flow_lpm: number;
  motor2_max_flow_lpm: number;
  motor2_warning_lpm: number;
  motor2_critical_lpm: number;
  motor2_hysteresis_lpm: number;
  flow_level_steps: number;
  motor2_level_offset: number;
  serial_port: string;
  serial_baud_rate: number;
  serial_auto_connect: boolean;
  sms_alerts_enabled: boolean;
  sms_recipient_mobile: string;
  fast2sms_api_key: string;
  sms_cooldown_minutes: number;
  updated_at: string;
}

interface StoredHourlyRecord extends HourlyRecord {
  m1_flow_sum: number;
  m2_flow_sum: number;
}

interface StoredCreds {
  username: string;
  salt: string;
  hashHex: string;
  fullName: string;
  mustChangePassword: boolean;
}

const DEFAULT_SETTINGS: InternalSettings = {
  settings_version: 2,
  motor1_max_flow_lpm: 150,
  motor2_max_flow_lpm: 150,
  motor2_warning_lpm: 60,
  motor2_critical_lpm: 60,
  motor2_hysteresis_lpm: 3,
  flow_level_steps: 30,
  motor2_level_offset: 5,
  serial_port: 'Web Serial USB',
  serial_baud_rate: 115200,
  serial_auto_connect: false,
  sms_alerts_enabled: false,
  sms_recipient_mobile: '',
  fast2sms_api_key: '',
  sms_cooldown_minutes: 10,
  updated_at: new Date().toISOString(),
};

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors gracefully
  }
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await window.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function randomSalt(): string {
  const buf = new Uint8Array(12);
  window.crypto.getRandomValues(buf);
  return Array.from(buf)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function normalizeIndianMobile(input: string): string | null {
  const digits = input.replace(/\D/g, '');
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) return digits;
  if (digits.length === 12 && digits.startsWith('91') && /^[6-9]\d{9}$/.test(digits.slice(2))) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0') && /^[6-9]\d{9}$/.test(digits.slice(1))) return digits.slice(1);
  return null;
}

function maskApiKey(key: string): string {
  const t = key.trim();
  if (!t) return '';
  if (t.length <= 6) return '••••••';
  return `${'•'.repeat(Math.min(12, t.length - 4))}${t.slice(-4)}`;
}

export function getInternalSettings(): InternalSettings {
  const saved = readJson<Partial<InternalSettings>>(KEYS.settings, {});
  const merged = { ...DEFAULT_SETTINGS, ...saved };
  // One-time upgrade: move legacy default M2 critical (20) to 60 L/min
  if ((saved.settings_version ?? 1) < 2 && saved.motor2_critical_lpm === 20) {
    merged.motor2_critical_lpm = 60;
    merged.settings_version = 2;
    writeJson(KEYS.settings, merged);
  }
  return merged;
}

export function getPublicSettings(): AdminSettings {
  const s = getInternalSettings();
  return {
    motor1_max_flow_lpm: s.motor1_max_flow_lpm,
    motor2_max_flow_lpm: s.motor2_max_flow_lpm,
    motor2_warning_lpm: s.motor2_warning_lpm,
    motor2_critical_lpm: s.motor2_critical_lpm,
    motor2_hysteresis_lpm: s.motor2_hysteresis_lpm,
    flow_level_steps: s.flow_level_steps,
    motor2_level_offset: s.motor2_level_offset,
    serial_port: s.serial_port,
    serial_baud_rate: s.serial_baud_rate,
    serial_auto_connect: s.serial_auto_connect,
    sms_alerts_enabled: s.sms_alerts_enabled,
    sms_recipient_mobile: s.sms_recipient_mobile,
    fast2sms_api_key_configured: Boolean(s.fast2sms_api_key.trim()),
    fast2sms_api_key_masked: maskApiKey(s.fast2sms_api_key),
    sms_cooldown_minutes: s.sms_cooldown_minutes,
    updated_at: s.updated_at,
  };
}

export function updateSettings(patch: Record<string, unknown>): AdminSettings {
  const cur = getInternalSettings();
  const nextWarn = typeof patch.motor2_warning_lpm === 'number' ? patch.motor2_warning_lpm : cur.motor2_warning_lpm;
  const nextCrit = typeof patch.motor2_critical_lpm === 'number' ? patch.motor2_critical_lpm : cur.motor2_critical_lpm;
  if (nextCrit > nextWarn) {
    throw new Error('Critical threshold cannot be higher than Warning threshold.');
  }

  let nextMobile = cur.sms_recipient_mobile;
  if (typeof patch.sms_recipient_mobile === 'string') {
    const trimmed = patch.sms_recipient_mobile.trim();
    if (trimmed === '') {
      nextMobile = '';
    } else {
      const norm = normalizeIndianMobile(trimmed);
      if (!norm) throw new Error('Enter a valid 10-digit Indian mobile number (e.g. 9876543210).');
      nextMobile = norm;
    }
  }

  let nextKey = cur.fast2sms_api_key;
  if (patch.clear_fast2sms_api_key === true) {
    nextKey = '';
  } else if (typeof patch.fast2sms_api_key === 'string' && patch.fast2sms_api_key.trim()) {
    nextKey = patch.fast2sms_api_key.trim();
  }

  const next: InternalSettings = {
    ...cur,
    motor1_max_flow_lpm: typeof patch.motor1_max_flow_lpm === 'number' ? patch.motor1_max_flow_lpm : cur.motor1_max_flow_lpm,
    motor2_max_flow_lpm: typeof patch.motor2_max_flow_lpm === 'number' ? patch.motor2_max_flow_lpm : cur.motor2_max_flow_lpm,
    motor2_warning_lpm: nextWarn,
    motor2_critical_lpm: nextCrit,
    motor2_hysteresis_lpm: typeof patch.motor2_hysteresis_lpm === 'number' ? patch.motor2_hysteresis_lpm : cur.motor2_hysteresis_lpm,
    flow_level_steps: typeof patch.flow_level_steps === 'number' ? Math.round(patch.flow_level_steps) : cur.flow_level_steps,
    motor2_level_offset: typeof patch.motor2_level_offset === 'number' ? Math.round(patch.motor2_level_offset) : cur.motor2_level_offset,
    serial_baud_rate: typeof patch.serial_baud_rate === 'number' ? Math.round(patch.serial_baud_rate) : cur.serial_baud_rate,
    sms_alerts_enabled: typeof patch.sms_alerts_enabled === 'boolean' ? patch.sms_alerts_enabled : cur.sms_alerts_enabled,
    sms_recipient_mobile: nextMobile,
    fast2sms_api_key: nextKey,
    sms_cooldown_minutes: typeof patch.sms_cooldown_minutes === 'number' ? Math.round(patch.sms_cooldown_minutes) : cur.sms_cooldown_minutes,
    updated_at: new Date().toISOString(),
  };

  writeJson(KEYS.settings, next);
  return getPublicSettings();
}

export function getLocalHourInfo(date: Date): { hourBucket: string; dateStr: string; hourNum: number } {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hour = String(date.getHours()).padStart(2, '0');
  return {
    dateStr: `${year}-${month}-${day}`,
    hourNum: date.getHours(),
    hourBucket: `${year}-${month}-${day}T${hour}:00:00`,
  };
}

export function calculateLevels(
  m1FlowLpm: number,
  maxFlowLpm: number,
  steps: number,
  offset: number
): { m1Level: number; m2Level: number } {
  const safeMax = maxFlowLpm > 0 ? maxFlowLpm : 150;
  const m1Level = Math.round(Math.max(0, Math.min(1, m1FlowLpm / safeMax)) * steps);
  // Motor 2 level indicator ALWAYS stays `offset` (default 5) levels lower than Motor 1
  const m2Level = Math.max(0, m1Level - offset);
  return { m1Level, m2Level };
}

export function recordHourlySample(params: {
  date: Date;
  deltaM1Litres: number;
  deltaM2Litres: number;
  m1FlowLpm: number;
  m2FlowLpm: number;
  alarmTriggered: boolean;
}): { hourBucket: string; m1Litres: number; m2Litres: number; totalLitres: number } {
  const info = getLocalHourInfo(params.date);
  const nowIso = params.date.toISOString();
  const map = readJson<Record<string, StoredHourlyRecord>>(KEYS.hourly, {});
  const existing = map[info.hourBucket];

  if (!existing) {
    map[info.hourBucket] = {
      hour_bucket: info.hourBucket,
      date_str: info.dateStr,
      hour_num: info.hourNum,
      m1_litres: Number(params.deltaM1Litres.toFixed(4)),
      m2_litres: Number(params.deltaM2Litres.toFixed(4)),
      total_litres: Number((params.deltaM1Litres + params.deltaM2Litres).toFixed(4)),
      m1_avg_flow: Number(params.m1FlowLpm.toFixed(2)),
      m2_avg_flow: Number(params.m2FlowLpm.toFixed(2)),
      m1_min_flow: params.m1FlowLpm,
      m2_min_flow: params.m2FlowLpm,
      m1_max_flow: params.m1FlowLpm,
      m2_max_flow: params.m2FlowLpm,
      m1_flow_sum: params.m1FlowLpm,
      m2_flow_sum: params.m2FlowLpm,
      sample_count: 1,
      alarm_count: params.alarmTriggered ? 1 : 0,
      recorded_at: nowIso,
      updated_at: nowIso,
    };
  } else {
    const count = existing.sample_count + 1;
    const m1Sum = existing.m1_flow_sum + params.m1FlowLpm;
    const m2Sum = existing.m2_flow_sum + params.m2FlowLpm;
    existing.m1_litres = Number((existing.m1_litres + params.deltaM1Litres).toFixed(4));
    existing.m2_litres = Number((existing.m2_litres + params.deltaM2Litres).toFixed(4));
    existing.total_litres = Number((existing.m1_litres + existing.m2_litres).toFixed(4));
    existing.m1_flow_sum = m1Sum;
    existing.m2_flow_sum = m2Sum;
    existing.sample_count = count;
    existing.m1_avg_flow = Number((m1Sum / count).toFixed(2));
    existing.m2_avg_flow = Number((m2Sum / count).toFixed(2));
    existing.m1_min_flow = Math.min(existing.m1_min_flow, params.m1FlowLpm);
    existing.m2_min_flow = Math.min(existing.m2_min_flow, params.m2FlowLpm);
    existing.m1_max_flow = Math.max(existing.m1_max_flow, params.m1FlowLpm);
    existing.m2_max_flow = Math.max(existing.m2_max_flow, params.m2FlowLpm);
    existing.alarm_count += params.alarmTriggered ? 1 : 0;
    existing.updated_at = nowIso;
  }

  writeJson(KEYS.hourly, map);
  const cur = map[info.hourBucket];
  return {
    hourBucket: info.hourBucket,
    m1Litres: Number(cur.m1_litres.toFixed(2)),
    m2Litres: Number(cur.m2_litres.toFixed(2)),
    totalLitres: Number(cur.total_litres.toFixed(2)),
  };
}

export function getHourlyRecords(dateFilter?: string, limit = 168): HourlyRecord[] {
  const map = readJson<Record<string, StoredHourlyRecord>>(KEYS.hourly, {});
  const list = Object.values(map).sort((a, b) => a.hour_bucket.localeCompare(b.hour_bucket));
  const filtered = dateFilter ? list.filter((r) => r.date_str === dateFilter) : list.slice(-limit);
  return filtered.map(({ m1_flow_sum: _a, m2_flow_sum: _b, ...rest }) => rest);
}

export function getDailyRecords(days = 30): DailyRecord[] {
  const rows = getHourlyRecords(undefined, 2000);
  const byDate = new Map<string, DailyRecord & { m1FlowAcc: number; m2FlowAcc: number }>();

  for (const r of rows) {
    const cur = byDate.get(r.date_str);
    if (!cur) {
      byDate.set(r.date_str, {
        date_str: r.date_str,
        m1_litres: r.m1_litres,
        m2_litres: r.m2_litres,
        total_litres: r.total_litres,
        m1_avg_flow: r.m1_avg_flow,
        m2_avg_flow: r.m2_avg_flow,
        hours_recorded: 1,
        alarm_count: r.alarm_count,
        m1FlowAcc: r.m1_avg_flow,
        m2FlowAcc: r.m2_avg_flow,
      });
    } else {
      cur.m1_litres += r.m1_litres;
      cur.m2_litres += r.m2_litres;
      cur.total_litres += r.total_litres;
      cur.hours_recorded += 1;
      cur.alarm_count += r.alarm_count;
      cur.m1FlowAcc += r.m1_avg_flow;
      cur.m2FlowAcc += r.m2_avg_flow;
      cur.m1_avg_flow = cur.m1FlowAcc / cur.hours_recorded;
      cur.m2_avg_flow = cur.m2FlowAcc / cur.hours_recorded;
    }
  }

  return Array.from(byDate.values())
    .sort((a, b) => a.date_str.localeCompare(b.date_str))
    .slice(-days)
    .map(({ m1FlowAcc: _a, m2FlowAcc: _b, ...rest }) => ({
      ...rest,
      m1_litres: Number(rest.m1_litres.toFixed(2)),
      m2_litres: Number(rest.m2_litres.toFixed(2)),
      total_litres: Number(rest.total_litres.toFixed(2)),
      m1_avg_flow: Number(rest.m1_avg_flow.toFixed(2)),
      m2_avg_flow: Number(rest.m2_avg_flow.toFixed(2)),
    }));
}

export function getHistorySummary(): HistorySummary {
  const now = new Date();
  const info = getLocalHourInfo(now);
  const allHourly = getHourlyRecords(undefined, 2000);
  const todayRows = allHourly.filter((r) => r.date_str === info.dateStr);
  const currentHourRow = allHourly.find((r) => r.hour_bucket === info.hourBucket);
  const availableDates = Array.from(new Set(allHourly.map((r) => r.date_str))).sort((a, b) => b.localeCompare(a));

  return {
    todayDate: info.dateStr,
    currentHourBucket: info.hourBucket,
    currentHour: {
      m1_litres: Number((currentHourRow?.m1_litres ?? 0).toFixed(2)),
      m2_litres: Number((currentHourRow?.m2_litres ?? 0).toFixed(2)),
      total_litres: Number((currentHourRow?.total_litres ?? 0).toFixed(2)),
      sample_count: currentHourRow?.sample_count ?? 0,
    },
    today: {
      m1_litres: Number(todayRows.reduce((s, r) => s + r.m1_litres, 0).toFixed(2)),
      m2_litres: Number(todayRows.reduce((s, r) => s + r.m2_litres, 0).toFixed(2)),
      total_litres: Number(todayRows.reduce((s, r) => s + r.total_litres, 0).toFixed(2)),
      hours_recorded: todayRows.length,
    },
    overall: {
      m1_litres: Number(allHourly.reduce((s, r) => s + r.m1_litres, 0).toFixed(2)),
      m2_litres: Number(allHourly.reduce((s, r) => s + r.m2_litres, 0).toFixed(2)),
      total_litres: Number(allHourly.reduce((s, r) => s + r.total_litres, 0).toFixed(2)),
      total_hours_recorded: allHourly.length,
      total_days_recorded: availableDates.length,
      total_alarms: allHourly.reduce((s, r) => s + r.alarm_count, 0),
      first_record_at: allHourly[0]?.recorded_at ?? null,
      last_record_at: allHourly[allHourly.length - 1]?.updated_at ?? null,
    },
    availableDates,
  };
}

export function getCurrentHourTotals(): { hourBucket: string; m1Litres: number; m2Litres: number; totalLitres: number } {
  const info = getLocalHourInfo(new Date());
  const map = readJson<Record<string, StoredHourlyRecord>>(KEYS.hourly, {});
  const cur = map[info.hourBucket];
  return {
    hourBucket: info.hourBucket,
    m1Litres: Number((cur?.m1_litres ?? 0).toFixed(2)),
    m2Litres: Number((cur?.m2_litres ?? 0).toFixed(2)),
    totalLitres: Number((cur?.total_litres ?? 0).toFixed(2)),
  };
}

export function appendSample(sample: TelemetrySample): void {
  const list = readJson<TelemetrySample[]>(KEYS.samples, []);
  list.push(sample);
  writeJson(KEYS.samples, list.slice(-120));
}

export function getRecentSamples(limit = 60): TelemetrySample[] {
  return readJson<TelemetrySample[]>(KEYS.samples, []).slice(-limit);
}

export function exportHourlyCsv(dateFilter?: string): void {
  const rows = getHourlyRecords(dateFilter, 2000);
  const header = 'hour_bucket,date,hour,motor1_litres,motor2_litres,total_litres,motor1_avg_lpm,motor2_avg_lpm,sample_count,alarm_count';
  const lines = rows.map((r) =>
    [r.hour_bucket, r.date_str, r.hour_num, r.m1_litres, r.m2_litres, r.total_litres, r.m1_avg_flow, r.m2_avg_flow, r.sample_count, r.alarm_count].join(',')
  );
  const blob = new Blob([[header, ...lines].join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `water-consumption-${dateFilter || 'all'}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function appendAlert(alert: Omit<AlertRecord, 'id'>): AlertRecord {
  const list = readJson<AlertRecord[]>(KEYS.alerts, []);
  const nextId = (list[0]?.id ?? 0) + 1;
  const full: AlertRecord = { id: nextId, ...alert };
  writeJson(KEYS.alerts, [full, ...list].slice(0, 200));
  return full;
}

export function getAlerts(severity?: string, limit = 100): { alerts: AlertRecord[]; unacknowledgedCount: number } {
  const list = readJson<AlertRecord[]>(KEYS.alerts, []);
  const filtered = severity && severity !== 'ALL' ? list.filter((a) => a.severity === severity) : list;
  const unacknowledgedCount = list.filter(
    (a) => !a.acknowledged && (a.severity === 'WARNING' || a.severity === 'CRITICAL')
  ).length;
  return { alerts: filtered.slice(0, limit), unacknowledgedCount };
}

export function acknowledgeAlert(id: number, username: string): AlertRecord | null {
  const list = readJson<AlertRecord[]>(KEYS.alerts, []);
  const found = list.find((a) => a.id === id);
  if (!found) return null;
  found.acknowledged = 1;
  found.acknowledged_by = username;
  found.acknowledged_at = new Date().toISOString();
  writeJson(KEYS.alerts, list);
  return found;
}

export function appendSmsLog(entry: Omit<SmsLogRecord, 'id'>): SmsLogRecord {
  const list = readJson<SmsLogRecord[]>(KEYS.smsLogs, []);
  const nextId = (list[0]?.id ?? 0) + 1;
  const full: SmsLogRecord = { id: nextId, ...entry };
  writeJson(KEYS.smsLogs, [full, ...list].slice(0, 100));
  return full;
}

export function getSmsLogs(limit = 50): SmsLogRecord[] {
  return readJson<SmsLogRecord[]>(KEYS.smsLogs, []).slice(0, limit);
}

export async function dispatchSmsAlert(params: {
  message: string;
  recipientOverride?: string;
  alertId?: number | null;
  forceSend?: boolean;
}): Promise<{
  status: 'sent' | 'failed' | 'not_configured' | 'disabled';
  httpStatus: number | null;
  providerResponse: string;
  recipient: string;
}> {
  const settings = getInternalSettings();
  const apiKey = settings.fast2sms_api_key.trim();
  const rawRecipient = (params.recipientOverride ?? settings.sms_recipient_mobile).trim();
  const mobile = normalizeIndianMobile(rawRecipient);

  if (!params.forceSend && !settings.sms_alerts_enabled) {
    const res = {
      status: 'disabled' as const,
      httpStatus: null,
      providerResponse: 'SMS alerts are disabled in Admin Settings.',
      recipient: mobile ?? rawRecipient,
    };
    appendSmsLog({
      alert_id: params.alertId ?? null,
      recipient: rawRecipient || 'unconfigured',
      message: params.message,
      provider: 'fast2sms',
      status: res.status,
      http_status: null,
      provider_response: res.providerResponse,
      created_at: new Date().toISOString(),
    });
    return res;
  }

  if (!apiKey || !mobile) {
    const res = {
      status: 'not_configured' as const,
      httpStatus: null,
      providerResponse: !apiKey
        ? 'Fast2SMS API key is not configured.'
        : 'Enter a valid 10-digit Indian mobile number.',
      recipient: mobile ?? rawRecipient,
    };
    appendSmsLog({
      alert_id: params.alertId ?? null,
      recipient: rawRecipient || 'unconfigured',
      message: params.message,
      provider: 'fast2sms',
      status: res.status,
      http_status: null,
      provider_response: res.providerResponse,
      created_at: new Date().toISOString(),
    });
    return res;
  }

  // Attempt direct Fast2SMS BulkV2 API call; honestly log CORS/network failures
  try {
    const response = await fetch('https://www.fast2sms.com/dev/bulkV2', {
      method: 'POST',
      headers: {
        authorization: apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        route: 'q',
        message: params.message,
        numbers: mobile,
      }),
    });
    const text = await response.text();
    let parsed: { return?: boolean; message?: string | string[] } | null = null;
    try {
      parsed = JSON.parse(text) as { return?: boolean; message?: string | string[] };
    } catch {
      // ignore non-JSON
    }
    const ok = response.ok && parsed?.return === true;
    const providerResponse = parsed?.message
      ? Array.isArray(parsed.message)
        ? parsed.message.join('; ')
        : String(parsed.message)
      : text.slice(0, 260);
    const res = {
      status: ok ? ('sent' as const) : ('failed' as const),
      httpStatus: response.status,
      providerResponse,
      recipient: mobile,
    };
    appendSmsLog({
      alert_id: params.alertId ?? null,
      recipient: mobile,
      message: params.message,
      provider: 'fast2sms',
      status: res.status,
      http_status: res.httpStatus,
      provider_response: res.providerResponse,
      created_at: new Date().toISOString(),
    });
    return res;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const res = {
      status: 'failed' as const,
      httpStatus: null,
      providerResponse: `Browser blocked direct Fast2SMS call (CORS/network: ${msg}). Use a server-side proxy for live carrier SMS.`,
      recipient: mobile,
    };
    appendSmsLog({
      alert_id: params.alertId ?? null,
      recipient: mobile,
      message: params.message,
      provider: 'fast2sms',
      status: res.status,
      http_status: null,
      provider_response: res.providerResponse,
      created_at: new Date().toISOString(),
    });
    return res;
  }
}

async function ensureDefaultCreds(): Promise<StoredCreds> {
  const existing = readJson<StoredCreds | null>(KEYS.authCreds, null);
  if (existing) return existing;
  const salt = randomSalt();
  const hashHex = await sha256Hex(`${salt}:WaterAdmin@2026`);
  const creds: StoredCreds = {
    username: 'admin',
    salt,
    hashHex,
    fullName: 'System Administrator',
    mustChangePassword: true,
  };
  writeJson(KEYS.authCreds, creds);
  return creds;
}

export async function loginAdmin(username: string, password: string): Promise<AdminUser> {
  const creds = await ensureDefaultCreds();
  const candidate = await sha256Hex(`${creds.salt}:${password}`);
  if (username.trim() !== creds.username || candidate !== creds.hashHex) {
    throw new Error('Invalid username or password');
  }
  const settings = getInternalSettings();
  const user: AdminUser = {
    id: 1,
    username: creds.username,
    role: 'admin',
    full_name: creds.fullName,
    mobile_number: settings.sms_recipient_mobile,
    must_change_password: creds.mustChangePassword,
  };
  writeJson(KEYS.session, user);
  return user;
}

export function getSessionUser(): AdminUser | null {
  return readJson<AdminUser | null>(KEYS.session, null);
}

export function logoutAdmin(): void {
  window.localStorage.removeItem(KEYS.session);
}

export async function changeAdminPassword(currentPassword: string, newPassword: string): Promise<void> {
  if (newPassword.length < 8) throw new Error('New password must be at least 8 characters.');
  const creds = await ensureDefaultCreds();
  const candidate = await sha256Hex(`${creds.salt}:${currentPassword}`);
  if (candidate !== creds.hashHex) throw new Error('Current password is incorrect.');
  const newSalt = randomSalt();
  const newHash = await sha256Hex(`${newSalt}:${newPassword}`);
  writeJson<StoredCreds>(KEYS.authCreds, {
    ...creds,
    salt: newSalt,
    hashHex: newHash,
    mustChangePassword: false,
  });
  const sess = getSessionUser();
  if (sess) writeJson(KEYS.session, { ...sess, must_change_password: false });
}
