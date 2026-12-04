"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { HealthAssessmentFields } from "@/components/health-assessment/HealthAssessmentFields";
import { HealthAssessmentReview } from "@/components/health-assessment/HealthAssessmentReview";
import {
  femaleHealthAssessmentSpec,
  getHealthAssessmentTitle,
} from "@/lib/health-assessment/female-form-spec";
import type {
  HealthAssessmentAnswers,
  HealthAssessmentAnswerValue,
} from "@/lib/health-assessment/types";

/**
 * Local/dev preview of the Female Symptom Assessment (no auth, nothing saved).
 */
export default function HealthAssessmentPreviewPage() {
  const sections = femaleHealthAssessmentSpec.sections;
  const [sectionIndex, setSectionIndex] = useState(0);
  const [answers, setAnswers] = useState<HealthAssessmentAnswers>({});
  const isReview = sectionIndex >= sections.length;
  const current = !isReview ? sections[sectionIndex] : null;

  const progressLabel = useMemo(() => {
    if (isReview) return `Review · ${sections.length} sections`;
    return `Section ${sectionIndex + 1} of ${sections.length}`;
  }, [isReview, sectionIndex, sections.length]);

  const setAnswer = (key: string, value: HealthAssessmentAnswerValue) => {
    setAnswers((prev) => ({ ...prev, [key]: value }));
  };

  return (
    <div className="min-h-screen bg-[#faf7f2] px-4 py-8">
      <div className="mx-auto max-w-2xl space-y-6 pb-10">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-amber-800">
            Preview only — answers are not saved
          </p>
          <h1 className="mt-1 font-display text-2xl font-medium text-stone-800">
            {getHealthAssessmentTitle()}
          </h1>
          <p className="mt-1 text-sm text-stone-500">{progressLabel}</p>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-stone-200">
            <div
              className="h-full rounded-full bg-[#daa450] transition-all"
              style={{
                width: `${Math.min(
                  100,
                  ((isReview ? sections.length + 1 : sectionIndex + 1) /
                    (sections.length + 1)) *
                    100
                )}%`,
              }}
            />
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {sections.map((s, i) => (
              <button
                key={s.key}
                type="button"
                onClick={() => setSectionIndex(i)}
                className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                  i === sectionIndex
                    ? "bg-[#daa450] text-white"
                    : "bg-white text-stone-600 ring-1 ring-stone-200"
                }`}
              >
                {i + 1}. {s.title}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setSectionIndex(sections.length)}
              className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                isReview
                  ? "bg-[#daa450] text-white"
                  : "bg-white text-stone-600 ring-1 ring-stone-200"
              }`}
            >
              Review
            </button>
          </div>
        </div>

        <Card className="border-stone-200 bg-white p-5 shadow-sm sm:p-6">
          {current && (
            <>
              <h2 className="text-lg font-medium text-stone-800">{current.title}</h2>
              <p className="mt-1 mb-5 text-sm text-stone-500">
                This is how the client will see this section.
              </p>
              <HealthAssessmentFields
                fields={current.fields}
                answers={answers}
                onChange={setAnswer}
              />
            </>
          )}
          {isReview && (
            <>
              <h2 className="text-lg font-medium text-stone-800">Review & submit</h2>
              <p className="mt-1 mb-5 text-sm text-stone-500">
                Client review screen (submit disabled in preview).
              </p>
              <HealthAssessmentReview answers={answers} />
            </>
          )}
        </Card>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button
            type="button"
            variant="secondary"
            disabled={sectionIndex === 0}
            onClick={() => setSectionIndex((i) => Math.max(0, i - 1))}
          >
            Back
          </Button>
          {!isReview ? (
            <Button type="button" onClick={() => setSectionIndex((i) => i + 1)}>
              {sectionIndex === sections.length - 1 ? "Review" : "Next section"}
            </Button>
          ) : (
            <Button type="button" disabled>
              Submit (disabled in preview)
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
