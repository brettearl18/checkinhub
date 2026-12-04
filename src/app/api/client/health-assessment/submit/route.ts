import { NextResponse } from "next/server";
import { requireClient } from "@/lib/api-auth";
import { getAdminDb, isAdminConfigured } from "@/lib/firebase-admin";
import { getOpenHealthAssessmentForClient } from "@/lib/health-assessment/server";
import {
  HEALTH_ASSESSMENT_ASSIGNMENTS,
  HEALTH_ASSESSMENT_FORM_KEY,
  HEALTH_ASSESSMENT_RESPONSES,
  type HealthAssessmentAnswers,
} from "@/lib/health-assessment/types";
import { notifyCoachHealthAssessmentSubmitted } from "@/lib/health-assessment/notify-coach";

/**
 * POST /api/client/health-assessment/submit
 * Finalise the open assessment and notify the coach.
 */
export async function POST(request: Request) {
  const authResult = await requireClient(request);
  if ("error" in authResult) return authResult.error;
  const clientId = authResult.identity.clientId!;
  const authUid = authResult.identity.uid;

  if (!isAdminConfigured()) {
    return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  }

  let body: {
    answers?: HealthAssessmentAnswers;
    sectionProgress?: string | null;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const db = getAdminDb();
  const open = await getOpenHealthAssessmentForClient(db, clientId);
  if (!open.assignment) {
    return NextResponse.json({ error: "No open health assessment to submit" }, { status: 404 });
  }

  const clientSnap = await db.collection("clients").doc(clientId).get();
  const clientData = (clientSnap.data() || {}) as Record<string, unknown>;
  const coachId = typeof clientData.coachId === "string" ? clientData.coachId : "";

  const now = new Date().toISOString();
  const answers =
    body.answers && typeof body.answers === "object"
      ? body.answers
      : open.response?.answers || {};

  let responseId = open.response?.id ?? null;
  if (!responseId) {
    const ref = await db.collection(HEALTH_ASSESSMENT_RESPONSES).add({
      assignmentId: open.assignment.id,
      clientId,
      coachId,
      formKey: HEALTH_ASSESSMENT_FORM_KEY,
      status: "submitted",
      answers,
      sectionProgress: typeof body.sectionProgress === "string" ? body.sectionProgress : null,
      updatedAt: now,
      submittedAt: now,
      authUid: authUid || null,
    });
    responseId = ref.id;
  } else {
    await db.collection(HEALTH_ASSESSMENT_RESPONSES).doc(responseId).update({
      answers,
      sectionProgress: typeof body.sectionProgress === "string" ? body.sectionProgress : null,
      status: "submitted",
      updatedAt: now,
      submittedAt: now,
      authUid: authUid || null,
    });
  }

  await db.collection(HEALTH_ASSESSMENT_ASSIGNMENTS).doc(open.assignment.id).update({
    status: "completed",
    completedAt: now,
    startedAt: open.assignment.startedAt || now,
    responseId,
  });

  const clientName = [clientData.firstName, clientData.lastName]
    .filter((p) => typeof p === "string" && (p as string).trim())
    .join(" ")
    .trim() || "A client";

  if (coachId) {
    try {
      await notifyCoachHealthAssessmentSubmitted({
        db,
        clientId,
        coachId,
        clientName,
        assignmentId: open.assignment.id,
        responseId,
      });
    } catch (err) {
      console.error("[health-assessment/submit] coach notification failed (non-fatal):", err);
    }
  }

  return NextResponse.json({
    ok: true,
    assignment: {
      id: open.assignment.id,
      status: "completed" as const,
      sentAt: open.assignment.sentAt,
      startedAt: open.assignment.startedAt,
      completedAt: now,
      responseId,
    },
    response: {
      id: responseId,
      status: "submitted" as const,
      answers,
      sectionProgress: typeof body.sectionProgress === "string" ? body.sectionProgress : null,
      updatedAt: now,
      submittedAt: now,
    },
  });
}
