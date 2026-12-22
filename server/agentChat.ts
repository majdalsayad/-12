import { GoogleGenAI } from '@google/genai';
import { AGENT_CATALOG } from './agents.ts';
import {
  buildAgentTrainingInstructionBlock,
  type AgentTrainingPromptInput,
} from './agentTraining.ts';
import type {
  AgentChatIntent,
  AgentChatReply,
  AgentChatResponse,
  AgentId,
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

const VALID_AGENT_IDS = new Set<AgentId>(AGENT_CATALOG.map((a) => a.id));

const INTENT_GUIDANCE: Record<AgentChatIntent, string> = {
  general:
    'محادثة تشاورية ومباشرة مع المحامي لفهم المطلوب وتقديم إجابة قانونية وعملية دقيقة.',
  error_correction:
    'يركّز المحامي هنا على تصحيح خطأ قانوني أو إجرائي أو أسلوبي في أداء الوكيل/الوكلاء. اعترف بالخطأ بوضوح وموضوعية، وضّح سبب وقوعه، وقدّم الصياغة أو الإجراء المصحّح، واقترح قاعدة تدريب دائمة تمنع تكراره.',
  workflow_requirements:
    'يناقش المحامي لوازم العمل ومتطلبات المكتب. اشرح بوضوح ما البيانات والمستندات والضوابط التي يحتاجها كل وكيل ليُنتج أفضل نتيجة، واطرح أسئلة استيضاحية عملية إن لزم.',
  self_improvement:
    'جلسة تطوير ذاتي للأداء. قيّم أداء كل وكيل مشارك، وحدد نقاط التحسين القابلة للتنفيذ فوراً، واقترح قواعد تدريب دائمة ومحددة تُعتمد في ذاكرة المكتب لتطوير المخرجات المستقبلية.',
};

export interface AgentChatHistoryItem {
  role: 'user' | 'agents';
  text: string;
  agentReplies?: Array<{ agentId: AgentId; reply: string }>;
}

export interface RunAgentChatParams {
  firmName: string;
  mode: 'single' | 'selected' | 'all';
  targetAgentIds: AgentId[];
  intent: AgentChatIntent;
  message: string;
  history: AgentChatHistoryItem[];
  caseContext?: string;
  trainingInstructions: AgentTrainingPromptInput[];
  recentLogsDigest?: string[];
}

export async function runMultiAgentChat(
  params: RunAgentChatParams
): Promise<AgentChatResponse> {
  const ai = getGeminiClient();

  const resolvedTargets: AgentId[] =
    params.mode === 'all'
      ? AGENT_CATALOG.map((a) => a.id)
      : Array.from(
          new Set(params.targetAgentIds.filter((id) => VALID_AGENT_IDS.has(id)))
        );

  if (resolvedTargets.length === 0) {
    throw new Error('يرجى تحديد وكيل واحد على الأقل للمحادثة.');
  }

  const targetDescriptors = resolvedTargets
    .map((id) => AGENT_CATALOG.find((a) => a.id === id)!)
    .filter(Boolean);

  const rosterBlock = targetDescriptors
    .map(
      (a) =>
        `- معرف الوكيل: "${a.id}" | الاسم: ${a.nameAr.split('(')[0].trim()} | التخصص: ${a.specialty}`
    )
    .join('\n');

  const trainingContext = resolvedTargets
    .map((id) => {
      const block = buildAgentTrainingInstructionBlock(id, params.trainingInstructions);
      return block ? `[تدريبات نشطة لـ ${id}]:\n${block}` : '';
    })
    .filter(Boolean)
    .join('\n\n');

  const historyBlock = params.history
    .slice(-10)
    .map((item, idx) => {
      if (item.role === 'user') {
        return `(${idx + 1}) المحامي: ${item.text.slice(0, 1200)}`;
      }
      const repliesSummary = (item.agentReplies || [])
        .map((r) => `  • [${r.agentId}]: ${r.reply.slice(0, 600)}`)
        .join('\n');
      return `(${idx + 1}) ردود الوكلاء:\n${repliesSummary || item.text.slice(0, 800)}`;
    })
    .join('\n\n');

  const recentLogsBlock =
    params.recentLogsDigest && params.recentLogsDigest.length > 0
      ? `\n\n[مقتطف من آخر عمليات الوكلاء في المكتب للرجوع إليها عند تصحيح الأخطاء]:\n${params.recentLogsDigest
          .slice(0, 6)
          .join('\n')}`
      : '';

  const systemInstruction = `أنت منظومة المحادثة والتطوير الذاتي لمنصة "المحامي الشاطر" في مكتب "${params.firmName}".
هدف المحادثة الحالي (${params.intent}): ${INTENT_GUIDANCE[params.intent]}

الوكلاء المشاركون في هذا الرد (${resolvedTargets.length} وكيل):
${rosterBlock}

قواعد الرد الإلزامية:
1. أجب بلغة عربية فصحى واضحة ومهنية تليق بالمحاماة اليمنية.
2. أنتج رداً منفصلاً لكل وكيل في القائمة أعلاه داخل المصفوفة "replies" باستخدام نفس "agentId" بالضبط دون حذف أي وكيل ودون إضافة وكيل خارج القائمة.
3. اجعل رد كل وكيل نابعاً من تخصصه الفعلي ومباشراً ومختصراً وعملياً (خاصة عند مشاركة أكثر من وكيل — بدون حشو أو تكرار).
4. إذا كان السياق يتعلق بتصحيح خطأ أو أسلوب عمل أو تطوير ذاتي، استخرج في "suggestedTrainings" قواعد تدريب دائمة ومحددة وقابلة للاعتماد الفوري في ذاكرة المكتب (بحد أقصى 4 قواعد مركزة؛ إذا لم توجد حاجة أعد مصفوفة فارغة).
5. عند مشاركة أكثر من وكيل، اكتب في "synthesis" خلاصة تنفيذية موجزة باسم المنسق القانوني العام توحّد الآراء وترتب الأولويات.
6. اطرح في "clarifyingQuestions" أسئلة دقيقة (0 إلى 3 أسئلة) فقط إذا كان هناك نقص في بيانات العمل أو أسلوب المكتب يمنع الوكيل من تقديم أداء أفضل.
7. لا تخترع أرقام مواد قانونية غير متأكدة منها؛ عند الحاجة للاستناد لنص معين وجّه المحامي لتشغيل وكيل البحث التشريعي أو إرفاق النص.${
    trainingContext ? `\n\n${trainingContext}` : ''
  }`;

  const userPrompt = `${
    params.caseContext ? `[سياق القضية المرتبطة بالمحادثة]:\n${params.caseContext.slice(0, 3500)}\n\n` : ''
  }${historyBlock ? `[سجل المحادثة السابق]:\n${historyBlock}\n\n` : ''}${recentLogsBlock ? `${recentLogsBlock}\n\n` : ''}[رسالة المحامي الحالية]:
${params.message.trim().slice(0, 4000)}`;

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction: systemInstruction,
    input: userPrompt,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          replies: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                agentId: { type: 'string' },
                reply: { type: 'string' },
                identifiedIssue: { type: 'string' },
                improvementNote: { type: 'string' },
              },
              required: ['agentId', 'reply'],
            },
          },
          synthesis: { type: 'string' },
          clarifyingQuestions: {
            type: 'array',
            items: { type: 'string' },
          },
          suggestedTrainings: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                targetAgentId: { type: 'string' },
                title: { type: 'string' },
                promptInstruction: { type: 'string' },
                rationale: { type: 'string' },
              },
              required: ['targetAgentId', 'title', 'promptInstruction'],
            },
          },
        },
        required: ['replies', 'clarifyingQuestions', 'suggestedTrainings'],
      },
    },
  });

  const rawText = (interaction.output_text ?? '').trim();
  if (!rawText) {
    throw new Error('لم يُرجع نموذج الذكاء الاصطناعي أي رد. يرجى المحاولة مرة أخرى.');
  }

  let parsed: {
    replies?: Array<{
      agentId?: string;
      reply?: string;
      identifiedIssue?: string;
      improvementNote?: string;
    }>;
    synthesis?: string;
    clarifyingQuestions?: string[];
    suggestedTrainings?: Array<{
      targetAgentId?: string;
      title?: string;
      promptInstruction?: string;
      rationale?: string;
    }>;
  };

  try {
    parsed = JSON.parse(rawText) as typeof parsed;
  } catch {
    // Preserve raw text transparently inside the first selected agent reply
    parsed = {
      replies: [
        {
          agentId: resolvedTargets[0],
          reply: rawText,
        },
      ],
      clarifyingQuestions: [],
      suggestedTrainings: [],
    };
  }

  const replyMap = new Map<AgentId, AgentChatReply>();
  for (const r of parsed.replies || []) {
    const id = r.agentId as AgentId;
    if (!VALID_AGENT_IDS.has(id) || !resolvedTargets.includes(id)) continue;
    const desc = AGENT_CATALOG.find((a) => a.id === id)!;
    const replyText = String(r.reply || '').trim();
    if (!replyText) continue;
    replyMap.set(id, {
      agentId: id,
      agentNameAr: desc.nameAr.split('(')[0].trim(),
      reply: replyText,
      ...(r.identifiedIssue?.trim() ? { identifiedIssue: r.identifiedIssue.trim() } : {}),
      ...(r.improvementNote?.trim() ? { improvementNote: r.improvementNote.trim() } : {}),
    });
  }

  const orderedReplies = resolvedTargets
    .map((id) => replyMap.get(id))
    .filter((item): item is AgentChatReply => Boolean(item));

  if (orderedReplies.length === 0) {
    throw new Error('تعذر استخراج ردود صالحة للوكلاء المحددين. يرجى إعادة المحاولة.');
  }

  const suggestedTrainings = (parsed.suggestedTrainings || [])
    .slice(0, 4)
    .map((t) => {
      const rawTarget = String(t.targetAgentId || 'all').trim();
      const targetAgentId: AgentId | 'all' =
        rawTarget === 'all' || VALID_AGENT_IDS.has(rawTarget as AgentId)
          ? (rawTarget as AgentId | 'all')
          : resolvedTargets.length === 1
          ? resolvedTargets[0]
          : 'all';
      return {
        targetAgentId,
        title: String(t.title || '').trim().slice(0, 180),
        promptInstruction: String(t.promptInstruction || '').trim().slice(0, 4000),
        ...(t.rationale?.trim() ? { rationale: t.rationale.trim().slice(0, 500) } : {}),
      };
    })
    .filter((t) => t.title.length >= 3 && t.promptInstruction.length >= 8);

  const clarifyingQuestions = (parsed.clarifyingQuestions || [])
    .map((q) => String(q || '').trim())
    .filter(Boolean)
    .slice(0, 3);

  return {
    mode: params.mode,
    replies: orderedReplies,
    ...(resolvedTargets.length > 1 && parsed.synthesis?.trim()
      ? { synthesis: parsed.synthesis.trim() }
      : {}),
    clarifyingQuestions,
    suggestedTrainings,
    respondedAt: new Date().toISOString(),
  };
}
