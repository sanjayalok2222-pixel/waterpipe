import {
  acknowledgeAlert as storeAckAlert,
  changeAdminPassword,
  dispatchTelegramAlert,
  exportHourlyCsv,
  getAlerts as storeGetAlerts,
  getDailyRecords,
  getHistorySummary as storeGetHistorySummary,
  getHourlyRecords,
  getPublicSettings,
  getRecentSamples as storeGetRecentSamples,
  getSessionUser,
  getSmsLogs as storeGetSmsLogs,
  loginAdmin,
  logoutAdmin,
  updateSettings as storeUpdateSettings,
} from './services/localStore';
import { esp32WifiClient } from './services/esp32Wifi';
import { pushMotorCommandToSupabase } from './services/supabaseClient';
import { webSerialClient } from './services/webSerial';
import type {
  AdminSettings,
  AdminUser,
  AlertRecord,
  DailyRecord,
  HistorySummary,
  HourlyRecord,
  SerialPortOption,
  SerialStatusInfo,
  SmsLogRecord,
  TelemetrySample,
} from './types';

function getCurrentSerialStatus(): SerialStatusInfo {
  const s = getPublicSettings();
  return {
    connected: webSerialClient.isConnected(),
    portPath: webSerialClient.isConnected() ? 'USB (Web Serial)' : null,
    baudRate: s.serial_baud_rate,
    autoConnect: false,
    lastError: null,
    lastPacketAt: null,
    packetsReceived: 0,
  };
}

export const api = {
  getRecentSamples: async (limit = 60): Promise<{ samples: TelemetrySample[] }> => ({
    samples: storeGetRecentSamples(limit),
  }),

  getHistoryHourly: async (date?: string, limit = 168): Promise<{ records: HourlyRecord[] }> => ({
    records: getHourlyRecords(date, limit),
  }),

  getHistoryDaily: async (days = 30): Promise<{ records: DailyRecord[] }> => ({
    records: getDailyRecords(days),
  }),

  getHistorySummary: async (): Promise<HistorySummary> => storeGetHistorySummary(),

  exportHistoryCsv: (date?: string) => exportHourlyCsv(date),

  getAlerts: async (severity?: string, limit = 100): Promise<{ alerts: AlertRecord[]; unacknowledgedCount: number }> =>
    storeGetAlerts(severity, limit),

  acknowledgeAlert: async (id: number): Promise<{ alert: AlertRecord }> => {
    const user = getSessionUser();
    const updated = storeAckAlert(id, user?.username ?? 'admin');
    if (!updated) throw new Error('Alert not found');
    return { alert: updated };
  },

  getSmsLogs: async (limit = 50): Promise<{ logs: SmsLogRecord[] }> => ({
    logs: storeGetSmsLogs(limit),
  }),

  getCurrentUser: async (): Promise<{ authenticated: boolean; user: AdminUser | null }> => {
    const user = getSessionUser();
    return { authenticated: Boolean(user), user };
  },

  login: async (username: string, password: string): Promise<{ token: string; user: AdminUser }> => {
    const user = await loginAdmin(username, password);
    return { token: 'local-session', user };
  },

  logout: async (): Promise<{ ok: boolean }> => {
    logoutAdmin();
    return { ok: true };
  },

  changePassword: async (currentPassword: string, newPassword: string): Promise<{ ok: boolean; message: string }> => {
    await changeAdminPassword(currentPassword, newPassword);
    return { ok: true, message: 'Administrator password updated.' };
  },

  getSettings: async (): Promise<{ settings: AdminSettings; serial: SerialStatusInfo }> => ({
    settings: getPublicSettings(),
    serial: getCurrentSerialStatus(),
  }),

  updateSettings: async (
    payload: Record<string, unknown>
  ): Promise<{ settings: AdminSettings; syncedToHardware: boolean }> => {
    const settings = storeUpdateSettings(payload);
    const cfg = {
      m1_max: settings.motor1_max_flow_lpm,
      m2_max: settings.motor2_max_flow_lpm,
      m2_warn: settings.motor2_warning_lpm,
      m2_crit: settings.motor2_critical_lpm,
      hyst: settings.motor2_hysteresis_lpm,
    };
    const [wifiOk, usbOk] = await Promise.all([
      esp32WifiClient.sendConfig(cfg),
      webSerialClient.sendCommand({ cmd: 'config', ...cfg }),
    ]);
    return { settings, syncedToHardware: wifiOk || usbOk };
  },

  getSerialPorts: async (): Promise<{ ports: SerialPortOption[]; status: SerialStatusInfo }> => ({
    ports: [],
    status: getCurrentSerialStatus(),
  }),

  setMotorRelay: async (motor: 1 | 2, state: boolean): Promise<{ ok: boolean; message: string }> => {
    const wifiOk = await esp32WifiClient.sendMotorRelay(motor, state);
    const usbOk = !wifiOk && (await webSerialClient.sendCommand({ cmd: 'motor', motor, state }));
    const cloudOk = await pushMotorCommandToSupabase({
      command: 'motor',
      targetMotor: motor,
      stateValue: state,
    });
    if (!wifiOk && !usbOk && !cloudOk) {
      throw new Error('ESP32 is offline. Connect via Wi-Fi IP, USB Serial, or Supabase Cloud first.');
    }
    const via = wifiOk ? 'Wi-Fi IP' : usbOk ? 'USB Serial' : 'Supabase Cloud';
    return {
      ok: true,
      message: `Motor ${motor} relay command (${state ? 'ON' : 'OFF'}) sent via ${via}.`,
    };
  },

  setAlarmMute: async (muted: boolean): Promise<{ ok: boolean; message: string }> => {
    const wifiOk = await esp32WifiClient.sendMute(muted);
    const usbOk = !wifiOk && (await webSerialClient.sendCommand({ cmd: 'mute', state: muted }));
    const cloudOk = await pushMotorCommandToSupabase({ command: 'mute', stateValue: muted });
    if (!wifiOk && !usbOk && !cloudOk) {
      throw new Error('ESP32 is offline — web alarm muted locally.');
    }
    return {
      ok: true,
      message: muted ? 'ESP32 buzzer silenced.' : 'ESP32 buzzer unmuted.',
    };
  },

  setRemoteAlarm: async (active: boolean, severity: 'WARNING' | 'CRITICAL' | 'NORMAL' = 'WARNING'): Promise<{ ok: boolean; message: string }> => {
    const wifiOk = await esp32WifiClient.sendAlarm(active, severity);
    const usbOk = !wifiOk && (await webSerialClient.sendCommand({ cmd: 'alarm', active, severity }));
    const cloudOk = await pushMotorCommandToSupabase({
      command: 'alarm',
      stateValue: active,
      payload: { severity },
    });
    if (!wifiOk && !usbOk && !cloudOk) {
      throw new Error('ESP32 is offline — alarm updated on dashboard only.');
    }
    return {
      ok: true,
      message: active ? `Remote ${severity} alarm sent to ESP32.` : 'Alarm turned OFF & ESP32 buzzer stopped.',
    };
  },

  turnOffAllAlarms: async (): Promise<{ ok: boolean; message: string }> => {
    const wifiOk = (await esp32WifiClient.sendMute(true)) || (await esp32WifiClient.sendAlarm(false, 'NORMAL'));
    const usbMute = !wifiOk && (await webSerialClient.sendCommand({ cmd: 'mute', state: true }));
    const usbAlarm = !wifiOk && (await webSerialClient.sendCommand({ cmd: 'alarm', active: false, severity: 'NORMAL' }));
    const cloudOk = await pushMotorCommandToSupabase({ command: 'alarm_off', stateValue: false });
    if (wifiOk) return { ok: true, message: 'Alarm turned OFF on dashboard & ESP32 (Wi-Fi).' };
    if (usbMute || usbAlarm) return { ok: true, message: 'Alarm turned OFF on dashboard & ESP32 (USB).' };
    if (cloudOk) return { ok: true, message: 'Alarm turned OFF on dashboard & queued in Supabase.' };
    return { ok: true, message: 'Dashboard alarm turned OFF & muted locally.' };
  },

  clearBrowserHistory: (): void => {
    window.localStorage.removeItem('aquapulse_hourly_v1');
    window.localStorage.removeItem('aquapulse_samples_v1');
    window.localStorage.removeItem('aquapulse_alerts_v1');
  },

  testBuzzer: async (durationMs = 1500): Promise<{ ok: boolean; message: string }> => {
    const dur = Math.min(10000, Math.max(200, durationMs));
    const wifiOk = await esp32WifiClient.sendBuzzerTest(dur);
    const usbOk = !wifiOk && (await webSerialClient.sendCommand({ cmd: 'buzz_test', duration_ms: dur }));
    if (!wifiOk && !usbOk) {
      throw new Error('ESP32 is not connected. Connect via Wi-Fi IP Address or USB Serial first.');
    }
    return {
      ok: true,
      message: wifiOk
        ? 'Buzzer test command sent to ESP32 over Wi-Fi IP.'
        : 'Buzzer test command sent to ESP32 over USB.',
    };
  },

  resetEsp32Totals: async (): Promise<{ ok: boolean; message: string }> => {
    const wifiOk = await esp32WifiClient.sendResetTotals();
    const usbOk = !wifiOk && (await webSerialClient.sendCommand({ cmd: 'reset_totals' }));
    if (!wifiOk && !usbOk) {
      throw new Error('ESP32 is not connected via Wi-Fi IP or USB Serial.');
    }
    return { ok: true, message: 'Reset command sent to ESP32 totalizer.' };
  },

  sendTestTelegram: async (chatId?: string) =>
    dispatchTelegramAlert({
      message: `💧 <b>AquaPulse SCADA — Test Alert</b>\nTelegram alerts are connected and working!\nTime: ${new Date().toLocaleTimeString('en-IN', { hour12: true })}`,
      chatIdOverride: chatId,
      forceSend: true,
    }),
};
