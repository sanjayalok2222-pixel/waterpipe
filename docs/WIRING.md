# ESP32 Hardware Wiring & Calibration Guide

This guide covers wiring two water flow sensors, an I2C OLED (or 16×2 / 20×4 LCD) physical display, and an active buzzer alarm to your **ESP32 DevKit**.

## 1. Pin Assignment Table

| Component | Component Pin | ESP32 Pin | Notes |
| --- | --- | --- | --- |
| **Motor 1 Flow Sensor** | VCC (Red) | `5V / VIN` | Most Hall-effect flow sensors require 5V |
| | GND (Black) | `GND` | Common ground |
| | Signal (Yellow) | `GPIO 27` | **Use 10kΩ + 20kΩ voltage divider (5V → 3.3V)** |
| **Motor 2 Flow Sensor** | VCC (Red) | `5V / VIN` | 5V supply |
| | GND (Black) | `GND` | Common ground |
| | Signal (Yellow) | `GPIO 26` | **Use 10kΩ + 20kΩ voltage divider (5V → 3.3V)** |
| **I2C Display** (SSD1306 OLED or PCF8574 LCD) | VCC | `3.3V` (OLED) / `5V` (LCD) | Check your display module voltage rating |
| | GND | `GND` | Common ground |
| | SDA | `GPIO 21` | Hardware I2C SDA |
| | SCL | `GPIO 22` | Hardware I2C SCL |
| **Active Buzzer** | `+` (Long leg) | `GPIO 25` | Use NPN transistor (2N2222) if buzzer draws > 20mA |
| | `−` (Short leg) | `GND` | Common ground |
| **Motor 1 Pump Relay** | `IN` (Signal) | `GPIO 32` | Optional — switch `RELAY_ACTIVE_LOW` in `config.h` if needed |
| **Motor 2 Pump Relay** | `IN` (Signal) | `GPIO 33` | Optional — switch `RELAY_ACTIVE_LOW` in `config.h` if needed |
| **USB Connection** | Micro-USB / USB-C | Computer USB | Power + 115200 baud JSON telemetry |

> **Safety Warning:** ESP32 GPIOs are **3.3V tolerant only**. Connecting a 5V flow sensor output directly to GPIO 26/27 can permanently damage your ESP32. Use a simple resistor divider on each signal line:
>
> ```text
> Sensor Signal (5V) ──[ 10 kΩ ]──┬──> ESP32 GPIO 26 / 27 (3.3V max)
>                                 │
>                              [ 20 kΩ ]
>                                 │
>                                GND
> ```

## 2. Selecting Your Physical Display

Open [`firmware/esp32_water_flow/config.h`](../firmware/esp32_water_flow/config.h) and set `DISPLAY_TYPE`:

- `DISPLAY_OLED_SSD1306` (Default — 0.96" I2C OLED 128×64, address `0x3C`)
- `DISPLAY_LCD_16X2` (16×2 I2C LCD with PCF8574 backpack, address `0x27`)
- `DISPLAY_LCD_20X4` (20×4 I2C LCD with PCF8574 backpack, address `0x27`)

If your LCD does not show text, run a quick I2C scanner sketch — some modules use address `0x3F` instead of `0x27`.

## 3. Flow Sensor Calibration (Bucket Test)

1. Choose `M1_CALIBRATION_FACTOR` and `M2_CALIBRATION_FACTOR` in `config.h`:
   - `YF-S201` (1/2", 1–30 L/min): `7.5f`
   - `YF-B5` (3/4", 1–30 L/min): `6.6f`
   - `YF-DN40` (1.5", 5–150 L/min): `0.45f`
   - `YF-DN50` (2", 10–200 L/min): `0.20f`
2. Run a known volume (e.g., **10.0 Litres**) into a calibrated container while watching `m1_total` / `m2_total`.
3. Update the factor:
   `new_factor = old_factor × (reported_litres / actual_litres)`
4. Re-flash the ESP32.
