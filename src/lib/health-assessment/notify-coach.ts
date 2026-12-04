import type { Firestore } from "firebase-admin/firestore";
import { sendEmail } from "@/lib/email-service";
import { resolveAppBaseUrl, CANONICAL_PUBLIC_APP_URL } from "@/lib/app-url";
import {
  emailButton,
  resolveClientEmailCoachName,
  wrapClientEmail,
} from "@/lib/client-email-layout";
import { sendPushToUser } from "@/lib/push-server";
import { resolveCoachNotifySmsNumber, sendSms } from "@/lib/sms-service";
import { getHealthAssessmentTitle } from "@/lib/health-assessment/female-form-spec";

export async function notifyCoachHealthAssessmentSubmitted(options: {
  db: Firestore;
  clientId: string;
  coachId: string;
  clientName: string;
  assignmentId: string;
  responseId: string;
}): Promise<void> {
  const { db, clientId, coachId, clientName, assignmentId, responseId } = options;
  const formTitle = getHealthAssessmentTitle();
  const reviewPath = `/coach/clients/${clientId}/health-assessment`;
  const reviewUrl = `${resolveAppBaseUrl() || CANONICAL_PUBLIC_APP_URL}${reviewPath}`;
  const now = new Date().toISOString();
  const title = "Health assessment submitted";
  const message = `${clientName} completed their ${formTitle}.`;

  try {
    await db.collection("notifications").add({
      userId: coachId,
      type: "health_assessment_submitted",
      title,
      message,
      actionUrl: reviewPath,
      metadata: {
        assignmentId,
        responseId,
        clientId,
        formKey: "symptom_assessment_female",
      },
      isRead: false,
      createdAt: now,
    });
  } catch (err) {
    console.error("[health-assessment] in-app notify failed:", err);
  }

  try {
    await sendPushToUser({
      userId: coachId,
      title,
      body: message,
      actionPath: reviewPath,
      tag: `health_assessment_${assignmentId}`,
    });
  } catch (err) {
    console.error("[health-assessment] push notify failed:", err);
  }

  // Email coach (users doc email)
  try {
    const coachSnap = await db.collection("users").doc(coachId).get();
    const coachUser = coachSnap.data() as
      | { email?: string; firstName?: string; lastName?: string }
      | undefined;
    const coachEmail = typeof coachUser?.email === "string" ? coachUser.email.trim() : "";
    if (coachEmail) {
      const coachName = resolveClientEmailCoachName(coachUser);
      const html = wrapClientEmail({
        preheader: message,
        coachName,
        bodyHtml: `
          <p style="margin:0 0 14px;">Hi ${escapeBasic(coachName)},</p>
          <p style="margin:0 0 14px;">
            <strong>${escapeBasic(clientName)}</strong> has submitted their ${escapeBasic(formTitle)}.
          </p>
          <p style="margin:24px 0 8px;text-align:center;">
            ${emailButton(reviewUrl, "View assessment")}
          </p>
        `.trim(),
      });
      await sendEmail({
        to: coachEmail,
        subject: `${clientName} submitted a health assessment`,
        html,
        text: `${clientName} submitted their ${formTitle}.\n\nView: ${reviewUrl}`,
        disableClickTracking: true,
      });
    }
  } catch (err) {
    console.error("[health-assessment] coach email failed:", err);
  }

  // SMS (Twilio) — only when configured
  try {
    const smsTo = resolveCoachNotifySmsNumber();
    if (smsTo) {
      const smsBody = `Vana Health: ${clientName} submitted their health assessment. View: ${reviewUrl}`;
      const result = await sendSms({ to: smsTo, body: smsBody });
      if (!result.ok && !result.skipped) {
        console.error("[health-assessment] SMS failed:", result.error);
      }
    }
  } catch (err) {
    console.error("[health-assessment] SMS notify failed:", err);
  }
}

function escapeBasic(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
