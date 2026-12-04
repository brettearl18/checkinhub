"use client";

import {
  getHealthAssessmentSections,
} from "@/lib/health-assessment/female-form-spec";
import { formatDateDisplay } from "@/lib/format-date";
import type {
  HealthAssessmentAnswers,
  HealthAssessmentAnswerValue,
  HealthAssessmentField,
} from "@/lib/health-assessment/types";

function formatAnswer(field: HealthAssessmentField, value: HealthAssessmentAnswerValue): string {
  if (value == null || value === "") return "—";
  if (field.type === "name" && value && typeof value === "object" && !Array.isArray(value)) {
    const name = [value.first_name, value.last_name].filter(Boolean).join(" ").trim();
    return name || "—";
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return "—";
    const labels = new Map((field.options || []).map((o) => [o.value, o.label]));
    return value.map((v) => labels.get(v) || v).join(", ");
  }
  if (typeof value === "string") {
    if (field.type === "single_select") {
      const opt = (field.options || []).find((o) => o.value === value);
      return opt?.label || value;
    }
    if (field.type === "date" && /^\d{4}-\d{2}-\d{2}/.test(value)) {
      return formatDateDisplay(value);
    }
    if (field.type === "signature" && (value.startsWith("http") || value.startsWith("data:"))) {
      return "";
    }
    return value;
  }
  return "—";
}

type Props = {
  answers: HealthAssessmentAnswers;
  emptyLabel?: string;
};

export function HealthAssessmentReview({ answers, emptyLabel = "No answers yet." }: Props) {
  const sections = getHealthAssessmentSections();
  const hasAny = Object.keys(answers || {}).length > 0;
  if (!hasAny) {
    return <p className="text-sm text-stone-500">{emptyLabel}</p>;
  }

  return (
    <div className="space-y-8">
      {sections.map((section) => {
        const fieldsWithAnswers = section.fields.filter((field) => {
          if (field.type === "image") return false;
          const v = answers[field.key];
          if (v == null || v === "") return false;
          if (Array.isArray(v) && v.length === 0) return false;
          return true;
        });
        if (fieldsWithAnswers.length === 0) return null;
        return (
          <section key={section.key}>
            <h3 className="mb-3 border-b border-stone-200 pb-2 font-display text-base font-medium text-stone-800">
              {section.title}
            </h3>
            <dl className="space-y-4">
              {fieldsWithAnswers.map((field) => {
                const value = answers[field.key];
                const other = answers[`${field.key}__other`];
                const followUp =
                  field.follow_up?.key != null ? answers[field.follow_up.key] : null;
                if (field.type === "signature" && typeof value === "string" && value) {
                  return (
                    <div key={field.key}>
                      <dt className="text-xs font-medium uppercase tracking-wide text-stone-500">
                        {field.label}
                      </dt>
                      <dd className="mt-2">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={value}
                          alt="Client signature"
                          className="max-h-40 rounded-lg border border-stone-200 bg-white"
                        />
                      </dd>
                    </div>
                  );
                }
                return (
                  <div key={field.key}>
                    <dt className="text-xs font-medium uppercase tracking-wide text-stone-500">
                      {field.label}
                    </dt>
                    <dd className="mt-1 whitespace-pre-wrap text-sm text-stone-800">
                      {formatAnswer(field, value)}
                      {typeof other === "string" && other.trim() ? (
                        <span className="block text-stone-600">Other: {other}</span>
                      ) : null}
                      {field.follow_up && typeof followUp === "string" && followUp.trim() ? (
                        <span className="mt-1 block text-stone-600">
                          {field.follow_up.label}: {followUp}
                        </span>
                      ) : null}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </section>
        );
      })}
    </div>
  );
}
