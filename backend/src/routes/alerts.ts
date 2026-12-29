import { Router } from 'express';
import { requireAdmin, type AuthenticatedRequest } from '../auth.js';
import { getDb, logAudit } from '../db.js';
import { broadcast } from '../ws.js';

const router = Router();

router.get('/alerts', (req, res) => {
  const limitRaw = Number(req.query.limit ?? 100);
  const limit = Number.isFinite(limitRaw) ? Math.min(500, Math.max(1, Math.round(limitRaw))) : 100;
  const severity = typeof req.query.severity === 'string' ? req.query.severity.toUpperCase() : '';

  const db = getDb();
  const rows =
    severity && ['NORMAL', 'WARNING', 'CRITICAL'].includes(severity)
      ? db
          .prepare('SELECT * FROM alerts WHERE severity = ? ORDER BY created_at DESC LIMIT ?')
          .all(severity, limit)
      : db.prepare('SELECT * FROM alerts ORDER BY created_at DESC LIMIT ?').all(limit);

  const unackedRow = db
    .prepare(
      "SELECT COUNT(*) as cnt FROM alerts WHERE acknowledged = 0 AND severity IN ('WARNING', 'CRITICAL')"
    )
    .get() as { cnt: number };

  res.json({ alerts: rows, unacknowledgedCount: Number(unackedRow.cnt) });
});

router.post('/alerts/:id/acknowledge', requireAdmin, (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid alert ID' });
    return;
  }

  const db = getDb();
  const existing = db.prepare('SELECT * FROM alerts WHERE id = ?').get(id);
  if (!existing) {
    res.status(404).json({ error: 'Alert not found' });
    return;
  }

  const now = new Date().toISOString();
  db.prepare(
    'UPDATE alerts SET acknowledged = 1, acknowledged_by = ?, acknowledged_at = ? WHERE id = ?'
  ).run(req.user!.username, now, id);

  const updated = db.prepare('SELECT * FROM alerts WHERE id = ?').get(id);
  logAudit(req.user!.username, 'ALERT_ACK', `Acknowledged alert #${id}`, req.ip);
  broadcast('alert', updated);

  res.json({ alert: updated });
});

router.get('/sms-logs', requireAdmin, (req, res) => {
  const limitRaw = Number(req.query.limit ?? 50);
  const limit = Number.isFinite(limitRaw) ? Math.min(200, Math.max(1, Math.round(limitRaw))) : 50;

  const rows = getDb()
    .prepare('SELECT * FROM sms_logs ORDER BY created_at DESC LIMIT ?')
    .all(limit);

  res.json({ logs: rows });
});

export default router;
