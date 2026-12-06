/**
 * Optional SMS via Twilio.
 * Set TWILIO_ACCOUNT_SID, TWILIO_FROM_NUMBER, and either
 * TWILIO_AUTH_TOKEN or TWILIO_API_KEY_SID + TWILIO_API_KEY_SECRET.
 * Coach/Silvi mobile: COACH_NOTIFY_SMS (04… or +614…).
 */

function twilioBasicAuth(): { accountSid: string; username: string; password: string } | null {
  const accountSid = process.env.TWILIO_ACCOUNT_SID?.trim();
  const from = process.env.TWILIO_FROM_NUMBER?.trim();
  if (!accountSid || !from) return null;

  const apiKeySid = process.env.TWILIO_API_KEY_SID?.trim();
  const apiKeySecret = process.env.TWILIO_API_KEY_SECRET?.trim();
  if (apiKeySid && apiKeySecret) {
    return { accountSid, username: apiKeySid, password: apiKeySecret };
  }

  const authToken = process.env.TWILIO_AUTH_TOKEN?.trim();
  if (authToken) {
    return { accountSid, username: accountSid, password: authToken };
  }
  return null;
}

export function isSmsConfigured(): boolean {
  return twilioBasicAuth() != null;
}

export function resolveCoachNotifySmsNumber(): string | null {
  const n = process.env.COACH_NOTIFY_SMS?.trim();
  return n || null;
}

/** Normalise AU mobiles (04…) to E.164. */
export function normalizeSmsTo(to: string): string | null {
  const raw = to.trim().replace(/[\s()-]/g, "");
  if (!raw) return null;
  if (raw.startsWith("+") && /^\+\d{8,15}$/.test(raw)) return raw;
  if (/^04\d{8}$/.test(raw)) return `+61${raw.slice(1)}`;
  if (/^614\d{8}$/.test(raw)) return `+${raw}`;
  return null;
}

export async function sendSms(options: {
  to: string;
  body: string;
}): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
  if (!isSmsConfigured()) {
    return { ok: false, skipped: true, error: "SMS not configured" };
  }
  const to = normalizeSmsTo(options.to);
  if (!to) return { ok: false, error: "Invalid SMS number" };

  const auth = twilioBasicAuth();
  if (!auth) return { ok: false, skipped: true, error: "SMS not configured" };
  const from = process.env.TWILIO_FROM_NUMBER!.trim();
  const res = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${auth.accountSid}/Messages.json`,
    {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${auth.username}:${auth.password}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      To: to,
      From: from,
      Body: options.body.slice(0, 1500),
    }),
  });
  if (!res.ok) {
    const text = await res.text();
    console.error("[sms-service] Twilio error:", res.status, text);
    return { ok: false, error: text || res.statusText };
  }
  return { ok: true };
}
