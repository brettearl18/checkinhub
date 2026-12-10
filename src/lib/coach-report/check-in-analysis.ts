import { getPerQuestionScores, getScoreBand, type ScoringQuestion } from "@/lib/check-in-score";
import type { ReportCheckIn, ReportCheckInAnswer, ReportInvestigationItem } from "./types";

export interface QuestionDoc {
  id: string;
  text: string;
  type?: string;
  options?: string[] | Array<{ text: string; weight?: number }>;
  questionWeight?: number;
  yesNoWeight?: number;
  yesIsPositive?: boolean;
}

export interface RawFormResponse {
  id: string;
  formId: string;
  formTitle: string;
  submittedAt: string | null;
  score: number;
  reviewedByCoach: boolean;
  coachResponded: boolean;
  responses: Array<{ questionId: string; answer: string | number | string[]; notes?: string }>;
}

function formatAnswer(answer: unknown): string {
  if (Array.isArray(answer)) return answer.map(String).join(", ");
  if (typeof answer === "number" || typeof answer === "boolean") return String(answer);
  if (typeof answer === "string") return answer.trim() || "—";
  if (answer == null) return "—";
  try {
    return JSON.stringify(answer);
  } catch {
    return String(answer);
  }
}

function questionBand(
  score: number | null,
  redMax: number,
  orangeMax: number
): "red" | "orange" | "green" | null {
  if (score == null) return null;
  return getScoreBand(score, redMax, orangeMax);
}

export function buildCheckInFromResponse(
  raw: RawFormResponse,
  questionIds: string[],
  questionDocs: Map<string, QuestionDoc>,
  redMax: number,
  orangeMax: number
): ReportCheckIn {
  const scoringQuestions: ScoringQuestion[] = questionIds
    .map((id) => questionDocs.get(id))
    .filter((q): q is QuestionDoc => q != null)
    .map((q) => ({
      id: q.id,
      type: q.type,
      options: q.options,
      questionWeight: q.questionWeight,
      yesNoWeight: q.yesNoWeight,
      yesIsPositive: q.yesIsPositive,
    }));

  const perQuestion = getPerQuestionScores(raw.responses, scoringQuestions);
  const answers: ReportCheckInAnswer[] = [];

  for (const qid of questionIds) {
    const q = questionDocs.get(qid);
    const responseItem = raw.responses.find((r) => r.questionId === qid);
    if (!responseItem) continue;
    const qScore = perQuestion[qid] ?? null;
    answers.push({
      questionId: qid,
      questionText: q?.text ?? qid,
      questionType: q?.type,
      answer: formatAnswer(responseItem.answer),
      notes: responseItem.notes?.trim() || null,
      score: qScore,
      band: questionBand(qScore, redMax, orangeMax),
    });
  }

  for (const r of raw.responses) {
    if (answers.some((a) => a.questionId === r.questionId)) continue;
    const q = questionDocs.get(r.questionId);
    answers.push({
      questionId: r.questionId,
      questionText: q?.text ?? r.questionId,
      questionType: q?.type,
      answer: formatAnswer(r.answer),
      notes: r.notes?.trim() || null,
      score: perQuestion[r.questionId] ?? null,
      band: questionBand(perQuestion[r.questionId] ?? null, redMax, orangeMax),
    });
  }

  const score = typeof raw.score === "number" ? Math.round(raw.score) : 0;

  return {
    id: raw.id,
    formTitle: raw.formTitle,
    submittedAt: raw.submittedAt,
    score,
    band: getScoreBand(score, redMax, orangeMax),
    reviewedByCoach: raw.reviewedByCoach,
    coachResponded: raw.coachResponded,
    answers,
  };
}

function isFreeTextQuestion(type: string | undefined): boolean {
  return type === "text" || type === "textarea" || type === "long_text" || !type;
}

export function buildInvestigationItems(input: {
  checkIns: ReportCheckIn[];
  redMax: number;
  orangeMax: number;
  overdueCount: number;
  habitsAdherencePct: number | null;
}): ReportInvestigationItem[] {
  const items: ReportInvestigationItem[] = [];
  const sorted = [...input.checkIns].sort((a, b) =>
    (b.submittedAt ?? "").localeCompare(a.submittedAt ?? "")
  );
  const latest = sorted[0];
  const previous = sorted[1];

  if (input.overdueCount > 0) {
    items.push({
      priority: "high",
      topic: "Overdue check-ins",
      detail: `${input.overdueCount} check-in(s) overdue — follow up on completion and barriers.`,
    });
  }

  for (const checkIn of sorted) {
    if (!checkIn.reviewedByCoach && !checkIn.coachResponded) {
      if (checkIn.band === "red" || checkIn.band === "orange") {
        items.push({
          priority: "high",
          topic: "Unreviewed low-scoring check-in",
          detail: `${checkIn.formTitle} (${checkIn.score}, ${checkIn.band}) on ${checkIn.submittedAt?.slice(0, 10) ?? "unknown date"} — open responses and add coach feedback.`,
          relatedCheckInId: checkIn.id,
        });
      } else if (checkIn === latest) {
        items.push({
          priority: "medium",
          topic: "Latest check-in not reviewed",
          detail: `${checkIn.formTitle} (${checkIn.score}, ${checkIn.band}) — review answers even if score looks fine.`,
          relatedCheckInId: checkIn.id,
        });
      }
    }
  }

  if (latest) {
    const redAnswers = latest.answers.filter((a) => a.band === "red");
    for (const a of redAnswers) {
      items.push({
        priority: "high",
        topic: "Red-flag question (latest check-in)",
        detail: `"${a.questionText}" — answer: "${a.answer}" (score ${a.score ?? "—"}). Dig into root cause and support plan.`,
        relatedCheckInId: latest.id,
        relatedQuestion: a.questionText,
      });
    }

    const orangeAnswers = latest.answers.filter((a) => a.band === "orange");
    if (orangeAnswers.length >= 3) {
      items.push({
        priority: "medium",
        topic: "Multiple amber questions",
        detail: `${orangeAnswers.length} questions in the amber zone on the latest check-in — review patterns across sleep, nutrition, stress, adherence.`,
        relatedCheckInId: latest.id,
      });
    }

    for (const a of latest.answers) {
      if (isFreeTextQuestion(a.questionType) && a.answer && a.answer !== "—") {
        if (latest.band === "red" || latest.band === "orange") {
          items.push({
            priority: "medium",
            topic: "Client's own words need attention",
            detail: `"${a.questionText}": "${a.answer}"`,
            relatedCheckInId: latest.id,
            relatedQuestion: a.questionText,
          });
        }
      }
    }
  }

  if (latest && previous) {
    const prevByQ = new Map(previous.answers.map((a) => [a.questionId, a]));
    for (const a of latest.answers) {
      const prev = prevByQ.get(a.questionId);
      if (a.score != null && prev?.score != null) {
        const drop = prev.score - a.score;
        if (drop >= 20) {
          items.push({
            priority: "high",
            topic: "Sharp drop on a question",
            detail: `"${a.questionText}" fell from ${prev.score} → ${a.score} (${drop} pts). Compare answers: "${prev.answer}" → "${a.answer}".`,
            relatedCheckInId: latest.id,
            relatedQuestion: a.questionText,
          });
        }
      }
    }
  }

  const byQuestion = new Map<string, ReportCheckInAnswer[]>();
  for (const checkIn of sorted) {
    for (const a of checkIn.answers) {
      if (a.band !== "red") continue;
      if (!byQuestion.has(a.questionId)) byQuestion.set(a.questionId, []);
      byQuestion.get(a.questionId)!.push(a);
    }
  }
  for (const [, answers] of byQuestion) {
    if (answers.length >= 2) {
      const qText = answers[0]!.questionText;
      items.push({
        priority: "medium",
        topic: "Recurring struggle",
        detail: `"${qText}" scored red on ${answers.length} check-in(s) in this period — consider programme or habit adjustments.`,
        relatedQuestion: qText,
      });
    }
  }

  if (
    latest?.band === "green" &&
    input.habitsAdherencePct != null &&
    input.habitsAdherencePct < 50
  ) {
    items.push({
      priority: "medium",
      topic: "Score vs habits mismatch",
      detail: `Latest check-in is green (${latest.score}) but habit adherence is ${input.habitsAdherencePct}% — scores may not reflect daily behaviour.`,
      relatedCheckInId: latest.id,
    });
  }

  const priorityOrder = { high: 0, medium: 1, low: 2 };
  const seen = new Set<string>();
  return items
    .filter((item) => {
      const key = `${item.topic}|${item.detail}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority]);
}

export function averageHabitAdherence(
  habits: { daysLogged: number; daysGoalMet: number }[]
): number | null {
  const withData = habits.filter((h) => h.daysLogged > 0);
  if (withData.length === 0) return null;
  const totalLogged = withData.reduce((s, h) => s + h.daysLogged, 0);
  const totalMet = withData.reduce((s, h) => s + h.daysGoalMet, 0);
  return totalLogged > 0 ? Math.round((totalMet / totalLogged) * 100) : null;
}
