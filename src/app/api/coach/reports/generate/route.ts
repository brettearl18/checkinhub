import { NextResponse } from "next/server";
import { requireCoach } from "@/lib/api-auth";
import { getAdminDb, isAdminConfigured } from "@/lib/firebase-admin";
import {
  generateCoachReport,
  validateReportDateRange,
} from "@/lib/coach-report";
import { defaultReportDateRange } from "@/lib/coach-report/utils";
import { resolveAppBaseUrl } from "@/lib/app-url";

/**
 * POST /api/coach/reports/generate
 * Body: { scope: "client" | "roster", clientId?: string, from?: string, to?: string }
 */
export async function POST(request: Request) {
  const authResult = await requireCoach(request);
  if ("error" in authResult) return authResult.error;
  const coachId = authResult.identity.coachId!;

  if (!isAdminConfigured()) {
    return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  }

  let body: {
    scope?: string;
    clientId?: string;
    from?: string;
    to?: string;
    format?: string;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const scope = body.scope === "roster" ? "roster" : body.scope === "client" ? "client" : null;
  if (!scope) {
    return NextResponse.json({ error: "scope must be client or roster" }, { status: 400 });
  }

  const defaults = defaultReportDateRange();
  const from = typeof body.from === "string" && body.from.trim() ? body.from.trim() : defaults.from;
  const to = typeof body.to === "string" && body.to.trim() ? body.to.trim() : defaults.to;

  const rangeCheck = validateReportDateRange(from, to);
  if (!rangeCheck.ok) {
    return NextResponse.json({ error: rangeCheck.error }, { status: 400 });
  }

  const clientId = typeof body.clientId === "string" ? body.clientId.trim() : "";
  if (scope === "client" && !clientId) {
    return NextResponse.json({ error: "clientId required for client scope" }, { status: 400 });
  }

  try {
    const db = getAdminDb();
    const result = await generateCoachReport({
      db,
      coachId,
      scope,
      clientId: scope === "client" ? clientId : undefined,
      from,
      to,
      baseUrl: resolveAppBaseUrl(request.url),
    });

    if (body.format === "json") {
      return NextResponse.json({
        filename: result.filename,
        markdown: result.markdown,
        from,
        to,
        scope,
      });
    }

    return new NextResponse(result.markdown, {
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": `attachment; filename="${result.filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to generate report";
    if (message === "Client not found") {
      return NextResponse.json({ error: message }, { status: 404 });
    }
    console.error("[coach/reports/generate]", err);
    return NextResponse.json({ error: "Failed to generate report" }, { status: 500 });
  }
}
