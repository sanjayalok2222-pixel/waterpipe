/*
 * =========================================================================
 * AquaPulse SCADA — Smart Water Flow Monitoring & Management System
 * ESP32 Dual-Motor Flow Firmware (Wi-Fi IP Server + USB Serial + Relays)
 * =========================================================================
 *
 * HTTP Control Endpoints (CORS + Private Network enabled):
 *   GET  /                               -> Live HTML status page
 *   GET  /api/data                       -> Full real-time JSON telemetry
 *   GET  /api/motor?m=1&state=1          -> Control Motor 1/2 relay (0=OFF, 1=ON)
 *   GET  /api/mute?state=1               -> Silence / unmute buzzer alarm
 *   GET  /api/alarm?active=1&severity=WARNING
 *   GET  /api/buzz?ms=1500               -> Pulse buzzer for testing
 *   GET  /api/config?m1_max=150&m2_max=150&m2_warn=60&m2_crit=20&hyst=3
 *   GET  /api/reset                      -> Reset pulse & litre totalizers
 *
 * USB Serial JSON Commands (115200 baud):
 *   {"cmd":"motor","motor":1,"state":true}
 *   {"cmd":"mute","state":true}
 *   {"cmd":"alarm","active":true,"severity":"WARNING"}
 *   {"cmd":"buzz_test","duration_ms":1500}
 *   {"cmd":"config","m1_max":150,"m2_max":150,"m2_warn":60,"m2_crit":20,"hyst":3}
 *   {"cmd":"reset_totals"}
 */

#include <Arduino.h>
#include <Wire.h>
#include <ArduinoJson.h>
#include <WiFi.h>
#include <WebServer.h>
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

WebServer httpServer(HTTP_SERVER_PORT);
String deviceIpStr = "0.0.0.0";
bool wifiConnected = false;
bool apModeActive  = false;

volatile unsigned long m1PulseCount = 0;
volatile unsigned long m2PulseCount = 0;

unsigned long m1TotalPulses = 0;
unsigned long m2TotalPulses = 0;
float m1TotalLitres = 0.0f;
float m2TotalLitres = 0.0f;

float m1FlowLpm = 0.0f;
float m2FlowLpm = 0.0f;
float flowGPM   = 0.0f;

// Vibration sensor state (GPIO 32)
int lastVibState = HIGH;
unsigned long lastVibEdgeMs = 0;
unsigned long vibrationEvents = 0;
bool vibrationAlert = false;

// Pump relay states (default ON on boot so flow runs immediately when powered)
bool m1RelayOn = true;
bool m2RelayOn = true;

// Dynamic thresholds
float m1MaxLpm  = DEFAULT_M1_MAX_LPM;
float m2MaxLpm  = DEFAULT_M2_MAX_LPM;
float m2WarnLpm = DEFAULT_M2_WARNING_LPM;
float m2CritLpm = DEFAULT_M2_CRITICAL_LPM;
float m2HystLpm = DEFAULT_M2_HYSTERESIS_LPM;

// Alarm & buzzer state
bool localAlarmArmed   = ARM_ALARM_IMMEDIATELY;
bool localAlarmActive  = false;
bool remoteAlarmActive = false;
bool buzzerMuted       = false;
bool criticalAlarm     = false;
bool buzzerOutputOn    = false;
unsigned long buzzTestUntilMs  = 0;
unsigned long lastBuzzToggleMs = 0;

unsigned long lastReportMs = 0;
String serialRxBuffer = "";
bool displayReady = false;

void IRAM_ATTR onMotor1Pulse() { m1PulseCount++; }
void IRAM_ATTR onMotor2Pulse() { m2PulseCount++; }

void writeRelayPin(int pin, bool logicalOn) {
  int level = RELAY_ACTIVE_LOW ? (logicalOn ? LOW : HIGH) : (logicalOn ? HIGH : LOW);
  digitalWrite(pin, level);
}

void applyRelays() {
  writeRelayPin(MOTOR1_RELAY_PIN, m1RelayOn);
  writeRelayPin(MOTOR2_RELAY_PIN, m2RelayOn);
}

String buildTelemetryJson() {
  StaticJsonDocument<512> doc;
  doc["device"]       = DEVICE_ID;
  doc["fw"]           = FIRMWARE_VERSION;
  doc["ip"]           = deviceIpStr;
  doc["wifi"]         = wifiConnected ? "STA" : (apModeActive ? "AP" : "OFF");
  doc["m1_flow"]      = serialized(String(m1FlowLpm, 2));
  doc["m2_flow"]      = serialized(String(m2FlowLpm, 2));
  doc["m2_mirrored"]  = MOTOR2_MIRROR_M1;
  doc["gpm"]          = serialized(String(flowGPM, 2));
  doc["m1_total"]     = serialized(String(m1TotalLitres, 3));
  doc["m2_total"]     = serialized(String(m2TotalLitres, 3));
  doc["water_total"]  = serialized(String(m1TotalLitres, 3));
  doc["vib_events"]   = vibrationEvents;
  doc["m1_pulses"]    = m1TotalPulses;
  doc["m2_pulses"]    = m2TotalPulses;
  doc["m1_relay"]     = m1RelayOn;
  doc["m2_relay"]     = m2RelayOn;
  doc["alarm"]        = (localAlarmActive || remoteAlarmActive || vibrationAlert);
  doc["alarm_muted"]  = buzzerMuted;
  doc["severity"]     = (localAlarmActive || remoteAlarmActive) ? (criticalAlarm ? "CRITICAL" : "WARNING") : (vibrationAlert ? "WARNING" : "NORMAL");
  doc["buzzer"]       = buzzerOutputOn;
  doc["uptime"]       = millis() / 1000UL;

  String out;
  serializeJson(doc, out);
  return out;
}

void addCorsHeaders() {
  httpServer.sendHeader("Access-Control-Allow-Origin", "*");
  httpServer.sendHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  httpServer.sendHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  httpServer.sendHeader("Access-Control-Allow-Private-Network", "true");
  httpServer.sendHeader("Cache-Control", "no-store");
}

void handleOptions() {
  addCorsHeaders();
  httpServer.send(204, "text/plain", "");
}

void handleRoot() {
  addCorsHeaders();
  String html = "<!doctype html><html><head><meta name='viewport' content='width=device-width,initial-scale=1'><title>AquaPulse ESP32</title></head>"
                "<body style='font-family:sans-serif;background:#08101c;color:#e2e8f0;padding:24px'>"
                "<h2>AquaPulse ESP32 Control Node</h2>"
                "<p><b>IP:</b> " + deviceIpStr + "</p>"
                "<p><b>Motor 1:</b> " + String(m1FlowLpm, 1) + " L/min (" + String(m1RelayOn ? "ON" : "OFF") + ")</p>"
                "<p><b>Motor 2:</b> " + String(m2FlowLpm, 1) + " L/min (" + String(m2RelayOn ? "ON" : "OFF") + ")</p>"
                "<p><b>Alarm:</b> " + String((localAlarmActive || remoteAlarmActive) ? (buzzerMuted ? "ACTIVE (MUTED)" : "ACTIVE") : "NORMAL") + "</p>"
                "<p><a style='color:#22d3ee' href='/api/data'>/api/data JSON</a></p>"
                "</body></html>";
  httpServer.send(200, "text/html", html);
}

void handleApiData() {
  addCorsHeaders();
  httpServer.send(200, "application/json", buildTelemetryJson());
}

void handleApiMotor() {
  addCorsHeaders();
  int motor = httpServer.hasArg("m") ? httpServer.arg("m").toInt() : 0;
  String st = httpServer.hasArg("state") ? httpServer.arg("state") : "";
  bool on = (st == "1" || st == "true" || st == "ON" || st == "on");

  if (motor == 1) {
    m1RelayOn = on;
  } else if (motor == 2) {
    m2RelayOn = on;
  }
  applyRelays();
  httpServer.send(200, "application/json", buildTelemetryJson());
}

void handleApiMute() {
  addCorsHeaders();
  if (httpServer.hasArg("state")) {
    String st = httpServer.arg("state");
    buzzerMuted = (st == "1" || st == "true" || st == "ON" || st == "on");
  } else {
    buzzerMuted = !buzzerMuted;
  }
  if (buzzerMuted) {
    buzzTestUntilMs = 0;
    buzzerOutputOn = false;
    digitalWrite(BUZZER_PIN, LOW);
    digitalWrite(STATUS_LED_PIN, LOW);
  }
  httpServer.send(200, "application/json", buildTelemetryJson());
}

void handleApiAlarm() {
  addCorsHeaders();
  if (httpServer.hasArg("active")) {
    String a = httpServer.arg("active");
    bool turnOn = (a == "1" || a == "true" || a == "ON" || a == "on");
    remoteAlarmActive = turnOn;
    if (!turnOn) {
      localAlarmActive = false;
      localAlarmArmed = false;
      remoteAlarmActive = false;
      criticalAlarm = false;
      buzzerMuted = true;
      buzzTestUntilMs = 0;
      buzzerOutputOn = false;
      digitalWrite(BUZZER_PIN, LOW);
      digitalWrite(STATUS_LED_PIN, LOW);
    }
  }
  if (httpServer.hasArg("severity")) {
    criticalAlarm = (httpServer.arg("severity") == "CRITICAL");
  }
  httpServer.send(200, "application/json", buildTelemetryJson());
}

void handleApiBuzz() {
  addCorsHeaders();
  unsigned long dur = httpServer.hasArg("ms") ? httpServer.arg("ms").toInt() : 1500UL;
  if (dur < 200UL) dur = 200UL;
  if (dur > 10000UL) dur = 10000UL;
  buzzTestUntilMs = millis() + dur;
  httpServer.send(200, "application/json", "{\"ok\":true,\"buzzer\":\"test_started\"}");
}

void handleApiConfig() {
  addCorsHeaders();
  if (httpServer.hasArg("m1_max")) m1MaxLpm = httpServer.arg("m1_max").toFloat();
  if (httpServer.hasArg("m2_max")) m2MaxLpm = httpServer.arg("m2_max").toFloat();
  if (httpServer.hasArg("m2_warn")) m2WarnLpm = httpServer.arg("m2_warn").toFloat();
  if (httpServer.hasArg("m2_crit")) m2CritLpm = httpServer.arg("m2_crit").toFloat();
  if (httpServer.hasArg("hyst")) m2HystLpm = httpServer.arg("hyst").toFloat();
  httpServer.send(200, "application/json", "{\"ok\":true,\"config\":\"updated\"}");
}

void handleApiReset() {
  addCorsHeaders();
  noInterrupts();
  m1PulseCount = 0;
  m2PulseCount = 0;
  interrupts();
  m1TotalPulses = 0;
  m2TotalPulses = 0;
  m1TotalLitres = 0.0f;
  m2TotalLitres = 0.0f;
  httpServer.send(200, "application/json", "{\"ok\":true,\"totals\":\"reset\"}");
}

void initWifiAndServer() {
#if WIFI_ENABLED
  if (strlen(WIFI_SSID) > 0) {
    WiFi.mode(WIFI_STA);
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    unsigned long startMs = millis();
    while (WiFi.status() != WL_CONNECTED && millis() - startMs < WIFI_CONNECT_TIMEOUT_MS) {
      delay(250);
    }
    if (WiFi.status() == WL_CONNECTED) {
      wifiConnected = true;
      deviceIpStr = WiFi.localIP().toString();
    }
  }

  if (!wifiConnected) {
    WiFi.mode(WIFI_AP);
    WiFi.softAP(AP_SSID, AP_PASSWORD);
    apModeActive = true;
    deviceIpStr = WiFi.softAPIP().toString();
  }

  httpServer.on("/", HTTP_GET, handleRoot);
  httpServer.on("/api/data", HTTP_GET, handleApiData);
  httpServer.on("/data", HTTP_GET, handleApiData);
  httpServer.on("/status", HTTP_GET, handleApiData);
  httpServer.on("/api/motor", HTTP_GET, handleApiMotor);
  httpServer.on("/api/motor", HTTP_POST, handleApiMotor);
  httpServer.on("/api/mute", HTTP_GET, handleApiMute);
  httpServer.on("/api/mute", HTTP_POST, handleApiMute);
  httpServer.on("/api/alarm", HTTP_GET, handleApiAlarm);
  httpServer.on("/api/alarm", HTTP_POST, handleApiAlarm);
  httpServer.on("/api/buzz", HTTP_GET, handleApiBuzz);
  httpServer.on("/api/buzz", HTTP_POST, handleApiBuzz);
  httpServer.on("/api/config", HTTP_GET, handleApiConfig);
  httpServer.on("/api/config", HTTP_POST, handleApiConfig);
  httpServer.on("/api/reset", HTTP_GET, handleApiReset);
  httpServer.on("/api/reset", HTTP_POST, handleApiReset);
  httpServer.onNotFound(handleOptions);

  httpServer.begin();

  StaticJsonDocument<192> wifiDoc;
  wifiDoc["type"] = "wifi";
  wifiDoc["mode"] = wifiConnected ? "STA" : "AP";
  wifiDoc["ip"]   = deviceIpStr;
  serializeJson(wifiDoc, Serial);
  Serial.println();
#endif
}

void initPhysicalDisplay() {
  Wire.begin(I2C_SDA_PIN, I2C_SCL_PIN);

#if DISPLAY_TYPE == DISPLAY_OLED_SSD1306
  displayReady = display.begin(SSD1306_SWITCHCAPVCC, OLED_I2C_ADDR);
  if (displayReady) {
    display.clearDisplay();
    display.setTextColor(SSD1306_WHITE);
    display.setTextSize(1);
    display.setCursor(8, 10);
    display.println("AquaPulse SCADA");
    display.setCursor(8, 26);
    display.print("IP: ");
    display.println(deviceIpStr);
    display.setCursor(8, 42);
    display.println(wifiConnected ? "Wi-Fi Connected!" : "AP: AquaPulse-ESP32");
    display.display();
  }
#elif DISPLAY_TYPE == DISPLAY_LCD_16X2 || DISPLAY_TYPE == DISPLAY_LCD_20X4
  lcd.init();
  lcd.backlight();
  lcd.clear();
  lcd.setCursor(0, 0);
  lcd.print("AquaPulse SCADA");
  lcd.setCursor(0, 1);
  lcd.print(deviceIpStr);
  displayReady = true;
#endif
}

void renderDisplay() {
  if (!displayReady) return;
  bool anyAlarm = localAlarmActive || remoteAlarmActive;
#if !BUZZER_ONLY_ON_M2_60
  anyAlarm = anyAlarm || vibrationAlert;
#endif

#if DISPLAY_TYPE == DISPLAY_OLED_SSD1306
  display.clearDisplay();
  if (anyAlarm) {
    display.fillRect(0, 0, 128, 15, SSD1306_WHITE);
    display.setTextColor(SSD1306_BLACK);
    display.setTextSize(1);
    display.setCursor(criticalAlarm ? 16 : 22, 4);
    display.println(criticalAlarm ? "!! CRITICAL !!" : "!! WARNING !!");
    display.setTextColor(SSD1306_WHITE);
    display.setCursor(0, 19);
    display.print("M2 LOW: "); display.print(m2FlowLpm, 1); display.println(" L/m");
    display.setCursor(0, 31);
    display.print("M1:"); display.print(m1FlowLpm, 1); display.print(m1RelayOn ? " ON" : " OFF");
    display.setCursor(0, 43);
    display.print(buzzerMuted ? "BUZZER MUTED" : "BUZZER ACTIVE");
    display.setCursor(0, 55);
    display.print("IP:"); display.print(deviceIpStr);
  } else {
    display.setTextColor(SSD1306_WHITE);
    display.setTextSize(1);
    display.setCursor(0, 0);
    display.print("WATER FLOW  [NORMAL]");
    display.drawLine(0, 10, 128, 10, SSD1306_WHITE);
    display.setCursor(0, 15);
    display.print("M1:"); display.print(m1FlowLpm, 1); display.print(m1RelayOn ? "L [ON]" : "L [OFF]");
    display.setCursor(0, 27);
    display.print(MOTOR2_MIRROR_M1 ? "M2(M1):" : "M2:"); display.print(m2FlowLpm, 1); display.print(m2RelayOn ? "L" : "X");
    display.setCursor(0, 40);
    display.print("TOT: "); display.print(MOTOR2_MIRROR_M1 ? m1TotalLitres : (m1TotalLitres + m2TotalLitres), 2); display.println(" L");
    display.setCursor(0, 54);
    display.print(vibrationAlert ? "VIB INCREASE!" : String("IP:") + deviceIpStr);
  }
  display.display();
#elif DISPLAY_TYPE == DISPLAY_LCD_16X2
  lcd.clear();
  if (anyAlarm) {
    lcd.setCursor(0, 0);
    lcd.print(criticalAlarm ? "CRIT! M2 LOW!" : "WARN! M2 LOW!");
    lcd.setCursor(0, 1);
    lcd.print("M2:"); lcd.print(m2FlowLpm, 1); lcd.print(buzzerMuted ? " MUTE" : " BUZ");
  } else {
    lcd.setCursor(0, 0);
    lcd.print("M1:"); lcd.print(m1FlowLpm, 1); lcd.print(" M2:"); lcd.print(m2FlowLpm, 1);
    lcd.setCursor(0, 1);
    lcd.print(deviceIpStr);
  }
#elif DISPLAY_TYPE == DISPLAY_LCD_20X4
  lcd.clear();
  lcd.setCursor(0, 0);
  lcd.print(anyAlarm ? (criticalAlarm ? "!! CRITICAL ALARM !!" : "!! WARNING ALARM !!") : "AquaPulse  [NORMAL]");
  lcd.setCursor(0, 1);
  lcd.print("M1:"); lcd.print(m1FlowLpm, 1); lcd.print(m1RelayOn ? " L/m ON" : " L/m OFF");
  lcd.setCursor(0, 2);
  lcd.print("M2:"); lcd.print(m2FlowLpm, 1); lcd.print(m2RelayOn ? " L/m ON" : " L/m OFF");
  lcd.setCursor(0, 3);
  lcd.print("IP: "); lcd.print(deviceIpStr);
#endif
}

void updateBuzzer() {
  unsigned long now = millis();
  bool anyAlarm = localAlarmActive || remoteAlarmActive;
#if !BUZZER_ONLY_ON_M2_60
  anyAlarm = anyAlarm || vibrationAlert;
#endif

  if (now < buzzTestUntilMs) {
    digitalWrite(BUZZER_PIN, HIGH);
    digitalWrite(STATUS_LED_PIN, HIGH);
    buzzerOutputOn = true;
    return;
  }

  if (anyAlarm && !buzzerMuted) {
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
  // Stay SILENT at idle (0 L/min). Arm automatically once M2 flows above threshold + hysteresis.
  if (!localAlarmArmed) {
    if (m2FlowLpm > m2WarnLpm + m2HystLpm) {
      localAlarmArmed = true;
    } else {
      localAlarmActive = false;
      criticalAlarm = false;
      return;
    }
  }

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
    buzzerMuted = false;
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
  if (deserializeJson(doc, jsonLine)) return;

  const char* cmd = doc["cmd"] | "";
  if (strcmp(cmd, "motor") == 0) {
    int m = doc["motor"] | 0;
    bool state = doc["state"] | true;
    if (m == 1) m1RelayOn = state;
    if (m == 2) m2RelayOn = state;
    applyRelays();
    sendAck("motor", state ? "ON" : "OFF");
  } else if (strcmp(cmd, "mute") == 0) {
    buzzerMuted = doc["state"] | false;
    if (buzzerMuted) {
      buzzTestUntilMs = 0;
      buzzerOutputOn = false;
      digitalWrite(BUZZER_PIN, LOW);
      digitalWrite(STATUS_LED_PIN, LOW);
    }
    sendAck("mute", buzzerMuted ? "MUTED" : "UNMUTED");
  } else if (strcmp(cmd, "alarm") == 0) {
    bool turnOn = doc["active"] | false;
    remoteAlarmActive = turnOn;
    if (!turnOn) {
      localAlarmActive = false;
      localAlarmArmed = false;
      criticalAlarm = false;
      buzzerMuted = true;
      buzzTestUntilMs = 0;
      buzzerOutputOn = false;
      digitalWrite(BUZZER_PIN, LOW);
      digitalWrite(STATUS_LED_PIN, LOW);
    }
    if (turnOn && doc.containsKey("severity") && strcmp(doc["severity"] | "", "CRITICAL") == 0) {
      criticalAlarm = true;
    }
    sendAck("alarm", turnOn ? "ON" : "OFF");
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
    noInterrupts(); m1PulseCount = 0; m2PulseCount = 0; interrupts();
    m1TotalPulses = 0; m2TotalPulses = 0; m1TotalLitres = 0.0f; m2TotalLitres = 0.0f;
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
      } else if (
        serialRxBuffer.equalsIgnoreCase("STOP") ||
        serialRxBuffer.equalsIgnoreCase("MUTE") ||
        serialRxBuffer.equalsIgnoreCase("OFF") ||
        serialRxBuffer.equalsIgnoreCase("ALARM_OFF")
      ) {
        localAlarmActive = false;
        localAlarmArmed = false;
        remoteAlarmActive = false;
        criticalAlarm = false;
        buzzerMuted = true;
        buzzTestUntilMs = 0;
        buzzerOutputOn = false;
        digitalWrite(BUZZER_PIN, LOW);
        digitalWrite(STATUS_LED_PIN, LOW);
        sendAck("alarm", "OFF");
      }
      serialRxBuffer = "";
    } else if (serialRxBuffer.length() < 320) {
      serialRxBuffer += c;
    }
  }
}

void setup() {
  Serial.begin(SERIAL_BAUD_RATE);
  delay(250);

  pinMode(BUZZER_PIN, OUTPUT);
  pinMode(STATUS_LED_PIN, OUTPUT);
  pinMode(MOTOR1_RELAY_PIN, OUTPUT);
  pinMode(MOTOR2_RELAY_PIN, OUTPUT);
  digitalWrite(BUZZER_PIN, LOW);
  digitalWrite(STATUS_LED_PIN, LOW);
  applyRelays();

  pinMode(FLOW_SENSOR_M1_PIN, INPUT_PULLUP);
  pinMode(VIB_PIN, INPUT_PULLUP);
  lastVibState = digitalRead(VIB_PIN);
  attachInterrupt(digitalPinToInterrupt(FLOW_SENSOR_M1_PIN), onMotor1Pulse, FALLING);

#if !MOTOR2_MIRROR_M1
  pinMode(FLOW_SENSOR_M2_PIN, INPUT_PULLUP);
  attachInterrupt(digitalPinToInterrupt(FLOW_SENSOR_M2_PIN), onMotor2Pulse, FALLING);
#endif

  initWifiAndServer();
  initPhysicalDisplay();

  StaticJsonDocument<192> bootDoc;
  bootDoc["type"] = "boot";
  bootDoc["device"] = DEVICE_ID;
  bootDoc["fw"] = FIRMWARE_VERSION;
  bootDoc["ip"] = deviceIpStr;
  bootDoc["status"] = "READY";
  serializeJson(bootDoc, Serial);
  Serial.println();

  lastReportMs = millis();
}

void loop() {
#if WIFI_ENABLED
  httpServer.handleClient();
#endif
  readSerialCommands();
  updateBuzzer();

  unsigned long now = millis();

  // Vibration sensor edge detection (GPIO 32)
  int currentVibState = digitalRead(VIB_PIN);
  if (currentVibState != lastVibState) {
    if (now - lastVibEdgeMs >= VIB_DEBOUNCE_MS) {
      vibrationEvents++;
      lastVibEdgeMs = now;
      lastVibState = currentVibState;
    }
  }

  unsigned long elapsedMs = now - lastReportMs;

  if (elapsedMs >= REPORT_INTERVAL_MS) {
    lastReportMs = now;

    noInterrupts();
    unsigned long p1 = m1PulseCount;
    unsigned long p2 = m2PulseCount;
    m1PulseCount = 0;
    m2PulseCount = 0;
    interrupts();

    float elapsedSec = elapsedMs / 1000.0f;
    float m1Freq = p1 / elapsedSec;
    m1FlowLpm = (M1_CALIBRATION_FACTOR > 0.0f) ? (m1Freq / M1_CALIBRATION_FACTOR) : 0.0f;
    flowGPM   = m1FlowLpm / 3.78541f;
    m1TotalPulses += p1;
    m1TotalLitres += (m1FlowLpm * elapsedSec) / 60.0f;

#if MOTOR2_MIRROR_M1
    // Mirror Motor 1 reading to Motor 2 with -5 L/min offset (clamped >= 0)
    m2FlowLpm     = (m1FlowLpm > MOTOR2_FLOW_OFFSET_LPM) ? (m1FlowLpm - MOTOR2_FLOW_OFFSET_LPM) : 0.0f;
    m2TotalPulses = m1TotalPulses;
    m2TotalLitres = m1TotalLitres;
#else
    float m2Freq  = p2 / elapsedSec;
    m2FlowLpm     = (M2_CALIBRATION_FACTOR > 0.0f) ? (m2Freq / M2_CALIBRATION_FACTOR) : 0.0f;
    m2TotalPulses += p2;
    m2TotalLitres += (m2FlowLpm * elapsedSec) / 60.0f;
#endif

    vibrationAlert = (vibrationEvents >= VIB_WARNING_EVENTS);

    evaluateLocalAlarm();
    renderDisplay();
    Serial.println(buildTelemetryJson());

    vibrationEvents = 0;
  }
}
