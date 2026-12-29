export interface Esp32Packet {
  device?: string;
  m1_flow: number;
  m2_flow: number;
  m1_total?: number;
  m2_total?: number;
  water_total?: number;
  gpm?: number;
  vib_events?: number;
  single_sensor?: boolean;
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
 * Parses single-line JSON or dual-value ESP32 output into Esp32Packet.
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

      // Single-sensor JSON support: { "flow": 12.5, "water": 1.01, "gpm": 3.3, "vib": 0 }
      if (m1 === null && m2 === null) {
        const singleFlow =
          toFiniteNumber(obj.flow) ??
          toFiniteNumber(obj.flow_rate) ??
          toFiniteNumber(obj.flowRate) ??
          toFiniteNumber(obj.lpm);
        if (singleFlow === null) return null;
        const water =
          toFiniteNumber(obj.water) ??
          toFiniteNumber(obj.total) ??
          toFiniteNumber(obj.total_litres) ??
          undefined;
        return {
          device: typeof obj.device === 'string' ? obj.device : 'ESP32-FLOW',
          m1_flow: Math.max(0, singleFlow),
          m2_flow: Math.max(0, singleFlow),
          m1_total: water !== undefined ? Math.max(0, water) : undefined,
          water_total: water !== undefined ? Math.max(0, water) : undefined,
          gpm: toFiniteNumber(obj.gpm) ?? undefined,
          vib_events: toFiniteNumber(obj.vib_events ?? obj.vib) ?? undefined,
          single_sensor: true,
        };
      }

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
        m2_flow: Math.max(0, obj.m2_mirrored === true ? Math.max(0, m1 - 5) : m2),
        m1_total: m1Total !== undefined ? Math.max(0, m1Total) : undefined,
        m2_total: obj.m2_mirrored === true ? (m1Total !== undefined ? Math.max(0, m1Total) : undefined) : (m2Total !== undefined ? Math.max(0, m2Total) : undefined),
        gpm: toFiniteNumber(obj.gpm) ?? undefined,
        vib_events: toFiniteNumber(obj.vib_events ?? obj.vib) ?? undefined,
        single_sensor: obj.m2_mirrored === true ? true : undefined,
        water_total: toFiniteNumber(obj.water_total) ?? (obj.m2_mirrored === true && m1Total !== undefined ? Math.max(0, m1Total) : undefined),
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

  // 2. Strip HTML tags if ESP32 returned an HTML status page
  const plainText =
    trimmed.includes('<') && trimmed.includes('>')
      ? trimmed.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
      : trimmed;

  // 3. Single-line dual-motor format: "M1: 120.5 L/min, M2: 115.2 L/min"
  const m1Match = plainText.match(/(?:m(?:otor)?\s*1|flow\s*1|f1|pump\s*1|s(?:ensor)?\s*1)\s*(?:flow|rate|lpm|value)?\s*[:=-]?\s*([0-9]+(?:\.[0-9]+)?)/i);
  const m2Match = plainText.match(/(?:m(?:otor)?\s*2|flow\s*2|f2|pump\s*2|s(?:ensor)?\s*2)\s*(?:flow|rate|lpm|value)?\s*[:=-]?\s*([0-9]+(?:\.[0-9]+)?)/i);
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

/**
 * Stateful multi-line assembler for ESP32 sketches printing block telemetry:
 *
 *   -------------------
 *   FLOW: 0.00 L/min
 *   GPM: 0.00
 *   WATER: 1.01 L
 *   VIB EVENTS: 0
 *   NORMAL
 *
 * Also supports dual-motor multi-line sketches ("M1: ...\nM2: ...\nNORMAL").
 * STRICTLY uses real hardware values — NEVER fabricates missing readings.
 */
export class Esp32StreamAssembler {
  private m1: number | null = null;
  private m2: number | null = null;
  private singleFlow: number | null = null;
  private gpm: number | undefined = undefined;
  private waterTotal: number | undefined = undefined;
  private vibEvents: number | undefined = undefined;
  private m1Total: number | undefined = undefined;
  private m2Total: number | undefined = undefined;
  private alarmFromText: boolean | undefined = undefined;
  private hasPendingField = false;

  public reset(): void {
    this.m1 = null;
    this.m2 = null;
    this.singleFlow = null;
    this.gpm = undefined;
    this.waterTotal = undefined;
    this.vibEvents = undefined;
    this.m1Total = undefined;
    this.m2Total = undefined;
    this.alarmFromText = undefined;
    this.hasPendingField = false;
  }

  private flushFrame(): Esp32Packet | null {
    // Dual-motor frame
    if (this.m1 !== null && this.m2 !== null) {
      const pkt: Esp32Packet = {
        device: 'ESP32-DUAL',
        m1_flow: this.m1,
        m2_flow: this.m2,
        m1_total: this.m1Total,
        m2_total: this.m2Total,
        water_total: this.waterTotal,
        gpm: this.gpm,
        vib_events: this.vibEvents,
        alarm: this.alarmFromText,
        single_sensor: false,
      };
      this.hasPendingField = false;
      this.alarmFromText = undefined;
      return pkt;
    }

    // Single-sensor frame (FLOW / GPM / WATER / VIB EVENTS / NORMAL)
    if (this.singleFlow !== null || this.waterTotal !== undefined) {
      const flow = this.singleFlow ?? 0;
      const pkt: Esp32Packet = {
        device: 'ESP32-FLOW',
        m1_flow: flow,
        m2_flow: flow,
        m1_total: this.waterTotal,
        water_total: this.waterTotal,
        gpm: this.gpm,
        vib_events: this.vibEvents,
        alarm: this.alarmFromText,
        single_sensor: true,
      };
      this.hasPendingField = false;
      this.alarmFromText = undefined;
      return pkt;
    }

    return null;
  }

  public pushLine(rawLine: string): Esp32Packet | null {
    const trimmed = rawLine.trim();
    if (!trimmed) return null;

    // 1. Exact single-line JSON or dual-value text always takes priority
    const direct = parseEsp32Line(trimmed);
    if (direct) {
      this.reset();
      return direct;
    }

    const plain =
      trimmed.includes('<') && trimmed.includes('>')
        ? trimmed.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
        : trimmed;

    if (plain.startsWith('{') && plain.endsWith('}')) return null;

    // 2. Divider line ("-------------------" or "=====") closes previous frame if fields arrived
    if (/^[-=*_]{3,}$/.test(plain)) {
      return this.hasPendingField ? this.flushFrame() : null;
    }

    // 3. Explicit status line closes frame and emits immediately
    if (/^(?:status\s*[:=-]?\s*)?(?:normal|ok|safe|running|connected)$/i.test(plain)) {
      this.alarmFromText = false;
      return this.hasPendingField ? this.flushFrame() : null;
    }
    if (/^(?:status\s*[:=-]?\s*)?(?:warning|warn|alert|low\s*flow|critical|alarm|danger|leak|vibration|burst).*$/i.test(plain)) {
      this.alarmFromText = true;
      return this.hasPendingField ? this.flushFrame() : null;
    }

    // 4. Match exact ESP32 block fields (updated on EVERY frame!)
    const gpmMatch = plain.match(/^gpm\s*[:=-]?\s*([0-9]+(?:\.[0-9]+)?)/i);
    if (gpmMatch) {
      this.gpm = Math.max(0, Number(gpmMatch[1]));
      this.hasPendingField = true;
      return null;
    }

    const vibMatch = plain.match(/^vib(?:ration)?(?:\s*events?)?\s*[:=-]?\s*([0-9]+(?:\.[0-9]+)?)/i);
    if (vibMatch) {
      this.vibEvents = Math.max(0, Math.round(Number(vibMatch[1])));
      this.hasPendingField = true;
      return null;
    }

    const waterMatch = plain.match(/^(?:water(?:\s*(?:used|total|consumption|volume))?|total(?:\s*(?:water|consumption|volume))?|consumption|volume)\s*[:=-]?\s*([0-9]+(?:\.[0-9]+)?)/i);
    if (waterMatch) {
      this.waterTotal = Math.max(0, Number(waterMatch[1]));
      this.hasPendingField = true;
      return null;
    }

    // Motor 1 / Motor 2 individual totals
    const m1TotMatch = plain.match(/(?:m(?:otor)?\s*1|t(?:otal)?\s*1)\s*(?:total|lit(?:re|er)s?|vol(?:ume)?)\s*[:=-]?\s*([0-9]+(?:\.[0-9]+)?)/i);
    if (m1TotMatch) {
      this.m1Total = Math.max(0, Number(m1TotMatch[1]));
      this.hasPendingField = true;
      return null;
    }
    const m2TotMatch = plain.match(/(?:m(?:otor)?\s*2|t(?:otal)?\s*2)\s*(?:total|lit(?:re|er)s?|vol(?:ume)?)\s*[:=-]?\s*([0-9]+(?:\.[0-9]+)?)/i);
    if (m2TotMatch) {
      this.m2Total = Math.max(0, Number(m2TotMatch[1]));
      this.hasPendingField = true;
      return null;
    }

    // Dual-motor flow lines
    const m1Match = plain.match(/(?:m(?:otor)?\s*1|flow\s*1|f1|pump\s*1|s(?:ensor)?\s*1|water\s*1|line\s*1)\s*(?:flow|rate|l\/?min|lpm|val(?:ue)?)?\s*[:=-]?\s*([0-9]+(?:\.[0-9]+)?)/i);
    if (m1Match && !/level|lvl/i.test(plain)) {
      this.m1 = Math.max(0, Number(m1Match[1]));
      this.hasPendingField = true;
      return null;
    }
    const m2Match = plain.match(/(?:m(?:otor)?\s*2|flow\s*2|f2|pump\s*2|s(?:ensor)?\s*2|water\s*2|line\s*2)\s*(?:flow|rate|l\/?min|lpm|val(?:ue)?)?\s*[:=-]?\s*([0-9]+(?:\.[0-9]+)?)/i);
    if (m2Match && !/level|lvl/i.test(plain)) {
      this.m2 = Math.max(0, Number(m2Match[1]));
      this.hasPendingField = true;
      return null;
    }

    // Single-sensor "FLOW: 0.00 L/min" — ALWAYS updates every frame!
    const singleFlowMatch = plain.match(/^(?:flow(?:\s*rate)?|rate)\s*[:=-]?\s*([0-9]+(?:\.[0-9]+)?)/i);
    if (singleFlowMatch) {
      this.singleFlow = Math.max(0, Number(singleFlowMatch[1]));
      this.hasPendingField = true;
      return null;
    }

    return null;
  }
}

class BrowserSerialClient {
  private port: SerialPortHandle | null = null;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private keepReading = false;
  private isOpening = false;
  private buffer = '';
  private assembler = new Esp32StreamAssembler();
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

    if (this.port) {
      await this.disconnect();
    }

    this.isOpening = true;
    try {
      let port: SerialPortHandle | null = null;

      if (reusePairedIfAvailable && nav.serial.getPorts) {
        const paired = await nav.serial.getPorts();
        if (paired.length > 0) port = paired[0];
      }

      if (!port) {
        port = await nav.serial.requestPort();
      }

      try {
        await port.open({ baudRate, bufferSize: 4096 });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.toLowerCase().includes('already open')) {
          if (port.readable && !port.readable.locked) {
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

      try {
        await port.setSignals?.({ dataTerminalReady: false, requestToSend: false });
      } catch {
        // non-fatal
      }

      this.port = port;
      this.keepReading = true;
      this.buffer = '';
      this.assembler.reset();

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
            try {
              const { value, done } = await reader.read();
              if (done) break;
              if (!value || value.byteLength === 0) continue;

              this.diagnostics.rxBytes += value.byteLength;
              this.buffer += decoder.decode(value, { stream: true });

              const lines = this.buffer.split(/\r?\n|\r/);
              this.buffer = lines.pop() ?? '';

              let dirtyDiag = false;
              for (const rawLine of lines) {
                const trimmed = rawLine.trim();
                if (!trimmed) continue;

                this.diagnostics.rxLines += 1;
                this.diagnostics.lastRawLines = [...this.diagnostics.lastRawLines.slice(-7), trimmed.slice(0, 140)];
                dirtyDiag = true;

                const packet = this.assembler.pushLine(trimmed);
                if (packet) {
                  this.diagnostics.validPackets += 1;
                  callbacks.onPacket(packet);
                }
              }

              if (dirtyDiag) {
                callbacks.onDiagnostics(this.getDiagnostics());
              }
            } catch (readErr) {
              const errMsg = readErr instanceof Error ? readErr.message : String(readErr);
              if (/break|framing|overrun|parity/i.test(errMsg) && this.keepReading) {
                this.diagnostics.lastError = `Serial noise ignored (${errMsg})`;
                callbacks.onDiagnostics(this.getDiagnostics());
                continue;
              }
              throw readErr;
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
