# AquaPulse SCADA — Smart Water Flow Monitoring & Management System

A complete, real-time, industrial IoT **Smart Water Flow Monitoring and Management System** with direct **ESP32 USB Serial hardware integration**, live dual-motor monitoring, physical OLED/LCD display output, permanent **SQLite hourly consumption history**, buzzer warning alarm, **Fast2SMS** mobile alerts (India), and secure administrator authentication.

> **Zero Dummy Data Policy:** This application **never** generates fake or simulated motor flow readings. When no ESP32 is connected over USB, the dashboard transparently displays `ESP32 Offline — Awaiting Hardware Signal` until real JSON packets arrive from your microcontroller.

---

## Key Features

- **Real ESP32 USB Serial Integration**
  - Automatic port scanning & detection for CP210x, CH340, CH9102, FTDI, and Espressif native USB devices.
  - Bidirectional JSON communication at `115200` baud (live telemetry IN, buzzer alarm & threshold config sync OUT).
  - Supports **0.96" I2C OLED (SSD1306)** by default, plus compile-time switches for **16×2 I2C LCD** and **20×4 I2C LCD**.
- **Two Motor Flow Monitoring**
  - Initial configuration: **Motor 1: 150 L/min**, **Motor 2: 150 L/min**.
  - Precision radial SVG flow gauges + animated 30-segment vertical LED-style level indicators.
  - Enforces the exact indicator rule: **Motor 2's flow level indicator always remains 5 levels lower than Motor 1's indicator** (`max(0, m1Level - 5)`), while transparently displaying Motor 2's actual measured L/min reading for alarm monitoring.
- **Permanent Hourly Water Consumption History**
  - Built on Node.js native **SQLite (`node:sqlite`, WAL mode)** — zero external database server required.
  - Automatically accumulates separate **Motor 1** and **Motor 2** litres per hour directly into SQLite on every packet (survives page refreshes and server restarts).
  - Dedicated **Water Consumption History** page with **Hourly**, **Daily**, and **Overall** views, grouped comparison charts, date filtering, and **CSV export**.
- **Automatic Warning, Buzzer & Fast2SMS Alert Pipeline**
  - When **Motor 2 drops to ≤ 60 L/min** (warning) or **≤ 20 L/min** (critical):
    1. Activates the physical **ESP32 buzzer** (both remotely and autonomously locally on ESP32).
    2. Displays a high-contrast **`!! WARNING !! M2 LOW FLOW`** alert screen on the physical OLED/LCD display.
    3. Triggers a live flashing alert banner, toast notification, and permanent event log entry in the web dashboard.
    4. Dispatches a real SMS via **Fast2SMS BulkV2 API** (`https://www.fast2sms.com/dev/bulkV2`) to the registered administrator mobile number (with configurable cooldown to prevent SMS flooding).
- **Secure Admin Panel**
  - Salted `scrypt` password hashing, HMAC-SHA256 signed JWTs inside `HttpOnly` cookies, and login rate-limiting.
  - Manage admin mobile number, masked Fast2SMS API key, test SMS delivery, ESP32 COM port connect/disconnect, buzzer test, totalizer reset, and live motor thresholds.

---

## Project Structure

```text
waterpipe/
├── backend/                     # Express + WebSocket + USB Serial + SQLite (Node.js / TypeScript)
│   └── src/
│       ├── index.ts             # HTTP + WS server & graceful shutdown
│       ├── config.ts            # Environment config loader
│       ├── db.ts                # SQLite schema, WAL mode, migrations & seed admin
│       ├── auth.ts              # scrypt hashing, JWT sessions & requireAdmin middleware
│       ├── serialBridge.ts      # Real ESP32 USB Serial bridge & auto-reconnect
│       ├── telemetry.ts         # Live state, -5 level indicator rule & hourly persistence
│       ├── alerts.ts            # Motor 2 <= 60 L/min warning/critical engine with hysteresis
│       ├── sms.ts               # Real Fast2SMS BulkV2 integration & delivery logs
│       ├── ws.ts                # WebSocket broadcaster (/ws)
│       └── routes/              # auth, telemetry, history, alerts, admin REST routers
├── frontend/                    # React 19 + TypeScript + Tailwind v4 + Recharts (Vite)
│   └── src/
│       ├── components/          # FlowGauge, LevelIndicator, LiveChart, AlertBanner, Sidebar, TopBar
│       ├── hooks/useTelemetry.ts# Live WebSocket auto-reconnect hook
│       └── pages/               # DashboardPage, HistoryPage, AlertsPage, AdminLoginPage, SettingsPage
├── firmware/
│   └── esp32_water_flow/
│       ├── config.h             # Pins, display selector, calibration & default thresholds
│       └── esp32_water_flow.ino # Complete Arduino ESP32 firmware
├── docs/
│   ├── WIRING.md                # ESP32 wiring table, 5V->3.3V divider safety & calibration
│   └── API.md                   # REST, WebSocket & USB Serial JSON protocol spec
├── .env.example                 # Environment variables template
└── package.json                 # Root workspace scripts
```

---

## Quick Start

### Prerequisites
- **Node.js `>= 22.5`** (tested on **Node.js v24.18.0** — built-in `node:sqlite`)
- **ESP32 DevKit** flashed via Arduino IDE (see [`docs/WIRING.md`](docs/WIRING.md))

### 1. Configure Environment

```bash
cp .env.example .env
```

Edit `.env` to set a strong `JWT_SECRET` and `ADMIN_PASSWORD`. Optionally add your `FAST2SMS_API_KEY` and `ADMIN_MOBILE_NUMBER` (you can also configure those directly in the web UI under **Admin Settings**).

> **Default bootstrap login (if `ADMIN_PASSWORD` is omitted in `.env`):**
> - Username: `admin`
> - Password: `WaterAdmin@2026`
> Change it immediately inside **Admin Settings → Change Administrator Password**.

### 2. Install Dependencies

```bash
npm run install:all
```

### 3. Initialize Database & Run

**Production build (single port `4000`):**

```bash
npm run db:init
npm run build
npm start
```

Open `http://localhost:4000` in your browser.

**Development mode (hot reload):**

```bash
# Terminal 1 — Backend (http://localhost:4000)
npm run dev:backend

# Terminal 2 — Frontend (http://localhost:5173, proxies /api & /ws)
npm run dev:frontend
```

### 4. Flash the ESP32

1. Wire sensors, display, and buzzer following [`docs/WIRING.md`](docs/WIRING.md).
2. Open [`firmware/esp32_water_flow/esp32_water_flow.ino`](firmware/esp32_water_flow/esp32_water_flow.ino) in Arduino IDE.
3. Install **ArduinoJson**, plus **Adafruit SSD1306** & **Adafruit GFX** (for OLED) or **LiquidCrystal I2C** (for LCD).
4. Set `DISPLAY_TYPE` and sensor calibration factors in [`config.h`](firmware/esp32_water_flow/config.h).
5. Upload to **ESP32 Dev Module** and leave the ESP32 plugged into USB.
6. The backend automatically detects the ESP32 COM port and starts streaming live data (or select it manually in **Admin Settings → ESP32 USB Serial Hardware Bridge**).

---

## Fast2SMS Setup (India)

1. Sign up at [https://www.fast2sms.com](https://www.fast2sms.com) and copy your **API Authorization Key** from the Dev API section.
2. Log into the dashboard as **Admin → Settings → Fast2SMS Mobile Alerts**.
3. Enter your **10-digit Indian mobile number**, paste your **Fast2SMS API Key**, toggle **Enable SMS**, and click **Save All Settings**.
4. Click **Send Test SMS** to verify real carrier delivery. Every attempt (including HTTP status & provider message) is audited under **Warning & Alarms → Fast2SMS Delivery Audit Log**.

---

## Documentation
- [Hardware Wiring & Calibration Guide](docs/WIRING.md)
- [REST API, WebSocket & Serial Protocol](docs/API.md)

## Vercel Frontend Deployment

A [`vercel.json`](vercel.json) is included to build and host the React dashboard (`frontend/dist`) directly on Vercel. Because the ESP32 USB Serial bridge, WebSocket server, and SQLite database require a host computer physically connected to the ESP32 via USB, run the backend on that host and optionally expose it (e.g., via Cloudflare Tunnel) by setting these Vercel Environment Variables:

- `VITE_API_BASE_URL` — e.g. `https://water-api.yourdomain.com`
- `VITE_WS_URL` — optional explicit WebSocket URL (defaults to `wss://.../ws`)

Also set `CORS_ORIGIN` in your backend `.env` to match your deployed Vercel URL.

