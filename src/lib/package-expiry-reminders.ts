import { getAdminDb, isAdminConfigured } from "@/lib/firebase-admin";
import { upfrontPackageExpiresOn } from "@/lib/client-account-closure";
import { isClosedClientStatus } from "@/lib/client-status";
import { sendEmail } from "@/lib/email-service";
import {
  emailButton,
  resolveClientEmailCoachName,
  wrapClientEmail,
} from "@/lib/client-email-layout";
import { resolveAppBaseUrl } from "@/lib/app-url";
import { formatDateDisplay } from "@/lib/format-date";
import { todayPerth } from "@/lib/perth-date";
import { resolveCoachNotifySmsNumber, sendSms } from "@/lib/sms-service";
import { CLIENT_ACCOUNT_CLOSED_CC_EMAIL, resolveCoachEmailContext } from "@/lib/client-cancelled-email";

/** Days before expiry that trigger a notice. 0 = the expiry day. */
const WINDOWS = [14, 3, 0] as const;

function daysUntil(today: string, expiry: string): number {
  const start = new Date(`${today}T00:00:00+08:00`).getTime();
  const end = new Date(`${expiry}T00:00:00+08:00`).getTime();
  return Math.round((end - start) / 86_400_000);
}

function noticeKey(expiryOn: string, days: number): string {
  return `${expiryOn.replace(/-/g, "")}_d${days}`;
}

function alreadySent(data: Record<string, unknown>, key: string): boolean {
  const sent = data.packageExpiryNoticesSent;
  return Boolean(sent && typeof sent === "object" && key in (sent as object));
}

function whenLabel(days: number, expiryDisplay: string): string {
  if (days === 0) return `today (${expiryDisplay})`;
  if (days === 1) return `tomorrow (${expiryDisplay})`;
  return `in ${days} days (${expiryDisplay})`;
}

export async function runPackageExpiryReminders(): Promise<{
  scanned: number;
  emailed: number;
  sms: number;
  skipped: number;
  errors: number;
}> {
  if (!isAdminConfigured()) {
    return { scanned: 0, emailed: 0, sms: 0, skipped: 0, errors: 0 };
  }

  const db = getAdminDb();
  const today = todayPerth();
  const snap = await db.collection("clients").where("packageMonths", ">=", 1).get();

  let emailed = 0;
  let sms = 0;
  let skipped = 0;
  let errors = 0;

  for (const doc of snap.docs) {
    const data = doc.data() as Record<string, unknown>;
    if (isClosedClientStatus(data.status as string | undefined)) {
      skipped += 1;
      continue;
    }
    const expiresOn = upfrontPackageExpiresOn(data);
    if (!expiresOn) {
      skipped += 1;
      continue;
    }
    const days = daysUntil(today, expiresOn);
    if (days < 0) {
      skipped += 1;
      continue;
    }
    const due = WINDOWS.filter(
      (window) => days <= window && !alreadySent(data, noticeKey(expiresOn, window))
    );
    if (due.length === 0) {
      skipped += 1;
      continue;
    }
    const window = Math.min(...due);
    const key = noticeKey(expiresOn, window);

    const firstName = typeof data.firstName === "string" ? data.firstName.trim() : "";
    const lastName = typeof data.lastName === "string" ? data.lastName.trim() : "";
    const clientName = [firstName, lastName].filter(Boolean).join(" ") || "A client";
    const expiryDisplay = formatDateDisplay(expiresOn);
    const timing = whenLabel(days, expiryDisplay);
    const clientEmail = typeof data.email === "string" ? data.email.trim() : "";
    const clientPhone = typeof data.phone === "string" ? data.phone.trim() : "";
    const coachId = typeof data.coachId === "string" ? data.coachId : "";
    const portal = `${resolveAppBaseUrl()}/client`;
    const settings = `${resolveAppBaseUrl()}/coach/clients/${doc.id}/settings`;

    let coachEmail = "";
    if (coachId) {
      const coachUser = await db.collection("users").doc(coachId).get();
      const email = coachUser.data()?.email;
      if (typeof email === "string") coachEmail = email.trim();
    }
    const infoEmail =
      process.env.CLIENT_ACCOUNT_CLOSED_CC_EMAIL?.trim() || CLIENT_ACCOUNT_CLOSED_CC_EMAIL;

    const coach = await resolveCoachEmailContext(db, coachId || undefined);
    const coachName = coach.coachName || resolveClientEmailCoachName();

    try {
      if (clientEmail) {
        const subject =
          days === 0
            ? `Your package ends today`
            : `Your package ends ${timing}`;
        const html = wrapClientEmail({
          preheader: `Your upfront package ends ${timing}`,
          coachName,
          bodyHtml: `
            <p style="margin:0 0 14px;">Hi ${escapeHtml(firstName || "there")},</p>
            <p style="margin:0 0 14px;">Your paid-in-full package with Vana Health ends <strong>${escapeHtml(timing)}</strong>.</p>
            <p style="margin:0 0 14px;">After that date, portal access stops unless the package is extended or a subscription is active. Reply to this email if you would like to continue.</p>
            <p style="margin:20px 0 8px;">${emailButton(portal, "Open CheckinHUB")}</p>
          `.trim(),
        });
        const emailResult = await sendEmail({
          to: clientEmail,
          cc: clientEmail.toLowerCase() === infoEmail.toLowerCase() ? undefined : infoEmail,
          subject,
          html,
          text: `Hi ${firstName || "there"},\n\nYour paid-in-full package ends ${timing}. After that date, portal access stops unless it is extended.\n\n${portal}\n\n${coachName}`,
          replyTo: coach.replyTo,
          disableClickTracking: true,
          fromName: coachName,
        });
        if (!emailResult.ok) throw new Error(emailResult.error || "client email failed");
        emailed += 1;
      }

      const coachSubject = `${clientName}'s package ends ${timing}`;
      const coachHtml = wrapClientEmail({
        preheader: coachSubject,
        coachName,
        bodyHtml: `
          <p style="margin:0 0 14px;">${escapeHtml(clientName)}'s upfront package ends <strong>${escapeHtml(timing)}</strong>.</p>
          <p style="margin:0 0 14px;">Extend the package or move them to a subscription before portal access stops.</p>
          <p style="margin:20px 0 8px;">${emailButton(settings, "Open client settings")}</p>
        `.trim(),
      });
      const staffRecipients = [infoEmail];
      if (coachEmail && coachEmail.toLowerCase() !== infoEmail.toLowerCase()) {
        staffRecipients.push(coachEmail);
      }
      const coachMail = await sendEmail({
        to: staffRecipients,
        subject: coachSubject,
        html: coachHtml,
        text: `${clientName}'s upfront package ends ${timing}.\n\n${settings}`,
        disableClickTracking: true,
      });
      if (!coachMail.ok) throw new Error(coachMail.error || "coach email failed");
      emailed += 1;

      const clientSms = `Vana Health: Hi ${firstName || "there"}, your package ends ${timing}. Reply if you'd like to continue.`;
      if (clientPhone) {
        const smsResult = await sendSms({ to: clientPhone, body: clientSms });
        if (smsResult.ok) sms += 1;
        else if (!smsResult.skipped) {
          console.error("[package-expiry] client SMS", doc.id, smsResult.error);
        }
      }
      const coachSmsTo = resolveCoachNotifySmsNumber();
      if (coachSmsTo) {
        const smsResult = await sendSms({
          to: coachSmsTo,
          body: `Vana: ${clientName}'s package ends ${timing}. ${settings}`,
        });
        if (smsResult.ok) sms += 1;
        else if (!smsResult.skipped) {
          console.error("[package-expiry] coach SMS", doc.id, smsResult.error);
        }
      }

      await doc.ref.update({
        [`packageExpiryNoticesSent.${key}`]: new Date().toISOString(),
        updatedAt: new Date(),
      });
    } catch (err) {
      console.error("[package-expiry]", doc.id, err);
      errors += 1;
    }
  }

  return { scanned: snap.size, emailed, sms, skipped, errors };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
