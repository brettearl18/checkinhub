import type { DocumentReference, Firestore } from "firebase-admin/firestore";
import { FieldValue } from "firebase-admin/firestore";
import { thisMondayPerth } from "@/lib/perth-date";
import { openPhaseOnResume, type ClientPhase } from "@/lib/client-phases";

export const INCOMPLETE_ASSIGNMENT_STATUSES = [
  "pending",
  "overdue",
  "started",
  "active",
] as const;

export type IncompleteAssignmentStatus = (typeof INCOMPLETE_ASSIGNMENT_STATUSES)[number];

export const SKIP_REASON_ACCOUNT_PAUSED = "account_paused";
export const SKIP_REASON_RETURN_FROM_BREAK = "return_from_break";
export const SKIP_REASON_CLEARED_BY_COACH = "cleared_by_coach";

export type SkipReason =
  | typeof SKIP_REASON_ACCOUNT_PAUSED
  | typeof SKIP_REASON_RETURN_FROM_BREAK
  | typeof SKIP_REASON_CLEARED_BY_COACH;

const INCOMPLETE_SET = new Set<string>(INCOMPLETE_ASSIGNMENT_STATUSES);

export function isIncompleteAssignmentStatus(status: string | undefined | null): boolean {
  return INCOMPLETE_SET.has(String(status ?? ""));
}

/** Mondays from start (inclusive) for `count` weeks. */
export function getWeekStarts(startMonday: string, count: number): string[] {
  const out: string[] = [];
  const d = new Date(startMonday + "T12:00:00Z");
  for (let i = 0; i < count; i++) {
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, "0");
    const day = String(d.getUTCDate()).padStart(2, "0");
    out.push(`${y}-${m}-${day}`);
    d.setUTCDate(d.getUTCDate() + 7);
  }
  return out;
}

export function nextMondayOnOrAfter(yyyyMmDd: string): string {
  const d = new Date(yyyyMmDd + "T12:00:00Z");
  const day = d.getUTCDay(); // 0 Sun … 1 Mon
  const add = day === 1 ? 0 : day === 0 ? 1 : 8 - day;
  d.setUTCDate(d.getUTCDate() + add);
  return d.toISOString().slice(0, 10);
}

export async function resolveAssignmentClientIds(
  db: Firestore,
  clientId: string,
  clientData?: { authUid?: string; email?: string }
): Promise<string[]> {
  const ids = [clientId];
  let authUid = clientData?.authUid;
  let email = clientData?.email;

  if (!clientData) {
    const snap = await db.collection("clients").doc(clientId).get();
    if (snap.exists) {
      const data = snap.data() as { authUid?: string; email?: string };
      authUid = data.authUid;
      email = data.email;
    }
  }

  if (authUid && authUid !== clientId && !ids.includes(authUid)) {
    ids.push(authUid);
  }
  if ((!authUid || authUid === clientId) && email) {
    const usersSnap = await db.collection("users").where("email", "==", email).limit(1).get();
    if (!usersSnap.empty) {
      const uid = usersSnap.docs[0].id;
      if (uid && !ids.includes(uid)) ids.push(uid);
    }
  }
  return ids;
}

function weekKeyFromAssignment(data: Record<string, unknown>): string | null {
  const rws = data.reflectionWeekStart;
  if (typeof rws === "string" && /^\d{4}-\d{2}-\d{2}$/.test(rws.slice(0, 10))) {
    return rws.slice(0, 10);
  }
  return null;
}

export interface VoidIncompleteOptions {
  clientId: string;
  clientData?: { authUid?: string; email?: string };
  reason: SkipReason;
  /** Inclusive lower bound on reflectionWeekStart */
  fromWeek?: string | null;
  /** Inclusive upper bound on reflectionWeekStart */
  toWeek?: string | null;
  /** Strict: only weeks strictly before this Monday */
  beforeWeek?: string | null;
  formId?: string | null;
}

/**
 * Mark incomplete assignments as skipped (keeps history). Prefer this over delete.
 */
export async function voidIncompleteAssignments(
  db: Firestore,
  options: VoidIncompleteOptions
): Promise<{ voided: number }> {
  const idsToQuery = await resolveAssignmentClientIds(db, options.clientId, options.clientData);
  const toUpdate: { ref: DocumentReference; status: string }[] = [];
  const seen = new Set<string>();

  for (const id of idsToQuery) {
    const snap = await db.collection("check_in_assignments").where("clientId", "==", id).get();
    for (const d of snap.docs) {
      if (seen.has(d.id)) continue;
      seen.add(d.id);
      const data = d.data() as Record<string, unknown>;
      const status = String(data.status ?? "");
      if (!isIncompleteAssignmentStatus(status)) continue;
      if (options.formId && data.formId !== options.formId) continue;

      const week = weekKeyFromAssignment(data);
      if (options.beforeWeek) {
        if (!week || week >= options.beforeWeek) continue;
      } else if (options.fromWeek || options.toWeek) {
        if (!week) continue;
        if (options.fromWeek && week < options.fromWeek) continue;
        if (options.toWeek && week > options.toWeek) continue;
      }

      toUpdate.push({ ref: d.ref, status });
    }
  }

  const now = new Date();
  let voided = 0;
  for (let i = 0; i < toUpdate.length; i += 450) {
    const chunk = toUpdate.slice(i, i + 450);
    const batch = db.batch();
    for (const item of chunk) {
      batch.update(item.ref, {
        status: "skipped",
        statusBeforeSkipped: item.status,
        skippedAt: now,
        skipReason: options.reason,
        draftResponses: FieldValue.delete(),
        draftUpdatedAt: FieldValue.delete(),
        updatedAt: now,
      });
    }
    await batch.commit();
    voided += chunk.length;
  }

  return { voided };
}

/**
 * Hard-delete skipped (Missed) assignments in an optional week range.
 * Use for ghost future weeks that were never real completions.
 */
export async function purgeSkippedAssignments(
  db: Firestore,
  options: {
    clientId: string;
    clientData?: { authUid?: string; email?: string };
    fromWeek?: string | null;
    toWeek?: string | null;
    formId?: string | null;
    /** If true, only weeks on/after this Monday (e.g. this week) */
    fromWeekInclusive?: string | null;
  }
): Promise<{ deleted: number }> {
  const idsToQuery = await resolveAssignmentClientIds(db, options.clientId, options.clientData);
  const toDelete: DocumentReference[] = [];
  const seen = new Set<string>();

  for (const id of idsToQuery) {
    const snap = await db.collection("check_in_assignments").where("clientId", "==", id).get();
    for (const d of snap.docs) {
      if (seen.has(d.id)) continue;
      seen.add(d.id);
      const data = d.data() as Record<string, unknown>;
      if (String(data.status ?? "") !== "skipped") continue;
      if (options.formId && data.formId !== options.formId) continue;

      const week = weekKeyFromAssignment(data);
      if (!week) continue;
      if (options.fromWeekInclusive && week < options.fromWeekInclusive) continue;
      if (options.fromWeek && week < options.fromWeek) continue;
      if (options.toWeek && week > options.toWeek) continue;

      toDelete.push(d.ref);
    }
  }

  let deleted = 0;
  for (let i = 0; i < toDelete.length; i += 450) {
    const chunk = toDelete.slice(i, i + 450);
    const batch = db.batch();
    chunk.forEach((ref) => batch.delete(ref));
    await batch.commit();
    deleted += chunk.length;
  }

  return { deleted };
}

/** Pause check-ins when account cancels or Stripe ends — void all incomplete weeks. */
export async function pauseClientCheckIns(
  db: Firestore,
  clientId: string,
  clientData?: { authUid?: string; email?: string }
): Promise<{ voided: number }> {
  const result = await voidIncompleteAssignments(db, {
    clientId,
    clientData,
    reason: SKIP_REASON_ACCOUNT_PAUSED,
  });

  await db
    .collection("clients")
    .doc(clientId)
    .update({
      checkInsPausedAt: new Date(),
      checkInResumeNeeded: true,
      updatedAt: new Date(),
    });

  return result;
}

export interface ResumeClientCheckInsInput {
  db: Firestore;
  clientId: string;
  coachId: string;
  resumeWeek: string;
  weeks: number;
  formId: string;
  voidBeforeResume?: boolean;
  clientData?: { authUid?: string; email?: string };
}

export interface ResumeClientCheckInsResult {
  voided: number;
  created: number;
  skippedExisting: number;
  resumeWeek: string;
  weeks: number;
  phase: ClientPhase | null;
}

export async function resumeClientCheckIns(
  input: ResumeClientCheckInsInput
): Promise<ResumeClientCheckInsResult> {
  const {
    db,
    clientId,
    coachId,
    resumeWeek,
    weeks,
    formId,
    voidBeforeResume = true,
    clientData,
  } = input;

  if (!/^\d{4}-\d{2}-\d{2}$/.test(resumeWeek)) {
    throw new Error("resumeWeek must be YYYY-MM-DD");
  }
  if (weeks < 1 || weeks > 52) {
    throw new Error("weeks must be between 1 and 52");
  }

  const formSnap = await db.collection("forms").doc(formId).get();
  if (!formSnap.exists) {
    throw new Error("Form not found");
  }
  const formTitle = (formSnap.data()?.title as string) ?? "Check-in";

  let voided = 0;
  if (voidBeforeResume) {
    const voidResult = await voidIncompleteAssignments(db, {
      clientId,
      clientData,
      reason: SKIP_REASON_RETURN_FROM_BREAK,
      beforeWeek: resumeWeek,
    });
    voided = voidResult.voided;
  }

  const weekStarts = getWeekStarts(resumeWeek, weeks);
  const existingSnap = await db
    .collection("check_in_assignments")
    .where("clientId", "==", clientId)
    .where("formId", "==", formId)
    .get();
  const existingWeeks = new Set(
    existingSnap.docs
      .map((d) => (d.data() as { reflectionWeekStart?: string }).reflectionWeekStart)
      .filter((w): w is string => typeof w === "string" && w.length > 0)
  );

  // Also treat authUid-owned weeks as existing to avoid duplicates
  const altIds = await resolveAssignmentClientIds(db, clientId, clientData);
  for (const altId of altIds) {
    if (altId === clientId) continue;
    const altSnap = await db
      .collection("check_in_assignments")
      .where("clientId", "==", altId)
      .where("formId", "==", formId)
      .get();
    for (const d of altSnap.docs) {
      const w = (d.data() as { reflectionWeekStart?: string }).reflectionWeekStart;
      if (w) existingWeeks.add(w);
    }
  }

  // Archive prior engagement as Phase N and open the next phase from resumeWeek.
  let phase: ClientPhase | null = null;
  try {
    const phaseResult = await openPhaseOnResume(db, { clientId, coachId, resumeWeek });
    phase = phaseResult.newPhase;
  } catch (err) {
    console.error("[resumeClientCheckIns] openPhaseOnResume failed:", err);
  }

  const toCreate = weekStarts.filter((w) => !existingWeeks.has(w));
  const now = new Date();
  let created = 0;
  for (let i = 0; i < toCreate.length; i += 450) {
    const chunk = toCreate.slice(i, i + 450);
    const batch = db.batch();
    for (const week of chunk) {
      const dueDate = new Date(week + "T12:00:00Z");
      dueDate.setUTCDate(dueDate.getUTCDate() + 4);
      const ref = db.collection("check_in_assignments").doc();
      batch.set(ref, {
        formId,
        formTitle,
        clientId,
        coachId,
        assignedAt: now,
        dueDate,
        reflectionWeekStart: week,
        status: "pending",
        responseId: null,
        phaseId: phase?.id ?? null,
        phaseNumber: phase?.phaseNumber ?? null,
        createdAt: now,
        updatedAt: now,
      });
      created++;
    }
    await batch.commit();
  }

  await db
    .collection("clients")
    .doc(clientId)
    .update({
      checkInResumeNeeded: false,
      checkInsPausedAt: FieldValue.delete(),
      checkInsResumedAt: now,
      checkInsResumeWeek: resumeWeek,
      updatedAt: now,
    });

  return {
    voided,
    created,
    skippedExisting: weeks - created,
    resumeWeek,
    weeks,
    phase,
  };
}

export function defaultResumeWeek(): string {
  return nextMondayOnOrAfter(thisMondayPerth());
}
