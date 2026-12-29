-- =========================================================================
-- AquaPulse SCADA — Supabase PostgreSQL Schema
-- Project: https://gbuudacrywivaumeadkz.supabase.co
-- Run this once in: Supabase Dashboard -> SQL Editor -> New Query -> Run
-- =========================================================================

-- 1. Live ESP32 Telemetry Samples
CREATE TABLE IF NOT EXISTS public.telemetry_samples (
  id BIGSERIAL PRIMARY KEY,
  device_id TEXT NOT NULL DEFAULT 'ESP32-WATER-01',
  m1_flow_lpm DOUBLE PRECISION NOT NULL,
  m2_flow_lpm DOUBLE PRECISION NOT NULL,
  total_flow_lpm DOUBLE PRECISION NOT NULL,
  m1_total_litres DOUBLE PRECISION NOT NULL DEFAULT 0,
  m2_total_litres DOUBLE PRECISION NOT NULL DEFAULT 0,
  m1_level INTEGER NOT NULL DEFAULT 0,
  m2_level INTEGER NOT NULL DEFAULT 0,
  m1_relay_on BOOLEAN NOT NULL DEFAULT TRUE,
  m2_relay_on BOOLEAN NOT NULL DEFAULT TRUE,
  system_status TEXT NOT NULL DEFAULT 'NORMAL',
  buzzer_active BOOLEAN NOT NULL DEFAULT FALSE,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_telemetry_recorded_at
  ON public.telemetry_samples (recorded_at DESC);

-- 2. Permanent Hourly Water Consumption History (Motor 1 & Motor 2)
CREATE TABLE IF NOT EXISTS public.hourly_consumption (
  hour_bucket TEXT PRIMARY KEY,
  date_str TEXT NOT NULL,
  hour_num INTEGER NOT NULL,
  m1_litres DOUBLE PRECISION NOT NULL DEFAULT 0,
  m2_litres DOUBLE PRECISION NOT NULL DEFAULT 0,
  total_litres DOUBLE PRECISION NOT NULL DEFAULT 0,
  m1_avg_flow DOUBLE PRECISION NOT NULL DEFAULT 0,
  m2_avg_flow DOUBLE PRECISION NOT NULL DEFAULT 0,
  sample_count INTEGER NOT NULL DEFAULT 0,
  alarm_count INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_hourly_date_str
  ON public.hourly_consumption (date_str DESC, hour_num DESC);

-- 3. Warning & Critical Alarm Event Log
CREATE TABLE IF NOT EXISTS public.alerts (
  id BIGSERIAL PRIMARY KEY,
  motor TEXT NOT NULL DEFAULT 'Motor 2',
  severity TEXT NOT NULL,
  event_type TEXT NOT NULL,
  flow_rate_lpm DOUBLE PRECISION NOT NULL,
  threshold_lpm DOUBLE PRECISION NOT NULL,
  message TEXT NOT NULL,
  buzzer_triggered BOOLEAN NOT NULL DEFAULT FALSE,
  sms_status TEXT NOT NULL DEFAULT 'skipped',
  acknowledged BOOLEAN NOT NULL DEFAULT FALSE,
  acknowledged_by TEXT,
  acknowledged_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_alerts_created_at
  ON public.alerts (created_at DESC);

-- 4. Remote Control Commands (Web/Mobile -> ESP32 Relays & Buzzer)
CREATE TABLE IF NOT EXISTS public.motor_commands (
  id BIGSERIAL PRIMARY KEY,
  command TEXT NOT NULL,
  target_motor INTEGER,
  state_value BOOLEAN,
  payload JSONB,
  executed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. System Settings (Single Configuration Row id = 1)
CREATE TABLE IF NOT EXISTS public.system_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  motor1_max_flow_lpm DOUBLE PRECISION NOT NULL DEFAULT 150,
  motor2_max_flow_lpm DOUBLE PRECISION NOT NULL DEFAULT 150,
  motor2_warning_lpm DOUBLE PRECISION NOT NULL DEFAULT 60,
  motor2_critical_lpm DOUBLE PRECISION NOT NULL DEFAULT 60,
  flow_level_steps INTEGER NOT NULL DEFAULT 30,
  motor2_level_offset INTEGER NOT NULL DEFAULT 5,
  admin_mobile_number TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.system_settings (id) VALUES (1)
ON CONFLICT (id) DO NOTHING;

-- Enable Row Level Security (RLS) with open anon policies for IoT dashboard use
-- Tighten these policies before exposing sensitive production data publicly.
ALTER TABLE public.telemetry_samples ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hourly_consumption ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.motor_commands ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "anon_all_telemetry" ON public.telemetry_samples FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "anon_all_hourly" ON public.hourly_consumption FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "anon_all_alerts" ON public.alerts FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "anon_all_commands" ON public.motor_commands FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "anon_all_settings" ON public.system_settings FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Enable Supabase Realtime for live cross-device dashboard updates
ALTER PUBLICATION supabase_realtime ADD TABLE public.telemetry_samples;
ALTER PUBLICATION supabase_realtime ADD TABLE public.alerts;
ALTER PUBLICATION supabase_realtime ADD TABLE public.motor_commands;
