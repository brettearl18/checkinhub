import rawSpec from "./symptom-assessment-female-form-spec.json";
import {
  HEALTH_ASSESSMENT_FORM_KEY,
  type HealthAssessmentField,
  type HealthAssessmentFormSpec,
  type HealthAssessmentSection,
} from "@/lib/health-assessment/types";

export const FEMALE_HEALTH_ASSESSMENT_FORM_KEY = HEALTH_ASSESSMENT_FORM_KEY;

export const femaleHealthAssessmentSpec = rawSpec as HealthAssessmentFormSpec;

export function getHealthAssessmentSections(): HealthAssessmentSection[] {
  return femaleHealthAssessmentSpec.sections;
}

export function getHealthAssessmentFieldMap(): Map<string, HealthAssessmentField> {
  const map = new Map<string, HealthAssessmentField>();
  for (const section of femaleHealthAssessmentSpec.sections) {
    for (const field of section.fields) {
      map.set(field.key, field);
      if (field.follow_up?.key) {
        map.set(field.follow_up.key, {
          order: field.order,
          key: field.follow_up.key,
          label: field.follow_up.label,
          type: field.follow_up.type,
          required: false,
        });
      }
    }
  }
  return map;
}

export function getHealthAssessmentTitle(): string {
  return femaleHealthAssessmentSpec.title || "Health Assessment";
}

/** Bristol stool chart is a static reference, not a user-upload field. */
export function isStaticImageField(field: HealthAssessmentField): boolean {
  return field.type === "image";
}
