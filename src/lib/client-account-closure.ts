import type { Firestore, Timestamp } from "firebase-admin/firestore";
import { FieldValue } from "firebase-admin/firestore";
import { isClosedClientStatus, normalizeClientStatusForStorage } from "@/lib/client-status";
import {
  sendClientAccountClosedEmail,
  sendClientAccountReactivatedEmail,
  sendClientDataDeletionWarningEmail,
  resolveCoachEmailContext,
} from "@/lib/client-cancelled-email";
import { buildDataDeletionLink, ensureDataDeletionToken } from "@/lib/client-data-deletion-token";
import { resolveAppBaseUrl } from "@/lib/app-url";
import { formatDateDisplay } from "@/lib/format-date";
import { pauseClientCheckIns } from "@/lib/check-in-pause-resume";

export const CLIENT_DATA_RETENTION_MONTHS = 12;
/** Send deletion warning this many months after cancellation (30 days before 12-month retention ends). */
export const CLIENT_DELETION_WARNING_MONTHS_AFTER_CANCEL = 11;
/** Wait this long after Stripe cancellation before closing account and sending the email. */
export const STRIPE_CANCELLATION_GRACE_DAYS = 3;

export function addCalendarMonths(date: Date, months: number): Date {
  const d = new Date(date.getTime());
  const day = d.getDate();
  d.setMonth(d.getMonth() + months);
  if (d.getDate() !== day) d.setDate(0);
  return d;
}

export function parseClientTimestamp(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return value;
  if (typeof value === "object" && value !== null && "toDate" in value) {
    const d = (value as Timestamp).toDate();
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof value === "string") {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

export function dataRetentionUntilFrom(cancelledAt: Date): string {
  return addCalendarMonths(cancelledAt, CLIENT_DATA_RETENTION_MONTHS)
    .toLocaleDateString("en-CA", { timeZone: "Australia/Perth" });
}

/** Resolve retention end date for a closed client record. */
export function resolveDataRetentionUntil(data: Record<string, unknown>): string | null {
  const stored = typeof data.dataRetentionUntil === "string" ? data.dataRetentionUntil : null;
  if (stored && /^\d{4}-\d{2}-\d{2}$/.test(stored)) return stored;
  const cancelledAt =
    parseClientTimestamp(data.cancelledAt) ?? parseClientTimestamp(data.updatedAt);
  if (!cancelledAt) return null;
  return dataRetentionUntilFrom(cancelledAt);
}

export function formatRetentionUntilDisplay(retentionUntil: string): string {
  return formatDateDisplay(retentionUntil);
}

/**
 * Mark client cancelled, set 12-month retention window, send account-closed email once.
 */
export async function closeClientAccount(
  db: Firestore,
  clientId: string,
  options?: { sendEmail?: boolean }
): Promise<{ ok: boolean; alreadyClosed: boolean; emailSent: boolean }> {
  const ref = db.collection("clients").doc(clientId);
  const snap = await ref.get();
  if (!snap.exists) {
    return { ok: false, alreadyClosed: false, emailSent: false };
  }

  const data = snap.data()!;
  const alreadyClosed = isClosedClientStatus(data.status as string | undefined);
  const now = new Date();
  const existingCancelledAt = parseClientTimestamp(data.cancelledAt);
  const cancelledAt = existingCancelledAt ?? now;

  const patch: Record<string, unknown> = {
    status: normalizeClientStatusForStorage("cancelled"),
    updatedAt: now,
  };
  if (!existingCancelledAt) {
    patch.cancelledAt = now;
  }
  if (!data.dataRetentionUntil) {
    patch.dataRetentionUntil = dataRetentionUntilFrom(cancelledAt);
  }
  const retentionUntil =
    typeof patch.dataRetentionUntil === "string"
      ? patch.dataRetentionUntil
      : typeof data.dataRetentionUntil === "string"
        ? data.dataRetentionUntil
        : dataRetentionUntilFrom(cancelledAt);
  const retentionUntilDisplay = formatRetentionUntilDisplay(retentionUntil);

  let emailSent = false;
  const shouldSendEmail = options?.sendEmail !== false && !data.accountClosedEmailSentAt;
  const email = typeof data.email === "string" ? data.email.trim() : "";
  const firstName = typeof data.firstName === "string" ? data.firstName : "";

  if (shouldSendEmail && email) {
    const tokenInfo = await ensureDataDeletionToken(db, clientId);
    const deletionLink = tokenInfo
      ? buildDataDeletionLink(resolveAppBaseUrl(), tokenInfo.token, tokenInfo.email)
      : undefined;
    const coachId = typeof data.coachId === "string" ? data.coachId : "";
    const coach = await resolveCoachEmailContext(db, coachId);
    const result = await sendClientAccountClosedEmail(
      email,
      firstName,
      retentionUntilDisplay,
      deletionLink,
      coach
    );
    if (result.ok) {
      patch.accountClosedEmailSentAt = now;
      emailSent = true;
    } else {
      console.error("[closeClientAccount] account closed email failed:", result.error);
    }
  }

  await ref.update(patch);

  // Always void incomplete weeks (idempotent). Status may already be cancelled
  // when the coach profile save runs closeClientAccount after writing status.
  try {
    await pauseClientCheckIns(db, clientId, {
      authUid: typeof data.authUid === "string" ? data.authUid : undefined,
      email: typeof data.email === "string" ? data.email : undefined,
    });
  } catch (err) {
    console.error("[closeClientAccount] pause check-ins failed:", err);
  }

  return { ok: true, alreadyClosed, emailSent };
}

const REACTIVATION_EMAIL_DEDUP_MS = 10 * 60 * 1000;

function closureFieldsToClear(): Record<string, unknown> {
  return {
    cancelledAt: FieldValue.delete(),
    dataRetentionUntil: FieldValue.delete(),
    accountClosedEmailSentAt: FieldValue.delete(),
    dataDeletionWarningEmailSentAt: FieldValue.delete(),
    dataDeletionToken: FieldValue.delete(),
    dataDeletionTokenExpiry: FieldValue.delete(),
    stripeCancellationPendingAt: FieldValue.delete(),
  };
}

/**
 * Restore a client after coach reactivation or Stripe resubscription.
 * Clears closure / retention fields and sends a welcome-back email once.
 */
export async function reactivateClientAccount(
  db: Firestore,
  clientId: string,
  options?: { sendEmail?: boolean; stripeRestore?: boolean; coachReactivation?: boolean }
): Promise<{ ok: boolean; emailSent: boolean }> {
  const ref = db.collection("clients").doc(clientId);
  const snap = await ref.get();
  if (!snap.exists) {
    return { ok: false, emailSent: false };
  }

  const data = snap.data()!;
  const wasClosed = isClosedClientStatus(data.status as string | undefined);
  const hadPendingStripe = Boolean(parseClientTimestamp(data.stripeCancellationPendingAt));
  const fullClosureRestore = options?.coachReactivation || wasClosed;

  if (options?.stripeRestore) {
    if (wasClosed) return { ok: true, emailSent: false };
    if (!hadPendingStripe) return { ok: true, emailSent: false };
  } else if (options?.coachReactivation) {
    // Coach may have already set status to active.
  } else if (!wasClosed) {
    return { ok: true, emailSent: false };
  }

  const recentReactivation = parseClientTimestamp(data.accountReactivatedEmailSentAt);
  if (
    recentReactivation &&
    Date.now() - recentReactivation.getTime() < REACTIVATION_EMAIL_DEDUP_MS
  ) {
    const patch: Record<string, unknown> = {
      updatedAt: new Date(),
      stripeCancellationPendingAt: FieldValue.delete(),
    };
    if (fullClosureRestore) {
      patch.status = normalizeClientStatusForStorage("active");
      Object.assign(patch, closureFieldsToClear());
    }
    await ref.update(patch);
    return { ok: true, emailSent: false };
  }

  const now = new Date();
  const patch: Record<string, unknown> = {
    updatedAt: now,
    stripeCancellationPendingAt: FieldValue.delete(),
  };
  if (fullClosureRestore) {
    patch.status = normalizeClientStatusForStorage("active");
    Object.assign(patch, closureFieldsToClear());
    // Coach should run Resume check-ins after a break.
    patch.checkInResumeNeeded = true;
  }

  let emailSent = false;
  const shouldSendEmail = options?.sendEmail !== false;
  const email = typeof data.email === "string" ? data.email.trim() : "";
  const firstName = typeof data.firstName === "string" ? data.firstName : "";
  const coachId = typeof data.coachId === "string" ? data.coachId : "";

  if (shouldSendEmail && email) {
    const coach = await resolveCoachEmailContext(db, coachId);
    const loginUrl = `${resolveAppBaseUrl().replace(/\/$/, "")}/sign-in`;
    const result = await sendClientAccountReactivatedEmail(email, firstName, loginUrl, coach);
    if (result.ok) {
      patch.accountReactivatedEmailSentAt = now;
      emailSent = true;
    } else {
      console.error("[reactivateClientAccount] reactivation email failed:", result.error);
    }
  }

  await ref.update(patch);
  return { ok: true, emailSent };
}

/**
 * Stripe cancellation: start a grace period before account closure + email.
 * Cleared automatically if the client gets an active subscription again.
 */
export async function scheduleStripeCancellationClosure(
  db: Firestore,
  clientId: string
): Promise<void> {
  const ref = db.collection("clients").doc(clientId);
  const snap = await ref.get();
  if (!snap.exists) return;

  const data = snap.data()!;
  if (isClosedClientStatus(data.status as string | undefined)) return;
  if (data.stripeCancellationPendingAt) return;

  await ref.update({
    stripeCancellationPendingAt: new Date(),
    updatedAt: new Date(),
  });
  // Incomplete check-ins are voided on closeClientAccount (after grace), not here —
  // so a resubscribe within the grace window keeps their week queue intact.
}

/** Client resubscribed — cancel the pending Stripe closure. */
export async function clearStripeCancellationPending(db: Firestore, clientId: string): Promise<void> {
  const ref = db.collection("clients").doc(clientId);
  const snap = await ref.get();
  if (!snap.exists || !snap.data()?.stripeCancellationPendingAt) return;

  await ref.update({
    stripeCancellationPendingAt: FieldValue.delete(),
    updatedAt: new Date(),
  });
}

export async function scheduleStripeCancellationByCustomerId(
  db: Firestore,
  stripeCustomerId: string
): Promise<void> {
  const snap = await db
    .collection("clients")
    .where("stripeCustomerId", "==", stripeCustomerId)
    .limit(1)
    .get();
  if (snap.empty) return;
  await scheduleStripeCancellationClosure(db, snap.docs[0].id);
}

export async function getClientIdByStripeCustomerId(
  db: Firestore,
  stripeCustomerId: string
): Promise<string | null> {
  const snap = await db
    .collection("clients")
    .where("stripeCustomerId", "==", stripeCustomerId)
    .limit(1)
    .get();
  return snap.empty ? null : snap.docs[0].id;
}

/**
 * True when an upfront package is still in force (paid in full / package months not expired).
 * Used so cancelled Stripe subscriptions do not lock out package clients.
 */
/** Calendar expiry (YYYY-MM-DD, Australia/Perth) for an upfront package, or null. */
export function upfrontPackageExpiresOn(data: Record<string, unknown>): string | null {
  const paidAt = parseClientTimestamp(data.packagePaidAt);
  const months = typeof data.packageMonths === "number" ? data.packageMonths : null;
  if (!paidAt || months == null || months < 1) return null;
  const freeWeeks = typeof data.packageFreeWeeks === "number" ? data.packageFreeWeeks : 0;
  const expires = new Date(paidAt.getTime());
  expires.setMonth(expires.getMonth() + months);
  expires.setDate(expires.getDate() + freeWeeks * 7);
  return expires.toLocaleDateString("en-CA", { timeZone: "Australia/Perth" });
}

export function hasActiveUpfrontPackage(data: Record<string, unknown>): boolean {
  const expiresOn = upfrontPackageExpiresOn(data);
  if (!expiresOn) return false;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Australia/Perth" });
  return expiresOn >= today;
}

/** Stripe billing ended but account not yet closed (3-day email grace). */
export function isStripePortalAccessSuspended(data: Record<string, unknown>): boolean {
  if (isClosedClientStatus(data.status as string | undefined)) return false;
  // Paid-in-full / package clients keep portal access even if a prior Stripe sub was cancelled.
  if (hasActiveUpfrontPackage(data)) return false;
  if (parseClientTimestamp(data.stripeCancellationPendingAt)) return true;
  return (data.stripeSubscriptionStatus as string | undefined) === "cancelled";
}

export function isPortalAccessLimited(data: Record<string, unknown>): boolean {
  return (
    isClosedClientStatus(data.status as string | undefined) ||
    isStripePortalAccessSuspended(data)
  );
}
