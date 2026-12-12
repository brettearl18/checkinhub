import { NextResponse } from "next/server";
import { requireClient } from "@/lib/api-auth";
import { getAdminDb, isAdminConfigured } from "@/lib/firebase-admin";
import { isValidHeightCm, parseHeightCm } from "@/lib/client-height";
import { parseDateOfBirth } from "@/lib/client-dob";

/**
 * GET /api/client/setup-status
 * Returns whether the client has completed first-time setup:
 * baseline measurement, progress photo, push notifications, height, date of birth.
 */
export async function GET(request: Request) {
  const authResult = await requireClient(request);
  if ("error" in authResult) return authResult.error;
  const { clientId, uid } = authResult.identity;

  if (!isAdminConfigured()) {
    return NextResponse.json({
      hasBaselineMeasurement: false,
      hasProgressPhoto: false,
      hasPushEnabled: false,
      hasHeight: false,
      hasDateOfBirth: false,
    });
  }

  const db = getAdminDb();

  const [measurementsSnap, photosSnap, pushSnap, clientSnap] = await Promise.all([
    db
      .collection("client_measurements")
      .where("clientId", "==", clientId!)
      .limit(1)
      .get(),
    db
      .collection("progress_images")
      .where("clientId", "==", clientId!)
      .limit(1)
      .get(),
    db
      .collection("pushTokens")
      .where("userId", "==", uid)
      .limit(1)
      .get(),
    db.collection("clients").doc(clientId!).get(),
  ]);

  const clientData = clientSnap.data();
  const heightCm = parseHeightCm(clientData?.heightCm);
  const dateOfBirth = parseDateOfBirth(clientData?.dateOfBirth);

  return NextResponse.json({
    hasBaselineMeasurement: !measurementsSnap.empty,
    hasProgressPhoto: !photosSnap.empty,
    hasPushEnabled: !pushSnap.empty,
    hasHeight: isValidHeightCm(heightCm),
    hasDateOfBirth: dateOfBirth != null,
  });
}
