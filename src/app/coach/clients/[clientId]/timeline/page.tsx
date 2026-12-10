"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { AuthErrorRetry } from "@/components/client/AuthErrorRetry";
import { ProgressTimeline } from "@/components/client/ProgressTimeline";
import {
  ClientPhaseFilter,
  type PhaseFilterValue,
  type PhaseOption,
} from "@/components/coach/ClientPhaseFilter";
import { useApiClient } from "@/lib/api-client";
import type { TimelineWeek } from "@/lib/progress-timeline";
import { coachTimelineLinks } from "@/lib/timeline-links";
import { formatDateDisplay } from "@/lib/format-date";

type BreakGap = { afterWeekStart: string; label: string; from: string; to: string };

export default function CoachClientTimelinePage() {
  const params = useParams();
  const clientId = params?.clientId as string | undefined;
  const { fetchWithAuth } = useApiClient();
  const [clientName, setClientName] = useState("");
  const [weeks, setWeeks] = useState<TimelineWeek[]>([]);
  const [trafficLightRedMax, setTrafficLightRedMax] = useState(40);
  const [trafficLightOrangeMax, setTrafficLightOrangeMax] = useState(70);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [phases, setPhases] = useState<PhaseOption[]>([]);
  const [phaseFilter, setPhaseFilter] = useState<PhaseFilterValue>("all");
  const [breakGaps, setBreakGaps] = useState<BreakGap[]>([]);

  const links = useMemo(() => coachTimelineLinks(clientId ?? ""), [clientId]);

  useEffect(() => {
    if (!clientId) return;
    (async () => {
      setLoading(true);
      setAuthError(false);
      setError(null);
      try {
        const phaseQs = `?phaseId=${encodeURIComponent(phaseFilter)}`;
        const [timelineRes, profileRes] = await Promise.all([
          fetchWithAuth(`/api/coach/clients/${clientId}/progress-timeline${phaseQs}`),
          fetchWithAuth(`/api/coach/clients/${clientId}/profile`),
        ]);
        if (timelineRes.status === 401 || profileRes.status === 401) {
          setAuthError(true);
          return;
        }
        if (!timelineRes.ok) {
          setError("Could not load timeline.");
          return;
        }
        const data = await timelineRes.json();
        setWeeks(Array.isArray(data.weeks) ? data.weeks : []);
        setTrafficLightRedMax(typeof data.trafficLightRedMax === "number" ? data.trafficLightRedMax : 40);
        setTrafficLightOrangeMax(
          typeof data.trafficLightOrangeMax === "number" ? data.trafficLightOrangeMax : 70
        );
        setPhases(Array.isArray(data.phases) ? data.phases : []);
        setBreakGaps(Array.isArray(data.breakGaps) ? data.breakGaps : []);
        if (typeof data.phaseId === "string" && data.phaseId && data.phaseId !== "current") {
          // Keep "all" / concrete ids stable; don't force-switch away from user choice.
          if (phaseFilter !== "all" && phaseFilter !== "current") {
            /* leave */
          }
        }
        if (profileRes.ok) {
          const profile = await profileRes.json();
          const name = [profile.firstName, profile.lastName].filter(Boolean).join(" ");
          setClientName(name || "Client");
        }
      } catch {
        setError("Could not load timeline.");
      } finally {
        setLoading(false);
      }
    })();
  }, [clientId, fetchWithAuth, phaseFilter]);

  const weeksWithBreaks = useMemo(() => {
    if (!breakGaps.length || phaseFilter !== "all") return weeks;
    // Annotate: ProgressTimeline doesn't support gaps natively — show a banner list instead.
    return weeks;
  }, [weeks, breakGaps, phaseFilter]);

  if (!clientId) {
    return <p className="text-[var(--color-text-muted)]">Invalid client.</p>;
  }

  if (authError) {
    return <AuthErrorRetry onRetry={() => window.location.reload()} />;
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            href={`/coach/clients/${clientId}/progress`}
            className="text-sm text-[var(--color-primary)] hover:underline"
          >
            ← Progress dashboard
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold text-[var(--color-text)]">
              Timeline{clientName ? `: ${clientName}` : ""}
            </h1>
          </div>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
            Week-by-week check-ins, measurements, habits, and photos — click any panel to open the detail.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="secondary">
            <Link href={`/coach/clients/${clientId}`}>Check-ins</Link>
          </Button>
          <Button asChild variant="secondary">
            <Link href={`/coach/clients/${clientId}/progress`}>Progress</Link>
          </Button>
        </div>
      </div>

      {phases.length >= 2 && (
        <ClientPhaseFilter
          phases={phases}
          value={phaseFilter}
          onChange={setPhaseFilter}
          showAll
        />
      )}

      {phaseFilter === "all" && breakGaps.length > 0 && (
        <div className="space-y-2">
          {breakGaps.map((g) => (
            <div
              key={`${g.from}-${g.to}`}
              className="rounded-lg border border-dashed border-[var(--color-border)] bg-[var(--color-bg-elevated)] px-3 py-2 text-sm text-[var(--color-text-secondary)]"
            >
              <span className="font-medium text-[var(--color-text)]">{g.label}</span>
              <span className="mt-0.5 block text-xs text-[var(--color-text-muted)]">
                {formatDateDisplay(g.from)} → {formatDateDisplay(g.to)} (no check-ins in this gap)
              </span>
            </div>
          ))}
        </div>
      )}

      {loading && <p className="text-[var(--color-text-muted)]">Loading…</p>}
      {error && !loading && (
        <p className="text-sm text-[var(--color-error)]" role="alert">
          {error}
        </p>
      )}
      {!loading && !error && (
        <ProgressTimeline
          weeks={weeksWithBreaks}
          trafficLightRedMax={trafficLightRedMax}
          trafficLightOrangeMax={trafficLightOrangeMax}
          links={links}
        />
      )}
    </div>
  );
}
