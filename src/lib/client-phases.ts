import type { Firestore } from "firebase-admin/firestore";
import { FieldValue } from "firebase-admin/firestore";
import { toPerthDateString } from "@/lib/perth-date";

export const CLIENT_PHASES_COLLECTION = "client_phases";

export type ClientPhaseReason = "initial" | "return_from_break" | "manual";

export interface ClientPhase {
  id: string;
  clientId: string;
  coachId: string;
  phaseNumber: number;
  label: string;
  /** Inclusive YYYY-MM-DD (Perth calendar / week Mondays). */
  startedOn: string;
  /** Inclusive end Monday; null = current open phase. */
  endedOn: string | null;
  reason: ClientPhaseReason;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export type PhaseFilterId = "all" | "current" | string;

function isYyyyMmDd(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s);
}

export function mondayBefore(mondayYyyyMmDd: string): string {
  const d = new Date(mondayYyyyMmDd + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() - 7);
  return d.toISOString().slice(0, 10);
}

export function phaseLabel(phaseNumber: number): string {
  return `Phase ${phaseNumber}`;
}

export function isDateInPhase(
  dateStr: string | null | undefined,
  phase: Pick<ClientPhase, "startedOn" | "endedOn">
): boolean {
  if (!dateStr) return false;
  const d = dateStr.slice(0, 10);
  if (!isYyyyMmDd(d)) return false;
  if (d < phase.startedOn) return false;
  if (phase.endedOn && d > phase.endedOn) return false;
  return true;
}

/** Week Monday belongs to phase (inclusive bounds). */
export function isWeekInPhase(
  weekStart: string | null | undefined,
  phase: Pick<ClientPhase, "startedOn" | "endedOn">
): boolean {
  return isDateInPhase(weekStart, phase);
}

function toIso(v: unknown): string | null {
  if (!v) return null;
  if (typeof v === "string") return v;
  const t = v as { toDate?: () => Date };
  if (typeof t.toDate === "function") {
    try {
      return t.toDate().toISOString();
    } catch {
      return null;
    }
  }
  try {
    const d = new Date(String(v));
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  } catch {
    return null;
  }
}

function mapPhaseDoc(id: string, data: Record<string, unknown>): ClientPhase {
  return {
    id,
    clientId: String(data.clientId ?? ""),
    coachId: String(data.coachId ?? ""),
    phaseNumber: typeof data.phaseNumber === "number" ? data.phaseNumber : 1,
    label: typeof data.label === "string" ? data.label : phaseLabel(1),
    startedOn: String(data.startedOn ?? "").slice(0, 10),
    endedOn:
      typeof data.endedOn === "string" && isYyyyMmDd(data.endedOn.slice(0, 10))
        ? data.endedOn.slice(0, 10)
        : null,
    reason: (data.reason as ClientPhaseReason) || "initial",
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
  };
}

export async function listClientPhases(
  db: Firestore,
  clientId: string
): Promise<ClientPhase[]> {
  const snap = await db
    .collection(CLIENT_PHASES_COLLECTION)
    .where("clientId", "==", clientId)
    .get();
  const phases = snap.docs.map((d) => mapPhaseDoc(d.id, d.data() as Record<string, unknown>));
  phases.sort((a, b) => a.phaseNumber - b.phaseNumber || a.startedOn.localeCompare(b.startedOn));
  return phases;
}

export function resolvePhaseFilter(
  phases: ClientPhase[],
  phaseId: PhaseFilterId | null | undefined
): { mode: "all" | "phase"; phase: ClientPhase | null } {
  if (!phases.length || !phaseId || phaseId === "all") {
    return { mode: "all", phase: null };
  }
  if (phaseId === "current") {
    const open = [...phases].reverse().find((p) => p.endedOn == null) ?? phases[phases.length - 1];
    return open ? { mode: "phase", phase: open } : { mode: "all", phase: null };
  }
  const found = phases.find((p) => p.id === phaseId);
  return found ? { mode: "phase", phase: found } : { mode: "all", phase: null };
}

async function findEarliestActivityOn(
  db: Firestore,
  clientId: string
): Promise<string | null> {
  const candidates: string[] = [];

  const [respSnap, measSnap, clientSnap] = await Promise.all([
    db
      .collection("formResponses")
      .where("clientId", "==", clientId)
      .orderBy("submittedAt", "asc")
      .limit(1)
      .get(),
    db
      .collection("client_measurements")
      .where("clientId", "==", clientId)
      .orderBy("date", "asc")
      .limit(1)
      .get(),
    db.collection("clients").doc(clientId).get(),
  ]);

  if (!respSnap.empty) {
    const iso = toIso(respSnap.docs[0].data().submittedAt);
    if (iso) candidates.push(toPerthDateString(new Date(iso)));
  }
  if (!measSnap.empty) {
    const iso = toIso(measSnap.docs[0].data().date);
    if (iso) candidates.push(iso.slice(0, 10));
  }
  if (clientSnap.exists) {
    const data = clientSnap.data() as { createdAt?: unknown; programStartDate?: string };
    const created = toIso(data.createdAt);
    if (created) candidates.push(toPerthDateString(new Date(created)));
    if (typeof data.programStartDate === "string" && isYyyyMmDd(data.programStartDate.slice(0, 10))) {
      candidates.push(data.programStartDate.slice(0, 10));
    }
  }

  if (!candidates.length) return null;
  candidates.sort();
  return candidates[0];
}

export interface OpenPhaseOnResumeResult {
  closedPhaseId: string | null;
  newPhase: ClientPhase;
  phases: ClientPhase[];
}

/**
 * Archive the open engagement as Phase N and open Phase N+1 from resumeWeek.
 * Used by Resume check-ins after a break.
 */
export async function openPhaseOnResume(
  db: Firestore,
  input: { clientId: string; coachId: string; resumeWeek: string }
): Promise<OpenPhaseOnResumeResult> {
  const { clientId, coachId, resumeWeek } = input;
  if (!isYyyyMmDd(resumeWeek)) {
    throw new Error("resumeWeek must be YYYY-MM-DD");
  }

  const existing = await listClientPhases(db, clientId);
  const now = new Date();
  const archiveEnd = mondayBefore(resumeWeek);
  let closedPhaseId: string | null = null;
  let nextNumber = 1;

  if (existing.length === 0) {
    const earliest = (await findEarliestActivityOn(db, clientId)) ?? archiveEnd;
    const phase1Start = earliest <= archiveEnd ? earliest : resumeWeek;

    if (phase1Start < resumeWeek) {
      const ref = db.collection(CLIENT_PHASES_COLLECTION).doc();
      await ref.set({
        clientId,
        coachId,
        phaseNumber: 1,
        label: phaseLabel(1),
        startedOn: phase1Start,
        endedOn: archiveEnd >= phase1Start ? archiveEnd : phase1Start,
        reason: "initial",
        createdAt: now,
        updatedAt: now,
      });
      closedPhaseId = ref.id;
      nextNumber = 2;
    }
  } else {
    nextNumber = Math.max(...existing.map((p) => p.phaseNumber)) + 1;
    const open = existing.filter((p) => p.endedOn == null);
    for (const phase of open) {
      const endedOn =
        archiveEnd >= phase.startedOn ? archiveEnd : phase.startedOn;
      await db.collection(CLIENT_PHASES_COLLECTION).doc(phase.id).update({
        endedOn,
        updatedAt: now,
      });
      closedPhaseId = phase.id;
    }
  }

  const newRef = db.collection(CLIENT_PHASES_COLLECTION).doc();
  const newPhaseData = {
    clientId,
    coachId,
    phaseNumber: nextNumber,
    label: phaseLabel(nextNumber),
    startedOn: resumeWeek,
    endedOn: null as string | null,
    reason: "return_from_break" as ClientPhaseReason,
    createdAt: now,
    updatedAt: now,
  };
  await newRef.set(newPhaseData);

  await db.collection("clients").doc(clientId).update({
    currentPhaseId: newRef.id,
    currentPhaseNumber: nextNumber,
    updatedAt: now,
  });

  const phases = await listClientPhases(db, clientId);
  const newPhase = phases.find((p) => p.id === newRef.id) ?? {
    id: newRef.id,
    ...newPhaseData,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };

  return { closedPhaseId, newPhase, phases };
}

/** Clear phase pointer fields on the client when needed. */
export async function clearClientPhasePointers(db: Firestore, clientId: string): Promise<void> {
  await db.collection("clients").doc(clientId).update({
    currentPhaseId: FieldValue.delete(),
    currentPhaseNumber: FieldValue.delete(),
    updatedAt: new Date(),
  });
}
