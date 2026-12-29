#ifndef WATER_FLOW_CONFIG_H
#define WATER_FLOW_CONFIG_H

// =========================================================================
// AquaPulse SCADA — ESP32 Water Flow Monitor Configuration
// Matched to your exact wired ESP32 hardware pin configuration!
// =========================================================================

// Device identification sent in USB Serial & HTTP JSON packets
#define DEVICE_ID           "ESP32-WATER-01"
#define FIRMWARE_VERSION    "1.1.0"

// USB Serial baud rate (must match web dashboard baud rate)
#define SERIAL_BAUD_RATE    115200

// -------------------------------------------------------------------------
// Wi-Fi & HTTP IP Server Configuration (connect web dashboard via IP!)
// Leave WIFI_SSID empty ("") to start standalone SoftAP hotspot mode:
//   Hotspot SSID : AquaPulse-ESP32   |   Pass : 12345678   |   IP : 192.168.4.1
// -------------------------------------------------------------------------
#define WIFI_ENABLED            true
#define WIFI_SSID               ""          // Your 2.4 GHz Wi-Fi router name
#define WIFI_PASSWORD           ""          // Your Wi-Fi password
#define WIFI_CONNECT_TIMEOUT_MS 12000UL
#define AP_SSID                 "AquaPulse-ESP32"
#define AP_PASSWORD             "12345678"
#define HTTP_SERVER_PORT        80

// Telemetry push interval (milliseconds)
#define REPORT_INTERVAL_MS      1000

// -------------------------------------------------------------------------
// Physical Display Selection (uncomment EXACTLY ONE option)
// -------------------------------------------------------------------------
#define DISPLAY_OLED_SSD1306    1   // 0.96" I2C OLED 128x64 (default, addr 0x3C)
#define DISPLAY_LCD_16X2        2   // 16x2 I2C LCD PCF8574 (addr 0x27)
#define DISPLAY_LCD_20X4        3   // 20x4 I2C LCD PCF8574 (addr 0x27)

#define DISPLAY_TYPE            DISPLAY_OLED_SSD1306

// I2C Pins (matched to Wire.begin(21, 22) & 0x3C OLED)
#define I2C_SDA_PIN             21
#define I2C_SCL_PIN             22
#define SCREEN_WIDTH            128
#define SCREEN_HEIGHT           64
#define OLED_I2C_ADDR           0x3C
#define LCD_I2C_ADDR            0x27

// -------------------------------------------------------------------------
// Exact Wired GPIO Pin Assignments (from your working ESP32 sketch)
// -------------------------------------------------------------------------
#define FLOW_PIN                25  // Primary water flow sensor signal (interrupt)
#define FLOW_SENSOR_M1_PIN      FLOW_PIN
#define FLOW_SENSOR_M2_PIN      27  // Optional secondary flow sensor (Motor 2)
#define MOTOR2_MIRROR_M1        true  // true = mirror M1 reading to M2 while M2 sensor is unplugged
#define MOTOR2_FLOW_OFFSET_LPM  5.0f  // Motor 2 mirrored flow = max(0, M1 - 5.0) L/min
#define BUZZER_PIN              26  // Active buzzer output (+ pin)
#define VIB_PIN                 32  // Vibration sensor digital input
#define MOTOR1_RELAY_PIN        18  // Optional Motor 1 pump relay output (no pin conflict)
#define MOTOR2_RELAY_PIN        19  // Optional Motor 2 pump relay output (no pin conflict)
#define RELAY_ACTIVE_LOW        false // Set true for active-LOW 5V relay modules
#define STATUS_LED_PIN          2   // Onboard ESP32 blue LED

// -------------------------------------------------------------------------
// Flow Sensor Calibration (matched to PULSES_PER_LITRE = 450.0)
// 450 pulses / litre ÷ 60 sec = 7.5 pulses/sec per L/min
// -------------------------------------------------------------------------
#define PULSES_PER_LITRE        450.0f
#define M1_CALIBRATION_FACTOR   (PULSES_PER_LITRE / 60.0f)  // 7.5f
#define M2_CALIBRATION_FACTOR   (PULSES_PER_LITRE / 60.0f)  // 7.5f
#define FLOW_WARNING_LIMIT      120.0f

// -------------------------------------------------------------------------
// Vibration Sensor Settings (matched to your working ESP32 sketch)
// -------------------------------------------------------------------------
#define VIB_DEBOUNCE_MS         5UL
#define VIB_WARNING_EVENTS      3UL

// -------------------------------------------------------------------------
// Initial Motor Capacities & Warning Thresholds (live-updated via USB/Wi-Fi)
// -------------------------------------------------------------------------
#define DEFAULT_M1_MAX_LPM        150.0f
#define DEFAULT_M2_MAX_LPM        150.0f
// Triggers buzzer + OLED WARNING + Web + Telegram alert when M2 drops to <= 60 L/min
#define DEFAULT_M2_WARNING_LPM    60.0f
#define DEFAULT_M2_CRITICAL_LPM   60.0f
#define DEFAULT_M2_HYSTERESIS_LPM 3.0f

// false = keep buzzer SILENT at boot/idle (0 L/min). Arms automatically once
// M2 rises above 63 L/min, then rings the buzzer ONLY when M2 hits <= 60 L/min!
#define ARM_ALARM_IMMEDIATELY     false

// true = buzzer rings strictly for Motor 2 hitting <= 60 L/min (not floating vib pin)
#define BUZZER_ONLY_ON_M2_60      true

#endif // WATER_FLOW_CONFIG_H
