export interface Esp32Packet {
  device?: string;
  m1_flow: number;
  m2_flow: number;
  m1_total?: number;
  m2_total?: number;
  m1_pulses?: number;
  m2_pulses?: number;
  alarm?: boolean;
  buzzer?: boolean;
  uptime?: number;
  fw?: string;
}

type SerialPortHandle = {
  open: (options: { baudRate: number }) => Promise<void>;
  close: () => Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
};

type NavigatorWithSerial = Navigator & {
  serial?: {
    requestPort: () => Promise<SerialPortHandle>;
  };
};

export function isWebSerialSupported(): boolean {
  return typeof navigator !== 'undefined' && Boolean((navigator as NavigatorWithSerial).serial);
}

class BrowserSerialClient {
  private port: SerialPortHandle | null = null;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private keepReading = false;
  private buffer = '';

  public isConnected(): boolean {
    return this.port !== null;
  }

  public async connect(
    baudRate: number,
    onPacket: (packet: Esp32Packet) => void,
    onDisconnect: (reason?: string) => void
  ): Promise<void> {
    const nav = navigator as NavigatorWithSerial;
    if (!nav.serial) {
      throw new Error('Web Serial API is not supported in this browser. Open this site in Chrome or Edge on desktop.');
    }

    const port = await nav.serial.requestPort();
    await port.open({ baudRate });

    this.port = port;
    this.keepReading = true;
    this.buffer = '';

    void this.readLoop(port, onPacket, onDisconnect);
  }

  private async readLoop(
    port: SerialPortHandle,
    onPacket: (packet: Esp32Packet) => void,
    onDisconnect: (reason?: string) => void
  ): Promise<void> {
    const decoder = new TextDecoder();
    try {
      while (this.keepReading && port.readable) {
        const reader = port.readable.getReader();
        this.reader = reader;
        try {
          while (this.keepReading) {
            const { value, done } = await reader.read();
            if (done) break;
            if (value) {
              this.buffer += decoder.decode(value, { stream: true });
              const lines = this.buffer.split('\n');
              this.buffer = lines.pop() ?? '';

              for (const rawLine of lines) {
                const trimmed = rawLine.trim();
                if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) continue;
                try {
                  const parsed = JSON.parse(trimmed) as Partial<Esp32Packet>;
                  if (
                    typeof parsed.m1_flow === 'number' &&
                    Number.isFinite(parsed.m1_flow) &&
                    typeof parsed.m2_flow === 'number' &&
                    Number.isFinite(parsed.m2_flow)
                  ) {
                    onPacket(parsed as Esp32Packet);
                  }
                } catch {
                  // ignore partial serial line
                }
              }
            }
          }
        } finally {
          reader.releaseLock();
          this.reader = null;
        }
      }
    } catch (err) {
      if (this.keepReading) {
        const msg = err instanceof Error ? err.message : 'ESP32 USB disconnected';
        await this.disconnect();
        onDisconnect(msg);
      }
    }
  }

  public async sendCommand(payload: Record<string, unknown>): Promise<boolean> {
    if (!this.port || !this.port.writable) return false;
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
    try {
      await this.reader?.cancel();
    } catch {
      // ignore
    }
    try {
      await this.port?.close();
    } catch {
      // ignore
    }
    this.reader = null;
    this.port = null;
    this.buffer = '';
  }
}

export const webSerialClient = new BrowserSerialClient();
