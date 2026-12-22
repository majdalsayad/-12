import type {
  FirmMember,
  FirmWorkRule,
  LegalCase,
  LegalDraft,
  TraineeCompetencyScores,
  TraineeDevelopmentGoal,
  TraineeEvaluationReport,
  TraineeExamAnswer,
  TraineeExamQuestion,
  TraineeExamRecord,
  TraineeMessage,
  TraineeMetricsSnapshot,
  TraineeWorkItem,
} from '../types/legal.ts';

export interface CompiledTraineeData {
  traineeUid: string;
  traineeName: string;
  traineeEmail: string;
  roleLabel: string;
  metrics: TraineeMetricsSnapshot;
  recentWorkItemsDigest: string[];
  followedCasesDigest: string[];
  draftsDigest: string[];
  messagesDigest: string[];
  examsDigest: string[];
  workRulesDigest: string[];
}

export function safeParseTraineeJson<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as T;
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

export function parseCompetencyScores(raw?: string): TraineeCompetencyScores {
  return safeParseTraineeJson<TraineeCompetencyScores>(raw, {
    legalDrafting: 0,
    statutoryResearch: 0,
    proceduralDiscipline: 0,
    caseAnalysis: 0,
    reportingQuality: 0,
    overallScore: 0,
  });
}

export function parseDevelopmentPlan(raw?: string): TraineeDevelopmentGoal[] {
  const parsed = safeParseTraineeJson<TraineeDevelopmentGoal[]>(raw, []);
  return Array.isArray(parsed) ? parsed : [];
}

export function parseExamQuestions(raw?: string): TraineeExamQuestion[] {
  const parsed = safeParseTraineeJson<TraineeExamQuestion[]>(raw, []);
  return Array.isArray(parsed) ? parsed : [];
}

export function parseExamAnswers(raw?: string): TraineeExamAnswer[] {
  const parsed = safeParseTraineeJson<TraineeExamAnswer[]>(raw, []);
  return Array.isArray(parsed) ? parsed : [];
}

export function compileTraineePerformanceData(params: {
  trainee: FirmMember;
  workItems: TraineeWorkItem[];
  messages: TraineeMessage[];
  cases: LegalCase[];
  drafts: LegalDraft[];
  exams: TraineeExamRecord[];
  workRules: FirmWorkRule[];
}): CompiledTraineeData {
  const { trainee, workItems, messages, cases, drafts, exams, workRules } = params;
  const todayIso = new Date().toISOString().slice(0, 10);

  const traineeTasks = workItems.filter((w) => w.traineeUid === trainee.uid);
  const completedTasks = traineeTasks.filter((w) => w.status === 'approved').length;
  const inProgressTasks = traineeTasks.filter((w) => w.status === 'in_progress' || w.status === 'assigned').length;
  const submittedTasks = traineeTasks.filter((w) => w.status === 'submitted').length;
  const revisionTasks = traineeTasks.filter((w) => w.status === 'revision_requested').length;
  const overdueTasks = traineeTasks.filter(
    (w) => w.status !== 'approved' && w.dueDate && w.dueDate < todayIso
  ).length;

  const followedCases = cases.filter((c) => c.followUpByUid === trainee.uid);
  const traineeDrafts = drafts.filter((d) => d.createdByUid === trainee.uid);
  const approvedDrafts = traineeDrafts.filter((d) => d.status === 'approved').length;
  const traineeMessages = messages.filter(
    (m) => m.senderUid === trainee.uid || m.traineeUid === trainee.uid
  );

  const traineeExams = exams.filter((ex) => ex.traineeUid === trainee.uid);
  const gradedExams = traineeExams.filter(
    (ex) =>
      (ex.status === 'graded' || ex.status === 'owner_approved') &&
      typeof ex.totalScore === 'number' &&
      ex.maxTotalScore > 0
  );
  const averageExamPercent =
    gradedExams.length > 0
      ? Math.round(
          gradedExams.reduce(
            (sum, ex) => sum + ((ex.totalScore || 0) / Math.max(1, ex.maxTotalScore)) * 100,
            0
          ) / gradedExams.length
        )
      : null;

  const recentWorkItemsDigest = traineeTasks.slice(0, 20).map((w) => {
    const overdueTag =
      w.status !== 'approved' && w.dueDate && w.dueDate < todayIso ? ' [متأخرة]' : '';
    const reportPreview = w.traineeReport
      ? ` | تقرير المتدرب: ${w.traineeReport.slice(0, 180)}`
      : '';
    const feedbackPreview = w.ownerFeedback
      ? ` | ملاحظة المالك: ${w.ownerFeedback.slice(0, 140)}`
      : '';
    return `- [${w.status}] ${w.title}${overdueTag}${w.caseNumber ? ` (قضية ${w.caseNumber})` : ''}${
      w.dueDate ? ` | استحقاق: ${w.dueDate}` : ''
    }${reportPreview}${feedbackPreview}`;
  });

  const followedCasesDigest = followedCases.slice(0, 15).map(
    (c) =>
      `- قضية ${c.caseNumber}: ${c.title} (${c.caseType}) | المحكمة: ${c.court} | الحالة: ${c.status}${
        c.requiredLawyerAction ? ` | المطلوب: ${c.requiredLawyerAction.slice(0, 140)}` : ''
      }`
  );

  const draftsDigest = traineeDrafts.slice(0, 15).map(
    (d) =>
      `- [${d.status}] ${d.docType}: ${d.title} (إصدار ${d.version})${
        d.content ? ` | مقتطف: ${d.content.slice(0, 140)}` : ''
      }`
  );

  const messagesDigest = traineeMessages.slice(0, 15).map(
    (m) => `- ${m.senderName} (${m.priority === 'urgent' ? 'عاجل' : 'عادي'}): ${m.body.slice(0, 180)}`
  );

  const examsDigest = traineeExams.slice(0, 10).map((ex) => {
    const scorePart =
      typeof ex.totalScore === 'number'
        ? ` | الدرجة: ${ex.totalScore}/${ex.maxTotalScore}`
        : '';
    return `- [${ex.status}] ${ex.title} (المحور: ${ex.topic} · ${ex.difficulty})${scorePart}${
      ex.aiOverallFeedback ? ` | تقييم الوكيل: ${ex.aiOverallFeedback.slice(0, 140)}` : ''
    }`;
  });

  const workRulesDigest = workRules
    .filter((r) => r.isActive && (r.audience === 'all' || r.audience === 'lawyers_and_trainees' || r.audience === 'trainees_only'))
    .slice(0, 10)
    .map((r) => `- [${r.enforcement}] ${r.title}: ${r.content.slice(0, 200)}`);

  return {
    traineeUid: trainee.uid,
    traineeName: trainee.displayName,
    traineeEmail: trainee.email,
    roleLabel: trainee.role === 'paralegal' ? 'مساعد قانوني' : 'متدرب قانوني',
    metrics: {
      completedTasks,
      inProgressTasks,
      submittedTasks,
      revisionTasks,
      overdueTasks,
      casesFollowed: followedCases.length,
      draftsCreated: traineeDrafts.length,
      approvedDrafts,
      messagesSent: traineeMessages.filter((m) => m.senderUid === trainee.uid).length,
      examsCompleted: gradedExams.length,
      averageExamPercent,
    },
    recentWorkItemsDigest,
    followedCasesDigest,
    draftsDigest,
    messagesDigest,
    examsDigest,
    workRulesDigest,
  };
}

export function formatTraineeEvaluationForWhatsApp(
  report: Pick<
    TraineeEvaluationReport,
    | 'traineeName'
    | 'periodLabel'
    | 'title'
    | 'executiveSummary'
    | 'ownerRecommendation'
    | 'competencyScoresJson'
    | 'strengths'
    | 'weaknesses'
  >,
  firmName: string
): string {
  const scores = parseCompetencyScores(report.competencyScoresJson);
  const lines: string[] = [
    `*${firmName}*`,
    `*تقرير تقييم وتأهيل متدرب — ${report.traineeName}*`,
    `الفترة: ${report.periodLabel}`,
    `التقييم العام: ${scores.overallScore}/100`,
    '',
    `*الملخص التنفيذي:*`,
    report.executiveSummary,
    '',
    `*محاور الكفاءة:*`,
    `• الصياغة القضائية: ${scores.legalDrafting}/100`,
    `• البحث والتأصيل: ${scores.statutoryResearch}/100`,
    `• الانضباط والمواعيد: ${scores.proceduralDiscipline}/100`,
    `• التحليل والتكييف: ${scores.caseAnalysis}/100`,
    `• جودة التقارير: ${scores.reportingQuality}/100`,
  ];

  if (report.strengths.length > 0) {
    lines.push('', '*نقاط القوة:*');
    report.strengths.slice(0, 4).forEach((s) => lines.push(`✓ ${s}`));
  }

  if (report.weaknesses.length > 0) {
    lines.push('', '*نقاط التطوير المطلوبة:*');
    report.weaknesses.slice(0, 4).forEach((w) => lines.push(`• ${w}`));
  }

  if (report.ownerRecommendation) {
    lines.push('', '*التوصية المرفوعة لمالك المكتب:*', report.ownerRecommendation);
  }

  return lines.join('\n');
}
