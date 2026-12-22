import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  FileCode,
  FilePenLine,
  GraduationCap,
  HelpCircle,
  ListChecks,
  Loader2,
  PlusCircle,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Target,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { resolveFirmLetterhead } from '../lib/letterhead.ts';
import {
  compileTraineePerformanceData,
  formatTraineeEvaluationForWhatsApp,
  parseCompetencyScores,
  parseDevelopmentPlan,
  parseExamAnswers,
  parseExamQuestions,
} from '../lib/traineeMentorEngine.ts';
import {
  approveTraineeExamByOwner,
  createTraineeEvaluation,
  createTraineeExam,
  createTraineeWorkItem,
  deleteTraineeEvaluation,
  deleteTraineeExam,
  gradeTraineeExamRecord,
  listFirmMembers,
  listFirmWorkRules,
  listTraineeEvaluations,
  listTraineeExams,
  listTraineeMessages,
  listTraineeWorkItems,
  publishTraineeExam,
  reviewTraineeEvaluationByOwner,
  submitTraineeExamAnswers,
  updateTraineeEvaluationContent,
} from '../services/firmService.ts';
import {
  postApiJson,
  SparkStaticBackendUnavailableError,
} from '../services/sparkPlatformClient.ts';
import { WordDocumentPreviewEditorModal } from './WordDocumentPreviewEditorModal.tsx';
import {
  ROLE_LABELS_AR,
  ROLE_PERMISSIONS,
  TRAINEE_ASSESSMENT_STATUS_LABELS_AR,
  TRAINEE_EXAM_DIFFICULTY_LABELS_AR,
  TRAINEE_EXAM_STATUS_LABELS_AR,
  TRAINEE_READINESS_LABELS_AR,
  type Firm,
  type FirmMember,
  type FirmWorkRule,
  type LegalAppointment,
  type LegalCase,
  type LegalDraft,
  type TraineeAssessmentStatus,
  type TraineeCompetencyScores,
  type TraineeDevelopmentGoal,
  type TraineeEvaluationReport,
  type TraineeExamAnswer,
  type TraineeExamDifficulty,
  type TraineeExamQuestion,
  type TraineeExamRecord,
  type TraineeExamStatus,
  type TraineeMessage,
  type TraineeReadinessLevel,
  type TraineeWorkItem,
} from '../types/legal.ts';

export interface TraineeMentorAgentViewProps {
  firm: Firm;
  currentMember: FirmMember;
  userEmail: string;
  cases: LegalCase[];
  drafts: LegalDraft[];
  appointments: LegalAppointment[];
  membersOverride?: FirmMember[];
  initialTraineeUid?: string;
  defaultSubTab?: MentorSubTab;
  onSendOutputToEditor?: (params: {
    title: string;
    content: string;
    citations?: string[];
  }) => void;
  onTaskAssigned?: () => Promise<void> | void;
}

export type MentorSubTab = 'evaluation' | 'exams' | 'reports_log';

interface AiEvaluateResponse {
  title: string;
  executiveSummary: string;
  fullReportContent: string;
  competencyScores: TraineeCompetencyScores;
  strengths: string[];
  weaknesses: string[];
  developmentPlan: TraineeDevelopmentGoal[];
  ownerRecommendation: string;
  readinessLevel: TraineeReadinessLevel;
}

interface AiGenerateExamResponse {
  title: string;
  instructions: string;
  questions: TraineeExamQuestion[];
  maxTotalScore: number;
}

interface AiGradeExamResponse {
  gradedAnswers: TraineeExamAnswer[];
  totalScore: number;
  maxTotalScore: number;
  aiOverallFeedback: string;
}

const EXAM_TOPIC_PRESETS = [
  'قانون المرافعات اليمني والدفوع الشكلية',
  'صياغة صحف الدعاوى والمذكرات القضائية',
  'قانون الإثبات الشرعي والمدني وتقدير الأدلة',
  'العقود المدنية والتجارية ومسؤولية الإخلال',
  'قانون العمل اليمني وحساب المستحقات والتعسف',
  'قواعد الانضباط المهني وإجراءات المحاكم اليمنية',
];

function getEvalStatusStyle(status: TraineeAssessmentStatus): string {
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

function getExamStatusStyle(status: TraineeExamStatus): string {
  switch (status) {
    case 'owner_approved':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800';
    case 'graded':
      return 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800';
    case 'submitted':
      return 'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800';
    case 'assigned':
      return 'bg-indigo-50 text-indigo-800 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
  }
}

function getReadinessStyle(level: TraineeReadinessLevel): string {
  switch (level) {
    case 'ready_for_cases':
      return 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800';
    case 'progressing':
      return 'text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800';
    default:
      return 'text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800';
  }
}

const COMPETENCY_LABELS: Array<{ key: keyof TraineeCompetencyScores; label: string }> = [
  { key: 'legalDrafting', label: 'الصياغة القضائية والمذكرات' },
  { key: 'statutoryResearch', label: 'التأصيل والبحث التشريعي اليمني' },
  { key: 'proceduralDiscipline', label: 'الانضباط والمواعيد وقواعد المكتب' },
  { key: 'caseAnalysis', label: 'تحليل الوقائع والتكييف القانوني' },
  { key: 'reportingQuality', label: 'جودة تقارير المتابعة والتواصل' },
];

export const TraineeMentorAgentView: React.FC<TraineeMentorAgentViewProps> = ({
  firm,
  currentMember,
  userEmail,
  cases,
  drafts,
  appointments,
  membersOverride,
  initialTraineeUid,
  defaultSubTab = 'evaluation',
  onSendOutputToEditor,
  onTaskAssigned,
}) => {
  const perms = ROLE_PERMISSIONS[currentMember.role];
  const isOwner = currentMember.role === 'owner';
  const isAdmin = perms.canManageFirm; // owner or partner

  const [subTab, setSubTab] = useState<MentorSubTab>(defaultSubTab);
  const [members, setMembers] = useState<FirmMember[]>(membersOverride || []);
  const [workItems, setWorkItems] = useState<TraineeWorkItem[]>([]);
  const [messages, setMessages] = useState<TraineeMessage[]>([]);
  const [workRules, setWorkRules] = useState<FirmWorkRule[]>([]);
  const [evaluations, setEvaluations] = useState<TraineeEvaluationReport[]>([]);
  const [exams, setExams] = useState<TraineeExamRecord[]>([]);

  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState(false);
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Target trainee selection (for Owner/Partner)
  const [selectedTraineeUid, setSelectedTraineeUid] = useState<string>(initialTraineeUid || '');
  const [includeAllMembersInList, setIncludeAllMembersInList] = useState(false);

  // Owner Directives & Evaluation Controls
  const [periodLabel, setPeriodLabel] = useState<string>(() => {
    const now = new Date();
    const monthName = now.toLocaleDateString('ar-YE', { month: 'long', year: 'numeric' });
    return `تقييم ${monthName}`;
  });
  const [ownerDirectives, setOwnerDirectives] = useState('');
  const [approveDirectlyOnSave, setApproveDirectlyOnSave] = useState<boolean>(isOwner);
  const [shareDirectlyOnSave, setShareDirectlyOnSave] = useState<boolean>(false);

  // Selected Evaluation Report & Owner Review state
  const [selectedEvaluationId, setSelectedEvaluationId] = useState<string | null>(null);
  const [ownerReviewNotes, setOwnerReviewNotes] = useState('');
  const [shareToggleForReview, setShareToggleForReview] = useState(false);
  const [wordModalOpen, setWordModalOpen] = useState(false);
  const [convertingGoalIndex, setConvertingGoalIndex] = useState<number | null>(null);
  const [logFilterStatus, setLogFilterStatus] = useState<'all' | TraineeAssessmentStatus>('all');

  // Exam Generation Form
  const [examTopic, setExamTopic] = useState(EXAM_TOPIC_PRESETS[0]);
  const [examDifficulty, setExamDifficulty] = useState<TraineeExamDifficulty>('intermediate');
  const [mcqCount, setMcqCount] = useState(4);
  const [scenarioCount, setScenarioCount] = useState(2);
  const [examDueDate, setExamDueDate] = useState('');
  const [examDirectives, setExamDirectives] = useState('');
  const [previewGeneratedExam, setPreviewGeneratedExam] = useState<AiGenerateExamResponse | null>(null);

  // Selected Exam for Review / Grading / Taking
  const [selectedExamId, setSelectedExamId] = useState<string | null>(null);
  const [ownerScoreOverride, setOwnerScoreOverride] = useState<string>('');
  const [ownerExamFinalNotes, setOwnerExamFinalNotes] = useState('');

  // Trainee Exam-Taking Draft Answers State (keyed by questionId)
  const [traineeDraftMcq, setTraineeDraftMcq] = useState<Record<string, number>>({});
  const [traineeDraftText, setTraineeDraftText] = useState<Record<string, string>>({});

  const letterhead = useMemo(() => resolveFirmLetterhead(firm), [firm]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [
        fetchedMembers,
        fetchedWork,
        fetchedMessages,
        fetchedRules,
        fetchedEvaluations,
        fetchedExams,
      ] = await Promise.all([
        membersOverride && membersOverride.length > 0
          ? Promise.resolve(membersOverride)
          : listFirmMembers(firm.id),
        listTraineeWorkItems(firm.id, currentMember),
        listTraineeMessages(firm.id, currentMember),
        listFirmWorkRules(firm.id).catch(() => [] as FirmWorkRule[]),
        listTraineeEvaluations(firm.id, currentMember),
        listTraineeExams(firm.id, currentMember),
      ]);

      setMembers(fetchedMembers);
      setWorkItems(fetchedWork);
      setMessages(fetchedMessages);
      setWorkRules(fetchedRules);
      setEvaluations(fetchedEvaluations);
      setExams(fetchedExams);

      if (fetchedEvaluations.length > 0 && !selectedEvaluationId) {
        setSelectedEvaluationId(fetchedEvaluations[0].id);
        setOwnerReviewNotes(fetchedEvaluations[0].ownerReviewNotes || '');
        setShareToggleForReview(Boolean(fetchedEvaluations[0].sharedWithTrainee));
      }
      if (fetchedExams.length > 0 && !selectedExamId) {
        setSelectedExamId(fetchedExams[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات وكيل تقييم المتدربين.');
    } finally {
      setLoading(false);
    }
  }, [firm.id, currentMember, isAdmin, membersOverride, selectedEvaluationId, selectedExamId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Synchronize external initialTraineeUid if passed from TraineeWorkspacePanel
  useEffect(() => {
    if (initialTraineeUid) {
      setSelectedTraineeUid(initialTraineeUid);
    }
  }, [initialTraineeUid]);

  // Candidate trainees list
  const candidateTrainees = useMemo(() => {
    const active = members.filter((m) => m.status === 'active');
    const core = active.filter((m) => m.role === 'trainee' || m.role === 'paralegal');
    if (includeAllMembersInList || core.length === 0) {
      return active.filter((m) => m.uid !== currentMember.uid || active.length === 1);
    }
    return core;
  }, [members, includeAllMembersInList, currentMember.uid]);

  useEffect(() => {
    if (!isAdmin) {
      setSelectedTraineeUid(currentMember.uid);
      return;
    }
    if (
      candidateTrainees.length > 0 &&
      (!selectedTraineeUid || !candidateTrainees.some((t) => t.uid === selectedTraineeUid))
    ) {
      setSelectedTraineeUid(candidateTrainees[0].uid);
    }
  }, [isAdmin, candidateTrainees, selectedTraineeUid, currentMember.uid]);

  const targetTrainee = useMemo(() => {
    if (!isAdmin) return currentMember;
    return (
      candidateTrainees.find((m) => m.uid === selectedTraineeUid) ||
      members.find((m) => m.uid === selectedTraineeUid) ||
      null
    );
  }, [isAdmin, currentMember, candidateTrainees, members, selectedTraineeUid]);

  const compiledTraineeData = useMemo(() => {
    if (!targetTrainee) return null;
    return compileTraineePerformanceData({
      trainee: targetTrainee,
      workItems,
      messages,
      cases,
      drafts,
      exams,
      workRules,
    });
  }, [targetTrainee, workItems, messages, cases, drafts, exams, workRules]);

  const selectedEvaluation = useMemo(
    () => evaluations.find((ev) => ev.id === selectedEvaluationId) || null,
    [evaluations, selectedEvaluationId]
  );

  const selectedExam = useMemo(
    () => exams.find((ex) => ex.id === selectedExamId) || null,
    [exams, selectedExamId]
  );

  useEffect(() => {
    if (selectedEvaluation) {
      setOwnerReviewNotes(selectedEvaluation.ownerReviewNotes || '');
      setShareToggleForReview(Boolean(selectedEvaluation.sharedWithTrainee));
    }
  }, [selectedEvaluation]);

  useEffect(() => {
    if (selectedExam) {
      setOwnerScoreOverride(
        typeof selectedExam.totalScore === 'number' ? String(selectedExam.totalScore) : ''
      );
      setOwnerExamFinalNotes(selectedExam.ownerFinalNotes || '');
      // Populate trainee draft answer inputs if already answered
      const existingAns = parseExamAnswers(selectedExam.answersJson);
      const mcqMap: Record<string, number> = {};
      const txtMap: Record<string, string> = {};
      for (const a of existingAns) {
        if (typeof a.selectedOptionIndex === 'number') {
          mcqMap[a.questionId] = a.selectedOptionIndex;
        }
        if (typeof a.writtenAnswer === 'string') {
          txtMap[a.questionId] = a.writtenAnswer;
        }
      }
      setTraineeDraftMcq(mcqMap);
      setTraineeDraftText(txtMap);
    }
  }, [selectedExam]);

  const filteredLogEvaluations = useMemo(() => {
    if (logFilterStatus === 'all') return evaluations;
    return evaluations.filter((ev) => ev.status === logFilterStatus);
  }, [evaluations, logFilterStatus]);

  const ownerName = useMemo(() => {
    const ownerMember = members.find((m) => m.role === 'owner');
    return ownerMember?.displayName || (isOwner ? currentMember.displayName : 'مالك المكتب');
  }, [members, isOwner, currentMember.displayName]);

  // --- Action: Run AI Evaluation & Development Plan ---
  const handleRunAiEvaluation = async (mode: 'new' | 'regenerate_selected') => {
    if (!compiledTraineeData || !targetTrainee) {
      setError('يرجى تحديد المتدرب المطلوب تقييمه أولاً.');
      return;
    }

    setBusyAction(true);
    setError('');
    setStatusMsg('');

    try {
      const response = await postApiJson<AiEvaluateResponse>('/api/agents/trainee-evaluate', {
        firmName: firm.name,
        ownerName,
        periodLabel: periodLabel.trim() || 'الفترة الحالية',
        traineeUid: compiledTraineeData.traineeUid,
        traineeName: compiledTraineeData.traineeName,
        roleLabel: compiledTraineeData.roleLabel,
        metrics: compiledTraineeData.metrics,
        recentWorkItemsDigest: compiledTraineeData.recentWorkItemsDigest,
        followedCasesDigest: compiledTraineeData.followedCasesDigest,
        draftsDigest: compiledTraineeData.draftsDigest,
        messagesDigest: compiledTraineeData.messagesDigest,
        examsDigest: compiledTraineeData.examsDigest,
        workRulesDigest: compiledTraineeData.workRulesDigest,
        ownerDirectives: ownerDirectives.trim() || selectedEvaluation?.ownerDirectives || undefined,
        previousOwnerReviewNotes:
          mode === 'regenerate_selected'
            ? (ownerReviewNotes.trim() || selectedEvaluation?.ownerReviewNotes || undefined)
            : undefined,
        previousReportContent:
          mode === 'regenerate_selected' && selectedEvaluation
            ? selectedEvaluation.fullReportContent
            : undefined,
      });

      const scoresJson = JSON.stringify(response.competencyScores);
      const devPlanJson = JSON.stringify(response.developmentPlan);
      const metricsJson = JSON.stringify(compiledTraineeData.metrics);

      if (mode === 'regenerate_selected' && selectedEvaluation) {
        const nextStatus: 'draft' | 'pending_owner_review' = 'pending_owner_review';
        await updateTraineeEvaluationContent(
          firm.id,
          selectedEvaluation.id,
          {
            periodLabel: periodLabel.trim() || selectedEvaluation.periodLabel,
            title: response.title,
            executiveSummary: response.executiveSummary,
            fullReportContent: response.fullReportContent,
            competencyScoresJson: scoresJson,
            strengths: response.strengths,
            weaknesses: response.weaknesses,
            developmentPlanJson: devPlanJson,
            ownerRecommendation: response.ownerRecommendation,
            readinessLevel: response.readinessLevel,
            status: nextStatus,
            generatedByMode: 'gemini',
            metricsSnapshotJson: metricsJson,
            ownerDirectives: isOwner ? ownerDirectives : undefined,
            ownerReviewNotes: isOwner ? ownerReviewNotes : undefined,
          },
          isOwner
        );
        setStatusMsg('تمت إعادة صياغة التقييم وخطة التطوير بتوجيهات مالك المكتب.');
        await loadData();
      } else {
        const initialStatus: TraineeAssessmentStatus =
          isOwner && approveDirectlyOnSave ? 'approved' : 'pending_owner_review';
        const saved = await createTraineeEvaluation(
          firm.id,
          {
            traineeUid: targetTrainee.uid,
            traineeName: targetTrainee.displayName,
            periodLabel: periodLabel.trim() || 'الفترة الحالية',
            title: response.title,
            executiveSummary: response.executiveSummary,
            fullReportContent: response.fullReportContent,
            competencyScoresJson: scoresJson,
            strengths: response.strengths,
            weaknesses: response.weaknesses,
            developmentPlanJson: devPlanJson,
            ownerRecommendation: response.ownerRecommendation,
            readinessLevel: response.readinessLevel,
            status: initialStatus,
            ownerDirectives: ownerDirectives.trim() || undefined,
            sharedWithTrainee: isOwner && approveDirectlyOnSave ? shareDirectlyOnSave : false,
            generatedByMode: 'gemini',
            metricsSnapshotJson: metricsJson,
            createdByUid: currentMember.uid,
            createdByName: currentMember.displayName,
            isOwnerActor: isOwner,
          },
          userEmail
        );
        setEvaluations((prev) => [saved, ...prev]);
        setSelectedEvaluationId(saved.id);
        setStatusMsg(
          initialStatus === 'approved'
            ? 'تم إصدار التقييم واعتماده مباشرة من مالك المكتب.'
            : 'تم إعداد تقرير التقييم وخطة التطوير ورفعه لمراجعة واعتماد مالك المكتب.'
        );
      }
    } catch (err) {
      if (err instanceof SparkStaticBackendUnavailableError) {
        setError('يتطلب تشغيل وكيل الذكاء الخادم الحي للوصول إلى Gemini API.');
      } else {
        setError(err instanceof Error ? err.message : 'تعذر تشغيل وكيل تقييم المتدربين.');
      }
    } finally {
      setBusyAction(false);
    }
  };

  // --- Action: Owner Decision on Evaluation ---
  const handleOwnerEvalDecision = async (decision: 'approved' | 'revision_requested') => {
    if (!selectedEvaluation || !isOwner) return;
    if (decision === 'revision_requested' && !ownerReviewNotes.trim()) {
      setError('يرجى كتابة ملاحظات التعديل الموجهة للوكيل قبل طلب التعديل.');
      return;
    }

    setBusyAction(true);
    setError('');
    setStatusMsg('');
    try {
      await reviewTraineeEvaluationByOwner(firm.id, selectedEvaluation.id, {
        status: decision,
        sharedWithTrainee: decision === 'approved' ? shareToggleForReview : false,
        ownerReviewNotes: ownerReviewNotes.trim(),
        ownerDirectives: ownerDirectives.trim() || selectedEvaluation.ownerDirectives,
        ownerUid: currentMember.uid,
        ownerName: currentMember.displayName,
        ownerEmail: userEmail,
      });
      setStatusMsg(
        decision === 'approved'
          ? shareToggleForReview
            ? 'تم اعتماد التقييم ومشاركة خطة التطوير رسمياً في مساحة المتدرب.'
            : 'تم اعتماد التقييم وحفظه في سجل مالك المكتب.'
          : 'تم إرجاع التقييم مع توجيهات التعديل للمراجعة وإعادة الصياغة.'
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تنفيذ قرار مالك المكتب.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleDeleteEvaluation = async (evalId: string) => {
    if (!isOwner) return;
    setBusyAction(true);
    setError('');
    try {
      await deleteTraineeEvaluation(firm.id, evalId);
      setEvaluations((prev) => prev.filter((e) => e.id !== evalId));
      if (selectedEvaluationId === evalId) {
        setSelectedEvaluationId(null);
      }
      setStatusMsg('تم حذف تقرير التقييم من سجل المكتب.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حذف تقرير التقييم.');
    } finally {
      setBusyAction(false);
    }
  };

  // --- Action: Convert Development Goal into Practical Trainee Task ---
  const handleConvertGoalToTask = async (
    goal: TraineeDevelopmentGoal,
    idx: number,
    report: TraineeEvaluationReport
  ) => {
    if (!isAdmin) return;
    setConvertingGoalIndex(idx);
    setError('');
    setStatusMsg('');
    try {
      const targetDate = new Date(Date.now() + Math.max(1, goal.targetDays || 7) * 86_400_000)
        .toISOString()
        .slice(0, 10);

      await createTraineeWorkItem(
        firm.id,
        {
          traineeUid: report.traineeUid,
          traineeName: report.traineeName,
          title: goal.suggestedDrillTitle || `تدريب عملي: ${goal.area}`,
          instructions: `${goal.suggestedDrillInstructions}\n\nالهدف التطويري: ${goal.actionPlan}\nالمرجع التشريعي اليمني: ${goal.yemeniLawFocus}`,
          priority: goal.priority === 'high' ? 'high' : goal.priority === 'low' ? 'low' : 'medium',
          dueDate: targetDate,
          createdByUid: currentMember.uid,
          createdByName: currentMember.displayName,
        },
        userEmail
      );
      setStatusMsg(`تم تحويل الهدف التطويري "${goal.suggestedDrillTitle}" إلى تكليف عملي مُسند للمتدرب.`);
      if (onTaskAssigned) await onTaskAssigned();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحويل الهدف إلى تكليف عملي.');
    } finally {
      setConvertingGoalIndex(null);
    }
  };

  // --- Action: Generate Exam ---
  const handleGenerateExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetTrainee) {
      setError('يرجى تحديد المتدرب المستهدف أولاً.');
      return;
    }
    if (examTopic.trim().length < 2) {
      setError('يرجى إدخال محور الاختبار القانوني.');
      return;
    }
    if (mcqCount + scenarioCount < 1) {
      setError('يجب تحديد سؤال واحد على الأقل للاختبار.');
      return;
    }

    setBusyAction(true);
    setError('');
    setStatusMsg('');
    try {
      const latestEvalForTrainee = evaluations.find((ev) => ev.traineeUid === targetTrainee.uid);
      const generated = await postApiJson<AiGenerateExamResponse>('/api/agents/trainee-exam-generate', {
        firmName: firm.name,
        ownerName,
        traineeName: targetTrainee.displayName,
        topic: examTopic.trim(),
        difficulty: examDifficulty,
        mcqCount,
        scenarioCount,
        ownerDirectives: examDirectives.trim() || ownerDirectives.trim() || undefined,
        traineeWeaknessesContext: latestEvalForTrainee?.weaknesses.slice(0, 6),
        workRulesDigest: compiledTraineeData?.workRulesDigest.slice(0, 8),
      });
      setPreviewGeneratedExam(generated);
      setStatusMsg('تم تصميم الاختبار القانوني بنجاح. راجع الأسئلة ثم أسنده للمتدرب أو احفظه كمسودة.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إنشاء الاختبار القانوني بالوكيل.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleSaveGeneratedExam = async (saveAs: 'draft' | 'assigned') => {
    if (!previewGeneratedExam || !targetTrainee) return;
    setBusyAction(true);
    setError('');
    setStatusMsg('');
    try {
      const saved = await createTraineeExam(
        firm.id,
        {
          traineeUid: targetTrainee.uid,
          traineeName: targetTrainee.displayName,
          title: previewGeneratedExam.title,
          topic: examTopic.trim(),
          difficulty: examDifficulty,
          instructions: previewGeneratedExam.instructions,
          questionsJson: JSON.stringify(previewGeneratedExam.questions),
          maxTotalScore: previewGeneratedExam.maxTotalScore,
          status: saveAs,
          dueDate: examDueDate.trim() || undefined,
          ownerDirectives: (examDirectives || ownerDirectives).trim() || undefined,
          assignedByUid: currentMember.uid,
          assignedByName: currentMember.displayName,
        },
        userEmail
      );
      setExams((prev) => [saved, ...prev]);
      setSelectedExamId(saved.id);
      setPreviewGeneratedExam(null);
      setStatusMsg(
        saveAs === 'assigned'
          ? `تم إسناد الاختبار "${saved.title}" للمتدرب ${targetTrainee.displayName} بنجاح.`
          : `تم حفظ مسودة الاختبار "${saved.title}".`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ الاختبار في قاعدة البيانات.');
    } finally {
      setBusyAction(false);
    }
  };

  const handlePublishDraftExam = async (examId: string) => {
    setBusyAction(true);
    setError('');
    try {
      await publishTraineeExam(firm.id, examId);
      setStatusMsg('تم إرسال الاختبار وإسناده للمتدرب بنجاح.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إسناد الاختبار.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleAiGradeExam = async (exam: TraineeExamRecord) => {
    setBusyAction(true);
    setError('');
    setStatusMsg('');
    try {
      const questions = parseExamQuestions(exam.questionsJson);
      const answers = parseExamAnswers(exam.answersJson);
      const graded = await postApiJson<AiGradeExamResponse>('/api/agents/trainee-exam-grade', {
        firmName: firm.name,
        traineeName: exam.traineeName,
        examTitle: exam.title,
        topic: exam.topic,
        questions,
        answers,
        ownerDirectives: exam.ownerDirectives || ownerDirectives.trim() || undefined,
      });

      await gradeTraineeExamRecord(firm.id, exam.id, {
        answersJson: JSON.stringify(graded.gradedAnswers),
        totalScore: graded.totalScore,
        aiOverallFeedback: graded.aiOverallFeedback,
      });
      setStatusMsg('تم تصحيح الاختبار بالوكيل الذكي ورفعه لاعتماد مالك المكتب النهائي.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تصحيح الاختبار بالوكيل الذكي.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleOwnerApproveExam = async (exam: TraineeExamRecord) => {
    if (!isOwner) return;
    setBusyAction(true);
    setError('');
    setStatusMsg('');
    try {
      const parsedOverride = ownerScoreOverride.trim() ? Number(ownerScoreOverride) : undefined;
      await approveTraineeExamByOwner(firm.id, exam.id, {
        totalScore:
          parsedOverride !== undefined && Number.isFinite(parsedOverride)
            ? parsedOverride
            : exam.totalScore,
        ownerFinalNotes: ownerExamFinalNotes.trim(),
        ownerDirectives: exam.ownerDirectives || ownerDirectives.trim() || undefined,
        ownerUid: currentMember.uid,
        ownerName: currentMember.displayName,
        ownerEmail: userEmail,
      });
      setStatusMsg('تم اعتماد نتيجة الاختبار نهائياً من مالك المكتب وإتاحتها للمتدرب.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر اعتماد نتيجة الاختبار.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleDeleteExamRecord = async (examId: string) => {
    if (!isOwner) return;
    setBusyAction(true);
    setError('');
    try {
      await deleteTraineeExam(firm.id, examId);
      setExams((prev) => prev.filter((ex) => ex.id !== examId));
      if (selectedExamId === examId) setSelectedExamId(null);
      setStatusMsg('تم حذف سجل الاختبار.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حذف الاختبار.');
    } finally {
      setBusyAction(false);
    }
  };

  // --- Action: Trainee Submits Answers ---
  const handleTraineeSubmitExam = async (exam: TraineeExamRecord) => {
    if (exam.traineeUid !== currentMember.uid || exam.status !== 'assigned') return;
    const questions = parseExamQuestions(exam.questionsJson);
    const missingAny = questions.some((q) => {
      if (q.type === 'mcq') return typeof traineeDraftMcq[q.id] !== 'number';
      return !(traineeDraftText[q.id] || '').trim();
    });
    if (missingAny) {
      setError('يرجى الإجابة عن جميع أسئلة الاختبار قبل التسليم النهائي.');
      return;
    }

    setBusyAction(true);
    setError('');
    setStatusMsg('');
    try {
      const answersPayload: TraineeExamAnswer[] = questions.map((q) => ({
        questionId: q.id,
        ...(q.type === 'mcq' ? { selectedOptionIndex: traineeDraftMcq[q.id] } : {}),
        ...(q.type === 'scenario' ? { writtenAnswer: (traineeDraftText[q.id] || '').trim() } : {}),
      }));
      await submitTraineeExamAnswers(
        firm.id,
        exam.id,
        currentMember.uid,
        JSON.stringify(answersPayload),
        userEmail
      );
      setStatusMsg('تم تسليم إجاباتك بنجاح لمراجعتها وتصحيحها من الوكيل ومالك المكتب.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تسليم إجابات الاختبار.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleCopyWhatsApp = async (report: TraineeEvaluationReport) => {
    try {
      const text = formatTraineeEvaluationForWhatsApp(report, firm.name);
      await navigator.clipboard.writeText(text);
      setCopiedId(report.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setError('تعذر النسخ إلى الحافظة.');
    }
  };

  const selectedScores = useMemo(
    () => (selectedEvaluation ? parseCompetencyScores(selectedEvaluation.competencyScoresJson) : null),
    [selectedEvaluation]
  );

  const selectedDevPlan = useMemo(
    () => (selectedEvaluation ? parseDevelopmentPlan(selectedEvaluation.developmentPlanJson) : []),
    [selectedEvaluation]
  );

  const selectedExamQuestions = useMemo(
    () => (selectedExam ? parseExamQuestions(selectedExam.questionsJson) : []),
    [selectedExam]
  );

  const selectedExamAnswers = useMemo(
    () => (selectedExam ? parseExamAnswers(selectedExam.answersJson) : []),
    [selectedExam]
  );

  // ==================== TRAINEE SELF-SERVICE VIEW ====================
  if (!isAdmin) {
    return (
      <div className="space-y-6">
        <div className="rounded-xl border border-amber-300/60 dark:border-amber-800/50 bg-[#0f2137] text-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center shrink-0">
                <Award className="w-6 h-6 text-amber-300" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-white flex items-center gap-2">
                  <span>اختباراتي القانونية وخطة تطوير القدرات</span>
                </h2>
                <p className="text-xs text-slate-300 mt-1">
                  بإشراف مالك المكتب ({ownerName}) — حلّ الاختبارات المسندة إليك وتابع خطط التطوير المعتمدة.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void loadData()}
              disabled={loading}
              className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium text-white flex items-center gap-1.5 border border-white/15"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>تحديث</span>
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-300 bg-rose-50 dark:bg-rose-950/40 dark:border-rose-800 p-3.5 text-sm text-rose-800 dark:text-rose-200 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {statusMsg && (
          <div className="rounded-xl border border-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 dark:border-emerald-800 p-3.5 text-sm text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{statusMsg}</span>
          </div>
        )}

        {/* Section 1: Trainee Exams */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <ListChecks className="w-4 h-4 text-amber-600" />
              <span>الاختبارات القانونية المسندة ({exams.length})</span>
            </h3>
          </div>

          {loading ? (
            <div className="py-8 flex justify-center text-slate-500">
              <Loader2 className="w-5 h-5 animate-spin" />
            </div>
          ) : exams.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
              لا توجد اختبارات مسندة إليك حالياً. ستظهر هنا فور تكليفك من مالك المكتب.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-4 space-y-2">
                {exams.map((ex) => (
                  <button
                    key={ex.id}
                    type="button"
                    onClick={() => setSelectedExamId(ex.id)}
                    className={`w-full text-right p-3.5 rounded-xl border transition-all ${
                      selectedExam?.id === ex.id
                        ? 'border-amber-600 bg-amber-50/70 dark:bg-amber-950/30 dark:border-amber-500'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="text-xs font-bold text-slate-900 dark:text-white line-clamp-1">
                        {ex.title}
                      </span>
                      <span className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold shrink-0 ${getExamStatusStyle(ex.status)}`}>
                        {TRAINEE_EXAM_STATUS_LABELS_AR[ex.status]}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      المحور: {ex.topic}
                      {typeof ex.totalScore === 'number' && ex.status === 'owner_approved' && (
                        <span className="font-mono-num font-bold text-emerald-700 dark:text-emerald-300 mr-2">
                          · {ex.totalScore}/{ex.maxTotalScore}
                        </span>
                      )}
                    </div>
                  </button>
                ))}
              </div>

              <div className="lg:col-span-8">
                {selectedExam ? (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-4 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
                      <div>
                        <h4 className="text-base font-bold text-slate-900 dark:text-white">{selectedExam.title}</h4>
                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">{selectedExam.instructions}</p>
                        {selectedExam.dueDate && (
                          <p className="text-[11px] text-amber-700 dark:text-amber-300 mt-1 font-mono-num">
                            آخر موعد للتسليم: {selectedExam.dueDate}
                          </p>
                        )}
                      </div>
                      <span className={`px-2.5 py-1 rounded-lg border text-xs font-bold ${getExamStatusStyle(selectedExam.status)}`}>
                        {TRAINEE_EXAM_STATUS_LABELS_AR[selectedExam.status]}
                      </span>
                    </div>

                    {/* Questions */}
                    <div className="space-y-4">
                      {selectedExamQuestions.map((q, qIdx) => {
                        const gradedAns = selectedExamAnswers.find((a) => a.questionId === q.id);
                        const canEdit = selectedExam.status === 'assigned';
                        const showFeedback =
                          selectedExam.status === 'graded' || selectedExam.status === 'owner_approved';

                        return (
                          <div
                            key={q.id}
                            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="text-sm font-bold text-slate-900 dark:text-white">
                                {qIdx + 1}. {q.prompt}
                              </div>
                              <span className="text-xs font-mono-num font-bold text-slate-500 shrink-0">
                                ({q.maxPoints} درجة)
                              </span>
                            </div>

                            {q.type === 'mcq' && q.options && (
                              <div className="space-y-2">
                                {q.options.map((opt, optIdx) => {
                                  const checked = canEdit
                                    ? traineeDraftMcq[q.id] === optIdx
                                    : gradedAns?.selectedOptionIndex === optIdx;
                                  return (
                                    <label
                                      key={optIdx}
                                      className={`flex items-center gap-2.5 p-2.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                                        checked
                                          ? 'border-amber-600 bg-amber-50/70 dark:bg-amber-950/30 text-slate-900 dark:text-white font-semibold'
                                          : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                                      } ${!canEdit ? 'cursor-default' : ''}`}
                                    >
                                      <input
                                        type="radio"
                                        name={`q_${selectedExam.id}_${q.id}`}
                                        disabled={!canEdit}
                                        checked={checked}
                                        onChange={() =>
                                          setTraineeDraftMcq((prev) => ({ ...prev, [q.id]: optIdx }))
                                        }
                                        className="accent-amber-600"
                                      />
                                      <span>{opt}</span>
                                    </label>
                                  );
                                })}
                              </div>
                            )}

                            {q.type === 'scenario' && (
                              <textarea
                                rows={4}
                                disabled={!canEdit}
                                value={
                                  canEdit
                                    ? traineeDraftText[q.id] || ''
                                    : gradedAns?.writtenAnswer || ''
                                }
                                onChange={(e) =>
                                  setTraineeDraftText((prev) => ({ ...prev, [q.id]: e.target.value }))
                                }
                                placeholder="اكتب إجابتك القانونية مع ذكر السند التشريعي اليمني..."
                                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-xs text-slate-900 dark:text-white focus:border-amber-600 outline-none disabled:opacity-80"
                              />
                            )}

                            {showFeedback && gradedAns && (
                              <div className="rounded-lg border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/60 dark:bg-emerald-950/30 p-3 space-y-1.5 text-xs">
                                <div className="font-bold text-emerald-800 dark:text-emerald-300 font-mono-num">
                                  الدرجة المستحقة: {gradedAns.awardedPoints ?? 0} / {q.maxPoints}
                                </div>
                                {gradedAns.aiFeedback && (
                                  <p className="text-slate-700 dark:text-slate-200">{gradedAns.aiFeedback}</p>
                                )}
                                <p className="text-slate-600 dark:text-slate-300">
                                  <strong>الإجابة النموذجية ({q.yemeniLawBasis}):</strong> {q.modelAnswer}
                                </p>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {selectedExam.status === 'assigned' && (
                      <div className="flex justify-end pt-2">
                        <button
                          type="button"
                          onClick={() => void handleTraineeSubmitExam(selectedExam)}
                          disabled={busyAction}
                          className="px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center gap-2 disabled:opacity-50"
                        >
                          {busyAction ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                          <span>تسليم الإجابات النهائي للمكتب</span>
                        </button>
                      </div>
                    )}

                    {selectedExam.status === 'owner_approved' && (
                      <div className="rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50/80 dark:bg-emerald-950/40 p-4 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-bold text-emerald-900 dark:text-emerald-200">
                            النتيجة المعتمدة من مالك المكتب
                          </span>
                          <span className="text-lg font-mono-num font-bold text-emerald-700 dark:text-emerald-300">
                            {selectedExam.totalScore ?? 0} / {selectedExam.maxTotalScore}
                          </span>
                        </div>
                        {selectedExam.aiOverallFeedback && (
                          <p className="text-xs text-slate-700 dark:text-slate-200">{selectedExam.aiOverallFeedback}</p>
                        )}
                        {selectedExam.ownerFinalNotes && (
                          <p className="text-xs font-semibold text-emerald-900 dark:text-emerald-200">
                            توجيه مالك المكتب: {selectedExam.ownerFinalNotes}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            </div>
          )}
        </div>

        {/* Section 2: Shared Approved Evaluation & Development Plans */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
            <Target className="w-4 h-4 text-amber-600" />
            <span>خطط التطوير والتقييمات المعتمدة ({evaluations.length})</span>
          </h3>
          {evaluations.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-4 text-center">
              لم يعتمد مالك المكتب خطة تطوير مشاركة بعد.
            </p>
          ) : (
            <div className="space-y-4">
              {evaluations.map((ev) => {
                const scores = parseCompetencyScores(ev.competencyScoresJson);
                const plan = parseDevelopmentPlan(ev.developmentPlanJson);
                return (
                  <div
                    key={ev.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 bg-slate-50/60 dark:bg-slate-950/40"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h4 className="font-bold text-sm text-slate-900 dark:text-white">{ev.title}</h4>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {ev.periodLabel} · اعتماد: {ev.approvedByName || ownerName}
                        </p>
                      </div>
                      <span className="px-3 py-1 rounded-lg bg-[#0f2137] text-amber-300 text-xs font-mono-num font-bold">
                        التقييم العام: {scores.overallScore}/100
                      </span>
                    </div>
                    <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">{ev.executiveSummary}</p>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {COMPETENCY_LABELS.map((c) => (
                        <div key={c.key} className="space-y-1">
                          <div className="flex justify-between text-[11px] text-slate-600 dark:text-slate-300">
                            <span>{c.label}</span>
                            <span className="font-mono-num font-bold">{scores[c.key]}/100</span>
                          </div>
                          <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                            <div
                              className="h-full bg-amber-600 rounded-full"
                              style={{ width: `${scores[c.key]}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                    {plan.length > 0 && (
                      <div className="space-y-2 pt-2">
                        <div className="text-xs font-bold text-slate-800 dark:text-slate-200">أهداف التطوير العملي:</div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                          {plan.map((g, gi) => (
                            <div key={gi} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 text-xs space-y-1">
                              <div className="font-bold text-amber-700 dark:text-amber-300">{g.area}</div>
                              <p className="text-slate-700 dark:text-slate-300">{g.actionPlan}</p>
                              <div className="text-[11px] text-slate-500">المرجع: {g.yemeniLawFocus} · {g.targetDays} يوم</div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ==================== OWNER / ADMIN STUDIO VIEW ====================
  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="rounded-xl border border-amber-400/30 bg-[#0f2137] text-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center shrink-0">
              <Award className="w-6 h-6 text-amber-300" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold text-white">
                  وكيل تقييم وتأهيل المتدربين والاختبارات القانونية
                </h2>
                <span className="px-2 py-0.5 rounded border border-amber-400/40 bg-amber-500/15 text-amber-200 text-[11px] font-semibold">
                  تحت إشراف وتوجيه مالك المكتب
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-1 max-w-3xl">
                يقيس أداء المتدربين من المهام والمسودات والاختبارات، يبني خطط تطوير قدرات قابلة للتحويل لتكليفات عملية، ويُعد اختبارات قانونية يمنية يصححها ويرفع تقاريرها لاعتماد مالك المكتب ({ownerName}).
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading || busyAction}
            className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-semibold text-white flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>تحديث السجل</span>
          </button>
        </div>

        {/* Target Trainee Selector + Directives Quick Bar */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 mt-4 pt-4 border-t border-white/15">
          <div className="lg:col-span-4 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-slate-300">
              <span className="font-semibold">المتدرب / العضو المستهدف</span>
              <label className="flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeAllMembersInList}
                  onChange={(e) => setIncludeAllMembersInList(e.target.checked)}
                  className="accent-amber-400"
                />
                <span>إظهار كافة الأعضاء</span>
              </label>
            </div>
            <select
              value={targetTrainee?.uid || ''}
              onChange={(e) => setSelectedTraineeUid(e.target.value)}
              className="w-full rounded-xl border border-white/20 bg-slate-900/70 px-3 py-2 text-xs text-white focus:border-amber-400 outline-none"
            >
              {candidateTrainees.length === 0 ? (
                <option value="">لا يوجد متدربون مضافون حالياً</option>
              ) : (
                candidateTrainees.map((m) => (
                  <option key={m.uid} value={m.uid}>
                    {m.displayName} ({ROLE_LABELS_AR[m.role]})
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="lg:col-span-3 space-y-1.5">
            <label className="block text-[11px] font-semibold text-slate-300">
              فترة التقييم المرجعية
            </label>
            <input
              type="text"
              value={periodLabel}
              onChange={(e) => setPeriodLabel(e.target.value)}
              placeholder="مثال: الربع الأول 2026"
              className="w-full rounded-xl border border-white/20 bg-slate-900/70 px-3 py-2 text-xs text-white focus:border-amber-400 outline-none"
            />
          </div>

          <div className="lg:col-span-5 space-y-1.5">
            <label className="block text-[11px] font-semibold text-amber-200">
              توجيهات ومعايير مالك المكتب للوكيل (تُطبَّق فوراً في التقييم والاختبار)
            </label>
            <input
              type="text"
              value={ownerDirectives}
              onChange={(e) => setOwnerDirectives(e.target.value)}
              placeholder="مثال: ركّز على دقة الدفوع الشكلية، الالتزام بمواعيد الاستحقاق، وصياغة الطلبات الختامية..."
              className="w-full rounded-xl border border-amber-400/30 bg-slate-900/70 px-3 py-2 text-xs text-white placeholder:text-slate-400 focus:border-amber-400 outline-none"
            />
          </div>
        </div>
      </div>

      {/* Live Trainee Telemetry Strip */}
      {compiledTraineeData && (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
          {[
            { label: 'مهام منجزة', val: compiledTraineeData.metrics.completedTasks, tone: 'text-emerald-700 dark:text-emerald-300' },
            { label: 'قيد التنفيذ', val: compiledTraineeData.metrics.inProgressTasks, tone: 'text-sky-700 dark:text-sky-300' },
            { label: 'مهام متأخرة', val: compiledTraineeData.metrics.overdueTasks, tone: compiledTraineeData.metrics.overdueTasks > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-700 dark:text-slate-300' },
            { label: 'قضايا متابَعة', val: compiledTraineeData.metrics.casesFollowed, tone: 'text-slate-900 dark:text-white' },
            { label: 'مسودات', val: compiledTraineeData.metrics.draftsCreated, tone: 'text-slate-900 dark:text-white' },
            { label: 'اختبارات مصححة', val: compiledTraineeData.metrics.examsCompleted, tone: 'text-amber-700 dark:text-amber-300' },
            {
              label: 'متوسط الاختبارات',
              val:
                compiledTraineeData.metrics.averageExamPercent !== null
                  ? `${compiledTraineeData.metrics.averageExamPercent}%`
                  : '—',
              tone: 'text-amber-700 dark:text-amber-300',
            },
          ].map((kpi) => (
            <div
              key={kpi.label}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2.5"
            >
              <div className="text-[11px] text-slate-500 dark:text-slate-400">{kpi.label}</div>
              <div className={`text-lg font-bold font-mono-num mt-0.5 ${kpi.tone}`}>{kpi.val}</div>
            </div>
          ))}
        </div>
      )}

      {/* Alerts */}
      {error && (
        <div className="rounded-xl border border-rose-300 bg-rose-50 dark:bg-rose-950/40 dark:border-rose-800 p-3.5 text-sm text-rose-800 dark:text-rose-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {statusMsg && (
        <div className="rounded-xl border border-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 dark:border-emerald-800 p-3.5 text-sm text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {/* Underline Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800">
        {[
          { id: 'evaluation' as const, label: 'تقييم الأداء وخطة التطوير', icon: GraduationCap },
          { id: 'exams' as const, label: `الاختبارات القانونية والتصحيح (${exams.length})`, icon: ListChecks },
          { id: 'reports_log' as const, label: `سجل التقارير المرفوعة للمالك (${evaluations.length})`, icon: BookOpen },
        ].map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-3.5 py-2.5 text-xs font-bold border-b-2 transition-colors flex items-center gap-1.5 ${
                active
                  ? 'border-amber-600 text-amber-700 dark:text-amber-300'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* ==================== TAB 1: EVALUATION & DEVELOPMENT PLAN ==================== */}
      {subTab === 'evaluation' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left Control & History Column */}
          <div className="lg:col-span-4 space-y-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-amber-600" />
                  <span>تشغيل وكيل التقييم الذكي</span>
                </h3>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                يحلّل جميع تكليفات {targetTrainee?.displayName || 'المتدرب'} ومسوداته ونتائج اختباراته والتزامه بقواعد المكتب ويعد خطة تطوير عملية.
              </p>

              {isOwner && (
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3 space-y-2 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={approveDirectlyOnSave}
                      onChange={(e) => setApproveDirectlyOnSave(e.target.checked)}
                      className="accent-amber-600"
                    />
                    <span>اعتماد التقييم مباشرة بصفتك مالك المكتب</span>
                  </label>
                  {approveDirectlyOnSave && (
                    <label className="flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={shareDirectlyOnSave}
                        onChange={(e) => setShareDirectlyOnSave(e.target.checked)}
                        className="accent-amber-600"
                      />
                      <span>مشاركة خطة التطوير فوراً مع المتدرب</span>
                    </label>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={() => void handleRunAiEvaluation('new')}
                disabled={busyAction || !targetTrainee}
                className="w-full py-2.5 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {busyAction ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                <span>تقييم الأداء وبناء خطة التطوير</span>
              </button>
            </div>

            {/* Evaluations for Selected Trainee / Office */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  تقارير التقييم المحفوظة ({evaluations.length})
                </h4>
              </div>
              {loading ? (
                <div className="py-6 flex justify-center text-slate-400">
                  <Loader2 className="w-4 h-4 animate-spin" />
                </div>
              ) : evaluations.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-4">
                  لا توجد تقارير تقييم محفوظة بعد. اضغط على زر التقييم أعلاه لبدء أول تقييم.
                </p>
              ) : (
                <div className="space-y-2 max-h-[420px] overflow-y-auto">
                  {evaluations.map((ev) => {
                    const sc = parseCompetencyScores(ev.competencyScoresJson);
                    return (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={() => setSelectedEvaluationId(ev.id)}
                        className={`w-full text-right p-3 rounded-xl border transition-colors ${
                          selectedEvaluation?.id === ev.id
                            ? 'border-amber-600 bg-amber-50/70 dark:bg-amber-950/30 dark:border-amber-500'
                            : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="text-xs font-bold text-slate-900 dark:text-white line-clamp-1">
                            {ev.traineeName}
                          </span>
                          <span className="font-mono-num text-xs font-bold text-amber-700 dark:text-amber-300">
                            {sc.overallScore}/100
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mb-1.5">
                          {ev.periodLabel}
                        </div>
                        <span className={`inline-block px-2 py-0.5 rounded border text-[10px] font-semibold ${getEvalStatusStyle(ev.status)}`}>
                          {TRAINEE_ASSESSMENT_STATUS_LABELS_AR[ev.status]}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Right Detailed Report & Development Plan Column */}
          <div className="lg:col-span-8 space-y-4">
            {!selectedEvaluation ? (
              <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-10 text-center space-y-2">
                <GraduationCap className="w-10 h-10 text-amber-600 mx-auto" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  اختر تقريراً أو شغّل التقييم الذكي للمتدرب
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  سيصدر الوكيل بطاقة كفاءات من 5 محاور، وخطة تطوير عملية قابلة للتحويل لتكليفات مباشرة، وتقريراً رسمياً لمالك المكتب.
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5">
                {/* Report Header + Export Buttons */}
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <span className={`px-2.5 py-0.5 rounded-lg border text-[11px] font-bold ${getEvalStatusStyle(selectedEvaluation.status)}`}>
                        {TRAINEE_ASSESSMENT_STATUS_LABELS_AR[selectedEvaluation.status]}
                      </span>
                      <span className={`px-2.5 py-0.5 rounded-lg border text-[11px] font-semibold ${getReadinessStyle(selectedEvaluation.readinessLevel)}`}>
                        {TRAINEE_READINESS_LABELS_AR[selectedEvaluation.readinessLevel]}
                      </span>
                      {selectedEvaluation.sharedWithTrainee && (
                        <span className="px-2 py-0.5 rounded-lg border border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-300 text-[11px] font-semibold">
                          مشارك مع المتدرب
                        </span>
                      )}
                    </div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white">
                      {selectedEvaluation.title}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      المتدرب: {selectedEvaluation.traineeName} · الفترة: {selectedEvaluation.periodLabel} · أعدّه: {selectedEvaluation.createdByName}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setWordModalOpen(true)}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5"
                    >
                      <FileCode className="w-3.5 h-3.5 text-amber-600" />
                      <span>معاينة / Word / PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopyWhatsApp(selectedEvaluation)}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5"
                    >
                      {copiedId === selectedEvaluation.id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>نسخ ملخص</span>
                    </button>
                    {onSendOutputToEditor && (
                      <button
                        type="button"
                        onClick={() =>
                          onSendOutputToEditor({
                            title: selectedEvaluation.title,
                            content: selectedEvaluation.fullReportContent,
                          })
                        }
                        className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5"
                      >
                        <FilePenLine className="w-3.5 h-3.5" />
                        <span>فتح في المحرر</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* 5-Axis Competency Rubric */}
                {selectedScores && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/50 p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                        مصفوفة الكفاءات المهنية والقضائية
                      </span>
                      <span className="px-3 py-1 rounded-lg bg-[#0f2137] text-amber-300 text-xs font-mono-num font-bold">
                        التقييم العام: {selectedScores.overallScore} / 100
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {COMPETENCY_LABELS.map((c) => {
                        const score = selectedScores[c.key];
                        const barColor =
                          score >= 80
                            ? 'bg-emerald-600'
                            : score >= 60
                            ? 'bg-amber-600'
                            : 'bg-rose-600';
                        return (
                          <div key={c.key} className="space-y-1">
                            <div className="flex justify-between text-xs text-slate-700 dark:text-slate-300">
                              <span>{c.label}</span>
                              <span className="font-mono-num font-bold">{score}%</span>
                            </div>
                            <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                              <div className={`h-full rounded-full ${barColor}`} style={{ width: `${score}%` }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Executive Summary + Strengths / Weaknesses */}
                <div className="space-y-3">
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 bg-white dark:bg-slate-900">
                    <div className="text-xs font-bold text-slate-800 dark:text-slate-200 mb-1.5">
                      الملخص التنفيذي لمالك المكتب
                    </div>
                    <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                      {selectedEvaluation.executiveSummary}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/20 p-3.5 space-y-2">
                      <div className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                        نقاط القوة المثبتة
                      </div>
                      <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                        {selectedEvaluation.strengths.map((st, idx) => (
                          <li key={idx} className="flex items-start gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                            <span>{st}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/50 dark:bg-rose-950/20 p-3.5 space-y-2">
                      <div className="text-xs font-bold text-rose-800 dark:text-rose-300">
                        جوانب القصور ومجالات التطوير
                      </div>
                      <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                        {selectedEvaluation.weaknesses.map((wk, idx) => (
                          <li key={idx} className="flex items-start gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                            <span>{wk}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>

                {/* Actionable Development Plan with 1-Click Task Conversion */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <Target className="w-4 h-4 text-amber-600" />
                      <span>خطة تطوير القدرات العملية ({selectedDevPlan.length})</span>
                    </h4>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {selectedDevPlan.map((goal, idx) => (
                      <div
                        key={idx}
                        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-3.5 flex flex-col justify-between gap-3"
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-slate-900 dark:text-white">
                              {goal.area}
                            </span>
                            <span className="text-[10px] font-mono-num px-2 py-0.5 rounded bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300 font-bold">
                              {goal.targetDays} يوم
                            </span>
                          </div>
                          <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                            {goal.actionPlan}
                          </p>
                          <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-2.5 text-[11px] space-y-1">
                            <div className="font-bold text-amber-700 dark:text-amber-300">
                              التدريب المقترح: {goal.suggestedDrillTitle}
                            </div>
                            <p className="text-slate-600 dark:text-slate-400">
                              {goal.suggestedDrillInstructions}
                            </p>
                            <div className="text-slate-500">السند التشريعي: {goal.yemeniLawFocus}</div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => void handleConvertGoalToTask(goal, idx, selectedEvaluation)}
                          disabled={convertingGoalIndex === idx}
                          className="w-full py-2 px-3 rounded-lg border border-amber-600/50 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:hover:bg-amber-900/50 text-amber-900 dark:text-amber-200 text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
                        >
                          {convertingGoalIndex === idx ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <PlusCircle className="w-3.5 h-3.5" />
                          )}
                          <span>تحويل لتكليف تدريبي عملي</span>
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Owner Recommendation & Full Formal Report */}
                <div className="rounded-xl border border-amber-300/60 dark:border-amber-800/60 bg-amber-50/50 dark:bg-amber-950/20 p-4 space-y-2">
                  <div className="text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-amber-600" />
                    <span>توصية الوكيل المرفوعة لمالك المكتب</span>
                  </div>
                  <p className="text-xs text-slate-800 dark:text-slate-200 leading-relaxed">
                    {selectedEvaluation.ownerRecommendation}
                  </p>
                </div>

                <details className="rounded-xl border border-slate-200 dark:border-slate-800 p-4">
                  <summary className="cursor-pointer text-xs font-bold text-slate-800 dark:text-slate-200">
                    عرض نص التقرير الرسمي الكامل المرفوع لمالك المكتب
                  </summary>
                  <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                    {selectedEvaluation.fullReportContent}
                  </div>
                </details>

                {/* Strict Owner Supervision & Review Controls */}
                <div className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <UserCheck className="w-4 h-4 text-amber-600" />
                      <span>صلاحية الاعتماد والتوجيه لمالك المكتب</span>
                    </h4>
                  </div>

                  {isOwner ? (
                    <>
                      <textarea
                        rows={2}
                        value={ownerReviewNotes}
                        onChange={(e) => setOwnerReviewNotes(e.target.value)}
                        placeholder="أضف توجيهاتك أو ملاحظات التعديل على التقييم والخطة..."
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 text-xs text-slate-900 dark:text-white focus:border-amber-600 outline-none"
                      />
                      <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={shareToggleForReview}
                          onChange={(e) => setShareToggleForReview(e.target.checked)}
                          className="accent-amber-600"
                        />
                        <span>إتاحة خطة التطوير المعتمدة للمتدرب للاطلاع عليها في مساحته</span>
                      </label>
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleOwnerEvalDecision('approved')}
                            disabled={busyAction}
                            className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            <span>اعتماد التقييم رسمياً</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleOwnerEvalDecision('revision_requested')}
                            disabled={busyAction}
                            className="px-4 py-2 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                          >
                            <RotateCcw className="w-4 h-4" />
                            <span>طلب تعديل بملاحظاتي</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleRunAiEvaluation('regenerate_selected')}
                            disabled={busyAction}
                            className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-700 dark:hover:bg-slate-600 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                          >
                            <Sparkles className="w-4 h-4 text-amber-300" />
                            <span>إعادة الصياغة بتوجيهاتي</span>
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => void handleDeleteEvaluation(selectedEvaluation.id)}
                          disabled={busyAction}
                          className="px-3 py-2 rounded-xl text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-semibold flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>حذف</span>
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="space-y-2 text-xs text-slate-600 dark:text-slate-300">
                      <p>
                        الاعتماد النهائي ومشاركة الخطة أو حذف التقرير مخصص حصراً لمالك المكتب ({ownerName}).
                      </p>
                      {selectedEvaluation.ownerReviewNotes && (
                        <div className="rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/30 p-2.5 text-amber-900 dark:text-amber-200">
                          <strong>ملاحظات مالك المكتب:</strong> {selectedEvaluation.ownerReviewNotes}
                        </div>
                      )}
                      {selectedEvaluation.status === 'revision_requested' && (
                        <button
                          type="button"
                          onClick={() => void handleRunAiEvaluation('regenerate_selected')}
                          disabled={busyAction}
                          className="px-4 py-2 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                        >
                          <Sparkles className="w-4 h-4" />
                          <span>إعادة الصياغة بتوجيه المالك وإعادة الرفع</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== TAB 2: EXAMS GENERATOR & GRADER ==================== */}
      {subTab === 'exams' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Exam Builder Form */}
          <div className="lg:col-span-5 space-y-4">
            <form
              onSubmit={handleGenerateExam}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3.5"
            >
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <HelpCircle className="w-4 h-4 text-amber-600" />
                <span>تصميم اختبار قانوني للمتدرب بالوكيل</span>
              </h3>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  موضوع / محور الاختبار القانوني
                </label>
                <select
                  value={EXAM_TOPIC_PRESETS.includes(examTopic) ? examTopic : '__custom'}
                  onChange={(e) => {
                    if (e.target.value !== '__custom') setExamTopic(e.target.value);
                    else setExamTopic('');
                  }}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white outline-none focus:border-amber-600"
                >
                  {EXAM_TOPIC_PRESETS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                  <option value="__custom">تحديد محور مخصص...</option>
                </select>
                {!EXAM_TOPIC_PRESETS.includes(examTopic) && (
                  <input
                    type="text"
                    value={examTopic}
                    onChange={(e) => setExamTopic(e.target.value)}
                    placeholder="اكتب محور الاختبار القانوني المخصص..."
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white outline-none focus:border-amber-600 mt-1.5"
                  />
                )}
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                    المستوى
                  </label>
                  <select
                    value={examDifficulty}
                    onChange={(e) => setExamDifficulty(e.target.value as TraineeExamDifficulty)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs text-slate-900 dark:text-white outline-none"
                  >
                    <option value="foundational">تأسيسي</option>
                    <option value="intermediate">متوسط</option>
                    <option value="advanced">متقدم</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                    اختيار متعدد
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={8}
                    value={mcqCount}
                    onChange={(e) => setMcqCount(Math.max(0, Math.min(8, Number(e.target.value) || 0)))}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono-num text-slate-900 dark:text-white outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                    حالات عملية
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={4}
                    value={scenarioCount}
                    onChange={(e) => setScenarioCount(Math.max(0, Math.min(4, Number(e.target.value) || 0)))}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono-num text-slate-900 dark:text-white outline-none"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  آخر موعد للتسليم (اختياري)
                </label>
                <input
                  type="date"
                  value={examDueDate}
                  onChange={(e) => setExamDueDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono-num text-slate-900 dark:text-white outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  توجيهات خاصة للاختبار (اختياري)
                </label>
                <textarea
                  rows={2}
                  value={examDirectives}
                  onChange={(e) => setExamDirectives(e.target.value)}
                  placeholder="مثال: ركّز على مواعيد الطعن بالاستئناف وفق قانون المرافعات اليمني..."
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-2.5 text-xs text-slate-900 dark:text-white outline-none focus:border-amber-600"
                />
              </div>

              <button
                type="submit"
                disabled={busyAction || !targetTrainee}
                className="w-full py-2.5 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {busyAction ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                <span>توليد الاختبار لـ {targetTrainee?.displayName || 'المتدرب'}</span>
              </button>
            </form>

            {/* Generated Exam Preview Before Saving */}
            {previewGeneratedExam && (
              <div className="rounded-xl border border-amber-400/60 bg-amber-50/70 dark:bg-amber-950/30 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-amber-900 dark:text-amber-200">
                    معاينة الاختبار المولّد ({previewGeneratedExam.questions.length} سؤال · {previewGeneratedExam.maxTotalScore} درجة)
                  </span>
                </div>
                <div className="text-xs font-bold text-slate-900 dark:text-white">
                  {previewGeneratedExam.title}
                </div>
                <div className="max-h-60 overflow-y-auto space-y-2">
                  {previewGeneratedExam.questions.map((q, idx) => (
                    <div key={q.id} className="rounded-lg border border-amber-200 dark:border-amber-900 bg-white dark:bg-slate-900 p-2.5 text-xs space-y-1">
                      <div className="font-bold text-slate-900 dark:text-white">
                        {idx + 1}. {q.prompt} ({q.maxPoints} د)
                      </div>
                      <div className="text-[11px] text-slate-500">السند: {q.yemeniLawBasis}</div>
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleSaveGeneratedExam('assigned')}
                    disabled={busyAction}
                    className="flex-1 py-2 px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>إسناد للمتدرب فوراً</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveGeneratedExam('draft')}
                    disabled={busyAction}
                    className="py-2 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200"
                  >
                    حفظ كمسودة
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Right: Firm Exams List & Grading / Owner Approval */}
          <div className="lg:col-span-7 space-y-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <ClipboardCheck className="w-4 h-4 text-amber-600" />
                  <span>سجل اختبارات المتدربين وتصحيحها ({exams.length})</span>
                </h3>
              </div>

              {exams.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-6">
                  لا توجد اختبارات مسجلة بعد. صمّم أول اختبار للمتدرب من اللوحة الجانبية.
                </p>
              ) : (
                <>
                  <div className="flex flex-wrap gap-2">
                    {exams.map((ex) => (
                      <button
                        key={ex.id}
                        type="button"
                        onClick={() => setSelectedExamId(ex.id)}
                        className={`text-right px-3 py-2 rounded-xl border text-xs transition-all ${
                          selectedExam?.id === ex.id
                            ? 'border-amber-600 bg-amber-50/70 dark:bg-amber-950/30 dark:border-amber-500 font-bold'
                            : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <div className="text-slate-900 dark:text-white">{ex.traineeName}: {ex.title}</div>
                        <div className="flex items-center gap-2 mt-1">
                          <span className={`px-1.5 py-0.5 rounded border text-[10px] ${getExamStatusStyle(ex.status)}`}>
                            {TRAINEE_EXAM_STATUS_LABELS_AR[ex.status]}
                          </span>
                          {typeof ex.totalScore === 'number' && (
                            <span className="font-mono-num text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                              {ex.totalScore}/{ex.maxTotalScore}
                            </span>
                          )}
                        </div>
                      </button>
                    ))}
                  </div>

                  {selectedExam && (
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 p-4 space-y-4">
                      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
                        <div>
                          <h4 className="text-sm font-bold text-slate-900 dark:text-white">{selectedExam.title}</h4>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            المتدرب: {selectedExam.traineeName} · المستوى: {TRAINEE_EXAM_DIFFICULTY_LABELS_AR[selectedExam.difficulty]} · الدرجة العظمى: {selectedExam.maxTotalScore}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold ${getExamStatusStyle(selectedExam.status)}`}>
                            {TRAINEE_EXAM_STATUS_LABELS_AR[selectedExam.status]}
                          </span>
                        </div>
                      </div>

                      {/* Questions + Answers + Feedback */}
                      <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
                        {selectedExamQuestions.map((q, qIdx) => {
                          const ans = selectedExamAnswers.find((a) => a.questionId === q.id);
                          return (
                            <div
                              key={q.id}
                              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-2 text-xs"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <span className="font-bold text-slate-900 dark:text-white">
                                  {qIdx + 1}. {q.prompt}
                                </span>
                                <span className="font-mono-num text-slate-500 shrink-0">
                                  {typeof ans?.awardedPoints === 'number'
                                    ? `${ans.awardedPoints}/${q.maxPoints}`
                                    : `${q.maxPoints} د`}
                                </span>
                              </div>
                              {q.type === 'mcq' && q.options && (
                                <div className="text-[11px] text-slate-600 dark:text-slate-300 space-y-0.5">
                                  <div>
                                    إجابة المتدرب:{' '}
                                    <strong className="text-slate-900 dark:text-white">
                                      {typeof ans?.selectedOptionIndex === 'number'
                                        ? q.options[ans.selectedOptionIndex] || '-'
                                        : 'لم يُجب بعد'}
                                    </strong>
                                  </div>
                                  <div className="text-emerald-700 dark:text-emerald-300">
                                    الصحيح: {typeof q.correctOptionIndex === 'number' ? q.options[q.correctOptionIndex] : '-'}
                                  </div>
                                </div>
                              )}
                              {q.type === 'scenario' && (
                                <div className="rounded-lg bg-slate-50 dark:bg-slate-950 p-2.5 text-[11px] text-slate-700 dark:text-slate-300">
                                  <strong>إجابة المتدرب:</strong>{' '}
                                  {ans?.writtenAnswer || 'لم يُسلّم الإجابة بعد'}
                                </div>
                              )}
                              {ans?.aiFeedback && (
                                <div className="rounded-lg border border-sky-200 dark:border-sky-900 bg-sky-50/70 dark:bg-sky-950/30 p-2 text-[11px] text-sky-900 dark:text-sky-200">
                                  <strong>تعليق الوكيل:</strong> {ans.aiFeedback}
                                </div>
                              )}
                              <div className="text-[11px] text-slate-500">
                                <strong>السند والإجابة النموذجية ({q.yemeniLawBasis}):</strong> {q.modelAnswer}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {selectedExam.aiOverallFeedback && (
                        <div className="rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/30 p-3 text-xs text-slate-800 dark:text-slate-200">
                          <strong>خلاصة تصحيح الوكيل:</strong> {selectedExam.aiOverallFeedback}
                        </div>
                      )}

                      {/* Exam Workflow Actions */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                        <div className="flex flex-wrap items-center gap-2">
                          {selectedExam.status === 'draft' && (
                            <button
                              type="button"
                              onClick={() => void handlePublishDraftExam(selectedExam.id)}
                              disabled={busyAction}
                              className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center gap-1.5"
                            >
                              <Send className="w-3.5 h-3.5" />
                              <span>إرسال وإسناد للمتدرب</span>
                            </button>
                          )}
                          {(selectedExam.status === 'submitted' || selectedExam.status === 'graded') && (
                            <button
                              type="button"
                              onClick={() => void handleAiGradeExam(selectedExam)}
                              disabled={busyAction}
                              className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-700 text-white text-xs font-bold flex items-center gap-1.5"
                            >
                              {busyAction ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5 text-amber-300" />}
                              <span>تصحيح ذكي بالوكيل</span>
                            </button>
                          )}
                        </div>

                        {isOwner && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteExamRecord(selectedExam.id)}
                            disabled={busyAction}
                            className="px-3 py-1.5 rounded-xl text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-semibold flex items-center gap-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>حذف الاختبار</span>
                          </button>
                        )}
                      </div>

                      {/* Owner Final Approval Panel for Exam */}
                      {isOwner && (selectedExam.status === 'graded' || selectedExam.status === 'owner_approved') && (
                        <div className="rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/30 p-3.5 space-y-2.5">
                          <div className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                            اعتماد النتيجة النهائية من مالك المكتب
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                            <div>
                              <label className="block text-[11px] text-slate-600 dark:text-slate-300 mb-1">
                                الدرجة النهائية (من {selectedExam.maxTotalScore})
                              </label>
                              <input
                                type="number"
                                step="0.5"
                                min={0}
                                max={selectedExam.maxTotalScore}
                                value={ownerScoreOverride}
                                onChange={(e) => setOwnerScoreOverride(e.target.value)}
                                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-mono-num text-slate-900 dark:text-white"
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <label className="block text-[11px] text-slate-600 dark:text-slate-300 mb-1">
                                توجيه وملاحظة مالك المكتب الختامية للمتدرب
                              </label>
                              <input
                                type="text"
                                value={ownerExamFinalNotes}
                                onChange={(e) => setOwnerExamFinalNotes(e.target.value)}
                                placeholder="ملاحظة اعتمادية للمتدرب..."
                                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-white"
                              />
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleOwnerApproveExam(selectedExam)}
                            disabled={busyAction}
                            className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center gap-1.5"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            <span>اعتماد النتيجة وإتاحتها للمتدرب</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 3: REPORTS LOG FOR OWNER ==================== */}
      {subTab === 'reports_log' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              سجل التقارير التقييمية المرفوعة لمالك المكتب
            </h3>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'الكل' },
                  { id: 'pending_owner_review', label: 'بانتظار الاعتماد' },
                  { id: 'revision_requested', label: 'مطلوب تعديل' },
                  { id: 'approved', label: 'معتمد' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setLogFilterStatus(f.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                    logFilterStatus === f.id
                      ? 'border-amber-600 bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {filteredLogEvaluations.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-8">
              لا توجد تقارير مطابقة للتصفية الحالية.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-3 font-semibold">المتدرب</th>
                    <th className="py-2.5 px-3 font-semibold">الفترة</th>
                    <th className="py-2.5 px-3 font-semibold">التقييم العام</th>
                    <th className="py-2.5 px-3 font-semibold">الجاهزية المهنية</th>
                    <th className="py-2.5 px-3 font-semibold">الحالة</th>
                    <th className="py-2.5 px-3 font-semibold">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredLogEvaluations.map((ev) => {
                    const sc = parseCompetencyScores(ev.competencyScoresJson);
                    return (
                      <tr key={ev.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="py-3 px-3 font-bold text-slate-900 dark:text-white">{ev.traineeName}</td>
                        <td className="py-3 px-3 text-slate-600 dark:text-slate-300">{ev.periodLabel}</td>
                        <td className="py-3 px-3 font-mono-num font-bold text-amber-700 dark:text-amber-300">
                          {sc.overallScore}/100
                        </td>
                        <td className="py-3 px-3">
                          <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${getReadinessStyle(ev.readinessLevel)}`}>
                            {TRAINEE_READINESS_LABELS_AR[ev.readinessLevel]}
                          </span>
                        </td>
                        <td className="py-3 px-3">
                          <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${getEvalStatusStyle(ev.status)}`}>
                            {TRAINEE_ASSESSMENT_STATUS_LABELS_AR[ev.status]}
                          </span>
                        </td>
                        <td className="py-3 px-3">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedEvaluationId(ev.id);
                              setSubTab('evaluation');
                            }}
                            className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-semibold text-slate-800 dark:text-slate-200"
                          >
                            عرض ومراجعة
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Word / PDF A4 Preview Modal */}
      {selectedEvaluation && wordModalOpen && (
        <WordDocumentPreviewEditorModal
          isOpen={wordModalOpen}
          onClose={() => setWordModalOpen(false)}
          initialTitle={selectedEvaluation.title}
          initialDocType="تقرير تقييم وتأهيل متدرب قانوني"
          initialContent={selectedEvaluation.fullReportContent}
          initialStatus={selectedEvaluation.status === 'approved' ? 'approved' : 'draft'}
          statusLabel={TRAINEE_ASSESSMENT_STATUS_LABELS_AR[selectedEvaluation.status]}
          initialHideDraftBanner={selectedEvaluation.status === 'approved'}
          summaryRows={
            selectedScores
              ? [
                  { label: 'المتدرب', value: selectedEvaluation.traineeName },
                  { label: 'الفترة', value: selectedEvaluation.periodLabel },
                  { label: 'التقييم العام', value: `${selectedScores.overallScore}/100` },
                  { label: 'الجاهزية', value: TRAINEE_READINESS_LABELS_AR[selectedEvaluation.readinessLevel] },
                ]
              : undefined
          }
          tableColumns={['المحور التطويري', 'الخطة العملية', 'السند التشريعي اليمني', 'المدة (أيام)']}
          tableRows={
            selectedDevPlan.length > 0
              ? selectedDevPlan.map((g) => [g.area, g.actionPlan, g.yemeniLawFocus, String(g.targetDays)])
              : undefined
          }
          letterhead={letterhead}
          fileNamePrefix={`تقييم_المتدرب_${selectedEvaluation.traineeName.replace(/\s+/g, '_')}`}
        />
      )}
    </div>
  );
};
