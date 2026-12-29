import { Router } from 'express';
import { getDb, getSettings } from '../db.js';
import { serialBridge } from '../serialBridge.js';
import { telemetryManager } from '../telemetry.js';

const router = Router();

router.get('/status', (_req, res) => {
  const settings = getSettings();
  res.json({
    ok: true,
    service: 'Smart Water Flow Monitoring System',
    timestamp: new Date().toISOString(),
    serial: serialBridge.getStatus(),
    hardwareConnected: telemetryManager.getLiveState().hardwareConnected,
    thresholds: {
      motor1MaxFlowLpm: settings.motor1_max_flow_lpm,
      motor2MaxFlowLpm: settings.motor2_max_flow_lpm,
      motor2WarningLpm: settings.motor2_warning_lpm,
      motor2CriticalLpm: settings.motor2_critical_lpm,
      levelSteps: settings.flow_level_steps,
      motor2LevelOffset: settings.motor2_level_offset,
    },
    smsConfigured: Boolean(settings.fast2sms_api_key.trim() && settings.sms_recipient_mobile.trim()),
    smsEnabled: Boolean(settings.sms_alerts_enabled),
  });
});

router.get('/telemetry/live', (_req, res) => {
  res.json({
    telemetry: telemetryManager.getLiveState(),
    serial: serialBridge.getStatus(),
  });
});

router.get('/telemetry/recent', (req, res) => {
  const limitRaw = Number(req.query.limit ?? 60);
  const limit = Number.isFinite(limitRaw) ? Math.min(300, Math.max(10, Math.round(limitRaw))) : 60;

  const rows = getDb()
    .prepare(`
      SELECT
        id, device_id, m1_flow_lpm, m2_flow_lpm, total_flow_lpm,
        m1_total_litres, m2_total_litres, m1_level, m2_level,
        system_status, buzzer_active, recorded_at
      FROM telemetry_samples
      ORDER BY recorded_at DESC
      LIMIT ?
    `)
    .all(limit)
    .reverse();

  res.json({ samples: rows });
});

export default router;
