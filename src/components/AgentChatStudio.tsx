import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  Copy,
  FilePenLine,
  FolderOpen,
  GraduationCap,
  HelpCircle,
  History,
  Loader2,
  MessageSquarePlus,
  MessagesSquare,
  RotateCcw,
  Send,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { auth } from '../lib/firebase.ts';
import {
  AGENT_GROUPS,
  AGENT_ICONS,
  ALL_AGENT_IDS,
  CLIENT_AGENT_CATALOG,
  getAgentShortName,
} from '../lib/agentMeta.ts';
import { listAgentLogs, saveAgentTraining } from '../services/firmService.ts';
import {
  postApiJson,
  SparkStaticBackendUnavailableError,
} from '../services/sparkPlatformClient.ts';
import {
  AGENT_CHAT_INTENT_LABELS_AR,
  type AgentChatIntent,
  type AgentChatMessage,
  type AgentChatReply,
  type AgentChatResponse,
  type AgentChatSession,
  type AgentChatSuggestedTraining,
  type AgentId,
  type AgentLog,
  type AgentTrainingEntry,
  type Firm,
  type FirmMember,
  type LegalCase,
} from '../types/legal.ts';
import type { DraftingEditorSeed } from './DraftingStudioHub.tsx';

type ChatMode = 'single' | 'selected' | 'all';

interface AgentChatStudioProps {
  firm: Firm;
  currentMember: FirmMember;
  userEmail: string;
  cases: LegalCase[];
  agentTrainings: AgentTrainingEntry[];
  onRefreshTrainings: () => Promise<void>;
  onSendOutputToEditor: (seed: DraftingEditorSeed) => void;
  initialAgentId?: AgentId;
  focusNonce?: number;
}

interface StarterPrompt {
  intent: AgentChatIntent;
  title: string;
  hint: string;
  mode: ChatMode;
  prompt: string;
}

const STARTER_PROMPTS: StarterPrompt[] = [
  {
    intent: 'error_correction',
    title: 'تصحيح خطأ قانوني أو إجرائي',
    hint: 'وجّه الوكيل لتعديل صياغة أو خطأ في مخرج سابق',
    mode: 'single',
    prompt:
      'لاحظت في مخرج سابق نقصاً في التدرج الإجرائي للدفوع الشكلية قبل الموضوعية وفق قانون المرافعات اليمني. اشرح سبب الخطأ وكيف ستتلافاه في جميع القضايا القادمة واقترح قاعدة تدريب دائمة.',
  },
  {
    intent: 'workflow_requirements',
    title: 'فهم لوازم العمل ومتطلبات الوكلاء',
    hint: 'تحديد البيانات والمستندات التي يحتاجها كل وكيل',
    mode: 'selected',
    prompt:
      'ما البيانات والمستندات والضوابط التي يحتاجها كل وكيل منكم من فريق المكتب والمتدربين لإنتاج أدق نتيجة ممكنة دون افتراضات ناقصة؟',
  },
  {
    intent: 'self_improvement',
    title: 'مراجعة شاملة وتطوير ذاتي للأداء',
    hint: 'اجتماع الوكلاء العشرة لاقتراح قواعد تحسين دائمة',
    mode: 'all',
    prompt:
      'أجروا تقييماً ذاتياً مختصراً لأدائكم الجماعي داخل مكتبنا، وحددوا أهم الثغرات المحتملة ونقاط التكامل بينكم، واقترحوا قواعد تدريب دائمة قابلة للاعتماد فوراً.',
  },
  {
    intent: 'general',
    title: 'استشارة جماعية حول مسار قضية',
    hint: 'نقاش عملي وتنسيق مهام بين الوكلاء المختصين',
    mode: 'selected',
    prompt:
      'نرغب في تنسيق منهجية عمل موحدة لمراجعة ملفات القضايا المستعجلة قبل الجلسات بـ 48 ساعة. ما التوزيع الأمثل للمهام بينكم؟',
  },
];

const INTENT_PLACEHOLDERS: Record<AgentChatIntent, string> = {
  general: 'اكتب سؤالك أو توجيهك القانوني للوكيل أو المجموعة المحددة...',
  error_correction: 'صف الخطأ الذي لاحظته في المخرج السابق وما الصواب المعتمد في مكتبك...',
  workflow_requirements: 'اسأل عن البيانات أو المستندات أو المعايير المطلوبة لتجويد العمل...',
  self_improvement: 'اطلب مراجعة الأداء أو اقترح أسلوب عمل تريد تحويله إلى قاعدة تدريب دائمة...',
};

function makeLocalId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function getStorageKey(firmId: string): string {
  return `yla_agent_chat_sessions_${firmId}`;
}

function loadSessionsFromStorage(firmId: string): AgentChatSession[] {
  try {
    const raw = localStorage.getItem(getStorageKey(firmId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((s): s is AgentChatSession => Boolean(s && typeof s === 'object' && 'id' in s && 'messages' in s))
      .slice(0, 25);
  } catch {
    return [];
  }
}

function persistSessionsToStorage(firmId: string, sessions: AgentChatSession[]): void {
  try {
    localStorage.setItem(getStorageKey(firmId), JSON.stringify(sessions.slice(0, 25)));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function buildNewSession(initialAgentId: AgentId = 'orchestrator'): AgentChatSession {
  return {
    id: makeLocalId('chat'),
    title: 'محادثة جديدة مع الوكلاء',
    mode: 'single',
    selectedAgentIds: [initialAgentId],
    messages: [],
    updatedAt: new Date().toISOString(),
  };
}

function formatTimeShort(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('ar-YE', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function matchAgentIdByLogName(agentName: string): AgentId | null {
  const lower = agentName.toLowerCase();
  const byExact = CLIENT_AGENT_CATALOG.find(
    (a) => a.nameAr === agentName || a.id === agentName || a.nameEn.toLowerCase() === lower
  );
  if (byExact) return byExact.id;
  const byPartial = CLIENT_AGENT_CATALOG.find(
    (a) => agentName.includes(a.nameAr.split(' ').slice(-2).join(' ')) || lower.includes(a.id)
  );
  return byPartial?.id || null;
}

export const AgentChatStudio: React.FC<AgentChatStudioProps> = ({
  firm,
  currentMember,
  userEmail,
  cases,
  agentTrainings,
  onRefreshTrainings,
  onSendOutputToEditor,
  initialAgentId,
  focusNonce,
}) => {
  const [sessions, setSessions] = useState<AgentChatSession[]>(() => {
    const stored = loadSessionsFromStorage(firm.id);
    if (stored.length > 0) return stored;
    return [buildNewSession(initialAgentId || 'orchestrator')];
  });
  const [activeSessionId, setActiveSessionId] = useState<string>(() => {
    const stored = loadSessionsFromStorage(firm.id);
    return stored[0]?.id || '';
  });

  const [intent, setIntent] = useState<AgentChatIntent>('general');
  const [composerText, setComposerText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [chatError, setChatError] = useState<{
    message: string;
    isStaticUnavailable?: boolean;
    retryPayload?: {
      text: string;
      intent: AgentChatIntent;
      mode: ChatMode;
      targetAgentIds: AgentId[];
      caseId?: string;
    };
  } | null>(null);

  const [recentLogs, setRecentLogs] = useState<AgentLog[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [showLogsDrawer, setShowLogsDrawer] = useState(false);
  const [showSessionsDrawer, setShowSessionsDrawer] = useState(false);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [savingTrainingId, setSavingTrainingId] = useState<string | null>(null);
  const [trainingFeedback, setTrainingFeedback] = useState<{
    id: string;
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Editable drafts for suggested trainings keyed by suggestion.id
  const [suggestionDrafts, setSuggestionDrafts] = useState<
    Record<string, { targetAgentId: AgentId | 'all'; title: string; promptInstruction: string }>
  >({});

  // Manual quick-training composer converted from a specific agent reply
  const [manualTrainingDraft, setManualTrainingDraft] = useState<{
    sourceKey: string;
    targetAgentId: AgentId | 'all';
    title: string;
    promptInstruction: string;
    extractedKnowledge: string;
  } | null>(null);
  const [savingManualTraining, setSavingManualTraining] = useState(false);

  const streamEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Reload sessions if firm changes
  useEffect(() => {
    const stored = loadSessionsFromStorage(firm.id);
    if (stored.length > 0) {
      setSessions(stored);
      setActiveSessionId(stored[0].id);
    } else {
      const fresh = buildNewSession(initialAgentId || 'orchestrator');
      setSessions([fresh]);
      setActiveSessionId(fresh.id);
    }
    setChatError(null);
  }, [firm.id]);

  // Honor explicit "open chat with agent" requests from MultiAgentStudio
  useEffect(() => {
    if (!focusNonce || !initialAgentId) return;
    setSessions((prev) => {
      const current = prev.find((s) => s.id === activeSessionId) || prev[0];
      if (current && current.messages.length === 0) {
        return prev.map((s) =>
          s.id === current.id
            ? { ...s, mode: 'single', selectedAgentIds: [initialAgentId], updatedAt: new Date().toISOString() }
            : s
        );
      }
      const fresh = buildNewSession(initialAgentId);
      setActiveSessionId(fresh.id);
      return [fresh, ...prev].slice(0, 25);
    });
    setChatError(null);
    textareaRef.current?.focus();
  }, [focusNonce, initialAgentId]);

  // Keep activeSessionId valid
  const activeSession = useMemo(() => {
    return sessions.find((s) => s.id === activeSessionId) || sessions[0] || null;
  }, [sessions, activeSessionId]);

  useEffect(() => {
    if (!activeSession && sessions.length > 0) {
      setActiveSessionId(sessions[0].id);
    }
  }, [activeSession, sessions]);

  // Persist sessions on change
  useEffect(() => {
    persistSessionsToStorage(firm.id, sessions);
  }, [firm.id, sessions]);

  // Scroll to bottom when new message arrives
  useEffect(() => {
    streamEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [activeSession?.messages.length, isSending]);

  // Load recent agent logs for error-correction review
  const refreshLogs = async () => {
    setLogsLoading(true);
    try {
      const data = await listAgentLogs(firm.id);
      setRecentLogs(data.slice(0, 10));
    } catch {
      setRecentLogs([]);
    } finally {
      setLogsLoading(false);
    }
  };

  useEffect(() => {
    void refreshLogs();
  }, [firm.id]);

  // Active training counts per agent
  const trainingCountsByAgent = useMemo(() => {
    const map: Record<string, number> = {};
    let globalCount = 0;
    for (const t of agentTrainings) {
      if (!t.isActive) continue;
      if (t.targetAgentId === 'all') {
        globalCount += 1;
      } else {
        map[t.targetAgentId] = (map[t.targetAgentId] || 0) + 1;
      }
    }
    const result: Record<AgentId, number> = {} as Record<AgentId, number>;
    for (const id of ALL_AGENT_IDS) {
      result[id] = (map[id] || 0) + globalCount;
    }
    return result;
  }, [agentTrainings]);

  const effectiveTargetAgentIds = useMemo<AgentId[]>(() => {
    if (!activeSession) return [];
    if (activeSession.mode === 'all') return ALL_AGENT_IDS;
    if (activeSession.mode === 'single') {
      return activeSession.selectedAgentIds.slice(0, 1);
    }
    return activeSession.selectedAgentIds;
  }, [activeSession]);

  const attachedCase = useMemo(() => {
    if (!activeSession?.caseId) return undefined;
    return cases.find((c) => c.id === activeSession.caseId);
  }, [activeSession?.caseId, cases]);

  const updateActiveSession = (updater: (session: AgentChatSession) => AgentChatSession) => {
    if (!activeSession) return;
    setSessions((prev) =>
      prev.map((s) => (s.id === activeSession.id ? updater(s) : s))
    );
  };

  const handleCreateNewSession = () => {
    const fresh = buildNewSession(initialAgentId || 'orchestrator');
    setSessions((prev) => [fresh, ...prev].slice(0, 25));
    setActiveSessionId(fresh.id);
    setChatError(null);
    setComposerText('');
    setIntent('general');
    textareaRef.current?.focus();
  };

  const handleDeleteSession = (id: string) => {
    setSessions((prev) => {
      const next = prev.filter((s) => s.id !== id);
      if (next.length === 0) {
        const fresh = buildNewSession('orchestrator');
        setActiveSessionId(fresh.id);
        return [fresh];
      }
      if (activeSessionId === id) {
        setActiveSessionId(next[0].id);
      }
      return next;
    });
  };

  const handleModeChange = (mode: ChatMode) => {
    updateActiveSession((s) => {
      if (mode === 'single') {
        const nextId = s.selectedAgentIds[0] || 'orchestrator';
        return { ...s, mode, selectedAgentIds: [nextId] };
      }
      if (mode === 'all') {
        return { ...s, mode, selectedAgentIds: [...ALL_AGENT_IDS] };
      }
      // selected
      const nextSelected = s.selectedAgentIds.length > 0 ? s.selectedAgentIds : ['orchestrator', 'research'];
      return { ...s, mode, selectedAgentIds: nextSelected as AgentId[] };
    });
  };

  const handleToggleAgent = (agentId: AgentId) => {
    if (!activeSession) return;
    updateActiveSession((s) => {
      if (s.mode === 'single') {
        return { ...s, selectedAgentIds: [agentId] };
      }
      if (s.mode === 'all') {
        // Clicking an agent while in "all" switches to custom subset starting with all except toggled
        const next = ALL_AGENT_IDS.filter((id) => id !== agentId);
        return { ...s, mode: 'selected', selectedAgentIds: next };
      }
      const exists = s.selectedAgentIds.includes(agentId);
      const next = exists
        ? s.selectedAgentIds.filter((id) => id !== agentId)
        : [...s.selectedAgentIds, agentId];
      return { ...s, selectedAgentIds: next };
    });
  };

  const handleSelectGroupPreset = (agentIds: AgentId[]) => {
    updateActiveSession((s) => ({
      ...s,
      mode: agentIds.length === ALL_AGENT_IDS.length ? 'all' : 'selected',
      selectedAgentIds: [...agentIds],
    }));
  };

  const handleCaseAttach = (caseId: string) => {
    updateActiveSession((s) => ({
      ...s,
      caseId: caseId || undefined,
    }));
  };

  const buildCaseContextString = (c?: LegalCase): string | undefined => {
    if (!c) return undefined;
    return [
      `رقم القضية: ${c.caseNumber}`,
      `العنوان: ${c.title}`,
      `النوع: ${c.caseType}`,
      `المحكمة: ${c.court}${c.circuit ? ` — ${c.circuit}` : ''}`,
      `الموكل: ${c.clientName || 'غير محدد'}${c.parties && c.parties.length > 0 ? ` | الأطراف: ${c.parties.join('، ')}` : ''}`,
      `الحالة: ${c.status}`,
      c.factsSummary ? `ملخص الوقائع: ${c.factsSummary.slice(0, 700)}` : '',
      c.nextHearingDate ? `الجلسة القادمة: ${c.nextHearingDate}` : '',
      c.requiredLawyerAction ? `الإجراء المطلوب: ${c.requiredLawyerAction}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  };

  const buildRecentLogsDigest = (): string[] => {
    return recentLogs.slice(0, 5).map((log) => {
      const statusAr = log.status === 'error' ? 'خطأ' : 'مكتمل';
      return `[${statusAr}] ${log.agentName}: ${log.promptSummary.slice(0, 120)}${
        log.outputSummary ? ` → ${log.outputSummary.slice(0, 140)}` : ''
      }`;
    });
  };

  const handleCopyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      setTimeout(() => {
        setCopiedId((prev) => (prev === key ? null : prev));
      }, 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleCopyTranscript = async () => {
    if (!activeSession || activeSession.messages.length === 0) return;
    const lines: string[] = [
      `محادثة مركز الذكاء القانوني — ${firm.name}`,
      `العنوان: ${activeSession.title}`,
      '----------------------------------------',
    ];
    for (const m of activeSession.messages) {
      if (m.role === 'user') {
        lines.push(`\n[المحامي | ${AGENT_CHAT_INTENT_LABELS_AR[m.intent]}]: ${m.text}`);
      } else {
        if (m.synthesis) {
          lines.push(`\n[خلاصة المنسق القانوني العام]: ${m.synthesis}`);
        }
        for (const r of m.replies || []) {
          lines.push(`\n[${r.agentNameAr}]: ${r.reply}`);
          if (r.identifiedIssue) lines.push(`  • المشكلة المرصودة: ${r.identifiedIssue}`);
          if (r.improvementNote) lines.push(`  • مقترح التحسين: ${r.improvementNote}`);
        }
      }
    }
    await handleCopyText('transcript', lines.join('\n'));
  };

  const handleSendMessage = async (override?: {
    text: string;
    intent: AgentChatIntent;
    mode: ChatMode;
    targetAgentIds: AgentId[];
    caseId?: string;
    isRetry?: boolean;
  }) => {
    if (!activeSession || isSending) return;
    const messageText = (override?.text ?? composerText).trim();
    if (messageText.length < 2) return;

    const sendIntent = override?.intent ?? intent;
    const sendMode = override?.mode ?? activeSession.mode;
    const sendTargets =
      override?.targetAgentIds ??
      (sendMode === 'all' ? ALL_AGENT_IDS : effectiveTargetAgentIds);

    if (sendMode !== 'all' && sendTargets.length === 0) {
      setChatError({ message: 'يرجى تحديد وكيل واحد على الأقل قبل إرسال الرسالة.' });
      return;
    }

    const sendCase = override?.caseId
      ? cases.find((c) => c.id === override.caseId)
      : attachedCase;

    const priorMessages = activeSession.messages;

    setChatError(null);
    setIsSending(true);

    if (!override?.isRetry) {
      const userMsg: AgentChatMessage = {
        id: makeLocalId('u'),
        role: 'user',
        text: messageText,
        intent: sendIntent,
        targetAgentIds: sendTargets,
        targetMode: sendMode,
        ...(sendCase
          ? { caseRef: { id: sendCase.id, caseNumber: sendCase.caseNumber, title: sendCase.title } }
          : {}),
        createdAt: new Date().toISOString(),
      };
      setComposerText('');
      updateActiveSession((s) => ({
        ...s,
        title: s.messages.length === 0 ? messageText.slice(0, 56) : s.title,
        messages: [...s.messages, userMsg],
        updatedAt: new Date().toISOString(),
      }));
    }

    try {
      const historyPayload = priorMessages.slice(-10).map((m) => ({
        role: m.role,
        text: m.text,
        ...(m.replies
          ? {
              agentReplies: m.replies.map((r) => ({
                agentId: r.agentId,
                reply: r.reply,
              })),
            }
          : {}),
      }));

      const relevantTrainings = agentTrainings
        .filter(
          (t) =>
            t.isActive &&
            (t.targetAgentId === 'all' || sendTargets.includes(t.targetAgentId))
        )
        .map((t) => ({
          title: t.title,
          targetAgentId: t.targetAgentId,
          sourceType: t.sourceType,
          promptInstruction: t.promptInstruction,
          extractedKnowledge: t.extractedKnowledge,
          isActive: t.isActive,
        }));

      const token = await auth.currentUser?.getIdToken().catch(() => null);
      const response = await postApiJson<AgentChatResponse>(
        '/api/agents/chat',
        {
          firmName: firm.name,
          mode: sendMode,
          targetAgentIds: sendTargets,
          intent: sendIntent,
          message: messageText,
          history: historyPayload,
          caseContext: buildCaseContextString(sendCase),
          trainingInstructions: relevantTrainings,
          recentLogsDigest: buildRecentLogsDigest(),
        },
        token,
        'تعذر إتمام المحادثة مع وكلاء الذكاء حالياً.'
      );

      const suggestedTrainings: AgentChatSuggestedTraining[] = (
        response.suggestedTrainings || []
      ).map((st) => ({
        ...st,
        id: makeLocalId('sug'),
        status: 'pending' as const,
      }));

      if (suggestedTrainings.length > 0) {
        setSuggestionDrafts((prev) => {
          const next = { ...prev };
          for (const st of suggestedTrainings) {
            next[st.id] = {
              targetAgentId: st.targetAgentId,
              title: st.title,
              promptInstruction: st.promptInstruction,
            };
          }
          return next;
        });
      }

      const agentsMsg: AgentChatMessage = {
        id: makeLocalId('a'),
        role: 'agents',
        text: response.synthesis || response.replies.map((r) => r.reply).join('\n\n'),
        intent: sendIntent,
        targetAgentIds: sendTargets,
        targetMode: response.mode,
        replies: response.replies,
        synthesis: response.synthesis,
        clarifyingQuestions: response.clarifyingQuestions,
        suggestedTrainings,
        createdAt: response.respondedAt || new Date().toISOString(),
      };

      updateActiveSession((s) => ({
        ...s,
        messages: [...s.messages, agentsMsg],
        updatedAt: new Date().toISOString(),
      }));
    } catch (err) {
      const isStatic = err instanceof SparkStaticBackendUnavailableError;
      setChatError({
        message:
          err instanceof Error
            ? err.message
            : 'حدث خطأ أثناء الاتصال بالخادم لتنفيذ المحادثة.',
        isStaticUnavailable: isStatic,
        retryPayload: {
          text: messageText,
          intent: sendIntent,
          mode: sendMode,
          targetAgentIds: sendTargets,
          caseId: sendCase?.id,
        },
      });
    } finally {
      setIsSending(false);
    }
  };

  const handleApplySuggestion = async (
    messageId: string,
    suggestion: AgentChatSuggestedTraining
  ) => {
    const draft = suggestionDrafts[suggestion.id] || {
      targetAgentId: suggestion.targetAgentId,
      title: suggestion.title,
      promptInstruction: suggestion.promptInstruction,
    };

    if (!draft.title.trim() || !draft.promptInstruction.trim()) {
      setTrainingFeedback({
        id: suggestion.id,
        type: 'error',
        message: 'يرجى التأكد من وجود عنوان ونص تعليمات للقاعدة قبل الاعتماد.',
      });
      return;
    }

    setSavingTrainingId(suggestion.id);
    setTrainingFeedback(null);
    try {
      await saveAgentTraining(
        firm.id,
        {
          targetAgentId: draft.targetAgentId,
          title: draft.title.trim(),
          sourceType: 'prompt',
          promptInstruction: draft.promptInstruction.trim(),
          extractedKnowledge: suggestion.rationale
            ? `قاعدة مستخلصة من دردشة التطوير الذاتي:\n${suggestion.rationale}`
            : 'قاعدة تدريب دائمة معتمدة من المحامي عبر الدردشة مع وكلاء الذكاء.',
          isActive: true,
          createdByUid: currentMember.uid,
          createdByName: currentMember.displayName || userEmail,
        },
        userEmail
      );

      updateActiveSession((s) => ({
        ...s,
        messages: s.messages.map((m) =>
          m.id === messageId
            ? {
                ...m,
                suggestedTrainings: (m.suggestedTrainings || []).map((st) =>
                  st.id === suggestion.id ? { ...st, status: 'applied' } : st
                ),
              }
            : m
        ),
      }));

      await onRefreshTrainings();
      setTrainingFeedback({
        id: suggestion.id,
        type: 'success',
        message: 'تم اعتماد القاعدة وتطبيقها فوراً على ذاكرة الوكلاء.',
      });
    } catch (err) {
      setTrainingFeedback({
        id: suggestion.id,
        type: 'error',
        message:
          err instanceof Error ? err.message : 'تعذر حفظ قاعدة التدريب في Firestore.',
      });
    } finally {
      setSavingTrainingId(null);
    }
  };

  const handleDismissSuggestion = (messageId: string, suggestionId: string) => {
    updateActiveSession((s) => ({
      ...s,
      messages: s.messages.map((m) =>
        m.id === messageId
          ? {
              ...m,
              suggestedTrainings: (m.suggestedTrainings || []).map((st) =>
                st.id === suggestionId ? { ...st, status: 'dismissed' } : st
              ),
            }
          : m
      ),
    }));
  };

  const handleOpenManualTrainingFromReply = (reply: AgentChatReply, msgId: string) => {
    setManualTrainingDraft({
      sourceKey: `${msgId}_${reply.agentId}`,
      targetAgentId: reply.agentId,
      title: `توجيه مستخلص من ${reply.agentNameAr}`,
      promptInstruction:
        reply.improvementNote?.trim() ||
        `اعتمد الضابط التالي في أداء ${reply.agentNameAr}: ${reply.reply.slice(0, 320)}`,
      extractedKnowledge: reply.reply.slice(0, 1500),
    });
  };

  const handleSaveManualTraining = async () => {
    if (!manualTrainingDraft) return;
    if (!manualTrainingDraft.title.trim() || !manualTrainingDraft.promptInstruction.trim()) return;
    setSavingManualTraining(true);
    try {
      await saveAgentTraining(
        firm.id,
        {
          targetAgentId: manualTrainingDraft.targetAgentId,
          title: manualTrainingDraft.title.trim(),
          sourceType: 'prompt',
          promptInstruction: manualTrainingDraft.promptInstruction.trim(),
          extractedKnowledge: manualTrainingDraft.extractedKnowledge.trim(),
          isActive: true,
          createdByUid: currentMember.uid,
          createdByName: currentMember.displayName || userEmail,
        },
        userEmail
      );
      await onRefreshTrainings();
      setTrainingFeedback({
        id: manualTrainingDraft.sourceKey,
        type: 'success',
        message: 'تم تحويل الرد إلى قاعدة تدريب دائمة.',
      });
      setManualTrainingDraft(null);
    } catch (err) {
      setTrainingFeedback({
        id: manualTrainingDraft.sourceKey,
        type: 'error',
        message: err instanceof Error ? err.message : 'تعذر حفظ قاعدة التدريب.',
      });
    } finally {
      setSavingManualTraining(false);
    }
  };

  const handleLoadLogIntoComposer = (log: AgentLog) => {
    const matchedId = matchAgentIdByLogName(log.agentName);
    if (matchedId) {
      updateActiveSession((s) => ({
        ...s,
        mode: 'single',
        selectedAgentIds: [matchedId],
      }));
    }
    setIntent('error_correction');
    const summaryText = log.outputSummary
      ? `الملخص السابق: ${log.outputSummary.slice(0, 360)}`
      : 'لم يُسجل مخرج مكتمل أو حدث خطأ أثناء التنفيذ.';
    setComposerText(
      `مراجعة وتصحيح مخرج سابق للوكيل (${log.agentName}) — الحالة: ${
        log.status === 'error' ? 'خطأ' : 'مكتمل'
      }.\nالطلب السابق: ${log.promptSummary.slice(0, 300)}\n${summaryText}\n\nالمطلوب: وضّح سبب الخلل أو القصور، وصحح النهج المتبع، واقترح قاعدة تدريب تمنع تكراره.`
    );
    textareaRef.current?.focus();
  };

  const handleStarterClick = (starter: StarterPrompt) => {
    setIntent(starter.intent);
    if (starter.mode === 'all') {
      handleModeChange('all');
    } else if (starter.mode === 'selected') {
      handleSelectGroupPreset(['orchestrator', 'research', 'drafting', 'legal_review']);
    } else {
      handleModeChange('single');
    }
    setComposerText(starter.prompt);
    textareaRef.current?.focus();
  };

  const handleComposerKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSendMessage();
    }
  };

  const canSend =
    !isSending &&
    composerText.trim().length >= 2 &&
    (activeSession?.mode === 'all' || effectiveTargetAgentIds.length > 0);

  const selectedCountLabel =
    activeSession?.mode === 'all'
      ? `جميع الوكلاء (${ALL_AGENT_IDS.length})`
      : activeSession?.mode === 'single'
      ? getAgentShortName(effectiveTargetAgentIds[0] || 'orchestrator')
      : `${effectiveTargetAgentIds.length} وكلاء محددين`;

  return (
    <div
      dir="rtl"
      className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start"
    >
      {/* Right Rail: Agent Selector, Case Context, Recent Logs & Saved Sessions */}
      <aside className="xl:col-span-4 space-y-4">
        <div className="bg-white dark:bg-[#111a26] border border-slate-200/90 dark:border-[#1f2b3d] rounded-2xl overflow-hidden">
          <div className="px-4 py-3.5 border-b border-slate-100 dark:border-[#1f2b3d] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Users className="w-4 h-4 text-[#9e6f21] dark:text-[#d4a14d] shrink-0" />
              <h2 className="text-sm font-bold text-[#0f1d2e] dark:text-slate-100 truncate">
                تحديد الوكلاء المشاركين
              </h2>
            </div>
            <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400 whitespace-nowrap">
              {activeSession?.mode === 'all'
                ? `${ALL_AGENT_IDS.length}/${ALL_AGENT_IDS.length}`
                : `${effectiveTargetAgentIds.length}/${ALL_AGENT_IDS.length}`}
            </span>
          </div>

          <div className="p-4 space-y-4">
            {/* Segmented Mode Switcher */}
            <div className="grid grid-cols-3 border border-slate-200 dark:border-[#1f2b3d] rounded-xl overflow-hidden bg-slate-50 dark:bg-[#0d1520]">
              {(
                [
                  { id: 'single', label: 'وكيل منفرد' },
                  { id: 'selected', label: 'مجموعة محددة' },
                  { id: 'all', label: 'جميع الوكلاء' },
                ] as Array<{ id: ChatMode; label: string }>
              ).map((m) => {
                const isActive = activeSession?.mode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => handleModeChange(m.id)}
                    className={`py-2 px-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-[#0f2137] text-white dark:bg-[#d4a14d] dark:text-[#0f1d2e]'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#172233]'
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>

            {/* Quick Group Presets */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 ml-1">اختيار سريع:</span>
              {AGENT_GROUPS.map((grp) => (
                <button
                  key={grp.id}
                  type="button"
                  onClick={() => handleSelectGroupPreset(grp.agentIds)}
                  className="text-[11px] px-2 py-1 rounded-md border border-slate-200 dark:border-[#1f2b3d] text-slate-600 dark:text-slate-300 hover:border-[#9e6f21] dark:hover:border-[#d4a14d] hover:text-[#0f1d2e] dark:hover:text-white transition-colors whitespace-nowrap"
                >
                  {grp.title.replace(/^\d+\.\s*/, '').split(' ')[0]}
                </button>
              ))}
              <button
                type="button"
                onClick={() => handleSelectGroupPreset(ALL_AGENT_IDS)}
                className="text-[11px] px-2 py-1 rounded-md border border-slate-200 dark:border-[#1f2b3d] text-[#9e6f21] dark:text-[#d4a14d] hover:bg-[#9e6f21]/10 transition-colors whitespace-nowrap"
              >
                الكل
              </button>
              {activeSession?.mode === 'selected' && effectiveTargetAgentIds.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    updateActiveSession((s) => ({ ...s, selectedAgentIds: [] }))
                  }
                  className="text-[11px] px-2 py-1 rounded-md text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors whitespace-nowrap"
                >
                  مسح
                </button>
              )}
            </div>

            {/* Grouped Agent List */}
            <div className="space-y-3 max-h-[370px] overflow-y-auto pl-1">
              {AGENT_GROUPS.map((group) => (
                <div key={group.id} className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 px-1">
                    {group.title}
                  </div>
                  <div className="space-y-1">
                    {group.agentIds.map((agentId) => {
                      const meta = CLIENT_AGENT_CATALOG.find((a) => a.id === agentId);
                      if (!meta) return null;
                      const Icon = AGENT_ICONS[agentId];
                      const isSelected =
                        activeSession?.mode === 'all' ||
                        effectiveTargetAgentIds.includes(agentId);
                      const trainingCount = trainingCountsByAgent[agentId] || 0;

                      return (
                        <button
                          key={agentId}
                          type="button"
                          onClick={() => handleToggleAgent(agentId)}
                          className={`w-full text-right flex items-center gap-2.5 px-2.5 py-2 rounded-xl border transition-colors ${
                            isSelected
                              ? 'border-[#9e6f21] dark:border-[#d4a14d] bg-[#9e6f21]/[0.06] dark:bg-[#d4a14d]/[0.09]'
                              : 'border-slate-200/80 dark:border-[#1f2b3d] hover:bg-slate-50 dark:hover:bg-[#172233]'
                          }`}
                        >
                          <span
                            className={`w-4 h-4 shrink-0 flex items-center justify-center border transition-colors ${
                              activeSession?.mode === 'single' ? 'rounded-full' : 'rounded'
                            } ${
                              isSelected
                                ? 'border-[#9e6f21] dark:border-[#d4a14d] bg-[#9e6f21] dark:bg-[#d4a14d] text-white dark:text-[#0f1d2e]'
                                : 'border-slate-300 dark:border-slate-600'
                            }`}
                          >
                            {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                          </span>

                          <Icon
                            className={`w-4 h-4 shrink-0 ${
                              isSelected
                                ? 'text-[#9e6f21] dark:text-[#d4a14d]'
                                : 'text-slate-400 dark:text-slate-500'
                            }`}
                          />

                          <div className="min-w-0 flex-1">
                            <div
                              className={`text-xs font-semibold truncate ${
                                isSelected
                                  ? 'text-[#0f1d2e] dark:text-slate-100'
                                  : 'text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              {meta.nameAr}
                            </div>
                          </div>

                          {trainingCount > 0 && (
                            <span
                              title={`${trainingCount} قواعد تدريب مفعلة`}
                              className="inline-flex items-center gap-1 text-[11px] font-mono-num text-slate-500 dark:text-slate-400 shrink-0"
                            >
                              <GraduationCap className="w-3.5 h-3.5 text-[#9e6f21] dark:text-[#d4a14d]" />
                              {trainingCount}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            {/* Optional Case Context Selector */}
            <div className="pt-3 border-t border-slate-100 dark:border-[#1f2b3d] space-y-1.5">
              <label
                htmlFor="agent-chat-case-select"
                className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300"
              >
                <FolderOpen className="w-3.5 h-3.5 text-[#9e6f21] dark:text-[#d4a14d]" />
                <span>ربط سياق قضية (اختياري)</span>
              </label>
              <select
                id="agent-chat-case-select"
                value={activeSession?.caseId || ''}
                onChange={(e) => handleCaseAttach(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#1f2b3d] bg-slate-50 dark:bg-[#0d1520] text-[#0f1d2e] dark:text-slate-100 focus:outline-none focus:border-[#9e6f21] dark:focus:border-[#d4a14d]"
              >
                <option value="">بدون ربط بقضية محددة</option>
                {cases.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.caseNumber} — {c.title}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Recent Agent Logs Picker (Error Correction) */}
        <div className="bg-white dark:bg-[#111a26] border border-slate-200/90 dark:border-[#1f2b3d] rounded-2xl overflow-hidden">
          <button
            type="button"
            onClick={() => setShowLogsDrawer((v) => !v)}
            className="w-full px-4 py-3 flex items-center justify-between gap-2 text-right hover:bg-slate-50 dark:hover:bg-[#172233] transition-colors"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-[#9e6f21] dark:text-[#d4a14d] shrink-0" />
              <span className="text-xs font-bold text-[#0f1d2e] dark:text-slate-100 truncate">
                مراجعة آخر المخرجات والأخطاء
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                {recentLogs.length}
              </span>
              {showLogsDrawer ? (
                <ChevronUp className="w-4 h-4 text-slate-400" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-400" />
              )}
            </div>
          </button>

          {showLogsDrawer && (
            <div className="px-4 pb-4 pt-1 border-t border-slate-100 dark:border-[#1f2b3d] space-y-2 max-h-60 overflow-y-auto">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  انقر على أي سجل لإرساله للمراجعة والتصحيح
                </span>
                <button
                  type="button"
                  onClick={() => void refreshLogs()}
                  className="text-[11px] text-[#9e6f21] dark:text-[#d4a14d] hover:underline whitespace-nowrap"
                >
                  تحديث
                </button>
              </div>
              {logsLoading ? (
                <div className="py-4 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  جارٍ جلب السجل...
                </div>
              ) : recentLogs.length === 0 ? (
                <div className="py-3 text-center text-xs text-slate-500 dark:text-slate-400">
                  لا توجد سجلات تنفيذ سابقة بعد.
                </div>
              ) : (
                recentLogs.map((log) => (
                  <button
                    key={log.id}
                    type="button"
                    onClick={() => handleLoadLogIntoComposer(log)}
                    className="w-full text-right p-2.5 rounded-xl border border-slate-200/80 dark:border-[#1f2b3d] hover:border-[#9e6f21] dark:hover:border-[#d4a14d] transition-colors space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-[#0f1d2e] dark:text-slate-100 truncate">
                        {log.agentName}
                      </span>
                      <span
                        className={`shrink-0 font-medium ${
                          log.status === 'error'
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {log.status === 'error' ? 'خطأ' : 'مكتمل'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                      {log.promptSummary}
                    </p>
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        {/* Saved Chat Sessions */}
        <div className="bg-white dark:bg-[#111a26] border border-slate-200/90 dark:border-[#1f2b3d] rounded-2xl overflow-hidden">
          <div className="px-4 py-3 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowSessionsDrawer((v) => !v)}
              className="flex items-center gap-2 min-w-0 flex-1 text-right"
            >
              <History className="w-4 h-4 text-[#9e6f21] dark:text-[#d4a14d] shrink-0" />
              <span className="text-xs font-bold text-[#0f1d2e] dark:text-slate-100 truncate">
                المحادثات المحفوظة
              </span>
              <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                {sessions.length}
              </span>
              {showSessionsDrawer ? (
                <ChevronUp className="w-4 h-4 text-slate-400 mr-auto" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-400 mr-auto" />
              )}
            </button>
            <button
              type="button"
              onClick={handleCreateNewSession}
              title="محادثة جديدة"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#1f2b3d] text-[11px] font-semibold text-[#0f1d2e] dark:text-slate-100 hover:border-[#9e6f21] dark:hover:border-[#d4a14d] whitespace-nowrap shrink-0"
            >
              <MessageSquarePlus className="w-3.5 h-3.5" />
              <span>جديدة</span>
            </button>
          </div>

          {showSessionsDrawer && (
            <div className="px-3 pb-3 pt-1 border-t border-slate-100 dark:border-[#1f2b3d] space-y-1.5 max-h-56 overflow-y-auto">
              {sessions.map((s) => {
                const isActive = activeSession?.id === s.id;
                return (
                  <div
                    key={s.id}
                    className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border transition-colors ${
                      isActive
                        ? 'border-[#9e6f21] dark:border-[#d4a14d] bg-[#9e6f21]/[0.06] dark:bg-[#d4a14d]/[0.09]'
                        : 'border-slate-200/70 dark:border-[#1f2b3d] hover:bg-slate-50 dark:hover:bg-[#172233]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActiveSessionId(s.id);
                        setChatError(null);
                      }}
                      className="flex-1 min-w-0 text-right"
                    >
                      <div className="text-xs font-semibold text-[#0f1d2e] dark:text-slate-100 truncate">
                        {s.title}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                        {s.messages.length} رسالة · {formatTimeShort(s.updatedAt)}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteSession(s.id)}
                      title="حذف المحادثة"
                      className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </aside>

      {/* Main Conversation Workspace */}
      <section className="xl:col-span-8 bg-white dark:bg-[#111a26] border border-slate-200/90 dark:border-[#1f2b3d] rounded-2xl flex flex-col min-h-[620px] max-h-[820px] overflow-hidden">
        {/* Conversation Header */}
        <header className="px-5 py-3.5 border-b border-slate-100 dark:border-[#1f2b3d] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex items-center gap-2">
              <MessagesSquare className="w-4 h-4 text-[#9e6f21] dark:text-[#d4a14d] shrink-0" />
              <h2 className="text-sm font-bold text-[#0f1d2e] dark:text-slate-100 truncate">
                {selectedCountLabel}
              </h2>
              {attachedCase && (
                <span className="text-[11px] text-[#9e6f21] dark:text-[#d4a14d] font-mono-num whitespace-nowrap">
                  · قضية {attachedCase.caseNumber}
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {activeSession?.mode === 'all'
                ? 'محادثة جماعية شاملة مع كافة الوكلاء لتصحيح المسار والتطوير الذاتي'
                : effectiveTargetAgentIds.length === 0
                ? 'لم يتم تحديد أي وكيل بعد — اختر من القائمة الجانبية'
                : effectiveTargetAgentIds.map((id) => getAgentShortName(id)).join('، ')}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCreateNewSession}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-[#1f2b3d] text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[#9e6f21] dark:hover:border-[#d4a14d] whitespace-nowrap"
            >
              <MessageSquarePlus className="w-3.5 h-3.5" />
              <span>محادثة جديدة</span>
            </button>
            <button
              type="button"
              onClick={() => void handleCopyTranscript()}
              disabled={!activeSession || activeSession.messages.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-[#1f2b3d] text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[#9e6f21] dark:hover:border-[#d4a14d] disabled:opacity-40 whitespace-nowrap"
            >
              {copiedId === 'transcript' ? (
                <CheckCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>نسخ المحادثة</span>
            </button>
          </div>
        </header>

        {/* Message Stream */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5 bg-slate-50/50 dark:bg-[#0d1520]/60">
          {!activeSession || activeSession.messages.length === 0 ? (
            <div className="max-w-2xl mx-auto py-8 space-y-6">
              <div className="text-center space-y-2">
                <h3 className="text-base font-bold text-[#0f1d2e] dark:text-slate-100">
                  غرفة الحوار والتطوير الذاتي للوكلاء
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  اختر وكيلاً واحداً أو مجموعة مخصصة أو الوكلاء العشرة معاً لمناقشة أخطاء المخرجات،
                  وضبط لوازم العمل في مكتبك، واستخلاص قواعد تدريب دائمة تُطبق فوراً بعد اعتمادك.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {STARTER_PROMPTS.map((starter, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleStarterClick(starter)}
                    className="text-right p-4 rounded-xl bg-white dark:bg-[#111a26] border border-slate-200/90 dark:border-[#1f2b3d] hover:border-[#9e6f21] dark:hover:border-[#d4a14d] transition-colors space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#0f1d2e] dark:text-slate-100">
                        {starter.title}
                      </span>
                      <span className="text-[11px] text-[#9e6f21] dark:text-[#d4a14d] shrink-0">
                        {AGENT_CHAT_INTENT_LABELS_AR[starter.intent]}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                      {starter.hint}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            activeSession.messages.map((msg) => {
              if (msg.role === 'user') {
                return (
                  <div key={msg.id} className="flex justify-start">
                    <div className="max-w-2xl w-full sm:w-auto bg-[#0f2137] text-white dark:bg-[#19283c] border border-[#0f2137] dark:border-[#2a3f5c] rounded-2xl rounded-tr-sm px-4 py-3 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-300">
                        <span className="font-semibold text-[#e6c07b]">
                          {AGENT_CHAT_INTENT_LABELS_AR[msg.intent]}
                        </span>
                        <span>·</span>
                        <span>
                          {msg.targetMode === 'all'
                            ? `إلى جميع الوكلاء (${msg.targetAgentIds.length})`
                            : msg.targetAgentIds.length === 1
                            ? `إلى ${getAgentShortName(msg.targetAgentIds[0])}`
                            : `إلى ${msg.targetAgentIds.length} وكلاء`}
                        </span>
                        {msg.caseRef && (
                          <>
                            <span>·</span>
                            <span className="font-mono-num">قضية {msg.caseRef.caseNumber}</span>
                          </>
                        )}
                        <span className="mr-auto font-mono-num text-slate-400">
                          {formatTimeShort(msg.createdAt)}
                        </span>
                      </div>
                      <p className="text-xs sm:text-[13px] whitespace-pre-wrap leading-relaxed">
                        {msg.text}
                      </p>
                    </div>
                  </div>
                );
              }

              // Agent responses bundle
              return (
                <div key={msg.id} className="space-y-3">
                  {/* Orchestrator Synthesis when multiple agents replied */}
                  {msg.synthesis && (msg.replies?.length || 0) > 1 && (
                    <div className="bg-[#9e6f21]/[0.06] dark:bg-[#d4a14d]/[0.08] border border-[#9e6f21]/30 dark:border-[#d4a14d]/30 rounded-2xl px-4 py-3.5 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <UserCheck className="w-4 h-4 text-[#9e6f21] dark:text-[#d4a14d] shrink-0" />
                          <span className="text-xs font-bold text-[#0f1d2e] dark:text-slate-100">
                            خلاصة المنسق القانوني العام
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleCopyText(`syn_${msg.id}`, msg.synthesis || '')}
                          className="text-[11px] text-slate-500 dark:text-slate-400 hover:text-[#0f1d2e] dark:hover:text-white inline-flex items-center gap-1"
                        >
                          {copiedId === `syn_${msg.id}` ? (
                            <CheckCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>نسخ</span>
                        </button>
                      </div>
                      <p className="text-xs sm:text-[13px] text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                        {msg.synthesis}
                      </p>
                    </div>
                  )}

                  {/* Per-Agent Reply Cards */}
                  <div className="grid grid-cols-1 gap-2.5">
                    {(msg.replies || []).map((reply) => {
                      const Icon = AGENT_ICONS[reply.agentId] || MessagesSquare;
                      const copyKey = `${msg.id}_${reply.agentId}`;
                      return (
                        <article
                          key={copyKey}
                          className="bg-white dark:bg-[#111a26] border border-slate-200/90 dark:border-[#1f2b3d] rounded-2xl px-4 py-3.5 space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-[#1f2b3d]">
                            <div className="flex items-center gap-2 min-w-0">
                              <Icon className="w-4 h-4 text-[#9e6f21] dark:text-[#d4a14d] shrink-0" />
                              <h4 className="text-xs font-bold text-[#0f1d2e] dark:text-slate-100 truncate">
                                {reply.agentNameAr}
                              </h4>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => void handleCopyText(copyKey, reply.reply)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#172233] hover:text-[#0f1d2e] dark:hover:text-white"
                              >
                                {copiedId === copyKey ? (
                                  <CheckCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                                <span>نسخ</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  onSendOutputToEditor({
                                    title: `مخرج ${reply.agentNameAr}`,
                                    content: reply.reply,
                                    caseId: activeSession.caseId,
                                  })
                                }
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#172233] hover:text-[#0f1d2e] dark:hover:text-white"
                              >
                                <FilePenLine className="w-3.5 h-3.5" />
                                <span>للمحرر</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenManualTrainingFromReply(reply, msg.id)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-[#9e6f21] dark:text-[#d4a14d] hover:bg-[#9e6f21]/10 dark:hover:bg-[#d4a14d]/10"
                              >
                                <BookmarkPlus className="w-3.5 h-3.5" />
                                <span>تحويل لتدريب</span>
                              </button>
                            </div>
                          </div>

                          <p className="text-xs sm:text-[13px] text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                            {reply.reply}
                          </p>

                          {(reply.identifiedIssue || reply.improvementNote) && (
                            <div className="pt-2 border-t border-slate-100 dark:border-[#1f2b3d] space-y-1 text-[11px]">
                              {reply.identifiedIssue && (
                                <div className="text-rose-700 dark:text-rose-300">
                                  <span className="font-bold">المشكلة المرصودة: </span>
                                  <span>{reply.identifiedIssue}</span>
                                </div>
                              )}
                              {reply.improvementNote && (
                                <div className="text-emerald-800 dark:text-emerald-300">
                                  <span className="font-bold">مقترح التحسين: </span>
                                  <span>{reply.improvementNote}</span>
                                </div>
                              )}
                            </div>
                          )}

                          {trainingFeedback?.id === copyKey && (
                            <div
                              className={`text-[11px] pt-1 ${
                                trainingFeedback.type === 'success'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {trainingFeedback.message}
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>

                  {/* Clarifying Questions */}
                  {msg.clarifyingQuestions && msg.clarifyingQuestions.length > 0 && (
                    <div className="bg-white dark:bg-[#111a26] border border-slate-200/90 dark:border-[#1f2b3d] rounded-xl px-4 py-3 space-y-2">
                      <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#0f1d2e] dark:text-slate-200">
                        <HelpCircle className="w-3.5 h-3.5 text-[#9e6f21] dark:text-[#d4a14d]" />
                        <span>أسئلة استيضاحية من الوكلاء لفهم لوازم العمل</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {msg.clarifyingQuestions.map((q, qIdx) => (
                          <button
                            key={qIdx}
                            type="button"
                            onClick={() => {
                              setComposerText((prev) =>
                                prev.trim() ? `${prev.trim()}\n- إجابة على (${q}): ` : `إجابة على: ${q}\n`
                              );
                              setIntent('workflow_requirements');
                              textareaRef.current?.focus();
                            }}
                            className="text-right text-[11px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#1f2b3d] text-slate-600 dark:text-slate-300 hover:border-[#9e6f21] dark:hover:border-[#d4a14d] hover:text-[#0f1d2e] dark:hover:text-white transition-colors"
                          >
                            {q}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Self-Improvement Approval Cards */}
                  {msg.suggestedTrainings && msg.suggestedTrainings.length > 0 && (
                    <div className="space-y-2.5">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-[#0f1d2e] dark:text-slate-100 px-1">
                        <GraduationCap className="w-4 h-4 text-[#9e6f21] dark:text-[#d4a14d]" />
                        <span>قواعد تدريب دائمة مقترحة للتطوير الذاتي</span>
                      </div>

                      {msg.suggestedTrainings.map((sug) => {
                        if (sug.status === 'dismissed') return null;
                        const draft = suggestionDrafts[sug.id] || {
                          targetAgentId: sug.targetAgentId,
                          title: sug.title,
                          promptInstruction: sug.promptInstruction,
                        };
                        const isApplied = sug.status === 'applied';
                        const isSaving = savingTrainingId === sug.id;

                        return (
                          <div
                            key={sug.id}
                            className={`rounded-xl border p-4 space-y-3 ${
                              isApplied
                                ? 'bg-emerald-50/70 dark:bg-emerald-950/20 border-emerald-300/70 dark:border-emerald-800/50'
                                : 'bg-white dark:bg-[#111a26] border-[#9e6f21]/40 dark:border-[#d4a14d]/40'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[11px] font-bold text-[#9e6f21] dark:text-[#d4a14d]">
                                {isApplied ? 'تم الاعتماد والتطبيق في ذاكرة الوكلاء' : 'مقترح قابل للتعديل قبل الاعتماد'}
                              </span>
                              <select
                                disabled={isApplied || isSaving}
                                value={draft.targetAgentId}
                                onChange={(e) =>
                                  setSuggestionDrafts((prev) => ({
                                    ...prev,
                                    [sug.id]: {
                                      ...draft,
                                      targetAgentId: e.target.value as AgentId | 'all',
                                    },
                                  }))
                                }
                                className="px-2.5 py-1 text-[11px] rounded-lg border border-slate-200 dark:border-[#1f2b3d] bg-slate-50 dark:bg-[#0d1520] text-[#0f1d2e] dark:text-slate-100"
                              >
                                <option value="all">تطبق على جميع الوكلاء (10)</option>
                                {CLIENT_AGENT_CATALOG.map((a) => (
                                  <option key={a.id} value={a.id}>
                                    {a.nameAr}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <input
                              type="text"
                              disabled={isApplied || isSaving}
                              value={draft.title}
                              onChange={(e) =>
                                setSuggestionDrafts((prev) => ({
                                  ...prev,
                                  [sug.id]: { ...draft, title: e.target.value },
                                }))
                              }
                              className="w-full px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#1f2b3d] bg-slate-50 dark:bg-[#0d1520] text-[#0f1d2e] dark:text-slate-100 focus:outline-none focus:border-[#9e6f21]"
                              placeholder="عنوان قاعدة التدريب"
                            />

                            <textarea
                              rows={2}
                              disabled={isApplied || isSaving}
                              value={draft.promptInstruction}
                              onChange={(e) =>
                                setSuggestionDrafts((prev) => ({
                                  ...prev,
                                  [sug.id]: { ...draft, promptInstruction: e.target.value },
                                }))
                              }
                              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-[#1f2b3d] bg-slate-50 dark:bg-[#0d1520] text-[#0f1d2e] dark:text-slate-100 leading-relaxed focus:outline-none focus:border-[#9e6f21]"
                              placeholder="نص القاعدة الدائمة للوكيل"
                            />

                            {sug.rationale && (
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                <span className="font-semibold">مبرر المقترح: </span>
                                {sug.rationale}
                              </p>
                            )}

                            {trainingFeedback?.id === sug.id && (
                              <p
                                className={`text-[11px] font-medium ${
                                  trainingFeedback.type === 'success'
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {trainingFeedback.message}
                              </p>
                            )}

                            {!isApplied && (
                              <div className="flex flex-wrap items-center gap-2 pt-1">
                                <button
                                  type="button"
                                  disabled={isSaving}
                                  onClick={() => void handleApplySuggestion(msg.id, sug)}
                                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0f2137] hover:bg-[#193252] dark:bg-[#d4a14d] dark:hover:bg-[#e0b363] text-white dark:text-[#0f1d2e] text-xs font-semibold transition-colors disabled:opacity-60"
                                >
                                  {isSaving ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Check className="w-3.5 h-3.5" />
                                  )}
                                  <span>اعتماد وتطبيق كقاعدة تدريب دائمة</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isSaving}
                                  onClick={() => handleDismissSuggestion(msg.id, sug.id)}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-[#1f2b3d] text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#172233]"
                                >
                                  <X className="w-3.5 h-3.5" />
                                  <span>تجاهل</span>
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })
          )}

          {/* Manual Quick-Training Editor (from any agent reply) */}
          {manualTrainingDraft && (
            <div className="bg-white dark:bg-[#111a26] border border-[#9e6f21]/50 dark:border-[#d4a14d]/50 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-[#0f1d2e] dark:text-slate-100">
                  <BookmarkPlus className="w-4 h-4 text-[#9e6f21] dark:text-[#d4a14d]" />
                  <span>تحويل الرد إلى قاعدة تدريب دائمة</span>
                </div>
                <button
                  type="button"
                  onClick={() => setManualTrainingDraft(null)}
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={manualTrainingDraft.title}
                  onChange={(e) =>
                    setManualTrainingDraft({ ...manualTrainingDraft, title: e.target.value })
                  }
                  className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-[#1f2b3d] bg-slate-50 dark:bg-[#0d1520] text-[#0f1d2e] dark:text-slate-100"
                  placeholder="عنوان القاعدة"
                />
                <select
                  value={manualTrainingDraft.targetAgentId}
                  onChange={(e) =>
                    setManualTrainingDraft({
                      ...manualTrainingDraft,
                      targetAgentId: e.target.value as AgentId | 'all',
                    })
                  }
                  className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-[#1f2b3d] bg-slate-50 dark:bg-[#0d1520] text-[#0f1d2e] dark:text-slate-100"
                >
                  <option value="all">جميع الوكلاء (10)</option>
                  {CLIENT_AGENT_CATALOG.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.nameAr}
                    </option>
                  ))}
                </select>
              </div>
              <textarea
                rows={3}
                value={manualTrainingDraft.promptInstruction}
                onChange={(e) =>
                  setManualTrainingDraft({
                    ...manualTrainingDraft,
                    promptInstruction: e.target.value,
                  })
                }
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-[#1f2b3d] bg-slate-50 dark:bg-[#0d1520] text-[#0f1d2e] dark:text-slate-100 leading-relaxed"
                placeholder="التعليمات الدائمة التي سيلتزم بها الوكيل"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={savingManualTraining}
                  onClick={() => void handleSaveManualTraining()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0f2137] dark:bg-[#d4a14d] text-white dark:text-[#0f1d2e] text-xs font-semibold disabled:opacity-60"
                >
                  {savingManualTraining ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  <span>حفظ وتفعيل القاعدة</span>
                </button>
                <button
                  type="button"
                  onClick={() => setManualTrainingDraft(null)}
                  className="px-3 py-1.5 text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                >
                  إلغاء
                </button>
              </div>
            </div>
          )}

          {/* Sending State */}
          {isSending && (
            <div className="bg-white dark:bg-[#111a26] border border-slate-200/90 dark:border-[#1f2b3d] rounded-2xl px-4 py-3.5 flex items-center gap-3">
              <Loader2 className="w-4 h-4 animate-spin text-[#9e6f21] dark:text-[#d4a14d] shrink-0" />
              <div className="text-xs text-slate-600 dark:text-slate-300">
                جارٍ استشارة <span className="font-semibold text-[#0f1d2e] dark:text-slate-100">{selectedCountLabel}</span> وتحليل التوجيه واستخلاص مقترحات التحسين...
              </div>
            </div>
          )}

          {/* Real Error State with Retry */}
          {chatError && (
            <div className="bg-rose-50/90 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 rounded-2xl px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <div className="text-xs text-rose-800 dark:text-rose-200 leading-relaxed">
                  {chatError.message}
                  {chatError.isStaticUnavailable && (
                    <span className="block text-[11px] text-rose-700/80 dark:text-rose-300/80 mt-1">
                      تتطلب الدردشة مع الوكلاء تشغيل الخادم الخلفي المتصل بخدمة الذكاء الاصطناعي.
                    </span>
                  )}
                </div>
              </div>
              {chatError.retryPayload && (
                <button
                  type="button"
                  disabled={isSending}
                  onClick={() =>
                    void handleSendMessage({
                      ...chatError.retryPayload!,
                      isRetry: true,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold shrink-0 whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>إعادة المحاولة</span>
                </button>
              )}
            </div>
          )}

          <div ref={streamEndRef} />
        </div>

        {/* Composer */}
        <footer className="px-4 sm:px-5 py-3.5 border-t border-slate-100 dark:border-[#1f2b3d] bg-white dark:bg-[#111a26] space-y-2.5 shrink-0">
          {/* Intent Selector */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 ml-1">هدف المحادثة:</span>
            {(Object.keys(AGENT_CHAT_INTENT_LABELS_AR) as AgentChatIntent[]).map((key) => {
              const active = intent === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setIntent(key)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors whitespace-nowrap ${
                    active
                      ? 'border-[#9e6f21] dark:border-[#d4a14d] bg-[#9e6f21]/10 dark:bg-[#d4a14d]/15 text-[#0f1d2e] dark:text-white'
                      : 'border-slate-200 dark:border-[#1f2b3d] text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#172233]'
                  }`}
                >
                  {AGENT_CHAT_INTENT_LABELS_AR[key]}
                </button>
              );
            })}
          </div>

          <div className="flex items-end gap-2.5">
            <textarea
              ref={textareaRef}
              rows={2}
              value={composerText}
              onChange={(e) => setComposerText(e.target.value)}
              onKeyDown={handleComposerKeyDown}
              placeholder={INTENT_PLACEHOLDERS[intent]}
              className="flex-1 resize-none px-3.5 py-2.5 text-xs sm:text-[13px] rounded-xl border border-slate-200 dark:border-[#1f2b3d] bg-slate-50 dark:bg-[#0d1520] text-[#0f1d2e] dark:text-slate-100 leading-relaxed focus:outline-none focus:border-[#9e6f21] dark:focus:border-[#d4a14d]"
            />
            <button
              type="button"
              disabled={!canSend}
              onClick={() => void handleSendMessage()}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 h-[58px] rounded-xl bg-[#0f2137] hover:bg-[#193252] dark:bg-[#d4a14d] dark:hover:bg-[#e0b363] text-white dark:text-[#0f1d2e] text-xs font-bold transition-colors disabled:opacity-40 shrink-0 whitespace-nowrap"
            >
              {isSending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              <span className="hidden sm:inline">
                إرسال{' '}
                {activeSession?.mode === 'all'
                  ? `(${ALL_AGENT_IDS.length})`
                  : `(${effectiveTargetAgentIds.length})`}
              </span>
            </button>
          </div>
          <div className="text-[11px] text-slate-400 dark:text-slate-500 flex items-center justify-between gap-2">
            <span>Enter للإرسال · Shift+Enter لسطر جديد</span>
            <span className="font-mono-num">
              قواعد التدريب المفعلة: {agentTrainings.filter((t) => t.isActive).length}
            </span>
          </div>
        </footer>
      </section>
    </div>
  );
};
