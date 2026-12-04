import type { DocumentData, Firestore, QueryDocumentSnapshot } from "firebase-admin/firestore";
import {
  HEALTH_ASSESSMENT_ASSIGNMENTS,
  HEALTH_ASSESSMENT_FORM_KEY,
  HEALTH_ASSESSMENT_RESPONSES,
  type HealthAssessmentAnswers,
  type HealthAssessmentAssignmentStatus,
  type HealthAssessmentResponseStatus,
  type HealthAssessmentStatusPayload,
} from "@/lib/health-assessment/types";
import { hasActiveUpfrontPackage } from "@/lib/client-account-closure";

function asIso(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value;
  if (value && typeof value === "object" && "toDate" in value) {
    try {
      return (value as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return null;
    }
  }
  return null;
}

export type LatestHealthAssessment = {
  assignment: HealthAssessmentStatusPayload["assignment"];
  response: HealthAssessmentStatusPayload["response"];
};

export async function getLatestHealthAssessmentForClient(
  db: Firestore,
  clientId: string
): Promise<LatestHealthAssessment> {
  let docs: QueryDocumentSnapshot[] = [];
  try {
    const snap = await db
      .collection(HEALTH_ASSESSMENT_ASSIGNMENTS)
      .where("clientId", "==", clientId)
      .where("formKey", "==", HEALTH_ASSESSMENT_FORM_KEY)
      .orderBy("sentAt", "desc")
      .limit(1)
      .get();
    docs = snap.docs;
  } catch {
    const all = await db
      .collection(HEALTH_ASSESSMENT_ASSIGNMENTS)
      .where("clientId", "==", clientId)
      .where("formKey", "==", HEALTH_ASSESSMENT_FORM_KEY)
      .limit(25)
      .get();
    docs = [...all.docs]
      .sort((a, b) => {
        const aSent = asIso(a.data().sentAt) || "";
        const bSent = asIso(b.data().sentAt) || "";
        return bSent.localeCompare(aSent);
      })
      .slice(0, 1);
  }

  if (!docs[0]) {
    return { assignment: null, response: null };
  }

  const doc = docs[0];
  const data = doc.data();
  const assignment = {
    id: doc.id,
    status: (data.status as HealthAssessmentAssignmentStatus) || "pending",
    sentAt: asIso(data.sentAt) || new Date().toISOString(),
    startedAt: asIso(data.startedAt),
    completedAt: asIso(data.completedAt),
    responseId: typeof data.responseId === "string" ? data.responseId : null,
  };

  let response: HealthAssessmentStatusPayload["response"] = null;
  if (assignment.responseId) {
    const rSnap = await db.collection(HEALTH_ASSESSMENT_RESPONSES).doc(assignment.responseId).get();
    if (rSnap.exists) {
      response = mapResponse(rSnap.id, rSnap.data()!);
    }
  } else {
    const draftSnap = await db
      .collection(HEALTH_ASSESSMENT_RESPONSES)
      .where("assignmentId", "==", doc.id)
      .limit(1)
      .get();
    if (!draftSnap.empty) {
      const rSnap = draftSnap.docs[0]!;
      response = mapResponse(rSnap.id, rSnap.data());
    }
  }

  return { assignment, response };
}

function mapResponse(
  id: string,
  r: DocumentData
): NonNullable<HealthAssessmentStatusPayload["response"]> {
  return {
    id,
    status: (r.status as HealthAssessmentResponseStatus) || "draft",
    answers: (r.answers as HealthAssessmentAnswers) || {},
    sectionProgress: typeof r.sectionProgress === "string" ? r.sectionProgress : null,
    updatedAt: asIso(r.updatedAt) || new Date().toISOString(),
    submittedAt: asIso(r.submittedAt),
  };
}

export function packageEligibleFromClientData(data: Record<string, unknown>): boolean {
  return hasActiveUpfrontPackage(data);
}

/** Open = pending or started (not completed). */
export async function getOpenHealthAssessmentForClient(
  db: Firestore,
  clientId: string
): Promise<LatestHealthAssessment> {
  const latest = await getLatestHealthAssessmentForClient(db, clientId);
  if (!latest.assignment || latest.assignment.status === "completed") {
    return { assignment: null, response: null };
  }
  return latest;
}
