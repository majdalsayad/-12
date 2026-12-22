import { GoogleGenAI } from '@google/genai';
import type {
  TraineeCompetencyScores,
  TraineeDevelopmentGoal,
  TraineeExamAnswer,
  TraineeExamDifficulty,
  TraineeExamQuestion,
  TraineeMetricsSnapshot,
  TraineeReadinessLevel,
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

function clampScore(val: unknown, fallback = 65): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(100, Math.round(num)));
}

function sanitizeStringList(val: unknown, maxItems = 8, maxLen = 450): string[] {
  if (!Array.isArray(val)) return [];
  return val
    .map((item) => String(item ?? '').trim().slice(0, maxLen))
    .filter(Boolean)
    .slice(0, maxItems);
}

export interface EvaluateTraineePayload {
  firmName: string;
  ownerName?: string;
  periodLabel: string;
  traineeUid: string;
  traineeName: string;
  roleLabel: string;
  metrics: TraineeMetricsSnapshot;
  recentWorkItemsDigest: string[];
  followedCasesDigest: string[];
  draftsDigest: string[];
  messagesDigest: string[];
  examsDigest: string[];
  workRulesDigest: string[];
  ownerDirectives?: string;
  previousOwnerReviewNotes?: string;
  previousReportContent?: string;
}

export interface EvaluateTraineeResult {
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

export async function evaluateTraineeAndBuildPlan(
  payload: EvaluateTraineePayload
): Promise<EvaluateTraineeResult> {
  const ai = getGeminiClient();

  const systemInstruction = `أنت "وكيل تقييم وتأهيل المتدربين" في منصة المحامي الشاطر لإدارة مكاتب المحاماة في الجمهورية اليمنية.
تعمل حصرياً تحت إشراف وتوجيهات مالك المكتب (${payload.ownerName || 'الأستاذ مالك المكتب'}) لتقييم أداء المتدربين القانونيين ومساعدي المحامين بدقة وموضوعية، واكتشاف ثغراتهم، وبناء خطة عملية لتطوير قدراتهم المهنية والقضائية، ورفع تقرير رسمي مفصل لمالك المكتب.

قواعد العمل الإلزامية:
1. اعتمد حصرياً على البيانات الحقيقية المرفقة (المهام والتكليفات، القضايا، المسودات، الاختبارات، قواعد العمل، الرسائل). لا تختلق أرقاماً أو وقائع غير موجودة. إذا كان هناك نقص في المهام أو الاختبارات، نبّه مالك المكتب لذلك بموضوعية واقترح اختبارات أو تدريبات عملية لسد الفراغ.
2. قسّم التقييم على المحاور الخمسة بدقة (0 إلى 100):
   - الصياغة القضائية (legalDrafting)
   - البحث والتأصيل التشريعي اليمني (statutoryResearch)
   - الانضباط والالتزام بالمواعيد وقواعد المكتب (proceduralDiscipline)
   - التكييف وتحليل الوقائع (caseAnalysis)
   - جودة تقارير المتابعة والتواصل المهني (reportingQuality)
   واحسب التقييم العام (overallScore) بموضوعية واتزان.
3. صمّم خطة تطوير قدرات عملية (developmentPlan) تحتوي 3 إلى 5 أهداف تطويرية متدرجة، لكل هدف عنوان تدريبي عملي مباشر (suggestedDrillTitle & suggestedDrillInstructions) يمكن لمالك المكتب تحويله فوراً إلى تكليف رسمي للمتدرب، مع ربطه بالتشريعات اليمنية ذات الصلة (مثل قانون المرافعات رقم 40 لسنة 2002، القانون المدني، قانون الإثبات، قانون العمل).
4. صغ التقرير الرسمي الكامل (fullReportContent) بأسلوب إداري وقضائي رصين يخاطب مالك المكتب، ومنسق بالعناوين الواضحة والبنود المرقمة دون رموز Markdown مشوهة (** أو ##) ليصلح مباشرة للطباعة وتصدير Word/PDF.
5. إذا وُجدت توجيهات أو ملاحظات مراجعة من مالك المكتب، يجب الالتزام بها حرفياً ومعالجتها بالكامل في التقرير والخطة.`;

  const snapshot = {
    firmName: payload.firmName,
    periodLabel: payload.periodLabel,
    traineeName: payload.traineeName,
    roleLabel: payload.roleLabel,
    metrics: payload.metrics,
    workItems: payload.recentWorkItemsDigest.slice(0, 20),
    followedCases: payload.followedCasesDigest.slice(0, 15),
    drafts: payload.draftsDigest.slice(0, 15),
    exams: payload.examsDigest.slice(0, 10),
    messages: payload.messagesDigest.slice(0, 15),
    workRules: payload.workRulesDigest.slice(0, 10),
  };

  let prompt = `بيانات الأداء الفعلية للمتدرب "${payload.traineeName}" (${payload.roleLabel}) في مكتب "${payload.firmName}" عن الفترة (${payload.periodLabel}):\n${JSON.stringify(snapshot, null, 2)}`;

  if (payload.ownerDirectives?.trim()) {
    prompt += `\n\n[توجيهات مالك المكتب ومعايير الإشراف المعتمدة]:\n${payload.ownerDirectives.trim()}`;
  }
  if (payload.previousOwnerReviewNotes?.trim()) {
    prompt += `\n\n[ملاحظات التعديل المطلوبة من مالك المكتب على المسودة السابقة — نفّذها بالكامل]:\n${payload.previousOwnerReviewNotes.trim()}`;
  }
  if (payload.previousReportContent?.trim()) {
    prompt += `\n\n[مقتطف من التقرير السابق للمراجعة والتحسين]:\n${payload.previousReportContent.trim().slice(0, 3000)}`;
  }

  prompt += `\n\nأصدر التقييم الشامل وخطة تطوير القدرات والتقرير المرفوع لمالك المكتب الآن وفق المخطط JSON المحدد.`;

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
          competencyScores: {
            type: 'object',
            properties: {
              legalDrafting: { type: 'integer' },
              statutoryResearch: { type: 'integer' },
              proceduralDiscipline: { type: 'integer' },
              caseAnalysis: { type: 'integer' },
              reportingQuality: { type: 'integer' },
              overallScore: { type: 'integer' },
            },
            required: [
              'legalDrafting',
              'statutoryResearch',
              'proceduralDiscipline',
              'caseAnalysis',
              'reportingQuality',
              'overallScore',
            ],
          },
          strengths: { type: 'array', items: { type: 'string' } },
          weaknesses: { type: 'array', items: { type: 'string' } },
          developmentPlan: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                area: { type: 'string' },
                priority: { type: 'string', enum: ['high', 'medium', 'low'] },
                actionPlan: { type: 'string' },
                suggestedDrillTitle: { type: 'string' },
                suggestedDrillInstructions: { type: 'string' },
                yemeniLawFocus: { type: 'string' },
                targetDays: { type: 'integer' },
              },
              required: [
                'area',
                'priority',
                'actionPlan',
                'suggestedDrillTitle',
                'suggestedDrillInstructions',
                'yemeniLawFocus',
                'targetDays',
              ],
            },
          },
          ownerRecommendation: { type: 'string' },
          readinessLevel: {
            type: 'string',
            enum: ['ready_for_cases', 'progressing', 'needs_close_supervision'],
          },
        },
        required: [
          'title',
          'executiveSummary',
          'fullReportContent',
          'competencyScores',
          'strengths',
          'weaknesses',
          'developmentPlan',
          'ownerRecommendation',
          'readinessLevel',
        ],
      },
    },
  });

  const rawText = (interaction.output_text ?? '{}').trim();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    throw new Error('تعذر تحليل مخرجات وكيل تقييم المتدربين بصيغة منظمة.');
  }

  const rawScores = (parsed.competencyScores ?? {}) as Record<string, unknown>;
  const legalDrafting = clampScore(rawScores.legalDrafting);
  const statutoryResearch = clampScore(rawScores.statutoryResearch);
  const proceduralDiscipline = clampScore(rawScores.proceduralDiscipline);
  const caseAnalysis = clampScore(rawScores.caseAnalysis);
  const reportingQuality = clampScore(rawScores.reportingQuality);
  const computedAvg = Math.round(
    (legalDrafting + statutoryResearch + proceduralDiscipline + caseAnalysis + reportingQuality) / 5
  );
  const overallScore = clampScore(rawScores.overallScore, computedAvg);

  const validPriorities = new Set(['high', 'medium', 'low']);
  const developmentPlan: TraineeDevelopmentGoal[] = Array.isArray(parsed.developmentPlan)
    ? parsed.developmentPlan
        .filter((g): g is Record<string, unknown> => Boolean(g && typeof g === 'object'))
        .slice(0, 6)
        .map((g) => ({
          area: String(g.area ?? 'تطوير المهارات القضائية').trim().slice(0, 150),
          priority: validPriorities.has(String(g.priority))
            ? (g.priority as 'high' | 'medium' | 'low')
            : 'medium',
          actionPlan: String(g.actionPlan ?? '').trim().slice(0, 1200),
          suggestedDrillTitle: String(g.suggestedDrillTitle ?? 'تمرين عملي موجه').trim().slice(0, 200),
          suggestedDrillInstructions: String(g.suggestedDrillInstructions ?? '')
            .trim()
            .slice(0, 2500),
          yemeniLawFocus: String(g.yemeniLawFocus ?? 'قانون المرافعات والتنفيذ المدني اليمني')
            .trim()
            .slice(0, 250),
          targetDays: Math.max(1, Math.min(90, Math.round(Number(g.targetDays) || 7))),
        }))
        .filter((g) => g.actionPlan.length > 0)
    : [];

  const validReadiness = new Set<TraineeReadinessLevel>([
    'ready_for_cases',
    'progressing',
    'needs_close_supervision',
  ]);
  const readinessLevel: TraineeReadinessLevel = validReadiness.has(
    parsed.readinessLevel as TraineeReadinessLevel
  )
    ? (parsed.readinessLevel as TraineeReadinessLevel)
    : overallScore >= 80
    ? 'ready_for_cases'
    : overallScore >= 55
    ? 'progressing'
    : 'needs_close_supervision';

  return {
    title:
      String(parsed.title ?? '').trim().slice(0, 240) ||
      `تقرير تقييم وتأهيل المتدرب ${payload.traineeName} — ${payload.periodLabel}`,
    executiveSummary: String(parsed.executiveSummary ?? '').trim().slice(0, 3800),
    fullReportContent: String(parsed.fullReportContent ?? '').trim().slice(0, 58000),
    competencyScores: {
      legalDrafting,
      statutoryResearch,
      proceduralDiscipline,
      caseAnalysis,
      reportingQuality,
      overallScore,
    },
    strengths: sanitizeStringList(parsed.strengths, 10, 450),
    weaknesses: sanitizeStringList(parsed.weaknesses, 10, 450),
    developmentPlan,
    ownerRecommendation: String(parsed.ownerRecommendation ?? '').trim().slice(0, 3500),
    readinessLevel,
  };
}

export interface GenerateTraineeExamPayload {
  firmName: string;
  ownerName?: string;
  traineeName: string;
  topic: string;
  difficulty: TraineeExamDifficulty;
  mcqCount: number;
  scenarioCount: number;
  ownerDirectives?: string;
  traineeWeaknessesContext?: string[];
  workRulesDigest?: string[];
}

export interface GeneratedTraineeExamResult {
  title: string;
  instructions: string;
  questions: TraineeExamQuestion[];
  maxTotalScore: number;
}

export async function generateTraineeExam(
  payload: GenerateTraineeExamPayload
): Promise<GeneratedTraineeExamResult> {
  const ai = getGeminiClient();
  const mcqCount = Math.max(0, Math.min(8, Math.round(payload.mcqCount)));
  const scenarioCount = Math.max(0, Math.min(4, Math.round(payload.scenarioCount)));

  const difficultyLabel =
    payload.difficulty === 'foundational'
      ? 'تأسيسي (للمتدربين الجدد)'
      : payload.difficulty === 'advanced'
      ? 'متقدم (صياغة دفوع وطعون عالية الدقة)'
      : 'متوسط (تطبيقات عملية في القضايا والمرافعات)';

  const systemInstruction = `أنت "وكيل اختبارات وتأهيل المتدربين" في منصة المحامي الشاطر تحت إشراف مالك المكتب (${payload.ownerName || 'مالك المكتب'}).
مهمتك تصميم اختبار قانوني وعملي دقيق باللغة العربية الفصحى ومرتكز على التشريعات اليمنية النافذة (قانون المرافعات والتنفيذ المدني 40 لسنة 2002، القانون المدني 14 لسنة 2002، قانون الإثبات 21 لسنة 1992، قانون التجارة 32 لسنة 1991، قانون العمل، وقانون المحاماة) وقواعد عمل المكتب.
- أنشئ بالضبط ${mcqCount} سؤال اختيار من متعدد (type: "mcq") بأربعة خيارات واضحة (options من 4 عناصر)، وتحديد فهرس الإجابة الصحيحة (correctOptionIndex من 0 إلى 3).
- وأنشئ بالضبط ${scenarioCount} سؤال حالة عملية / صياغة فقرة أو دفع قانوني (type: "scenario").
- أرفق لكل سؤال الإجابة النموذجية (modelAnswer) والسند التشريعي اليمني (yemeniLawBasis) والدرجة القصوى (maxPoints).`;

  const prompt = [
    `المكتب: ${payload.firmName}`,
    `المتدرب المستهدف: ${payload.traineeName}`,
    `محور الاختبار: ${payload.topic}`,
    `المستوى: ${difficultyLabel}`,
    `عدد أسئلة الاختيار من متعدد: ${mcqCount} | عدد الحالات العملية والصياغة: ${scenarioCount}`,
    payload.traineeWeaknessesContext && payload.traineeWeaknessesContext.length > 0
      ? `نقاط ضعف سابقة يُستحب قياس تحسن المتدرب فيها:\n${payload.traineeWeaknessesContext.join('\n')}`
      : '',
    payload.workRulesDigest && payload.workRulesDigest.length > 0
      ? `قواعد وضوابط العمل بالمكتب:\n${payload.workRulesDigest.join('\n')}`
      : '',
    payload.ownerDirectives?.trim()
      ? `[توجيهات مالك المكتب الخاصة بالاختبار]:\n${payload.ownerDirectives.trim()}`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');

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
          instructions: { type: 'string' },
          questions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                type: { type: 'string', enum: ['mcq', 'scenario'] },
                prompt: { type: 'string' },
                options: { type: 'array', items: { type: 'string' } },
                correctOptionIndex: { type: 'integer' },
                modelAnswer: { type: 'string' },
                yemeniLawBasis: { type: 'string' },
                maxPoints: { type: 'integer' },
              },
              required: ['id', 'type', 'prompt', 'modelAnswer', 'yemeniLawBasis', 'maxPoints'],
            },
          },
        },
        required: ['title', 'instructions', 'questions'],
      },
    },
  });

  const rawText = (interaction.output_text ?? '{}').trim();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    throw new Error('تعذر توليد أسئلة الاختبار بصيغة منظمة، يرجى إعادة المحاولة.');
  }

  const rawQuestions = Array.isArray(parsed.questions) ? parsed.questions : [];
  const questions: TraineeExamQuestion[] = rawQuestions
    .filter((q): q is Record<string, unknown> => Boolean(q && typeof q === 'object'))
    .slice(0, 12)
    .map((q, idx) => {
      const qType: 'mcq' | 'scenario' = q.type === 'mcq' ? 'mcq' : 'scenario';
      const options =
        qType === 'mcq' && Array.isArray(q.options)
          ? q.options.map((o) => String(o ?? '').trim().slice(0, 300)).filter(Boolean).slice(0, 4)
          : undefined;
      const correctOptionIndex =
        qType === 'mcq' && options && options.length > 0
          ? Math.max(0, Math.min(options.length - 1, Math.round(Number(q.correctOptionIndex) || 0)))
          : undefined;

      return {
        id: String(q.id ?? `q_${idx + 1}`).trim().slice(0, 40) || `q_${idx + 1}`,
        type: qType,
        prompt: String(q.prompt ?? '').trim().slice(0, 2000),
        ...(options && options.length > 0 ? { options } : {}),
        ...(correctOptionIndex !== undefined ? { correctOptionIndex } : {}),
        modelAnswer: String(q.modelAnswer ?? '').trim().slice(0, 2500),
        yemeniLawBasis: String(q.yemeniLawBasis ?? 'التشريعات اليمنية النافذة').trim().slice(0, 400),
        maxPoints: Math.max(1, Math.min(50, Math.round(Number(q.maxPoints) || (qType === 'mcq' ? 10 : 20)))),
      };
    })
    .filter((q) => q.prompt.length >= 5);

  if (questions.length === 0) {
    throw new Error('لم يولّد الوكيل أسئلة اختبار صالحة، يرجى المحاولة مرة أخرى.');
  }

  const maxTotalScore = questions.reduce((sum, q) => sum + q.maxPoints, 0);

  return {
    title:
      String(parsed.title ?? '').trim().slice(0, 240) ||
      `اختبار تقييمي في ${payload.topic}`,
    instructions:
      String(parsed.instructions ?? '').trim().slice(0, 3500) ||
      'أجب عن جميع الأسئلة بدقة قانونية مع الاستشهاد بالمواد النظامية اليمنية كلما لزم.',
    questions,
    maxTotalScore,
  };
}

export interface GradeTraineeExamPayload {
  firmName: string;
  traineeName: string;
  examTitle: string;
  topic: string;
  questions: TraineeExamQuestion[];
  answers: TraineeExamAnswer[];
  ownerDirectives?: string;
}

export interface GradedTraineeExamResult {
  gradedAnswers: TraineeExamAnswer[];
  totalScore: number;
  maxTotalScore: number;
  aiOverallFeedback: string;
}

export async function gradeTraineeExam(
  payload: GradeTraineeExamPayload
): Promise<GradedTraineeExamResult> {
  const ai = getGeminiClient();
  const maxTotalScore = payload.questions.reduce((sum, q) => sum + q.maxPoints, 0);
  const answerByQId = new Map(payload.answers.map((a) => [a.questionId, a]));

  // Auto-grade MCQs deterministically and pass written/scenario answers + summary to Gemini for rich evaluation
  const examReviewItems = payload.questions.map((q) => {
    const ans = answerByQId.get(q.id);
    if (q.type === 'mcq') {
      const selected = ans?.selectedOptionIndex;
      const isCorrect =
        typeof selected === 'number' &&
        typeof q.correctOptionIndex === 'number' &&
        selected === q.correctOptionIndex;
      return {
        id: q.id,
        type: q.type,
        prompt: q.prompt,
        maxPoints: q.maxPoints,
        options: q.options || [],
        correctOptionIndex: q.correctOptionIndex,
        traineeSelectedOptionIndex: selected,
        deterministicAwardedPoints: isCorrect ? q.maxPoints : 0,
        modelAnswer: q.modelAnswer,
        yemeniLawBasis: q.yemeniLawBasis,
      };
    }
    return {
      id: q.id,
      type: q.type,
      prompt: q.prompt,
      maxPoints: q.maxPoints,
      traineeWrittenAnswer: ans?.writtenAnswer || '(لم يُجب المتدرب)',
      modelAnswer: q.modelAnswer,
      yemeniLawBasis: q.yemeniLawBasis,
    };
  });

  const systemInstruction = `أنت "وكيل تصحيح اختبارات المتدربين" في منصة المحامي الشاطر تحت إشراف مالك المكتب.
مهمتك تصحيح إجابات المتدرب بدقة وعدالة وفق القانون اليمني وتوجيهات مالك المكتب:
- بالنسبة لأسئلة الاختيار من متعدد (mcq)، التزم بالدرجة المحتسبة آلياً (deterministicAwardedPoints)، وقدّم تعليقاً قانونياً مقتضباً يوضّح وجه الصواب أو الخطأ.
- بالنسبة لأسئلة الحالات العملية والصياغة (scenario)، قيّم الإجابة من 0 إلى maxPoints بناءً على صحة التكييف القانوني، الاستناد للمواد اليمنية، وجودة الصياغة القضائية، واشرح مواطن القصور والتحسين لكل سؤال.
- قدّم خلاصة تقييمية شاملة (aiOverallFeedback) موجهة لمالك المكتب والمتدرب بعد الاعتماد.`;

  const prompt = `بيانات الاختبار "${payload.examTitle}" (المحور: ${payload.topic}) للمتدرب "${payload.traineeName}" في مكتب "${payload.firmName}":
${JSON.stringify(examReviewItems, null, 2)}
${payload.ownerDirectives?.trim() ? `\n[توجيهات مالك المكتب في التقييم]:\n${payload.ownerDirectives.trim()}` : ''}`;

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
          evaluations: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                questionId: { type: 'string' },
                awardedPoints: { type: 'number' },
                aiFeedback: { type: 'string' },
              },
              required: ['questionId', 'awardedPoints', 'aiFeedback'],
            },
          },
          aiOverallFeedback: { type: 'string' },
        },
        required: ['evaluations', 'aiOverallFeedback'],
      },
    },
  });

  const rawText = (interaction.output_text ?? '{}').trim();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    throw new Error('تعذر تحليل نتائج تصحيح الاختبار من الوكيل، يرجى إعادة المحاولة.');
  }

  const evalMap = new Map<string, { awardedPoints: number; aiFeedback: string }>();
  if (Array.isArray(parsed.evaluations)) {
    for (const ev of parsed.evaluations) {
      if (ev && typeof ev === 'object') {
        const rec = ev as Record<string, unknown>;
        const qid = String(rec.questionId ?? '').trim();
        if (qid) {
          evalMap.set(qid, {
            awardedPoints: Number(rec.awardedPoints) || 0,
            aiFeedback: String(rec.aiFeedback ?? '').trim().slice(0, 1500),
          });
        }
      }
    }
  }

  let totalScore = 0;
  const gradedAnswers: TraineeExamAnswer[] = payload.questions.map((q) => {
    const existing = answerByQId.get(q.id);
    const aiEval = evalMap.get(q.id);

    let awarded = 0;
    if (q.type === 'mcq') {
      const isCorrect =
        typeof existing?.selectedOptionIndex === 'number' &&
        typeof q.correctOptionIndex === 'number' &&
        existing.selectedOptionIndex === q.correctOptionIndex;
      awarded = isCorrect ? q.maxPoints : 0;
    } else {
      const rawPts = aiEval?.awardedPoints ?? 0;
      awarded = Math.max(0, Math.min(q.maxPoints, Math.round(rawPts * 10) / 10));
    }
    totalScore += awarded;

    return {
      questionId: q.id,
      ...(typeof existing?.selectedOptionIndex === 'number'
        ? { selectedOptionIndex: existing.selectedOptionIndex }
        : {}),
      ...(existing?.writtenAnswer !== undefined ? { writtenAnswer: existing.writtenAnswer } : {}),
      awardedPoints: awarded,
      aiFeedback:
        aiEval?.aiFeedback ||
        (q.type === 'mcq'
          ? awarded === q.maxPoints
            ? 'إجابة صحيحة وموفقة.'
            : `إجابة غير صحيحة. المرجع: ${q.yemeniLawBasis}`
          : 'تم تقييم الإجابة وفق المعايير القانونية.'),
    };
  });

  return {
    gradedAnswers,
    totalScore: Math.round(totalScore * 10) / 10,
    maxTotalScore,
    aiOverallFeedback:
      String(parsed.aiOverallFeedback ?? '').trim().slice(0, 7500) ||
      `حصل المتدرب على ${totalScore} من أصل ${maxTotalScore}.`,
  };
}
