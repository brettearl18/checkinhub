/**
 * Optional SMS via Twilio REST API.
 * Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER.
 * Optional default recipient: COACH_NOTIFY_SMS (E.164, e.g. +61412345678).
 */

export type SendSmsOptions = {
  to: string;
  body: string;
};

function isConfigured(): boolean {
  return Boolean(
    process.env.TWILIO_ACCOUNT_SID?.trim() &&
      process.env.TWILIO_AUTH_TOKEN?.trim() &&
      process.env.TWILIO_FROM_NUMBER?.trim()
  );
}

export function isSmsConfigured(): boolean {
  return isConfigured();
}

export function resolveCoachNotifySmsNumber(): string | null {
  const n = process.env.COACH_NOTIFY_SMS?.trim();
  return n || null;
}

/** Normalize AU local mobiles (04…) to E.164 (+614…). */
export function normalizeSmsTo(to: string): string | null {
  const raw = to.trim().replace(/[\s()-]/g, "");
  if (!raw) return null;
  if (raw.startsWith("+") && /^\+\d{8,15}$/.test(raw)) return raw;
  if (/^04\d{8}$/.test(raw)) return `+61${raw.slice(1)}`;
  if (/^614\d{8}$/.test(raw)) return `+${raw}`;
  if (/^\d{8,15}$/.test(raw)) return `+${raw}`;
  return null;
}

export async function sendSms(
  options: SendSmsOptions
): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
  if (!isConfigured()) {
    return { ok: false, skipped: true, error: "SMS not configured" };
  }

  const to = normalizeSmsTo(options.to);
  if (!to) {
    return { ok: false, error: "Invalid SMS recipient number" };
  }

  const sid = process.env.TWILIO_ACCOUNT_SID!.trim();
  const token = process.env.TWILIO_AUTH_TOKEN!.trim();
  const from = process.env.TWILIO_FROM_NUMBER!.trim();
  const url = `https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`;

  const body = new URLSearchParams({
    To: to,
    From: from,
    Body: options.body.slice(0, 1500),
  });

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
    });
    if (!res.ok) {
      const text = await res.text();
      console.error("[sms-service] Twilio error:", res.status, text);
      return { ok: false, error: text || res.statusText };
    }
    return { ok: true };
  } catch (err) {
    console.error("[sms-service] send failed:", err);
    return { ok: false, error: err instanceof Error ? err.message : "SMS failed" };
  }
}
