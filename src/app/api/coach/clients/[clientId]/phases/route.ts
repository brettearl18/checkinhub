import { NextResponse } from "next/server";
import { requireCoach } from "@/lib/api-auth";
import { getAdminDb, isAdminConfigured } from "@/lib/firebase-admin";
import { listClientPhases } from "@/lib/client-phases";

/** GET: engagement phases for a client (Phase 1, Phase 2, …). */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ clientId: string }> }
) {
  const authResult = await requireCoach(request);
  if ("error" in authResult) return authResult.error;
  const coachId = authResult.identity.coachId!;
  const { clientId } = await params;

  if (!isAdminConfigured()) {
    return NextResponse.json({ phases: [], currentPhaseId: null });
  }

  const db = getAdminDb();
  const clientSnap = await db.collection("clients").doc(clientId).get();
  if (!clientSnap.exists) {
    return NextResponse.json({ error: "Client not found" }, { status: 404 });
  }
  const data = clientSnap.data() as {
    coachId?: string;
    currentPhaseId?: string;
  };
  if (data.coachId !== coachId) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const phases = await listClientPhases(db, clientId);
  return NextResponse.json({
    phases,
    currentPhaseId: data.currentPhaseId ?? phases.find((p) => p.endedOn == null)?.id ?? null,
  });
}
