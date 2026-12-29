import { SerialPort } from 'serialport';
import { ReadlineParser } from '@serialport/parser-readline';
import { getSettings } from './db.js';
import { alertEngine } from './alerts.js';
import { telemetryManager, type Esp32Packet, type SerialStatusInfo } from './telemetry.js';
import { broadcast } from './ws.js';

export interface AvailableSerialPort {
  path: string;
  manufacturer: string;
  serialNumber: string;
  vendorId: string;
  productId: string;
  friendlyName: string;
  likelyEsp32: boolean;
}

// Common USB-to-UART bridge chips used on ESP32 DevKits
const ESP32_VENDOR_IDS = new Set([
  '10c4', // Silicon Labs CP210x
  '1a86', // QinHeng CH340 / CH341 / CH9102
  '0403', // FTDI
  '303a', // Espressif native USB JTAG/Serial
]);

class Esp32SerialBridge {
  private port: SerialPort | null = null;
  private parser: ReadlineParser | null = null;
  private currentPortPath: string | null = null;
  private currentBaudRate = 115200;
  private lastError: string | null = null;
  private lastPacketAt: string | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private watchdogTimer: NodeJS.Timeout | null = null;
  private manualDisconnect = false;
  private isConnecting = false;

  constructor() {
    alertEngine.registerHardwareCallback((active, severity, reason) => {
      this.sendCommand({
        cmd: 'alarm',
        active,
        severity,
        reason,
      });
    });
  }

  public start(): void {
    const settings = getSettings();
    this.currentBaudRate = settings.serial_baud_rate || 115200;

    if (settings.serial_auto_connect) {
      void this.autoConnectIfNeeded();
    }

    // Periodically retry connecting if auto-connect enabled and disconnected
    this.reconnectTimer = setInterval(() => {
      const currentSettings = getSettings();
      if (currentSettings.serial_auto_connect && !this.manualDisconnect && !this.port?.isOpen && !this.isConnecting) {
        void this.autoConnectIfNeeded();
      }
    }, 5_000);
    this.reconnectTimer.unref();

    // Mark offline if serial stays open but stops sending packets for > 12s
    this.watchdogTimer = setInterval(() => {
      telemetryManager.checkHourRollover();
      if (this.lastPacketAt) {
        const elapsed = Date.now() - new Date(this.lastPacketAt).getTime();
        if (elapsed > 12_000 && telemetryManager.getLiveState().hardwareConnected) {
          telemetryManager.markDisconnected();
          this.broadcastStatus();
        }
      }
    }, 3_000);
    this.watchdogTimer.unref();
  }

  public async listPorts(): Promise<AvailableSerialPort[]> {
    try {
      const raw = await SerialPort.list();
      return raw.map((p) => {
        const vid = (p.vendorId ?? '').toLowerCase();
        const friendly = (p as unknown as { friendlyName?: string }).friendlyName || p.manufacturer || p.path;
        const text = `${friendly} ${p.manufacturer ?? ''} ${p.pnpId ?? ''}`.toLowerCase();
        const likelyEsp32 =
          ESP32_VENDOR_IDS.has(vid) ||
          text.includes('cp210') ||
          text.includes('ch340') ||
          text.includes('ch9102') ||
          text.includes('esp32') ||
          text.includes('silicon labs') ||
          text.includes('usb-serial');
        return {
          path: p.path,
          manufacturer: p.manufacturer ?? 'Unknown',
          serialNumber: p.serialNumber ?? '',
          vendorId: p.vendorId ?? '',
          productId: p.productId ?? '',
          friendlyName: friendly,
          likelyEsp32,
        };
      });
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      return [];
    }
  }

  private async autoConnectIfNeeded(): Promise<void> {
    const settings = getSettings();
    if (settings.serial_port.trim()) {
      await this.connect(settings.serial_port.trim(), settings.serial_baud_rate || 115200);
      return;
    }

    const ports = await this.listPorts();
    const detected = ports.find((p) => p.likelyEsp32);
    if (detected) {
      console.log(`[Serial] Auto-detected ESP32 candidate on ${detected.path} (${detected.friendlyName})`);
      await this.connect(detected.path, settings.serial_baud_rate || 115200);
    }
  }

  public async connect(portPath: string, baudRate = 115200): Promise<{ ok: boolean; message: string }> {
    if (this.isConnecting) {
      return { ok: false, message: 'Serial connection attempt already in progress' };
    }

    this.manualDisconnect = false;
    this.isConnecting = true;

    await this.closeCurrentPort();

    return new Promise((resolve) => {
      try {
        const serial = new SerialPort({
          path: portPath,
          baudRate,
          autoOpen: false,
        });

        const parser = serial.pipe(new ReadlineParser({ delimiter: '\n' }));

        serial.on('open', () => {
          this.isConnecting = false;
          this.port = serial;
          this.parser = parser;
          this.currentPortPath = portPath;
          this.currentBaudRate = baudRate;
          this.lastError = null;
          console.log(`[Serial] Connected to ESP32 on ${portPath} @ ${baudRate} baud`);
          this.broadcastStatus();

          // Sync thresholds & motor capacities to ESP32 after short boot delay
          setTimeout(() => {
            this.syncConfigToEsp32();
          }, 1800);

          resolve({ ok: true, message: `Connected to ${portPath} at ${baudRate} baud` });
        });

        parser.on('data', (line: string) => {
          this.handleSerialLine(line);
        });

        serial.on('error', (err) => {
          this.isConnecting = false;
          this.lastError = err.message;
          console.error(`[Serial] Error on ${portPath}:`, err.message);
          this.broadcastStatus();
          resolve({ ok: false, message: err.message });
        });

        serial.on('close', () => {
          console.log(`[Serial] Port ${portPath} closed`);
          this.port = null;
          this.parser = null;
          this.currentPortPath = null;
          telemetryManager.markDisconnected();
          this.broadcastStatus();
        });

        serial.open((err) => {
          if (err) {
            this.isConnecting = false;
            this.lastError = err.message;
            this.broadcastStatus();
            resolve({ ok: false, message: err.message });
          }
        });
      } catch (err) {
        this.isConnecting = false;
        const msg = err instanceof Error ? err.message : String(err);
        this.lastError = msg;
        this.broadcastStatus();
        resolve({ ok: false, message: msg });
      }
    });
  }

  public async disconnect(): Promise<void> {
    this.manualDisconnect = true;
    await this.closeCurrentPort();
    telemetryManager.markDisconnected();
    this.broadcastStatus();
  }

  public syncConfigToEsp32(): boolean {
    const settings = getSettings();
    return this.sendCommand({
      cmd: 'config',
      m1_max: settings.motor1_max_flow_lpm,
      m2_max: settings.motor2_max_flow_lpm,
      m2_warn: settings.motor2_warning_lpm,
      m2_crit: settings.motor2_critical_lpm,
      hyst: settings.motor2_hysteresis_lpm,
    });
  }

  public triggerBuzzerTest(durationMs = 1500): boolean {
    return this.sendCommand({
      cmd: 'buzz_test',
      duration_ms: Math.min(10000, Math.max(200, durationMs)),
    });
  }

  public resetDeviceTotals(): boolean {
    return this.sendCommand({ cmd: 'reset_totals' });
  }

  public sendCommand(payload: Record<string, unknown>): boolean {
    if (!this.port || !this.port.isOpen) {
      return false;
    }
    try {
      const line = `${JSON.stringify(payload)}\n`;
      this.port.write(line);
      return true;
    } catch (err) {
      console.error('[Serial] Failed to send command to ESP32:', err);
      return false;
    }
  }

  public getStatus(): SerialStatusInfo {
    const settings = getSettings();
    return {
      connected: Boolean(this.port?.isOpen),
      portPath: this.currentPortPath,
      baudRate: this.currentBaudRate,
      autoConnect: Boolean(settings.serial_auto_connect),
      lastError: this.lastError,
      lastPacketAt: this.lastPacketAt,
      packetsReceived: telemetryManager.getPacketsReceived(),
    };
  }

  private handleSerialLine(rawLine: string): void {
    const trimmed = rawLine.trim();
    if (!trimmed) return;

    // Only parse JSON telemetry packets from ESP32
    if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) {
      return;
    }

    try {
      const parsed = JSON.parse(trimmed) as Partial<Esp32Packet> & { type?: string };

      if (parsed.type === 'ack' || parsed.type === 'boot') {
        console.log(`[ESP32] ${trimmed}`);
        return;
      }

      if (
        typeof parsed.m1_flow !== 'number' ||
        !Number.isFinite(parsed.m1_flow) ||
        typeof parsed.m2_flow !== 'number' ||
        !Number.isFinite(parsed.m2_flow)
      ) {
        return;
      }

      this.lastPacketAt = new Date().toISOString();
      telemetryManager.ingestEsp32Packet(parsed as Esp32Packet, trimmed);
    } catch {
      // Ignore partial boot-garbage lines from ESP32 UART
    }
  }

  private broadcastStatus(): void {
    broadcast('serial_status', this.getStatus());
  }

  private async closeCurrentPort(): Promise<void> {
    if (!this.port) return;
    const oldPort = this.port;
    this.port = null;
    this.parser = null;
    await new Promise<void>((resolve) => {
      if (!oldPort.isOpen) {
        resolve();
        return;
      }
      oldPort.close(() => resolve());
    });
  }

  public async stop(): Promise<void> {
    if (this.reconnectTimer) {
      clearInterval(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.watchdogTimer) {
      clearInterval(this.watchdogTimer);
      this.watchdogTimer = null;
    }
    await this.closeCurrentPort();
  }
}

export const serialBridge = new Esp32SerialBridge();
