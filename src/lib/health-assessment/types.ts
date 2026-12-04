/** Health assessment assignment + response types (Female Symptom Assessment v1). */

export const HEALTH_ASSESSMENT_FORM_KEY = "symptom_assessment_female" as const;
export type HealthAssessmentFormKey = typeof HEALTH_ASSESSMENT_FORM_KEY;

export const HEALTH_ASSESSMENT_ASSIGNMENTS = "health_assessment_assignments";
export const HEALTH_ASSESSMENT_RESPONSES = "health_assessment_responses";

export type HealthAssessmentAssignmentStatus = "pending" | "started" | "completed";
export type HealthAssessmentResponseStatus = "draft" | "submitted";

export type HealthAssessmentAnswerValue =
  | string
  | string[]
  | { first_name?: string; last_name?: string }
  | null;

export type HealthAssessmentAnswers = Record<string, HealthAssessmentAnswerValue>;

export type HealthAssessmentFieldType =
  | "name"
  | "date"
  | "email"
  | "phone"
  | "long_text"
  | "short_text"
  | "single_select"
  | "multi_select"
  | "image"
  | "signature";

export type HealthAssessmentOption = {
  value: string;
  label: string;
};

export type HealthAssessmentFollowUp = {
  key: string;
  label: string;
  type: "short_text" | "long_text";
};

export type HealthAssessmentOtherOption = {
  label: string;
  type: "short_text" | "long_text";
};

export type HealthAssessmentField = {
  order: number;
  key: string;
  label: string;
  type: HealthAssessmentFieldType;
  required?: boolean;
  placeholder?: string;
  helper_text?: string;
  scored?: boolean;
  options?: HealthAssessmentOption[];
  subfields?: string[];
  follow_up?: HealthAssessmentFollowUp;
  other_option?: HealthAssessmentOtherOption;
  jotform_format?: string;
  note?: string;
};

export type HealthAssessmentSection = {
  key: string;
  title: string;
  fields: HealthAssessmentField[];
};

export type HealthAssessmentFormSpec = {
  title: string;
  source?: string;
  intro?: string;
  submit_label?: string;
  sections: HealthAssessmentSection[];
};

export type HealthAssessmentAssignmentDoc = {
  clientId: string;
  coachId: string;
  formKey: HealthAssessmentFormKey;
  status: HealthAssessmentAssignmentStatus;
  sentAt: string;
  startedAt?: string | null;
  completedAt?: string | null;
  lastReminderAt?: string | null;
  responseId?: string | null;
  sentByCoachId: string;
  authUid?: string | null;
};

export type HealthAssessmentResponseDoc = {
  assignmentId: string;
  clientId: string;
  coachId: string;
  formKey: HealthAssessmentFormKey;
  status: HealthAssessmentResponseStatus;
  answers: HealthAssessmentAnswers;
  sectionProgress?: string | null;
  updatedAt: string;
  submittedAt?: string | null;
  authUid?: string | null;
};

export type HealthAssessmentStatusPayload = {
  packageEligible: boolean;
  assignment: {
    id: string;
    status: HealthAssessmentAssignmentStatus;
    sentAt: string;
    startedAt: string | null;
    completedAt: string | null;
    responseId: string | null;
  } | null;
  response: {
    id: string;
    status: HealthAssessmentResponseStatus;
    answers: HealthAssessmentAnswers;
    sectionProgress: string | null;
    updatedAt: string;
    submittedAt: string | null;
  } | null;
};
