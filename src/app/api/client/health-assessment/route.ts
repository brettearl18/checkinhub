import { NextResponse } from "next/server";
import { requireClient } from "@/lib/api-auth";
import { getAdminDb, isAdminConfigured } from "@/lib/firebase-admin";
import {
  femaleHealthAssessmentSpec,
  getHealthAssessmentTitle,
} from "@/lib/health-assessment/female-form-spec";
import {
  getLatestHealthAssessmentForClient,
  getOpenHealthAssessmentForClient,
} from "@/lib/health-assessment/server";
import {
  HEALTH_ASSESSMENT_ASSIGNMENTS,
  HEALTH_ASSESSMENT_FORM_KEY,
  HEALTH_ASSESSMENT_RESPONSES,
  type HealthAssessmentAnswers,
} from "@/lib/health-assessment/types";

/**
 * GET /api/client/health-assessment
 * Open assignment + draft (or latest completed for thank-you).
 * Query: ?includeCompleted=1 to return completed if no open assignment.
 */
export async function GET(request: Request) {
  const authResult = await requireClient(request);
  if ("error" in authResult) return authResult.error;
  const clientId = authResult.identity.clientId!;

  if (!isAdminConfigured()) {
    return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  }

  const db = getAdminDb();
  const url = new URL(request.url);
  const includeCompleted = url.searchParams.get("includeCompleted") === "1";
  const includeForm = url.searchParams.get("includeForm") !== "0";

  let latest = await getOpenHealthAssessmentForClient(db, clientId);
  if (!latest.assignment && includeCompleted) {
    latest = await getLatestHealthAssessmentForClient(db, clientId);
  }

  const clientSnap = await db.collection("clients").doc(clientId).get();
  const clientData = (clientSnap.data() || {}) as Record<string, unknown>;
  const prefill = {
    firstName: typeof clientData.firstName === "string" ? clientData.firstName : "",
    lastName: typeof clientData.lastName === "string" ? clientData.lastName : "",
    email: typeof clientData.email === "string" ? clientData.email : "",
    phone: typeof clientData.phone === "string" ? clientData.phone : "",
  };

  return NextResponse.json({
    formKey: HEALTH_ASSESSMENT_FORM_KEY,
    formTitle: getHealthAssessmentTitle(),
    ...(includeForm ? { form: femaleHealthAssessmentSpec, prefill } : {}),
    assignment: latest.assignment,
    response: includeForm ? latest.response : latest.response
      ? {
          id: latest.response.id,
          status: latest.response.status,
          sectionProgress: latest.response.sectionProgress,
          updatedAt: latest.response.updatedAt,
          submittedAt: latest.response.submittedAt,
        }
      : null,
  });
}

/**
 * PATCH /api/client/health-assessment
 * Save draft answers for the open assignment.
 */
export async function PATCH(request: Request) {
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
    return NextResponse.json({ error: "No open health assessment to save" }, { status: 404 });
  }

  const now = new Date().toISOString();
  const answers = body.answers && typeof body.answers === "object" ? body.answers : {};
  const sectionProgress =
    typeof body.sectionProgress === "string" ? body.sectionProgress : null;

  let responseId = open.response?.id ?? null;
  if (!responseId) {
    const ref = await db.collection(HEALTH_ASSESSMENT_RESPONSES).add({
      assignmentId: open.assignment.id,
      clientId,
      coachId: (await db.collection("clients").doc(clientId).get()).data()?.coachId ?? null,
      formKey: HEALTH_ASSESSMENT_FORM_KEY,
      status: "draft",
      answers,
      sectionProgress,
      updatedAt: now,
      submittedAt: null,
      authUid: authUid || null,
    });
    responseId = ref.id;
    await db.collection(HEALTH_ASSESSMENT_ASSIGNMENTS).doc(open.assignment.id).update({
      status: "started",
      startedAt: open.assignment.startedAt || now,
      responseId,
    });
  } else {
    await db.collection(HEALTH_ASSESSMENT_RESPONSES).doc(responseId).update({
      answers,
      sectionProgress,
      updatedAt: now,
      status: "draft",
    });
    if (open.assignment.status === "pending") {
      await db.collection(HEALTH_ASSESSMENT_ASSIGNMENTS).doc(open.assignment.id).update({
        status: "started",
        startedAt: now,
        responseId,
      });
    }
  }

  const refreshed = await getOpenHealthAssessmentForClient(db, clientId);
  return NextResponse.json({
    ok: true,
    assignment: refreshed.assignment,
    response: refreshed.response,
  });
}
