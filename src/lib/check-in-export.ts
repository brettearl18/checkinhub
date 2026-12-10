import type { Firestore } from "firebase-admin/firestore";
import {
  buildCheckInFromResponse,
  type QuestionDoc,
  type RawFormResponse,
} from "@/lib/coach-report/check-in-analysis";
import { resolveThresholds } from "@/lib/scoring-utils";
import { toPerthDateString } from "@/lib/perth-date";
import { isInDateRange, isValidYyyyMmDd, toIsoDateTime, toTime } from "@/lib/coach-report/utils";

const IN_CHUNK = 30;

export function validateCheckInExportDateRange(
  from: string,
  to: string
): { ok: true } | { ok: false; error: string } {
  if (!isValidYyyyMmDd(from) || !isValidYyyyMmDd(to)) {
    return { ok: false, error: "from and to must be YYYY-MM-DD" };
  }
  if (from > to) {
    return { ok: false, error: "from must be on or before to" };
  }
  return { ok: true };
}

function csvEscape(value: string | number | null | undefined): string {
  const s = value == null ? "" : String(value);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function padAnon(n: number, width: number): string {
  return String(n).padStart(width, "0");
}

export interface CheckInExportResult {
  csv: string;
  filename: string;
  checkInCount: number;
  rowCount: number;
  anonymousClientCount: number;
}

/**
 * Check-in export for external analysis (e.g. Claude).
 * Opaque Client_NNN / CheckIn_NNN keys, plus client_name for coach mapping.
 * Omits emails, phones, and real Firestore IDs.
 */
export async function buildAnonymizedCheckInCsv(input: {
  db: Firestore;
  coachId: string;
  from: string;
  to: string;
}): Promise<CheckInExportResult> {
  const { db, coachId, from, to } = input;

  const clientsSnap = await db.collection("clients").where("coachId", "==", coachId).get();
  const clientIds = clientsSnap.docs.map((d) => d.id);
  const clientNames = new Map<string, string>(
    clientsSnap.docs.map((d) => {
      const data = d.data();
      const name =
        [data.firstName, data.lastName].filter(Boolean).join(" ").trim() ||
        (typeof data.email === "string" ? data.email : "") ||
        d.id;
      return [d.id, name];
    })
  );

  type RawRow = RawFormResponse & { clientId: string; formId: string };
  const rawRows: RawRow[] = [];

  for (let i = 0; i < clientIds.length; i += IN_CHUNK) {
    const chunk = clientIds.slice(i, i + IN_CHUNK);
    const respSnap = await db.collection("formResponses").where("clientId", "in", chunk).get();
    for (const d of respSnap.docs) {
      const r = d.data();
      const submittedAt = toIsoDateTime(r.submittedAt);
      let dateKey: string | null = null;
      if (submittedAt) {
        const parsed = new Date(submittedAt);
        dateKey = Number.isNaN(parsed.getTime())
          ? submittedAt.slice(0, 10)
          : toPerthDateString(parsed);
      }
      if (!isInDateRange(dateKey, from, to)) continue;

      rawRows.push({
        id: d.id,
        clientId: (r.clientId as string) ?? "",
        formId: (r.formId as string) ?? "",
        formTitle: (r.formTitle as string) ?? "",
        submittedAt,
        score: typeof r.score === "number" ? r.score : 0,
        reviewedByCoach: r.reviewedByCoach === true,
        coachResponded: r.coachResponded === true,
        responses: Array.isArray(r.responses)
          ? (r.responses as Array<{
              questionId: string;
              answer: string | number | string[];
              notes?: string;
            }>).filter((item) => item && typeof item.questionId === "string")
          : [],
      });
    }
  }

  rawRows.sort((a, b) => toTime(b.submittedAt) - toTime(a.submittedAt));

  const uniqueClientIds = [...new Set(rawRows.map((r) => r.clientId).filter(Boolean))].sort();
  const clientWidth = Math.max(3, String(uniqueClientIds.length).length);
  const clientAnon = new Map(
    uniqueClientIds.map((id, idx) => [id, `Client_${padAnon(idx + 1, clientWidth)}`])
  );

  const checkInWidth = Math.max(3, String(rawRows.length).length);
  const checkInAnon = new Map(
    rawRows.map((r, idx) => [r.id, `CheckIn_${padAnon(idx + 1, checkInWidth)}`])
  );

  const formIds = [...new Set(rawRows.map((r) => r.formId).filter(Boolean))];
  const formSnaps = await Promise.all(formIds.map((id) => db.collection("forms").doc(id).get()));
  const questionIdsByForm = new Map<string, string[]>();
  const formThresholds = new Map<string, { redMax?: number; orangeMax?: number }>();
  const allQuestionIds = new Set<string>();

  for (const formSnap of formSnaps) {
    if (!formSnap.exists) continue;
    const data = formSnap.data()!;
    const qIds = (data.questions as string[]) ?? [];
    questionIdsByForm.set(formSnap.id, qIds);
    qIds.forEach((id) => allQuestionIds.add(id));
    const th = data.thresholds as { redMax?: number; orangeMax?: number } | undefined;
    if (th) formThresholds.set(formSnap.id, th);
  }

  // Also collect question IDs that appear only on responses
  for (const row of rawRows) {
    for (const resp of row.responses) {
      if (resp.questionId) allQuestionIds.add(resp.questionId);
    }
  }

  const questionSnaps = await Promise.all(
    [...allQuestionIds].map((id) => db.collection("questions").doc(id).get())
  );
  const questionDocs = new Map<string, QuestionDoc>();
  for (const snap of questionSnaps) {
    if (!snap.exists) continue;
    const d = snap.data()!;
    questionDocs.set(snap.id, {
      id: snap.id,
      text: (d.text as string) ?? snap.id,
      type: d.type as string | undefined,
      options: d.options as QuestionDoc["options"],
      questionWeight: d.questionWeight as number | undefined,
      yesNoWeight: d.yesNoWeight as number | undefined,
      yesIsPositive: d.yesIsPositive as boolean | undefined,
    });
  }

  const headers = [
    "anonymous_client",
    "client_name",
    "check_in_key",
    "submitted_at",
    "form_title",
    "overall_score",
    "overall_band",
    "coach_reviewed",
    "question_text",
    "question_type",
    "answer",
    "notes",
    "question_score",
    "question_band",
  ];

  const lines: string[] = [headers.join(",")];
  let rowCount = 0;

  for (const raw of rawRows) {
    const { redMax, orangeMax } = resolveThresholds({
      formThresholds: formThresholds.get(raw.formId) ?? null,
    });
    const questionIds = questionIdsByForm.get(raw.formId) ?? [];
    const checkIn = buildCheckInFromResponse(raw, questionIds, questionDocs, redMax, orangeMax);
    const anonClient = clientAnon.get(raw.clientId) ?? "Client_unknown";
    const clientName = clientNames.get(raw.clientId) ?? "";
    const checkInKey = checkInAnon.get(raw.id) ?? raw.id;
    const submittedDay = raw.submittedAt
      ? toPerthDateString(new Date(raw.submittedAt))
      : "";
    const reviewed = checkIn.reviewedByCoach || checkIn.coachResponded ? "yes" : "no";

    if (checkIn.answers.length === 0) {
      lines.push(
        [
          anonClient,
          clientName,
          checkInKey,
          submittedDay,
          checkIn.formTitle,
          checkIn.score,
          checkIn.band,
          reviewed,
          "",
          "",
          "",
          "",
          "",
          "",
        ]
          .map(csvEscape)
          .join(",")
      );
      rowCount++;
      continue;
    }

    for (const a of checkIn.answers) {
      lines.push(
        [
          anonClient,
          clientName,
          checkInKey,
          submittedDay,
          checkIn.formTitle,
          checkIn.score,
          checkIn.band,
          reviewed,
          a.questionText,
          a.questionType ?? "",
          a.answer,
          a.notes ?? "",
          a.score ?? "",
          a.band ?? "",
        ]
          .map(csvEscape)
          .join(",")
      );
      rowCount++;
    }
  }

  return {
    csv: lines.join("\n") + "\n",
    filename: `checkins-anonymous-${from}_to_${to}.csv`,
    checkInCount: rawRows.length,
    rowCount,
    anonymousClientCount: uniqueClientIds.length,
  };
}
