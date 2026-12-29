import { parseEsp32Line, type Esp32Packet } from './webSerial';

export interface WifiStatusSnapshot {
  connected: boolean;
  baseUrl: string | null;
  ipInput: string;
  latencyMs: number | null;
  validPackets: number;
  lastRawResponse: string | null;
  lastError: string | null;
}

const IP_STORAGE_KEY = 'aquapulse_esp32_ip_v1';

export function getSavedEsp32Ip(): string {
  try {
    return window.localStorage.getItem(IP_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function saveEsp32Ip(ip: string): void {
  try {
    window.localStorage.setItem(IP_STORAGE_KEY, ip.trim());
  } catch {
    // ignore storage errors
  }
}

export function normalizeEsp32BaseUrl(input: string): string {
  let cleaned = input.trim().replace(/\/+$/, '');
  if (!cleaned) {
    throw new Error('Enter your ESP32 IP address (for example: 192.168.1.45 or 192.168.4.1).');
  }
  if (!/^https?:\/\//i.test(cleaned)) {
    cleaned = `http://${cleaned}`;
  }
  try {
    const u = new URL(cleaned);
    return `${u.protocol}//${u.host}`;
  } catch {
    throw new Error(`"${input}" is not a valid IP address or URL.`);
  }
}

function isMixedContentBlocked(targetUrl: string): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.protocol === 'https:' && targetUrl.startsWith('http://');
}

class Esp32WifiClient {
  private baseUrl: string | null = null;
  private pollTimer: number | null = null;
  private active = false;
  private endpointPath = '/api/data';
  private inflight = false;
  private consecutiveFailures = 0;

  private status: WifiStatusSnapshot = {
    connected: false,
    baseUrl: null,
    ipInput: '',
    latencyMs: null,
    validPackets: 0,
    lastRawResponse: null,
    lastError: null,
  };

  public isConnected(): boolean {
    return this.active && this.baseUrl !== null;
  }

  public getBaseUrl(): string | null {
    return this.baseUrl;
  }

  public async connect(
    ipInput: string,
    callbacks: {
      onPacket: (packet: Esp32Packet) => void;
      onStatus: (status: WifiStatusSnapshot) => void;
      onDisconnect: (reason?: string) => void;
    }
  ): Promise<void> {
    this.disconnect();

    const baseUrl = normalizeEsp32BaseUrl(ipInput);
    saveEsp32Ip(ipInput);

    // Probe candidate JSON & HTML endpoints on ESP32
    const candidates = ['/api/data', '/data', '/status', '/telemetry', '/readings', '/sensor', '/flow', '/'];
    let matchedPath: string | null = null;
    let firstPacket: Esp32Packet | null = null;
    let firstRaw = '';
    let firstLatency = 0;
    let lastErr = '';

    for (const candidate of candidates) {
      try {
        const started = performance.now();
        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 3500);
        const res = await fetch(`${baseUrl}${candidate}`, {
          method: 'GET',
          cache: 'no-store',
          signal: controller.signal,
        });
        window.clearTimeout(timeout);

        const text = await res.text();
        firstLatency = Math.round(performance.now() - started);
        firstRaw = text.slice(0, 180);

        if (!res.ok) {
          lastErr = `HTTP ${res.status} from ${baseUrl}${candidate}`;
          continue;
        }

        const parsed = parseEsp32Line(text.trim());
        if (parsed) {
          matchedPath = candidate;
          firstPacket = parsed;
          break;
        } else {
          lastErr = `Connected to ${baseUrl}${candidate}, but response had no m1_flow/m2_flow fields.`;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        lastErr = msg;
      }
    }

    if (!matchedPath || !firstPacket) {
      let friendly: string;
      if (isMixedContentBlocked(baseUrl)) {
        friendly = `Browser blocked HTTP ESP32 IP (${baseUrl}) from this HTTPS page (Mixed Content). Allow "Insecure content" in Chrome Site Settings (padlock icon → Site settings → Insecure content → Allow), use an https:// tunnel, or connect via USB / http://localhost:5173.`;
      } else {
        friendly = `Could not reach ESP32 at ${baseUrl}. Verify: (1) ESP32 is powered on and shows this IP on its display, (2) Your device is on the same Wi-Fi (or connected to AquaPulse-ESP32 hotspot → 192.168.4.1), (3) Latest firmware with HTTP /api/data is flashed. (${lastErr})`;
      }

      this.status = {
        connected: false,
        baseUrl: null,
        ipInput,
        latencyMs: null,
        validPackets: 0,
        lastRawResponse: firstRaw || null,
        lastError: friendly,
      };
      callbacks.onStatus({ ...this.status });
      throw new Error(friendly);
    }

    this.baseUrl = baseUrl;
    this.endpointPath = matchedPath;
    this.active = true;
    this.consecutiveFailures = 0;

    this.status = {
      connected: true,
      baseUrl,
      ipInput,
      latencyMs: firstLatency,
      validPackets: 1,
      lastRawResponse: firstRaw,
      lastError: null,
    };
    callbacks.onStatus({ ...this.status });
    callbacks.onPacket(firstPacket);

    // Poll ESP32 in real time every 1000 ms
    this.pollTimer = window.setInterval(() => {
      if (!this.active || !this.baseUrl || this.inflight) return;
      void this.pollOnce(callbacks);
    }, 1000);
  }

  private async pollOnce(callbacks: {
    onPacket: (packet: Esp32Packet) => void;
    onStatus: (status: WifiStatusSnapshot) => void;
    onDisconnect: (reason?: string) => void;
  }): Promise<void> {
    if (!this.baseUrl) return;
    this.inflight = true;
    try {
      const started = performance.now();
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 3000);
      const res = await fetch(`${this.baseUrl}${this.endpointPath}`, {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
      });
      window.clearTimeout(timeout);

      const text = await res.text();
      const latency = Math.round(performance.now() - started);

      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      const packet = parseEsp32Line(text.trim());
      if (!packet) {
        this.status.lastRawResponse = text.slice(0, 180);
        this.status.lastError = 'ESP32 responded without valid m1_flow / m2_flow fields.';
        callbacks.onStatus({ ...this.status });
        return;
      }

      this.consecutiveFailures = 0;
      this.status = {
        ...this.status,
        connected: true,
        latencyMs: latency,
        validPackets: this.status.validPackets + 1,
        lastRawResponse: text.slice(0, 180),
        lastError: null,
      };
      callbacks.onStatus({ ...this.status });
      callbacks.onPacket(packet);
    } catch (err) {
      this.consecutiveFailures += 1;
      const msg = err instanceof Error ? err.message : String(err);
      this.status.lastError = `Wi-Fi poll retry (${this.consecutiveFailures}/5): ${msg}`;
      callbacks.onStatus({ ...this.status });

      if (this.consecutiveFailures >= 5) {
        const lostUrl = this.baseUrl;
        this.disconnect();
        callbacks.onDisconnect(`Lost Wi-Fi connection to ESP32 at ${lostUrl}.`);
      }
    } finally {
      this.inflight = false;
    }
  }

  public async sendMotorRelay(motor: 1 | 2, state: boolean): Promise<boolean> {
    if (!this.baseUrl || !this.active) return false;
    try {
      const res = await fetch(`${this.baseUrl}/api/motor?m=${motor}&state=${state ? '1' : '0'}`, {
        method: 'GET',
        cache: 'no-store',
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  public async sendMute(muted: boolean): Promise<boolean> {
    if (!this.baseUrl || !this.active) return false;
    try {
      const res = await fetch(`${this.baseUrl}/api/mute?state=${muted ? '1' : '0'}`, {
        method: 'GET',
        cache: 'no-store',
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  public async sendAlarm(active: boolean, severity: string): Promise<boolean> {
    if (!this.baseUrl || !this.active) return false;
    try {
      await fetch(`${this.baseUrl}/api/alarm?active=${active ? '1' : '0'}&severity=${encodeURIComponent(severity)}`, {
        method: 'GET',
        cache: 'no-store',
      });
      return true;
    } catch {
      return false;
    }
  }

  public async sendBuzzerTest(ms = 1500): Promise<boolean> {
    if (!this.baseUrl || !this.active) return false;
    try {
      const res = await fetch(`${this.baseUrl}/api/buzz?ms=${Math.min(10000, Math.max(200, ms))}`, {
        method: 'GET',
        cache: 'no-store',
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  public async sendConfig(cfg: {
    m1_max: number;
    m2_max: number;
    m2_warn: number;
    m2_crit: number;
    hyst: number;
  }): Promise<boolean> {
    if (!this.baseUrl || !this.active) return false;
    try {
      const qs = new URLSearchParams({
        m1_max: String(cfg.m1_max),
        m2_max: String(cfg.m2_max),
        m2_warn: String(cfg.m2_warn),
        m2_crit: String(cfg.m2_crit),
        hyst: String(cfg.hyst),
      }).toString();
      const res = await fetch(`${this.baseUrl}/api/config?${qs}`, { method: 'GET', cache: 'no-store' });
      return res.ok;
    } catch {
      return false;
    }
  }

  public async sendResetTotals(): Promise<boolean> {
    if (!this.baseUrl || !this.active) return false;
    try {
      const res = await fetch(`${this.baseUrl}/api/reset`, { method: 'GET', cache: 'no-store' });
      return res.ok;
    } catch {
      return false;
    }
  }

  public disconnect(): void {
    this.active = false;
    if (this.pollTimer !== null) {
      window.clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.baseUrl = null;
    this.consecutiveFailures = 0;
    this.inflight = false;
    this.status = {
      ...this.status,
      connected: false,
      baseUrl: null,
      latencyMs: null,
    };
  }
}

export const esp32WifiClient = new Esp32WifiClient();
