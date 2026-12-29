export interface Esp32Packet {
  device?: string;
  m1_flow: number;
  m2_flow: number;
  m1_total?: number;
  m2_total?: number;
  m1_pulses?: number;
  m2_pulses?: number;
  alarm?: boolean;
  alarm_muted?: boolean;
  m1_relay?: boolean;
  m2_relay?: boolean;
  buzzer?: boolean;
  uptime?: number;
  fw?: string;
}

export interface SerialDiagnostics {
  connected: boolean;
  portLabel: string | null;
  baudRate: number;
  rxBytes: number;
  rxLines: number;
  validPackets: number;
  lastRawLines: string[];
  lastError: string | null;
  hasPairedPort: boolean;
}

type SerialPortInfo = {
  usbVendorId?: number;
  usbProductId?: number;
};

type SerialPortHandle = {
  open: (options: { baudRate: number; bufferSize?: number }) => Promise<void>;
  close: () => Promise<void>;
  getInfo?: () => SerialPortInfo;
  setSignals?: (signals: { dataTerminalReady?: boolean; requestToSend?: boolean }) => Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
};

type NavigatorWithSerial = Navigator & {
  serial?: {
    requestPort: () => Promise<SerialPortHandle>;
    getPorts: () => Promise<SerialPortHandle[]>;
    addEventListener: (type: string, listener: (ev: Event) => void) => void;
    removeEventListener: (type: string, listener: (ev: Event) => void) => void;
  };
};

export function isWebSerialSupported(): boolean {
  return typeof navigator !== 'undefined' && Boolean((navigator as NavigatorWithSerial).serial);
}

function describePort(port: SerialPortHandle): string {
  try {
    const info = port.getInfo?.();
    const vid = info?.usbVendorId;
    if (vid === 0x10c4) return 'ESP32 (CP210x USB)';
    if (vid === 0x1a86) return 'ESP32 (CH340/CH9102)';
    if (vid === 0x0403) return 'ESP32 (FTDI USB)';
    if (vid === 0x303a) return 'ESP32 (Native USB)';
    if (vid) return `USB Serial (0x${vid.toString(16)})`;
  } catch {
    // ignore
  }
  return 'USB Serial Port';
}

function toFiniteNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const parsed = Number(val.trim());
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

/**
 * Parses real ESP32 serial or HTTP responses into Esp32Packet.
 * Supports our firmware JSON format AND common alternate ESP32 JSON/text/HTML formats.
 * NEVER fabricates or guesses missing readings.
 */
export function parseEsp32Line(rawLine: string): Esp32Packet | null {
  const trimmed = rawLine.trim();
  if (!trimmed) return null;

  // 1. JSON format (primary firmware protocol + camelCase/snake_case aliases)
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      if (obj.type === 'ack' || obj.type === 'boot' || obj.type === 'wifi') return null;

      const m1 =
        toFiniteNumber(obj.m1_flow) ??
        toFiniteNumber(obj.m1Flow) ??
        toFiniteNumber(obj.motor1_flow) ??
        toFiniteNumber(obj.motor1Flow) ??
        toFiniteNumber(obj.motor1) ??
        toFiniteNumber(obj.flow1) ??
        toFiniteNumber(obj.flow_1) ??
        toFiniteNumber(obj.flowRate1) ??
        toFiniteNumber(obj.flow_rate_1) ??
        toFiniteNumber(obj.rate1) ??
        toFiniteNumber(obj.m1);

      const m2 =
        toFiniteNumber(obj.m2_flow) ??
        toFiniteNumber(obj.m2Flow) ??
        toFiniteNumber(obj.motor2_flow) ??
        toFiniteNumber(obj.motor2Flow) ??
        toFiniteNumber(obj.motor2) ??
        toFiniteNumber(obj.flow2) ??
        toFiniteNumber(obj.flow_2) ??
        toFiniteNumber(obj.flowRate2) ??
        toFiniteNumber(obj.flow_rate_2) ??
        toFiniteNumber(obj.rate2) ??
        toFiniteNumber(obj.m2);

      if (m1 === null || m2 === null) return null;

      const m1Total =
        toFiniteNumber(obj.m1_total) ??
        toFiniteNumber(obj.m1Total) ??
        toFiniteNumber(obj.total1) ??
        toFiniteNumber(obj.total_1) ??
        toFiniteNumber(obj.m1_litres) ??
        toFiniteNumber(obj.litres1) ??
        undefined;
      const m2Total =
        toFiniteNumber(obj.m2_total) ??
        toFiniteNumber(obj.m2Total) ??
        toFiniteNumber(obj.total2) ??
        toFiniteNumber(obj.total_2) ??
        toFiniteNumber(obj.m2_litres) ??
        toFiniteNumber(obj.litres2) ??
        undefined;

      return {
        device: typeof obj.device === 'string' ? obj.device : 'ESP32-WATER-01',
        fw: typeof obj.fw === 'string' ? obj.fw : undefined,
        m1_flow: Math.max(0, m1),
        m2_flow: Math.max(0, m2),
        m1_total: m1Total !== undefined ? Math.max(0, m1Total) : undefined,
        m2_total: m2Total !== undefined ? Math.max(0, m2Total) : undefined,
        m1_pulses: toFiniteNumber(obj.m1_pulses) ?? undefined,
        m2_pulses: toFiniteNumber(obj.m2_pulses) ?? undefined,
        alarm: typeof obj.alarm === 'boolean' ? obj.alarm : undefined,
        alarm_muted: typeof obj.alarm_muted === 'boolean' ? obj.alarm_muted : undefined,
        m1_relay: typeof obj.m1_relay === 'boolean' ? obj.m1_relay : undefined,
        m2_relay: typeof obj.m2_relay === 'boolean' ? obj.m2_relay : undefined,
        buzzer: typeof obj.buzzer === 'boolean' ? obj.buzzer : undefined,
        uptime: toFiniteNumber(obj.uptime) ?? undefined,
      };
    } catch {
      return null;
    }
  }

  // 2. Strip simple HTML tags if ESP32 returned an HTML status page
  const plainText = trimmed.includes('<') && trimmed.includes('>')
    ? trimmed.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
    : trimmed;

  // 3. Common plain-text ESP32 Serial / HTML output: e.g. "M1: 120.5 L/min, M2: 115.2 L/min"
  const m1Match = plainText.match(/(?:m(?:otor)?\s*1|flow\s*1|f1)\s*[:=-]?\s*([0-9]+(?:\.[0-9]+)?)/i);
  const m2Match = plainText.match(/(?:m(?:otor)?\s*2|flow\s*2|f2)\s*[:=-]?\s*([0-9]+(?:\.[0-9]+)?)/i);
  if (m1Match && m2Match) {
    const m1 = Number(m1Match[1]);
    const m2 = Number(m2Match[1]);
    if (Number.isFinite(m1) && Number.isFinite(m2)) {
      return {
        device: 'ESP32-LIVE',
        m1_flow: Math.max(0, m1),
        m2_flow: Math.max(0, m2),
      };
    }
  }

  return null;
}

class BrowserSerialClient {
  private port: SerialPortHandle | null = null;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private keepReading = false;
  private isOpening = false;
  private buffer = '';
  private disconnectHandler: ((ev: Event) => void) | null = null;

  private diagnostics: SerialDiagnostics = {
    connected: false,
    portLabel: null,
    baudRate: 115200,
    rxBytes: 0,
    rxLines: 0,
    validPackets: 0,
    lastRawLines: [],
    lastError: null,
    hasPairedPort: false,
  };

  public isConnected(): boolean {
    return this.port !== null && this.keepReading;
  }

  public getDiagnostics(): SerialDiagnostics {
    return { ...this.diagnostics, lastRawLines: [...this.diagnostics.lastRawLines] };
  }

  public async checkPairedPorts(): Promise<boolean> {
    const nav = navigator as NavigatorWithSerial;
    if (!nav.serial?.getPorts) return false;
    try {
      const ports = await nav.serial.getPorts();
      const has = ports.length > 0;
      this.diagnostics.hasPairedPort = has;
      return has;
    } catch {
      return false;
    }
  }

  public async connect(
    baudRate: number,
    callbacks: {
      onPacket: (packet: Esp32Packet) => void;
      onDiagnostics: (diag: SerialDiagnostics) => void;
      onDisconnect: (reason?: string) => void;
    },
    reusePairedIfAvailable = false
  ): Promise<void> {
    const nav = navigator as NavigatorWithSerial;
    if (!nav.serial) {
      throw new Error('Web Serial API is not supported in this browser. Open this site in Chrome or Edge on desktop.');
    }

    if (this.isOpening) {
      throw new Error('A serial connection attempt is already in progress.');
    }

    // If we already hold an open port, cleanly release our reader first instead of throwing "already open"
    if (this.port) {
      await this.disconnect();
    }

    this.isOpening = true;
    try {
      let port: SerialPortHandle | null = null;

      if (reusePairedIfAvailable && nav.serial.getPorts) {
        const paired = await nav.serial.getPorts();
        if (paired.length > 0) {
          port = paired[0];
        }
      }

      if (!port) {
        port = await nav.serial.requestPort();
      }

      // Attempt open; handle "port is already open" gracefully if owned by this tab
      try {
        await port.open({ baudRate, bufferSize: 4096 });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.toLowerCase().includes('already open')) {
          if (port.readable && !port.readable.locked) {
            // Port is already open and unlocked in this tab — reuse it directly!
            console.info('[WebSerial] Reusing already-open SerialPort handle.');
          } else {
            throw new Error(
              'Port is busy / already open in another app or tab. Close Arduino IDE Serial Monitor, PlatformIO, or other browser tabs using this ESP32, or click Disconnect, then retry.'
            );
          }
        } else {
          throw err;
        }
      }

      // Keep ESP32 out of bootloader/reset mode on CH340/CP2102 adapters
      try {
        await port.setSignals?.({ dataTerminalReady: false, requestToSend: false });
      } catch {
        // non-fatal on adapters that disallow setSignals
      }

      this.port = port;
      this.keepReading = true;
      this.buffer = '';

      this.diagnostics = {
        connected: true,
        portLabel: describePort(port),
        baudRate,
        rxBytes: 0,
        rxLines: 0,
        validPackets: 0,
        lastRawLines: [],
        lastError: null,
        hasPairedPort: true,
      };
      callbacks.onDiagnostics(this.getDiagnostics());

      // Watch for physical USB unplug
      if (this.disconnectHandler) {
        nav.serial.removeEventListener('disconnect', this.disconnectHandler);
      }
      this.disconnectHandler = () => {
        void this.disconnect().then(() => {
          callbacks.onDiagnostics(this.getDiagnostics());
          callbacks.onDisconnect('ESP32 USB cable was unplugged.');
        });
      };
      nav.serial.addEventListener('disconnect', this.disconnectHandler);

      void this.readLoop(port, callbacks);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.diagnostics = {
        ...this.diagnostics,
        connected: false,
        lastError: msg,
      };
      callbacks.onDiagnostics(this.getDiagnostics());
      throw new Error(msg);
    } finally {
      this.isOpening = false;
    }
  }

  private async readLoop(
    port: SerialPortHandle,
    callbacks: {
      onPacket: (packet: Esp32Packet) => void;
      onDiagnostics: (diag: SerialDiagnostics) => void;
      onDisconnect: (reason?: string) => void;
    }
  ): Promise<void> {
    const decoder = new TextDecoder('utf-8', { fatal: false });
    try {
      while (this.keepReading && port.readable) {
        if (port.readable.locked) {
          throw new Error('Serial stream is locked by another reader. Refresh the page or reconnect USB.');
        }
        const reader = port.readable.getReader();
        this.reader = reader;
        try {
          while (this.keepReading) {
            const { value, done } = await reader.read();
            if (done) break;
            if (!value || value.byteLength === 0) continue;

            this.diagnostics.rxBytes += value.byteLength;
            this.buffer += decoder.decode(value, { stream: true });

            // Handle both \n and \r line endings cleanly
            const lines = this.buffer.split(/\r?\n|\r/);
            this.buffer = lines.pop() ?? '';

            let dirtyDiag = false;
            for (const rawLine of lines) {
              const trimmed = rawLine.trim();
              if (!trimmed) continue;

              this.diagnostics.rxLines += 1;
              this.diagnostics.lastRawLines = [...this.diagnostics.lastRawLines.slice(-7), trimmed.slice(0, 140)];
              dirtyDiag = true;

              const packet = parseEsp32Line(trimmed);
              if (packet) {
                this.diagnostics.validPackets += 1;
                callbacks.onPacket(packet);
              }
            }

            if (dirtyDiag) {
              callbacks.onDiagnostics(this.getDiagnostics());
            }
          }
        } finally {
          try {
            reader.releaseLock();
          } catch {
            // ignore
          }
          this.reader = null;
        }
      }
    } catch (err) {
      if (this.keepReading) {
        const msg = err instanceof Error ? err.message : 'ESP32 USB connection lost';
        await this.disconnect();
        this.diagnostics.lastError = msg;
        callbacks.onDiagnostics(this.getDiagnostics());
        callbacks.onDisconnect(msg);
      }
    }
  }

  public async pulseReset(): Promise<boolean> {
    if (!this.port?.setSignals) return false;
    try {
      await this.port.setSignals({ dataTerminalReady: false, requestToSend: true });
      await new Promise((r) => setTimeout(r, 120));
      await this.port.setSignals({ dataTerminalReady: false, requestToSend: false });
      return true;
    } catch {
      return false;
    }
  }

  public async sendCommand(payload: Record<string, unknown>): Promise<boolean> {
    if (!this.port || !this.port.writable || this.port.writable.locked) return false;
    try {
      const writer = this.port.writable.getWriter();
      const bytes = new TextEncoder().encode(`${JSON.stringify(payload)}\n`);
      await writer.write(bytes);
      writer.releaseLock();
      return true;
    } catch {
      return false;
    }
  }

  public async disconnect(): Promise<void> {
    this.keepReading = false;

    const nav = navigator as NavigatorWithSerial;
    if (this.disconnectHandler && nav.serial) {
      nav.serial.removeEventListener('disconnect', this.disconnectHandler);
      this.disconnectHandler = null;
    }

    const oldReader = this.reader;
    this.reader = null;
    if (oldReader) {
      try {
        await oldReader.cancel();
      } catch {
        // ignore
      }
      try {
        oldReader.releaseLock();
      } catch {
        // ignore
      }
    }

    const oldPort = this.port;
    this.port = null;
    this.buffer = '';
    if (oldPort) {
      try {
        await oldPort.close();
      } catch {
        // ignore
      }
    }

    this.diagnostics = {
      ...this.diagnostics,
      connected: false,
      portLabel: null,
    };
  }
}

export const webSerialClient = new BrowserSerialClient();
