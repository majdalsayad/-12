import { GoogleGenAI } from '@google/genai';
import type {
  DailyReportFocusArea,
  DailyReportMetricsSnapshot,
  DailyReportTone,
  DailyReportTraineeNote,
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

export interface DailyReportActivityPayload {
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

export interface GeneratedDailyReportResult {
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

const TONE_GUIDE_AR: Record<DailyReportTone, string> = {
  executive:
    'أسلوب تنفيذي رفيع ومكثف ومباشر يخاطب مالك المكتب بالأرقام والقرارات المطلوبة وأهم المخاطر دون حشو.',
  detailed:
    'أسلوب تفصيلي شامل يوثّق كل قضية وجلسة ومهمة ومحرر وتكليف متدرب ومؤشر تشغيلي بلغة مؤسسية قضائية متماسكة.',
  supervisory:
    'أسلوب إشرافي وتقييمي مركز على أداء المتدربين وجودة تقاريرهم والتزامهم بالمواعيد وقواعد العمل مع توصيات توجيهية دقيقة للمالك.',
};

const FOCUS_GUIDE_AR: Record<DailyReportFocusArea, string> = {
  all: 'تغطية متوازنة وشاملة لكل نشاط المكتب والمتدربين والمخاطر وخطة الغد.',
  cases_and_hearings: 'التركيز الأكبر على القضايا والجلسات اليومية والقادمة والإجراءات القضائية المطلوبة.',
  trainees: 'التركيز الأكبر على إنتاجية كل متدرب ومراجعة تقاريرهم والتزامهم بتعليمات المالك.',
  deadlines_and_risks: 'التركيز الأكبر على المواعيد الحرجة والمهام المتأخرة ومخاطر فوات المدد القانونية.',
  financials: 'إبراز جانب التحصيل والأتعاب وسندات القبض والمؤشرات المالية اليومية مع ربطها بالعمل القضائي.',
};

function sanitizeStringArray(value: unknown, maxItems = 12, maxLen = 450): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => String(item ?? '').trim().slice(0, maxLen))
    .filter((s) => s.length > 0)
    .slice(0, maxItems);
}

export async function generateSuperDailyReport(
  payload: DailyReportActivityPayload
): Promise<GeneratedDailyReportResult> {
  const ai = getGeminiClient();

  const systemInstruction = `أنت "الوكيل التنفيذي الخارق للتقرير اليومي" في منصة المحامي الشاطر لإدارة مكاتب المحاماة في الجمهورية اليمنية.
مهمتك صياغة التقرير اليومي الرسمي لعمل المكتب والمتدربين ليُرفع مباشرة تحت إشراف ومراجعة واعتماد مالك المكتب.

ضوابط العمل الصارمة:
1. اعتمد حصرياً على البيانات الحقيقية المرفقة أدناه، ولا تخترع أي رقم قضية أو اسم متدرب أو مبلغ مالي أو جلسة غير مذكورة في البيانات.
2. إذا خلا محور معين من أنشطة في هذا اليوم، اذكر ذلك بمهنية ووضوح (مثال: "لا توجد جلسات مجدولة في هذا التاريخ" أو "لا توجد سندات قبض مسجلة لهذا اليوم") ولا تختلق أحداثاً.
3. وجّه الخطاب باحترام ومهنية إلى مالك المكتب (${payload.ownerName || 'الأستاذ مالك المكتب'})، مع إبراز أي قرار أو اعتماد عاجل يتطلب تدخله المباشر.
4. يجب أن يتضمن التقرير الكامل (fullContent) هيكلاً مؤسسياً منسقاً بالعناوين والبنود الواضحة يشمل:
   - التمهيد والملخص التنفيذي السريع
   - أولاً: مؤشرات الأداء اليومية بالأرقام
   - ثانياً: حركة القضايا والجلسات (اليوم وخلال 48 ساعة)
   - ثالثاً: المذكرات والعرائض والمحررات القانونية
   - رابعاً: تقييم أداء المتدربين والتكليفات (فردياً وبشكل جماعي)
   - خامساً: المخاطر والمهام المتأخرة والمواعيد الحرجة
   ${payload.includeFinancials ? '- سادساً: الملخص المالي والتحصيل اليومي' : ''}
   - سابعاً: أولويات وخطة عمل الغد
   - ثامناً: خانة مراجعة واعتماد وتوجيهات مالك المكتب
5. الأسلوب المطلوب: ${TONE_GUIDE_AR[payload.tone]}
6. محور التركيز الرئيسي: ${FOCUS_GUIDE_AR[payload.focusArea]}
7. إذا وُجدت توجيهات من مالك المكتب أو ملاحظات مراجعة على نسخة سابقة، يجب الالتزام بها حرفياً ومعالجة كل نقطة طلبها المالك.
8. اكتب بلغة عربية فصحى إدارية وقضائية رصينة تليق بمكتب محاماة مرموق.
9. لا تُدرج أي وسوم Markdown خام مثل ** أو ## بشكل مشوّه؛ استخدم تنسيقاً عربياً نظيفاً بالعناوين الواضحة والترقيم والشرطات ليكون جاهزاً مباشرة للطباعة وتصدير Word/PDF والإرسال عبر واتساب.`;

  const dataSummary = {
    firmName: payload.firmName,
    firmCity: payload.firmCity || '',
    ownerName: payload.ownerName || 'مالك المكتب',
    reportDate: payload.reportDate,
    metrics: payload.metrics,
    activeCases: payload.activeCasesDigest.slice(0, 35),
    hearingsToday: payload.todayHearingsDigest.slice(0, 25),
    upcoming48hHearings: payload.upcoming48hHearingsDigest.slice(0, 25),
    appointmentsToday: payload.todayAppointmentsDigest.slice(0, 25),
    tasks: payload.tasksDigest.slice(0, 35),
    drafts: payload.draftsDigest.slice(0, 25),
    trainees: payload.traineeProfiles.slice(0, 25),
    traineeMessages: payload.traineeMessagesDigest.slice(0, 20),
    workRules: payload.workRulesDigest.slice(0, 12),
    auditLogs: payload.auditLogsDigest.slice(0, 25),
    aiAgentActivity: payload.agentActivityDigest.slice(0, 15),
    ...(payload.includeFinancials ? { financials: payload.financialDigest.slice(0, 20) } : {}),
  };

  let prompt = `البيانات التشغيلية الفعلية لمكتب "${payload.firmName}" بتاريخ ${payload.reportDate}:
${JSON.stringify(dataSummary, null, 2)}`;

  if (payload.ownerDirectives && payload.ownerDirectives.trim()) {
    prompt += `\n\n[توجيهات مالك المكتب الواجب مراعاتها في الصياغة]:\n${payload.ownerDirectives.trim()}`;
  }

  if (payload.previousOwnerReviewNotes && payload.previousOwnerReviewNotes.trim()) {
    prompt += `\n\n[ملاحظات التعديل المطلوبة من مالك المكتب على النسخة السابقة — نفذها بالكامل]:\n${payload.previousOwnerReviewNotes.trim()}`;
  }

  if (payload.previousReportContent && payload.previousReportContent.trim()) {
    prompt += `\n\n[مقتطف من النسخة السابقة للتقرير للمقارنة والتحسين]:\n${payload.previousReportContent.trim().slice(0, 3500)}`;
  }

  prompt += `\n\nصغ التقرير اليومي الرسمي الآن وفق المخطط JSON المطلوب، مع تقديم تقييم دقيق لكل متدرب وارد في مصفوفة trainees.`;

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
          title: {
            type: 'string',
            description: 'عنوان رسمي للتقرير اليومي يتضمن التاريخ واسم المكتب أو نوع التقرير.',
          },
          executiveSummary: {
            type: 'string',
            description: 'ملخص تنفيذي حاسم ومكثف (3 إلى 5 جمل) يختصر اليوم لمالك المكتب.',
          },
          fullContent: {
            type: 'string',
            description: 'نص التقرير اليومي الكامل والمنظم الجاهز للعرض والطباعة وتصدير Word/PDF.',
          },
          highlights: {
            type: 'array',
            items: { type: 'string' },
            description: 'أبرز الإنجازات والخطوات المتميزة لليوم.',
          },
          risksAndAlerts: {
            type: 'array',
            items: { type: 'string' },
            description: 'المخاطر الإجرائية أو المهام المتأخرة أو الجلسات العاجلة التي تتطلب متابعة المالك.',
          },
          tomorrowPriorities: {
            type: 'array',
            items: { type: 'string' },
            description: 'أولويات وخطة عمل الغد مرتبة من الأعلى أهمية إلى الأقل.',
          },
          traineeSummary: {
            type: 'string',
            description: 'تقييم إشرافي شامل وموضوعي لأداء فريق المتدربين والتزامهم بتعليمات المكتب.',
          },
          traineeEvaluations: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                traineeUid: { type: 'string' },
                assessment: {
                  type: 'string',
                  description: 'تقييم دقيق وموجز لأداء هذا المتدرب بناءً على الأرقام والتقارير.',
                },
                recommendation: {
                  type: 'string',
                  description: 'توجيه أو توصية عملية مقترحة لمالك المكتب تجاه هذا المتدرب.',
                },
              },
              required: ['traineeUid', 'assessment', 'recommendation'],
            },
          },
        },
        required: [
          'title',
          'executiveSummary',
          'fullContent',
          'highlights',
          'risksAndAlerts',
          'tomorrowPriorities',
          'traineeSummary',
        ],
      },
    },
  });

  const rawText = (interaction.output_text ?? '{}').trim();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    throw new Error('تعذر تحليل مخرجات وكيل التقرير اليومي بصيغة منظمة، يرجى المحاولة مجدداً.');
  }

  const aiEvalMap = new Map<string, { assessment: string; recommendation: string }>();
  if (Array.isArray(parsed.traineeEvaluations)) {
    for (const entry of parsed.traineeEvaluations) {
      if (entry && typeof entry === 'object') {
        const rec = entry as Record<string, unknown>;
        const uid = String(rec.traineeUid ?? '').trim();
        if (uid) {
          aiEvalMap.set(uid, {
            assessment: String(rec.assessment ?? '').trim().slice(0, 1000),
            recommendation: String(rec.recommendation ?? '').trim().slice(0, 600),
          });
        }
      }
    }
  }

  const traineeBreakdown: DailyReportTraineeNote[] = payload.traineeProfiles.map((tp) => {
    const aiNote = aiEvalMap.get(tp.uid);
    return {
      traineeUid: tp.uid,
      traineeName: tp.name,
      completedCount: tp.completedCount,
      inProgressCount: tp.inProgressCount,
      submittedCount: tp.submittedCount,
      revisionCount: tp.revisionCount,
      overdueCount: tp.overdueCount,
      casesFollowedCount: tp.casesFollowedCount,
      assessment:
        aiNote?.assessment ||
        `مهام معتمدة: ${tp.completedCount} | قيد التنفيذ: ${tp.inProgressCount} | بانتظار المراجعة: ${tp.submittedCount} | متأخرة: ${tp.overdueCount}.`,
      recommendation:
        aiNote?.recommendation ||
        (tp.overdueCount > 0
          ? 'يوصى بمراجعة أسباب التأخير وتحديد موعد تسليم عاجل.'
          : tp.submittedCount > 0
          ? 'يوصى بمراجعة الأعمال المسلمة وإبداء ملاحظات التوجيه.'
          : 'الاستمرار في المتابعة والإسناد التدريبي المنتظم.'),
    };
  });

  return {
    title:
      String(parsed.title ?? '').trim().slice(0, 240) ||
      `التقرير اليومي التنفيذي لعمل المكتب والمتدربين — ${payload.reportDate}`,
    executiveSummary: String(parsed.executiveSummary ?? '').trim().slice(0, 3800),
    fullContent: String(parsed.fullContent ?? '').trim().slice(0, 58000),
    highlights: sanitizeStringArray(parsed.highlights, 15, 450),
    risksAndAlerts: sanitizeStringArray(parsed.risksAndAlerts, 15, 450),
    tomorrowPriorities: sanitizeStringArray(parsed.tomorrowPriorities, 15, 450),
    traineeSummary: String(parsed.traineeSummary ?? '').trim().slice(0, 11000),
    traineeBreakdown,
    generatedByMode: 'gemini',
  };
}
