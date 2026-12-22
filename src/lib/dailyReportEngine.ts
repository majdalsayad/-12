import {
  CASE_STATUS_LABELS_AR,
  DAILY_REPORT_FOCUS_LABELS_AR,
  DAILY_REPORT_TONE_LABELS_AR,
  ROLE_LABELS_AR,
  TRAINEE_WORK_STATUS_LABELS_AR,
  type AgentLog,
  type AuditLog,
  type DailyReportFocusArea,
  type DailyReportMetricsSnapshot,
  type DailyReportRecord,
  type DailyReportTone,
  type DailyReportTraineeNote,
  type FeePayment,
  type Firm,
  type FirmMember,
  type FirmWorkRule,
  type LegalAppointment,
  type LegalCase,
  type LegalDraft,
  type TraineeMessage,
  type TraineeWorkItem,
} from '../types/legal.ts';
import type { FirmCaseScheduleBundle } from '../services/firmService.ts';

export interface DailyReportCollectorInput {
  firm: Firm;
  members: FirmMember[];
  cases: LegalCase[];
  drafts: LegalDraft[];
  appointments: LegalAppointment[];
  caseSchedules: FirmCaseScheduleBundle;
  traineeWorkItems: TraineeWorkItem[];
  traineeMessages: TraineeMessage[];
  workRules: FirmWorkRule[];
  auditLogs: AuditLog[];
  agentLogs: AgentLog[];
  feePayments?: FeePayment[];
  reportDate: string; // YYYY-MM-DD
  tone: DailyReportTone;
  focusArea: DailyReportFocusArea;
  includeFinancials: boolean;
  ownerDirectives?: string;
  previousReportContent?: string;
  previousOwnerReviewNotes?: string;
}

export interface CompiledDailyReportPayload {
  firmName: string;
  firmCity?: string;
  ownerName?: string;
  reportDate: string;
  tone: DailyReportTone;
  focusArea: DailyReportFocusArea;
  includeFinancials: boolean;
  ownerDirectives?: string;
  previousReportContent?: string;
  previousOwnerReviewNotes?: string;
  metrics: DailyReportMetricsSnapshot;
  activeCasesDigest: string[];
  todayHearingsDigest: string[];
  upcoming48hHearingsDigest: string[];
  todayAppointmentsDigest: string[];
  tasksDigest: string[];
  draftsDigest: string[];
  traineeProfiles: Array<{
    uid: string;
    name: string;
    roleLabel: string;
    completedCount: number;
    inProgressCount: number;
    submittedCount: number;
    revisionCount: number;
    overdueCount: number;
    casesFollowedCount: number;
    recentReportsSummary: string[];
  }>;
  traineeMessagesDigest: string[];
  workRulesDigest: string[];
  auditLogsDigest: string[];
  agentActivityDigest: string[];
  financialDigest: string[];
}

export interface LocalGeneratedDailyReport {
  title: string;
  executiveSummary: string;
  fullContent: string;
  highlights: string[];
  risksAndAlerts: string[];
  tomorrowPriorities: string[];
  traineeSummary: string;
  traineeBreakdown: DailyReportTraineeNote[];
  generatedByMode: 'local';
}

export function extractIsoDate(value: unknown): string {
  if (!value) return '';
  if (typeof value === 'string') {
    const m = value.match(/(\d{4}-\d{2}-\d{2})/);
    return m ? m[1] : '';
  }
  if (typeof value === 'number') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
  }
  if (typeof value === 'object' && value !== null) {
    if ('toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
      return (value as { toDate: () => Date }).toDate().toISOString().slice(0, 10);
    }
    if ('seconds' in value && typeof (value as { seconds: number }).seconds === 'number') {
      return new Date((value as { seconds: number }).seconds * 1000).toISOString().slice(0, 10);
    }
  }
  return '';
}

function addDaysIso(baseIso: string, delta: number): string {
  const d = new Date(`${baseIso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return baseIso;
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

export function compileDailyReportPayload(
  input: DailyReportCollectorInput
): CompiledDailyReportPayload {
  const {
    firm,
    members,
    cases,
    drafts,
    appointments,
    caseSchedules,
    traineeWorkItems,
    traineeMessages,
    workRules,
    auditLogs,
    agentLogs,
    feePayments = [],
    reportDate,
    tone,
    focusArea,
    includeFinancials,
    ownerDirectives,
    previousReportContent,
    previousOwnerReviewNotes,
  } = input;

  const plus2Days = addDaysIso(reportDate, 2);
  const ownerMember = members.find((m) => m.role === 'owner' && m.status === 'active');

  const activeCases = cases.filter((c) => c.status !== 'archived' && c.status !== 'closed');
  const activeCasesDigest = activeCases.slice(0, 35).map((c) => {
    const st = CASE_STATUS_LABELS_AR[c.status] || c.status;
    const follower =
      c.followUpMode === 'trainee' && c.followUpByName
        ? ` | متابعة المتدرب: ${c.followUpByName}`
        : ` | المحامي المسؤول: ${c.leadLawyerName}`;
    return `قضية رقم ${c.caseNumber} (${c.title}) — ${st} — المحكمة: ${c.court}${follower}${
      c.requiredLawyerAction ? ` — الإجراء المطلوب: ${c.requiredLawyerAction}` : ''
    }`;
  });

  const hearingsToday = caseSchedules.hearings.filter(
    (h) => extractIsoDate(h.hearingDate) === reportDate
  );
  const todayHearingsDigest = hearingsToday.map(
    (h) =>
      `جلسة قضية ${h.caseNumber || ''} (${h.caseTitle || ''}) — ${h.court || 'المحكمة'} — الحالة: ${
        h.status === 'completed' ? 'منعقدة' : h.status === 'postponed' ? 'مؤجلة' : 'مجدولة'
      }${h.nextAction ? ` — القرار/الإجراء التالي: ${h.nextAction}` : ''}${
        h.notes ? ` — ملاحظات: ${h.notes}` : ''
      }`
  );

  const upcoming48hHearings = caseSchedules.hearings.filter((h) => {
    const d = extractIsoDate(h.hearingDate);
    return d > reportDate && d <= plus2Days && h.status !== 'completed';
  });
  const upcoming48hHearingsDigest = upcoming48hHearings.map(
    (h) =>
      `[${h.hearingDate}] قضية ${h.caseNumber || ''} (${h.caseTitle || ''}) — ${
        h.court || 'المحكمة'
      }${h.nextAction ? ` — المطلوب: ${h.nextAction}` : ''}`
  );

  const appointmentsToday = appointments.filter((a) => extractIsoDate(a.date) === reportDate);
  const todayAppointmentsDigest = appointmentsToday.map(
    (a) =>
      `${a.title} (${a.startTime || 'غير محدد'}) — المسؤول: ${a.assignedToName} — الحالة: ${
        a.status === 'completed' ? 'مكتمل' : a.status === 'cancelled' ? 'ملغى' : 'مجدول'
      }${a.notes ? ` — ${a.notes.slice(0, 120)}` : ''}`
  );

  const urgentTasks = caseSchedules.tasks.filter(
    (t) => t.status !== 'completed' && (t.priority === 'urgent' || t.priority === 'high')
  );
  const overdueTasks = caseSchedules.tasks.filter((t) => {
    const due = extractIsoDate(t.dueDate);
    return t.status !== 'completed' && due && due < reportDate;
  });
  const completedTasksToday = caseSchedules.tasks.filter(
    (t) => t.status === 'completed' && extractIsoDate(t.updatedAt) === reportDate
  );

  const tasksDigest = [
    ...overdueTasks.map(
      (t) =>
        `[متأخرة منذ ${t.dueDate}] ${t.title} — قضية ${t.caseNumber || ''} — المكلف: ${
          t.assigneeName || 'غير محدد'
        }`
    ),
    ...urgentTasks
      .filter((t) => !overdueTasks.some((o) => o.id === t.id))
      .map(
        (t) =>
          `[عاجلة/مهمة] ${t.title} — قضية ${t.caseNumber || ''} — الاستحقاق: ${
            t.dueDate || 'غير محدد'
          } — المكلف: ${t.assigneeName || 'غير محدد'}`
      ),
    ...completedTasksToday.map(
      (t) =>
        `[منجزة اليوم] ${t.title} — قضية ${t.caseNumber || ''} — المكلف: ${
          t.assigneeName || 'غير محدد'
        }`
    ),
  ].slice(0, 35);

  const draftsUpdatedToday = drafts.filter(
    (d) =>
      extractIsoDate(d.updatedAt) === reportDate || extractIsoDate(d.createdAt) === reportDate
  );
  const pendingDrafts = drafts.filter((d) => d.status === 'draft');
  const draftsDigest = [
    ...draftsUpdatedToday.map(
      (d) =>
        `[تحديث اليوم] ${d.docType}: ${d.title} (إصدار ${d.version}) — ${
          d.status === 'approved' ? 'معتمد' : 'مسودة بانتظار الاعتماد'
        }`
    ),
    ...pendingDrafts
      .filter((d) => !draftsUpdatedToday.some((u) => u.id === d.id))
      .slice(0, 12)
      .map((d) => `[قيد المراجعة] ${d.docType}: ${d.title} (إصدار ${d.version})`),
  ].slice(0, 25);

  // Trainees & Paralegals Breakdown
  const traineeMembers = members.filter(
    (m) => m.status === 'active' && (m.role === 'trainee' || m.role === 'paralegal')
  );

  const traineeProfiles = traineeMembers.map((m) => {
    const myItems = traineeWorkItems.filter((w) => w.traineeUid === m.uid);
    const completedCount = myItems.filter((w) => w.status === 'approved').length;
    const inProgressCount = myItems.filter(
      (w) => w.status === 'assigned' || w.status === 'in_progress'
    ).length;
    const submittedCount = myItems.filter((w) => w.status === 'submitted').length;
    const revisionCount = myItems.filter((w) => w.status === 'revision_requested').length;
    const overdueCount = myItems.filter((w) => {
      const due = extractIsoDate(w.dueDate);
      return w.status !== 'approved' && due && due < reportDate;
    }).length;
    const casesFollowedCount = activeCases.filter(
      (c) => c.followUpMode === 'trainee' && c.followUpByUid === m.uid
    ).length;

    const recentReportsSummary = myItems
      .filter((w) => w.traineeReport && w.traineeReport.trim().length > 0)
      .slice(0, 5)
      .map(
        (w) =>
          `تكليف "${w.title}" (${TRAINEE_WORK_STATUS_LABELS_AR[w.status]}): ${w.traineeReport!
            .trim()
            .slice(0, 220)}`
      );

    return {
      uid: m.uid,
      name: m.displayName,
      roleLabel: ROLE_LABELS_AR[m.role] || m.role,
      completedCount,
      inProgressCount,
      submittedCount,
      revisionCount,
      overdueCount,
      casesFollowedCount,
      recentReportsSummary,
    };
  });

  const traineeMessagesToday = traineeMessages.filter(
    (msg) => extractIsoDate(msg.createdAt) === reportDate
  );
  const traineeMessagesDigest = traineeMessagesToday.slice(0, 20).map(
    (msg) =>
      `${msg.senderName} (${ROLE_LABELS_AR[msg.senderRole] || msg.senderRole}): ${msg.body.slice(
        0,
        180
      )}`
  );

  const workRulesDigest = workRules
    .filter((r) => r.isActive && r.isPinned)
    .slice(0, 10)
    .map((r) => `${r.title}: ${r.content.slice(0, 180)}`);

  const auditLogsToday = auditLogs.filter((l) => extractIsoDate(l.createdAt) === reportDate);
  const auditLogsDigest = auditLogsToday.slice(0, 25).map(
    (l) => `[${l.action}] ${l.details || l.resourceType} (${l.actorEmail || 'عضو المكتب'})`
  );

  const agentLogsToday = agentLogs.filter((a) => extractIsoDate(a.createdAt) === reportDate);
  const agentActivityDigest = agentLogsToday
    .slice(0, 15)
    .map((a) => `وكيل ${a.agentName}: ${a.promptSummary.slice(0, 140)}`);

  const paymentsToday = feePayments.filter(
    (p) => extractIsoDate(p.paymentDate) === reportDate || extractIsoDate(p.createdAt) === reportDate
  );
  const paymentsTodayByCurrency: Record<string, number> = {};
  for (const p of paymentsToday) {
    paymentsTodayByCurrency[p.currency] =
      (paymentsTodayByCurrency[p.currency] || 0) + (Number(p.amount) || 0);
  }
  const financialDigest = includeFinancials
    ? paymentsToday.map(
        (p) =>
          `سند ${p.receiptNumber}: ${p.amount.toLocaleString('en-US')} ${p.currency} — الموكل: ${
            p.clientName
          }${p.agreementTitle ? ` (${p.agreementTitle})` : ''}`
      )
    : [];

  const traineeTasksOverdueCount = traineeWorkItems.filter((w) => {
    const due = extractIsoDate(w.dueDate);
    return w.status !== 'approved' && due && due < reportDate;
  }).length;

  const metrics: DailyReportMetricsSnapshot = {
    reportDate,
    activeCasesCount: activeCases.length,
    hearingsTodayCount: hearingsToday.length,
    upcoming48hHearingsCount: upcoming48hHearings.length,
    urgentTasksCount: urgentTasks.length,
    overdueTasksCount: overdueTasks.length,
    completedTasksTodayCount: completedTasksToday.length,
    draftsUpdatedTodayCount: draftsUpdatedToday.length,
    pendingDraftsCount: pendingDrafts.length,
    appointmentsTodayCount: appointmentsToday.length,
    auditActionsTodayCount: auditLogsToday.length,
    traineesCount: traineeMembers.length,
    traineeTasksAssignedCount: traineeWorkItems.filter(
      (w) => w.status === 'assigned' || w.status === 'in_progress'
    ).length,
    traineeTasksSubmittedCount: traineeWorkItems.filter((w) => w.status === 'submitted').length,
    traineeTasksApprovedCount: traineeWorkItems.filter((w) => w.status === 'approved').length,
    traineeTasksOverdueCount,
    traineeMessagesTodayCount: traineeMessagesToday.length,
    paymentsTodayByCurrency,
  };

  return {
    firmName: firm.name,
    firmCity: firm.city,
    ownerName: ownerMember?.displayName || 'مالك المكتب',
    reportDate,
    tone,
    focusArea,
    includeFinancials,
    ownerDirectives: ownerDirectives?.trim() || undefined,
    previousReportContent: previousReportContent?.trim() || undefined,
    previousOwnerReviewNotes: previousOwnerReviewNotes?.trim() || undefined,
    metrics,
    activeCasesDigest,
    todayHearingsDigest,
    upcoming48hHearingsDigest,
    todayAppointmentsDigest,
    tasksDigest,
    draftsDigest,
    traineeProfiles,
    traineeMessagesDigest,
    workRulesDigest,
    auditLogsDigest,
    agentActivityDigest,
    financialDigest,
  };
}

export function generateDailyReportLocally(
  payload: CompiledDailyReportPayload
): LocalGeneratedDailyReport {
  const m = payload.metrics;

  const traineeBreakdown: DailyReportTraineeNote[] = payload.traineeProfiles.map((tp) => {
    const assessment =
      tp.overdueCount > 0
        ? `يوجد ${tp.overdueCount} تكليف متأخر عن موعد التسليم، مقابل ${tp.completedCount} منجز معتمد و${tp.submittedCount} مسلم للمراجعة.`
        : tp.submittedCount > 0
        ? `انضباط جيد مع تسليم ${tp.submittedCount} عمل ينتظر مراجعة المالك، وإنجاز ${tp.completedCount} تكليف معتمد.`
        : `يتابع ${tp.casesFollowedCount} قضية ولديه ${tp.inProgressCount} تكليف قيد التنفيذ و${tp.completedCount} معتمد.`;
    const recommendation =
      tp.overdueCount > 0
        ? 'متابعة فورية لإنهاء التكليفات المتأخرة خلال 24 ساعة.'
        : tp.submittedCount > 0
        ? 'مراجعة الأعمال المسلمة واعتمادها أو إرسال ملاحظات التعديل.'
        : 'تكليف جديد داعم لمهارات الصياغة والمتابعة القضائية.';

    return {
      traineeUid: tp.uid,
      traineeName: tp.name,
      completedCount: tp.completedCount,
      inProgressCount: tp.inProgressCount,
      submittedCount: tp.submittedCount,
      revisionCount: tp.revisionCount,
      overdueCount: tp.overdueCount,
      casesFollowedCount: tp.casesFollowedCount,
      assessment,
      recommendation,
    };
  });

  const highlights: string[] = [];
  if (m.completedTasksTodayCount > 0) {
    highlights.push(`إنجاز ${m.completedTasksTodayCount} مهمة قضائية وإدارية خلال اليوم.`);
  }
  if (m.draftsUpdatedTodayCount > 0) {
    highlights.push(`إعداد أو تحديث ${m.draftsUpdatedTodayCount} محرر وعريضة قانونية.`);
  }
  if (m.traineeTasksApprovedCount > 0) {
    highlights.push(`اعتماد ${m.traineeTasksApprovedCount} تكليف منجز للمتدربين.`);
  }
  if (m.hearingsTodayCount > 0) {
    highlights.push(`متابعة ${m.hearingsTodayCount} جلسة محكمة مجدولة بتاريخ اليوم.`);
  }
  if (highlights.length === 0) {
    highlights.push(`متابعة سير الملفات النشطة وعددها ${m.activeCasesCount} قضية قيد العمل.`);
  }

  const risksAndAlerts: string[] = [];
  if (m.overdueTasksCount > 0) {
    risksAndAlerts.push(`وجود ${m.overdueTasksCount} مهمة متأخرة عن تاريخ الاستحقاق تتطلب تدخلاً عاجلاً.`);
  }
  if (m.traineeTasksOverdueCount > 0) {
    risksAndAlerts.push(`وجود ${m.traineeTasksOverdueCount} تكليف متدرب متأخر بانتظار الحسم.`);
  }
  if (m.upcoming48hHearingsCount > 0) {
    risksAndAlerts.push(`استعداد إلزامي لعدد ${m.upcoming48hHearingsCount} جلسة محكمة خلال الـ 48 ساعة القادمة.`);
  }
  if (m.pendingDraftsCount > 0) {
    risksAndAlerts.push(`يوجد ${m.pendingDraftsCount} مسودة عريضة/مذكرة بانتظار المراجعة والاعتماد.`);
  }
  if (risksAndAlerts.length === 0) {
    risksAndAlerts.push('لا توجد مخاطر حرجة أو مهام متأخرة مسجلة في بيانات اليوم.');
  }

  const tomorrowPriorities: string[] = [];
  if (m.upcoming48hHearingsCount > 0) {
    tomorrowPriorities.push('مراجعة ملفات وأسانيد الجلسات المحددة خلال الـ 48 ساعة القادمة.');
  }
  if (m.traineeTasksSubmittedCount > 0) {
    tomorrowPriorities.push(`فحص واعتماد ${m.traineeTasksSubmittedCount} عمل مرفوع من المتدربين.`);
  }
  if (m.overdueTasksCount > 0) {
    tomorrowPriorities.push('إغلاق المهام المتأخرة وإعادة توزيع الأولويات على فريق العمل.');
  }
  if (m.pendingDraftsCount > 0) {
    tomorrowPriorities.push('استكمال مراجعة المسودات القانونية المفتوحة واعتماد الصالح منها للتقديم.');
  }
  if (tomorrowPriorities.length === 0) {
    tomorrowPriorities.push('تحديث ملفات القضايا النشطة ومراجعة المواعيد الإجرائية القادمة.');
  }

  const traineeSummary =
    traineeBreakdown.length === 0
      ? 'لا يوجد متدربون أو مساعدون قانونيون نشطون مسجلون حالياً في قائمة المكتب.'
      : `يضم الفريق ${traineeBreakdown.length} من المتدربين والمساعدين القانونيين: إجمالي التكليفات قيد التنفيذ (${m.traineeTasksAssignedCount})، المسلمة للمراجعة (${m.traineeTasksSubmittedCount})، المعتمدة (${m.traineeTasksApprovedCount})، والمتأخرة (${m.traineeTasksOverdueCount}).`;

  const executiveSummary = `يرفع هذا التقرير اليومي إلى ${payload.ownerName || 'مالك المكتب'} بشأن أعمال "${payload.firmName}" ليوم ${payload.reportDate}. بلغ عدد القضايا النشطة ${m.activeCasesCount} قضية، مع ${m.hearingsTodayCount} جلسة اليوم و${m.upcoming48hHearingsCount} جلسة خلال 48 ساعة، و${m.draftsUpdatedTodayCount} محرر محدث اليوم. وعلى صعيد المتدربين، هناك ${m.traineeTasksSubmittedCount} عمل بانتظار الاعتماد و${m.traineeTasksOverdueCount} متأخر.`;

  const lines: string[] = [
    `بسم الله الرحمن الرحيم`,
    `التقرير اليومي الرسمي لعمل المكتب والمتدربين`,
    `المكتب: ${payload.firmName}${payload.firmCity ? ` — ${payload.firmCity}` : ''}`,
    `التاريخ: ${payload.reportDate}`,
    `مرفوع إلى: ${payload.ownerName || 'الأستاذ مالك المكتب'} الموقر`,
    `نمط الصياغة: ${DAILY_REPORT_TONE_LABELS_AR[payload.tone]} | التركيز: ${DAILY_REPORT_FOCUS_LABELS_AR[payload.focusArea]}`,
    ``,
    `الملخص التنفيذي:`,
    executiveSummary,
    ``,
    `أولاً: مؤشرات الأداء اليومية بالأرقام`,
    `- القضايا النشطة قيد المتابعة: ${m.activeCasesCount}`,
    `- جلسات اليوم: ${m.hearingsTodayCount} | جلسات خلال 48 ساعة: ${m.upcoming48hHearingsCount}`,
    `- المواعيد اليومية المسجلة: ${m.appointmentsTodayCount}`,
    `- المهام المنجزة اليوم: ${m.completedTasksTodayCount} | العاجلة: ${m.urgentTasksCount} | المتأخرة: ${m.overdueTasksCount}`,
    `- المحررات المحدثة اليوم: ${m.draftsUpdatedTodayCount} | المسودات بانتظار الاعتماد: ${m.pendingDraftsCount}`,
    `- عمليات سجل النشاط اليوم: ${m.auditActionsTodayCount}`,
    ``,
    `ثانياً: حركة القضايا والجلسات`,
    ...(payload.todayHearingsDigest.length > 0
      ? payload.todayHearingsDigest.map((l) => `- ${l}`)
      : ['- لا توجد جلسات محكمة مسجلة بتاريخ اليوم.']),
    ...(payload.upcoming48hHearingsDigest.length > 0
      ? ['', 'جلسات قادمة خلال 48 ساعة:', ...payload.upcoming48hHearingsDigest.map((l) => `- ${l}`)]
      : []),
    ``,
    `ثالثاً: المحررات والعرائض والمهام`,
    ...(payload.draftsDigest.length > 0
      ? payload.draftsDigest.slice(0, 12).map((l) => `- ${l}`)
      : ['- لا توجد محررات محدثة بتاريخ اليوم.']),
    ...(payload.tasksDigest.length > 0
      ? ['', 'أهم المهام:', ...payload.tasksDigest.slice(0, 12).map((l) => `- ${l}`)]
      : []),
    ``,
    `رابعاً: تقييم أداء المتدربين والتكليفات`,
    traineeSummary,
    ...traineeBreakdown.map(
      (tb) =>
        `- ${tb.traineeName}: ${tb.assessment} التوصية: ${tb.recommendation}`
    ),
    ``,
    `خامساً: المخاطر والتنبيهات العاجلة`,
    ...risksAndAlerts.map((r) => `- ${r}`),
  ];

  if (payload.includeFinancials) {
    lines.push(
      ``,
      `سادساً: الملخص المالي والتحصيل اليومي`,
      ...(payload.financialDigest.length > 0
        ? payload.financialDigest.map((f) => `- ${f}`)
        : ['- لا توجد سندات قبض مسجلة بتاريخ اليوم.'])
    );
  }

  lines.push(
    ``,
    `سابعاً: أولويات وخطة عمل الغد`,
    ...tomorrowPriorities.map((p, idx) => `${idx + 1}. ${p}`)
  );

  if (payload.ownerDirectives || payload.previousOwnerReviewNotes) {
    lines.push(
      ``,
      `توجيهات مالك المكتب المطبقة في هذه النسخة:`,
      payload.previousOwnerReviewNotes || payload.ownerDirectives || ''
    );
  }

  lines.push(
    ``,
    `ثامناً: المراجعة والاعتماد`,
    `يرفع هذا التقرير للمراجعة والاعتماد والتوجيه من قِبل ${payload.ownerName || 'مالك المكتب'}.`
  );

  return {
    title: `التقرير اليومي التنفيذي للمكتب والمتدربين — ${payload.reportDate}`,
    executiveSummary,
    fullContent: lines.join('\n'),
    highlights,
    risksAndAlerts,
    tomorrowPriorities,
    traineeSummary,
    traineeBreakdown,
    generatedByMode: 'local',
  };
}

export function formatDailyReportForWhatsApp(
  report: Pick<
    DailyReportRecord,
    'title' | 'reportDate' | 'executiveSummary' | 'highlights' | 'risksAndAlerts' | 'tomorrowPriorities' | 'traineeSummary' | 'ownerReviewNotes'
  >,
  firmName: string
): string {
  const parts = [
    `*${report.title}*`,
    `المكتب: ${firmName} | التاريخ: ${report.reportDate}`,
    ``,
    `*الملخص التنفيذي:*`,
    report.executiveSummary,
  ];
  if (report.highlights.length > 0) {
    parts.push(``, `*أبرز الإنجازات:*`, ...report.highlights.slice(0, 5).map((h) => `• ${h}`));
  }
  if (report.traineeSummary) {
    parts.push(``, `*ملخص المتدربين:*`, report.traineeSummary);
  }
  if (report.risksAndAlerts.length > 0) {
    parts.push(``, `*مخاطر وتنبيهات:*`, ...report.risksAndAlerts.slice(0, 5).map((r) => `• ${r}`));
  }
  if (report.tomorrowPriorities.length > 0) {
    parts.push(``, `*أولويات الغد:*`, ...report.tomorrowPriorities.slice(0, 5).map((p, i) => `${i + 1}. ${p}`));
  }
  if (report.ownerReviewNotes) {
    parts.push(``, `*توجيهات مالك المكتب:*`, report.ownerReviewNotes);
  }
  return parts.join('\n');
}
