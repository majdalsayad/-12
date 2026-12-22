import { SUPREME_COURT_PRECEDENTS } from '../data/judicialPrecedents.ts';
import { YEMENI_LEGISLATION_LIBRARY } from '../data/yemeniLaws.ts';
import {
  CASE_STATUS_LABELS_AR,
  LEGAL_ARCHIVE_CATEGORY_LABELS_AR,
  type ArchiveOrganizationAction,
  type ArchiveSupervisionMetrics,
  type ArchiveSupervisionReport,
  type ArchiveSupervisionScope,
  type ArchiveTaxonomyRule,
  type LegalArchiveItem,
  type LegalCase,
  type LegalConsultation,
  type LegalDraft,
  type PowerOfAttorney,
  type YemeniLegislation,
} from '../types/legal.ts';

export interface CompiledKnowledgeAndArchiveSnapshot {
  scope: ArchiveSupervisionScope;
  metrics: ArchiveSupervisionMetrics;
  archiveItemsDigest: string[];
  unarchivedCasesDigest: string[];
  unarchivedDraftsDigest: string[];
  customLawsDigest: string[];
  precedentsDigest: string[];
  consultationsDigest: string[];
  poasDigest: string[];
  existingFolderPaths: string[];
}

export function safeParseArchiveJson<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as T;
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

export function parseArchiveTaxonomy(raw?: string): ArchiveTaxonomyRule[] {
  const parsed = safeParseArchiveJson<ArchiveTaxonomyRule[]>(raw, []);
  return Array.isArray(parsed) ? parsed : [];
}

export function parseArchiveActions(raw?: string): ArchiveOrganizationAction[] {
  const parsed = safeParseArchiveJson<ArchiveOrganizationAction[]>(raw, []);
  return Array.isArray(parsed) ? parsed : [];
}

export function parseArchiveMetrics(raw?: string): ArchiveSupervisionMetrics | null {
  return safeParseArchiveJson<ArchiveSupervisionMetrics | null>(raw, null);
}

export function generateNextArchiveCode(
  existingItems: Pick<LegalArchiveItem, 'archiveCode'>[],
  year = new Date().getFullYear()
): string {
  const prefix = `ARC-${year}-`;
  let maxSeq = 0;
  for (const item of existingItems) {
    const code = String(item.archiveCode || '').trim();
    if (code.startsWith(prefix)) {
      const num = Number.parseInt(code.slice(prefix.length), 10);
      if (Number.isFinite(num) && num > maxSeq) {
        maxSeq = num;
      }
    }
  }
  const next = String(maxSeq + 1).padStart(3, '0');
  return `${prefix}${next}`;
}

export function compileKnowledgeAndArchiveData(params: {
  scope: ArchiveSupervisionScope;
  archiveItems: LegalArchiveItem[];
  cases: LegalCase[];
  drafts: LegalDraft[];
  customLaws: YemeniLegislation[];
  consultations: LegalConsultation[];
  powersOfAttorney: PowerOfAttorney[];
}): CompiledKnowledgeAndArchiveSnapshot {
  const { scope, archiveItems, cases, drafts, customLaws, consultations, powersOfAttorney } =
    params;

  const archivedCaseIds = new Set(
    archiveItems.map((a) => a.linkedCaseId).filter((id): id is string => Boolean(id))
  );
  const archivedDraftIds = new Set(
    archiveItems.map((a) => a.linkedDraftId).filter((id): id is string => Boolean(id))
  );

  const unarchivedClosedCases = cases.filter(
    (c) => (c.status === 'closed' || c.status === 'archived') && !archivedCaseIds.has(c.id)
  );
  const unarchivedApprovedDrafts = drafts.filter(
    (d) => d.status === 'approved' && !archivedDraftIds.has(d.id)
  );

  const approvedArchiveItems = archiveItems.filter((a) => a.status === 'approved_archived').length;
  const needsReorgItems = archiveItems.filter(
    (a) =>
      a.status === 'needs_reorganization' ||
      !a.folderPath ||
      !a.tags ||
      a.tags.length === 0 ||
      !a.archiveCode
  ).length;

  const existingFolderPaths = Array.from(
    new Set(archiveItems.map((a) => (a.folderPath || '').trim()).filter(Boolean))
  ).slice(0, 30);

  const metrics: ArchiveSupervisionMetrics = {
    totalArchiveItems: archiveItems.length,
    approvedArchiveItems,
    needsReorgItems,
    unarchivedClosedCases: unarchivedClosedCases.length,
    unarchivedApprovedDrafts: unarchivedApprovedDrafts.length,
    customLawsCount: customLaws.length,
    builtInLawsCount: YEMENI_LEGISLATION_LIBRARY.length,
    precedentsCount: SUPREME_COURT_PRECEDENTS.length,
    consultationsCount: consultations.length,
    poasCount: powersOfAttorney.length,
  };

  const archiveItemsDigest = archiveItems.slice(0, 30).map(
    (item) =>
      `- [id:${item.id}] [${item.archiveCode}] ${item.title} | التصنيف: ${LEGAL_ARCHIVE_CATEGORY_LABELS_AR[item.category]} | المجلد: ${item.folderPath || 'غير مصنف'} | الحالة: ${item.status} | الوسوم: ${item.tags.join('، ') || 'بدون وسوم'} | التاريخ: ${item.documentDate}`
  );

  const unarchivedCasesDigest = unarchivedClosedCases.slice(0, 20).map(
    (c) =>
      `- [caseId:${c.id}] قضية ${c.caseNumber}: ${c.title} (${c.caseType}) | المحكمة: ${c.court} | الموكل: ${c.clientName} | الحالة: ${CASE_STATUS_LABELS_AR[c.status]}`
  );

  const unarchivedDraftsDigest = unarchivedApprovedDrafts.slice(0, 20).map(
    (d) =>
      `- [draftId:${d.id}] ${d.docType}: ${d.title} (إصدار ${d.version})${d.caseId ? ` | قضية: ${d.caseId}` : ''}`
  );

  const customLawsDigest = customLaws.slice(0, 20).map(
    (law) =>
      `- [lawId:${law.id}] ${law.title} رقم ${law.lawNumber} لسنة ${law.year} (${law.articles.length} مادة)`
  );

  const precedentsDigest = SUPREME_COURT_PRECEDENTS.slice(0, 15).map(
    (p) => `- [${p.id}] ${p.principleTitle} (${p.circuit} · ${p.decisionNumber})`
  );

  const consultationsDigest = consultations.slice(0, 20).map(
    (c) =>
      `- [consultId:${c.id}] ${c.title} | التصنيف: ${c.category} | الحالة: ${c.status} | الوسوم: ${(c.tags || []).join('، ')}`
  );

  const poasDigest = powersOfAttorney.slice(0, 15).map(
    (p) => `- [poaId:${p.id}] وكالة رقم ${p.poaNumber} | الموكل: ${p.clientName} | الحالة: ${p.status}`
  );

  return {
    scope,
    metrics,
    archiveItemsDigest,
    unarchivedCasesDigest,
    unarchivedDraftsDigest,
    customLawsDigest,
    precedentsDigest,
    consultationsDigest,
    poasDigest,
    existingFolderPaths,
  };
}

export function formatArchiveReportForWhatsApp(
  report: Pick<
    ArchiveSupervisionReport,
    'title' | 'executiveSummary' | 'ownerRecommendation' | 'findings' | 'status'
  >,
  firmName: string
): string {
  const lines: string[] = [
    `*${firmName}*`,
    `*تقرير وكيل الأرشيف والمعرفة القانونية*`,
    `العنوان: ${report.title}`,
    '',
    `*الملخص التنفيذي:*`,
    report.executiveSummary,
  ];

  if (report.findings.length > 0) {
    lines.push('', '*أبرز الملاحظات ونتائج الفحص:*');
    report.findings.slice(0, 5).forEach((f) => lines.push(`• ${f}`));
  }

  if (report.ownerRecommendation) {
    lines.push('', '*التوصية المرفوعة لمالك المكتب:*', report.ownerRecommendation);
  }

  return lines.join('\n');
}
