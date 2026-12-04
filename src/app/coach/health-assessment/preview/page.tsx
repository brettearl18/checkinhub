import { redirect } from "next/navigation";

/** Prefer the public preview route (no coach auth required for local review). */
export default function CoachHealthAssessmentPreviewRedirect() {
  redirect("/preview/health-assessment");
}
