# AquaPulse SCADA — Smart Water Flow Monitoring & Management System

A standalone, Vercel-ready **React + TypeScript + Tailwind v4** industrial IoT dashboard with direct **ESP32 USB Web Serial integration** (Chrome / Edge), live dual-motor monitoring, permanent browser-persisted **hourly consumption history**, **buzzer warning alarm**, **Fast2SMS** settings, and **ESP32 firmware + wiring guide**.

> **Zero Dummy Data Policy:** The dashboard never generates fake or simulated sensor values. Connect your ESP32 over USB and click **Connect ESP32 (USB)** in Chrome or Edge to stream real readings straight from your microcontroller.

---

## Deploy on Vercel

This repository is structured as a pure root **Vite React** frontend — Vercel auto-detects and deploys it with zero custom setup:

1. Import `https://github.com/sanjayalok2222-pixel/waterpipe` in **Vercel**.
2. Click **Deploy** (`vercel.json` handles `npm run build` → `dist/` and SPA rewrites automatically).

## Run Locally

```bash
npm install
npm run dev
```

Open `http://localhost:5173` in **Chrome** or **Edge** desktop.

---

## Features

- **ESP32 Wi-Fi IP Connection & USB Serial:** Enter your ESP32's IP address (e.g. `192.168.1.45` or `192.168.4.1` in hotspot mode `AquaPulse-ESP32` / `12345678`) directly on the dashboard to poll `/api/data` in real time — **or** connect over USB via Web Serial API.
- **Full-Site Blinking Warning System:** When Motor 2 drops to **≤ 60 L/min** (warning) or **≤ 20 L/min** (critical), the entire site border blinks amber/red, the browser tab title flashes, an optional alarm sound beeps, the ESP32 buzzer activates, and the ESP32 OLED/LCD displays `!! WARNING !!`.
- **Two Motor Flow Monitoring:** Initial config **Motor 1: 150 L/min**, **Motor 2: 150 L/min**. Includes radial SVG flow gauges and 30-segment vertical level bars where **Motor 2's level indicator always remains 5 levels lower than Motor 1's indicator** (`max(0, m1Level - 5)`).
- **Water Consumption History:** Automatically accumulates separate Motor 1 and Motor 2 consumption per hour in permanent browser `localStorage`, with **Hourly / Daily / Overall** charts, date filtering, and **CSV export**.
- **Warning & Alarm System:** When Motor 2 drops to **≤ 60 L/min** (warning) or **≤ 20 L/min** (critical), activates the ESP32 buzzer, switches the ESP32 OLED/LCD display to `!! WARNING !!`, flashes a dashboard alert banner, and logs the event + Fast2SMS attempt.
- **Admin Login & Settings:** Default bootstrap login — username **`admin`**, password **`WaterAdmin@2026`** (change in **Admin Settings** immediately).

> **Note:** Earlier Node.js/Express + SQLite backend code is preserved in Git history at commit `b58f990`.

---

## ESP32 Hardware & Documentation

- [`firmware/esp32_water_flow/esp32_water_flow.ino`](firmware/esp32_water_flow/esp32_water_flow.ino) — Dual flow sensor firmware with OLED SSD1306 + LCD 16×2/20×4 display support & buzzer alarm.
- [`docs/WIRING.md`](docs/WIRING.md) — Pinout table, 5V→3.3V divider safety guide, and sensor calibration steps.
- [`docs/API.md`](docs/API.md) — USB Serial JSON packet protocol reference.
