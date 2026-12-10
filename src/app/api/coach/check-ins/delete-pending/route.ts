import { NextResponse } from "next/server";
import { requireCoach } from "@/lib/api-auth";
import { getAdminDb, isAdminConfigured } from "@/lib/firebase-admin";
import {
  SKIP_REASON_CLEARED_BY_COACH,
  voidIncompleteAssignments,
} from "@/lib/check-in-pause-resume";

/**
 * POST: Clear incomplete check-in assignments for a client (marks skipped — keeps history).
 * Body: { clientId, formId?, fromWeek?, toWeek? }
 * fromWeek/toWeek are Monday YYYY-MM-DD (reflectionWeekStart). Omit both to clear all incomplete.
 */
export async function POST(request: Request) {
  const authResult = await requireCoach(request);
  if ("error" in authResult) return authResult.error;
  const coachId = authResult.identity.coachId!;

  let body: { clientId?: string; formId?: string; fromWeek?: string; toWeek?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const clientId = typeof body.clientId === "string" ? body.clientId.trim() : "";
  if (!clientId) {
    return NextResponse.json({ error: "clientId required" }, { status: 400 });
  }

  const formId = typeof body.formId === "string" && body.formId.trim() ? body.formId.trim() : null;
  const fromWeek =
    typeof body.fromWeek === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.fromWeek.trim())
      ? body.fromWeek.trim()
      : null;
  const toWeek =
    typeof body.toWeek === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.toWeek.trim())
      ? body.toWeek.trim()
      : null;

  if (fromWeek && toWeek && fromWeek > toWeek) {
    return NextResponse.json({ error: "fromWeek must be on or before toWeek" }, { status: 400 });
  }

  if (!isAdminConfigured()) {
    return NextResponse.json({ deleted: 0, voided: 0 });
  }

  const db = getAdminDb();
  const clientSnap = await db.collection("clients").doc(clientId).get();
  if (!clientSnap.exists) {
    return NextResponse.json({ error: "Client not found" }, { status: 404 });
  }
  const clientData = clientSnap.data() as { coachId?: string; authUid?: string; email?: string };
  if (clientData.coachId !== coachId) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const { voided } = await voidIncompleteAssignments(db, {
      clientId,
      clientData: {
        authUid: clientData.authUid,
        email: clientData.email,
      },
      reason: SKIP_REASON_CLEARED_BY_COACH,
      fromWeek,
      toWeek,
      formId,
    });
    // `deleted` kept for older UI; assignments are skipped, not hard-deleted.
    return NextResponse.json({ deleted: voided, voided, fromWeek, toWeek });
  } catch (err) {
    console.error("[coach/check-ins/delete-pending]", err);
    return NextResponse.json({ error: "Failed to clear check-ins" }, { status: 500 });
  }
}
