import { Router } from 'express';
import { getDb } from '../db.js';

const router = Router();

router.get('/hourly', (req, res) => {
  const dateParam = typeof req.query.date === 'string' ? req.query.date.trim() : '';
  const limitRaw = Number(req.query.limit ?? 168); // up to 7 days by default
  const limit = Number.isFinite(limitRaw) ? Math.min(720, Math.max(1, Math.round(limitRaw))) : 168;

  const db = getDb();
  let rows;
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
    rows = db
      .prepare(`
        SELECT
          hour_bucket, date_str, hour_num,
          m1_litres, m2_litres, total_litres,
          m1_avg_flow, m2_avg_flow,
          m1_min_flow, m2_min_flow,
          m1_max_flow, m2_max_flow,
          sample_count, alarm_count, recorded_at, updated_at
        FROM hourly_consumption
        WHERE date_str = ?
        ORDER BY hour_num ASC
      `)
      .all(dateParam);
  } else {
    rows = db
      .prepare(`
        SELECT
          hour_bucket, date_str, hour_num,
          m1_litres, m2_litres, total_litres,
          m1_avg_flow, m2_avg_flow,
          m1_min_flow, m2_min_flow,
          m1_max_flow, m2_max_flow,
          sample_count, alarm_count, recorded_at, updated_at
        FROM hourly_consumption
        ORDER BY hour_bucket DESC
        LIMIT ?
      `)
      .all(limit)
      .reverse();
  }

  res.json({ records: rows });
});

router.get('/daily', (req, res) => {
  const daysRaw = Number(req.query.days ?? 30);
  const days = Number.isFinite(daysRaw) ? Math.min(365, Math.max(1, Math.round(daysRaw))) : 30;

  const rows = getDb()
    .prepare(`
      SELECT
        date_str,
        ROUND(SUM(m1_litres), 2) AS m1_litres,
        ROUND(SUM(m2_litres), 2) AS m2_litres,
        ROUND(SUM(total_litres), 2) AS total_litres,
        ROUND(AVG(m1_avg_flow), 2) AS m1_avg_flow,
        ROUND(AVG(m2_avg_flow), 2) AS m2_avg_flow,
        COUNT(*) AS hours_recorded,
        SUM(alarm_count) AS alarm_count
      FROM hourly_consumption
      GROUP BY date_str
      ORDER BY date_str DESC
      LIMIT ?
    `)
    .all(days)
    .reverse();

  res.json({ records: rows });
});

router.get('/summary', (_req, res) => {
  const db = getDb();
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const currentHourBucket = `${todayStr}T${String(now.getHours()).padStart(2, '0')}:00:00`;

  const overall = db
    .prepare(`
      SELECT
        COALESCE(ROUND(SUM(m1_litres), 2), 0) AS m1_litres,
        COALESCE(ROUND(SUM(m2_litres), 2), 0) AS m2_litres,
        COALESCE(ROUND(SUM(total_litres), 2), 0) AS total_litres,
        COUNT(*) AS total_hours_recorded,
        COUNT(DISTINCT date_str) AS total_days_recorded,
        COALESCE(SUM(alarm_count), 0) AS total_alarms,
        MIN(recorded_at) AS first_record_at,
        MAX(updated_at) AS last_record_at
      FROM hourly_consumption
    `)
    .get();

  const today = db
    .prepare(`
      SELECT
        COALESCE(ROUND(SUM(m1_litres), 2), 0) AS m1_litres,
        COALESCE(ROUND(SUM(m2_litres), 0), 0) AS m2_litres_raw,
        COALESCE(ROUND(SUM(m2_litres), 2), 0) AS m2_litres,
        COALESCE(ROUND(SUM(total_litres), 2), 0) AS total_litres,
        COUNT(*) AS hours_recorded
      FROM hourly_consumption
      WHERE date_str = ?
    `)
    .get(todayStr);

  const currentHour = db
    .prepare(`
      SELECT
        COALESCE(ROUND(m1_litres, 2), 0) AS m1_litres,
        COALESCE(ROUND(m2_litres, 2), 0) AS m2_litres,
        COALESCE(ROUND(total_litres, 2), 0) AS total_litres,
        COALESCE(sample_count, 0) AS sample_count
      FROM hourly_consumption
      WHERE hour_bucket = ?
    `)
    .get(currentHourBucket) ?? { m1_litres: 0, m2_litres: 0, total_litres: 0, sample_count: 0 };

  const availableDates = db
    .prepare('SELECT DISTINCT date_str FROM hourly_consumption ORDER BY date_str DESC LIMIT 90')
    .all()
    .map((r) => String(r.date_str));

  res.json({
    todayDate: todayStr,
    currentHourBucket,
    currentHour,
    today,
    overall,
    availableDates,
  });
});

router.get('/export', (req, res) => {
  const dateParam = typeof req.query.date === 'string' ? req.query.date.trim() : '';
  const db = getDb();

  const rows = /^\d{4}-\d{2}-\d{2}$/.test(dateParam)
    ? db
        .prepare('SELECT * FROM hourly_consumption WHERE date_str = ? ORDER BY hour_num ASC')
        .all(dateParam)
    : db.prepare('SELECT * FROM hourly_consumption ORDER BY hour_bucket DESC LIMIT 2000').all();

  const header = [
    'hour_bucket',
    'date',
    'hour',
    'motor1_litres',
    'motor2_litres',
    'total_litres',
    'motor1_avg_lpm',
    'motor2_avg_lpm',
    'motor1_min_lpm',
    'motor2_min_lpm',
    'motor1_max_lpm',
    'motor2_max_lpm',
    'sample_count',
    'alarm_count',
    'updated_at',
  ].join(',');

  const lines = rows.map((r) =>
    [
      r.hour_bucket,
      r.date_str,
      r.hour_num,
      r.m1_litres,
      r.m2_litres,
      r.total_litres,
      r.m1_avg_flow,
      r.m2_avg_flow,
      r.m1_min_flow,
      r.m2_min_flow,
      r.m1_max_flow,
      r.m2_max_flow,
      r.sample_count,
      r.alarm_count,
      r.updated_at,
    ].join(',')
  );

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="water-consumption-${dateParam || 'all'}.csv"`
  );
  res.send([header, ...lines].join('\n'));
});

export default router;
