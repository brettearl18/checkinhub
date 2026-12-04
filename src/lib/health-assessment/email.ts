import {
  emailButton,
  emailInfoBox,
  resolveClientEmailCoachName,
  wrapClientEmail,
} from "@/lib/client-email-layout";

export function buildHealthAssessmentEmailContent(options: {
  firstName: string;
  appUrl: string;
  coachName?: string;
}): { subject: string; html: string; text: string } {
  const firstName = options.firstName?.trim() || "there";
  const coachName = options.coachName?.trim() || resolveClientEmailCoachName();
  const base = (options.appUrl || "").replace(/\/$/, "") || "https://checkin.vanahealth.com.au";
  const actionUrl = `${base}/client/health-assessment`;

  const subject = `Your health assessment from ${coachName}`;
  const bodyHtml = `
    <p style="margin:0 0 14px;">Hi ${escapeBasic(firstName)},</p>
    <p style="margin:0 0 14px;">
      ${escapeBasic(coachName)} has sent you a detailed health assessment to complete in CheckinHUB.
      Please sign in with your account and take your time — you can save and come back.
    </p>
    ${emailInfoBox(
      `<p style="margin:0;">This form is linked to your client account. Use the same email you sign in with.</p>`
    )}
    <p style="margin:24px 0 8px;text-align:center;">
      ${emailButton(actionUrl, "Open health assessment")}
    </p>
    <p style="margin:16px 0 0;font-size:13px;color:#78716c;">
      Or open this link: <a href="${actionUrl}" style="color:#daa450;">${actionUrl}</a>
    </p>
  `.trim();

  const html = wrapClientEmail({
    preheader: "Complete your health assessment in CheckinHUB",
    bodyHtml,
    coachName,
  });

  const text = [
    `Hi ${firstName},`,
    "",
    `${coachName} has sent you a detailed health assessment to complete in CheckinHUB.`,
    "Sign in with your account — you can save and come back.",
    "",
    `Open: ${actionUrl}`,
    "",
    `With care,`,
    coachName,
    "Vana Health",
  ].join("\n");

  return { subject, html, text };
}

function escapeBasic(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
