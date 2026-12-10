"use client";

import { formatDateDisplay } from "@/lib/format-date";

export interface PhaseOption {
  id: string;
  label: string;
  phaseNumber: number;
  startedOn: string;
  endedOn: string | null;
}

export type PhaseFilterValue = "all" | "current" | string;

interface ClientPhaseFilterProps {
  phases: PhaseOption[];
  value: PhaseFilterValue;
  onChange: (value: PhaseFilterValue) => void;
  /** When true, "All phases" is offered (timeline). Progress often defaults to current. */
  showAll?: boolean;
  className?: string;
}

export function ClientPhaseFilter({
  phases,
  value,
  onChange,
  showAll = true,
  className = "",
}: ClientPhaseFilterProps) {
  if (phases.length < 2) return null;

  const chips: { id: PhaseFilterValue; label: string; hint?: string }[] = [];
  if (showAll) {
    chips.push({ id: "all", label: "All phases" });
  }
  for (const p of phases) {
    const range =
      p.endedOn == null
        ? `${formatDateDisplay(p.startedOn)} – now`
        : `${formatDateDisplay(p.startedOn)} – ${formatDateDisplay(p.endedOn)}`;
    chips.push({
      id: p.id,
      label: p.label,
      hint: range,
    });
  }

  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className}`}>
      <span className="mr-1 text-xs font-medium text-[var(--color-text-muted)]">View:</span>
      {chips.map((c) => {
        const active = value === c.id || (value === "current" && c.id === phases.find((p) => !p.endedOn)?.id);
        return (
          <button
            key={c.id}
            type="button"
            title={c.hint}
            onClick={() => onChange(c.id)}
            className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
              active
                ? "bg-[var(--color-primary)] text-white"
                : "border border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-bg-elevated)]"
            }`}
          >
            {c.label}
          </button>
        );
      })}
    </div>
  );
}
