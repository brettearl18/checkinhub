"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { useApiClient } from "@/lib/api-client";
import { formatDateDisplay } from "@/lib/format-date";

function todayPerth(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Australia/Perth" });
}

function defaultFromDate(): string {
  const to = todayPerth();
  const d = new Date(`${to}T12:00:00`);
  d.setDate(d.getDate() - 90);
  return d.toISOString().slice(0, 10);
}

export interface CheckInAnonymousExportModalProps {
  open: boolean;
  onClose: () => void;
  initialDays?: string;
}

export function CheckInAnonymousExportModal({
  open,
  onClose,
  initialDays,
}: CheckInAnonymousExportModalProps) {
  const { fetchWithAuth } = useApiClient();
  const [from, setFrom] = useState(defaultFromDate);
  const [to, setTo] = useState(todayPerth);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const end = todayPerth();
    setTo(end);
    if (initialDays && initialDays !== "all") {
      const days = parseInt(initialDays, 10);
      if (!Number.isNaN(days) && days > 0) {
        const d = new Date(`${end}T12:00:00`);
        d.setDate(d.getDate() - days);
        setFrom(d.toISOString().slice(0, 10));
      } else {
        setFrom(defaultFromDate());
      }
    } else {
      setFrom(defaultFromDate());
    }
    setError(null);
    setSuccess(null);
  }, [open, initialDays]);

  const handleExport = async () => {
    setExporting(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetchWithAuth("/api/coach/check-ins/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ from, to }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError((data as { error?: string }).error ?? "Failed to export check-ins.");
        return;
      }

      const blob = await res.blob();
      const disposition = res.headers.get("Content-Disposition") ?? "";
      const match = /filename="([^"]+)"/.exec(disposition);
      const filename = match?.[1] ?? `checkins-anonymous-${from}_to_${to}.csv`;
      const checkInCount = res.headers.get("X-Check-In-Count");
      const clientCount = res.headers.get("X-Anonymous-Client-Count");

      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);

      const parts: string[] = [`Downloaded ${filename}`];
      if (checkInCount != null) parts.push(`${checkInCount} check-in(s)`);
      if (clientCount != null) parts.push(`${clientCount} anonymised client(s)`);
      setSuccess(
        `${parts.join(" · ")}. Includes names next to Client_NNN — keep private when sharing.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to export check-ins.");
    } finally {
      setExporting(false);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="checkin-export-title"
    >
      <div className="w-full max-w-md rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] p-6 shadow-xl">
        <h2 id="checkin-export-title" className="text-lg font-semibold text-[var(--color-text)]">
          Export check-ins for Claude
        </h2>
        <p className="mt-2 text-sm text-[var(--color-text-secondary)]">
          Downloads a CSV with scores, questions, and answers. Includes{" "}
          <span className="font-medium">Client_001</span> keys plus a{" "}
          <span className="font-medium">client_name</span> column so you can map people. No emails or
          internal IDs. Contains real names — keep the file private.
        </p>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-sm font-medium text-[var(--color-text)]">From</label>
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-sm text-[var(--color-text)]"
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-[var(--color-text)]">To</label>
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-sm text-[var(--color-text)]"
            />
          </div>
        </div>

        <p className="mt-2 text-xs text-[var(--color-text-muted)]">
          Period: {formatDateDisplay(from)} – {formatDateDisplay(to)} (Perth)
        </p>

        {error && (
          <p className="mt-3 rounded-md border border-[var(--color-error)]/30 bg-[var(--color-error)]/10 px-3 py-2 text-sm text-[var(--color-error)]">
            {error}
          </p>
        )}

        {success && (
          <p className="mt-3 rounded-md border border-green-500/30 bg-green-500/10 px-3 py-2 text-sm text-green-700 dark:text-green-400">
            {success}
          </p>
        )}

        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={exporting}>
            Close
          </Button>
          <Button type="button" variant="primary" onClick={handleExport} disabled={exporting}>
            {exporting ? "Exporting…" : "Download CSV"}
          </Button>
        </div>
      </div>
    </div>
  );
}
