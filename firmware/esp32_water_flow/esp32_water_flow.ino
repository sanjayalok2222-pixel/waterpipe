/*
 * =========================================================================
 * AquaPulse SCADA — Smart Water Flow Monitoring & Management System
 * ESP32 Dual-Motor Flow Firmware (USB Serial + OLED/LCD + Buzzer Alarm)
 * =========================================================================
 *
 * Required Arduino Libraries (install via Arduino IDE Library Manager):
 *   1. ArduinoJson (by Benoit Blanchon) — v6 or v7
 *   If DISPLAY_TYPE == DISPLAY_OLED_SSD1306:
 *     2. Adafruit GFX Library
 *     3. Adafruit SSD1306
 *   If DISPLAY_TYPE == DISPLAY_LCD_16X2 or DISPLAY_LCD_20X4:
 *     2. LiquidCrystal I2C (by Frank de Brabander)
 *
 * Board: "ESP32 Dev Module" (espressif/arduino-esp32)
 * Serial Protocol: JSON lines at 115200 baud over USB
 */

#include <Arduino.h>
#include <Wire.h>
#include <ArduinoJson.h>
#include "config.h"

#if DISPLAY_TYPE == DISPLAY_OLED_SSD1306
  #include <Adafruit_GFX.h>
  #include <Adafruit_SSD1306.h>
  Adafruit_SSD1306 display(128, 64, &Wire, -1);
#elif DISPLAY_TYPE == DISPLAY_LCD_16X2
  #include <LiquidCrystal_I2C.h>
  LiquidCrystal_I2C lcd(LCD_I2C_ADDR, 16, 2);
#elif DISPLAY_TYPE == DISPLAY_LCD_20X4
  #include <LiquidCrystal_I2C.h>
  LiquidCrystal_I2C lcd(LCD_I2C_ADDR, 20, 4);
#endif

// Volatile pulse counters incremented inside hardware ISRs
volatile unsigned long m1PulseCount = 0;
volatile unsigned long m2PulseCount = 0;

// Cumulative counters
unsigned long m1TotalPulses = 0;
unsigned long m2TotalPulses = 0;
float m1TotalLitres = 0.0f;
float m2TotalLitres = 0.0f;

// Live flow rates (L/min)
float m1FlowLpm = 0.0f;
float m2FlowLpm = 0.0f;

// Dynamic thresholds (can be updated live from Node.js backend via USB)
float m1MaxLpm      = DEFAULT_M1_MAX_LPM;
float m2MaxLpm      = DEFAULT_M2_MAX_LPM;
float m2WarnLpm     = DEFAULT_M2_WARNING_LPM;
float m2CritLpm     = DEFAULT_M2_CRITICAL_LPM;
float m2HystLpm     = DEFAULT_M2_HYSTERESIS_LPM;

// Alarm & buzzer state
bool localAlarmArmed    = ARM_ALARM_IMMEDIATELY;
bool localAlarmActive   = false;
bool remoteAlarmActive  = false;
bool criticalAlarm      = false;
bool buzzerOutputOn     = false;
unsigned long buzzTestUntilMs = 0;
unsigned long lastBuzzToggleMs = 0;

// Timing
unsigned long lastReportMs = 0;
String serialRxBuffer = "";
bool displayReady = false;

void IRAM_ATTR onMotor1Pulse() {
  m1PulseCount++;
}

void IRAM_ATTR onMotor2Pulse() {
  m2PulseCount++;
}

void initPhysicalDisplay() {
  Wire.begin(I2C_SDA_PIN, I2C_SCL_PIN);

#if DISPLAY_TYPE == DISPLAY_OLED_SSD1306
  displayReady = display.begin(SSD1306_SWITCHCAPVCC, OLED_I2C_ADDR);
  if (displayReady) {
    display.clearDisplay();
    display.setTextColor(SSD1306_WHITE);
    display.setTextSize(1);
    display.setCursor(8, 12);
    display.println("AquaPulse SCADA");
    display.setCursor(8, 28);
    display.println("Smart Water Monitor");
    display.setCursor(8, 44);
    display.println("USB Serial Ready...");
    display.display();
  }
#elif DISPLAY_TYPE == DISPLAY_LCD_16X2 || DISPLAY_TYPE == DISPLAY_LCD_20X4
  lcd.init();
  lcd.backlight();
  lcd.clear();
  lcd.setCursor(0, 0);
  lcd.print("AquaPulse SCADA");
  lcd.setCursor(0, 1);
  lcd.print("Initializing...");
  displayReady = true;
#endif
}

void renderDisplay() {
  if (!displayReady) return;
  bool anyAlarm = localAlarmActive || remoteAlarmActive;

#if DISPLAY_TYPE == DISPLAY_OLED_SSD1306
  display.clearDisplay();

  if (anyAlarm) {
    // High-contrast inverted WARNING / CRITICAL header
    display.fillRect(0, 0, 128, 16, SSD1306_WHITE);
    display.setTextColor(SSD1306_BLACK);
    display.setTextSize(1);
    display.setCursor(criticalAlarm ? 16 : 22, 4);
    display.println(criticalAlarm ? "!! CRITICAL !!" : "!! WARNING !!");

    display.setTextColor(SSD1306_WHITE);
    display.setCursor(0, 20);
    display.print("M2 LOW FLOW: ");
    display.print(m2FlowLpm, 1);
    display.println(" L/m");

    display.setCursor(0, 32);
    display.print("LIMIT: <= ");
    display.print(criticalAlarm ? m2CritLpm : m2WarnLpm, 0);
    display.println(" L/min");

    display.setCursor(0, 44);
    display.print("M1: ");
    display.print(m1FlowLpm, 1);
    display.println(" L/min");

    display.setCursor(0, 55);
    display.print("BUZZER ON | T:");
    display.print(m1TotalLitres + m2TotalLitres, 0);
    display.print("L");
  } else {
    display.setTextColor(SSD1306_WHITE);
    display.setTextSize(1);
    display.setCursor(0, 0);
    display.print("WATER FLOW  [NORMAL]");
    display.drawLine(0, 10, 128, 10, SSD1306_WHITE);

    display.setCursor(0, 16);
    display.print("M1: ");
    display.print(m1FlowLpm, 1);
    display.println(" L/min");

    display.setCursor(0, 28);
    display.print("M2: ");
    display.print(m2FlowLpm, 1);
    display.println(" L/min");

    display.setCursor(0, 41);
    display.print("TOT: ");
    display.print(m1TotalLitres + m2TotalLitres, 1);
    display.println(" L");

    display.setCursor(0, 54);
    display.print("WARN<= ");
    display.print(m2WarnLpm, 0);
    display.print(" | USB OK");
  }

  display.display();

#elif DISPLAY_TYPE == DISPLAY_LCD_16X2
  lcd.clear();
  if (anyAlarm) {
    lcd.setCursor(0, 0);
    lcd.print(criticalAlarm ? "CRIT! M2 LOW!" : "WARN! M2 LOW!");
    lcd.setCursor(0, 1);
    lcd.print("M2:");
    lcd.print(m2FlowLpm, 1);
    lcd.print(" BUZ:ON");
  } else {
    lcd.setCursor(0, 0);
    lcd.print("M1:");
    lcd.print(m1FlowLpm, 1);
    lcd.print(" M2:");
    lcd.print(m2FlowLpm, 1);
    lcd.setCursor(0, 1);
    lcd.print("Tot:");
    lcd.print(m1TotalLitres + m2TotalLitres, 1);
    lcd.print("L OK");
  }

#elif DISPLAY_TYPE == DISPLAY_LCD_20X4
  lcd.clear();
  lcd.setCursor(0, 0);
  lcd.print(anyAlarm ? (criticalAlarm ? "!! CRITICAL ALARM !!" : "!! WARNING ALARM !!") : "AquaPulse  [NORMAL]");
  lcd.setCursor(0, 1);
  lcd.print("M1: ");
  lcd.print(m1FlowLpm, 1);
  lcd.print(" L/min");
  lcd.setCursor(0, 2);
  lcd.print("M2: ");
  lcd.print(m2FlowLpm, 1);
  lcd.print(anyAlarm ? " LOW!" : " L/min");
  lcd.setCursor(0, 3);
  lcd.print("Total: ");
  lcd.print(m1TotalLitres + m2TotalLitres, 1);
  lcd.print(" L");
#endif
}

void updateBuzzer() {
  unsigned long now = millis();
  bool anyAlarm = localAlarmActive || remoteAlarmActive;

  if (now < buzzTestUntilMs) {
    digitalWrite(BUZZER_PIN, HIGH);
    digitalWrite(STATUS_LED_PIN, HIGH);
    buzzerOutputOn = true;
    return;
  }

  if (anyAlarm) {
    unsigned long interval = criticalAlarm ? 180UL : 450UL;
    if (now - lastBuzzToggleMs >= interval) {
      lastBuzzToggleMs = now;
      buzzerOutputOn = !buzzerOutputOn;
      digitalWrite(BUZZER_PIN, buzzerOutputOn ? HIGH : LOW);
      digitalWrite(STATUS_LED_PIN, buzzerOutputOn ? HIGH : LOW);
    }
  } else {
    buzzerOutputOn = false;
    digitalWrite(BUZZER_PIN, LOW);
    digitalWrite(STATUS_LED_PIN, LOW);
  }
}

void evaluateLocalAlarm() {
  if (!localAlarmArmed && m2FlowLpm > m2WarnLpm + m2HystLpm) {
    localAlarmArmed = true;
  }

  if (!localAlarmArmed) return;

  if (m2FlowLpm <= m2CritLpm) {
    localAlarmActive = true;
    criticalAlarm = true;
  } else if (m2FlowLpm <= m2WarnLpm) {
    localAlarmActive = true;
    if (!(criticalAlarm && m2FlowLpm <= m2CritLpm + m2HystLpm)) {
      criticalAlarm = false;
    }
  } else if (m2FlowLpm > m2WarnLpm + m2HystLpm) {
    localAlarmActive = false;
    criticalAlarm = false;
  }
}

void sendAck(const char* cmdName, const char* statusMsg) {
  StaticJsonDocument<192> doc;
  doc["type"] = "ack";
  doc["cmd"] = cmdName;
  doc["status"] = statusMsg;
  serializeJson(doc, Serial);
  Serial.println();
}

void handleIncomingCommand(const String& jsonLine) {
  StaticJsonDocument<256> doc;
  DeserializationError err = deserializeJson(doc, jsonLine);
  if (err) return;

  const char* cmd = doc["cmd"] | "";
  if (strcmp(cmd, "alarm") == 0) {
    remoteAlarmActive = doc["active"] | false;
    const char* sev = doc["severity"] | "";
    if (strcmp(sev, "CRITICAL") == 0) criticalAlarm = true;
    sendAck("alarm", remoteAlarmActive ? "ON" : "OFF");
  } else if (strcmp(cmd, "buzz_test") == 0) {
    unsigned long dur = doc["duration_ms"] | 1500UL;
    if (dur > 10000UL) dur = 10000UL;
    buzzTestUntilMs = millis() + dur;
    sendAck("buzz_test", "OK");
  } else if (strcmp(cmd, "config") == 0) {
    if (doc.containsKey("m1_max")) m1MaxLpm = doc["m1_max"].as<float>();
    if (doc.containsKey("m2_max")) m2MaxLpm = doc["m2_max"].as<float>();
    if (doc.containsKey("m2_warn")) m2WarnLpm = doc["m2_warn"].as<float>();
    if (doc.containsKey("m2_crit")) m2CritLpm = doc["m2_crit"].as<float>();
    if (doc.containsKey("hyst")) m2HystLpm = doc["hyst"].as<float>();
    sendAck("config", "UPDATED");
  } else if (strcmp(cmd, "reset_totals") == 0) {
    noInterrupts();
    m1PulseCount = 0;
    m2PulseCount = 0;
    interrupts();
    m1TotalPulses = 0;
    m2TotalPulses = 0;
    m1TotalLitres = 0.0f;
    m2TotalLitres = 0.0f;
    sendAck("reset_totals", "RESET");
  }
}

void readSerialCommands() {
  while (Serial.available() > 0) {
    char c = static_cast<char>(Serial.read());
    if (c == '\n') {
      serialRxBuffer.trim();
      if (serialRxBuffer.startsWith("{") && serialRxBuffer.endsWith("}")) {
        handleIncomingCommand(serialRxBuffer);
      }
      serialRxBuffer = "";
    } else if (serialRxBuffer.length() < 320) {
      serialRxBuffer += c;
    }
  }
}

void emitTelemetryPacket() {
  StaticJsonDocument<320> doc;
  doc["device"]    = DEVICE_ID;
  doc["fw"]        = FIRMWARE_VERSION;
  doc["m1_flow"]   = serialized(String(m1FlowLpm, 2));
  doc["m2_flow"]   = serialized(String(m2FlowLpm, 2));
  doc["m1_total"]  = serialized(String(m1TotalLitres, 3));
  doc["m2_total"]  = serialized(String(m2TotalLitres, 3));
  doc["m1_pulses"] = m1TotalPulses;
  doc["m2_pulses"] = m2TotalPulses;
  doc["alarm"]     = (localAlarmActive || remoteAlarmActive);
  doc["buzzer"]    = buzzerOutputOn;
  doc["uptime"]    = millis() / 1000UL;

  serializeJson(doc, Serial);
  Serial.println();
}

void setup() {
  Serial.begin(SERIAL_BAUD_RATE);
  delay(250);

  pinMode(BUZZER_PIN, OUTPUT);
  pinMode(STATUS_LED_PIN, OUTPUT);
  digitalWrite(BUZZER_PIN, LOW);
  digitalWrite(STATUS_LED_PIN, LOW);

  pinMode(FLOW_SENSOR_M1_PIN, INPUT_PULLUP);
  pinMode(FLOW_SENSOR_M2_PIN, INPUT_PULLUP);

  attachInterrupt(digitalPinToInterrupt(FLOW_SENSOR_M1_PIN), onMotor1Pulse, FALLING);
  attachInterrupt(digitalPinToInterrupt(FLOW_SENSOR_M2_PIN), onMotor2Pulse, FALLING);

  initPhysicalDisplay();

  StaticJsonDocument<192> bootDoc;
  bootDoc["type"] = "boot";
  bootDoc["device"] = DEVICE_ID;
  bootDoc["fw"] = FIRMWARE_VERSION;
  bootDoc["status"] = "READY";
  serializeJson(bootDoc, Serial);
  Serial.println();

  lastReportMs = millis();
}

void loop() {
  readSerialCommands();
  updateBuzzer();

  unsigned long now = millis();
  unsigned long elapsedMs = now - lastReportMs;

  if (elapsedMs >= REPORT_INTERVAL_MS) {
    lastReportMs = now;

    // Atomically snapshot and clear ISR pulse counters
    noInterrupts();
    unsigned long p1 = m1PulseCount;
    unsigned long p2 = m2PulseCount;
    m1PulseCount = 0;
    m2PulseCount = 0;
    interrupts();

    m1TotalPulses += p1;
    m2TotalPulses += p2;

    float elapsedSec = elapsedMs / 1000.0f;

    // Convert pulses/sec to L/min using calibration factor
    float m1Freq = p1 / elapsedSec;
    float m2Freq = p2 / elapsedSec;

    m1FlowLpm = (M1_CALIBRATION_FACTOR > 0.0f) ? (m1Freq / M1_CALIBRATION_FACTOR) : 0.0f;
    m2FlowLpm = (M2_CALIBRATION_FACTOR > 0.0f) ? (m2Freq / M2_CALIBRATION_FACTOR) : 0.0f;

    // Integrate exact litres for this interval
    m1TotalLitres += (m1FlowLpm * elapsedSec) / 60.0f;
    m2TotalLitres += (m2FlowLpm * elapsedSec) / 60.0f;

    evaluateLocalAlarm();
    renderDisplay();
    emitTelemetryPacket();
  }
}
