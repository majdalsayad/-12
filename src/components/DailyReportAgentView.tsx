import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CalendarDays,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  FileCode,
  FilePenLine,
  GraduationCap,
  Loader2,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import {
  compileDailyReportPayload,
  formatDailyReportForWhatsApp,
  generateDailyReportLocally,
} from '../lib/dailyReportEngine.ts';
import { resolveFirmLetterhead } from '../lib/letterhead.ts';
import {
  createDailyReport,
  deleteDailyReport,
  listAgentLogs,
  listAuditLogs,
  listDailyReports,
  listFirmMembers,
  listFirmWorkRules,
  listTraineeMessages,
  listTraineeWorkItems,
  reviewDailyReportByOwner,
  updateDailyReportContent,
  type FirmCaseScheduleBundle,
} from '../services/firmService.ts';
import {
  postApiJson,
  SparkStaticBackendUnavailableError,
} from '../services/sparkPlatformClient.ts';
import { WordDocumentPreviewEditorModal } from './WordDocumentPreviewEditorModal.tsx';
import {
  DAILY_REPORT_FOCUS_LABELS_AR,
  DAILY_REPORT_STATUS_LABELS_AR,
  DAILY_REPORT_TONE_LABELS_AR,
  type AgentLog,
  type AuditLog,
  type DailyReportFocusArea,
  type DailyReportMetricsSnapshot,
  type DailyReportRecord,
  type DailyReportStatus,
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

interface DailyReportAgentViewProps {
  firm: Firm;
  currentMember: FirmMember;
  userEmail: string;
  cases: LegalCase[];
  drafts: LegalDraft[];
  appointments: LegalAppointment[];
  caseSchedules: FirmCaseScheduleBundle;
  feePayments?: FeePayment[];
  membersOverride?: FirmMember[];
  auditLogsOverride?: AuditLog[];
  onSendOutputToEditor?: (params: {
    title: string;
    content: string;
    citations?: string[];
  }) => void;
}

interface GeneratedPayloadResponse {
  title: string;
  executiveSummary: string;
  fullContent: string;
  highlights: string[];
  risksAndAlerts: string[];
  tomorrowPriorities: string[];
  traineeSummary: string;
  traineeBreakdown: DailyReportTraineeNote[];
  generatedByMode: 'gemini' | 'local';
}

function getStatusBadgeClasses(status: DailyReportStatus): string {
  switch (status) {
    case 'approved':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800';
    case 'revision_requested':
      return 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800';
    case 'pending_owner_review':
      return 'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
  }
}

function safeParseJson<T>(raw: string, fallback: T): T {
  try {
    const parsed = JSON.parse(raw) as T;
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

export const DailyReportAgentView: React.FC<DailyReportAgentViewProps> = ({
  firm,
  currentMember,
  userEmail,
  cases,
  drafts,
  appointments,
  caseSchedules,
  feePayments = [],
  membersOverride,
  auditLogsOverride,
  onSendOutputToEditor,
}) => {
  const isOwner = currentMember.role === 'owner';
  const canGenerate = currentMember.role !== 'admin_staff';

  const [reportDate, setReportDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [tone, setTone] = useState<DailyReportTone>('executive');
  const [focusArea, setFocusArea] = useState<DailyReportFocusArea>('all');
  const [includeFinancials, setIncludeFinancials] = useState(true);
  const [ownerDirectives, setOwnerDirectives] = useState('');

  // Loaded firm supervision datasets
  const [members, setMembers] = useState<FirmMember[]>(membersOverride || []);
  const [traineeWorkItems, setTraineeWorkItems] = useState<TraineeWorkItem[]>([]);
  const [traineeMessages, setTraineeMessages] = useState<TraineeMessage[]>([]);
  const [workRules, setWorkRules] = useState<FirmWorkRule[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>(auditLogsOverride || []);
  const [agentLogs, setAgentLogs] = useState<AgentLog[]>([]);
  const [reports, setReports] = useState<DailyReportRecord[]>([]);
  const [selectedReportId, setSelectedReportId] = useState<string>('');

  // Draft / Editor state
  const [ownerReviewNotesInput, setOwnerReviewNotesInput] = useState('');
  const [editingContent, setEditingContent] = useState(false);
  const [editableFullContent, setEditableFullContent] = useState('');

  // UI states
  const [loadingData, setLoadingData] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [savingAction, setSavingAction] = useState(false);
  const [copiedType, setCopiedType] = useState<'none' | 'text' | 'whatsapp'>('none');
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [wordModalOpen, setWordModalOpen] = useState(false);

  const letterhead = useMemo(() => resolveFirmLetterhead(firm), [firm]);

  const loadWorkspaceData = useCallback(async () => {
    setLoadingData(true);
    setErrorMessage('');
    try {
      const results = await Promise.allSettled([
        membersOverride ? Promise.resolve(membersOverride) : listFirmMembers(firm.id),
        listTraineeWorkItems(firm.id, currentMember),
        listTraineeMessages(firm.id, currentMember),
        listFirmWorkRules(firm.id),
        auditLogsOverride ? Promise.resolve(auditLogsOverride) : listAuditLogs(firm.id),
        listAgentLogs(firm.id),
        listDailyReports(firm.id),
      ]);

      if (results[0].status === 'fulfilled') setMembers(results[0].value);
      if (results[1].status === 'fulfilled') setTraineeWorkItems(results[1].value);
      if (results[2].status === 'fulfilled') setTraineeMessages(results[2].value);
      if (results[3].status === 'fulfilled') setWorkRules(results[3].value);
      if (results[4].status === 'fulfilled') setAuditLogs(results[4].value);
      if (results[5].status === 'fulfilled') setAgentLogs(results[5].value);
      if (results[6].status === 'fulfilled') {
        const list = results[6].value;
        setReports(list);
        setSelectedReportId((prev) => {
          if (prev && list.some((r) => r.id === prev)) return prev;
          return list[0]?.id || '';
        });
      }
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'تعذر تحميل بيانات التقارير اليومية.'
      );
    } finally {
      setLoadingData(false);
    }
  }, [firm.id, currentMember, membersOverride, auditLogsOverride]);

  useEffect(() => {
    void loadWorkspaceData();
  }, [loadWorkspaceData]);

  const selectedReport = useMemo(
    () => reports.find((r) => r.id === selectedReportId) || null,
    [reports, selectedReportId]
  );

  useEffect(() => {
    if (selectedReport) {
      setOwnerReviewNotesInput(selectedReport.ownerReviewNotes || '');
      setEditableFullContent(selectedReport.fullContent || '');
      setEditingContent(false);
    } else {
      setOwnerReviewNotesInput('');
      setEditableFullContent('');
      setEditingContent(false);
    }
  }, [selectedReport]);

  const liveCompiledPayload = useMemo(
    () =>
      compileDailyReportPayload({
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
        feePayments,
        reportDate,
        tone,
        focusArea,
        includeFinancials,
        ownerDirectives,
      }),
    [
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
      feePayments,
      reportDate,
      tone,
      focusArea,
      includeFinancials,
      ownerDirectives,
    ]
  );

  const selectedBreakdown = useMemo<DailyReportTraineeNote[]>(() => {
    if (!selectedReport) return [];
    return safeParseJson<DailyReportTraineeNote[]>(selectedReport.traineeBreakdownJson, []);
  }, [selectedReport]);

  const selectedMetrics = useMemo<DailyReportMetricsSnapshot | null>(() => {
    if (!selectedReport) return null;
    return safeParseJson<DailyReportMetricsSnapshot | null>(selectedReport.metricsJson, null);
  }, [selectedReport]);

  const pendingOwnerCount = useMemo(
    () => reports.filter((r) => r.status === 'pending_owner_review').length,
    [reports]
  );

  const callSuperDailyReportAgent = async (opts?: {
    rewriteTarget?: DailyReportRecord;
    extraReviewNotes?: string;
  }) => {
    const rewriteTarget = opts?.rewriteTarget;
    const effectiveDate = rewriteTarget ? rewriteTarget.reportDate : reportDate;
    const effectiveTone = rewriteTarget ? rewriteTarget.tone : tone;
    const effectiveFocus = rewriteTarget ? rewriteTarget.focusArea : focusArea;

    const payload = compileDailyReportPayload({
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
      feePayments,
      reportDate: effectiveDate,
      tone: effectiveTone,
      focusArea: effectiveFocus,
      includeFinancials,
      ownerDirectives: isOwner
        ? ownerDirectives.trim() || rewriteTarget?.ownerDirectives
        : rewriteTarget?.ownerDirectives || ownerDirectives.trim(),
      previousReportContent: rewriteTarget?.fullContent,
      previousOwnerReviewNotes:
        opts?.extraReviewNotes?.trim() || rewriteTarget?.ownerReviewNotes,
    });

    let generated: GeneratedPayloadResponse;
    try {
      generated = await postApiJson<GeneratedPayloadResponse>('/api/agents/daily-report', payload);
    } catch (err) {
      if (err instanceof SparkStaticBackendUnavailableError || err instanceof TypeError) {
        generated = generateDailyReportLocally(payload);
      } else {
        // Fallback to local engine if upstream AI key is unavailable, while informing the user transparently
        const fallback = generateDailyReportLocally(payload);
        generated = fallback;
        setStatusMessage(
          `تمت الصياغة عبر المحرك التنفيذي المحلي لعدم توفر استجابة الخادم الذكي حالياً (${
            err instanceof Error ? err.message : 'خطأ غير متوقع'
          }).`
        );
      }
    }

    return { generated, payload };
  };

  const handleGenerateNewReport = async () => {
    if (!canGenerate) return;
    setGenerating(true);
    setErrorMessage('');
    setStatusMessage('');
    try {
      const { generated, payload } = await callSuperDailyReportAgent();

      const saved = await createDailyReport(
        firm.id,
        {
          reportDate: payload.reportDate,
          title: generated.title,
          tone: payload.tone,
          focusArea: payload.focusArea,
          executiveSummary: generated.executiveSummary,
          fullContent: generated.fullContent,
          highlights: generated.highlights,
          risksAndAlerts: generated.risksAndAlerts,
          tomorrowPriorities: generated.tomorrowPriorities,
          traineeSummary: generated.traineeSummary,
          traineeBreakdownJson: JSON.stringify(generated.traineeBreakdown),
          metricsJson: JSON.stringify(payload.metrics),
          status: isOwner ? 'pending_owner_review' : 'pending_owner_review',
          ownerDirectives: isOwner ? ownerDirectives.trim() : undefined,
          generatedByMode: generated.generatedByMode,
          createdByUid: currentMember.uid,
          createdByName: currentMember.displayName,
          isOwnerActor: isOwner,
        },
        userEmail
      );

      setReports((prev) => [saved, ...prev]);
      setSelectedReportId(saved.id);
      setStatusMessage((prev) =>
        prev
          ? prev
          : generated.generatedByMode === 'gemini'
          ? 'تم توليد التقرير اليومي بالذكاء الاصطناعي ورفعه لمراجعة واعتماد مالك المكتب.'
          : 'تم توليد التقرير اليومي بالمحرك المحلي ورفعه لمراجعة واعتماد مالك المكتب.'
      );
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'تعذر إنشاء التقرير اليومي.'
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleRegenerateWithOwnerNotes = async () => {
    if (!selectedReport) return;
    setGenerating(true);
    setErrorMessage('');
    setStatusMessage('');
    try {
      const notes = ownerReviewNotesInput.trim() || selectedReport.ownerReviewNotes || '';
      const { generated, payload } = await callSuperDailyReportAgent({
        rewriteTarget: selectedReport,
        extraReviewNotes: notes,
      });

      const nextVersion = (selectedReport.version || 1) + 1;
      await updateDailyReportContent(
        firm.id,
        selectedReport.id,
        {
          title: generated.title,
          tone: selectedReport.tone,
          focusArea: selectedReport.focusArea,
          executiveSummary: generated.executiveSummary,
          fullContent: generated.fullContent,
          highlights: generated.highlights,
          risksAndAlerts: generated.risksAndAlerts,
          tomorrowPriorities: generated.tomorrowPriorities,
          traineeSummary: generated.traineeSummary,
          traineeBreakdownJson: JSON.stringify(generated.traineeBreakdown),
          metricsJson: JSON.stringify(payload.metrics),
          status: 'pending_owner_review',
          generatedByMode: generated.generatedByMode,
          version: nextVersion,
          ...(isOwner
            ? {
                ownerDirectives: ownerDirectives.trim() || selectedReport.ownerDirectives || '',
                ownerReviewNotes: notes,
              }
            : {}),
        },
        isOwner
      );

      setReports((prev) =>
        prev.map((r) =>
          r.id === selectedReport.id
            ? {
                ...r,
                title: generated.title,
                executiveSummary: generated.executiveSummary,
                fullContent: generated.fullContent,
                highlights: generated.highlights,
                risksAndAlerts: generated.risksAndAlerts,
                tomorrowPriorities: generated.tomorrowPriorities,
                traineeSummary: generated.traineeSummary,
                traineeBreakdownJson: JSON.stringify(generated.traineeBreakdown),
                metricsJson: JSON.stringify(payload.metrics),
                status: 'pending_owner_review',
                generatedByMode: generated.generatedByMode,
                version: nextVersion,
                ...(isOwner ? { ownerReviewNotes: notes } : {}),
                updatedAt: new Date().toISOString(),
              }
            : r
        )
      );
      setStatusMessage(`تمت إعادة صياغة التقرير (الإصدار ${nextVersion}) وفق توجيهات مالك المكتب.`);
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'تعذرت إعادة صياغة التقرير.'
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleSaveManualEdit = async () => {
    if (!selectedReport) return;
    setSavingAction(true);
    setErrorMessage('');
    try {
      const nextVersion = (selectedReport.version || 1) + 1;
      await updateDailyReportContent(
        firm.id,
        selectedReport.id,
        {
          title: selectedReport.title,
          tone: selectedReport.tone,
          focusArea: selectedReport.focusArea,
          executiveSummary: selectedReport.executiveSummary,
          fullContent: editableFullContent,
          highlights: selectedReport.highlights,
          risksAndAlerts: selectedReport.risksAndAlerts,
          tomorrowPriorities: selectedReport.tomorrowPriorities,
          traineeSummary: selectedReport.traineeSummary,
          traineeBreakdownJson: selectedReport.traineeBreakdownJson,
          metricsJson: selectedReport.metricsJson,
          status: 'pending_owner_review',
          generatedByMode: selectedReport.generatedByMode,
          version: nextVersion,
        },
        isOwner
      );

      setReports((prev) =>
        prev.map((r) =>
          r.id === selectedReport.id
            ? {
                ...r,
                fullContent: editableFullContent,
                version: nextVersion,
                status: 'pending_owner_review',
                updatedAt: new Date().toISOString(),
              }
            : r
        )
      );
      setEditingContent(false);
      setStatusMessage('تم حفظ التعديلات وإعادة رفع التقرير لمراجعة المالك.');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'تعذر حفظ التعديلات.');
    } finally {
      setSavingAction(false);
    }
  };

  const handleOwnerDecision = async (decision: 'approved' | 'revision_requested') => {
    if (!isOwner || !selectedReport) return;
    setSavingAction(true);
    setErrorMessage('');
    setStatusMessage('');
    try {
      await reviewDailyReportByOwner(firm.id, selectedReport.id, {
        status: decision,
        ownerReviewNotes: ownerReviewNotesInput.trim(),
        ownerDirectives: ownerDirectives.trim() || selectedReport.ownerDirectives || '',
        ownerUid: currentMember.uid,
        ownerName: currentMember.displayName,
        ownerEmail: userEmail,
      });

      setReports((prev) =>
        prev.map((r) =>
          r.id === selectedReport.id
            ? {
                ...r,
                status: decision,
                ownerReviewNotes: ownerReviewNotesInput.trim(),
                ownerDirectives: ownerDirectives.trim() || r.ownerDirectives,
                ...(decision === 'approved'
                  ? {
                      approvedByUid: currentMember.uid,
                      approvedByName: currentMember.displayName,
                    }
                  : {}),
                updatedAt: new Date().toISOString(),
              }
            : r
        )
      );
      setStatusMessage(
        decision === 'approved'
          ? 'تم اعتماد التقرير اليومي رسمياً باسم مالك المكتب.'
          : 'تم تسجيل طلب التعديل وتوجيهات مالك المكتب على التقرير.'
      );
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'تعذر تسجيل قرار مالك المكتب.'
      );
    } finally {
      setSavingAction(false);
    }
  };

  const handleDeleteReport = async (reportId: string) => {
    if (!isOwner) return;
    setSavingAction(true);
    setErrorMessage('');
    try {
      await deleteDailyReport(firm.id, reportId);
      setReports((prev) => {
        const next = prev.filter((r) => r.id !== reportId);
        if (selectedReportId === reportId) {
          setSelectedReportId(next[0]?.id || '');
        }
        return next;
      });
      setStatusMessage('تم حذف التقرير اليومي.');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'تعذر حذف التقرير.');
    } finally {
      setSavingAction(false);
    }
  };

  const handleCopy = async (kind: 'text' | 'whatsapp') => {
    if (!selectedReport) return;
    const text =
      kind === 'whatsapp'
        ? formatDailyReportForWhatsApp(selectedReport, firm.name)
        : selectedReport.fullContent;
    await navigator.clipboard.writeText(text);
    setCopiedType(kind);
    setTimeout(() => setCopiedType('none'), 2200);
  };

  const summaryRowsForWord = useMemo(() => {
    if (!selectedReport) return undefined;
    const m = selectedMetrics || liveCompiledPayload.metrics;
    return [
      { label: 'تاريخ التقرير', value: selectedReport.reportDate },
      { label: 'حالة الاعتماد', value: DAILY_REPORT_STATUS_LABELS_AR[selectedReport.status] },
      { label: 'الإصدار', value: `الإصدار ${selectedReport.version}` },
      { label: 'القضايا النشطة', value: String(m.activeCasesCount) },
      { label: 'جلسات اليوم / خلال 48 ساعة', value: `${m.hearingsTodayCount} / ${m.upcoming48hHearingsCount}` },
      { label: 'إنجاز المحررات اليوم', value: String(m.draftsUpdatedTodayCount) },
      { label: 'المتدربون النشطون / بانتظار المراجعة', value: `${m.traineesCount} / ${m.traineeTasksSubmittedCount}` },
      ...(selectedReport.approvedByName
        ? [{ label: 'اعتماد مالك المكتب', value: selectedReport.approvedByName }]
        : []),
    ];
  }, [selectedReport, selectedMetrics, liveCompiledPayload.metrics]);

  const traineeTableRowsForWord = useMemo(() => {
    if (selectedBreakdown.length === 0) return undefined;
    return selectedBreakdown.map((t) => [
      t.traineeName,
      String(t.completedCount),
      String(t.inProgressCount),
      String(t.submittedCount),
      String(t.overdueCount),
      t.recommendation,
    ]);
  }, [selectedBreakdown]);

  const m = liveCompiledPayload.metrics;

  return (
    <div dir="rtl" className="space-y-6">
      {/* Executive Header Banner */}
      <div className="bg-slate-900 dark:bg-slate-900 text-white rounded-2xl p-6 border border-slate-800 shadow-sm relative overflow-hidden">
        <div className="absolute -left-12 -top-12 w-48 h-48 rounded-full bg-amber-500/10 blur-2xl pointer-events-none" />
        <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-400/30 text-amber-300 text-[11px] font-semibold">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>خاضع حصراً لإشراف واعتماد مالك المكتب</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold flex items-center gap-2.5">
              <Sparkles className="w-6 h-6 text-amber-400 shrink-0" />
              <span>وكيل التقرير اليومي الخارق للمكتب والمتدربين</span>
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 max-w-3xl leading-relaxed">
              يحلّل تلقائياً حركة القضايا والجلسات والمحررات والمهام وتكليفات المتدربين وتقاريرهم ورسائل الإشراف وقواعد العمل في يوم واحد، ليصوغ تقريراً تنفيذياً دقيقاً يُرفع مباشرة لمراجعة وتوجيه واعتماد مالك المكتب.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadWorkspaceData()}
              disabled={loadingData}
              className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1.5 transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
              <span>تحديث البيانات الحية</span>
            </button>
            {pendingOwnerCount > 0 && (
              <span className="px-3 py-2 rounded-xl bg-amber-600/25 border border-amber-400/40 text-amber-200 text-xs font-semibold font-mono-num">
                {pendingOwnerCount} بانتظار اعتماد المالك
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Notifications */}
      {statusMessage && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {statusMessage}
          </span>
          <button
            type="button"
            onClick={() => setStatusMessage('')}
            className="text-emerald-700 dark:text-emerald-300 underline text-[11px]"
          >
            إخفاء
          </button>
        </div>
      )}

      {errorMessage && (
        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {errorMessage}
          </span>
          <button
            type="button"
            onClick={() => setErrorMessage('')}
            className="text-rose-700 dark:text-rose-300 underline text-[11px]"
          >
            إخفاء
          </button>
        </div>
      )}

      {/* Live Day Metrics Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">القضايا النشطة</div>
          <div className="text-2xl font-bold font-mono-num text-slate-900 dark:text-white mt-1">
            {m.activeCasesCount}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">جلسات اليوم / 48س</div>
          <div className="text-2xl font-bold font-mono-num text-blue-700 dark:text-blue-400 mt-1">
            {m.hearingsTodayCount}
            <span className="text-sm font-normal text-slate-400"> / {m.upcoming48hHearingsCount}</span>
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">محررات محدثة اليوم</div>
          <div className="text-2xl font-bold font-mono-num text-emerald-700 dark:text-emerald-400 mt-1">
            {m.draftsUpdatedTodayCount}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">مهام منجزة / متأخرة</div>
          <div className="text-2xl font-bold font-mono-num text-slate-900 dark:text-white mt-1">
            <span className="text-emerald-700 dark:text-emerald-400">{m.completedTasksTodayCount}</span>
            <span className="text-sm font-normal text-slate-400"> / </span>
            <span className={m.overdueTasksCount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500'}>
              {m.overdueTasksCount}
            </span>
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">المتدربون النشطون</div>
          <div className="text-2xl font-bold font-mono-num text-purple-700 dark:text-purple-400 mt-1">
            {m.traineesCount}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">تكليفات للمراجعة / متأخرة</div>
          <div className="text-2xl font-bold font-mono-num text-amber-700 dark:text-amber-400 mt-1">
            {m.traineeTasksSubmittedCount}
            <span className="text-sm font-normal text-slate-400"> / </span>
            <span className={m.traineeTasksOverdueCount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500'}>
              {m.traineeTasksOverdueCount}
            </span>
          </div>
        </div>
      </div>

      {/* Generation Controls Card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Bot className="w-4 h-4 text-amber-700 dark:text-amber-400" />
            <span>إعداد وصياغة تقرير يومي جديد</span>
          </h2>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            {isOwner
              ? 'صلاحيتك: مالك المكتب (إشراف وتوجيه واعتماد نهائي)'
              : 'صلاحيتك: إعداد ورفع التقرير لمراجعة واعتماد مالك المكتب'}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              تاريخ التقرير اليومي
            </label>
            <input
              type="date"
              value={reportDate}
              onChange={(e) => setReportDate(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono-num"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              نمط وأسلوب الصياغة
            </label>
            <select
              value={tone}
              onChange={(e) => setTone(e.target.value as DailyReportTone)}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
            >
              {(Object.keys(DAILY_REPORT_TONE_LABELS_AR) as DailyReportTone[]).map((t) => (
                <option key={t} value={t}>
                  {DAILY_REPORT_TONE_LABELS_AR[t]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              محور التركيز الأساسي
            </label>
            <select
              value={focusArea}
              onChange={(e) => setFocusArea(e.target.value as DailyReportFocusArea)}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
            >
              {(Object.keys(DAILY_REPORT_FOCUS_LABELS_AR) as DailyReportFocusArea[]).map((f) => (
                <option key={f} value={f}>
                  {DAILY_REPORT_FOCUS_LABELS_AR[f]}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-end pb-1.5">
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={includeFinancials}
                onChange={(e) => setIncludeFinancials(e.target.checked)}
                className="w-4 h-4 rounded text-amber-700"
              />
              <span>تضمين الملخص المالي والتحصيل</span>
            </label>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
            {isOwner
              ? 'توجيهات مالك المكتب المسبقة للوكيل (اختياري — مثال: ركز على تأخر تسليم المذكرات أو أبرز أداء متدرب محدد)'
              : 'ملاحظات سياقية مساعدة للوكيل قبل الرفع لمالك المكتب (اختياري)'}
          </label>
          <textarea
            rows={2}
            value={ownerDirectives}
            onChange={(e) => setOwnerDirectives(e.target.value)}
            placeholder="مثال: أبرز القضايا التجارية التي لديها جلسات غداً، وقدّم تقييماً دقيقاً لالتزام المتدربين بمواعيد تسليم الملخصات."
            className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs leading-relaxed"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            يستدعي الوكيل تلقائياً: القضايا النشطة، الجلسات، المهام، المحررات، تكليفات ورسائل المتدربين، قواعد العمل المثبتة، وسجل النشاط اليومي.
          </div>
          <button
            type="button"
            onClick={() => void handleGenerateNewReport()}
            disabled={generating || !canGenerate}
            className="px-5 py-2.5 rounded-xl bg-amber-800 hover:bg-amber-900 dark:bg-amber-600 dark:hover:bg-amber-500 text-white text-xs font-bold flex items-center gap-2 shadow-sm transition-colors disabled:opacity-50"
          >
            {generating ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
            <span>{generating ? 'جارٍ التحليل وصياغة التقرير اليومي...' : 'صياغة التقرير اليومي الآن بالذكاء الاصطناعي'}</span>
          </button>
        </div>
      </div>

      {/* Main Split View: History Sidebar + Report Details & Owner Supervision */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Archive / History Column */}
        <div className="xl:col-span-4 space-y-3">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2">
                <CalendarDays className="w-4 h-4 text-slate-500" />
                <span>سجل التقارير اليومية ({reports.length})</span>
              </h3>
            </div>

            {loadingData ? (
              <div className="py-8 flex items-center justify-center text-xs text-slate-400 gap-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>جارٍ تحميل السجل...</span>
              </div>
            ) : reports.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400 space-y-1">
                <ClipboardCheck className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-700" />
                <p>لا توجد تقارير يومية محفوظة بعد.</p>
                <p className="text-[11px] text-slate-400">اضغط على زر الصياغة أعلاه لإنشاء أول تقرير يومي.</p>
              </div>
            ) : (
              <div className="space-y-2 max-h-[680px] overflow-y-auto pl-1">
                {reports.map((rpt) => {
                  const active = rpt.id === selectedReportId;
                  return (
                    <button
                      key={rpt.id}
                      type="button"
                      onClick={() => setSelectedReportId(rpt.id)}
                      className={`w-full text-right p-3 rounded-xl border transition-colors space-y-1.5 ${
                        active
                          ? 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-400 dark:border-amber-700'
                          : 'bg-slate-50/70 dark:bg-slate-950/40 border-slate-200 dark:border-slate-800 hover:bg-slate-100/70 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900 dark:text-white line-clamp-1">
                          {rpt.title}
                        </span>
                        <span className="text-[10px] font-mono-num text-slate-500 shrink-0">
                          v{rpt.version}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
                        <span className="font-mono-num text-slate-500">{rpt.reportDate}</span>
                        <span className={`px-2 py-0.5 rounded border font-semibold ${getStatusBadgeClasses(rpt.status)}`}>
                          {DAILY_REPORT_STATUS_LABELS_AR[rpt.status]}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-500 flex items-center justify-between">
                        <span>إعداد: {rpt.createdByName}</span>
                        <span>{rpt.generatedByMode === 'gemini' ? 'صياغة ذكاء اصطناعي' : 'محرك محلي'}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Active Report View & Owner Supervision Gate */}
        <div className="xl:col-span-8 space-y-4">
          {!selectedReport ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-2">
              <Sparkles className="w-10 h-10 text-amber-400 mx-auto" />
              <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                اختر تقريراً من السجل أو أنشئ التقرير اليومي الجديد
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                يُنشأ التقرير اليومي بناءً على البيانات الحقيقية للمكتب والمتدربين، ويخضع لمراجعة وتوجيه واعتماد مالك المكتب قبل اعتماده رسمياً.
              </p>
            </div>
          ) : (
            <>
              {/* Report Header + Export Bar */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`px-2.5 py-0.5 rounded-lg border text-[11px] font-bold ${getStatusBadgeClasses(selectedReport.status)}`}>
                        {DAILY_REPORT_STATUS_LABELS_AR[selectedReport.status]}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-mono-num text-slate-600 dark:text-slate-300">
                        إصدار {selectedReport.version}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/50 text-[10px] text-blue-700 dark:text-blue-300">
                        {selectedReport.generatedByMode === 'gemini' ? 'صياغة ذكاء اصطناعي متقدمة' : 'محرك محلي'}
                      </span>
                    </div>
                    <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                      {selectedReport.title}
                    </h2>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      التاريخ: <span className="font-mono-num">{selectedReport.reportDate}</span> · أُعدّ بواسطة: {selectedReport.createdByName}
                      {selectedReport.approvedByName ? ` · اعتمد بواسطة مالك المكتب: ${selectedReport.approvedByName}` : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setWordModalOpen(true)}
                      className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium flex items-center gap-1.5"
                    >
                      <FileCode className="w-3.5 h-3.5" />
                      <span>معاينة وتصدير Word/PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopy('whatsapp')}
                      className="px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs font-medium flex items-center gap-1.5"
                    >
                      {copiedType === 'whatsapp' ? <Check className="w-3.5 h-3.5" /> : <MessageSquare className="w-3.5 h-3.5" />}
                      <span>{copiedType === 'whatsapp' ? 'تم النسخ للواتساب' : 'نسخ ملخص واتساب'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopy('text')}
                      className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-medium flex items-center gap-1.5"
                    >
                      {copiedType === 'text' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedType === 'text' ? 'تم النسخ' : 'نسخ النص'}</span>
                    </button>
                    {onSendOutputToEditor && (
                      <button
                        type="button"
                        onClick={() =>
                          onSendOutputToEditor({
                            title: selectedReport.title,
                            content: selectedReport.fullContent,
                          })
                        }
                        className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-medium flex items-center gap-1.5"
                      >
                        <FilePenLine className="w-3.5 h-3.5" />
                        <span>إرسال للمحرر</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Executive Summary */}
                <div className="p-4 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-800/60 space-y-1">
                  <div className="text-xs font-bold text-amber-900 dark:text-amber-300">
                    الملخص التنفيذي لمالك المكتب
                  </div>
                  <p className="text-xs sm:text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
                    {selectedReport.executiveSummary}
                  </p>
                </div>

                {/* Highlights / Risks / Tomorrow Grid */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="p-3.5 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-900 space-y-2">
                    <h4 className="text-xs font-bold text-emerald-900 dark:text-emerald-300 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>أبرز إنجازات اليوم</span>
                    </h4>
                    <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300 list-disc pr-4">
                      {selectedReport.highlights.length > 0 ? (
                        selectedReport.highlights.map((h, i) => <li key={i}>{h}</li>)
                      ) : (
                        <li>لا توجد بنود مسجلة.</li>
                      )}
                    </ul>
                  </div>

                  <div className="p-3.5 rounded-xl bg-rose-50/60 dark:bg-rose-950/20 border border-rose-200/70 dark:border-rose-900 space-y-2">
                    <h4 className="text-xs font-bold text-rose-900 dark:text-rose-300 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      <span>المخاطر والتنبيهات العاجلة</span>
                    </h4>
                    <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300 list-disc pr-4">
                      {selectedReport.risksAndAlerts.length > 0 ? (
                        selectedReport.risksAndAlerts.map((r, i) => <li key={i}>{r}</li>)
                      ) : (
                        <li>لا توجد مخاطر حرجة.</li>
                      )}
                    </ul>
                  </div>

                  <div className="p-3.5 rounded-xl bg-blue-50/60 dark:bg-blue-950/20 border border-blue-200/70 dark:border-blue-900 space-y-2">
                    <h4 className="text-xs font-bold text-blue-900 dark:text-blue-300 flex items-center gap-1.5">
                      <Send className="w-3.5 h-3.5" />
                      <span>أولويات وخطة عمل الغد</span>
                    </h4>
                    <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300 list-disc pr-4">
                      {selectedReport.tomorrowPriorities.length > 0 ? (
                        selectedReport.tomorrowPriorities.map((p, i) => <li key={i}>{p}</li>)
                      ) : (
                        <li>لا توجد أولويات إضافية.</li>
                      )}
                    </ul>
                  </div>
                </div>

                {/* Trainees Performance Evaluation */}
                <div className="border border-purple-200/70 dark:border-purple-900/60 bg-purple-50/40 dark:bg-purple-950/15 rounded-xl p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-bold text-purple-950 dark:text-purple-200 flex items-center gap-2">
                      <GraduationCap className="w-4 h-4" />
                      <span>تقييم أداء المتدربين والتكليفات</span>
                    </h4>
                    <span className="text-[10px] text-purple-700 dark:text-purple-300 font-mono-num">
                      {selectedBreakdown.length} متدرب / مساعد
                    </span>
                  </div>
                  <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                    {selectedReport.traineeSummary}
                  </p>
                  {selectedBreakdown.length > 0 && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {selectedBreakdown.map((t) => (
                        <div
                          key={t.traineeUid}
                          className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                              <Users className="w-3.5 h-3.5 text-purple-600" />
                              {t.traineeName}
                            </span>
                            <span className="text-[10px] font-mono-num text-slate-500">
                              قضايا: {t.casesFollowedCount}
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-2 text-[10px] font-mono-num">
                            <span className="text-emerald-700 dark:text-emerald-400">معتمد: {t.completedCount}</span>
                            <span className="text-blue-700 dark:text-blue-400">تنفيذ: {t.inProgressCount}</span>
                            <span className="text-amber-700 dark:text-amber-400">للمراجعة: {t.submittedCount}</span>
                            <span className={t.overdueCount > 0 ? 'text-rose-600 font-bold' : 'text-slate-400'}>
                              متأخر: {t.overdueCount}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                            {t.assessment}
                          </p>
                          <p className="text-[11px] text-purple-800 dark:text-purple-300 font-medium">
                            التوصية للمالك: {t.recommendation}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Full Report Body (View / Edit) */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      نص التقرير اليومي الرسمي الكامل
                    </h4>
                    {(isOwner ||
                      (selectedReport.createdByUid === currentMember.uid &&
                        selectedReport.status !== 'approved')) && (
                      <button
                        type="button"
                        onClick={() => setEditingContent((v) => !v)}
                        className="text-[11px] text-blue-700 dark:text-blue-400 hover:underline flex items-center gap-1"
                      >
                        <FilePenLine className="w-3 h-3" />
                        <span>{editingContent ? 'إلغاء التحرير' : 'تحرير النص يدوياً'}</span>
                      </button>
                    )}
                  </div>

                  {editingContent ? (
                    <div className="space-y-2">
                      <textarea
                        rows={14}
                        value={editableFullContent}
                        onChange={(e) => setEditableFullContent(e.target.value)}
                        className="w-full p-4 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-xs leading-loose"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => void handleSaveManualEdit()}
                          disabled={savingAction}
                          className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5"
                        >
                          <Save className="w-3.5 h-3.5" />
                          <span>حفظ التعديلات</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="p-4 sm:p-5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-loose">
                      {selectedReport.fullContent}
                    </div>
                  )}
                </div>
              </div>

              {/* Owner Supervision & Approval Gate */}
              <div className="bg-white dark:bg-slate-900 border-2 border-amber-300/80 dark:border-amber-700/70 rounded-2xl p-5 space-y-3 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <ShieldCheck className="w-5 h-5 text-amber-700 dark:text-amber-400" />
                    <span>بوابة إشراف وتوجيه واعتماد مالك المكتب</span>
                  </h3>
                  <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                    {isOwner ? 'متاحة لصلاحية مالك المكتب' : 'للقراءة فقط — الاعتماد محصور بمالك المكتب'}
                  </span>
                </div>

                {selectedReport.ownerReviewNotes && !isOwner && (
                  <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-slate-800 dark:text-slate-200">
                    <strong>توجيهات مالك المكتب:</strong> {selectedReport.ownerReviewNotes}
                  </div>
                )}

                {isOwner ? (
                  <>
                    <textarea
                      rows={3}
                      value={ownerReviewNotesInput}
                      onChange={(e) => setOwnerReviewNotesInput(e.target.value)}
                      placeholder="اكتب ملاحظاتك أو توجيهاتك التعديلية هنا (مثال: شدد على متابعة الجلسات المؤجلة، أو عدّل التوصية الخاصة بالمتدرب فلان)..."
                      className="w-full p-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs leading-relaxed"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleOwnerDecision('approved')}
                          disabled={savingAction || generating}
                          className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>اعتماد التقرير رسمياً</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleOwnerDecision('revision_requested')}
                          disabled={savingAction || generating}
                          className="px-4 py-2 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                        >
                          <RotateCcw className="w-4 h-4" />
                          <span>طلب تعديل بملاحظاتي</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRegenerateWithOwnerNotes()}
                          disabled={generating || savingAction}
                          className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-700 dark:hover:bg-slate-600 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                        >
                          {generating ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Sparkles className="w-4 h-4 text-amber-300" />
                          )}
                          <span>إعادة الصياغة الذكية وفق ملاحظاتي</span>
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleDeleteReport(selectedReport.id)}
                        disabled={savingAction}
                        className="px-3 py-2 rounded-xl text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-medium flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>حذف التقرير</span>
                      </button>
                    </div>
                  </>
                ) : (
                  selectedReport.status === 'revision_requested' &&
                  selectedReport.createdByUid === currentMember.uid && (
                    <button
                      type="button"
                      onClick={() => void handleRegenerateWithOwnerNotes()}
                      disabled={generating}
                      className="px-4 py-2 rounded-xl bg-amber-800 hover:bg-amber-900 text-white text-xs font-bold flex items-center gap-2 disabled:opacity-50"
                    >
                      {generating ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Sparkles className="w-4 h-4" />
                      )}
                      <span>إعادة الصياغة الذكية وفق توجيهات المالك وإعادة الرفع</span>
                    </button>
                  )
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Word / PDF A4 Preview Modal with Customized Letterhead & Borders */}
      {selectedReport && wordModalOpen && (
        <WordDocumentPreviewEditorModal
          isOpen={wordModalOpen}
          onClose={() => setWordModalOpen(false)}
          initialTitle={selectedReport.title}
          initialDocType="التقرير اليومي لعمل المكتب والمتدربين"
          initialContent={selectedReport.fullContent}
          initialStatus={selectedReport.status === 'approved' ? 'approved' : 'draft'}
          statusLabel={DAILY_REPORT_STATUS_LABELS_AR[selectedReport.status]}
          initialHideDraftBanner={selectedReport.status === 'approved'}
          summaryRows={summaryRowsForWord}
          tableColumns={
            traineeTableRowsForWord
              ? ['المتدرب / المساعد', 'معتمد', 'قيد التنفيذ', 'للمراجعة', 'متأخر', 'توصية الوكيل للمالك']
              : undefined
          }
          tableRows={traineeTableRowsForWord}
          letterhead={letterhead}
          fileNamePrefix={`التقرير_اليومي_${selectedReport.reportDate}`}
        />
      )}
    </div>
  );
};
