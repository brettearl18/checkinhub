import { NextResponse } from "next/server";
import { requireCoach } from "@/lib/api-auth";
import { getAdminDb, isAdminConfigured } from "@/lib/firebase-admin";
import { sendEmail } from "@/lib/email-service";
import { resolveAppBaseUrl } from "@/lib/app-url";
import { isClosedClientStatus } from "@/lib/client-status";
import { buildHealthAssessmentEmailContent } from "@/lib/health-assessment/email";
import {
  getLatestHealthAssessmentForClient,
  packageEligibleFromClientData,
} from "@/lib/health-assessment/server";
import {
  HEALTH_ASSESSMENT_ASSIGNMENTS,
  HEALTH_ASSESSMENT_FORM_KEY,
} from "@/lib/health-assessment/types";
import { resolveClientEmailCoachName } from "@/lib/client-email-layout";

/**
 * POST /api/coach/clients/[clientId]/health-assessment/send
 * Create or reuse an open assignment and email the client.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ clientId: string }> }
) {
  const authResult = await requireCoach(request);
  if ("error" in authResult) return authResult.error;
  const coachId = authResult.identity.coachId!;
  const { clientId } = await params;

  if (!isAdminConfigured()) {
    return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  }

  const db = getAdminDb();
  const clientSnap = await db.collection("clients").doc(clientId).get();
  if (!clientSnap.exists) {
    return NextResponse.json({ error: "Client not found" }, { status: 404 });
  }

  const data = clientSnap.data() as Record<string, unknown>;
  if (data.coachId !== coachId) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (isClosedClientStatus(data.status as string | undefined)) {
    return NextResponse.json(
      { error: "Cancelled clients cannot receive a health assessment." },
      { status: 400 }
    );
  }
  if (!packageEligibleFromClientData(data)) {
    return NextResponse.json(
      {
        error:
          "Health assessment is only available for clients with an active upfront package. Set package paid date and months, then try again.",
      },
      { status: 400 }
    );
  }

  const email = typeof data.email === "string" ? data.email.trim() : "";
  if (!email) {
    return NextResponse.json(
      { error: "This client has no email address. Add one in Profile and save, then try again." },
      { status: 400 }
    );
  }

  const authUid =
    typeof data.authUid === "string" && data.authUid.trim()
      ? data.authUid.trim()
      : clientId;

  const latest = await getLatestHealthAssessmentForClient(db, clientId);
  const now = new Date().toISOString();
  let assignmentId = latest.assignment?.id ?? null;

  if (!latest.assignment || latest.assignment.status === "completed") {
    const ref = await db.collection(HEALTH_ASSESSMENT_ASSIGNMENTS).add({
      clientId,
      coachId,
      formKey: HEALTH_ASSESSMENT_FORM_KEY,
      status: "pending",
      sentAt: now,
      startedAt: null,
      completedAt: null,
      lastReminderAt: null,
      responseId: null,
      sentByCoachId: coachId,
      authUid,
    });
    assignmentId = ref.id;
  } else {
    await db.collection(HEALTH_ASSESSMENT_ASSIGNMENTS).doc(latest.assignment.id).update({
      lastReminderAt: now,
      sentAt: latest.assignment.sentAt || now,
    });
    assignmentId = latest.assignment.id;
  }

  const firstName =
    (typeof data.firstName === "string" && data.firstName.trim()) || "there";

  let coachName = resolveClientEmailCoachName();
  const coachSnap = await db.collection("users").doc(coachId).get();
  const coachUser = coachSnap.data() as { firstName?: string; lastName?: string } | undefined;
  if (coachUser?.firstName?.trim()) {
    coachName = resolveClientEmailCoachName(coachUser);
  }

  const appUrl = resolveAppBaseUrl(request.url);
  const { subject, html, text } = buildHealthAssessmentEmailContent({
    firstName,
    appUrl,
    coachName,
  });

  const result = await sendEmail({ to: email, subject, html, text });
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error || "Failed to send email" },
      { status: 502 }
    );
  }

  // In-app notification for the client
  try {
    await db.collection("notifications").add({
      userId: authUid,
      type: "health_assessment_sent",
      title: "Health assessment ready",
      message: `${coachName} has sent you a health assessment to complete.`,
      actionUrl: "/client/health-assessment",
      metadata: {
        assignmentId,
        clientId,
        formKey: HEALTH_ASSESSMENT_FORM_KEY,
      },
      isRead: false,
      createdAt: now,
    });
  } catch (err) {
    console.error("[health-assessment/send] notification failed (non-fatal):", err);
  }

  const refreshed = await getLatestHealthAssessmentForClient(db, clientId);
  return NextResponse.json({
    ok: true,
    message: latest.assignment && latest.assignment.status !== "completed"
      ? "Health assessment email resent"
      : "Health assessment sent",
    assignment: refreshed.assignment,
    response: refreshed.response,
    packageEligible: true,
  });
}
