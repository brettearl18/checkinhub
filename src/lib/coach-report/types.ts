export interface ReportDateRange {
  from: string;
  to: string;
}

export interface ReportProgressImage {
  id: string;
  imageType: string | null;
  orientation: string | null;
  caption: string | null;
  uploadedAt: string | null;
  reportUrl: string;
}

export interface ReportMeasurement {
  date: string | null;
  bodyWeight: number | null;
  measurements: Record<string, number>;
  isBaseline: boolean;
}

export interface ReportCheckInAnswer {
  questionId: string;
  questionText: string;
  questionType?: string;
  answer: string;
  notes: string | null;
  score: number | null;
  band: "red" | "orange" | "green" | null;
}

export interface ReportCheckIn {
  id: string;
  formTitle: string;
  submittedAt: string | null;
  score: number;
  band: "red" | "orange" | "green";
  reviewedByCoach: boolean;
  coachResponded: boolean;
  answers: ReportCheckInAnswer[];
}

export interface ReportInvestigationItem {
  priority: "high" | "medium" | "low";
  topic: string;
  detail: string;
  relatedCheckInId?: string;
  relatedQuestion?: string;
}

export interface ReportGoal {
  title: string;
  targetValue: number;
  currentValue: number;
  unit: string;
  deadline: string | null;
  status: string;
  progress: number;
}

export interface ReportHabitSummary {
  habitId: string;
  label: string;
  currentStreak: number;
  longestStreak: number;
  daysLogged: number;
  daysGoalMet: number;
  adherencePct: number | null;
}

export interface ReportAchievement {
  id: string;
  name: string;
  emoji: string;
  earnedAt: string | null;
}

export interface ReportClientSection {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  status: string;
  programWeeks: number | null;
  programStartDate: string | null;
  coachNotes: string | null;
  paymentStatus: string | null;
  lastPaymentAt: string | null;
  nextBillingAt: string | null;
  stripeSubscriptionStatus: string | null;
  packageExpiresAt: string | null;
  overdueCount: number;
  avgScore: number | null;
  trendPct: number;
  lastCheckInAt: string | null;
  weightStartKg: number | null;
  weightEndKg: number | null;
  weightDeltaKg: number | null;
  measurements: ReportMeasurement[];
  goals: ReportGoal[];
  checkIns: ReportCheckIn[];
  investigationItems: ReportInvestigationItem[];
  habits: ReportHabitSummary[];
  progressImages: ReportProgressImage[];
  achievements: ReportAchievement[];
  cycleSummary: string | null;
}

export interface ReportRosterSummary {
  totalClients: number;
  activeClients: number;
  pendingClients: number;
  totalOverdue: number;
  avgScore: number | null;
  paidUp: number;
  paymentIssues: number;
  notLinked: number;
}

export interface CoachReportData {
  coachName: string;
  generatedAt: string;
  period: ReportDateRange;
  scope: "client" | "roster";
  rosterSummary?: ReportRosterSummary;
  watchList?: import("./watch-list").WatchListEntry[];
  clients: ReportClientSection[];
}
