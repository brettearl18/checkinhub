import { NextResponse } from "next/server";
import { requireCoach } from "@/lib/api-auth";
import { getAdminDb, isAdminConfigured } from "@/lib/firebase-admin";
import { isClosedClientStatus } from "@/lib/client-status";
import {
  defaultResumeWeek,
  nextMondayOnOrAfter,
  resumeClientCheckIns,
} from "@/lib/check-in-pause-resume";

/**
 * POST: Resume check-ins after a break.
 * Body: { resumeWeek?, weeks?, formId, voidBeforeResume? }
 * - Marks incomplete weeks before resumeWeek as skipped (return_from_break)
 * - Creates `weeks` new pending assignments from resumeWeek (default 12)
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
    return NextResponse.json({
      voided: 0,
      created: 0,
      skippedExisting: 0,
      resumeWeek: defaultResumeWeek(),
      weeks: 12,
    });
  }

  let body: {
    resumeWeek?: string;
    weeks?: number;
    formId?: string;
    voidBeforeResume?: boolean;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const formId = typeof body.formId === "string" ? body.formId.trim() : "";
  if (!formId) {
    return NextResponse.json({ error: "formId required" }, { status: 400 });
  }

  const rawWeek =
    typeof body.resumeWeek === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.resumeWeek.trim())
      ? body.resumeWeek.trim()
      : defaultResumeWeek();
  const resumeWeek = nextMondayOnOrAfter(rawWeek);

  const weeks =
    typeof body.weeks === "number" && Number.isFinite(body.weeks)
      ? Math.round(body.weeks)
      : 12;
  if (weeks < 1 || weeks > 52) {
    return NextResponse.json({ error: "weeks must be between 1 and 52" }, { status: 400 });
  }

  const voidBeforeResume = body.voidBeforeResume !== false;

  const db = getAdminDb();
  const clientSnap = await db.collection("clients").doc(clientId).get();
  if (!clientSnap.exists) {
    return NextResponse.json({ error: "Client not found" }, { status: 404 });
  }
  const clientData = clientSnap.data() as {
    coachId?: string;
    authUid?: string;
    email?: string;
    status?: string;
  };
  if (clientData.coachId !== coachId) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (isClosedClientStatus(clientData.status)) {
    return NextResponse.json(
      { error: "Set status to Active before resuming check-ins." },
      { status: 400 }
    );
  }

  try {
    const result = await resumeClientCheckIns({
      db,
      clientId,
      coachId,
      resumeWeek,
      weeks,
      formId,
      voidBeforeResume,
      clientData: {
        authUid: clientData.authUid,
        email: clientData.email,
      },
    });
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to resume check-ins";
    if (message === "Form not found") {
      return NextResponse.json({ error: message }, { status: 404 });
    }
    console.error("[coach/clients/check-ins/resume]", err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
