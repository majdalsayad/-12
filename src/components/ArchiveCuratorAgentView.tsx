import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Check,
  CheckCircle2,
  Copy,
  FileCode,
  FilePenLine,
  FolderKanban,
  FolderTree,
  Layers,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import {
  compileKnowledgeAndArchiveData,
  formatArchiveReportForWhatsApp,
  parseArchiveActions,
  parseArchiveMetrics,
  parseArchiveTaxonomy,
} from '../lib/archiveCuratorEngine.ts';
import { resolveFirmLetterhead } from '../lib/letterhead.ts';
import {
  approveArchiveItemByOwner,
  createArchiveItem,
  createArchiveSupervisionReport,
  deleteArchiveSupervisionReport,
  listArchiveItems,
  listArchiveSupervisionReports,
  listConsultations,
  listPowersOfAttorney,
  reviewArchiveSupervisionReportByOwner,
  updateArchiveItemOrganization,
  updateArchiveSupervisionReportContent,
} from '../services/firmService.ts';
import {
  postApiJson,
  SparkStaticBackendUnavailableError,
} from '../services/sparkPlatformClient.ts';
import { WordDocumentPreviewEditorModal } from './WordDocumentPreviewEditorModal.tsx';
import {
  ARCHIVE_SUPERVISION_SCOPE_LABELS_AR,
  ARCHIVE_SUPERVISION_STATUS_LABELS_AR,
  LEGAL_ARCHIVE_CATEGORY_LABELS_AR,
  type ArchiveOrganizationAction,
  type ArchiveSupervisionReport,
  type ArchiveSupervisionScope,
  type ArchiveTaxonomyRule,
  type Firm,
  type FirmMember,
  type LegalArchiveItem,
  type LegalCase,
  type LegalConsultation,
  type LegalDraft,
  type PowerOfAttorney,
  type YemeniLegislation,
} from '../types/legal.ts';

export interface ArchiveCuratorAgentViewProps {
  firm: Firm;
  currentMember: FirmMember;
  userEmail: string;
  cases: LegalCase[];
  drafts: LegalDraft[];
  customLaws: YemeniLegislation[];
  archiveItemsOverride?: LegalArchiveItem[];
  consultationsOverride?: LegalConsultation[];
  poasOverride?: PowerOfAttorney[];
  onArchiveChanged?: () => Promise<void> | void;
  onOpenArchiveRegistry?: () => void;
  onSendOutputToEditor?: (params: {
    title: string;
    content: string;
    citations?: string[];
  }) => void;
}

interface AiAuditResponse {
  title: string;
  executiveSummary: string;
  fullReportContent: string;
  taxonomyRecommendations: ArchiveTaxonomyRule[];
  findings: string[];
  organizationActions: ArchiveOrganizationAction[];
  ownerRecommendation: string;
}

const STATUS_BADGE: Record<ArchiveSupervisionReport['status'], string> = {
  draft: 'text-slate-600 dark:text-slate-300',
  pending_owner_review: 'text-amber-700 dark:text-amber-400',
  revision_requested: 'text-rose-700 dark:text-rose-400',
  approved: 'text-emerald-700 dark:text-emerald-400',
  applied: 'text-sky-700 dark:text-sky-400',
};

const ACTION_KIND_LABELS: Record<ArchiveOrganizationAction['actionKind'], string> = {
  reindex_folder: 'إعادة فهرسة ومجلد',
  archive_case: 'أرشفة قضية منتهية',
  archive_draft: 'أرشفة محرر معتمد',
  tag_standardize: 'توحيد الوسوم',
  flag_duplicate: 'معالجة تكرار',
  knowledge_link: 'ربط معرفي مرجعي',
};

export const ArchiveCuratorAgentView: React.FC<ArchiveCuratorAgentViewProps> = ({
  firm,
  currentMember,
  userEmail,
  cases,
  drafts,
  customLaws,
  archiveItemsOverride,
  consultationsOverride,
  poasOverride,
  onArchiveChanged,
  onOpenArchiveRegistry,
  onSendOutputToEditor,
}) => {
  const isOwner = currentMember.role === 'owner';
  const canOperateAgent =
    currentMember.role === 'owner' ||
    currentMember.role === 'partner' ||
    currentMember.role === 'lawyer';

  const [loading, setLoading] = useState(true);
  const [runningAi, setRunningAi] = useState(false);
  const [applyingActionId, setApplyingActionId] = useState<string | null>(null);
  const [applyingAll, setApplyingAll] = useState(false);
  const [savingOwnerDecision, setSavingOwnerDecision] = useState(false);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [archiveItems, setArchiveItems] = useState<LegalArchiveItem[]>(archiveItemsOverride ?? []);
  const [consultations, setConsultations] = useState<LegalConsultation[]>(
    consultationsOverride ?? []
  );
  const [poas, setPoas] = useState<PowerOfAttorney[]>(poasOverride ?? []);
  const [reports, setReports] = useState<ArchiveSupervisionReport[]>([]);
  const [selectedReportId, setSelectedReportId] = useState<string>('');

  const [scope, setScope] = useState<ArchiveSupervisionScope>('full_knowledge_and_archive');
  const [ownerDirectives, setOwnerDirectives] = useState(
    'اعتماد تصنيف هرمي واضح يربط القضايا المنتهية والمحررات المعتمدة بالتشريعات اليمنية، ومنع تكرار الأكواد، وتخصيص مجلد مستقل للأحكام والسوابق.'
  );
  const [ownerReviewNotes, setOwnerReviewNotes] = useState('');
  const [autoApproveOnGenerate, setAutoApproveOnGenerate] = useState(true);
  const [showWordModal, setShowWordModal] = useState(false);

  useEffect(() => {
    if (archiveItemsOverride) setArchiveItems(archiveItemsOverride);
  }, [archiveItemsOverride]);

  useEffect(() => {
    if (consultationsOverride) setConsultations(consultationsOverride);
  }, [consultationsOverride]);

  useEffect(() => {
    if (poasOverride) setPoas(poasOverride);
  }, [poasOverride]);

  const loadCuratorWorkspace = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [archList, consList, poaList, repList] = await Promise.all([
        archiveItemsOverride ? Promise.resolve(archiveItemsOverride) : listArchiveItems(firm.id, currentMember),
        consultationsOverride ? Promise.resolve(consultationsOverride) : listConsultations(firm.id),
        poasOverride ? Promise.resolve(poasOverride) : listPowersOfAttorney(firm.id),
        listArchiveSupervisionReports(firm.id),
      ]);
      setArchiveItems(archList);
      setConsultations(consList);
      setPoas(poaList);
      setReports(repList);
      if (repList.length > 0 && !selectedReportId) {
        setSelectedReportId(repList[0].id);
        setOwnerReviewNotes(repList[0].ownerReviewNotes || '');
        if (repList[0].ownerDirectives) {
          setOwnerDirectives(repList[0].ownerDirectives);
        }
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'تعذر تحميل بيانات الأرشيف وتقارير وكيل المعرفة.'
      );
    } finally {
      setLoading(false);
    }
  }, [firm.id, currentMember, archiveItemsOverride, consultationsOverride, poasOverride, selectedReportId]);

  useEffect(() => {
    void loadCuratorWorkspace();
  }, [loadCuratorWorkspace]);

  const selectedReport = useMemo(
    () => reports.find((r) => r.id === selectedReportId) || reports[0] || null,
    [reports, selectedReportId]
  );

  useEffect(() => {
    if (selectedReport) {
      setOwnerReviewNotes(selectedReport.ownerReviewNotes || '');
    }
  }, [selectedReport?.id, selectedReport?.ownerReviewNotes]);

  const liveSnapshot = useMemo(
    () =>
      compileKnowledgeAndArchiveData({
        scope,
        archiveItems,
        cases,
        drafts,
        customLaws,
        consultations,
        powersOfAttorney: poas,
      }),
    [scope, archiveItems, cases, drafts, customLaws, consultations, poas]
  );

  const selectedTaxonomy = useMemo(
    () => parseArchiveTaxonomy(selectedReport?.taxonomyRecommendationJson),
    [selectedReport?.taxonomyRecommendationJson]
  );

  const selectedActions = useMemo(
    () => parseArchiveActions(selectedReport?.organizationActionsJson),
    [selectedReport?.organizationActionsJson]
  );

  const selectedMetrics = useMemo(
    () => parseArchiveMetrics(selectedReport?.metricsJson) || liveSnapshot.metrics,
    [selectedReport?.metricsJson, liveSnapshot.metrics]
  );

  const letterhead = useMemo(() => resolveFirmLetterhead(firm), [firm]);

  const handleRunCuratorAudit = async (revisionTarget?: ArchiveSupervisionReport) => {
    if (!canOperateAgent) return;
    setRunningAi(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const archivedCaseIds = new Set(
        archiveItems.map((a) => a.linkedCaseId).filter((id): id is string => Boolean(id))
      );
      const archivedDraftIds = new Set(
        archiveItems.map((a) => a.linkedDraftId).filter((id): id is string => Boolean(id))
      );

      const unarchivedCases = cases.filter(
        (c) => (c.status === 'closed' || c.status === 'archived') && !archivedCaseIds.has(c.id)
      );
      const unarchivedDrafts = drafts.filter(
        (d) => d.status === 'approved' && !archivedDraftIds.has(d.id)
      );

      const aiResult = await postApiJson<AiAuditResponse>('/api/agents/archive-organize', {
        firmName: firm.name,
        ownerName: isOwner ? currentMember.displayName : undefined,
        scope,
        metrics: liveSnapshot.metrics,
        archiveItemsDigest: archiveItems.slice(0, 30).map((item) => ({
          id: item.id,
          archiveCode: item.archiveCode,
          title: item.title,
          category: item.category,
          folderPath: item.folderPath,
          status: item.status,
          tagsCount: item.tags?.length || 0,
          hasLawRefs: Boolean(item.yemeniLawRefs?.trim()),
        })),
        unarchivedClosedCasesDigest: unarchivedCases.slice(0, 20).map((c) => ({
          id: c.id,
          caseNumber: c.caseNumber,
          title: c.title,
          caseType: c.caseType,
          court: c.court,
          clientName: c.clientName,
          status: c.status,
        })),
        unarchivedApprovedDraftsDigest: unarchivedDrafts.slice(0, 20).map((d) => ({
          id: d.id,
          title: d.title,
          docType: d.docType,
          caseId: d.caseId,
        })),
        customLawsDigest: customLaws.slice(0, 20).map((l) => ({
          id: l.id,
          title: l.title,
          legislationType: l.legislationType,
          year: l.year,
          verificationStatus: l.verificationStatus,
        })),
        consultationsDigest: consultations.slice(0, 20).map((c) => ({
          id: c.id,
          title: c.title,
          category: c.category,
          status: c.status,
        })),
        poasDigest: poas.slice(0, 15).map((p) => ({
          id: p.id,
          poaNumber: p.poaNumber,
          clientName: p.clientName,
          poaType: p.poaType,
          status: p.status,
        })),
        precedentsSummary: liveSnapshot.precedentsDigest.join('\n'),
        ownerDirectives: ownerDirectives.trim() || undefined,
        previousOwnerReviewNotes: revisionTarget?.ownerReviewNotes || ownerReviewNotes.trim() || undefined,
        previousReportContent: revisionTarget?.fullReportContent,
      });

      const taxonomyJson = JSON.stringify(aiResult.taxonomyRecommendations || []);
      const actionsJson = JSON.stringify(aiResult.organizationActions || []);
      const metricsJson = JSON.stringify(liveSnapshot.metrics);

      if (revisionTarget && revisionTarget.status !== 'approved' && revisionTarget.status !== 'applied') {
        await updateArchiveSupervisionReportContent(
          firm.id,
          revisionTarget.id,
          {
            scope,
            title: aiResult.title,
            executiveSummary: aiResult.executiveSummary,
            fullReportContent: aiResult.fullReportContent,
            taxonomyRecommendationJson: taxonomyJson,
            findings: aiResult.findings || [],
            organizationActionsJson: actionsJson,
            ownerRecommendation: aiResult.ownerRecommendation,
            metricsJson,
            status: 'pending_owner_review',
            generatedByMode: 'gemini',
            ownerDirectives: ownerDirectives.trim() || undefined,
            ownerReviewNotes: ownerReviewNotes.trim() || undefined,
          },
          isOwner
        );
        setSuccessMsg('تم تحديث مسودة تقرير الترتيب والفهرسة بناءً على توجيهات مالك المكتب.');
      } else {
        const nextStatus = isOwner && autoApproveOnGenerate ? 'approved' : 'pending_owner_review';
        const created = await createArchiveSupervisionReport(
          firm.id,
          {
            scope,
            title: aiResult.title,
            executiveSummary: aiResult.executiveSummary,
            fullReportContent: aiResult.fullReportContent,
            taxonomyRecommendationJson: taxonomyJson,
            findings: aiResult.findings || [],
            organizationActionsJson: actionsJson,
            ownerRecommendation: aiResult.ownerRecommendation,
            metricsJson,
            status: nextStatus,
            ownerDirectives: ownerDirectives.trim() || undefined,
            generatedByMode: 'gemini',
            createdByUid: currentMember.uid,
            createdByName: currentMember.displayName,
            isOwnerActor: isOwner,
          },
          userEmail
        );
        setSelectedReportId(created.id);
        setSuccessMsg(
          nextStatus === 'approved'
            ? 'أصدر وكيل الأرشيف والمعرفة خطة الترتيب وتم اعتمادها لمالك المكتب.'
            : 'أصدر وكيل الأرشيف والمعرفة خطة الترتيب ورُفعت لاعتماد مالك المكتب.'
        );
      }

      const freshReports = await listArchiveSupervisionReports(firm.id);
      setReports(freshReports);
    } catch (err) {
      if (err instanceof SparkStaticBackendUnavailableError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg(
          err instanceof Error ? err.message : 'تعذر إتمام الفحص عبر وكيل الأرشيف والمعرفة.'
        );
      }
    } finally {
      setRunningAi(false);
    }
  };

  const executeSingleOrganizationAction = async (
    action: ArchiveOrganizationAction
  ): Promise<void> => {
    const today = new Date().toISOString().slice(0, 10);

    if (action.targetType === 'archive_item') {
      const existing = archiveItems.find((i) => i.id === action.targetId);
      if (!existing) {
        throw new Error(`العنصر المؤرشف (${action.targetTitle}) غير موجود حالياً.`);
      }
      const safeArchiveCode =
        action.proposedArchiveCode && action.proposedArchiveCode.trim().length >= 2
          ? action.proposedArchiveCode.trim()
          : existing.archiveCode && existing.archiveCode.trim().length >= 2
            ? existing.archiveCode.trim()
            : `ARC-${new Date().getFullYear()}-001`;
      const safeFolderPath =
        action.proposedFolderPath && action.proposedFolderPath.trim().length >= 2
          ? action.proposedFolderPath.trim()
          : existing.folderPath && existing.folderPath.trim().length >= 2
            ? existing.folderPath.trim()
            : 'الأرشيف القانوني / عام';

      await updateArchiveItemOrganization(
        firm.id,
        existing.id,
        {
          archiveCode: safeArchiveCode,
          category: action.proposedCategory || existing.category,
          folderPath: safeFolderPath,
          tags:
            action.proposedTags && action.proposedTags.length > 0
              ? action.proposedTags
              : existing.tags,
          yemeniLawRefs: action.yemeniLawFocus || existing.yemeniLawRefs,
          aiIndexedByAgent: true,
          aiNotes: action.rationale,
          status: isOwner ? 'approved_archived' : 'pending_owner_review',
          ...(isOwner ? { ownerDirectives: ownerDirectives.trim() || undefined } : {}),
        },
        isOwner
      );
      if (isOwner) {
        await approveArchiveItemByOwner(firm.id, existing.id, {
          status: 'approved_archived',
          ownerDirectives: ownerDirectives.trim() || undefined,
          ownerUid: currentMember.uid,
          ownerName: currentMember.displayName,
          ownerEmail: userEmail,
        });
      }
      return;
    }

    if (action.targetType === 'unarchived_case') {
      const targetCase = cases.find((c) => c.id === action.targetId);
      await createArchiveItem(
        firm.id,
        {
          archiveCode: action.proposedArchiveCode,
          title: targetCase ? `ملف القضية ${targetCase.caseNumber}: ${targetCase.title}` : action.targetTitle,
          category: action.proposedCategory || 'case_file',
          folderPath: action.proposedFolderPath,
          summary:
            targetCase?.factsSummary?.trim() ||
            `${action.rationale}${targetCase ? ` · المحكمة: ${targetCase.court}` : ''}`,
          yemeniLawRefs: action.yemeniLawFocus || '',
          tags: action.proposedTags.length > 0 ? action.proposedTags : ['قضية مؤرشفة'],
          retentionLevel: 'ten_years',
          confidentiality: 'lawyers_only',
          status: isOwner ? 'approved_archived' : 'pending_owner_review',
          sourceType: 'case',
          linkedCaseId: targetCase?.id || action.targetId,
          linkedCaseNumber: targetCase?.caseNumber,
          linkedClientName: targetCase?.clientName,
          documentDate: targetCase?.registrationDate || today,
          aiIndexedByAgent: true,
          aiNotes: action.rationale,
          ownerDirectives: isOwner ? ownerDirectives.trim() || undefined : undefined,
          createdByUid: currentMember.uid,
          createdByName: currentMember.displayName,
          isOwnerActor: isOwner,
        },
        userEmail
      );
      return;
    }

    if (action.targetType === 'approved_draft') {
      const targetDraft = drafts.find((d) => d.id === action.targetId);
      await createArchiveItem(
        firm.id,
        {
          archiveCode: action.proposedArchiveCode,
          title: targetDraft ? `${targetDraft.docType}: ${targetDraft.title}` : action.targetTitle,
          category: action.proposedCategory || 'legislation_memo',
          folderPath: action.proposedFolderPath,
          summary:
            targetDraft?.content?.slice(0, 1200) || action.rationale,
          yemeniLawRefs:
            action.yemeniLawFocus || targetDraft?.citations?.join(' · ') || '',
          tags: action.proposedTags.length > 0 ? action.proposedTags : ['محرر معتمد'],
          retentionLevel: 'permanent',
          confidentiality: 'lawyers_only',
          status: isOwner ? 'approved_archived' : 'pending_owner_review',
          sourceType: 'draft',
          linkedCaseId: targetDraft?.caseId,
          linkedDraftId: targetDraft?.id || action.targetId,
          documentDate: today,
          aiIndexedByAgent: true,
          aiNotes: action.rationale,
          ownerDirectives: isOwner ? ownerDirectives.trim() || undefined : undefined,
          createdByUid: currentMember.uid,
          createdByName: currentMember.displayName,
          isOwnerActor: isOwner,
        },
        userEmail
      );
      return;
    }

    if (action.targetType === 'consultation') {
      const targetCons = consultations.find((c) => c.id === action.targetId);
      await createArchiveItem(
        firm.id,
        {
          archiveCode: action.proposedArchiveCode,
          title: targetCons ? `استشارة مرجعية: ${targetCons.title}` : action.targetTitle,
          category: 'consultation',
          folderPath: action.proposedFolderPath,
          summary: targetCons
            ? `${targetCons.question}\n\nالخلاصة: ${targetCons.expertAnswer.slice(0, 800)}`
            : action.rationale,
          yemeniLawRefs: targetCons?.yemeniLawBasis || action.yemeniLawFocus || '',
          tags:
            action.proposedTags.length > 0
              ? action.proposedTags
              : targetCons?.tags || ['استشارة قانونية'],
          retentionLevel: 'five_years',
          confidentiality: 'internal_team',
          status: isOwner ? 'approved_archived' : 'pending_owner_review',
          sourceType: 'consultation',
          linkedCaseId: targetCons?.caseId,
          linkedCaseNumber: targetCons?.caseNumber,
          linkedClientName: targetCons?.clientName,
          documentDate: targetCons?.createdDate || today,
          aiIndexedByAgent: true,
          aiNotes: action.rationale,
          ownerDirectives: isOwner ? ownerDirectives.trim() || undefined : undefined,
          createdByUid: currentMember.uid,
          createdByName: currentMember.displayName,
          isOwnerActor: isOwner,
        },
        userEmail
      );
      return;
    }

    // custom_law reference indexing
    const targetLaw = customLaws.find((l) => l.id === action.targetId);
    await createArchiveItem(
      firm.id,
      {
        archiveCode: action.proposedArchiveCode,
        title: targetLaw ? `مرجع تشريعي: ${targetLaw.title}` : action.targetTitle,
        category: 'legislation_memo',
        folderPath: action.proposedFolderPath,
        summary: targetLaw
          ? `قانون/قرار رقم ${targetLaw.lawNumber} لسنة ${targetLaw.year} (${targetLaw.source})`
          : action.rationale,
        yemeniLawRefs: action.yemeniLawFocus || targetLaw?.title || '',
        tags: action.proposedTags.length > 0 ? action.proposedTags : ['تشريع المكتب'],
        retentionLevel: 'permanent',
        confidentiality: 'internal_team',
        status: isOwner ? 'approved_archived' : 'pending_owner_review',
        sourceType: 'custom_law',
        documentDate: today,
        aiIndexedByAgent: true,
        aiNotes: action.rationale,
        ownerDirectives: isOwner ? ownerDirectives.trim() || undefined : undefined,
        createdByUid: currentMember.uid,
        createdByName: currentMember.displayName,
        isOwnerActor: isOwner,
      },
      userEmail
    );
  };

  const handleApplyAction = async (action: ArchiveOrganizationAction) => {
    if (!isOwner || !selectedReport) return;
    setApplyingActionId(action.actionId);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await executeSingleOrganizationAction(action);

      const updatedActions = selectedActions.map((a) =>
        a.actionId === action.actionId ? { ...a, applied: true } : a
      );
      const allApplied = updatedActions.length > 0 && updatedActions.every((a) => a.applied);

      await reviewArchiveSupervisionReportByOwner(firm.id, selectedReport.id, {
        status: allApplied ? 'applied' : 'approved',
        organizationActionsJson: JSON.stringify(updatedActions),
        ownerDirectives: ownerDirectives.trim() || undefined,
        ownerReviewNotes: ownerReviewNotes.trim() || undefined,
        ownerUid: currentMember.uid,
        ownerName: currentMember.displayName,
        ownerEmail: userEmail,
      });

      const [freshArch, freshRep] = await Promise.all([
        listArchiveItems(firm.id, currentMember),
        listArchiveSupervisionReports(firm.id),
      ]);
      setArchiveItems(freshArch);
      setReports(freshRep);
      await onArchiveChanged?.();
      setSuccessMsg(`تم تنفيذ الإجراء الأرشيفي: "${action.targetTitle}" بنجاح.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تنفيذ إجراء الترتيب الأرشيفي.');
    } finally {
      setApplyingActionId(null);
    }
  };

  const handleApplyAllActions = async () => {
    if (!isOwner || !selectedReport) return;
    const pending = selectedActions.filter((a) => !a.applied);
    if (pending.length === 0) return;

    setApplyingAll(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const doneIds = new Set<string>();
      for (const act of pending) {
        await executeSingleOrganizationAction(act);
        doneIds.add(act.actionId);
      }

      const updatedActions = selectedActions.map((a) =>
        doneIds.has(a.actionId) ? { ...a, applied: true } : a
      );
      await reviewArchiveSupervisionReportByOwner(firm.id, selectedReport.id, {
        status: 'applied',
        organizationActionsJson: JSON.stringify(updatedActions),
        ownerDirectives: ownerDirectives.trim() || undefined,
        ownerReviewNotes: ownerReviewNotes.trim() || undefined,
        ownerUid: currentMember.uid,
        ownerName: currentMember.displayName,
        ownerEmail: userEmail,
      });

      const [freshArch, freshRep] = await Promise.all([
        listArchiveItems(firm.id, currentMember),
        listArchiveSupervisionReports(firm.id),
      ]);
      setArchiveItems(freshArch);
      setReports(freshRep);
      await onArchiveChanged?.();
      setSuccessMsg(`تم تنفيذ واعتماد جميع إجراءات الترتيب والأرشفة (${doneIds.size} إجراء) بنجاح.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'حدث خطأ أثناء تطبيق إجراءات الترتيب.');
    } finally {
      setApplyingAll(false);
    }
  };

  const handleOwnerDecision = async (decisionStatus: 'approved' | 'revision_requested') => {
    if (!isOwner || !selectedReport) return;
    setSavingOwnerDecision(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await reviewArchiveSupervisionReportByOwner(firm.id, selectedReport.id, {
        status: decisionStatus,
        ownerReviewNotes: ownerReviewNotes.trim() || undefined,
        ownerDirectives: ownerDirectives.trim() || undefined,
        ownerUid: currentMember.uid,
        ownerName: currentMember.displayName,
        ownerEmail: userEmail,
      });
      const freshRep = await listArchiveSupervisionReports(firm.id);
      setReports(freshRep);
      setSuccessMsg(
        decisionStatus === 'approved'
          ? 'تم اعتماد تقرير وترتيب الأرشيف والمعرفة رسمياً من مالك المكتب.'
          : 'تم إعادة التقرير للوكيل مع ملاحظات مالك المكتب للتعديل.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر حفظ قرار مالك المكتب.');
    } finally {
      setSavingOwnerDecision(false);
    }
  };

  const handleDeleteReport = async (reportId: string) => {
    if (!isOwner) return;
    try {
      await deleteArchiveSupervisionReport(firm.id, reportId);
      const freshRep = await listArchiveSupervisionReports(firm.id);
      setReports(freshRep);
      setSelectedReportId(freshRep[0]?.id || '');
      setSuccessMsg('تم حذف التقرير الأرشيفي من السجل.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر حذف التقرير.');
    }
  };

  const handleCopyWhatsApp = async (report: ArchiveSupervisionReport) => {
    try {
      await navigator.clipboard.writeText(formatArchiveReportForWhatsApp(report, firm.name));
      setCopiedId(report.id);
      setTimeout(() => setCopiedId(null), 2200);
    } catch {
      setErrorMsg('تعذر نسخ ملخص التقرير إلى الحافظة.');
    }
  };

  return (
    <div dir="rtl" className="space-y-5">
      {/* Executive Header Strip */}
      <div className="rounded-2xl border border-slate-200 dark:border-[#1f2b3d] bg-white dark:bg-[#111a26] overflow-hidden">
        <div className="px-5 py-4 bg-[#0f2137] text-white flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-xl bg-[#d4a14d]/15 border border-[#d4a14d]/40 flex items-center justify-center shrink-0">
              <Archive className="w-5 h-5 text-[#d4a14d]" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base sm:text-lg font-bold">
                  وكيل الأرشيف والمعرفة القانونية
                </h2>
                <span className="text-[11px] text-[#e8c67d] flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  تحت إشراف وتوجيه مالك المكتب
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-0.5 leading-relaxed">
                يفهرس الأرشيف ويرتب هيكل المجلدات ويدقق التشريعات والسوابق والاستشارات والقضايا المنتهية ويرفع خطة التنظيم لاعتماد مالك المكتب.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onOpenArchiveRegistry && (
              <button
                type="button"
                onClick={onOpenArchiveRegistry}
                className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <FolderTree className="w-3.5 h-3.5" />
                <span>فتح سجل الأرشيف</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadCuratorWorkspace()}
              disabled={loading}
              className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>تحديث البيانات</span>
            </button>
          </div>
        </div>

        {/* Live Metrics Bar */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-slate-100 dark:divide-[#1f2b3d] text-xs">
          <div className="px-4 py-3">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 block">إجمالي الأرشيف</span>
            <span className="text-base font-bold font-mono-num text-[#0f1d2e] dark:text-slate-100">
              {liveSnapshot.metrics.totalArchiveItems}
            </span>
          </div>
          <div className="px-4 py-3">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 block">معتمد رسمياً</span>
            <span className="text-base font-bold font-mono-num text-emerald-700 dark:text-emerald-400">
              {liveSnapshot.metrics.approvedArchiveItems}
            </span>
          </div>
          <div className="px-4 py-3">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 block">يحتاج ترتيب</span>
            <span className="text-base font-bold font-mono-num text-amber-700 dark:text-amber-400">
              {liveSnapshot.metrics.needsReorgItems}
            </span>
          </div>
          <div className="px-4 py-3">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 block">قضايا مغلقة غير مؤرشفة</span>
            <span className="text-base font-bold font-mono-num text-rose-700 dark:text-rose-400">
              {liveSnapshot.metrics.unarchivedClosedCases}
            </span>
          </div>
          <div className="px-4 py-3">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 block">محررات معتمدة غير مؤرشفة</span>
            <span className="text-base font-bold font-mono-num text-[#9e6f21] dark:text-[#d4a14d]">
              {liveSnapshot.metrics.unarchivedApprovedDrafts}
            </span>
          </div>
          <div className="px-4 py-3">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 block">مواد المعرفة والسوابق</span>
            <span className="text-base font-bold font-mono-num text-[#0f1d2e] dark:text-slate-100">
              {liveSnapshot.metrics.customLawsCount +
                liveSnapshot.metrics.builtInLawsCount +
                liveSnapshot.metrics.precedentsCount +
                liveSnapshot.metrics.consultationsCount}
            </span>
          </div>
        </div>
      </div>

      {/* Feedback Alerts */}
      {errorMsg && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-900/50 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-xs text-rose-800 dark:text-rose-300">
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Agent Run Controls & Owner Directives */}
      <div className="rounded-2xl border border-slate-200 dark:border-[#1f2b3d] bg-white dark:bg-[#111a26] p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#0f1d2e] dark:text-slate-100 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#9e6f21] dark:text-[#d4a14d]" />
              <span>توجيهات مالك المكتب ونطاق الفحص والتنظيم</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              يقرأ الوكيل الأرشيف الحالي والقضايا المغلقة والمحررات والتشريعات والسوابق والاستشارات، ثم يقترح هيكلاً قياسياً وإجراءات فهرسة مباشرة.
            </p>
          </div>
          {!isOwner && (
            <span className="text-[11px] text-amber-700 dark:text-amber-400 font-medium">
              صلاحية الاعتماد النهائي وتنفيذ إعادة الهيكلة محصورة في مالك المكتب
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
              نطاق إشراف وترتيب الوكيل
            </label>
            <select
              value={scope}
              onChange={(e) => setScope(e.target.value as ArchiveSupervisionScope)}
              className="w-full rounded-xl border border-slate-200 dark:border-[#243247] bg-slate-50 dark:bg-[#0d1520] px-3 py-2.5 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#9e6f21]/30"
            >
              {(Object.keys(ARCHIVE_SUPERVISION_SCOPE_LABELS_AR) as ArchiveSupervisionScope[]).map(
                (key) => (
                  <option key={key} value={key}>
                    {ARCHIVE_SUPERVISION_SCOPE_LABELS_AR[key]}
                  </option>
                )
              )}
            </select>

            {isOwner && (
              <label className="flex items-center gap-2 pt-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoApproveOnGenerate}
                  onChange={(e) => setAutoApproveOnGenerate(e.target.checked)}
                  className="rounded border-slate-300 text-[#9e6f21] focus:ring-[#9e6f21]"
                />
                <span>اعتماد مسودة التقرير مبدئياً باسم مالك المكتب عند الإصدار</span>
              </label>
            )}
          </div>

          <div className="lg:col-span-2 space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
              توجيهات ومعايير مالك المكتب للأرشفة والمعرفة
            </label>
            <textarea
              rows={3}
              value={ownerDirectives}
              onChange={(e) => setOwnerDirectives(e.target.value)}
              disabled={!isOwner}
              placeholder="اكتب معايير المكتب في التسمية والمجلدات والسرية وأولويات الأرشفة..."
              className="w-full rounded-xl border border-slate-200 dark:border-[#243247] bg-slate-50 dark:bg-[#0d1520] px-3 py-2 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#9e6f21]/30 disabled:opacity-70"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            <span>المجلدات الحالية: </span>
            <span className="font-mono-num font-semibold text-slate-700 dark:text-slate-200">
              {liveSnapshot.existingFolderPaths.length}
            </span>
            <span className="mx-2">·</span>
            <span>السوابق المفهرسة: </span>
            <span className="font-mono-num font-semibold text-slate-700 dark:text-slate-200">
              {liveSnapshot.metrics.precedentsCount}
            </span>
            <span className="mx-2">·</span>
            <span>الوكالات: </span>
            <span className="font-mono-num font-semibold text-slate-700 dark:text-slate-200">
              {liveSnapshot.metrics.poasCount}
            </span>
          </div>

          {canOperateAgent && (
            <button
              type="button"
              onClick={() => void handleRunCuratorAudit()}
              disabled={runningAi || loading}
              className="px-4 py-2.5 rounded-xl bg-[#0f2137] hover:bg-[#173252] text-white text-xs font-bold flex items-center gap-2 whitespace-nowrap transition-colors disabled:opacity-50"
            >
              {runningAi ? (
                <Loader2 className="w-4 h-4 animate-spin text-[#d4a14d]" />
              ) : (
                <Wand2 className="w-4 h-4 text-[#d4a14d]" />
              )}
              <span>
                {runningAi
                  ? 'جاري فحص وترتيب الأرشيف والمعرفة...'
                  : 'فحص وترتيب الأرشيف والمعرفة بالوكيل'}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Reports History + Selected Curator Report Details */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Saved Reports List */}
        <div className="xl:col-span-4 rounded-2xl border border-slate-200 dark:border-[#1f2b3d] bg-white dark:bg-[#111a26] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#0f1d2e] dark:text-slate-100 flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#9e6f21] dark:text-[#d4a14d]" />
              <span>سجل تقارير الإشراف والتنظيم</span>
            </h3>
            <span className="text-xs font-mono-num text-slate-500 dark:text-slate-400">
              {reports.length}
            </span>
          </div>

          {reports.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 dark:border-[#243247] p-6 text-center space-y-2">
              <FolderKanban className="w-7 h-7 text-slate-400 mx-auto" />
              <p className="text-xs text-slate-500 dark:text-slate-400">
                لم يصدر بعد أي تقرير فحص وتنظيم من وكيل الأرشيف والمعرفة. شغّل الوكيل أعلاه لإصدار أول خطة.
              </p>
            </div>
          ) : (
            <div className="space-y-2 max-h-[560px] overflow-y-auto pl-1">
              {reports.map((rep) => {
                const active = selectedReport?.id === rep.id;
                const actions = parseArchiveActions(rep.organizationActionsJson);
                const appliedCount = actions.filter((a) => a.applied).length;
                return (
                  <button
                    key={rep.id}
                    type="button"
                    onClick={() => setSelectedReportId(rep.id)}
                    className={`w-full text-right rounded-xl border p-3 transition-colors space-y-1.5 ${
                      active
                        ? 'border-[#9e6f21] dark:border-[#d4a14d] bg-amber-50/40 dark:bg-amber-950/15'
                        : 'border-slate-200/80 dark:border-[#1f2b3d] hover:bg-slate-50 dark:hover:bg-[#172334]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-bold text-[#0f1d2e] dark:text-slate-100 line-clamp-2">
                        {rep.title}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span>{ARCHIVE_SUPERVISION_SCOPE_LABELS_AR[rep.scope]}</span>
                      <span>·</span>
                      <span className={`font-semibold ${STATUS_BADGE[rep.status]}`}>
                        {ARCHIVE_SUPERVISION_STATUS_LABELS_AR[rep.status]}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                      إجراءات الترتيب: {appliedCount}/{actions.length} · بواسطة {rep.createdByName}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Selected Report Workspace */}
        <div className="xl:col-span-8 space-y-4">
          {!selectedReport ? (
            <div className="rounded-2xl border border-slate-200 dark:border-[#1f2b3d] bg-white dark:bg-[#111a26] p-10 text-center space-y-3">
              <Archive className="w-10 h-10 text-[#9e6f21]/60 dark:text-[#d4a14d]/60 mx-auto" />
              <h3 className="text-sm font-bold text-[#0f1d2e] dark:text-slate-100">
                وكيل الأرشيف والمعرفة جاهز للعمل
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
                اضغط على «فحص وترتيب الأرشيف والمعرفة بالوكيل» ليقوم بفحص جميع السجلات والقضايا المنتهية والمحررات والتشريعات وإنتاج خطة تصنيف متكاملة.
              </p>
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 dark:border-[#1f2b3d] bg-white dark:bg-[#111a26] p-5 space-y-5">
              {/* Report Title & Actions */}
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-slate-100 dark:border-[#1f2b3d]">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className={`font-bold ${STATUS_BADGE[selectedReport.status]}`}>
                      {ARCHIVE_SUPERVISION_STATUS_LABELS_AR[selectedReport.status]}
                    </span>
                    <span className="text-slate-300 dark:text-slate-700">·</span>
                    <span className="text-slate-500 dark:text-slate-400">
                      {ARCHIVE_SUPERVISION_SCOPE_LABELS_AR[selectedReport.scope]}
                    </span>
                  </div>
                  <h3 className="text-base font-bold text-[#0f1d2e] dark:text-slate-100">
                    {selectedReport.title}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {selectedReport.executiveSummary}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowWordModal(true)}
                    className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#1a2636] dark:hover:bg-[#233247] text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <FileCode className="w-3.5 h-3.5" />
                    <span>تصدير Word / PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyWhatsApp(selectedReport)}
                    className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#1a2636] dark:hover:bg-[#233247] text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 whitespace-nowrap"
                  >
                    {copiedId === selectedReport.id ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedId === selectedReport.id ? 'تم النسخ' : 'ملخص واتساب'}</span>
                  </button>
                  {onSendOutputToEditor && (
                    <button
                      type="button"
                      onClick={() =>
                        onSendOutputToEditor({
                          title: selectedReport.title,
                          content: selectedReport.fullReportContent,
                        })
                      }
                      className="px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/30 dark:hover:bg-amber-950/50 text-xs font-semibold text-[#9e6f21] dark:text-[#d4a14d] flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <FilePenLine className="w-3.5 h-3.5" />
                      <span>فتح في المحرر</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Taxonomy Recommendations */}
              {selectedTaxonomy.length > 0 && (
                <div className="space-y-2.5">
                  <h4 className="text-xs font-bold text-[#0f1d2e] dark:text-slate-100 flex items-center gap-1.5">
                    <FolderTree className="w-4 h-4 text-[#9e6f21] dark:text-[#d4a14d]" />
                    <span>هيكل التصنيف والمجلدات القياسي المقترح</span>
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {selectedTaxonomy.map((rule, i) => (
                      <div
                        key={`${rule.folderPath}_${i}`}
                        className="rounded-xl border border-slate-200/80 dark:border-[#1f2b3d] bg-slate-50/70 dark:bg-[#0d1520] p-3 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-[#0f1d2e] dark:text-slate-100">
                            {rule.folderPath}
                          </span>
                          <span className="text-[11px] text-[#9e6f21] dark:text-[#d4a14d] font-medium">
                            {LEGAL_ARCHIVE_CATEGORY_LABELS_AR[rule.category]}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300">
                          {rule.purpose}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          قاعدة التسمية: {rule.namingRule}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Findings */}
              {selectedReport.findings.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-xs font-bold text-[#0f1d2e] dark:text-slate-100">
                    نتائج فحص الأرشيف وقسم المعرفة ({selectedReport.findings.length})
                  </h4>
                  <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300 list-disc pr-5">
                    {selectedReport.findings.map((finding, idx) => (
                      <li key={idx} className="leading-relaxed">
                        {finding}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Executable Organization Actions */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-[#0f1d2e] dark:text-slate-100 flex items-center gap-1.5">
                    <FolderKanban className="w-4 h-4 text-[#9e6f21] dark:text-[#d4a14d]" />
                    <span>إجراءات الترتيب والفهرسة القابلة للتنفيذ ({selectedActions.length})</span>
                  </h4>
                  {isOwner && selectedActions.some((a) => !a.applied) && (
                    <button
                      type="button"
                      onClick={() => void handleApplyAllActions()}
                      disabled={applyingAll || Boolean(applyingActionId)}
                      className="px-3.5 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                    >
                      {applyingAll ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      )}
                      <span>اعتماد وتطبيق كل المقترحات دفعة واحدة</span>
                    </button>
                  )}
                </div>

                {selectedActions.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    لا توجد إجراءات تعديل فورية مقترحة لهذا التقرير.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {selectedActions.map((act) => (
                      <div
                        key={act.actionId}
                        className="rounded-xl border border-slate-200 dark:border-[#1f2b3d] p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 bg-slate-50/40 dark:bg-[#0d1520]"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-mono-num font-bold text-[#9e6f21] dark:text-[#d4a14d]">
                              {act.proposedArchiveCode}
                            </span>
                            <span className="text-slate-300 dark:text-slate-700">·</span>
                            <span className="font-bold text-[#0f1d2e] dark:text-slate-100">
                              {act.targetTitle}
                            </span>
                            <span className="text-slate-300 dark:text-slate-700">·</span>
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">
                              {ACTION_KIND_LABELS[act.actionKind]}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-600 dark:text-slate-300">
                            المجلد المقترح: <span className="font-semibold">{act.proposedFolderPath}</span>
                            {' · '}
                            الفئة: {LEGAL_ARCHIVE_CATEGORY_LABELS_AR[act.proposedCategory]}
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {act.rationale}
                            {act.yemeniLawFocus ? ` (${act.yemeniLawFocus})` : ''}
                          </p>
                          {act.proposedTags.length > 0 && (
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              الوسوم: {act.proposedTags.join(' · ')}
                            </p>
                          )}
                        </div>

                        <div className="shrink-0">
                          {act.applied ? (
                            <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1 whitespace-nowrap">
                              <CheckCircle2 className="w-4 h-4" />
                              <span>مُطبّق في الأرشيف</span>
                            </span>
                          ) : isOwner ? (
                            <button
                              type="button"
                              onClick={() => void handleApplyAction(act)}
                              disabled={applyingAll || applyingActionId === act.actionId}
                              className="px-3 py-1.5 rounded-xl bg-[#0f2137] hover:bg-[#173252] text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                            >
                              {applyingActionId === act.actionId ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Check className="w-3.5 h-3.5 text-[#d4a14d]" />
                              )}
                              <span>تطبيق على الأرشيف</span>
                            </button>
                          ) : (
                            <span className="text-[11px] text-amber-700 dark:text-amber-400">
                              بانتظار اعتماد المالك
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Owner Recommendation & Full Official Report */}
              <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-[#1f2b3d]">
                <div className="rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/70 dark:border-amber-900/40 p-3.5 space-y-1">
                  <div className="text-xs font-bold text-[#9e6f21] dark:text-[#d4a14d]">
                    توصية الوكيل لمالك المكتب:
                  </div>
                  <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                    {selectedReport.ownerRecommendation}
                  </p>
                </div>

                <div className="space-y-1.5">
                  <h4 className="text-xs font-bold text-[#0f1d2e] dark:text-slate-100">
                    التقرير التنظيمي الرسمي الكامل
                  </h4>
                  <div className="rounded-xl border border-slate-200 dark:border-[#243247] bg-slate-50/60 dark:bg-[#0d1520] p-4 text-xs text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-7 max-h-[340px] overflow-y-auto">
                    {selectedReport.fullReportContent}
                  </div>
                </div>
              </div>

              {/* Owner Supervision Review Box */}
              {isOwner && (
                <div className="rounded-xl border border-slate-200 dark:border-[#243247] bg-slate-50/80 dark:bg-[#0d1520] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-bold text-[#0f1d2e] dark:text-slate-100 flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-[#9e6f21] dark:text-[#d4a14d]" />
                      <span>اعتماد وتوجيه مالك المكتب</span>
                    </h4>
                    <button
                      type="button"
                      onClick={() => void handleDeleteReport(selectedReport.id)}
                      className="text-xs text-rose-600 hover:text-rose-700 dark:text-rose-400 flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>حذف التقرير</span>
                    </button>
                  </div>

                  <textarea
                    rows={2}
                    value={ownerReviewNotes}
                    onChange={(e) => setOwnerReviewNotes(e.target.value)}
                    placeholder="ملاحظات مالك المكتب على خطة الترتيب والفهرسة (تُرسل للوكيل عند طلب إعادة الترتيب)..."
                    className="w-full rounded-xl border border-slate-200 dark:border-[#243247] bg-white dark:bg-[#111a26] px-3 py-2 text-xs text-slate-800 dark:text-slate-100"
                  />

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleOwnerDecision('approved')}
                      disabled={savingOwnerDecision}
                      className="px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>اعتماد التقرير رسمياً</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleOwnerDecision('revision_requested')}
                      disabled={savingOwnerDecision}
                      className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>طلب تعديل بتوجيه المالك</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRunCuratorAudit(selectedReport)}
                      disabled={runningAi}
                      className="px-3.5 py-2 rounded-xl bg-[#0f2137] hover:bg-[#173252] text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Wand2 className="w-3.5 h-3.5 text-[#d4a14d]" />
                      <span>إعادة الفحص وفق ملاحظات المالك</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Word / PDF A4 Export Modal */}
      {selectedReport && (
        <WordDocumentPreviewEditorModal
          isOpen={showWordModal}
          onClose={() => setShowWordModal(false)}
          initialTitle={selectedReport.title}
          initialDocType="تقرير وكيل الأرشيف والمعرفة القانونية"
          initialContent={selectedReport.fullReportContent}
          initialStatus={
            selectedReport.status === 'approved' || selectedReport.status === 'applied'
              ? 'approved'
              : 'draft'
          }
          statusLabel={ARCHIVE_SUPERVISION_STATUS_LABELS_AR[selectedReport.status]}
          letterhead={letterhead}
          summaryRows={[
            { label: 'نطاق الفحص', value: ARCHIVE_SUPERVISION_SCOPE_LABELS_AR[selectedReport.scope] },
            { label: 'إجمالي السجلات المؤرشفة', value: String(selectedMetrics.totalArchiveItems) },
            { label: 'السجلات المعتمدة', value: String(selectedMetrics.approvedArchiveItems) },
            { label: 'قضايا مغلقة غير مؤرشفة', value: String(selectedMetrics.unarchivedClosedCases) },
            { label: 'محررات معتمدة غير مؤرشفة', value: String(selectedMetrics.unarchivedApprovedDrafts) },
          ]}
          tableColumns={
            selectedTaxonomy.length > 0
              ? ['المسار / المجلد القياسي', 'التصنيف', 'الهدف التنظيمي', 'قاعدة التسمية']
              : undefined
          }
          tableRows={
            selectedTaxonomy.length > 0
              ? selectedTaxonomy.map((t) => [
                  t.folderPath,
                  LEGAL_ARCHIVE_CATEGORY_LABELS_AR[t.category],
                  t.purpose,
                  t.namingRule,
                ])
              : undefined
          }
          fileNamePrefix="archive-curator-report"
        />
      )}
    </div>
  );
};
