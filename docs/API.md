# API, WebSocket & ESP32 Serial Protocol Reference

## 1. USB Serial Protocol (ESP32 ↔ Backend)

- **Baud Rate:** `115200` (8N1, newline-delimited JSON)

### ESP32 → Backend (every 1000 ms)

```json
{
  "device": "ESP32-WATER-01",
  "fw": "1.0.0",
  "m1_flow": 148.50,
  "m2_flow": 141.20,
  "m1_total": 1245.320,
  "m2_total": 1188.710,
  "m1_pulses": 33624,
  "m2_pulses": 32095,
  "alarm": false,
  "buzzer": false,
  "uptime": 412
}
```

### Backend → ESP32 Commands

| Command | Payload | Effect |
| --- | --- | --- |
| Alarm toggle | `{"cmd":"alarm","active":true,"severity":"WARNING","reason":"MOTOR2_LOW_FLOW_WARNING"}` | Switches physical display to WARNING & activates buzzer |
| Buzzer test | `{"cmd":"buzz_test","duration_ms":1500}` | Pulses buzzer for specified duration |
| Config sync | `{"cmd":"config","m1_max":150,"m2_max":150,"m2_warn":60,"m2_crit":20,"hyst":3}` | Updates ESP32 local autonomous thresholds |
| Reset totalizer | `{"cmd":"reset_totals"}` | Resets ESP32 pulse & litre counters |

---

## 2. REST API Endpoints

### Public Monitoring
- `GET /api/status` — Service health, serial connection status, active thresholds, SMS config flag.
- `GET /api/telemetry/live` — Latest live hardware state + serial link diagnostics.
- `GET /api/telemetry/recent?limit=60` — Recent real hardware telemetry samples for live charts.
- `GET /api/history/hourly?date=YYYY-MM-DD` — Permanent hourly consumption records (Motor 1 & Motor 2).
- `GET /api/history/daily?days=30` — Aggregated daily water consumption totals.
- `GET /api/history/summary` — Current hour, today, overall lifetime totals, and available dates.
- `GET /api/history/export?date=YYYY-MM-DD` — Download permanent consumption history as CSV.
- `GET /api/alerts?severity=WARNING&limit=100` — Warning, critical, and recovery event log.

### Authentication
- `POST /api/auth/login` — Body `{ username, password }`. Sets `HttpOnly` signed JWT cookie `waterpipe_session`.
- `POST /api/auth/logout` — Clears session cookie.
- `GET /api/auth/me` — Returns current authenticated admin user.
- `POST /api/auth/change-password` — (Admin) Updates administrator password.

### Administrator Protected Routes
- `GET /api/admin/settings` — Fetch settings (Fast2SMS API key is masked).
- `PUT /api/admin/settings` — Save motor capacities, thresholds, Fast2SMS API key, mobile number, cooldown, and sync to ESP32.
- `GET /api/admin/serial/ports` — Scan OS USB/COM serial ports (auto-flags ESP32 UART chips).
- `POST /api/admin/serial/connect` — Open specified COM port & baud rate.
- `POST /api/admin/serial/disconnect` — Close serial connection.
- `POST /api/admin/buzzer/test` — Trigger ESP32 buzzer test.
- `POST /api/admin/esp32/reset-totals` — Reset ESP32 onboard counters.
- `POST /api/admin/sms/test` — Send a real test SMS via Fast2SMS BulkV2 API.
- `GET /api/sms-logs?limit=50` — Fast2SMS HTTP delivery audit log.
- `POST /api/alerts/:id/acknowledge` — Acknowledge an active warning/critical alarm.
- `GET /api/admin/audit-logs?limit=50` — Admin security & configuration audit trail.

---

## 3. WebSocket Stream (`/ws`)

JSON envelope: `{ "type": "...", "payload": { ... }, "timestamp": "ISO-8601" }`

Message types:
- `snapshot` — Sent immediately upon connection (`{ telemetry, serial }`).
- `telemetry` — Broadcast on every incoming ESP32 hardware packet.
- `serial_status` — Broadcast when USB serial opens, closes, or errors.
- `alert` — Broadcast when a warning, critical, recovery, or acknowledgement occurs.
- `hourly_update` — Broadcast at hour rollover.
- `settings_updated` — Broadcast when admin saves configuration.
