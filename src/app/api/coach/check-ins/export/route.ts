import { NextResponse } from "next/server";
import { requireCoach } from "@/lib/api-auth";
import { getAdminDb, isAdminConfigured } from "@/lib/firebase-admin";
import {
  buildAnonymizedCheckInCsv,
  validateCheckInExportDateRange,
} from "@/lib/check-in-export";
import { defaultReportDateRange } from "@/lib/coach-report/utils";

/**
 * POST /api/coach/check-ins/export
 * Body: { from?: string, to?: string }
 * Returns anonymized CSV (no names / emails / real client IDs) for Claude analysis.
 */
export async function POST(request: Request) {
  const authResult = await requireCoach(request);
  if ("error" in authResult) return authResult.error;
  const coachId = authResult.identity.coachId!;

  if (!isAdminConfigured()) {
    return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  }

  let body: { from?: string; to?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const defaults = defaultReportDateRange();
  const from = typeof body.from === "string" && body.from.trim() ? body.from.trim() : defaults.from;
  const to = typeof body.to === "string" && body.to.trim() ? body.to.trim() : defaults.to;

  const rangeCheck = validateCheckInExportDateRange(from, to);
  if (!rangeCheck.ok) {
    return NextResponse.json({ error: rangeCheck.error }, { status: 400 });
  }

  try {
    const db = getAdminDb();
    const result = await buildAnonymizedCheckInCsv({ db, coachId, from, to });

    return new NextResponse(result.csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${result.filename}"`,
        "Cache-Control": "no-store",
        "X-Check-In-Count": String(result.checkInCount),
        "X-Row-Count": String(result.rowCount),
        "X-Anonymous-Client-Count": String(result.anonymousClientCount),
      },
    });
  } catch (err) {
    console.error("[coach/check-ins/export]", err);
    return NextResponse.json({ error: "Failed to export check-ins" }, { status: 500 });
  }
}
