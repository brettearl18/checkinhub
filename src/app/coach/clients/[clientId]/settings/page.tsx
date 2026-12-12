"use client";

import { useState, useEffect, useMemo, useCallback } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { AuthErrorRetry } from "@/components/client/AuthErrorRetry";
import { useApiClient } from "@/lib/api-client";
import { formatDateDisplay } from "@/lib/format-date";
import { CLIENT_BADGE_AWARD_MODE_LABELS, type ClientBadgeAwardMode } from "@/lib/badge-approval";
import { PREDEFINED_MEAL_PLANS } from "@/lib/meal-plan-predefined-urls";
import { MealPlanViewer } from "@/components/client/MealPlanViewer";

const SCORING_PROFILES = [
  { id: "moderate", label: "Moderate (0–60% red, 61–85% orange, 86–100% green)", redMax: 60, orangeMax: 85 },
  { id: "lifestyle", label: "Lifestyle (0–33% red, 34–80% orange, 81–100% green)", redMax: 33, orangeMax: 80 },
  { id: "high-performance", label: "High performance (0–75% red, 76–89% orange, 90–100% green)", redMax: 75, orangeMax: 89 },
  { id: "custom", label: "Custom", redMax: 70, orangeMax: 85 },
] as const;

interface ClientSettings {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  heightCm: string;
  dateOfBirth: string;
  timezone: string;
  status: string;
  scoringProfile: string;
  trafficLightRedMax: number;
  trafficLightOrangeMax: number;
  programStartDate: string;
  programDurationWeeks: number | null;
  checkInFrequency: string;
  communicationPreference: string;
  coachNotes: string;
  stripeCustomerId: string | null;
  paymentStatus: string | null;
  stripeSubscriptionStatus: string | null;
  firstPaymentAt: string | null;
  mealPlanLinks: { label: string; url: string }[];
  mealPlanJson: Record<string, unknown> | null;
  packagePaidAt: string;
  packageMonths: number | null;
  packageFreeWeeks: number;
  badgeAwardMode: ClientBadgeAwardMode;
}

const DEFAULT_SETTINGS: ClientSettings = {
  firstName: "",
  lastName: "",
  email: "",
  phone: "",
  heightCm: "",
  dateOfBirth: "",
  timezone: "",
  status: "active",
  scoringProfile: "moderate",
  trafficLightRedMax: 60,
  trafficLightOrangeMax: 85,
  programStartDate: "",
  programDurationWeeks: null,
  checkInFrequency: "weekly",
  communicationPreference: "email",
  coachNotes: "",
  stripeCustomerId: null,
  paymentStatus: null,
  stripeSubscriptionStatus: null,
  firstPaymentAt: null,
  mealPlanLinks: [],
  mealPlanJson: null,
  packagePaidAt: "",
  packageMonths: null,
  packageFreeWeeks: 0,
  badgeAwardMode: "default",
};

function formatBillingAmount(cents: number, currency: string): string {
  const code = (currency || "aud").toUpperCase();
  const symbol = code === "AUD" ? "A$" : code === "USD" ? "$" : code + " ";
  return `${symbol}${(cents / 100).toFixed(2)}`;
}

function formatTimeWithVana(firstPaymentAt: string | null): string {
  if (!firstPaymentAt) return "";
  const date = new Date(firstPaymentAt);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  const months = Math.max(
    0,
    (now.getFullYear() - date.getFullYear()) * 12 + (now.getMonth() - date.getMonth())
  );
  const dateStr = formatDateDisplay(firstPaymentAt);
  if (months < 1) return `Since ${dateStr}`;
  if (months < 12) return `${months} ${months === 1 ? "month" : "months"} (since ${dateStr})`;
  const years = Math.floor(months / 12);
  return `${years} ${years === 1 ? "year" : "years"} (since ${dateStr})`;
}

export default function CoachClientSettingsPage() {
  const params = useParams();
  const clientId = params.clientId as string;
  const { fetchWithAuth } = useApiClient();
  const [profile, setProfile] = useState<ClientSettings | null>(null);
  const [form, setForm] = useState<ClientSettings>({ ...DEFAULT_SETTINGS });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [authError, setAuthError] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [connectLoading, setConnectLoading] = useState(false);
  const [connectResult, setConnectResult] = useState<{ name: string | null; email: string | null } | { error: string } | null>(null);
  const [billingAction, setBillingAction] = useState<"idle" | "pause" | "resume" | "cancel">("idle");
  const [billingError, setBillingError] = useState<string | null>(null);
  const [pauseResumeOn, setPauseResumeOn] = useState<string>("");
  const [subscription, setSubscription] = useState<{
    currentPrice: { id: string; label: string };
    accountStatus?: "active" | "paused" | "cancelled";
    cancelAtPeriodEnd?: boolean;
  } | null>(null);
  const [prices, setPrices] = useState<{ id: string; label: string }[]>([]);
  const [changePriceId, setChangePriceId] = useState<string>("");
  const [updatePriceLoading, setUpdatePriceLoading] = useState(false);
  const [syncBillingLoading, setSyncBillingLoading] = useState(false);
  const [newMealPlanLabel, setNewMealPlanLabel] = useState("");
  const [newMealPlanUrl, setNewMealPlanUrl] = useState("");
  const [selectedPredefinedMealPlan, setSelectedPredefinedMealPlan] = useState<string>("");
  const [sendMealPlanEmail, setSendMealPlanEmail] = useState(false);
  const [mealPlanPreviewOpen, setMealPlanPreviewOpen] = useState(false);
  const [mealPlanJsonEditOpen, setMealPlanJsonEditOpen] = useState(false);
  const [mealPlanJsonDraft, setMealPlanJsonDraft] = useState("");
  const [mealPlanJsonEditError, setMealPlanJsonEditError] = useState<string | null>(null);
  const [billingHistoryInvoices, setBillingHistoryInvoices] = useState<{
    id: string;
    number: string | null;
    status: string | null;
    amountPaid: number;
    amountDue: number;
    currency: string;
    created: string | null;
    paid: boolean;
    hostedInvoiceUrl: string | null;
    invoicePdf: string | null;
  }[]>([]);
  const [billingHistoryLoading, setBillingHistoryLoading] = useState(false);
  const [paymentHistoryExpanded, setPaymentHistoryExpanded] = useState(false);
  const [retryingInvoiceId, setRetryingInvoiceId] = useState<string | null>(null);
  const [reminderLoading, setReminderLoading] = useState(false);
  const [reminderMessage, setReminderMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [healthAssessment, setHealthAssessment] = useState<{
    formTitle: string;
    assignment: {
      id: string;
      status: string;
      sentAt: string;
      startedAt: string | null;
      completedAt: string | null;
      responseId: string | null;
    } | null;
  } | null>(null);
  const [healthAssessmentLoading, setHealthAssessmentLoading] = useState(false);
  const [healthAssessmentMessage, setHealthAssessmentMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [resetPasswordLoading, setResetPasswordLoading] = useState(false);
  const [resetPasswordMessage, setResetPasswordMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [resendOnboardingLoading, setResendOnboardingLoading] = useState(false);
  const [resendOnboardingMessage, setResendOnboardingMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [allocationForms, setAllocationForms] = useState<{ id: string; title?: string }[]>([]);
  const [allocationAssignments, setAllocationAssignments] = useState<{ id: string; formTitle: string; formId: string; status: string; reflectionWeekStart: string | null; responseId: string | null }[]>([]);
  const [assignFormId, setAssignFormId] = useState("");
  const [assignWeek, setAssignWeek] = useState("");
  const [assignRecurring, setAssignRecurring] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [assignError, setAssignError] = useState<string | null>(null);
  const [assignmentsExpanded, setAssignmentsExpanded] = useState(false);

  const allocationWeekOptions = useMemo(() => {
    const options: { value: string; label: string }[] = [];
    const today = new Date();
    for (let i = -2; i <= 1; i++) {
      const d = new Date(today);
      d.setDate(today.getDate() + 7 * i);
      const day = d.getDay();
      const diff = d.getDate() - day + (day === 0 ? -6 : 1);
      const m = new Date(d);
      m.setDate(diff);
      const monday = m.toISOString().slice(0, 10);
      const [y, mo, dayNum] = monday.split("-").map(Number);
      const end = new Date(y, mo - 1, dayNum);
      end.setDate(end.getDate() + 6);
      const endStr = end.toISOString().slice(0, 10);
      options.push({ value: monday, label: `${formatDateDisplay(monday)} – ${formatDateDisplay(endStr)}` });
    }
    return options;
  }, []);

  const refreshBillingFromStripe = useCallback(async () => {
    if (!clientId) return;
    try {
      const [profileRes, subRes] = await Promise.all([
        fetchWithAuth(`/api/coach/clients/${clientId}/profile`),
        fetchWithAuth(`/api/coach/clients/${clientId}/billing/subscription`),
      ]);
      if (profileRes.ok) {
        const p = await profileRes.json();
        setForm((f) => ({
          ...f,
          paymentStatus: p.paymentStatus ?? null,
          stripeSubscriptionStatus: p.stripeSubscriptionStatus ?? null,
        }));
      }
      if (subRes.ok) {
        const subData = await subRes.json();
        setSubscription(subData.subscription ?? null);
      } else {
        setSubscription(null);
      }
    } catch {
      // ignore refresh errors
    }
  }, [clientId, fetchWithAuth]);

  const handleSyncBilling = useCallback(async () => {
    setBillingError(null);
    setSyncBillingLoading(true);
    try {
      const res = await fetchWithAuth(`/api/coach/clients/${clientId}/billing/sync`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        await refreshBillingFromStripe();
      } else {
        setBillingError((data && data.error) || "Sync failed");
      }
    } catch {
      setBillingError("Sync failed");
    } finally {
      setSyncBillingLoading(false);
    }
  }, [clientId, fetchWithAuth, refreshBillingFromStripe]);

  useEffect(() => {
    if (!clientId) return;
    (async () => {
      setLoading(true);
      setAuthError(false);
      setError(null);
      try {
        const res = await fetchWithAuth(`/api/coach/clients/${clientId}/profile`);
        if (res.status === 401) {
          setAuthError(true);
          return;
        }
        if (res.status === 403 || res.status === 404) {
          setError("Client not found.");
          return;
        }
        if (res.ok) {
          const data = await res.json();
          setProfile(data);
          setForm({
            firstName: data.firstName ?? "",
            lastName: data.lastName ?? "",
            email: data.email ?? "",
            phone: data.phone ?? "",
            heightCm: data.heightCm != null ? String(data.heightCm) : "",
            dateOfBirth: typeof data.dateOfBirth === "string" ? data.dateOfBirth : "",
            timezone: data.timezone ?? "",
            status: data.status ?? "active",
            scoringProfile: typeof data.scoringProfile === "string" ? data.scoringProfile : "moderate",
            trafficLightRedMax: typeof data.trafficLightRedMax === "number" ? data.trafficLightRedMax : 60,
            trafficLightOrangeMax: typeof data.trafficLightOrangeMax === "number" ? data.trafficLightOrangeMax : 85,
            programStartDate: data.programStartDate ?? "",
            programDurationWeeks: data.programDurationWeeks ?? null,
            checkInFrequency: data.checkInFrequency ?? "weekly",
            communicationPreference: data.communicationPreference ?? "email",
            coachNotes: data.coachNotes ?? "",
            stripeCustomerId: data.stripeCustomerId ?? null,
            paymentStatus: data.paymentStatus ?? null,
            stripeSubscriptionStatus: data.stripeSubscriptionStatus ?? null,
            firstPaymentAt: data.firstPaymentAt ?? null,
            packagePaidAt: data.packagePaidAt ?? "",
            packageMonths: data.packageMonths ?? null,
            packageFreeWeeks: typeof data.packageFreeWeeks === "number" ? data.packageFreeWeeks : 0,
            mealPlanLinks: Array.isArray(data.mealPlanLinks)
              ? data.mealPlanLinks.map((l: { label?: string; url?: string }) => ({ label: l?.label ?? "", url: l?.url ?? "" }))
              : [],
            mealPlanJson:
              data.mealPlanJson && typeof data.mealPlanJson === "object" && !Array.isArray(data.mealPlanJson)
                ? data.mealPlanJson
                : null,
            badgeAwardMode:
              data.badgeAwardMode === "auto" || data.badgeAwardMode === "coach"
                ? data.badgeAwardMode
                : "default",
          });
        }
      } finally {
        setLoading(false);
      }
    })();
  }, [clientId, fetchWithAuth]);

  useEffect(() => {
    if (!clientId) return;
    (async () => {
      try {
        const [formsRes, checkInsRes] = await Promise.all([
          fetchWithAuth("/api/coach/forms"),
          fetchWithAuth(`/api/coach/clients/${clientId}/check-ins`),
        ]);
        if (formsRes.ok) {
          const data = await formsRes.json();
          setAllocationForms(Array.isArray(data) ? data : []);
        }
        if (checkInsRes.ok) {
          const data = await checkInsRes.json();
          setAllocationAssignments(Array.isArray(data) ? data : []);
        }
      } catch {
        // non-fatal
      }
    })();
  }, [clientId, fetchWithAuth]);

  useEffect(() => {
    if (!clientId) return;
    (async () => {
      try {
        const res = await fetchWithAuth(`/api/coach/clients/${clientId}/health-assessment`);
        if (res.ok) {
          const data = await res.json();
          setHealthAssessment({
            formTitle: typeof data.formTitle === "string" ? data.formTitle : "Health Assessment",
            assignment: data.assignment ?? null,
          });
        }
      } catch {
        // non-fatal
      }
    })();
  }, [clientId, fetchWithAuth]);

  const handleAssignCheckIn = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!assignFormId || !assignWeek) return;
    setAssigning(true);
    setAssignError(null);
    try {
      const res = await fetchWithAuth(`/api/coach/clients/${clientId}/assignments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          formId: assignFormId,
          reflectionWeekStart: assignWeek,
          recurring: assignRecurring,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAssignError(data.error ?? "Failed to assign check-in.");
        return;
      }
      setAssignError(null);
      if (assignRecurring && Array.isArray(data.assignmentIds)) {
        const checkInsRes = await fetchWithAuth(`/api/coach/clients/${clientId}/check-ins`);
        if (checkInsRes.ok) {
          const list = await checkInsRes.json();
          setAllocationAssignments(Array.isArray(list) ? list : []);
        }
      } else {
        const newRow = {
          id: data.assignmentId ?? "",
          formTitle: allocationForms.find((f) => f.id === assignFormId)?.title ?? "Check-in",
          formId: assignFormId,
          status: "pending",
          reflectionWeekStart: assignWeek,
          responseId: null,
        };
        setAllocationAssignments((prev) => [newRow, ...prev]);
      }
      setAssignFormId("");
      setAssignWeek("");
      setAssignRecurring(false);
    } finally {
      setAssigning(false);
    }
  };

  // Load payment history when client has a Stripe customer linked
  useEffect(() => {
    if (!clientId || !form.stripeCustomerId) {
      setBillingHistoryInvoices([]);
      return;
    }
    let cancelled = false;
    (async () => {
      setBillingHistoryLoading(true);
      try {
        const res = await fetchWithAuth(`/api/coach/clients/${clientId}/billing/history`);
        if (cancelled) return;
        if (res.ok) {
          const data = await res.json();
          setBillingHistoryInvoices(Array.isArray(data.invoices) ? data.invoices : []);
        } else {
          setBillingHistoryInvoices([]);
        }
      } finally {
        if (!cancelled) setBillingHistoryLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [clientId, form.stripeCustomerId, fetchWithAuth]);

  useEffect(() => {
    if (!clientId || !form.stripeCustomerId) {
      setSubscription(null);
      setPrices([]);
      setChangePriceId("");
      return;
    }
    (async () => {
      try {
        const [subRes, pricesRes] = await Promise.all([
          fetchWithAuth(`/api/coach/clients/${clientId}/billing/subscription`),
          fetchWithAuth("/api/coach/stripe/prices"),
        ]);
        if (subRes.ok) {
          const d = await subRes.json();
          setSubscription(d.subscription ?? null);
        } else {
          setSubscription(null);
        }
        if (pricesRes.ok) {
          const d = await pricesRes.json();
          setPrices(Array.isArray(d.prices) ? d.prices : []);
        } else {
          setPrices([]);
        }
      } catch {
        setSubscription(null);
        setPrices([]);
      }
    })();
  }, [clientId, form.stripeCustomerId, fetchWithAuth]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientId) return;
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const res = await fetchWithAuth(`/api/coach/clients/${clientId}/profile`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          firstName: form.firstName,
          lastName: form.lastName,
          email: form.email,
          phone: form.phone,
          heightCm: form.heightCm.trim() ? Number(form.heightCm) : null,
          dateOfBirth: form.dateOfBirth.trim() || null,
          timezone: form.timezone,
          status: form.status,
          scoringProfile: form.scoringProfile || undefined,
          trafficLightRedMax: form.trafficLightRedMax,
          trafficLightOrangeMax: form.trafficLightOrangeMax,
          programStartDate: form.programStartDate || undefined,
          programDurationWeeks: form.programDurationWeeks ?? undefined,
          checkInFrequency: form.checkInFrequency,
          communicationPreference: form.communicationPreference,
          coachNotes: form.coachNotes,
          // Send null explicitly so clearing the field unlinks Stripe (undefined is omitted from JSON).
          stripeCustomerId: form.stripeCustomerId?.trim() ? form.stripeCustomerId.trim() : null,
          packagePaidAt: form.packagePaidAt || null,
          packageMonths: form.packageMonths ?? null,
          packageFreeWeeks: form.packageFreeWeeks,
          badgeAwardMode: form.badgeAwardMode,
          mealPlanLinks: form.mealPlanLinks,
          mealPlanJson: form.mealPlanJson,
          ...(sendMealPlanEmail ? { sendMealPlanEmail: true } : {}),
        }),
      });
      if (res.status === 401) {
        setAuthError(true);
        return;
      }
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError((data && data.error) || "Save failed.");
        return;
      }
      setProfile(form);
      setSaved(true);
    } finally {
      setSaving(false);
    }
  };

  if (authError) {
    return <AuthErrorRetry onRetry={() => window.location.reload()} />;
  }

  const greenMin = form.trafficLightOrangeMax + 1;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            href={`/coach/clients/${clientId}`}
            className="text-sm text-[var(--color-primary)] hover:underline"
          >
            ← Back to check-ins
          </Link>
          <h1 className="mt-1 text-2xl font-semibold text-[var(--color-text)]">
            Client settings
          </h1>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
            Configure program settings and profile for this client.
          </p>
        </div>
        <Button asChild variant="secondary">
          <Link href={`/coach/clients/${clientId}/progress`}>Progress</Link>
        </Button>
      </div>

      {loading && <p className="text-[var(--color-text-muted)]">Loading…</p>}
      {error && !profile && (
        <p className="text-sm text-[var(--color-error)]" role="alert">{error}</p>
      )}

      {!loading && (profile || !error) && (
        <form onSubmit={handleSubmit} className="space-y-6">
          {error && (
            <p className="text-sm text-[var(--color-error)]" role="alert">{error}</p>
          )}
          {saved && (
            <p className="text-sm text-green-600 dark:text-green-400" role="status">
              Settings saved.
            </p>
          )}

          {/* Resend onboarding – only when client is pending */}
          {form.status === "pending" && (
            <Card className="p-6 border-[var(--color-primary-muted)] bg-[var(--color-primary-subtle)]/30">
              <h2 className="text-lg font-medium text-[var(--color-text)] mb-1">Onboarding invite</h2>
              <p className="text-sm text-[var(--color-text-secondary)] mb-4">
                This client hasn’t set their password yet. Resend the invite email so they can complete sign-up (new link expires in 7 days).
              </p>
              <Button
                type="button"
                variant="primary"
                disabled={resendOnboardingLoading}
                onClick={async () => {
                  setResendOnboardingMessage(null);
                  setResendOnboardingLoading(true);
                  try {
                    const res = await fetchWithAuth(`/api/coach/clients/${clientId}/resend-onboarding`, {
                      method: "POST",
                    });
                    const data = await res.json().catch(() => ({}));
                    if (res.status === 401) {
                      setAuthError(true);
                      return;
                    }
                    if (res.ok) {
                      setResendOnboardingMessage({
                        type: "success",
                        text: "Onboarding email sent. They’ll get a new link (valid 7 days).",
                      });
                    } else {
                      setResendOnboardingMessage({
                        type: "error",
                        text: (data.error as string) || "Failed to send",
                      });
                    }
                  } catch {
                    setResendOnboardingMessage({ type: "error", text: "Request failed" });
                  } finally {
                    setResendOnboardingLoading(false);
                  }
                }}
              >
                {resendOnboardingLoading ? "Sending…" : "Resend onboarding email"}
              </Button>
              {resendOnboardingMessage && (
                <p
                  className={`mt-3 text-sm ${resendOnboardingMessage.type === "success" ? "text-green-600 dark:text-green-400" : "text-[var(--color-error)]"}`}
                  role="status"
                >
                  {resendOnboardingMessage.text}
                </p>
              )}
            </Card>
          )}

          {/* Profile */}
          <Card className="p-6">
            <h2 className="text-lg font-medium text-[var(--color-text)] mb-4">Profile</h2>
            <div className="space-y-4 max-w-lg">
              <Input
                label="First name"
                value={form.firstName}
                onChange={(e) => setForm((p) => ({ ...p, firstName: e.target.value }))}
              />
              <Input
                label="Last name"
                value={form.lastName}
                onChange={(e) => setForm((p) => ({ ...p, lastName: e.target.value }))}
              />
              <Input
                label="Email"
                type="email"
                value={form.email}
                onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
              />
              <Input
                label="Phone"
                value={form.phone}
                onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
              />
              <Input
                label="Height (cm)"
                type="number"
                step="0.1"
                min={100}
                max={250}
                value={form.heightCm}
                onChange={(e) => setForm((p) => ({ ...p, heightCm: e.target.value }))}
                placeholder="e.g. 165"
              />
              <Input
                label="Date of birth"
                type="date"
                value={form.dateOfBirth}
                onChange={(e) => setForm((p) => ({ ...p, dateOfBirth: e.target.value }))}
              />
              <Input
                label="Timezone (e.g. Australia/Perth)"
                value={form.timezone}
                onChange={(e) => setForm((p) => ({ ...p, timezone: e.target.value }))}
              />
              <div>
                <label className="mb-1 block text-sm font-medium text-[var(--color-text)]">Status</label>
                <select
                  value={form.status}
                  onChange={(e) => setForm((p) => ({ ...p, status: e.target.value }))}
                  className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-[var(--color-text)]"
                >
                  <option value="active">Active</option>
                  <option value="pending">Pending</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </div>
            </div>
          </Card>

          {/* Reset password */}
          {form.status !== "pending" && (
            <Card className="p-6">
              <h2 className="text-lg font-medium text-[var(--color-text)] mb-1">Reset password</h2>
              <p className="text-sm text-[var(--color-text-muted)] mb-4">
                Set a new login password for this client. Share it with them securely — they sign in with the email in Profile above.
              </p>
              <div className="space-y-4 max-w-lg">
                <Input
                  label="New password"
                  type="password"
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    setResetPasswordMessage(null);
                  }}
                  minLength={8}
                  placeholder="At least 8 characters"
                  autoComplete="new-password"
                />
                <Input
                  label="Confirm password"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    setResetPasswordMessage(null);
                  }}
                  minLength={8}
                  placeholder="Re-enter the new password"
                  autoComplete="new-password"
                />
              </div>
              <Button
                type="button"
                variant="secondary"
                className="mt-4"
                disabled={resetPasswordLoading || !newPassword || !confirmPassword}
                onClick={async () => {
                  setResetPasswordMessage(null);
                  if (newPassword.length < 8) {
                    setResetPasswordMessage({ type: "error", text: "Password must be at least 8 characters." });
                    return;
                  }
                  if (newPassword !== confirmPassword) {
                    setResetPasswordMessage({ type: "error", text: "Passwords do not match." });
                    return;
                  }
                  setResetPasswordLoading(true);
                  try {
                    const res = await fetchWithAuth(`/api/coach/clients/${clientId}/reset-password`, {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ password: newPassword }),
                    });
                    const data = await res.json().catch(() => ({}));
                    if (res.status === 401) {
                      setAuthError(true);
                      return;
                    }
                    if (res.ok) {
                      setNewPassword("");
                      setConfirmPassword("");
                      setResetPasswordMessage({
                        type: "success",
                        text: data.created
                          ? "Login account created. Share the email and password with your client."
                          : "Password updated. Share the new password with your client.",
                      });
                    } else {
                      setResetPasswordMessage({
                        type: "error",
                        text: (data.error as string) || "Failed to update password",
                      });
                    }
                  } catch {
                    setResetPasswordMessage({ type: "error", text: "Request failed" });
                  } finally {
                    setResetPasswordLoading(false);
                  }
                }}
              >
                {resetPasswordLoading ? "Updating…" : "Update password"}
              </Button>
              {resetPasswordMessage && (
                <p
                  className={`mt-3 text-sm ${resetPasswordMessage.type === "success" ? "text-green-600 dark:text-green-400" : "text-[var(--color-error)]"}`}
                  role="status"
                >
                  {resetPasswordMessage.text}
                </p>
              )}
            </Card>
          )}

          {/* Send check-in reminder email */}
          <Card className="p-6">
            <h2 className="text-lg font-medium text-[var(--color-text)] mb-1">Check-in reminder email</h2>
            <p className="text-sm text-[var(--color-text-muted)] mb-4">
              Send this client an email reminding them to complete their open check-in (e.g. if they’re late). The email goes to the address in Profile above.
            </p>
            <Button
              type="button"
              variant="secondary"
              disabled={reminderLoading || !form.email?.trim()}
              onClick={async () => {
                setReminderMessage(null);
                setReminderLoading(true);
                try {
                  const res = await fetchWithAuth(`/api/coach/clients/${clientId}/send-check-in-reminder`, {
                    method: "POST",
                  });
                  const data = await res.json().catch(() => ({}));
                  if (res.status === 401) {
                    setAuthError(true);
                    return;
                  }
                  if (res.ok) {
                    setReminderMessage({ type: "success", text: "Reminder email sent." });
                  } else {
                    setReminderMessage({ type: "error", text: (data.error as string) || "Failed to send" });
                  }
                } catch {
                  setReminderMessage({ type: "error", text: "Request failed" });
                } finally {
                  setReminderLoading(false);
                }
              }}
            >
              {reminderLoading ? "Sending…" : "Send reminder email"}
            </Button>
            {reminderMessage && (
              <p
                className={`mt-3 text-sm ${reminderMessage.type === "success" ? "text-green-600 dark:text-green-400" : "text-[var(--color-error)]"}`}
                role="alert"
              >
                {reminderMessage.text}
              </p>
            )}
          </Card>

          {/* Health assessment */}
          <Card className="p-6">
            <h2 className="text-lg font-medium text-[var(--color-text)] mb-1">Health assessment</h2>
            <p className="text-sm text-[var(--color-text-muted)] mb-3">
              Send the Detailed Symptom Assessment (Female) by email. The form is linked to this
              client&apos;s account — they must sign in to complete it.
            </p>
            <p className="mb-4 text-sm text-[var(--color-text)]">
              Status:{" "}
              <span className="font-medium">
                {!healthAssessment?.assignment
                  ? "Not sent"
                  : healthAssessment.assignment.status === "completed"
                    ? `Completed${healthAssessment.assignment.completedAt ? ` · ${formatDateDisplay(healthAssessment.assignment.completedAt)}` : ""}`
                    : healthAssessment.assignment.status === "started"
                      ? `In progress${healthAssessment.assignment.startedAt ? ` · started ${formatDateDisplay(healthAssessment.assignment.startedAt)}` : ""}`
                      : `Sent${healthAssessment.assignment.sentAt ? ` · ${formatDateDisplay(healthAssessment.assignment.sentAt)}` : ""}`}
              </span>
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                variant="secondary"
                disabled={healthAssessmentLoading || !form.email?.trim()}
                onClick={async () => {
                  setHealthAssessmentMessage(null);
                  setHealthAssessmentLoading(true);
                  try {
                    const res = await fetchWithAuth(
                      `/api/coach/clients/${clientId}/health-assessment/send`,
                      { method: "POST" }
                    );
                    const data = await res.json().catch(() => ({}));
                    if (res.status === 401) {
                      setAuthError(true);
                      return;
                    }
                    if (res.ok) {
                      setHealthAssessment({
                        formTitle:
                          typeof data.formTitle === "string"
                            ? data.formTitle
                            : healthAssessment?.formTitle || "Health Assessment",
                        assignment: data.assignment ?? null,
                      });
                      setHealthAssessmentMessage({
                        type: "success",
                        text: (data.message as string) || "Health assessment email sent.",
                      });
                    } else {
                      setHealthAssessmentMessage({
                        type: "error",
                        text: (data.error as string) || "Failed to send",
                      });
                    }
                  } catch {
                    setHealthAssessmentMessage({ type: "error", text: "Request failed" });
                  } finally {
                    setHealthAssessmentLoading(false);
                  }
                }}
              >
                {healthAssessmentLoading
                  ? "Sending…"
                  : healthAssessment?.assignment &&
                      healthAssessment.assignment.status !== "completed"
                    ? "Resend email"
                    : "Send Health Assessment"}
              </Button>
              {healthAssessment?.assignment && (
                <Link
                  href={`/coach/clients/${clientId}/health-assessment`}
                  className="inline-flex min-h-[40px] items-center justify-center rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-4 text-sm font-medium text-[var(--color-primary)] hover:bg-[var(--color-primary-subtle)]"
                >
                  {healthAssessment.assignment.status === "completed"
                    ? "View submitted form →"
                    : "View form / progress →"}
                </Link>
              )}
            </div>
            {healthAssessment?.assignment?.status === "completed" && (
              <p className="mt-3 text-sm text-[var(--color-text-muted)]">
                Submitted answers are available on the review page linked above.
              </p>
            )}
            {healthAssessmentMessage && (
              <p
                className={`mt-3 text-sm ${healthAssessmentMessage.type === "success" ? "text-green-600 dark:text-green-400" : "text-[var(--color-error)]"}`}
                role="alert"
              >
                {healthAssessmentMessage.text}
              </p>
            )}
          </Card>

          {/* Check-in allocation */}
          <Card className="p-6">
            <h2 className="text-lg font-medium text-[var(--color-text)] mb-1">Check-in allocation</h2>
            <p className="text-sm text-[var(--color-text-muted)] mb-4">
              Choose a check-in form and the first week this client&apos;s check-ins start (week beginning Monday). After a break, use{" "}
              <Link href={`/coach/clients/${clientId}`} className="text-[var(--color-primary)] hover:underline">
                Resume check-ins
              </Link>{" "}
              on their Check-ins page instead of assigning a full year of backlog.
            </p>
            <div className="flex flex-wrap items-end gap-3 mb-4">
              <div className="min-w-[200px]">
                <label className="mb-1 block text-sm font-medium text-[var(--color-text)]">Form</label>
                <select
                  value={assignFormId}
                  onChange={(e) => setAssignFormId(e.target.value)}
                  className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-sm text-[var(--color-text)]"
                >
                  <option value="">Select form</option>
                  {allocationForms.map((f) => (
                    <option key={f.id} value={f.id}>{f.title ?? f.id}</option>
                  ))}
                </select>
              </div>
              <div className="min-w-[220px]">
                <label className="mb-1 block text-sm font-medium text-[var(--color-text)]">First week check-ins start</label>
                <select
                  value={assignWeek}
                  onChange={(e) => setAssignWeek(e.target.value)}
                  className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-sm text-[var(--color-text)]"
                >
                  <option value="">Select week</option>
                  {allocationWeekOptions.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </div>
              <label className="flex items-center gap-2 text-sm text-[var(--color-text)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={assignRecurring}
                  onChange={(e) => setAssignRecurring(e.target.checked)}
                  className="rounded border-[var(--color-border)]"
                />
                Repeat every week (1 year)
              </label>
              <Button
                type="button"
                onClick={() => handleAssignCheckIn()}
                disabled={!assignFormId || !assignWeek || assigning}
              >
                {assigning
                  ? assignRecurring
                    ? "Assigning 52 weeks…"
                    : "Assigning…"
                  : assignRecurring
                    ? "Assign check-in (52 weeks)"
                    : "Assign check-in"}
              </Button>
            </div>
            {assignError && (
              <p className="text-sm text-[var(--color-error)] mb-4" role="alert">{assignError}</p>
            )}
            {allocationAssignments.length > 0 && (
              <div className="border-t border-[var(--color-border)] pt-4">
                <button
                  type="button"
                  onClick={() => setAssignmentsExpanded((e) => !e)}
                  className="flex w-full items-center justify-between gap-2 rounded-lg py-1 text-left hover:bg-[var(--color-bg)]"
                  aria-expanded={assignmentsExpanded}
                >
                  <span className="text-sm font-medium text-[var(--color-text)]">
                    Current assignments
                    <span className="ml-2 font-normal text-[var(--color-text-muted)]">
                      ({allocationAssignments.length} check-in{allocationAssignments.length !== 1 ? "s" : ""})
                    </span>
                  </span>
                  <span className="text-[var(--color-text-muted)]" aria-hidden>
                    {assignmentsExpanded ? "▼" : "▶"}
                  </span>
                </button>
                {assignmentsExpanded && (
                  <ul className="mt-2 max-h-64 divide-y divide-[var(--color-border)] overflow-y-auto rounded-md border border-[var(--color-border)]">
                    {allocationAssignments.map((a) => (
                      <li key={a.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                        <span className="text-[var(--color-text)]">{a.formTitle}</span>
                        <span className="text-[var(--color-text-muted)]">
                          {a.reflectionWeekStart ? formatDateDisplay(a.reflectionWeekStart) : "—"}
                        </span>
                        <span className="capitalize text-[var(--color-text-muted)]">{a.status}</span>
                        {a.responseId && (
                          <Link
                            href={`/coach/clients/${clientId}/responses/${a.responseId}`}
                            className="text-[var(--color-primary)] hover:underline"
                          >
                            View response
                          </Link>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-2 text-xs text-[var(--color-text-muted)]">
                  <Link href={`/coach/clients/${clientId}`} className="text-[var(--color-primary)] hover:underline">
                    Manage all check-ins →
                  </Link>
                </p>
              </div>
            )}
          </Card>

          {/* Traffic light thresholds */}
          <Card className="p-6">
            <h2 className="text-lg font-medium text-[var(--color-text)] mb-1">Traffic light thresholds</h2>
            <p className="text-sm text-[var(--color-text-muted)] mb-4">
              Set red / orange / green percentage splits for scoring (0–100%). Form-level thresholds override these when set.
            </p>
            <div className="mb-4">
              <label className="mb-1 block text-sm font-medium text-[var(--color-text)]">Scoring profile</label>
              <select
                value={form.scoringProfile}
                onChange={(e) => {
                  const id = e.target.value;
                  const preset = SCORING_PROFILES.find((p) => p.id === id);
                  setForm((p) => ({
                    ...p,
                    scoringProfile: id,
                    ...(preset && preset.id !== "custom" ? { trafficLightRedMax: preset.redMax, trafficLightOrangeMax: preset.orangeMax } : {}),
                  }));
                }}
                className="min-w-[280px] rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-sm text-[var(--color-text)]"
              >
                {SCORING_PROFILES.map((p) => (
                  <option key={p.id} value={p.id}>{p.label}</option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap items-end gap-6">
              <div className="flex items-center gap-2">
                <span className="h-3 w-3 rounded-full bg-red-500 flex-shrink-0" aria-hidden />
                <span className="text-sm text-[var(--color-text)]">Red (0–</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={form.trafficLightRedMax}
                  onChange={(e) => {
                    const v = Math.min(100, Math.max(0, Number(e.target.value) || 0));
                    setForm((p) => ({ ...p, trafficLightRedMax: v, scoringProfile: "custom" }));
                  }}
                  className="w-16 rounded border border-[var(--color-border)] bg-[var(--color-bg)] px-2 py-1 text-sm text-[var(--color-text)]"
                />
                <span className="text-sm text-[var(--color-text-muted)]">%)</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="h-3 w-3 rounded-full bg-amber-500 flex-shrink-0" aria-hidden />
                <span className="text-sm text-[var(--color-text)]">Orange ({form.trafficLightRedMax + 1}–</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={form.trafficLightOrangeMax}
                  onChange={(e) => {
                    const v = Math.min(100, Math.max(0, Number(e.target.value) || 0));
                    setForm((p) => ({ ...p, trafficLightOrangeMax: v, scoringProfile: "custom" }));
                  }}
                  className="w-16 rounded border border-[var(--color-border)] bg-[var(--color-bg)] px-2 py-1 text-sm text-[var(--color-text)]"
                />
                <span className="text-sm text-[var(--color-text-muted)]">%)</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="h-3 w-3 rounded-full bg-green-500 flex-shrink-0" aria-hidden />
                <span className="text-sm text-[var(--color-text)]">Green ({greenMin}–100%)</span>
              </div>
            </div>
          </Card>

          {/* Program details */}
          <Card className="p-6">
            <h2 className="text-lg font-medium text-[var(--color-text)] mb-4">Program details</h2>
            <div className="grid gap-4 sm:grid-cols-2 max-w-lg">
              <div>
                <label className="mb-1 block text-sm font-medium text-[var(--color-text)]">Program start date</label>
                <input
                  type="date"
                  value={form.programStartDate}
                  onChange={(e) => setForm((p) => ({ ...p, programStartDate: e.target.value }))}
                  className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-[var(--color-text)]"
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-[var(--color-text)]">Program duration (weeks)</label>
                <input
                  type="number"
                  min={0}
                  placeholder="e.g. 12"
                  value={form.programDurationWeeks ?? ""}
                  onChange={(e) => setForm((p) => ({ ...p, programDurationWeeks: e.target.value === "" ? null : Number(e.target.value) || 0 }))}
                  className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-[var(--color-text)]"
                />
              </div>
            </div>
          </Card>

          {/* Meal plan links */}
          <Card className="p-6">
            <h2 className="text-lg font-medium text-[var(--color-text)] mb-1">Meal plan</h2>
            <p className="text-sm text-[var(--color-text-muted)] mb-4">
              Add links (name + URL) and they’re added to this client’s list. The client sees them on their dashboard. Click &quot;Save settings&quot; when done.
            </p>

            <div className="mb-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] p-3">
              <h3 className="text-sm font-medium text-[var(--color-text)]">Upload JSON plan for in-app reading</h3>
              <p className="mt-1 text-sm text-[var(--color-text-muted)]">
                Upload one `.json` file and the client can read it inside their profile.
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <input
                  type="file"
                  accept="application/json,.json"
                  onChange={async (e) => {
                    const input = e.currentTarget;
                    const file = e.target.files?.[0];
                    if (!file) return;
                    try {
                      const text = await file.text();
                      const parsed = JSON.parse(text);
                      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
                        setError("Meal plan JSON must be an object.");
                        return;
                      }
                      setForm((p) => ({ ...p, mealPlanJson: parsed as Record<string, unknown> }));
                      setMealPlanJsonDraft(JSON.stringify(parsed, null, 2));
                      setMealPlanJsonEditError(null);
                      setError(null);
                      setSaved(false);
                    } catch {
                      setError("Invalid JSON file. Please upload a valid .json meal plan.");
                    } finally {
                      input.value = "";
                    }
                  }}
                  className="rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-sm text-[var(--color-text)]"
                />
                {form.mealPlanJson && (
                  <>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => setMealPlanPreviewOpen((o) => !o)}
                    >
                      {mealPlanPreviewOpen ? "Hide preview" : "Preview"}
                    </Button>
                  </>
                )}
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    if (mealPlanJsonEditOpen) {
                      setMealPlanJsonEditOpen(false);
                      setMealPlanJsonEditError(null);
                      return;
                    }
                    setMealPlanJsonDraft(
                      form.mealPlanJson
                        ? JSON.stringify(form.mealPlanJson, null, 2)
                        : "{\n  \n}"
                    );
                    setMealPlanJsonEditError(null);
                    setMealPlanJsonEditOpen(true);
                  }}
                >
                  {mealPlanJsonEditOpen ? "Hide JSON editor" : "Edit JSON"}
                </Button>
                {form.mealPlanJson && (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setForm((p) => ({ ...p, mealPlanJson: null }));
                      setMealPlanPreviewOpen(false);
                      setMealPlanJsonEditOpen(false);
                      setMealPlanJsonDraft("");
                      setMealPlanJsonEditError(null);
                    }}
                  >
                    Remove uploaded JSON
                  </Button>
                )}
              </div>
              <p className="mt-2 text-xs text-[var(--color-text-muted)]">
                {form.mealPlanJson ? "JSON plan attached and ready to save." : "No JSON plan uploaded yet."}
              </p>
              {mealPlanJsonEditOpen && (
                <div className="mt-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-elevated)] p-3">
                  <p className="mb-2 text-xs text-[var(--color-text-muted)]">
                    Edit the raw JSON below, then Apply. Save settings still sends it to Firestore.
                  </p>
                  <textarea
                    value={mealPlanJsonDraft}
                    onChange={(e) => {
                      setMealPlanJsonDraft(e.target.value);
                      setMealPlanJsonEditError(null);
                    }}
                    spellCheck={false}
                    className="mb-3 h-[min(40vh,320px)] w-full resize-y rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] p-3 font-mono text-xs text-[var(--color-text)]"
                    aria-label="Meal plan JSON"
                  />
                  {mealPlanJsonEditError && (
                    <p className="mb-2 text-sm text-[var(--color-error)]">{mealPlanJsonEditError}</p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="primary"
                      onClick={() => {
                        try {
                          const parsed = JSON.parse(mealPlanJsonDraft.trim() || "{}");
                          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
                            setMealPlanJsonEditError("Meal plan must be a JSON object (not an array).");
                            return;
                          }
                          setForm((p) => ({ ...p, mealPlanJson: parsed as Record<string, unknown> }));
                          setMealPlanJsonDraft(JSON.stringify(parsed, null, 2));
                          setMealPlanJsonEditError(null);
                          setError(null);
                          setSaved(false);
                        } catch {
                          setMealPlanJsonEditError("Invalid JSON. Fix syntax errors and try again.");
                        }
                      }}
                    >
                      Apply changes
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => {
                        setMealPlanJsonDraft(
                          form.mealPlanJson ? JSON.stringify(form.mealPlanJson, null, 2) : "{\n  \n}"
                        );
                        setMealPlanJsonEditError(null);
                      }}
                    >
                      Reset to last applied
                    </Button>
                  </div>
                </div>
              )}
              {mealPlanPreviewOpen && form.mealPlanJson && (
                <div className="mt-4 max-h-[min(70vh,720px)] overflow-y-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-elevated)] p-4">
                  <p className="mb-3 text-xs text-[var(--color-text-muted)]">
                    Client view (same as /client/profile/meal-plan after you save)
                  </p>
                  <MealPlanViewer plan={form.mealPlanJson} />
                </div>
              )}
            </div>

            {/* Option to email client when saving meal plan */}
            {form.mealPlanLinks.length > 0 && (
              <label className="mb-4 flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={sendMealPlanEmail}
                  onChange={(e) => setSendMealPlanEmail(e.target.checked)}
                  className="rounded border-[var(--color-border)]"
                />
                <span className="text-sm text-[var(--color-text)]">Email client about meal plan when I save</span>
              </label>
            )}

            {/* Assigned list – shown first */}
            <div className="mb-4">
              <h3 className="text-sm font-medium text-[var(--color-text)] mb-2">Assigned meal plans</h3>
              {form.mealPlanLinks.length === 0 ? (
                <p className="text-sm text-[var(--color-text-muted)] py-2">No meal plans yet. Add one below (or pick from the dropdown).</p>
              ) : (
                <ul className="space-y-2">
                  {form.mealPlanLinks.map((link, idx) => (
                    <li key={idx} className="flex items-center justify-between gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2">
                      <div className="min-w-0 flex-1">
                        <span className="font-medium text-[var(--color-text)]">{link.label || "Meal plan"}</span>
                        <a
                          href={link.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="ml-2 text-sm text-[var(--color-primary)] hover:underline truncate block"
                        >
                          {link.url}
                        </a>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setForm((p) => ({
                            ...p,
                            mealPlanLinks: p.mealPlanLinks.filter((_, i) => i !== idx),
                          }))
                        }
                        className="text-sm text-[var(--color-error)] hover:underline"
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Add a link: name + URL → added to list */}
            <h3 className="text-sm font-medium text-[var(--color-text)] mb-2">Add a link</h3>
            <p className="text-sm text-[var(--color-text-muted)] mb-2">Enter a name and URL; it will be added to the list above.</p>
            <div className="flex flex-wrap items-end gap-3 mb-3">
              <input
                type="text"
                placeholder="Name (e.g. Week 1–4 Plan)"
                value={newMealPlanLabel}
                onChange={(e) => setNewMealPlanLabel(e.target.value)}
                className="rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-sm text-[var(--color-text)] w-48"
              />
              <input
                type="url"
                placeholder="https://..."
                value={newMealPlanUrl}
                onChange={(e) => setNewMealPlanUrl(e.target.value)}
                className="rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-sm text-[var(--color-text)] flex-1 min-w-[200px]"
              />
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  const url = newMealPlanUrl.trim();
                  if (!url) return;
                  setForm((p) => ({ ...p, mealPlanLinks: [...p.mealPlanLinks, { label: newMealPlanLabel.trim() || "Meal plan", url }] }));
                  setNewMealPlanLabel("");
                  setNewMealPlanUrl("");
                }}
              >
                Add to list
              </Button>
            </div>

            {/* Predefined dropdown */}
            <div className="pt-3 border-t border-[var(--color-border)]">
              <label htmlFor="predefined-meal-plan" className="mb-1 block text-sm font-medium text-[var(--color-text)]">
                Or pick from Hub Vana plans
              </label>
              <div className="flex flex-wrap items-end gap-3">
                <select
                  id="predefined-meal-plan"
                  value={selectedPredefinedMealPlan}
                  onChange={(e) => setSelectedPredefinedMealPlan(e.target.value)}
                  className="min-w-[220px] rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-sm text-[var(--color-text)]"
                >
                  <option value="">— Select a meal plan —</option>
                  {PREDEFINED_MEAL_PLANS.map((plan, idx) => (
                    <option key={plan.url} value={String(idx)}>
                      {plan.name}
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={selectedPredefinedMealPlan === ""}
                  onClick={() => {
                    const idx = parseInt(selectedPredefinedMealPlan, 10);
                    if (Number.isNaN(idx) || idx < 0 || idx >= PREDEFINED_MEAL_PLANS.length) return;
                    const plan = PREDEFINED_MEAL_PLANS[idx];
                    setForm((p) => ({
                      ...p,
                      mealPlanLinks: [...p.mealPlanLinks, { label: plan.name, url: plan.url }],
                    }));
                    setSelectedPredefinedMealPlan("");
                  }}
                >
                  Add to list
                </Button>
              </div>
            </div>
          </Card>

          {/* Badge approval */}
          <Card className="p-6">
            <h2 className="text-lg font-medium text-[var(--color-text)] mb-1">Badges</h2>
            <p className="text-sm text-[var(--color-text-muted)] mb-4">
              Choose whether this client&apos;s badges are awarded automatically or need your approval first.
              &quot;Use coach default&quot; follows your setting in Coach → Settings.
            </p>
            <div className="max-w-md">
              <label className="mb-1 block text-sm font-medium text-[var(--color-text)]">Badge award mode</label>
              <select
                value={form.badgeAwardMode}
                onChange={(e) =>
                  setForm((p) => ({
                    ...p,
                    badgeAwardMode: e.target.value as ClientBadgeAwardMode,
                  }))
                }
                className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-[var(--color-text)]"
              >
                {(Object.keys(CLIENT_BADGE_AWARD_MODE_LABELS) as ClientBadgeAwardMode[]).map((key) => (
                  <option key={key} value={key}>
                    {CLIENT_BADGE_AWARD_MODE_LABELS[key]}
                  </option>
                ))}
              </select>
            </div>
          </Card>

          {/* Communication settings */}
          <Card className="p-6">
            <h2 className="text-lg font-medium text-[var(--color-text)] mb-4">Communication settings</h2>
            <div className="grid gap-4 sm:grid-cols-2 max-w-lg">
              <div>
                <label className="mb-1 block text-sm font-medium text-[var(--color-text)]">Check-in frequency</label>
                <select
                  value={form.checkInFrequency}
                  onChange={(e) => setForm((p) => ({ ...p, checkInFrequency: e.target.value }))}
                  className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-[var(--color-text)]"
                >
                  <option value="weekly">Weekly</option>
                  <option value="biweekly">Biweekly</option>
                  <option value="monthly">Monthly</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-[var(--color-text)]">Communication preference</label>
                <select
                  value={form.communicationPreference}
                  onChange={(e) => setForm((p) => ({ ...p, communicationPreference: e.target.value }))}
                  className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-[var(--color-text)]"
                >
                  <option value="email">Email</option>
                  <option value="sms">SMS</option>
                  <option value="in_app">In-app</option>
                </select>
              </div>
            </div>
          </Card>

          {/* Coach notes */}
          <Card className="p-6">
            <h2 className="text-lg font-medium text-[var(--color-text)] mb-1">Coach notes</h2>
            <p className="text-sm text-[var(--color-text-muted)] mb-4">
              These notes are only visible to coaches.
            </p>
            <textarea
              value={form.coachNotes}
              onChange={(e) => setForm((p) => ({ ...p, coachNotes: e.target.value }))}
              placeholder="Add notes about this client, their goals, preferences, or any important information…"
              rows={4}
              className="w-full max-w-2xl rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-[var(--color-text)]"
            />
          </Card>

          {/* Billing / Stripe */}
          <Card className="p-6">
            <h2 className="text-lg font-medium text-[var(--color-text)] mb-1">Billing / Stripe</h2>
            {form.stripeCustomerId && (
              <p className="text-sm text-[var(--color-text)] mb-2">
                <span className="font-medium">Time with Vana:</span>{" "}
                {form.firstPaymentAt ? (
                  <>
                    {formatTimeWithVana(form.firstPaymentAt)}
                    <span className="ml-1 text-[var(--color-text-muted)]">(from first Stripe payment)</span>
                  </>
                ) : (
                  <span className="text-[var(--color-text-muted)]">— (recorded after first payment is received)</span>
                )}
              </p>
            )}
            <p className="text-sm text-[var(--color-text-muted)] mb-4">
              Link this client to a Stripe customer so payment status (paid up / failed) can appear on their profile. Paste the Customer ID from Stripe, click Connect to verify, then Save settings.
              To move a client from subscription to paid-in-full, clear the Customer ID (or use Unlink), set the Upfront package below, and Save — this restores portal access.
            </p>
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-[200px] flex-1">
                <label className="mb-1 block text-sm font-medium text-[var(--color-text)]">Stripe Customer ID</label>
                <input
                  type="text"
                  placeholder="cus_..."
                  value={form.stripeCustomerId ?? ""}
                  onChange={(e) => {
                    setForm((p) => ({ ...p, stripeCustomerId: e.target.value.trim() || null }));
                    setConnectResult(null);
                  }}
                  className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-[var(--color-text)] font-mono text-sm"
                />
              </div>
              <Button
                type="button"
                variant="secondary"
                disabled={connectLoading || !(form.stripeCustomerId ?? "").trim()}
                onClick={async () => {
                  const id = (form.stripeCustomerId ?? "").trim();
                  if (!id) return;
                  setConnectLoading(true);
                  setConnectResult(null);
                  try {
                    const res = await fetchWithAuth(`/api/coach/stripe/customer-lookup?customerId=${encodeURIComponent(id)}`);
                    if (res.status === 401) {
                      setAuthError(true);
                      return;
                    }
                    const data = await res.json().catch(() => ({}));
                    if (res.ok) {
                      setConnectResult({ name: data.name ?? null, email: data.email ?? null });
                    } else {
                      setConnectResult({ error: (data && data.error) || "Lookup failed" });
                    }
                  } finally {
                    setConnectLoading(false);
                  }
                }}
              >
                {connectLoading ? "Checking…" : "Connect"}
              </Button>
              {form.stripeCustomerId && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setForm((p) => ({
                      ...p,
                      stripeCustomerId: null,
                      stripeSubscriptionStatus: null,
                      paymentStatus: p.packagePaidAt && p.packageMonths ? "paid" : null,
                    }));
                    setConnectResult(null);
                    setSubscription(null);
                  }}
                >
                  Unlink Stripe
                </Button>
              )}
            </div>
            {connectResult && (
              <div className="mt-3 text-sm">
                {"error" in connectResult ? (
                  <p className="text-[var(--color-error)]">{connectResult.error}</p>
                ) : (
                  <p className="text-[var(--color-text-muted)]">
                    Found: {connectResult.name || "—"} {connectResult.email ? `(${connectResult.email})` : ""}
                  </p>
                )}
              </div>
            )}
            {form.stripeCustomerId && (
              <>
                {(() => {
                  const accountStatus =
                    subscription?.accountStatus ??
                    (form.stripeSubscriptionStatus as "active" | "paused" | "cancelled" | null);
                  return (
                    <div className="mt-3 relative rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-elevated)] p-4 pr-16">
                      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
                        Account status
                      </p>
                      <div className="space-y-1.5">
                        <p className="text-sm text-[var(--color-text-muted)]">
                          Subscription:{" "}
                          {accountStatus === "active" ? (
                            <span className="font-medium text-emerald-700">
                              Active
                              {subscription?.cancelAtPeriodEnd ? " (cancels at period end)" : ""}
                            </span>
                          ) : accountStatus === "paused" ? (
                            <span className="font-medium text-amber-700">Paused</span>
                          ) : accountStatus === "cancelled" ? (
                            <span className="font-medium text-stone-600">Cancelled</span>
                          ) : (
                            <span className="text-[var(--color-text-secondary)]">Unknown</span>
                          )}
                        </p>
                        <p className="text-sm text-[var(--color-text-muted)]">
                          Payment:{" "}
                          {form.paymentStatus === "paid" ? (
                            <span className="font-medium text-emerald-700">Paid up</span>
                          ) : form.paymentStatus === "failed" || form.paymentStatus === "past_due" ? (
                            <span className="font-medium text-rose-700">Failed / past due</span>
                          ) : form.paymentStatus === "canceled" ? (
                            <span className="font-medium text-stone-600">Canceled</span>
                          ) : (
                            <span className="text-[var(--color-text-secondary)]">Not synced yet</span>
                          )}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={syncBillingLoading}
                        onClick={handleSyncBilling}
                        title="Sync from Stripe"
                        aria-label="Sync account status from Stripe"
                        className={`absolute top-3 right-3 flex h-11 w-11 items-center justify-center rounded-full border-2 shadow-sm transition-colors disabled:opacity-60 ${
                          accountStatus === "active"
                            ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:border-emerald-400 hover:bg-emerald-100"
                            : accountStatus === "paused"
                              ? "border-amber-200 bg-amber-50 text-amber-700 hover:border-amber-400 hover:bg-amber-100"
                              : accountStatus === "cancelled"
                                ? "border-stone-200 bg-stone-100 text-stone-600 hover:border-stone-400 hover:bg-stone-200"
                                : "border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text-muted)] hover:border-[var(--color-primary)] hover:text-[var(--color-primary)]"
                        }`}
                      >
                        {syncBillingLoading ? (
                          <RefreshIcon className="h-6 w-6 animate-spin" />
                        ) : accountStatus === "active" ? (
                          <CheckCircleIcon className="h-6 w-6" />
                        ) : accountStatus === "paused" ? (
                          <PauseCircleIcon className="h-6 w-6" />
                        ) : accountStatus === "cancelled" ? (
                          <XCircleIcon className="h-6 w-6" />
                        ) : (
                          <RefreshIcon className="h-6 w-6" />
                        )}
                      </button>
                    </div>
                  );
                })()}
                {subscription?.currentPrice && (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <span className="text-sm text-[var(--color-text-muted)]">Current plan:</span>
                    <span className="text-sm font-medium text-[var(--color-text)]">{subscription.currentPrice.label}</span>
                    <span className="text-sm text-[var(--color-text-muted)]">·</span>
                    <span className="text-sm text-[var(--color-text-muted)]">Change to:</span>
                    <select
                      value={changePriceId}
                      onChange={(e) => setChangePriceId(e.target.value)}
                      className="rounded border border-[var(--color-border)] bg-[var(--color-bg)] px-2 py-1.5 text-sm text-[var(--color-text)]"
                    >
                      <option value="">Select price…</option>
                      {prices
                        .filter((p) => p.id !== subscription.currentPrice.id)
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.label}
                          </option>
                        ))}
                    </select>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={updatePriceLoading || !changePriceId}
                      onClick={async () => {
                        if (!changePriceId) return;
                        setBillingError(null);
                        setUpdatePriceLoading(true);
                        try {
                          const res = await fetchWithAuth(`/api/coach/clients/${clientId}/billing/update-price`, {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ priceId: changePriceId }),
                          });
                          if (res.status === 401) {
                            setAuthError(true);
                            return;
                          }
                          const data = await res.json().catch(() => ({}));
                          if (res.ok) {
                            setBillingError(null);
                            setChangePriceId("");
                            const subRes = await fetchWithAuth(`/api/coach/clients/${clientId}/billing/subscription`);
                            if (subRes.ok) {
                              const d = await subRes.json();
                              setSubscription(d.subscription ?? null);
                            }
                          } else {
                            setBillingError((data && data.error) || "Failed to update price");
                          }
                        } finally {
                          setUpdatePriceLoading(false);
                        }
                      }}
                    >
                      {updatePriceLoading ? "Updating…" : "Update price"}
                    </Button>
                  </div>
                )}
                <p className="mt-2 text-sm text-[var(--color-text-muted)]">
                  If this client has an active subscription, you can pause, resume, or cancel it below.
                </p>
                {billingError && (
                  <p className="mt-2 text-sm text-[var(--color-error)]" role="alert">{billingError}</p>
                )}
                <div className="mt-3 flex flex-wrap items-end gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="text-sm text-[var(--color-text-muted)]">Resume on (optional):</label>
                    <input
                      type="date"
                      value={pauseResumeOn}
                      onChange={(e) => setPauseResumeOn(e.target.value)}
                      className="rounded border border-[var(--color-border)] bg-[var(--color-bg)] px-2 py-1.5 text-sm text-[var(--color-text)]"
                      title="Set a date to auto-resume when pausing"
                    />
                    <span className="text-xs text-[var(--color-text-muted)]">Used when you click Pause</span>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={billingAction !== "idle"}
                    onClick={async () => {
                      setBillingError(null);
                      setBillingAction("pause");
                      try {
                        const body: { resumesAt?: string } = {};
                        if (pauseResumeOn) body.resumesAt = new Date(pauseResumeOn).toISOString();
                        const res = await fetchWithAuth(`/api/coach/clients/${clientId}/billing/pause-subscription`, {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify(body),
                        });
                        if (res.status === 401) {
                          setAuthError(true);
                          return;
                        }
                        const data = await res.json().catch(() => ({}));
                        if (res.ok) {
                          setBillingError(null);
                          await refreshBillingFromStripe();
                        } else {
                          setBillingError((data && data.error) || "Failed to pause");
                        }
                      } finally {
                        setBillingAction("idle");
                      }
                    }}
                  >
                    {billingAction === "pause" ? "Pausing…" : "Pause subscription"}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={billingAction !== "idle"}
                    onClick={async () => {
                      setBillingError(null);
                      setBillingAction("resume");
                      try {
                        const res = await fetchWithAuth(`/api/coach/clients/${clientId}/billing/resume-subscription`, { method: "POST" });
                        if (res.status === 401) {
                          setAuthError(true);
                          return;
                        }
                        const data = await res.json().catch(() => ({}));
                        if (res.ok) {
                          setBillingError(null);
                          await refreshBillingFromStripe();
                        } else {
                          setBillingError((data && data.error) || "Failed to resume");
                        }
                      } finally {
                        setBillingAction("idle");
                      }
                    }}
                  >
                    {billingAction === "resume" ? "Resuming…" : "Resume subscription"}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={billingAction !== "idle"}
                    onClick={async () => {
                      if (!confirm("Cancel this subscription? By default it will cancel at the end of the current billing period. Confirm?")) return;
                      setBillingError(null);
                      setBillingAction("cancel");
                      try {
                        const res = await fetchWithAuth(`/api/coach/clients/${clientId}/billing/cancel-subscription`, {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ cancelAtPeriodEnd: true }),
                        });
                        if (res.status === 401) {
                          setAuthError(true);
                          return;
                        }
                        const data = await res.json().catch(() => ({}));
                        if (res.ok) {
                          setBillingError(null);
                          await refreshBillingFromStripe();
                        } else {
                          setBillingError((data && data.error) || "Failed to cancel");
                        }
                      } finally {
                        setBillingAction("idle");
                      }
                    }}
                  >
                    {billingAction === "cancel" ? "Canceling…" : "Cancel subscription"}
                  </Button>
                </div>
                {/* Payment history (expandable) */}
                <div className="mt-6 border-t border-[var(--color-border)] pt-6">
                  <button
                    type="button"
                    onClick={() => setPaymentHistoryExpanded((e) => !e)}
                    className="flex w-full items-center justify-between gap-2 rounded-lg py-1 text-left hover:bg-[var(--color-bg-elevated)]"
                  >
                    <h3 className="text-base font-medium text-[var(--color-text)]">
                      Payment history
                      {!billingHistoryLoading && billingHistoryInvoices.length > 0 && (
                        <span className="ml-2 text-sm font-normal text-[var(--color-text-muted)]">
                          ({billingHistoryInvoices.length} invoice{billingHistoryInvoices.length !== 1 ? "s" : ""})
                        </span>
                      )}
                    </h3>
                    <span className="text-[var(--color-text-muted)]" aria-hidden>
                      {paymentHistoryExpanded ? "▼" : "▶"}
                    </span>
                  </button>
                  {paymentHistoryExpanded && (
                    <>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm text-[var(--color-text-muted)]">
                          From Stripe. For full report, open Payment from the menu and click the client.
                        </p>
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={billingHistoryLoading}
                          onClick={async () => {
                            if (!clientId) return;
                            setBillingHistoryLoading(true);
                            try {
                              const res = await fetchWithAuth(`/api/coach/clients/${clientId}/billing/history`);
                              if (res.ok) {
                                const data = await res.json();
                                setBillingHistoryInvoices(Array.isArray(data.invoices) ? data.invoices : []);
                              }
                            } finally {
                              setBillingHistoryLoading(false);
                            }
                          }}
                        >
                          {billingHistoryLoading ? "Loading…" : "Refresh"}
                        </Button>
                      </div>
                      {billingHistoryLoading && (
                        <p className="mt-2 text-sm text-[var(--color-text-muted)]">Loading…</p>
                      )}
                      {!billingHistoryLoading && billingHistoryInvoices.length === 0 && (
                        <p className="mt-2 text-sm text-[var(--color-text-muted)]">No invoices yet for this customer.</p>
                      )}
                      {!billingHistoryLoading && billingHistoryInvoices.length > 0 && (
                        <div className="mt-3 overflow-x-auto rounded-lg border border-[var(--color-border)]">
                          <table className="w-full min-w-[500px] text-sm">
                            <thead>
                              <tr className="border-b border-[var(--color-border)] bg-[var(--color-bg-elevated)]">
                                <th className="sticky left-0 z-10 min-w-[90px] bg-[var(--color-bg-elevated)] px-3 py-2 text-left font-medium text-[var(--color-text)] shadow-[4px_0_8px_-2px_rgba(0,0,0,0.06)]">Date</th>
                                <th className="px-3 py-2 text-right font-medium text-[var(--color-text)]">Amount</th>
                                <th className="px-3 py-2 text-left font-medium text-[var(--color-text)]">Status</th>
                                <th className="px-3 py-2 text-right font-medium text-[var(--color-text)]">Invoice</th>
                              </tr>
                            </thead>
                            <tbody>
                              {[...billingHistoryInvoices]
                                .sort((a, b) => (b.created ?? "").localeCompare(a.created ?? ""))
                                .map((inv) => (
                                  <tr key={inv.id} className="group border-b border-[var(--color-border)] last:border-b-0 hover:bg-[var(--color-bg-elevated)]">
                                    <td className="sticky left-0 z-10 min-w-[90px] bg-[var(--color-bg)] px-3 py-2 text-[var(--color-text-muted)] shadow-[4px_0_8px_-2px_rgba(0,0,0,0.06)] group-hover:bg-[var(--color-bg-elevated)]">
                                      {inv.created ? formatDateDisplay(inv.created) : "—"}
                                    </td>
                                    <td className="px-3 py-2 text-right tabular-nums text-[var(--color-text)]">
                                      {formatBillingAmount(inv.amountPaid || inv.amountDue, inv.currency)}
                                    </td>
                                    <td className="px-3 py-2">
                                      <span
                                        className={
                                          inv.paid
                                            ? "text-green-600 dark:text-green-400"
                                            : inv.status === "uncollectible"
                                              ? "text-red-600 dark:text-red-400"
                                              : "text-[var(--color-text-muted)]"
                                        }
                                      >
                                        {inv.status ?? "—"}
                                      </span>
                                    </td>
                                <td className="px-3 py-2 text-right">
                                      <span className="flex items-center justify-end gap-2">
                                        {(inv.status === "uncollectible" || inv.status === "open") && !inv.paid && (
                                          <Button
                                            type="button"
                                            variant="secondary"
                                            disabled={retryingInvoiceId !== null}
                                            onClick={async () => {
                                              if (!clientId) return;
                                              setRetryingInvoiceId(inv.id);
                                              try {
                                                const res = await fetchWithAuth(`/api/coach/clients/${clientId}/billing/retry-invoice`, {
                                                  method: "POST",
                                                  headers: { "Content-Type": "application/json" },
                                                  body: JSON.stringify({ invoiceId: inv.id }),
                                                });
                                                const data = await res.json().catch(() => ({}));
                                                if (res.ok) {
                                                  const histRes = await fetchWithAuth(`/api/coach/clients/${clientId}/billing/history`);
                                                  if (histRes.ok) {
                                                    const h = await histRes.json();
                                                    setBillingHistoryInvoices(Array.isArray(h.invoices) ? h.invoices : []);
                                                  }
                                                } else {
                                                  alert((data && data.error) || "Retry failed");
                                                }
                                              } finally {
                                                setRetryingInvoiceId(null);
                                              }
                                            }}
                                          >
                                            {retryingInvoiceId === inv.id ? "Retrying…" : "Retry payment"}
                                          </Button>
                                        )}
                                        {inv.hostedInvoiceUrl ? (
                                          <a
                                            href={inv.hostedInvoiceUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-[var(--color-primary)] hover:underline"
                                          >
                                            View
                                          </a>
                                        ) : inv.invoicePdf ? (
                                          <a
                                            href={inv.invoicePdf}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-[var(--color-primary)] hover:underline"
                                          >
                                            PDF
                                          </a>
                                        ) : null}
                                        {!inv.hostedInvoiceUrl && !inv.invoicePdf && "—"}
                                      </span>
                                    </td>
                                  </tr>
                                ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </>
            )}
          </Card>

          {/* Upfront package: months + free weeks, expiry auto-calculated */}
          <Card className="p-6">
            <h2 className="text-lg font-medium text-[var(--color-text)] mb-1">Upfront package</h2>
            <p className="text-sm text-[var(--color-text-muted)] mb-4">
              For clients who paid upfront. Set payment date, months and free weeks — expiry is calculated automatically.
            </p>
            <div className="flex flex-wrap items-end gap-6">
              <div>
                <label className="mb-1 block text-sm font-medium text-[var(--color-text)]">Payment date</label>
                <input
                  type="date"
                  value={form.packagePaidAt || ""}
                  onChange={(e) => setForm((p) => ({ ...p, packagePaidAt: e.target.value }))}
                  className="rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-sm text-[var(--color-text)]"
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-[var(--color-text)]">Months</label>
                <select
                  value={form.packageMonths ?? ""}
                  onChange={(e) => setForm((p) => ({ ...p, packageMonths: e.target.value === "" ? null : Number(e.target.value) }))}
                  className="rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-sm text-[var(--color-text)]"
                >
                  <option value="">—</option>
                  {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-[var(--color-text)]">Free weeks</label>
                <input
                  type="number"
                  min={0}
                  max={52}
                  value={form.packageFreeWeeks}
                  onChange={(e) => setForm((p) => ({ ...p, packageFreeWeeks: Math.max(0, Math.min(52, Number(e.target.value) || 0)) }))}
                  className="w-20 rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-sm text-[var(--color-text)]"
                />
              </div>
              <div className="min-w-[140px]">
                <span className="mb-1 block text-sm font-medium text-[var(--color-text-muted)]">Expires</span>
                <p className="text-sm font-medium text-[var(--color-text)]">
                  {form.packagePaidAt && form.packageMonths != null
                    ? formatDateDisplay(
                        (() => {
                          const d = new Date(form.packagePaidAt);
                          if (Number.isNaN(d.getTime())) return "";
                          d.setMonth(d.getMonth() + form.packageMonths!);
                          d.setDate(d.getDate() + form.packageFreeWeeks * 7);
                          return d.toISOString().slice(0, 10);
                        })()
                      )
                    : "—"}
                </p>
              </div>
            </div>
            {(form.packagePaidAt || form.packageMonths != null) && (
              <p className="mt-3 text-sm text-[var(--color-text-muted)]">
                {form.packagePaidAt && form.packageMonths != null
                  ? `Paid ${formatDateDisplay(form.packagePaidAt)} · ${form.packageMonths} month${form.packageMonths !== 1 ? "s" : ""}${form.packageFreeWeeks > 0 ? ` + ${form.packageFreeWeeks} free week${form.packageFreeWeeks !== 1 ? "s" : ""}` : ""}`
                  : form.packagePaidAt
                    ? `Paid ${formatDateDisplay(form.packagePaidAt)}`
                    : ""}
              </p>
            )}
          </Card>

          <div className="flex gap-2">
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? "Saving…" : "Save settings"}
            </Button>
            <Button type="button" variant="secondary" asChild>
              <Link href={`/coach/clients/${clientId}`}>Cancel</Link>
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

function CheckCircleIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
      <path d="M22 4 12 14.01l-3-3" />
    </svg>
  );
}

function PauseCircleIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <path d="M10 15V9" />
      <path d="M14 15V9" />
    </svg>
  );
}

function XCircleIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <path d="m15 9-6 6" />
      <path d="m9 9 6 6" />
    </svg>
  );
}

function RefreshIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
      <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
      <path d="M16 16h5v5" />
    </svg>
  );
}
