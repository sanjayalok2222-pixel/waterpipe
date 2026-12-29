import { getDb, getSettings } from './db.js';
import { sendFast2Sms } from './sms.js';
import { broadcast } from './ws.js';

export type AlarmLevel = 'NORMAL' | 'WARNING' | 'CRITICAL';

export interface AlertRecord {
  id: number;
  motor: string;
  severity: string;
  event_type: string;
  flow_rate_lpm: number;
  threshold_lpm: number;
  message: string;
  buzzer_triggered: number;
  sms_status: string;
  acknowledged: number;
  acknowledged_by: string | null;
  acknowledged_at: string | null;
  created_at: string;
}

class AlertEngine {
  private currentState: AlarmLevel = 'NORMAL';
  private lastSmsSentAtMs = 0;
  private onAlarmStateChange: ((active: boolean, severity: AlarmLevel, reason: string) => void) | null = null;

  public registerHardwareCallback(
    cb: (active: boolean, severity: AlarmLevel, reason: string) => void
  ): void {
    this.onAlarmStateChange = cb;
  }

  public getCurrentState(): AlarmLevel {
    return this.currentState;
  }

  /**
   * Evaluates real ESP32 Motor 2 flow rate against Warning (default <= 60 L/min)
   * and Critical (default <= 20 L/min) thresholds with hysteresis to prevent chatter.
   */
  public evaluateMotor2(m2FlowLpm: number): {
    status: AlarmLevel;
    buzzerActive: boolean;
    alarmTriggeredNow: boolean;
  } {
    const settings = getSettings();
    const warn = settings.motor2_warning_lpm;
    const crit = settings.motor2_critical_lpm;
    const hyst = settings.motor2_hysteresis_lpm;

    let nextState: AlarmLevel = this.currentState;

    if (m2FlowLpm <= crit) {
      nextState = 'CRITICAL';
    } else if (m2FlowLpm <= warn) {
      nextState = this.currentState === 'CRITICAL' && m2FlowLpm <= crit + hyst ? 'CRITICAL' : 'WARNING';
    } else if (m2FlowLpm > warn + hyst) {
      nextState = 'NORMAL';
    }

    const previousState = this.currentState;
    let alarmTriggeredNow = false;

    if (nextState !== previousState) {
      this.currentState = nextState;

      if (nextState === 'WARNING' || nextState === 'CRITICAL') {
        alarmTriggeredNow = true;
        const threshold = nextState === 'CRITICAL' ? crit : warn;
        const eventType = nextState === 'CRITICAL' ? 'MOTOR2_CRITICAL_LOW_FLOW' : 'MOTOR2_LOW_FLOW_WARNING';
        const message =
          nextState === 'CRITICAL'
            ? `CRITICAL: Motor 2 flow dropped to ${m2FlowLpm.toFixed(1)} L/min (≤ ${crit} L/min). Check pump/supply immediately.`
            : `WARNING: Motor 2 flow reached ${m2FlowLpm.toFixed(1)} L/min (threshold ≤ ${warn} L/min). Buzzer activated.`;

        // Trigger ESP32 buzzer immediately
        this.onAlarmStateChange?.(true, nextState, eventType);

        // Record alert immediately and dispatch SMS respecting cooldown
        const alertId = this.insertAlert({
          motor: 'Motor 2',
          severity: nextState,
          eventType,
          flowRate: m2FlowLpm,
          threshold,
          message,
          buzzerTriggered: true,
          smsStatus: 'pending',
        });

        const cooldownMs = settings.sms_cooldown_minutes * 60 * 1000;
        const nowMs = Date.now();
        const shouldSendSms =
          nextState === 'CRITICAL' || previousState === 'NORMAL' || nowMs - this.lastSmsSentAtMs >= cooldownMs;

        if (shouldSendSms && nowMs - this.lastSmsSentAtMs >= (nextState === 'CRITICAL' ? 60_000 : cooldownMs)) {
          this.lastSmsSentAtMs = nowMs;
          const smsText = `[WaterFlow ${nextState}] Motor 2 dropped to ${m2FlowLpm.toFixed(1)} L/min (limit ${threshold} L/min). Buzzer ON. Time: ${new Date().toLocaleTimeString('en-IN', { hour12: true })}.`;
          void sendFast2Sms({ message: smsText, alertId }).then((res) => {
            getDb().prepare('UPDATE alerts SET sms_status = ? WHERE id = ?').run(res.status, alertId);
            const updated = this.getAlertById(alertId);
            if (updated) broadcast('alert', updated);
          });
        } else {
          getDb().prepare('UPDATE alerts SET sms_status = ? WHERE id = ?').run('cooldown', alertId);
          const updated = this.getAlertById(alertId);
          if (updated) broadcast('alert', updated);
        }
      } else {
        // Recovered back above warning + hysteresis
        this.onAlarmStateChange?.(false, 'NORMAL', 'RECOVERED');
        const message = `RECOVERED: Motor 2 flow restored to ${m2FlowLpm.toFixed(1)} L/min (> ${warn + hyst} L/min). Buzzer deactivated.`;
        const alertId = this.insertAlert({
          motor: 'Motor 2',
          severity: 'NORMAL',
          eventType: 'MOTOR2_FLOW_RECOVERED',
          flowRate: m2FlowLpm,
          threshold: warn,
          message,
          buzzerTriggered: false,
          smsStatus: 'skipped',
        });
        const created = this.getAlertById(alertId);
        if (created) broadcast('alert', created);
      }
    }

    return {
      status: nextState,
      buzzerActive: nextState === 'WARNING' || nextState === 'CRITICAL',
      alarmTriggeredNow,
    };
  }

  public resetOnDisconnect(): void {
    // Keep last logged state in DB; reset live hardware state flag on disconnect
    // so reconnecting ESP32 re-evaluates fresh readings accurately.
    this.currentState = 'NORMAL';
  }

  private insertAlert(data: {
    motor: string;
    severity: string;
    eventType: string;
    flowRate: number;
    threshold: number;
    message: string;
    buzzerTriggered: boolean;
    smsStatus: string;
  }): number {
    const result = getDb()
      .prepare(`
        INSERT INTO alerts (
          motor, severity, event_type, flow_rate_lpm, threshold_lpm,
          message, buzzer_triggered, sms_status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        data.motor,
        data.severity,
        data.eventType,
        data.flowRate,
        data.threshold,
        data.message,
        data.buzzerTriggered ? 1 : 0,
        data.smsStatus,
        new Date().toISOString()
      );
    return Number(result.lastInsertRowid);
  }

  public getAlertById(id: number): AlertRecord | null {
    const row = getDb().prepare('SELECT * FROM alerts WHERE id = ?').get(id);
    return (row as unknown as AlertRecord) ?? null;
  }
}

export const alertEngine = new AlertEngine();
