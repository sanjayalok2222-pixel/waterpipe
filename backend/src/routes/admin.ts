import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin, type AuthenticatedRequest } from '../auth.js';
import { getDb, getSettings, logAudit } from '../db.js';
import { serialBridge } from '../serialBridge.js';
import { normalizeIndianMobile, sendFast2Sms } from '../sms.js';
import { telemetryManager } from '../telemetry.js';
import { broadcast } from '../ws.js';

const router = Router();

// All admin routes require valid administrator authentication
router.use(requireAdmin);

function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 6) return '••••••';
  return `${'•'.repeat(Math.min(12, trimmed.length - 4))}${trimmed.slice(-4)}`;
}

function serializeSettings() {
  const s = getSettings();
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
    serial_auto_connect: Boolean(s.serial_auto_connect),
    sms_alerts_enabled: Boolean(s.sms_alerts_enabled),
    sms_recipient_mobile: s.sms_recipient_mobile,
    fast2sms_api_key_configured: Boolean(s.fast2sms_api_key.trim()),
    fast2sms_api_key_masked: maskApiKey(s.fast2sms_api_key),
    sms_cooldown_minutes: s.sms_cooldown_minutes,
    updated_at: s.updated_at,
  };
}

const updateSettingsSchema = z.object({
  motor1_max_flow_lpm: z.number().min(10).max(5000).optional(),
  motor2_max_flow_lpm: z.number().min(10).max(5000).optional(),
  motor2_warning_lpm: z.number().min(1).max(5000).optional(),
  motor2_critical_lpm: z.number().min(0).max(5000).optional(),
  motor2_hysteresis_lpm: z.number().min(0).max(50).optional(),
  flow_level_steps: z.number().int().min(10).max(100).optional(),
  motor2_level_offset: z.number().int().min(0).max(20).optional(),
  serial_port: z.string().max(120).optional(),
  serial_baud_rate: z.number().int().min(9600).max(921600).optional(),
  serial_auto_connect: z.boolean().optional(),
  sms_alerts_enabled: z.boolean().optional(),
  sms_recipient_mobile: z.string().max(24).optional(),
  fast2sms_api_key: z.string().max(256).optional(),
  clear_fast2sms_api_key: z.boolean().optional(),
  sms_cooldown_minutes: z.number().int().min(1).max(180).optional(),
});

router.get('/settings', (_req, res) => {
  res.json({
    settings: serializeSettings(),
    serial: serialBridge.getStatus(),
  });
});

router.put('/settings', (req: AuthenticatedRequest, res) => {
  const parsed = updateSettingsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid settings payload' });
    return;
  }

  const current = getSettings();
  const data = parsed.data;

  const nextWarning = data.motor2_warning_lpm ?? current.motor2_warning_lpm;
  const nextCritical = data.motor2_critical_lpm ?? current.motor2_critical_lpm;
  if (nextCritical >= nextWarning) {
    res.status(400).json({ error: 'Critical threshold must be lower than Warning threshold' });
    return;
  }

  let nextMobile = current.sms_recipient_mobile;
  if (data.sms_recipient_mobile !== undefined) {
    const trimmed = data.sms_recipient_mobile.trim();
    if (trimmed === '') {
      nextMobile = '';
    } else {
      const normalized = normalizeIndianMobile(trimmed);
      if (!normalized) {
        res.status(400).json({ error: 'Enter a valid 10-digit Indian mobile number (e.g. 9876543210)' });
        return;
      }
      nextMobile = normalized;
    }
  }

  let nextApiKey = current.fast2sms_api_key;
  if (data.clear_fast2sms_api_key) {
    nextApiKey = '';
  } else if (data.fast2sms_api_key && data.fast2sms_api_key.trim().length > 0) {
    nextApiKey = data.fast2sms_api_key.trim();
  }

  const now = new Date().toISOString();
  const db = getDb();

  db.prepare(`
    UPDATE system_settings SET
      motor1_max_flow_lpm = ?,
      motor2_max_flow_lpm = ?,
      motor2_warning_lpm = ?,
      motor2_critical_lpm = ?,
      motor2_hysteresis_lpm = ?,
      flow_level_steps = ?,
      motor2_level_offset = ?,
      serial_port = ?,
      serial_baud_rate = ?,
      serial_auto_connect = ?,
      sms_alerts_enabled = ?,
      sms_recipient_mobile = ?,
      fast2sms_api_key = ?,
      sms_cooldown_minutes = ?,
      updated_at = ?
    WHERE id = 1
  `).run(
    data.motor1_max_flow_lpm ?? current.motor1_max_flow_lpm,
    data.motor2_max_flow_lpm ?? current.motor2_max_flow_lpm,
    nextWarning,
    nextCritical,
    data.motor2_hysteresis_lpm ?? current.motor2_hysteresis_lpm,
    data.flow_level_steps ?? current.flow_level_steps,
    data.motor2_level_offset ?? current.motor2_level_offset,
    data.serial_port !== undefined ? data.serial_port.trim() : current.serial_port,
    data.serial_baud_rate ?? current.serial_baud_rate,
    data.serial_auto_connect !== undefined ? (data.serial_auto_connect ? 1 : 0) : current.serial_auto_connect,
    data.sms_alerts_enabled !== undefined ? (data.sms_alerts_enabled ? 1 : 0) : current.sms_alerts_enabled,
    nextMobile,
    nextApiKey,
    data.sms_cooldown_minutes ?? current.sms_cooldown_minutes,
    now
  );

  // Sync admin user mobile_number too for consistency
  if (data.sms_recipient_mobile !== undefined) {
    db.prepare('UPDATE users SET mobile_number = ?, updated_at = ? WHERE id = ?').run(
      nextMobile,
      now,
      req.user!.id
    );
  }

  telemetryManager.syncSettings();
  const syncedToHardware = serialBridge.syncConfigToEsp32();
  const updated = serializeSettings();

  logAudit(req.user!.username, 'SETTINGS_UPDATED', `Warn=${nextWarning}, Crit=${nextCritical}, Mobile=${nextMobile || 'none'}`, req.ip);
  broadcast('settings_updated', updated);
  broadcast('telemetry', telemetryManager.getLiveState());

  res.json({
    settings: updated,
    syncedToHardware,
  });
});

router.get('/serial/ports', async (_req, res) => {
  const ports = await serialBridge.listPorts();
  res.json({
    ports,
    status: serialBridge.getStatus(),
  });
});

const serialConnectSchema = z.object({
  portPath: z.string().trim().min(1).max(120),
  baudRate: z.number().int().min(9600).max(921600).optional(),
});

router.post('/serial/connect', async (req: AuthenticatedRequest, res) => {
  const parsed = serialConnectSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid serial port path is required' });
    return;
  }

  const baudRate = parsed.data.baudRate ?? getSettings().serial_baud_rate ?? 115200;
  getDb()
    .prepare('UPDATE system_settings SET serial_port = ?, serial_baud_rate = ?, updated_at = ? WHERE id = 1')
    .run(parsed.data.portPath, baudRate, new Date().toISOString());

  const result = await serialBridge.connect(parsed.data.portPath, baudRate);
  logAudit(
    req.user!.username,
    'SERIAL_CONNECT',
    `${parsed.data.portPath} @ ${baudRate} -> ${result.ok ? 'OK' : result.message}`,
    req.ip
  );
  res.status(result.ok ? 200 : 400).json({ ...result, status: serialBridge.getStatus() });
});

router.post('/serial/disconnect', async (req: AuthenticatedRequest, res) => {
  await serialBridge.disconnect();
  logAudit(req.user!.username, 'SERIAL_DISCONNECT', 'Disconnected ESP32 USB serial port', req.ip);
  res.json({ ok: true, status: serialBridge.getStatus() });
});

router.post('/buzzer/test', (req: AuthenticatedRequest, res) => {
  const durationMs = Number(req.body?.durationMs ?? 1500);
  const sent = serialBridge.triggerBuzzerTest(Number.isFinite(durationMs) ? durationMs : 1500);
  if (!sent) {
    res.status(409).json({
      ok: false,
      error: 'ESP32 is not connected over USB Serial. Connect the device first.',
    });
    return;
  }
  logAudit(req.user!.username, 'BUZZER_TEST', `Triggered buzzer test (${durationMs}ms)`, req.ip);
  res.json({ ok: true, message: 'Buzzer test command sent to ESP32' });
});

router.post('/esp32/reset-totals', (req: AuthenticatedRequest, res) => {
  const sent = serialBridge.resetDeviceTotals();
  if (!sent) {
    res.status(409).json({
      ok: false,
      error: 'ESP32 is not connected over USB Serial.',
    });
    return;
  }
  logAudit(req.user!.username, 'ESP32_RESET_TOTALS', 'Sent reset_totals command to ESP32', req.ip);
  res.json({ ok: true, message: 'Hardware totalizer reset command sent to ESP32' });
});

router.post('/sms/test', async (req: AuthenticatedRequest, res) => {
  const override = typeof req.body?.mobile === 'string' ? req.body.mobile.trim() : undefined;
  const result = await sendFast2Sms({
    message: `[WaterFlow Monitor] Test SMS alert from Smart Water Flow System at ${new Date().toLocaleTimeString('en-IN', { hour12: true })}.`,
    recipientOverride: override || undefined,
    forceSend: true,
  });
  logAudit(req.user!.username, 'SMS_TEST', `Status=${result.status}, Recipient=${result.recipient}`, req.ip);
  res.status(result.status === 'sent' ? 200 : 400).json(result);
});

router.get('/audit-logs', (req, res) => {
  const limitRaw = Number(req.query.limit ?? 50);
  const limit = Number.isFinite(limitRaw) ? Math.min(200, Math.max(1, Math.round(limitRaw))) : 50;
  const rows = getDb()
    .prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ?')
    .all(limit);
  res.json({ logs: rows });
});

export default router;
