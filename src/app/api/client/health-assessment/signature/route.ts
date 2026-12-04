import { NextResponse } from "next/server";
import { getDownloadURL } from "firebase-admin/storage";
import { requireClient } from "@/lib/api-auth";
import { getAdminDb, getAdminStorage, isAdminConfigured } from "@/lib/firebase-admin";
import { getOpenHealthAssessmentForClient } from "@/lib/health-assessment/server";

/**
 * POST /api/client/health-assessment/signature
 * Upload signature PNG (base64 data URL or raw base64) to Storage.
 */
export async function POST(request: Request) {
  const authResult = await requireClient(request);
  if ("error" in authResult) return authResult.error;
  const clientId = authResult.identity.clientId!;

  if (!isAdminConfigured()) {
    return NextResponse.json({ error: "Storage not configured" }, { status: 503 });
  }

  const db = getAdminDb();
  const open = await getOpenHealthAssessmentForClient(db, clientId);
  if (!open.assignment) {
    return NextResponse.json({ error: "No open health assessment" }, { status: 404 });
  }

  let body: { dataUrl?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const dataUrl = typeof body.dataUrl === "string" ? body.dataUrl.trim() : "";
  const match = /^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/i.exec(dataUrl);
  if (!match) {
    return NextResponse.json(
      { error: "Expected a PNG/JPEG data URL for the signature" },
      { status: 400 }
    );
  }

  const ext = match[1]!.toLowerCase() === "png" ? "png" : "jpg";
  const contentType = ext === "png" ? "image/png" : "image/jpeg";
  let buffer: Buffer;
  try {
    buffer = Buffer.from(match[2]!, "base64");
  } catch {
    return NextResponse.json({ error: "Invalid signature data" }, { status: 400 });
  }
  if (buffer.length < 64 || buffer.length > 1.5 * 1024 * 1024) {
    return NextResponse.json({ error: "Signature image is invalid or too large" }, { status: 400 });
  }

  const storagePath = `health_assessments/${clientId}/${open.assignment.id}/signature-${Date.now()}.${ext}`;
  const fileRef = getAdminStorage().bucket().file(storagePath);
  await fileRef.save(buffer, {
    metadata: { contentType, cacheControl: "private, max-age=31536000" },
    resumable: false,
  });
  const imageUrl = await getDownloadURL(fileRef);

  return NextResponse.json({ ok: true, imageUrl, storagePath });
}
