import { GoogleGenAI } from '@google/genai';
import type {
  ArchiveOrganizationAction,
  ArchiveRetentionLevel,
  ArchiveSupervisionMetrics,
  ArchiveSupervisionScope,
  ArchiveTaxonomyRule,
  LegalArchiveCategory,
} from '../src/types/legal.ts';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('مفتاح Gemini API غير مضبوط على الخادم.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const VALID_CATEGORIES = new Set<LegalArchiveCategory>([
  'case_file',
  'judgment',
  'contract_poa',
  'consultation',
  'legislation_memo',
  'evidence_doc',
  'administrative',
]);

const VALID_RETENTION = new Set<ArchiveRetentionLevel>([
  'permanent',
  'ten_years',
  'five_years',
  'temporary',
]);

const VALID_TARGET_TYPES = new Set<ArchiveOrganizationAction['targetType']>([
  'archive_item',
  'unarchived_case',
  'approved_draft',
  'consultation',
  'custom_law',
]);

const VALID_ACTION_KINDS = new Set<ArchiveOrganizationAction['actionKind']>([
  'reindex_folder',
  'archive_case',
  'archive_draft',
  'tag_standardize',
  'flag_duplicate',
  'knowledge_link',
]);

function sanitizeStringList(val: unknown, maxItems = 12, maxLen = 450): string[] {
  if (!Array.isArray(val)) return [];
  return val
    .map((item) => String(item ?? '').trim().slice(0, maxLen))
    .filter(Boolean)
    .slice(0, maxItems);
}

export interface IndexArchiveEntryPayload {
  firmName: string;
  ownerName?: string;
  title: string;
  sourceType: 'manual' | 'case' | 'draft' | 'poa' | 'consultation' | 'custom_law';
  rawTextSnippet?: string;
  caseNumber?: string;
  clientName?: string;
  documentDate?: string;
  existingFolderPaths: string[];
  existingArchiveCodes: string[];
  suggestedNextCode: string;
  ownerDirectives?: string;
}

export interface IndexArchiveEntryResult {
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

export async function indexArchiveEntryWithAi(
  payload: IndexArchiveEntryPayload
): Promise<IndexArchiveEntryResult> {
  const ai = getGeminiClient();

  const systemInstruction = `أنت "وكيل الأرشيف والمعرفة القانونية" في منصة المحامي الشاطر لإدارة مكاتب المحاماة في الجمهورية اليمنية.
تعمل حصرياً تحت إشراف وتوجيهات مالك المكتب (${payload.ownerName || 'الأستاذ مالك المكتب'}) لفهرسة وتصنيف الملفات والوثائق والأحكام والوكالات والاستشارات بدقة أرشيفية وتشريعية يمنية.

قواعد الفهرسة الإلزامية:
1. اختر رمز أرشفة احترافي غير مكرر (archiveCode) مستنداً إلى الرمز المقترح (${payload.suggestedNextCode}) وأكواد المكتب الموجودة، بصيغة واضحة مثل ARCH-2025-0014.
2. صنّف العنصر بدقة إلى إحدى الفئات السبع المعتمدة (category):
   - case_file: ملف قضية منتهية أو مؤرشفة
   - judgment: حكم قضائي أو قرار محكمة أو طعن
   - contract_poa: عقد موثق أو وكالة شرعية/تجارية
   - consultation: استشارة أو فتوى أو رأي قانوني مرجعي
   - legislation_memo: مذكرة بحثية أو تشريع أو شرح قانوني
   - evidence_doc: محضر أو مستند إثبات أو سند تنفيذي
   - administrative: سجل إداري أو تنظيمي خاص بالمكتب
3. حدد مسار المجلد الأرشيفي القياسي (folderPath) بلغة عربية واضحة ومنظمة (مثل: "الأرشيف القضائي / القضايا المدنية / 2025" أو "الأحكام والسوابق / الأحكام التجارية")، ويفضّل التناسق مع المجلدات القائمة في المكتب إن وُجدت.
4. استخرج ملخصاً أرشيفياً دقيقاً (summary) ومرجعيات القوانين اليمنية ذات الصلة (yemeniLawRefs) و3 إلى 6 وسوم تصنيف مركزة (tags).
5. حدد مدة الحفظ المناسبة (retentionLevel): permanent للأحكام والعقود والوثائق التأسيسية والأصول المرجعية، ten_years لملفات القضايا، five_years للاستشارات والمراسلات، temporary للمسودات المؤقتة.
6. التزم بأي توجيهات من مالك المكتب إن وُجدت، ولا تختلق وقائع غير موجودة في المدخلات.`;

  const snapshot = {
    firmName: payload.firmName,
    title: payload.title,
    sourceType: payload.sourceType,
    caseNumber: payload.caseNumber || '',
    clientName: payload.clientName || '',
    documentDate: payload.documentDate || '',
    rawTextSnippet: (payload.rawTextSnippet || '').slice(0, 4500),
    existingFolderPaths: payload.existingFolderPaths.slice(0, 20),
    existingArchiveCodes: payload.existingArchiveCodes.slice(0, 30),
    suggestedNextCode: payload.suggestedNextCode,
  };

  let prompt = `بيانات العنصر المطلوب فهرسته وأرشفته في مكتب "${payload.firmName}":\n${JSON.stringify(snapshot, null, 2)}`;
  if (payload.ownerDirectives?.trim()) {
    prompt += `\n\n[توجيهات مالك المكتب للأرشفة والفهرسة]:\n${payload.ownerDirectives.trim()}`;
  }
  prompt += '\n\nأعد بيانات الفهرسة والتصنيف الكاملة وفق مخطط JSON المحدد.';

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction: systemInstruction,
    input: prompt,
    store: false,
    generation_config: {
      thinking_level: 'high',
    },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          archiveCode: { type: 'string' },
          category: {
            type: 'string',
            enum: [
              'case_file',
              'judgment',
              'contract_poa',
              'consultation',
              'legislation_memo',
              'evidence_doc',
              'administrative',
            ],
          },
          folderPath: { type: 'string' },
          physicalLocation: { type: 'string' },
          summary: { type: 'string' },
          yemeniLawRefs: { type: 'string' },
          tags: { type: 'array', items: { type: 'string' } },
          retentionLevel: {
            type: 'string',
            enum: ['permanent', 'ten_years', 'five_years', 'temporary'],
          },
          aiNotes: { type: 'string' },
        },
        required: [
          'archiveCode',
          'category',
          'folderPath',
          'physicalLocation',
          'summary',
          'yemeniLawRefs',
          'tags',
          'retentionLevel',
          'aiNotes',
        ],
      },
    },
  });

  const rawText = (interaction.output_text ?? '{}').trim();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    throw new Error('تعذر تحليل مخرجات الفهرسة الذكية من الوكيل بصيغة منظمة.');
  }

  const category = VALID_CATEGORIES.has(String(parsed.category) as LegalArchiveCategory)
    ? (parsed.category as LegalArchiveCategory)
    : 'case_file';
  const retentionLevel = VALID_RETENTION.has(
    String(parsed.retentionLevel) as ArchiveRetentionLevel
  )
    ? (parsed.retentionLevel as ArchiveRetentionLevel)
    : 'ten_years';

  return {
    archiveCode: String(parsed.archiveCode || payload.suggestedNextCode)
      .trim()
      .slice(0, 60),
    category,
    folderPath: String(parsed.folderPath || 'الأرشيف القانوني / عام')
      .trim()
      .slice(0, 200),
    physicalLocation: String(parsed.physicalLocation || 'خزانة الأرشيف الرئيسية')
      .trim()
      .slice(0, 200),
    summary: String(parsed.summary || payload.title).trim().slice(0, 5500),
    yemeniLawRefs: String(parsed.yemeniLawRefs || '').trim().slice(0, 950),
    tags: sanitizeStringList(parsed.tags, 8, 70),
    retentionLevel,
    aiNotes: String(parsed.aiNotes || 'تمت الفهرسة والتصنيف بواسطة وكيل الأرشيف والمعرفة.')
      .trim()
      .slice(0, 1800),
  };
}

export interface AuditKnowledgePayload {
  firmName: string;
  ownerName?: string;
  scope: ArchiveSupervisionScope;
  metrics: ArchiveSupervisionMetrics;
  archiveItemsDigest: Array<{
    id: string;
    archiveCode: string;
    title: string;
    category: LegalArchiveCategory;
    folderPath: string;
    status: string;
    tagsCount: number;
    hasLawRefs: boolean;
  }>;
  unarchivedClosedCasesDigest: Array<{
    id: string;
    caseNumber: string;
    title: string;
    caseType: string;
    court: string;
    clientName: string;
    status: string;
  }>;
  unarchivedApprovedDraftsDigest: Array<{
    id: string;
    title: string;
    docType: string;
    caseId?: string;
  }>;
  customLawsDigest: Array<{
    id: string;
    title: string;
    legislationType: string;
    year: number;
    verificationStatus: string;
  }>;
  consultationsDigest: Array<{
    id: string;
    title: string;
    category: string;
    status: string;
  }>;
  poasDigest: Array<{
    id: string;
    poaNumber: string;
    clientName: string;
    poaType: string;
    status: string;
  }>;
  precedentsSummary: string;
  ownerDirectives?: string;
  previousOwnerReviewNotes?: string;
  previousReportContent?: string;
}

export interface AuditKnowledgeResult {
  title: string;
  executiveSummary: string;
  fullReportContent: string;
  taxonomyRecommendations: ArchiveTaxonomyRule[];
  findings: string[];
  organizationActions: ArchiveOrganizationAction[];
  ownerRecommendation: string;
}

export async function auditAndOrganizeKnowledgeAndArchive(
  payload: AuditKnowledgePayload
): Promise<AuditKnowledgeResult> {
  const ai = getGeminiClient();

  const systemInstruction = `أنت "وكيل الأرشيف والمعرفة القانونية" في منصة المحامي الشاطر لإدارة مكاتب المحاماة في الجمهورية اليمنية.
تعمل حصرياً تحت إشراف وتوجيهات مالك المكتب (${payload.ownerName || 'الأستاذ مالك المكتب'}) لفحص الأرشيف وقسم المعرفة القانونية (التشريعات، السوابق القضائية، الاستشارات المرجعية، القضايا المغلقة، المحررات المعتمدة، والوكالات)، وترتيب هيكلته وتصنيفه وفهرسته، ورفع تقرير تنظيمي مفصل مع إجراءات تطبيقية دقيقة لاعتماد مالك المكتب.

قواعد العمل الإلزامية:
1. اعتمد حصرياً على السجلات والمعرفات الحقيقية المرفقة في البيانات. لا تخترع معرفات (targetId) غير موجودة في القوائم المرفقة.
2. صمم هيكل تصنيف قياسي للمكتب (taxonomyRecommendations) من 3 إلى 6 قواعد مجلدات واضحة تغطي الأرشيف والمعرفة القانونية، مع قاعدة تسمية موحدة (namingRule) ومجلد قياسي (folderPath).
3. أنشئ قائمة إجراءات تنظيمية قابلة للتنفيذ الفوري (organizationActions) تربط كل إجراء بسجل حقيقي من القوائم (مثل أرشفة قضية مغلقة/مؤرشفة لم تُضف للأرشيف بعد بـ actionKind="archive_case" و targetType="unarchived_case"، أو أرشفة محرر معتمد بـ actionKind="archive_draft" و targetType="approved_draft"، أو إعادة فهرسة/تصحيح مجلد لعنصر أرشيف قائم بـ actionKind="reindex_folder" و targetType="archive_item"، أو توثيق استشارة مرجعية بـ actionKind="knowledge_link" و targetType="consultation").
4. استخدم معرفات targetId المطابقة حرفياً للـ id الوارد في القوائم المرفقة، واقترح كود أرشفة غير مكرر (proposedArchiveCode) ومسار مجلد واضح (proposedFolderPath) ووسوماً مناسبة (proposedTags).
5. اكتب التقرير الرسمي الكامل (fullReportContent) بأسلوب إداري وقضائي رصين موجّه لمالك المكتب، ومنسق بعناوين واضحة وفقرات مرقمة دون رموز Markdown مشوهة (** أو ##) ليصلح مباشرة للاعتماد والتصدير إلى Word/PDF.
6. إذا وُجدت توجيهات من مالك المكتب أو ملاحظات مراجعة على مسودة سابقة، يجب تنفيذها بالكامل وأولوية قصوى.`;

  const snapshot = {
    firmName: payload.firmName,
    scope: payload.scope,
    metrics: payload.metrics,
    archiveItems: payload.archiveItemsDigest.slice(0, 25),
    unarchivedClosedCases: payload.unarchivedClosedCasesDigest.slice(0, 15),
    unarchivedApprovedDrafts: payload.unarchivedApprovedDraftsDigest.slice(0, 15),
    customLaws: payload.customLawsDigest.slice(0, 15),
    consultations: payload.consultationsDigest.slice(0, 15),
    poas: payload.poasDigest.slice(0, 12),
    precedentsSummary: payload.precedentsSummary.slice(0, 800),
  };

  let prompt = `بيانات الأرشيف وقسم المعرفة القانونية الفعلية لمكتب "${payload.firmName}" (نطاق الفحص: ${payload.scope}):\n${JSON.stringify(snapshot, null, 2)}`;

  if (payload.ownerDirectives?.trim()) {
    prompt += `\n\n[توجيهات مالك المكتب ومعايير الترتيب المعتمدة]:\n${payload.ownerDirectives.trim()}`;
  }
  if (payload.previousOwnerReviewNotes?.trim()) {
    prompt += `\n\n[ملاحظات التعديل المطلوبة من مالك المكتب على المسودة السابقة — نفّذها حرفياً]:\n${payload.previousOwnerReviewNotes.trim()}`;
  }
  if (payload.previousReportContent?.trim()) {
    prompt += `\n\n[مقتطف من تقرير التنظيم السابق للمراجعة والتحسين]:\n${payload.previousReportContent.trim().slice(0, 2500)}`;
  }

  prompt += '\n\nأصدر تقرير الفحص والترتيب والهيكل المقترح والإجراءات التنظيمية الآن بصيغة JSON المطلوبة.';

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction: systemInstruction,
    input: prompt,
    store: false,
    generation_config: {
      thinking_level: 'high',
    },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          executiveSummary: { type: 'string' },
          fullReportContent: { type: 'string' },
          taxonomyRecommendations: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                folderPath: { type: 'string' },
                category: {
                  type: 'string',
                  enum: [
                    'case_file',
                    'judgment',
                    'contract_poa',
                    'consultation',
                    'legislation_memo',
                    'evidence_doc',
                    'administrative',
                  ],
                },
                purpose: { type: 'string' },
                namingRule: { type: 'string' },
              },
              required: ['folderPath', 'category', 'purpose', 'namingRule'],
            },
          },
          findings: { type: 'array', items: { type: 'string' } },
          organizationActions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                actionId: { type: 'string' },
                targetType: {
                  type: 'string',
                  enum: [
                    'archive_item',
                    'unarchived_case',
                    'approved_draft',
                    'consultation',
                    'custom_law',
                  ],
                },
                targetId: { type: 'string' },
                targetTitle: { type: 'string' },
                actionKind: {
                  type: 'string',
                  enum: [
                    'reindex_folder',
                    'archive_case',
                    'archive_draft',
                    'tag_standardize',
                    'flag_duplicate',
                    'knowledge_link',
                  ],
                },
                proposedArchiveCode: { type: 'string' },
                proposedFolderPath: { type: 'string' },
                proposedCategory: {
                  type: 'string',
                  enum: [
                    'case_file',
                    'judgment',
                    'contract_poa',
                    'consultation',
                    'legislation_memo',
                    'evidence_doc',
                    'administrative',
                  ],
                },
                proposedTags: { type: 'array', items: { type: 'string' } },
                rationale: { type: 'string' },
                yemeniLawFocus: { type: 'string' },
              },
              required: [
                'actionId',
                'targetType',
                'targetId',
                'targetTitle',
                'actionKind',
                'proposedArchiveCode',
                'proposedFolderPath',
                'proposedCategory',
                'proposedTags',
                'rationale',
                'yemeniLawFocus',
              ],
            },
          },
          ownerRecommendation: { type: 'string' },
        },
        required: [
          'title',
          'executiveSummary',
          'fullReportContent',
          'taxonomyRecommendations',
          'findings',
          'organizationActions',
          'ownerRecommendation',
        ],
      },
    },
  });

  const rawText = (interaction.output_text ?? '{}').trim();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    throw new Error('تعذر تحليل تقرير وكيل الأرشيف والمعرفة بصيغة منظمة.');
  }

  const taxonomyRecommendations: ArchiveTaxonomyRule[] = Array.isArray(
    parsed.taxonomyRecommendations
  )
    ? parsed.taxonomyRecommendations
        .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
        .slice(0, 8)
        .map((r) => ({
          folderPath: String(r.folderPath || 'الأرشيف القانوني / عام').trim().slice(0, 200),
          category: VALID_CATEGORIES.has(String(r.category) as LegalArchiveCategory)
            ? (r.category as LegalArchiveCategory)
            : 'case_file',
          purpose: String(r.purpose || '').trim().slice(0, 350),
          namingRule: String(r.namingRule || '').trim().slice(0, 250),
        }))
        .filter((r) => r.folderPath.length >= 2)
    : [];

  const validTargetIdSets = {
    archive_item: new Set(payload.archiveItemsDigest.map((i) => i.id)),
    unarchived_case: new Set(payload.unarchivedClosedCasesDigest.map((c) => c.id)),
    approved_draft: new Set(payload.unarchivedApprovedDraftsDigest.map((d) => d.id)),
    consultation: new Set(payload.consultationsDigest.map((c) => c.id)),
    custom_law: new Set(payload.customLawsDigest.map((l) => l.id)),
  };

  const organizationActions: ArchiveOrganizationAction[] = Array.isArray(parsed.organizationActions)
    ? parsed.organizationActions
        .filter((a): a is Record<string, unknown> => Boolean(a && typeof a === 'object'))
        .slice(0, 18)
        .map((a, idx) => {
          const targetType = VALID_TARGET_TYPES.has(
            String(a.targetType) as ArchiveOrganizationAction['targetType']
          )
            ? (a.targetType as ArchiveOrganizationAction['targetType'])
            : 'archive_item';
          const targetId = String(a.targetId || '').trim().slice(0, 128);
          return {
            actionId: String(a.actionId || `act_${idx + 1}`).trim().slice(0, 64),
            targetType,
            targetId,
            targetTitle: String(a.targetTitle || 'سجل مرجعي').trim().slice(0, 220),
            actionKind: VALID_ACTION_KINDS.has(
              String(a.actionKind) as ArchiveOrganizationAction['actionKind']
            )
              ? (a.actionKind as ArchiveOrganizationAction['actionKind'])
              : 'reindex_folder',
            proposedArchiveCode: String(a.proposedArchiveCode || `ARCH-${idx + 1}`)
              .trim()
              .slice(0, 60),
            proposedFolderPath: String(a.proposedFolderPath || 'الأرشيف القانوني / منظم')
              .trim()
              .slice(0, 200),
            proposedCategory: VALID_CATEGORIES.has(
              String(a.proposedCategory) as LegalArchiveCategory
            )
              ? (a.proposedCategory as LegalArchiveCategory)
              : 'case_file',
            proposedTags: sanitizeStringList(a.proposedTags, 6, 70),
            rationale: String(a.rationale || '').trim().slice(0, 600),
            yemeniLawFocus: String(a.yemeniLawFocus || '').trim().slice(0, 250),
            applied: false,
          };
        })
        .filter(
          (a) => a.targetId.length > 0 && validTargetIdSets[a.targetType].has(a.targetId)
        )
    : [];

  return {
    title: String(parsed.title || `تقرير تنظيم الأرشيف والمعرفة — ${payload.firmName}`)
      .trim()
      .slice(0, 240),
    executiveSummary: String(parsed.executiveSummary || '').trim().slice(0, 3800),
    fullReportContent: String(parsed.fullReportContent || '').trim().slice(0, 58000),
    taxonomyRecommendations,
    findings: sanitizeStringList(parsed.findings, 15, 450),
    organizationActions,
    ownerRecommendation: String(parsed.ownerRecommendation || '').trim().slice(0, 3800),
  };
}
