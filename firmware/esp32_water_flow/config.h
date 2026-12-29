#ifndef WATER_FLOW_CONFIG_H
#define WATER_FLOW_CONFIG_H

// =========================================================================
// AquaPulse SCADA — ESP32 Water Flow Monitor Configuration
// Edit DISPLAY_TYPE and calibration factors to match your exact hardware.
// =========================================================================

// Device identification sent in USB Serial JSON packets
#define DEVICE_ID           "ESP32-WATER-01"
#define FIRMWARE_VERSION    "1.0.0"

// USB Serial baud rate (must match web dashboard baud rate)
#define SERIAL_BAUD_RATE    115200

// -------------------------------------------------------------------------
// Wi-Fi & HTTP IP Server Configuration (connect web dashboard via IP!)
// Leave WIFI_SSID empty ("") to start standalone SoftAP hotspot mode:
//   Hotspot SSID : AquaPulse-ESP32   |   Pass : 12345678   |   IP : 192.168.4.1
// -------------------------------------------------------------------------
#define WIFI_ENABLED        true
#define WIFI_SSID           ""          // Your Wi-Fi router name (2.4 GHz)
#define WIFI_PASSWORD       ""          // Your Wi-Fi password
#define WIFI_CONNECT_TIMEOUT_MS 12000UL
#define AP_SSID             "AquaPulse-ESP32"
#define AP_PASSWORD         "12345678"
#define HTTP_SERVER_PORT    80

// Telemetry push interval (milliseconds)
#define REPORT_INTERVAL_MS  1000

// -------------------------------------------------------------------------
// Physical Display Selection (uncomment EXACTLY ONE option)
// -------------------------------------------------------------------------
#define DISPLAY_OLED_SSD1306  1   // 0.96" I2C OLED 128x64 (default, addr 0x3C)
#define DISPLAY_LCD_16X2      2   // 16x2 I2C LCD PCF8574 (addr 0x27)
#define DISPLAY_LCD_20X4      3   // 20x4 I2C LCD PCF8574 (addr 0x27)

#define DISPLAY_TYPE          DISPLAY_OLED_SSD1306

// I2C Pins (standard ESP32 defaults)
#define I2C_SDA_PIN           21
#define I2C_SCL_PIN           22
#define OLED_I2C_ADDR         0x3C
#define LCD_I2C_ADDR          0x27

// -------------------------------------------------------------------------
// GPIO Pin Assignments
// NOTE: Flow sensors powered at 5V output 5V pulses! Use a 10k / 20k ohm
//       voltage divider on each signal pin to drop 5V -> 3.3V safely.
// -------------------------------------------------------------------------
#define FLOW_SENSOR_M1_PIN    27  // Motor 1 flow sensor signal (interrupt)
#define FLOW_SENSOR_M2_PIN    26  // Motor 2 flow sensor signal (interrupt)
#define BUZZER_PIN            25  // Active buzzer (+ pin or transistor base)
#define MOTOR1_RELAY_PIN      32  // Motor 1 pump relay control output
#define MOTOR2_RELAY_PIN      33  // Motor 2 pump relay control output
#define RELAY_ACTIVE_LOW      false // Set true for active-LOW 5V relay modules
#define STATUS_LED_PIN        2   // Onboard ESP32 blue LED

// -------------------------------------------------------------------------
// Flow Sensor Calibration (pulses per second per L/min)
// Common Hall-effect sensors:
//   YF-S201 (1/2", 1-30 L/min)    : ~7.5
//   YF-B5   (3/4", 1-30 L/min)    : ~6.6
//   YF-DN40 (1.5", 5-150 L/min)   : ~0.45   (typical for 150 L/min motors)
//   YF-DN50 (2",   10-200 L/min)  : ~0.20
// Adjust after bucket calibration test (see docs/WIRING.md).
// -------------------------------------------------------------------------
#define M1_CALIBRATION_FACTOR 0.45f
#define M2_CALIBRATION_FACTOR 0.45f

// -------------------------------------------------------------------------
// Initial Motor Capacities & Warning Thresholds (live-updated via USB)
// -------------------------------------------------------------------------
#define DEFAULT_M1_MAX_LPM        150.0f
#define DEFAULT_M2_MAX_LPM        150.0f
#define DEFAULT_M2_WARNING_LPM    60.0f   // Triggers buzzer + OLED WARNING + Web + Fast2SMS
#define DEFAULT_M2_CRITICAL_LPM   60.0f
#define DEFAULT_M2_HYSTERESIS_LPM 3.0f

// If true, buzzer pulses locally whenever M2 <= warning threshold even
// without a PC attached (autonomous hardware fail-safe).
// NOTE: At initial zero-flow bench power-up before water starts running,
// you can toggle arming after M2 exceeds warning threshold once, OR set
// ARM_ALARM_IMMEDIATELY to true for instant testing.
#define ARM_ALARM_IMMEDIATELY     true

#endif // WATER_FLOW_CONFIG_H
