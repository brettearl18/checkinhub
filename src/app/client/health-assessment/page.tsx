"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { AuthErrorRetry } from "@/components/client/AuthErrorRetry";
import { HealthAssessmentFields } from "@/components/health-assessment/HealthAssessmentFields";
import { HealthAssessmentReview } from "@/components/health-assessment/HealthAssessmentReview";
import { useApiClient } from "@/lib/api-client";
import type {
  HealthAssessmentAnswers,
  HealthAssessmentAnswerValue,
  HealthAssessmentFormSpec,
} from "@/lib/health-assessment/types";
import { todayPerth } from "@/lib/perth-date";

type Assignment = {
  id: string;
  status: string;
  sentAt: string;
  startedAt: string | null;
  completedAt: string | null;
  responseId: string | null;
};

export default function ClientHealthAssessmentPage() {
  const { fetchWithAuth } = useApiClient();
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<HealthAssessmentFormSpec | null>(null);
  const [formTitle, setFormTitle] = useState("Health Assessment");
  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const [answers, setAnswers] = useState<HealthAssessmentAnswers>({});
  const [sectionIndex, setSectionIndex] = useState(0);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [completed, setCompleted] = useState(false);

  const sections = form?.sections ?? [];
  const isReview = sectionIndex >= sections.length;
  const currentSection = !isReview ? sections[sectionIndex] : null;

  const load = useCallback(async () => {
    setLoading(true);
    setAuthError(false);
    setError(null);
    try {
      const res = await fetchWithAuth(
        "/api/client/health-assessment?includeCompleted=1&includeForm=1"
      );
      if (res.status === 401) {
        setAuthError(true);
        return;
      }
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setError((body as { error?: string }).error || "Could not load assessment");
        return;
      }
      const data = await res.json();
      setForm(data.form as HealthAssessmentFormSpec);
      setFormTitle(typeof data.formTitle === "string" ? data.formTitle : "Health Assessment");
      setAssignment(data.assignment ?? null);

      const prefill = data.prefill || {};
      const existing = (data.response?.answers as HealthAssessmentAnswers) || {};
      const next: HealthAssessmentAnswers = { ...existing };
      if (!next.name) {
        next.name = {
          first_name: prefill.firstName || "",
          last_name: prefill.lastName || "",
        };
      }
      if (!next.email && prefill.email) next.email = prefill.email;
      if (!next.phone_number && prefill.phone) next.phone_number = prefill.phone;
      if (!next.date) next.date = todayPerth();
      setAnswers(next);

      if (data.assignment?.status === "completed" || data.response?.status === "submitted") {
        setCompleted(true);
      } else if (typeof data.response?.sectionProgress === "string") {
        const idx = (data.form?.sections as { key: string }[] | undefined)?.findIndex(
          (s) => s.key === data.response.sectionProgress
        );
        if (idx != null && idx >= 0) setSectionIndex(idx);
      }
    } catch {
      setError("Request failed");
    } finally {
      setLoading(false);
    }
  }, [fetchWithAuth]);

  useEffect(() => {
    void load();
  }, [load]);

  const setAnswer = (key: string, value: HealthAssessmentAnswerValue) => {
    setAnswers((prev) => ({ ...prev, [key]: value }));
    setSaveMessage(null);
  };

  const persistDraft = async (nextSectionKey?: string | null) => {
    setSaving(true);
    setSaveMessage(null);
    try {
      const res = await fetchWithAuth("/api/client/health-assessment", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          answers,
          sectionProgress: nextSectionKey ?? currentSection?.key ?? null,
        }),
      });
      if (res.status === 401) {
        setAuthError(true);
        return false;
      }
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setError((body as { error?: string }).error || "Could not save");
        return false;
      }
      const data = await res.json();
      setAssignment(data.assignment ?? assignment);
      setSaveMessage("Saved");
      return true;
    } catch {
      setError("Could not save");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const uploadSignature = async (dataUrl: string): Promise<string | null> => {
    try {
      const res = await fetchWithAuth("/api/client/health-assessment/signature", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dataUrl }),
      });
      if (!res.ok) return dataUrl;
      const data = await res.json();
      return typeof data.imageUrl === "string" ? data.imageUrl : dataUrl;
    } catch {
      return dataUrl;
    }
  };

  const goNext = async () => {
    const nextIdx = sectionIndex + 1;
    const nextKey = sections[nextIdx]?.key ?? null;
    const ok = await persistDraft(nextKey || currentSection?.key || null);
    if (!ok) return;
    setSectionIndex(nextIdx);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const goBack = () => {
    setSectionIndex((i) => Math.max(0, i - 1));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const submit = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetchWithAuth("/api/client/health-assessment/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers, sectionProgress: null }),
      });
      if (res.status === 401) {
        setAuthError(true);
        return;
      }
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setError((body as { error?: string }).error || "Could not submit");
        return;
      }
      setCompleted(true);
      setAssignment((a) =>
        a
          ? { ...a, status: "completed", completedAt: new Date().toISOString() }
          : a
      );
    } catch {
      setError("Could not submit");
    } finally {
      setSubmitting(false);
    }
  };

  const progressLabel = useMemo(() => {
    if (!sections.length) return "";
    if (isReview) return `Review · ${sections.length} sections`;
    return `Section ${sectionIndex + 1} of ${sections.length}`;
  }, [sections.length, isReview, sectionIndex]);

  if (authError) return <AuthErrorRetry onRetry={load} />;

  if (loading) {
    return (
      <div className="mx-auto max-w-2xl py-12 text-center text-sm text-stone-500">
        Loading health assessment…
      </div>
    );
  }

  if (!assignment) {
    return (
      <div className="mx-auto max-w-2xl space-y-4 py-8">
        <Link href="/client" className="text-sm text-[var(--color-primary)] hover:underline">
          ← Home
        </Link>
        <Card className="vana-card p-8 text-center">
          <h1 className="vana-page-title text-xl">No health assessment waiting</h1>
          <p className="mt-2 text-sm text-stone-600">
            When your coach sends a health assessment, it will appear here and in your email.
          </p>
        </Card>
      </div>
    );
  }

  if (completed || assignment.status === "completed") {
    return (
      <div className="mx-auto max-w-2xl space-y-4 py-8">
        <Link href="/client" className="text-sm text-[var(--color-primary)] hover:underline">
          ← Home
        </Link>
        <Card className="vana-card p-8 text-center">
          <h1 className="vana-page-title text-xl">Assessment submitted</h1>
          <p className="mt-2 text-sm text-stone-600">
            Thank you — your coach can review your {formTitle} now.
          </p>
        </Card>
        <Card className="vana-card p-6">
          <HealthAssessmentReview answers={answers} />
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6 pb-10">
      <div>
        <Link href="/client" className="text-sm text-[var(--color-primary)] hover:underline">
          ← Home
        </Link>
        <h1 className="vana-page-title mt-2 text-2xl">{formTitle}</h1>
        <p className="mt-1 text-sm text-stone-500">{progressLabel}</p>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-stone-200">
          <div
            className="h-full rounded-full bg-[var(--color-primary)] transition-all"
            style={{
              width: `${Math.min(100, ((isReview ? sections.length + 1 : sectionIndex + 1) / (sections.length + 1)) * 100)}%`,
            }}
          />
        </div>
      </div>

      {error && (
        <p className="text-sm text-[var(--color-error)]" role="alert">
          {error}
        </p>
      )}

      <Card className="vana-card p-5 sm:p-6">
        {currentSection && (
          <>
            <h2 className="font-display text-lg font-medium text-stone-800">
              {currentSection.title}
            </h2>
            <p className="mt-1 mb-5 text-sm text-stone-500">
              Tick everything that applies. You can save and continue anytime.
            </p>
            <HealthAssessmentFields
              fields={currentSection.fields}
              answers={answers}
              onChange={setAnswer}
              onSignatureDataUrl={uploadSignature}
            />
          </>
        )}
        {isReview && (
          <>
            <h2 className="font-display text-lg font-medium text-stone-800">Review & submit</h2>
            <p className="mt-1 mb-5 text-sm text-stone-500">
              Check your answers, then submit. You can go back to edit a section.
            </p>
            <HealthAssessmentReview answers={answers} />
          </>
        )}
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button type="button" variant="secondary" disabled={sectionIndex === 0 || saving || submitting} onClick={goBack}>
          Back
        </Button>
        <div className="flex flex-wrap items-center gap-2">
          {saveMessage && <span className="text-xs text-emerald-700">{saveMessage}</span>}
          {!isReview && (
            <>
              <Button
                type="button"
                variant="secondary"
                disabled={saving || submitting}
                onClick={() => void persistDraft(currentSection?.key)}
              >
                {saving ? "Saving…" : "Save"}
              </Button>
              <Button type="button" disabled={saving || submitting} onClick={() => void goNext()}>
                {sectionIndex === sections.length - 1 ? "Review" : "Save & continue"}
              </Button>
            </>
          )}
          {isReview && (
            <Button type="button" disabled={saving || submitting} onClick={() => void submit()}>
              {submitting ? "Submitting…" : "Submit assessment"}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
