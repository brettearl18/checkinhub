"use client";

import Image from "next/image";
import { Input } from "@/components/ui/Input";
import { SignaturePad } from "@/components/health-assessment/SignaturePad";
import type {
  HealthAssessmentAnswers,
  HealthAssessmentAnswerValue,
  HealthAssessmentField,
} from "@/lib/health-assessment/types";

type Props = {
  fields: HealthAssessmentField[];
  answers: HealthAssessmentAnswers;
  disabled?: boolean;
  onChange: (key: string, value: HealthAssessmentAnswerValue) => void;
  onSignatureDataUrl?: (dataUrl: string) => Promise<string | null>;
};

function asString(value: HealthAssessmentAnswerValue): string {
  return typeof value === "string" ? value : "";
}

function asStringArray(value: HealthAssessmentAnswerValue): string[] {
  return Array.isArray(value) ? value.filter((v) => typeof v === "string") : [];
}

function asName(value: HealthAssessmentAnswerValue): { first_name: string; last_name: string } {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return {
      first_name: typeof value.first_name === "string" ? value.first_name : "",
      last_name: typeof value.last_name === "string" ? value.last_name : "",
    };
  }
  return { first_name: "", last_name: "" };
}

export function HealthAssessmentFields({
  fields,
  answers,
  disabled,
  onChange,
  onSignatureDataUrl,
}: Props) {
  return (
    <div className="space-y-6">
      {fields.map((field) => {
        if (field.type === "image") {
          return (
            <div key={field.key} className="space-y-2">
              <p className="text-sm font-medium text-stone-800">{field.label}</p>
              {field.helper_text && (
                <p className="text-xs text-stone-500">{field.helper_text}</p>
              )}
              <div className="overflow-hidden rounded-xl border border-stone-200 bg-white p-3 sm:p-4">
                <Image
                  src="/health-assessment/bristol-stool-chart.jpg"
                  alt="Bristol Stool Chart — Types 1 to 7"
                  width={173}
                  height={373}
                  className="mx-auto h-auto w-full max-w-[280px]"
                  unoptimized
                />
              </div>
            </div>
          );
        }

        if (field.type === "name") {
          const name = asName(answers[field.key]);
          return (
            <div key={field.key} className="space-y-3">
              <p className="text-sm font-medium text-stone-800">{field.label}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  label="First name"
                  value={name.first_name}
                  disabled={disabled}
                  onChange={(e) =>
                    onChange(field.key, { ...name, first_name: e.target.value })
                  }
                />
                <Input
                  label="Last name"
                  value={name.last_name}
                  disabled={disabled}
                  onChange={(e) =>
                    onChange(field.key, { ...name, last_name: e.target.value })
                  }
                />
              </div>
            </div>
          );
        }

        if (field.type === "long_text") {
          return (
            <div key={field.key}>
              <label className="mb-1.5 block text-sm font-medium text-stone-800">
                {field.label}
              </label>
              {field.helper_text && (
                <p className="mb-2 text-xs text-stone-500">{field.helper_text}</p>
              )}
              <textarea
                value={asString(answers[field.key])}
                disabled={disabled}
                rows={4}
                placeholder={field.placeholder || "Type here…"}
                className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-sm text-stone-800 shadow-sm disabled:opacity-60"
                onChange={(e) => onChange(field.key, e.target.value)}
              />
            </div>
          );
        }

        if (field.type === "short_text" || field.type === "email" || field.type === "phone") {
          return (
            <div key={field.key}>
              <Input
                label={field.label}
                type={field.type === "email" ? "email" : field.type === "phone" ? "tel" : "text"}
                value={asString(answers[field.key])}
                disabled={disabled}
                placeholder={field.placeholder}
                onChange={(e) => onChange(field.key, e.target.value)}
              />
              {field.helper_text && (
                <p className="mt-1 text-xs text-stone-500">{field.helper_text}</p>
              )}
            </div>
          );
        }

        if (field.type === "date") {
          return (
            <div key={field.key}>
              <Input
                label={field.label}
                type="date"
                value={asString(answers[field.key])}
                disabled={disabled}
                onChange={(e) => onChange(field.key, e.target.value)}
              />
            </div>
          );
        }

        if (field.type === "single_select") {
          const selected = asString(answers[field.key]);
          return (
            <fieldset key={field.key} className="space-y-2">
              <legend className="text-sm font-medium text-stone-800">{field.label}</legend>
              {field.helper_text && (
                <p className="text-xs text-stone-500">{field.helper_text}</p>
              )}
              <div className="space-y-2">
                {(field.options || []).map((opt) => (
                  <label
                    key={opt.value}
                    className="flex cursor-pointer items-start gap-2 rounded-lg border border-stone-200 bg-white px-3 py-2.5 text-sm text-stone-800"
                  >
                    <input
                      type="radio"
                      className="mt-0.5"
                      name={field.key}
                      value={opt.value}
                      checked={selected === opt.value}
                      disabled={disabled}
                      onChange={() => onChange(field.key, opt.value)}
                    />
                    <span>{opt.label}</span>
                  </label>
                ))}
              </div>
              {field.follow_up && selected && (
                <div className="pt-2">
                  <Input
                    label={field.follow_up.label}
                    value={asString(answers[field.follow_up.key])}
                    disabled={disabled}
                    onChange={(e) => onChange(field.follow_up!.key, e.target.value)}
                  />
                </div>
              )}
            </fieldset>
          );
        }

        if (field.type === "multi_select") {
          const selected = asStringArray(answers[field.key]);
          const otherKey = `${field.key}__other`;
          const hasOther = selected.includes("other") || selected.some((v) => v === "other");
          return (
            <fieldset key={field.key} className="space-y-2">
              <legend className="text-sm font-medium text-stone-800">{field.label}</legend>
              {field.helper_text && (
                <p className="text-xs text-stone-500">{field.helper_text}</p>
              )}
              <div className="grid gap-2 sm:grid-cols-2">
                {(field.options || []).map((opt) => {
                  const checked = selected.includes(opt.value);
                  return (
                    <label
                      key={opt.value}
                      className="flex cursor-pointer items-start gap-2 rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm text-stone-800"
                    >
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        checked={checked}
                        disabled={disabled}
                        onChange={() => {
                          const next = checked
                            ? selected.filter((v) => v !== opt.value)
                            : [...selected, opt.value];
                          onChange(field.key, next);
                        }}
                      />
                      <span>{opt.label}</span>
                    </label>
                  );
                })}
              </div>
              {(field.other_option || hasOther) && (
                <Input
                  label={field.other_option?.label || "Other (please specify)"}
                  value={asString(answers[otherKey])}
                  disabled={disabled}
                  onChange={(e) => onChange(otherKey, e.target.value)}
                />
              )}
            </fieldset>
          );
        }

        if (field.type === "signature") {
          const current = asString(answers[field.key]);
          return (
            <div key={field.key} className="space-y-2">
              <p className="text-sm font-medium text-stone-800">{field.label}</p>
              <SignaturePad
                value={current || null}
                disabled={disabled}
                onChange={async (dataUrl) => {
                  if (!dataUrl) {
                    onChange(field.key, null);
                    return;
                  }
                  if (onSignatureDataUrl) {
                    const uploaded = await onSignatureDataUrl(dataUrl);
                    onChange(field.key, uploaded || dataUrl);
                  } else {
                    onChange(field.key, dataUrl);
                  }
                }}
              />
            </div>
          );
        }

        return null;
      })}
    </div>
  );
}
