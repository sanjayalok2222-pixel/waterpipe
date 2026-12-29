import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';
import type { AlertRecord, LiveTelemetryState } from '../types';

export const DEFAULT_SUPABASE_URL = 'https://gbuudacrywivaumeadkz.supabase.co';
const STORAGE_URL_KEY = 'aquapulse_supabase_url_v1';
const STORAGE_KEY_KEY = 'aquapulse_supabase_anon_key_v1';

export interface SupabaseConfig {
  url: string;
  anonKey: string;
}

export interface SupabaseStatus {
  configured: boolean;
  connected: boolean;
  url: string;
  keyMasked: string;
  error: string | null;
}

function maskKey(key: string): string {
  const t = key.trim();
  if (!t) return '';
  if (t.length <= 10) return '••••••';
  return `${t.slice(0, 8)}••••${t.slice(-6)}`;
}

export function isValidSupabaseKeyFormat(key: string): boolean {
  const t = key.trim();
  return t.startsWith('eyJ') || t.startsWith('sb_publishable_');
}

export function getSupabaseConfig(): SupabaseConfig {
  const envUrl = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
  const envKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();

  let savedUrl = '';
  let savedKey = '';
  try {
    savedUrl = window.localStorage.getItem(STORAGE_URL_KEY) ?? '';
    savedKey = window.localStorage.getItem(STORAGE_KEY_KEY) ?? '';
  } catch {
    // ignore storage errors
  }

  return {
    url: (savedUrl || envUrl || DEFAULT_SUPABASE_URL).replace(/\/+$/, ''),
    anonKey: (savedKey || envKey).trim(),
  };
}

let cachedClient: SupabaseClient | null = null;
let cachedSignature = '';

export function saveSupabaseConfig(url: string, anonKey: string): void {
  const cleanUrl = (url.trim() || DEFAULT_SUPABASE_URL).replace(/\/+$/, '');
  const cleanKey = anonKey.trim();

  if (cleanKey && !isValidSupabaseKeyFormat(cleanKey)) {
    throw new Error(
      `"${cleanKey}" is a Project ID (not an API key). Open Supabase Dashboard → Project Settings → API Keys and paste the full "anon public" (eyJ...) or "Publishable" (sb_publishable_...) key.`
    );
  }

  try {
    window.localStorage.setItem(STORAGE_URL_KEY, cleanUrl);
    window.localStorage.setItem(STORAGE_KEY_KEY, cleanKey);
  } catch {
    // ignore
  }
  cachedClient = null;
  cachedSignature = '';
}

export function clearSupabaseKey(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY_KEY);
  } catch {
    // ignore
  }
  cachedClient = null;
  cachedSignature = '';
}

export function getSupabaseClient(): SupabaseClient | null {
  const cfg = getSupabaseConfig();
  if (!cfg.url || !cfg.anonKey || !isValidSupabaseKeyFormat(cfg.anonKey)) {
    return null;
  }
  const sig = `${cfg.url}|${cfg.anonKey}`;
  if (cachedClient && cachedSignature === sig) return cachedClient;

  cachedClient = createClient(cfg.url, cfg.anonKey, {
    auth: { persistSession: false },
  });
  cachedSignature = sig;
  return cachedClient;
}

export function getSupabaseStatusSummary(connected = false, error: string | null = null): SupabaseStatus {
  const cfg = getSupabaseConfig();
  const configured = Boolean(cfg.url && cfg.anonKey && isValidSupabaseKeyFormat(cfg.anonKey));
  return {
    configured,
    connected,
    url: cfg.url,
    keyMasked: maskKey(cfg.anonKey),
    error,
  };
}

export async function testSupabaseConnection(): Promise<{ ok: boolean; message: string }> {
  const client = getSupabaseClient();
  const cfg = getSupabaseConfig();
  if (!client) {
    return {
      ok: false,
      message: cfg.anonKey
        ? 'Invalid API key format. Copy the full anon public (eyJ...) or sb_publishable_... key from Supabase Project Settings → API Keys.'
        : 'Supabase Anon / Publishable API key missing. Paste it from Supabase Dashboard → Project Settings → API Keys.',
    };
  }

  const { error } = await client.from('system_settings').select('id').limit(1);
  if (error) {
    if (error.message.includes('does not exist') || error.code === '42P01') {
      return {
        ok: false,
        message: 'Connected to Supabase, but tables are not created yet. Run supabase/schema.sql in Supabase SQL Editor.',
      };
    }
    return { ok: false, message: `Supabase error: ${error.message}` };
  }

  return { ok: true, message: `Connected live to Supabase (${cfg.url})!` };
}

let lastCloudWriteMs = 0;

export async function pushTelemetryToSupabase(state: LiveTelemetryState): Promise<void> {
  const client = getSupabaseClient();
  if (!client || !state.hardwareConnected || state.m1FlowLpm === null || state.m2FlowLpm === null) return;

  // Throttle cloud inserts to max 1 every 2 seconds to stay well inside free-tier limits
  const nowMs = Date.now();
  if (nowMs - lastCloudWriteMs < 2000) return;
  lastCloudWriteMs = nowMs;

  const nowIso = state.lastUpdatedAt ?? new Date().toISOString();
  try {
    await client.from('telemetry_samples').insert({
      device_id: state.deviceId ?? 'ESP32-WATER-01',
      m1_flow_lpm: state.m1FlowLpm,
      m2_flow_lpm: state.m2FlowLpm,
      total_flow_lpm: state.totalFlowLpm ?? state.m1FlowLpm + state.m2FlowLpm,
      m1_total_litres: state.m1TotalLitres ?? 0,
      m2_total_litres: state.m2TotalLitres ?? 0,
      m1_level: state.m1Level ?? 0,
      m2_level: state.m2Level ?? 0,
      m1_relay_on: state.m1RelayOn ?? true,
      m2_relay_on: state.m2RelayOn ?? true,
      system_status: state.systemStatus,
      buzzer_active: state.buzzerActive,
      recorded_at: nowIso,
    });

    if (state.currentHourLitres.hourBucket) {
      const dateStr = state.currentHourLitres.hourBucket.slice(0, 10);
      const hourNum = Number(state.currentHourLitres.hourBucket.slice(11, 13)) || 0;
      await client.from('hourly_consumption').upsert(
        {
          hour_bucket: state.currentHourLitres.hourBucket,
          date_str: dateStr,
          hour_num: hourNum,
          m1_litres: state.currentHourLitres.m1Litres,
          m2_litres: state.currentHourLitres.m2Litres,
          total_litres: state.currentHourLitres.totalLitres,
          updated_at: nowIso,
        },
        { onConflict: 'hour_bucket' }
      );
    }
  } catch {
    // non-fatal cloud sync error; local UI & storage continue uninterrupted
  }
}

export async function pushAlertToSupabase(alert: Omit<AlertRecord, 'id'>): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    await client.from('alerts').insert({
      motor: alert.motor,
      severity: alert.severity,
      event_type: alert.event_type,
      flow_rate_lpm: alert.flow_rate_lpm,
      threshold_lpm: alert.threshold_lpm,
      message: alert.message,
      buzzer_triggered: Boolean(alert.buzzer_triggered),
      sms_status: alert.sms_status,
      acknowledged: Boolean(alert.acknowledged),
      created_at: alert.created_at,
    });
  } catch {
    // non-fatal
  }
}

export async function pushMotorCommandToSupabase(params: {
  command: string;
  targetMotor?: number;
  stateValue?: boolean;
  payload?: Record<string, unknown>;
}): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client) return false;
  try {
    const { error } = await client.from('motor_commands').insert({
      command: params.command,
      target_motor: params.targetMotor ?? null,
      state_value: params.stateValue ?? null,
      payload: params.payload ?? null,
    });
    return !error;
  } catch {
    return false;
  }
}

export interface RemoteTelemetryRow {
  device_id: string;
  m1_flow_lpm: number;
  m2_flow_lpm: number;
  total_flow_lpm: number;
  m1_total_litres: number;
  m2_total_litres: number;
  m1_level: number;
  m2_level: number;
  m1_relay_on: boolean;
  m2_relay_on: boolean;
  system_status: string;
  buzzer_active: boolean;
  recorded_at: string;
}

export function subscribeToCloudTelemetry(
  onSample: (row: RemoteTelemetryRow) => void
): () => void {
  const client = getSupabaseClient();
  if (!client) return () => {};

  const channel: RealtimeChannel = client
    .channel('aquapulse-live-telemetry')
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'telemetry_samples' },
      (payload) => {
        const row = payload.new as RemoteTelemetryRow;
        if (row && typeof row.m1_flow_lpm === 'number') {
          onSample(row);
        }
      }
    )
    .subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}
