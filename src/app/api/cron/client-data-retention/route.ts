import { NextResponse } from "next/server";
import { requireCronSecret } from "@/lib/check-in-reminders-cron";
import { runClientDataRetentionPurges, runClientDataRetentionReminders } from "@/lib/client-data-retention-cron";
import { runPendingStripeCancellationClosures } from "@/lib/client-stripe-closure-cron";
import { runPackageExpiryReminders } from "@/lib/package-expiry-reminders";

/**
 * GET /api/cron/client-data-retention
 * Daily: Stripe cancellation grace, month-11 warnings, 12-month data purges,
 * and upfront-package expiry notices (14 days, 3 days, and expiry day).
 */
export async function GET(request: Request) {
  if (!requireCronSecret(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const [stripeClosures, retentionReminders, retentionPurges, packageExpiry] = await Promise.all([
    runPendingStripeCancellationClosures(),
    runClientDataRetentionReminders(),
    runClientDataRetentionPurges(),
    runPackageExpiryReminders(),
  ]);
  return NextResponse.json({ stripeClosures, retentionReminders, retentionPurges, packageExpiry });
}
