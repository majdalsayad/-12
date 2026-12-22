import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Edit3,
  FileCode,
  FilePenLine,
  FolderOpen,
  FolderTree,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { generateNextArchiveCode } from '../lib/archiveCuratorEngine.ts';
import { resolveFirmLetterhead } from '../lib/letterhead.ts';
import {
  approveArchiveItemByOwner,
  createArchiveItem,
  deleteArchiveItem,
  listArchiveItems,
  listConsultations,
  listPowersOfAttorney,
  updateArchiveItemOrganization,
} from '../services/firmService.ts';
import {
  postApiJson,
  SparkStaticBackendUnavailableError,
} from '../services/sparkPlatformClient.ts';
import { ArchiveCuratorAgentView } from './ArchiveCuratorAgentView.tsx';
import { WordDocumentPreviewEditorModal } from './WordDocumentPreviewEditorModal.tsx';
import {
  ARCHIVE_CONFIDENTIALITY_LABELS_AR,
  ARCHIVE_RETENTION_LABELS_AR,
  CASE_STATUS_LABELS_AR,
  LEGAL_ARCHIVE_CATEGORY_LABELS_AR,
  LEGAL_ARCHIVE_STATUS_LABELS_AR,
  type ArchiveConfidentiality,
  type ArchiveRetentionLevel,
  type Firm,
  type FirmMember,
  type LegalArchiveCategory,
  type LegalArchiveItem,
  type LegalArchiveStatus,
  type LegalCase,
  type LegalConsultation,
  type LegalDraft,
  type PowerOfAttorney,
  type YemeniLegislation,
} from '../types/legal.ts';

export type LegalArchiveInnerTab = 'registry' | 'curator_agent';

export interface LegalArchiveViewProps {
  firm: Firm;
  currentMember: FirmMember;
  userEmail: string;
  cases: LegalCase[];
  drafts: LegalDraft[];
  customLaws: YemeniLegislation[];
  powersOfAttorney?: PowerOfAttorney[];
  initialInnerTab?: LegalArchiveInnerTab;
  onOpenCase?: (caseId: string) => void;
  onOpenDraftInEditor?: (draft: LegalDraft) => void;
  onSendOutputToEditor?: (params: {
    title: string;
    content: string;
    citations?: string[];
  }) => void;
}

interface AiIndexResponse {
  archiveCode: string;
  category: LegalArchiveCategory;
  folderPath: string;
  physicalLocation: string;
  summary: string;
  yemeniLawRefs: string;
  tags: string[];
  retentionLevel: ArchiveRetentionLevel;
  aiNotes: string;
}

const ARCHIVE_STATUS_TEXT_COLOR: Record<LegalArchiveStatus, string> = {
  draft_indexed: 'text-slate-600 dark:text-slate-300',
  pending_owner_review: 'text-amber-700 dark:text-amber-400',
  approved_archived: 'text-emerald-700 dark:text-emerald-400',
  needs_reorganization: 'text-rose-700 dark:text-rose-400',
};

export const LegalArchiveView: React.FC<LegalArchiveViewProps> = ({
  firm,
  currentMember,
  userEmail,
  cases,
  drafts,
  customLaws,
  powersOfAttorney,
  initialInnerTab = 'registry',
  onOpenCase,
  onOpenDraftInEditor,
  onSendOutputToEditor,
}) => {
  const isOwner = currentMember.role === 'owner';
  const canWrite = ['owner', 'partner', 'lawyer', 'paralegal', 'trainee'].includes(
    currentMember.role
  );

  const [innerTab, setInnerTab] = useState<LegalArchiveInnerTab>(initialInnerTab);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [items, setItems] = useState<LegalArchiveItem[]>([]);
  const [consultations, setConsultations] = useState<LegalConsultation[]>([]);
  const [poas, setPoas] = useState<PowerOfAttorney[]>(powersOfAttorney ?? []);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<LegalArchiveCategory | 'all'>('all');
  const [folderFilter, setFolderFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<LegalArchiveStatus | 'all'>('all');

  // Form / Editor drawer
  const [showForm, setShowForm] = useState(false);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [savingForm, setSavingForm] = useState(false);
  const [indexingAi, setIndexingAi] = useState(false);
  const [quickArchivingId, setQuickArchivingId] = useState<string | null>(null);

  const [formTitle, setFormTitle] = useState('');
  const [formArchiveCode, setFormArchiveCode] = useState('');
  const [formCategory, setFormCategory] = useState<LegalArchiveCategory>('case_file');
  const [formFolderPath, setFormFolderPath] = useState('الأرشيف القضائي / عام');
  const [formPhysicalLocation, setFormPhysicalLocation] = useState('');
  const [formSummary, setFormSummary] = useState('');
  const [formRawSnippet, setFormRawSnippet] = useState('');
  const [formLawRefs, setFormLawRefs] = useState('');
  const [formTagsInput, setFormTagsInput] = useState('');
  const [formRetention, setFormRetention] = useState<ArchiveRetentionLevel>('ten_years');
  const [formConfidentiality, setFormConfidentiality] =
    useState<ArchiveConfidentiality>('lawyers_only');
  const [formSourceType, setFormSourceType] = useState<LegalArchiveItem['sourceType']>('manual');
  const [formLinkedCaseId, setFormLinkedCaseId] = useState('');
  const [formLinkedDraftId, setFormLinkedDraftId] = useState('');
  const [formDocDate, setFormDocDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [formAiIndexed, setFormAiIndexed] = useState(false);
  const [formAiNotes, setFormAiNotes] = useState('');
  const [formOwnerDirectives, setFormOwnerDirectives] = useState('');
  const [formApproveNow, setFormApproveNow] = useState(true);

  const [showIndexWordModal, setShowIndexWordModal] = useState(false);

  const loadArchiveData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [archList, consList, poaList] = await Promise.all([
        listArchiveItems(firm.id, currentMember),
        listConsultations(firm.id),
        powersOfAttorney ? Promise.resolve(powersOfAttorney) : listPowersOfAttorney(firm.id),
      ]);
      setItems(archList);
      setConsultations(consList);
      setPoas(poaList);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تحميل سجل الأرشيف القانوني.');
    } finally {
      setLoading(false);
    }
  }, [firm.id, currentMember, powersOfAttorney]);

  useEffect(() => {
    void loadArchiveData();
  }, [loadArchiveData]);

  useEffect(() => {
    setInnerTab(initialInnerTab);
  }, [initialInnerTab]);

  const letterhead = useMemo(() => resolveFirmLetterhead(firm), [firm]);

  const folderPaths = useMemo(
    () =>
      Array.from(new Set(items.map((i) => (i.folderPath || '').trim()).filter(Boolean))).sort(
        (a, b) => a.localeCompare(b, 'ar')
      ),
    [items]
  );

  const unarchivedClosedCases = useMemo(() => {
    const linkedIds = new Set(
      items.map((i) => i.linkedCaseId).filter((id): id is string => Boolean(id))
    );
    return cases.filter(
      (c) => (c.status === 'closed' || c.status === 'archived') && !linkedIds.has(c.id)
    );
  }, [cases, items]);

  const unarchivedApprovedDrafts = useMemo(() => {
    const linkedIds = new Set(
      items.map((i) => i.linkedDraftId).filter((id): id is string => Boolean(id))
    );
    return drafts.filter((d) => d.status === 'approved' && !linkedIds.has(d.id));
  }, [drafts, items]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (folderFilter !== 'all' && item.folderPath !== folderFilter) return false;
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (!q) return true;
      const hay = [
        item.archiveCode,
        item.title,
        item.folderPath,
        item.summary,
        item.yemeniLawRefs || '',
        item.linkedCaseNumber || '',
        item.linkedClientName || '',
        ...(item.tags || []),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [items, searchQuery, categoryFilter, folderFilter, statusFilter]);

  const openNewForm = () => {
    setEditingItemId(null);
    setFormTitle('');
    setFormArchiveCode(generateNextArchiveCode(items));
    setFormCategory('case_file');
    setFormFolderPath(folderPaths[0] || 'الأرشيف القضائي / عام');
    setFormPhysicalLocation('');
    setFormSummary('');
    setFormRawSnippet('');
    setFormLawRefs('');
    setFormTagsInput('');
    setFormRetention('ten_years');
    setFormConfidentiality('lawyers_only');
    setFormSourceType('manual');
    setFormLinkedCaseId('');
    setFormLinkedDraftId('');
    setFormDocDate(new Date().toISOString().slice(0, 10));
    setFormAiIndexed(false);
    setFormAiNotes('');
    setFormOwnerDirectives('');
    setFormApproveNow(isOwner);
    setShowForm(true);
  };

  const openEditForm = (item: LegalArchiveItem) => {
    setEditingItemId(item.id);
    setFormTitle(item.title);
    setFormArchiveCode(item.archiveCode);
    setFormCategory(item.category);
    setFormFolderPath(item.folderPath);
    setFormPhysicalLocation(item.physicalLocation || '');
    setFormSummary(item.summary);
    setFormRawSnippet('');
    setFormLawRefs(item.yemeniLawRefs || '');
    setFormTagsInput((item.tags || []).join('، '));
    setFormRetention(item.retentionLevel);
    setFormConfidentiality(item.confidentiality);
    setFormSourceType(item.sourceType);
    setFormLinkedCaseId(item.linkedCaseId || '');
    setFormLinkedDraftId(item.linkedDraftId || '');
    setFormDocDate(item.documentDate || new Date().toISOString().slice(0, 10));
    setFormAiIndexed(item.aiIndexedByAgent);
    setFormAiNotes(item.aiNotes || '');
    setFormOwnerDirectives(item.ownerDirectives || '');
    setFormApproveNow(item.status === 'approved_archived');
    setShowForm(true);
  };

  const handleSmartAiIndex = async () => {
    if (!formTitle.trim() && !formRawSnippet.trim() && !formSummary.trim()) {
      setErrorMsg('يرجى كتابة عنوان أو مقتطف من الوثيقة ليقوم الوكيل بفهرستها وتصنيفها.');
      return;
    }
    setIndexingAi(true);
    setErrorMsg(null);
    try {
      const linkedCase = cases.find((c) => c.id === formLinkedCaseId);
      const suggestedNextCode = generateNextArchiveCode(items);
      const res = await postApiJson<AiIndexResponse>('/api/agents/archive-index', {
        firmName: firm.name,
        ownerName: isOwner ? currentMember.displayName : undefined,
        title: formTitle.trim() || linkedCase?.title || 'سجل أرشيف قانوني',
        sourceType: formSourceType,
        rawTextSnippet: formRawSnippet.trim() || formSummary.trim() || linkedCase?.factsSummary,
        caseNumber: linkedCase?.caseNumber,
        clientName: linkedCase?.clientName,
        documentDate: formDocDate,
        existingFolderPaths: folderPaths,
        existingArchiveCodes: items.map((i) => i.archiveCode),
        suggestedNextCode,
        ownerDirectives: formOwnerDirectives.trim() || undefined,
      });

      setFormArchiveCode(res.archiveCode || suggestedNextCode);
      setFormCategory(res.category);
      setFormFolderPath(res.folderPath);
      setFormPhysicalLocation(res.physicalLocation);
      setFormSummary(res.summary);
      setFormLawRefs(res.yemeniLawRefs);
      setFormTagsInput((res.tags || []).join('، '));
      setFormRetention(res.retentionLevel);
      setFormAiNotes(res.aiNotes);
      setFormAiIndexed(true);
      setSuccessMsg('قام وكيل الأرشيف والمعرفة بفهرسة البيانات وتصنيف المجلد والوسوم بنجاح.');
    } catch (err) {
      if (err instanceof SparkStaticBackendUnavailableError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'تعذر تشغيل الفهرسة الذكية للعنصر.');
      }
    } finally {
      setIndexingAi(false);
    }
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;
    if (formTitle.trim().length < 2) {
      setErrorMsg('يرجى إدخال عنوان واضح لعنصر الأرشيف.');
      return;
    }

    setSavingForm(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const linkedCase = cases.find((c) => c.id === formLinkedCaseId);
      const parsedTags = formTagsInput
        .split(/[،,]+/)
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 12);

      if (editingItemId) {
        await updateArchiveItemOrganization(
          firm.id,
          editingItemId,
          {
            archiveCode: formArchiveCode.trim() || generateNextArchiveCode(items),
            title: formTitle.trim(),
            category: formCategory,
            folderPath: formFolderPath.trim() || 'الأرشيف القانوني / عام',
            physicalLocation: formPhysicalLocation.trim(),
            summary: formSummary.trim() || formTitle.trim(),
            yemeniLawRefs: formLawRefs.trim(),
            tags: parsedTags,
            retentionLevel: formRetention,
            confidentiality: formConfidentiality,
            status: isOwner && formApproveNow ? 'approved_archived' : 'pending_owner_review',
            aiIndexedByAgent: formAiIndexed,
            aiNotes: formAiNotes.trim(),
            ...(isOwner ? { ownerDirectives: formOwnerDirectives.trim() } : {}),
          },
          isOwner
        );
        if (isOwner && formApproveNow) {
          await approveArchiveItemByOwner(firm.id, editingItemId, {
            status: 'approved_archived',
            ownerDirectives: formOwnerDirectives.trim() || undefined,
            ownerUid: currentMember.uid,
            ownerName: currentMember.displayName,
            ownerEmail: userEmail,
          });
        }
        setSuccessMsg('تم تحديث سجل الأرشيف وفهرسته بنجاح.');
      } else {
        await createArchiveItem(
          firm.id,
          {
            archiveCode: formArchiveCode.trim() || generateNextArchiveCode(items),
            title: formTitle.trim(),
            category: formCategory,
            folderPath: formFolderPath.trim() || 'الأرشيف القانوني / عام',
            physicalLocation: formPhysicalLocation.trim() || undefined,
            summary: formSummary.trim() || formTitle.trim(),
            yemeniLawRefs: formLawRefs.trim() || undefined,
            tags: parsedTags,
            retentionLevel: formRetention,
            confidentiality: formConfidentiality,
            status: isOwner && formApproveNow ? 'approved_archived' : 'pending_owner_review',
            sourceType: formSourceType,
            linkedCaseId: linkedCase?.id || (formLinkedCaseId || undefined),
            linkedCaseNumber: linkedCase?.caseNumber,
            linkedClientName: linkedCase?.clientName,
            linkedDraftId: formLinkedDraftId || undefined,
            documentDate: formDocDate,
            aiIndexedByAgent: formAiIndexed,
            aiNotes: formAiNotes.trim() || undefined,
            ownerDirectives: isOwner ? formOwnerDirectives.trim() || undefined : undefined,
            createdByUid: currentMember.uid,
            createdByName: currentMember.displayName,
            isOwnerActor: isOwner,
          },
          userEmail
        );
        setSuccessMsg('تم حفظ السجل في الأرشيف المنظم بنجاح.');
      }

      setShowForm(false);
      await loadArchiveData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر حفظ سجل الأرشيف.');
    } finally {
      setSavingForm(false);
    }
  };

  const handleQuickArchiveCaseWithAi = async (c: LegalCase) => {
    if (!canWrite) return;
    setQuickArchivingId(c.id);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const suggestedNextCode = generateNextArchiveCode(items);
      const res = await postApiJson<AiIndexResponse>('/api/agents/archive-index', {
        firmName: firm.name,
        ownerName: isOwner ? currentMember.displayName : undefined,
        title: `ملف القضية ${c.caseNumber}: ${c.title}`,
        sourceType: 'case',
        rawTextSnippet: `${c.caseType} · ${c.court} · الموكل: ${c.clientName}\n${c.factsSummary || ''}`,
        caseNumber: c.caseNumber,
        clientName: c.clientName,
        documentDate: c.registrationDate,
        existingFolderPaths: folderPaths,
        existingArchiveCodes: items.map((i) => i.archiveCode),
        suggestedNextCode,
      });

      await createArchiveItem(
        firm.id,
        {
          archiveCode: res.archiveCode || suggestedNextCode,
          title: `ملف القضية ${c.caseNumber}: ${c.title}`,
          category: res.category || 'case_file',
          folderPath: res.folderPath,
          physicalLocation: res.physicalLocation,
          summary: res.summary,
          yemeniLawRefs: res.yemeniLawRefs,
          tags: res.tags,
          retentionLevel: res.retentionLevel,
          confidentiality: 'lawyers_only',
          status: isOwner ? 'approved_archived' : 'pending_owner_review',
          sourceType: 'case',
          linkedCaseId: c.id,
          linkedCaseNumber: c.caseNumber,
          linkedClientName: c.clientName,
          documentDate: c.registrationDate,
          aiIndexedByAgent: true,
          aiNotes: res.aiNotes,
          createdByUid: currentMember.uid,
          createdByName: currentMember.displayName,
          isOwnerActor: isOwner,
        },
        userEmail
      );
      await loadArchiveData();
      setSuccessMsg(`تمت أرشفة القضية (${c.caseNumber}) وفهرستها بالوكيل الذكي.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'تعذر أرشفة القضية تلقائياً عبر الوكيل.'
      );
    } finally {
      setQuickArchivingId(null);
    }
  };

  const handleQuickArchiveDraftWithAi = async (d: LegalDraft) => {
    if (!canWrite) return;
    setQuickArchivingId(d.id);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const suggestedNextCode = generateNextArchiveCode(items);
      const res = await postApiJson<AiIndexResponse>('/api/agents/archive-index', {
        firmName: firm.name,
        ownerName: isOwner ? currentMember.displayName : undefined,
        title: `${d.docType}: ${d.title}`,
        sourceType: 'draft',
        rawTextSnippet: d.content.slice(0, 3500),
        documentDate: new Date().toISOString().slice(0, 10),
        existingFolderPaths: folderPaths,
        existingArchiveCodes: items.map((i) => i.archiveCode),
        suggestedNextCode,
      });

      await createArchiveItem(
        firm.id,
        {
          archiveCode: res.archiveCode || suggestedNextCode,
          title: `${d.docType}: ${d.title}`,
          category: res.category || 'legislation_memo',
          folderPath: res.folderPath,
          physicalLocation: res.physicalLocation,
          summary: res.summary,
          yemeniLawRefs: res.yemeniLawRefs || (d.citations || []).join(' · '),
          tags: res.tags,
          retentionLevel: res.retentionLevel,
          confidentiality: 'lawyers_only',
          status: isOwner ? 'approved_archived' : 'pending_owner_review',
          sourceType: 'draft',
          linkedCaseId: d.caseId,
          linkedDraftId: d.id,
          documentDate: new Date().toISOString().slice(0, 10),
          aiIndexedByAgent: true,
          aiNotes: res.aiNotes,
          createdByUid: currentMember.uid,
          createdByName: currentMember.displayName,
          isOwnerActor: isOwner,
        },
        userEmail
      );
      await loadArchiveData();
      setSuccessMsg(`تمت أرشفة المحرر المعتمد "${d.title}" وفهرسته بالوكيل.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر أرشفة المحرر عبر الوكيل.');
    } finally {
      setQuickArchivingId(null);
    }
  };

  const handleOwnerStatusAction = async (
    item: LegalArchiveItem,
    status: 'approved_archived' | 'needs_reorganization'
  ) => {
    if (!isOwner) return;
    try {
      await approveArchiveItemByOwner(firm.id, item.id, {
        status,
        ownerUid: currentMember.uid,
        ownerName: currentMember.displayName,
        ownerEmail: userEmail,
      });
      await loadArchiveData();
      setSuccessMsg(
        status === 'approved_archived'
          ? `تم اعتماد السجل (${item.archiveCode}) في الأرشيف الرسمي.`
          : `تم تحويل السجل (${item.archiveCode}) لإعادة التصنيف والترتيب.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تحديث حالة الاعتماد.');
    }
  };

  const handleDeleteItem = async (item: LegalArchiveItem) => {
    if (!isOwner) return;
    try {
      await deleteArchiveItem(firm.id, item.id);
      await loadArchiveData();
      setSuccessMsg(`تم حذف السجل (${item.archiveCode}) من الأرشيف.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر حذف السجل.');
    }
  };

  const approvedCount = useMemo(
    () => items.filter((i) => i.status === 'approved_archived').length,
    [items]
  );

  const exportArchiveContent = useMemo(
    () =>
      `سجل الفهرس الرسمي للأرشيف القانوني — ${firm.name}\nإجمالي السجلات المفهرسة: ${filteredItems.length}\n\n` +
      filteredItems
        .map(
          (item, i) =>
            `${i + 1}. [${item.archiveCode}] ${item.title}\nالمجلد: ${item.folderPath} | التصنيف: ${LEGAL_ARCHIVE_CATEGORY_LABELS_AR[item.category]} | الحالة: ${LEGAL_ARCHIVE_STATUS_LABELS_AR[item.status]}\nالملخص: ${item.summary}`
        )
        .join('\n\n'),
    [filteredItems, firm.name]
  );

  return (
    <div dir="rtl" className="space-y-5">
      {/* Sub-Header Switcher: Organized Archive Registry <-> AI Curator Agent */}
      <div className="rounded-2xl border border-slate-200 dark:border-[#1f2b3d] bg-white dark:bg-[#111a26] px-5 pt-4 pb-3 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-2 overflow-x-auto">
          <button
            type="button"
            onClick={() => setInnerTab('registry')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 whitespace-nowrap transition-colors ${
              innerTab === 'registry'
                ? 'bg-[#0f2137] text-white'
                : 'bg-slate-100 dark:bg-[#172334] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-[#1f2e43]'
            }`}
          >
            <FolderTree className="w-4 h-4 text-[#d4a14d]" />
            <span>سجل وفهرس الأرشيف المنظم</span>
            <span className="font-mono-num text-[11px] opacity-80">{items.length}</span>
          </button>

          <button
            type="button"
            onClick={() => setInnerTab('curator_agent')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 whitespace-nowrap transition-colors ${
              innerTab === 'curator_agent'
                ? 'bg-[#0f2137] text-white'
                : 'bg-slate-100 dark:bg-[#172334] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-[#1f2e43]'
            }`}
          >
            <Sparkles className="w-4 h-4 text-[#d4a14d]" />
            <span>وكيل الأرشيف والمعرفة القانونية</span>
          </button>
        </div>

        {innerTab === 'registry' && (
          <div className="flex flex-wrap items-center gap-2">
            {filteredItems.length > 0 && (
              <button
                type="button"
                onClick={() => setShowIndexWordModal(true)}
                className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#172334] dark:hover:bg-[#1f2e43] text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 whitespace-nowrap"
              >
                <FileCode className="w-3.5 h-3.5" />
                <span>تصدير فهرس الأرشيف</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadArchiveData()}
              disabled={loading}
              className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#172334] dark:hover:bg-[#1f2e43] text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>تحديث</span>
            </button>
            {canWrite && (
              <button
                type="button"
                onClick={openNewForm}
                className="px-3.5 py-2 rounded-xl bg-[#9e6f21] hover:bg-[#875d19] text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>أرشفة وفهرسة عنصر</span>
              </button>
            )}
          </div>
        )}
      </div>

      {innerTab === 'curator_agent' ? (
        <ArchiveCuratorAgentView
          firm={firm}
          currentMember={currentMember}
          userEmail={userEmail}
          cases={cases}
          drafts={drafts}
          customLaws={customLaws}
          archiveItemsOverride={items}
          consultationsOverride={consultations}
          poasOverride={poas}
          onArchiveChanged={loadArchiveData}
          onOpenArchiveRegistry={() => setInnerTab('registry')}
          onSendOutputToEditor={onSendOutputToEditor}
        />
      ) : (
        <div className="space-y-5">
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

          {/* Archive Metrics Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-2xl border border-slate-200 dark:border-[#1f2b3d] bg-white dark:bg-[#111a26] p-4">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 block">إجمالي المواد المؤرشفة</span>
              <span className="text-xl font-bold font-mono-num text-[#0f1d2e] dark:text-slate-100 mt-1 block">
                {items.length}
              </span>
            </div>
            <div className="rounded-2xl border border-slate-200 dark:border-[#1f2b3d] bg-white dark:bg-[#111a26] p-4">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 block">معتمد من مالك المكتب</span>
              <span className="text-xl font-bold font-mono-num text-emerald-700 dark:text-emerald-400 mt-1 block">
                {approvedCount}
              </span>
            </div>
            <div className="rounded-2xl border border-slate-200 dark:border-[#1f2b3d] bg-white dark:bg-[#111a26] p-4">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 block">مجلدات التصنيف</span>
              <span className="text-xl font-bold font-mono-num text-[#9e6f21] dark:text-[#d4a14d] mt-1 block">
                {folderPaths.length}
              </span>
            </div>
            <div className="rounded-2xl border border-slate-200 dark:border-[#1f2b3d] bg-white dark:bg-[#111a26] p-4">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 block">جاهزة للأرشفة (قضايا / محررات)</span>
              <span className="text-xl font-bold font-mono-num text-rose-700 dark:text-rose-400 mt-1 block">
                {unarchivedClosedCases.length + unarchivedApprovedDrafts.length}
              </span>
            </div>
          </div>

          {/* Unarchived Ready Candidates */}
          {(unarchivedClosedCases.length > 0 || unarchivedApprovedDrafts.length > 0) && canWrite && (
            <div className="rounded-2xl border border-amber-200/80 dark:border-amber-900/40 bg-amber-50/50 dark:bg-amber-950/15 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-[#9e6f21] dark:text-[#d4a14d] flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4" />
                  <span>سجلات جاهزة للفهرسة والأرشفة المباشرة بالوكيل الذكي</span>
                </div>
                <button
                  type="button"
                  onClick={() => setInnerTab('curator_agent')}
                  className="text-xs font-semibold text-[#0f2137] dark:text-slate-200 underline underline-offset-4"
                >
                  ترتيب الكل عبر وكيل الأرشيف والمعرفة
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {unarchivedClosedCases.slice(0, 4).map((c) => (
                  <div
                    key={c.id}
                    className="rounded-xl border border-slate-200 dark:border-[#243247] bg-white dark:bg-[#111a26] p-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#0f1d2e] dark:text-slate-100 truncate">
                        قضية {c.caseNumber} · {c.title}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {CASE_STATUS_LABELS_AR[c.status]} · {c.clientName}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleQuickArchiveCaseWithAi(c)}
                      disabled={quickArchivingId === c.id}
                      className="px-3 py-1.5 rounded-lg bg-[#0f2137] hover:bg-[#173252] text-white text-[11px] font-semibold flex items-center gap-1 shrink-0 whitespace-nowrap"
                    >
                      {quickArchivingId === c.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#d4a14d]" />
                      ) : (
                        <Wand2 className="w-3.5 h-3.5 text-[#d4a14d]" />
                      )}
                      <span>فهرسة وأرشفة</span>
                    </button>
                  </div>
                ))}

                {unarchivedApprovedDrafts.slice(0, 4).map((d) => (
                  <div
                    key={d.id}
                    className="rounded-xl border border-slate-200 dark:border-[#243247] bg-white dark:bg-[#111a26] p-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#0f1d2e] dark:text-slate-100 truncate">
                        {d.docType} · {d.title}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        محرر معتمد · إصدار {d.version}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleQuickArchiveDraftWithAi(d)}
                      disabled={quickArchivingId === d.id}
                      className="px-3 py-1.5 rounded-lg bg-[#0f2137] hover:bg-[#173252] text-white text-[11px] font-semibold flex items-center gap-1 shrink-0 whitespace-nowrap"
                    >
                      {quickArchivingId === d.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#d4a14d]" />
                      ) : (
                        <Wand2 className="w-3.5 h-3.5 text-[#d4a14d]" />
                      )}
                      <span>فهرسة وأرشفة</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Create / Edit Archive Item Drawer */}
          {showForm && (
            <form
              onSubmit={(e) => void handleSaveForm(e)}
              className="rounded-2xl border border-[#9e6f21]/40 dark:border-[#d4a14d]/40 bg-white dark:bg-[#111a26] p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-[#1f2b3d]">
                <h3 className="text-sm font-bold text-[#0f1d2e] dark:text-slate-100 flex items-center gap-2">
                  <Archive className="w-4 h-4 text-[#9e6f21] dark:text-[#d4a14d]" />
                  <span>
                    {editingItemId ? 'تعديل وفهرسة عنصر أرشيف' : 'أرشفة وفهرسة عنصر جديد'}
                  </span>
                </h3>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleSmartAiIndex()}
                    disabled={indexingAi}
                    className="px-3 py-1.5 rounded-xl bg-[#0f2137] hover:bg-[#173252] text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap"
                  >
                    {indexingAi ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#d4a14d]" />
                    ) : (
                      <Wand2 className="w-3.5 h-3.5 text-[#d4a14d]" />
                    )}
                    <span>فهرسة ذكية بالوكيل</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowForm(false)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="md:col-span-2 space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    عنوان السجل أو الوثيقة
                  </label>
                  <input
                    type="text"
                    required
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    placeholder="مثال: ملف حكم المحكمة العليا في الطعن التجاري رقم..."
                    className="w-full rounded-xl border border-slate-200 dark:border-[#243247] bg-slate-50 dark:bg-[#0d1520] px-3 py-2 text-xs text-slate-800 dark:text-slate-100"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    كود الأرشفة
                  </label>
                  <input
                    type="text"
                    required
                    value={formArchiveCode}
                    onChange={(e) => setFormArchiveCode(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 dark:border-[#243247] bg-slate-50 dark:bg-[#0d1520] px-3 py-2 text-xs font-mono-num text-slate-800 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    التصنيف الأرشيفي
                  </label>
                  <select
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value as LegalArchiveCategory)}
                    className="w-full rounded-xl border border-slate-200 dark:border-[#243247] bg-slate-50 dark:bg-[#0d1520] px-3 py-2 text-xs text-slate-800 dark:text-slate-100"
                  >
                    {(Object.keys(LEGAL_ARCHIVE_CATEGORY_LABELS_AR) as LegalArchiveCategory[]).map(
                      (k) => (
                        <option key={k} value={k}>
                          {LEGAL_ARCHIVE_CATEGORY_LABELS_AR[k]}
                        </option>
                      )
                    )}
                  </select>
                </div>
                <div className="space-y-1 md:col-span-2">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    مسار المجلد القياسي
                  </label>
                  <input
                    type="text"
                    required
                    value={formFolderPath}
                    onChange={(e) => setFormFolderPath(e.target.value)}
                    placeholder="الأرشيف القضائي / القضايا المدنية / 2025"
                    className="w-full rounded-xl border border-slate-200 dark:border-[#243247] bg-slate-50 dark:bg-[#0d1520] px-3 py-2 text-xs text-slate-800 dark:text-slate-100"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    تاريخ الوثيقة
                  </label>
                  <input
                    type="date"
                    value={formDocDate}
                    onChange={(e) => setFormDocDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 dark:border-[#243247] bg-slate-50 dark:bg-[#0d1520] px-3 py-2 text-xs text-slate-800 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    ربط بقضية (اختياري)
                  </label>
                  <select
                    value={formLinkedCaseId}
                    onChange={(e) => {
                      setFormLinkedCaseId(e.target.value);
                      if (e.target.value) setFormSourceType('case');
                    }}
                    className="w-full rounded-xl border border-slate-200 dark:border-[#243247] bg-slate-50 dark:bg-[#0d1520] px-3 py-2 text-xs text-slate-800 dark:text-slate-100"
                  >
                    <option value="">بدون ربط بقضية</option>
                    {cases.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.caseNumber} — {c.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    مدة الحفظ النظامية
                  </label>
                  <select
                    value={formRetention}
                    onChange={(e) => setFormRetention(e.target.value as ArchiveRetentionLevel)}
                    className="w-full rounded-xl border border-slate-200 dark:border-[#243247] bg-slate-50 dark:bg-[#0d1520] px-3 py-2 text-xs text-slate-800 dark:text-slate-100"
                  >
                    {(Object.keys(ARCHIVE_RETENTION_LABELS_AR) as ArchiveRetentionLevel[]).map(
                      (k) => (
                        <option key={k} value={k}>
                          {ARCHIVE_RETENTION_LABELS_AR[k]}
                        </option>
                      )
                    )}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    مستوى السرية والوصول
                  </label>
                  <select
                    value={formConfidentiality}
                    onChange={(e) =>
                      setFormConfidentiality(e.target.value as ArchiveConfidentiality)
                    }
                    className="w-full rounded-xl border border-slate-200 dark:border-[#243247] bg-slate-50 dark:bg-[#0d1520] px-3 py-2 text-xs text-slate-800 dark:text-slate-100"
                  >
                    {(Object.keys(ARCHIVE_CONFIDENTIALITY_LABELS_AR) as ArchiveConfidentiality[])
                      .filter((k) => isOwner || k !== 'owner_restricted')
                      .map((k) => (
                        <option key={k} value={k}>
                          {ARCHIVE_CONFIDENTIALITY_LABELS_AR[k]}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    نص أو مقتطف أولي لتحليله بالوكيل (اختياري)
                  </label>
                  <textarea
                    rows={3}
                    value={formRawSnippet}
                    onChange={(e) => setFormRawSnippet(e.target.value)}
                    placeholder="الصق هنا فقرة من الحكم أو العقد أو المذكرة ليقوم الوكيل باستخراج الملخص والمواد والوسوم..."
                    className="w-full rounded-xl border border-slate-200 dark:border-[#243247] bg-slate-50 dark:bg-[#0d1520] px-3 py-2 text-xs text-slate-800 dark:text-slate-100"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    الملخص الأرشيفي المعتمد
                  </label>
                  <textarea
                    rows={3}
                    value={formSummary}
                    onChange={(e) => setFormSummary(e.target.value)}
                    placeholder="خلاصة الوثيقة وموضوعها والأطراف..."
                    className="w-full rounded-xl border border-slate-200 dark:border-[#243247] bg-slate-50 dark:bg-[#0d1520] px-3 py-2 text-xs text-slate-800 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    المرجعية القانونية اليمنية
                  </label>
                  <input
                    type="text"
                    value={formLawRefs}
                    onChange={(e) => setFormLawRefs(e.target.value)}
                    placeholder="مثال: قانون المرافعات م/215"
                    className="w-full rounded-xl border border-slate-200 dark:border-[#243247] bg-slate-50 dark:bg-[#0d1520] px-3 py-2 text-xs text-slate-800 dark:text-slate-100"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    الوسوم (افصل بفاصلة)
                  </label>
                  <input
                    type="text"
                    value={formTagsInput}
                    onChange={(e) => setFormTagsInput(e.target.value)}
                    placeholder="إخلاء عقار، إيجار، حكم استئناف"
                    className="w-full rounded-xl border border-slate-200 dark:border-[#243247] bg-slate-50 dark:bg-[#0d1520] px-3 py-2 text-xs text-slate-800 dark:text-slate-100"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    الموقع الفعلي (خزانة / رف)
                  </label>
                  <input
                    type="text"
                    value={formPhysicalLocation}
                    onChange={(e) => setFormPhysicalLocation(e.target.value)}
                    placeholder="خزانة 2 — ملف ب/14"
                    className="w-full rounded-xl border border-slate-200 dark:border-[#243247] bg-slate-50 dark:bg-[#0d1520] px-3 py-2 text-xs text-slate-800 dark:text-slate-100"
                  />
                </div>
              </div>

              {isOwner && (
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formApproveNow}
                    onChange={(e) => setFormApproveNow(e.target.checked)}
                    className="rounded border-slate-300 text-[#9e6f21]"
                  />
                  <span>اعتماد الأرشفة رسمياً باسم مالك المكتب فور الحفظ</span>
                </label>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-[#1a2636] text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={savingForm}
                  className="px-4 py-2 rounded-xl bg-[#9e6f21] hover:bg-[#875d19] text-white text-xs font-bold flex items-center gap-1.5"
                >
                  {savingForm && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{editingItemId ? 'حفظ التعديلات' : 'حفظ في الأرشيف'}</span>
                </button>
              </div>
            </form>
          )}

          {/* Filter & Search Bar */}
          <div className="rounded-2xl border border-slate-200 dark:border-[#1f2b3d] bg-white dark:bg-[#111a26] p-4 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-5 relative">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ابحث بكود الأرشيف، العنوان، المجلد، المواد، الوسوم، أو اسم الموكل..."
                  className="w-full rounded-xl border border-slate-200 dark:border-[#243247] bg-slate-50 dark:bg-[#0d1520] pr-9 pl-3 py-2 text-xs text-slate-800 dark:text-slate-100"
                />
              </div>

              <div className="md:col-span-3">
                <select
                  value={categoryFilter}
                  onChange={(e) =>
                    setCategoryFilter(e.target.value as LegalArchiveCategory | 'all')
                  }
                  className="w-full rounded-xl border border-slate-200 dark:border-[#243247] bg-slate-50 dark:bg-[#0d1520] px-3 py-2 text-xs text-slate-800 dark:text-slate-100"
                >
                  <option value="all">جميع الفئات ({items.length})</option>
                  {(Object.keys(LEGAL_ARCHIVE_CATEGORY_LABELS_AR) as LegalArchiveCategory[]).map(
                    (k) => (
                      <option key={k} value={k}>
                        {LEGAL_ARCHIVE_CATEGORY_LABELS_AR[k]}
                      </option>
                    )
                  )}
                </select>
              </div>

              <div className="md:col-span-2">
                <select
                  value={folderFilter}
                  onChange={(e) => setFolderFilter(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-[#243247] bg-slate-50 dark:bg-[#0d1520] px-3 py-2 text-xs text-slate-800 dark:text-slate-100"
                >
                  <option value="all">كل المجلدات</option>
                  {folderPaths.map((fp) => (
                    <option key={fp} value={fp}>
                      {fp}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2">
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as LegalArchiveStatus | 'all')}
                  className="w-full rounded-xl border border-slate-200 dark:border-[#243247] bg-slate-50 dark:bg-[#0d1520] px-3 py-2 text-xs text-slate-800 dark:text-slate-100"
                >
                  <option value="all">كل الحالات</option>
                  {(Object.keys(LEGAL_ARCHIVE_STATUS_LABELS_AR) as LegalArchiveStatus[]).map(
                    (k) => (
                      <option key={k} value={k}>
                        {LEGAL_ARCHIVE_STATUS_LABELS_AR[k]}
                      </option>
                    )
                  )}
                </select>
              </div>
            </div>
          </div>

          {/* Archive Records List */}
          {loading ? (
            <div className="rounded-2xl border border-slate-200 dark:border-[#1f2b3d] bg-white dark:bg-[#111a26] p-10 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-[#9e6f21]" />
              <span>جاري تحميل فهرس الأرشيف القانوني...</span>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-[#1f2b3d] bg-white dark:bg-[#111a26] p-10 text-center space-y-3">
              <Archive className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
              <div className="text-sm font-bold text-[#0f1d2e] dark:text-slate-100">
                لا توجد سجلات مطابقة في الأرشيف حالياً
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                يمكنك إضافة وثيقة وفهرستها ذكياً الآن، أو تشغيل وكيل الأرشيف والمعرفة لفحص القضايا المنتهية والمحررات وترتيبها تلقائياً.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredItems.map((item) => {
                const linkedDraft = item.linkedDraftId
                  ? drafts.find((d) => d.id === item.linkedDraftId)
                  : undefined;
                return (
                  <div
                    key={item.id}
                    className="rounded-2xl border border-slate-200 dark:border-[#1f2b3d] bg-white dark:bg-[#111a26] p-4 sm:p-5 space-y-3"
                  >
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                          <span className="font-mono-num font-bold text-[#9e6f21] dark:text-[#d4a14d]">
                            {item.archiveCode}
                          </span>
                          <span className="text-slate-300 dark:text-slate-700">·</span>
                          <span className="text-slate-500 dark:text-slate-400">
                            {LEGAL_ARCHIVE_CATEGORY_LABELS_AR[item.category]}
                          </span>
                          <span className="text-slate-300 dark:text-slate-700">·</span>
                          <span className={`font-semibold ${ARCHIVE_STATUS_TEXT_COLOR[item.status]}`}>
                            {LEGAL_ARCHIVE_STATUS_LABELS_AR[item.status]}
                          </span>
                          {item.confidentiality === 'owner_restricted' && (
                            <>
                              <span className="text-slate-300 dark:text-slate-700">·</span>
                              <span className="text-rose-700 dark:text-rose-400 font-semibold inline-flex items-center gap-1">
                                <Lock className="w-3 h-3" />
                                <span>{ARCHIVE_CONFIDENTIALITY_LABELS_AR[item.confidentiality]}</span>
                              </span>
                            </>
                          )}
                        </div>

                        <h4 className="text-sm font-bold text-[#0f1d2e] dark:text-slate-100">
                          {item.title}
                        </h4>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                          <span className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300 font-medium">
                            <FolderOpen className="w-3.5 h-3.5 text-[#9e6f21] dark:text-[#d4a14d]" />
                            <span>{item.folderPath}</span>
                          </span>
                          {item.physicalLocation && <span>الموقع: {item.physicalLocation}</span>}
                          <span>الحفظ: {ARCHIVE_RETENTION_LABELS_AR[item.retentionLevel]}</span>
                          <span className="font-mono-num">التاريخ: {item.documentDate}</span>
                          {item.aiIndexedByAgent && (
                            <span className="text-[#9e6f21] dark:text-[#d4a14d] font-medium">
                              مفهرس بالوكيل الذكي
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {item.linkedCaseId && onOpenCase && (
                          <button
                            type="button"
                            onClick={() => onOpenCase(item.linkedCaseId!)}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#1a2636] dark:hover:bg-[#233247] text-[11px] font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
                          >
                            ملف القضية {item.linkedCaseNumber || ''}
                          </button>
                        )}
                        {linkedDraft && onOpenDraftInEditor && (
                          <button
                            type="button"
                            onClick={() => onOpenDraftInEditor(linkedDraft)}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#1a2636] dark:hover:bg-[#233247] text-[11px] font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1 whitespace-nowrap"
                          >
                            <FilePenLine className="w-3 h-3" />
                            <span>فتح بالمحرر</span>
                          </button>
                        )}
                        {canWrite && (isOwner || item.status !== 'approved_archived') && (
                          <button
                            type="button"
                            onClick={() => openEditForm(item)}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#1a2636] dark:hover:bg-[#233247] text-[11px] font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1 whitespace-nowrap"
                          >
                            <Edit3 className="w-3 h-3" />
                            <span>تعديل</span>
                          </button>
                        )}
                        {isOwner && item.status !== 'approved_archived' && (
                          <button
                            type="button"
                            onClick={() => void handleOwnerStatusAction(item, 'approved_archived')}
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            <span>اعتماد</span>
                          </button>
                        )}
                        {isOwner && item.status === 'approved_archived' && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleOwnerStatusAction(item, 'needs_reorganization')
                            }
                            className="px-2.5 py-1.5 rounded-lg bg-amber-100 hover:bg-amber-200 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>إعادة للترتيب</span>
                          </button>
                        )}
                        {isOwner && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteItem(item)}
                            className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30"
                            title="حذف من الأرشيف"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {item.summary}
                    </p>

                    {(item.yemeniLawRefs || (item.tags && item.tags.length > 0)) && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 border-t border-slate-100 dark:border-[#1f2b3d]">
                        {item.yemeniLawRefs && (
                          <span>المرجعية التشريعية: {item.yemeniLawRefs}</span>
                        )}
                        {item.tags && item.tags.length > 0 && (
                          <span>الوسوم: {item.tags.join(' · ')}</span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Archive Index Export Modal */}
      <WordDocumentPreviewEditorModal
        isOpen={showIndexWordModal}
        onClose={() => setShowIndexWordModal(false)}
        initialTitle={`فهرس الأرشيف القانوني — ${firm.name}`}
        initialDocType="فهرس وسجل الأرشيف المنظم"
        initialContent={exportArchiveContent}
        initialStatus="approved"
        statusLabel="سجل فهرسة معتمد"
        letterhead={letterhead}
        summaryRows={[
          { label: 'إجمالي السجلات المصدرة', value: String(filteredItems.length) },
          { label: 'السجلات المعتمدة', value: String(approvedCount) },
          { label: 'عدد المجلدات', value: String(folderPaths.length) },
        ]}
        tableColumns={['كود الأرشفة', 'العنوان', 'المسار والمجلد', 'التصنيف', 'الحالة', 'التاريخ']}
        tableRows={filteredItems.slice(0, 120).map((item) => [
          item.archiveCode,
          item.title,
          item.folderPath,
          LEGAL_ARCHIVE_CATEGORY_LABELS_AR[item.category],
          LEGAL_ARCHIVE_STATUS_LABELS_AR[item.status],
          item.documentDate,
        ])}
        fileNamePrefix="legal-archive-index"
      />
    </div>
  );
};
