"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Card } from "@/components/ui/Card";
import { AuthErrorRetry } from "@/components/client/AuthErrorRetry";
import { HealthAssessmentReview } from "@/components/health-assessment/HealthAssessmentReview";
import { useApiClient } from "@/lib/api-client";
import { formatDateDisplay } from "@/lib/format-date";
import type { HealthAssessmentAnswers } from "@/lib/health-assessment/types";

export default function CoachClientHealthAssessmentPage() {
  const params = useParams();
  const clientId = params.clientId as string;
  const { fetchWithAuth } = useApiClient();
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formTitle, setFormTitle] = useState("Health Assessment");
  const [assignment, setAssignment] = useState<{
    id: string;
    status: string;
    sentAt: string;
    startedAt: string | null;
    completedAt: string | null;
  } | null>(null);
  const [answers, setAnswers] = useState<HealthAssessmentAnswers>({});
  const [submittedAt, setSubmittedAt] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setAuthError(false);
    setError(null);
    try {
      const res = await fetchWithAuth(`/api/coach/clients/${clientId}/health-assessment`);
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
      setFormTitle(typeof data.formTitle === "string" ? data.formTitle : "Health Assessment");
      setAssignment(data.assignment ?? null);
      setAnswers((data.response?.answers as HealthAssessmentAnswers) || {});
      setSubmittedAt(data.response?.submittedAt ?? null);
    } catch {
      setError("Request failed");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId, fetchWithAuth]);

  if (authError) return <AuthErrorRetry onRetry={load} />;

  return (
    <div className="mx-auto max-w-3xl space-y-6 pb-8">
      <div>
        <Link
          href={`/coach/clients/${clientId}/settings`}
          className="text-sm text-[var(--color-primary)] hover:underline"
        >
          ← Client settings
        </Link>
        <h1 className="mt-2 text-2xl font-medium text-[var(--color-text)]">{formTitle}</h1>
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">
          {!assignment
            ? "Not sent yet."
            : assignment.status === "completed"
              ? `Submitted${submittedAt || assignment.completedAt ? ` · ${formatDateDisplay(submittedAt || assignment.completedAt!)}` : ""}`
              : assignment.status === "started"
                ? `In progress${assignment.startedAt ? ` · started ${formatDateDisplay(assignment.startedAt)}` : ""}`
                : `Sent${assignment.sentAt ? ` · ${formatDateDisplay(assignment.sentAt)}` : ""} — waiting for the client`}
        </p>
      </div>

      {loading && (
        <Card className="p-8 text-center text-sm text-[var(--color-text-muted)]">Loading…</Card>
      )}
      {error && (
        <Card className="p-6">
          <p className="text-sm text-[var(--color-error)]">{error}</p>
        </Card>
      )}
      {!loading && !error && (
        <Card className="p-6">
          <HealthAssessmentReview
            answers={answers}
            emptyLabel={
              assignment
                ? "No answers saved yet. The client has not started or has not saved a draft."
                : "Send the assessment from Client Settings when this client has an active package."
            }
          />
        </Card>
      )}
    </div>
  );
}
