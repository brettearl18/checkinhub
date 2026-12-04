import { NextResponse } from "next/server";
import { requireCoach } from "@/lib/api-auth";
import { getAdminDb, isAdminConfigured } from "@/lib/firebase-admin";
import {
  getLatestHealthAssessmentForClient,
  packageEligibleFromClientData,
} from "@/lib/health-assessment/server";
import { getHealthAssessmentTitle } from "@/lib/health-assessment/female-form-spec";

/**
 * GET /api/coach/clients/[clientId]/health-assessment
 * Latest assignment + response for status / review.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ clientId: string }> }
) {
  const authResult = await requireCoach(request);
  if ("error" in authResult) return authResult.error;
  const { clientId } = await params;

  if (!isAdminConfigured()) {
    return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  }

  const db = getAdminDb();
  const clientSnap = await db.collection("clients").doc(clientId).get();
  if (!clientSnap.exists) {
    return NextResponse.json({ error: "Client not found" }, { status: 404 });
  }

  const clientData = clientSnap.data() as Record<string, unknown>;
  if (authResult.identity.coachId && clientData.coachId !== authResult.identity.coachId) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const latest = await getLatestHealthAssessmentForClient(db, clientId);

  return NextResponse.json({
    formKey: "symptom_assessment_female",
    formTitle: getHealthAssessmentTitle(),
    packageEligible: packageEligibleFromClientData(clientData),
    assignment: latest.assignment,
    response: latest.response,
  });
}
