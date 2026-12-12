"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { useApiClient } from "@/lib/api-client";
import { normalizeDateOfBirthInput } from "@/lib/client-dob";

const SESSION_SKIP_KEY = "checkinhub.dob-prompt.skipped";

interface Props {
  /** When portal access is limited, do not show. */
  enabled?: boolean;
}

/**
 * Prompts clients who have not saved dateOfBirth after login.
 * "Later" skips for the browser session only; next login shows again.
 */
export function ClientDateOfBirthPromptModal({ enabled = true }: Props) {
  const { fetchWithAuth } = useApiClient();
  const [open, setOpen] = useState(false);
  const [dob, setDob] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const check = useCallback(async () => {
    if (!enabled) return;
    try {
      if (typeof sessionStorage !== "undefined" && sessionStorage.getItem(SESSION_SKIP_KEY) === "1") {
        return;
      }
    } catch {
      /* ignore */
    }
    try {
      const res = await fetchWithAuth("/api/client/setup-status");
      if (!res.ok) return;
      const data = await res.json();
      if (data.hasDateOfBirth !== true) {
        setOpen(true);
      }
    } catch {
      /* ignore */
    }
  }, [enabled, fetchWithAuth]);

  useEffect(() => {
    void check();
  }, [check]);

  const skipForSession = () => {
    try {
      sessionStorage.setItem(SESSION_SKIP_KEY, "1");
    } catch {
      /* ignore */
    }
    setOpen(false);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const normalized = normalizeDateOfBirthInput(dob);
    if (!normalized.ok) {
      setError(normalized.error);
      return;
    }
    setSaving(true);
    try {
      const res = await fetchWithAuth("/api/client/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dateOfBirth: normalized.dateOfBirth }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setError((body as { error?: string }).error ?? "Could not save date of birth.");
        return;
      }
      try {
        sessionStorage.removeItem(SESSION_SKIP_KEY);
      } catch {
        /* ignore */
      }
      setOpen(false);
    } catch {
      setError("Could not save date of birth. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dob-prompt-title"
    >
      <div className="w-full max-w-md rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] p-6 shadow-xl">
        <h2 id="dob-prompt-title" className="text-lg font-semibold text-[var(--color-text)]">
          Add your date of birth
        </h2>
        <p className="mt-2 text-sm text-[var(--color-text-secondary)]">
          Your coach uses this for age-aware coaching and reporting. Enter it once — you can update
          it anytime in Profile.
        </p>
        <form onSubmit={handleSave} className="mt-4 space-y-4">
          <Input
            label="Date of birth"
            type="date"
            required
            value={dob}
            onChange={(e) => setDob(e.target.value)}
            max={new Date().toISOString().slice(0, 10)}
            autoFocus
          />
          {error && (
            <p className="text-sm text-[var(--color-error)]" role="alert">
              {error}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="secondary" onClick={skipForSession} disabled={saving}>
              Later
            </Button>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? "Saving…" : "Save"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
