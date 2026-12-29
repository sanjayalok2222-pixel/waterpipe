export type SystemStatus = 'NORMAL' | 'WARNING' | 'CRITICAL' | 'OFFLINE';

export interface LiveTelemetryState {
  hardwareConnected: boolean;
  deviceId: string | null;
  firmwareVersion: string | null;
  uptimeSeconds: number | null;
  systemStatus: SystemStatus;
  m1FlowLpm: number | null;
  m2FlowLpm: number | null;
  totalFlowLpm: number | null;
  m1TotalLitres: number | null;
  m2TotalLitres: number | null;
  totalConsumptionLitres: number | null;
  m1Level: number | null;
  m2Level: number | null;
  levelSteps: number;
  motor2LevelOffset: number;
  motor1MaxFlowLpm: number;
  motor2MaxFlowLpm: number;
  motor2WarningLpm: number;
  motor2CriticalLpm: number;
  buzzerActive: boolean;
  m1RelayOn?: boolean;
  m2RelayOn?: boolean;
  alarmMuted?: boolean;
  gpm?: number | null;
  vibEvents?: number | null;
  singleSensorMode?: boolean;
  packetsReceived: number;
  lastUpdatedAt: string | null;
  currentHourLitres: {
    hourBucket: string;
    m1Litres: number;
    m2Litres: number;
    totalLitres: number;
  };
}

export interface SerialStatusInfo {
  connected: boolean;
  mode?: 'wifi' | 'usb' | 'none';
  ipAddress?: string | null;
  latencyMs?: number | null;
  portPath: string | null;
  baudRate: number;
  autoConnect: boolean;
  lastError: string | null;
  lastPacketAt: string | null;
  packetsReceived: number;
  rxBytes?: number;
  rxLines?: number;
  lastRawLines?: string[];
  hasPairedPort?: boolean;
}

export interface TelemetrySample {
  id: number;
  device_id: string;
  m1_flow_lpm: number;
  m2_flow_lpm: number;
  total_flow_lpm: number;
  m1_total_litres: number;
  m2_total_litres: number;
  m1_level: number;
  m2_level: number;
  system_status: SystemStatus;
  buzzer_active: number;
  recorded_at: string;
}

export interface HourlyRecord {
  hour_bucket: string;
  date_str: string;
  hour_num: number;
  m1_litres: number;
  m2_litres: number;
  total_litres: number;
  m1_avg_flow: number;
  m2_avg_flow: number;
  m1_min_flow: number;
  m2_min_flow: number;
  m1_max_flow: number;
  m2_max_flow: number;
  sample_count: number;
  alarm_count: number;
  recorded_at: string;
  updated_at: string;
}

export interface DailyRecord {
  date_str: string;
  m1_litres: number;
  m2_litres: number;
  total_litres: number;
  m1_avg_flow: number;
  m2_avg_flow: number;
  hours_recorded: number;
  alarm_count: number;
}

export interface HistorySummary {
  todayDate: string;
  currentHourBucket: string;
  currentHour: {
    m1_litres: number;
    m2_litres: number;
    total_litres: number;
    sample_count: number;
  };
  today: {
    m1_litres: number;
    m2_litres: number;
    total_litres: number;
    hours_recorded: number;
  };
  overall: {
    m1_litres: number;
    m2_litres: number;
    total_litres: number;
    total_hours_recorded: number;
    total_days_recorded: number;
    total_alarms: number;
    first_record_at: string | null;
    last_record_at: string | null;
  };
  availableDates: string[];
}

export interface AlertRecord {
  id: number;
  motor: string;
  severity: 'NORMAL' | 'WARNING' | 'CRITICAL';
  event_type: string;
  flow_rate_lpm: number;
  threshold_lpm: number;
  message: string;
  buzzer_triggered: number;
  sms_status: string;
  acknowledged: number;
  acknowledged_by: string | null;
  acknowledged_at: string | null;
  created_at: string;
}

export interface SmsLogRecord {
  id: number;
  alert_id: number | null;
  recipient: string;
  message: string;
  provider: 'telegram';
  status: 'sent' | 'failed' | 'not_configured' | 'disabled';
  http_status: number | null;
  provider_response: string | null;
  created_at: string;
}

export interface AdminUser {
  id: number;
  username: string;
  role: string;
  full_name: string;
  telegram_chat_id: string;
  must_change_password: boolean;
}

export interface AdminSettings {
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
  telegram_alerts_enabled: boolean;
  telegram_chat_id: string;
  telegram_bot_token_configured: boolean;
  telegram_bot_token_masked: string;
  telegram_cooldown_minutes: number;
  updated_at: string;
}

export interface SerialPortOption {
  path: string;
  manufacturer: string;
  serialNumber: string;
  vendorId: string;
  productId: string;
  friendlyName: string;
  likelyEsp32: boolean;
}
