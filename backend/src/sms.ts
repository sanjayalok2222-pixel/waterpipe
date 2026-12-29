import { getDb, getSettings } from './db.js';

export interface SmsSendResult {
  status: 'sent' | 'failed' | 'not_configured' | 'disabled';
  httpStatus: number | null;
  providerResponse: string;
  recipient: string;
}

/**
 * Normalizes an Indian mobile number to 10 digits for Fast2SMS.
 * Accepts "9876543210", "+919876543210", "+91 98765 43210", "09876543210".
 */
export function normalizeIndianMobile(input: string): string | null {
  const digits = input.replace(/\D/g, '');
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
    return digits;
  }
  if (digits.length === 12 && digits.startsWith('91') && /^[6-9]\d{9}$/.test(digits.slice(2))) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0') && /^[6-9]\d{9}$/.test(digits.slice(1))) {
    return digits.slice(1);
  }
  return null;
}

function persistSmsLog(
  alertId: number | null,
  recipient: string,
  message: string,
  result: SmsSendResult
): void {
  try {
    getDb()
      .prepare(`
        INSERT INTO sms_logs (alert_id, recipient, message, provider, status, http_status, provider_response, created_at)
        VALUES (?, ?, ?, 'fast2sms', ?, ?, ?, ?)
      `)
      .run(
        alertId,
        recipient || 'unconfigured',
        message,
        result.status,
        result.httpStatus,
        result.providerResponse.slice(0, 1000),
        new Date().toISOString()
      );
  } catch (err) {
    console.error('[SMS] Failed to log SMS delivery attempt:', err);
  }
}

/**
 * Sends a real SMS via Fast2SMS BulkV2 API.
 * Strictly honest: NEVER reports "sent" unless Fast2SMS confirms HTTP 200 and return:true.
 */
export async function sendFast2Sms(options: {
  message: string;
  recipientOverride?: string;
  alertId?: number | null;
  forceSend?: boolean; // used by Admin "Send Test SMS" button
}): Promise<SmsSendResult> {
  const settings = getSettings();
  const apiKey = settings.fast2sms_api_key.trim();
  const rawRecipient = (options.recipientOverride ?? settings.sms_recipient_mobile).trim();
  const mobile = normalizeIndianMobile(rawRecipient);

  if (!options.forceSend && !settings.sms_alerts_enabled) {
    const res: SmsSendResult = {
      status: 'disabled',
      httpStatus: null,
      providerResponse: 'SMS alerts are currently disabled in Admin Settings.',
      recipient: mobile ?? rawRecipient,
    };
    persistSmsLog(options.alertId ?? null, rawRecipient, options.message, res);
    return res;
  }

  if (!apiKey) {
    const res: SmsSendResult = {
      status: 'not_configured',
      httpStatus: null,
      providerResponse: 'Fast2SMS API key is not configured. Add it in Admin Settings.',
      recipient: mobile ?? rawRecipient,
    };
    persistSmsLog(options.alertId ?? null, rawRecipient, options.message, res);
    return res;
  }

  if (!mobile) {
    const res: SmsSendResult = {
      status: 'not_configured',
      httpStatus: null,
      providerResponse: 'Valid 10-digit Indian mobile number is required for Fast2SMS.',
      recipient: rawRecipient,
    };
    persistSmsLog(options.alertId ?? null, rawRecipient, options.message, res);
    return res;
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12_000);

    const response = await fetch('https://www.fast2sms.com/dev/bulkV2', {
      method: 'POST',
      headers: {
        authorization: apiKey,
        'Content-Type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({
        route: 'q',
        message: options.message,
        numbers: mobile,
      }),
      signal: controller.signal,
    });
    clearTimeout(timeout);

    const rawText = await response.text();
    let parsed: { return?: boolean; message?: string | string[] } | null = null;
    try {
      parsed = JSON.parse(rawText) as { return?: boolean; message?: string | string[] };
    } catch {
      // non-JSON provider body
    }

    const ok = response.ok && parsed?.return === true;
    const summary = parsed?.message
      ? Array.isArray(parsed.message)
        ? parsed.message.join('; ')
        : String(parsed.message)
      : rawText.slice(0, 300);

    const result: SmsSendResult = {
      status: ok ? 'sent' : 'failed',
      httpStatus: response.status,
      providerResponse: summary,
      recipient: mobile,
    };
    persistSmsLog(options.alertId ?? null, mobile, options.message, result);
    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const result: SmsSendResult = {
      status: 'failed',
      httpStatus: null,
      providerResponse: `Network/API error contacting Fast2SMS: ${message}`,
      recipient: mobile,
    };
    persistSmsLog(options.alertId ?? null, mobile, options.message, result);
    return result;
  }
}
