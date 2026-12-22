import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import {
  apiRateLimiter,
  requireFirebaseAuth,
  type AuthenticatedRequest,
} from './server/authMiddleware.ts';
import { AGENT_CATALOG, executeLegalAgent } from './server/agents.ts';
import {
  runMultiAgentChat,
  type AgentChatHistoryItem,
} from './server/agentChat.ts';
import {
  generateSuperDailyReport,
  type DailyReportActivityPayload,
} from './server/dailyReportAgent.ts';
import {
  evaluateTraineeAndBuildPlan,
  generateTraineeExam,
  gradeTraineeExam,
  type EvaluateTraineePayload,
} from './server/traineeMentorAgent.ts';
import {
  auditAndOrganizeKnowledgeAndArchive,
  indexArchiveEntryWithAi,
  type AuditKnowledgePayload,
  type IndexArchiveEntryPayload,
} from './server/archiveCuratorAgent.ts';
import {
  distillAgentTrainingMaterial,
  type AgentTrainingPromptInput,
} from './server/agentTraining.ts';
import {
  classifyCaseDocumentWithAi,
  extractCaseDocumentContent,
  renderDocxToPreviewHtml,
} from './server/documentExtractor.ts';
import { generateLegalDocxBuffer } from './server/exportDocx.ts';
import { runHybridLegalSearch } from './server/hybridSearch.ts';
import {
  parseLetterheadFromInput,
  type LetterheadCurrentSettings,
} from './server/letterheadAi.ts';
import { searchLegalLibrary } from './src/lib/searchEngine.ts';
import type {
  AgentChatIntent,
  AgentId,
  ArchiveSupervisionScope,
  LegislationType,
  TraineeExamAnswer,
  TraineeExamDifficulty,
  TraineeExamQuestion,
  YemeniLegislation,
} from './src/types/legal.ts';

const PORT = 3000;

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '25mb' }));

  // API Rate Limiting
  app.use('/api', apiRateLimiter(60, 60_000));

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'yemeni-legal-assistant' });
  });

  // Public/Authenticated Legal Library Hybrid Search (RAG Retrieval Layer)
  app.post('/api/rag/search', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body as {
        query?: string;
        articleNumber?: string;
        lawName?: string;
        legislationType?: LegislationType | 'all';
        year?: number | 'all';
        verificationStatus?: 'verified' | 'needs_review' | 'all';
        mode?: 'hybrid' | 'literal' | 'semantic' | 'article';
        customLaws?: YemeniLegislation[];
        limit?: number;
      };

      const results = searchLegalLibrary({
        query: typeof body.query === 'string' ? body.query.slice(0, 500) : '',
        articleNumber: typeof body.articleNumber === 'string' ? body.articleNumber.slice(0, 20) : '',
        lawName: typeof body.lawName === 'string' ? body.lawName.slice(0, 150) : '',
        legislationType: body.legislationType || 'all',
        year: body.year || 'all',
        verificationStatus: body.verificationStatus || 'all',
        mode: body.mode || 'hybrid',
        customLaws: Array.isArray(body.customLaws) ? body.customLaws.slice(0, 30) : [],
        limit: typeof body.limit === 'number' ? Math.min(Math.max(body.limit, 1), 50) : 20,
      });

      res.json({ results, total: results.length });
    } catch (err) {
      console.error('RAG search error:', err);
      res.status(500).json({ error: 'تعذر تنفيذ البحث القانوني حالياً.' });
    }
  });

  // True Hybrid Search Endpoint (RAG Vector Embeddings + Literal/Article/Law Matching)
  app.post('/api/library/hybrid-search', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body as {
        query?: string;
        articleNumber?: string;
        lawName?: string;
        legislationType?: LegislationType | 'all';
        year?: number | 'all';
        verificationStatus?: 'verified' | 'needs_review' | 'all';
        mode?: 'hybrid' | 'literal' | 'semantic' | 'article';
        customLaws?: YemeniLegislation[];
        limit?: number;
        includeRagSummary?: boolean;
      };

      const payload = await runHybridLegalSearch({
        query: typeof body.query === 'string' ? body.query.slice(0, 600) : '',
        articleNumber: typeof body.articleNumber === 'string' ? body.articleNumber.slice(0, 20) : '',
        lawName: typeof body.lawName === 'string' ? body.lawName.slice(0, 150) : '',
        legislationType: body.legislationType || 'all',
        year: body.year || 'all',
        verificationStatus: body.verificationStatus || 'all',
        mode: body.mode || 'hybrid',
        customLaws: Array.isArray(body.customLaws) ? body.customLaws.slice(0, 40) : [],
        limit: typeof body.limit === 'number' ? Math.min(Math.max(body.limit, 1), 50) : 30,
        includeRagSummary: Boolean(body.includeRagSummary),
      });

      res.json(payload);
    } catch (err: unknown) {
      console.error('Hybrid search error:', err);
      const message =
        err instanceof Error ? err.message : 'تعذر تنفيذ البحث الهجين (RAG + الحرفي) حالياً.';
      res.status(500).json({ error: message });
    }
  });

  // List 9 AI Agents Catalog
  app.get('/api/agents/list', requireFirebaseAuth, (_req, res) => {
    res.json({ agents: AGENT_CATALOG });
  });

  // Execute Multi-Agent AI Task (Server-side Gemini API with RAG Grounding)
  app.post('/api/agents/execute', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body as {
        agentId?: AgentId;
        prompt?: string;
        contextText?: string;
        docType?: string;
        fileBase64?: string;
        fileMimeType?: string;
        fileName?: string;
        customLaws?: YemeniLegislation[];
        trainingInstructions?: AgentTrainingPromptInput[];
      };

      if (!body.agentId || !AGENT_CATALOG.some((a) => a.id === body.agentId)) {
        res.status(400).json({ error: 'معرف الوكيل غير صالح.' });
        return;
      }

      if (!body.prompt || typeof body.prompt !== 'string' || body.prompt.trim().length < 2) {
        res.status(400).json({ error: 'يرجى إدخال وصف المهمة أو السؤال القانوني.' });
        return;
      }

      const result = await executeLegalAgent({
        agentId: body.agentId,
        prompt: body.prompt.trim().slice(0, 4000),
        contextText: typeof body.contextText === 'string' ? body.contextText.slice(0, 30000) : '',
        docType: typeof body.docType === 'string' ? body.docType.slice(0, 80) : undefined,
        fileBase64: typeof body.fileBase64 === 'string' ? body.fileBase64 : undefined,
        fileMimeType: typeof body.fileMimeType === 'string' ? body.fileMimeType : undefined,
        fileName: typeof body.fileName === 'string' ? body.fileName.slice(0, 250) : undefined,
        customLaws: Array.isArray(body.customLaws) ? body.customLaws.slice(0, 30) : [],
        trainingInstructions: Array.isArray(body.trainingInstructions)
          ? body.trainingInstructions.slice(0, 30)
          : [],
      });

      res.json(result);
    } catch (err: unknown) {
      console.error('Agent execution error:', err);
      const message = err instanceof Error ? err.message : 'حدث خطأ أثناء تشغيل الوكيل الذكي.';
      res.status(500).json({ error: message });
    }
  });

  // Multi-Agent Interactive Chat & Self-Improvement Console (Single, Selected, or All 10 Agents)
  app.post('/api/agents/chat', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body as {
        firmName?: string;
        mode?: 'single' | 'selected' | 'all';
        targetAgentIds?: AgentId[];
        intent?: AgentChatIntent;
        message?: string;
        history?: AgentChatHistoryItem[];
        caseContext?: string;
        trainingInstructions?: AgentTrainingPromptInput[];
        recentLogsDigest?: string[];
      };

      const validModes = new Set(['single', 'selected', 'all']);
      const validIntents = new Set([
        'general',
        'error_correction',
        'workflow_requirements',
        'self_improvement',
      ]);

      const mode = validModes.has(String(body.mode)) ? body.mode! : 'single';
      const intent = validIntents.has(String(body.intent)) ? body.intent! : 'general';

      if (!body.message || typeof body.message !== 'string' || body.message.trim().length < 2) {
        res.status(400).json({ error: 'يرجى كتابة رسالة أو ملاحظة واضحة للوكلاء.' });
        return;
      }

      const rawTargets = Array.isArray(body.targetAgentIds) ? body.targetAgentIds : [];
      const validCatalogIds = new Set(AGENT_CATALOG.map((a) => a.id));
      const targetAgentIds = rawTargets.filter((id) => validCatalogIds.has(id)).slice(0, 10);

      if (mode !== 'all' && targetAgentIds.length === 0) {
        res.status(400).json({ error: 'يرجى اختيار وكيل واحد على الأقل للمحادثة.' });
        return;
      }

      const response = await runMultiAgentChat({
        firmName: typeof body.firmName === 'string' && body.firmName.trim() ? body.firmName.trim().slice(0, 160) : 'المكتب القانوني',
        mode,
        targetAgentIds,
        intent,
        message: body.message.trim().slice(0, 4000),
        history: Array.isArray(body.history) ? body.history.slice(-12) : [],
        caseContext: typeof body.caseContext === 'string' ? body.caseContext.slice(0, 4000) : undefined,
        trainingInstructions: Array.isArray(body.trainingInstructions)
          ? body.trainingInstructions.slice(0, 30)
          : [],
        recentLogsDigest: Array.isArray(body.recentLogsDigest)
          ? body.recentLogsDigest.map((s) => String(s).slice(0, 400)).slice(0, 6)
          : undefined,
      });

      res.json(response);
    } catch (err: unknown) {
      console.error('Multi-agent chat error:', err);
      const message =
        err instanceof Error ? err.message : 'تعذر إكمال المحادثة مع الوكلاء الذكيين.';
      res.status(500).json({ error: message });
    }
  });

  // Super AI Daily Report Agent (Firm & Trainees, under Firm Owner Supervision)
  app.post('/api/agents/daily-report', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body as Partial<DailyReportActivityPayload>;
      const validTones = new Set(['executive', 'detailed', 'supervisory']);
      const validFocus = new Set([
        'all',
        'cases_and_hearings',
        'trainees',
        'deadlines_and_risks',
        'financials',
      ]);

      const firmName = typeof body.firmName === 'string' ? body.firmName.trim().slice(0, 200) : '';
      const reportDate =
        typeof body.reportDate === 'string' ? body.reportDate.trim().slice(0, 20) : '';

      if (!firmName || !reportDate) {
        res.status(400).json({ error: 'بيانات المكتب وتاريخ التقرير اليومي مطلوبة.' });
        return;
      }

      const safeList = (arr: unknown, max = 35, maxLen = 500): string[] =>
        Array.isArray(arr)
          ? arr
              .map((item) => String(item ?? '').trim().slice(0, maxLen))
              .filter(Boolean)
              .slice(0, max)
          : [];

      const safeTrainees = Array.isArray(body.traineeProfiles)
        ? body.traineeProfiles.slice(0, 25).map((tp) => ({
            uid: String(tp?.uid ?? '').slice(0, 128),
            name: String(tp?.name ?? 'متدرب').slice(0, 150),
            roleLabel: String(tp?.roleLabel ?? 'متدرب قانوني').slice(0, 60),
            completedCount: Math.max(0, Number(tp?.completedCount) || 0),
            inProgressCount: Math.max(0, Number(tp?.inProgressCount) || 0),
            submittedCount: Math.max(0, Number(tp?.submittedCount) || 0),
            revisionCount: Math.max(0, Number(tp?.revisionCount) || 0),
            overdueCount: Math.max(0, Number(tp?.overdueCount) || 0),
            casesFollowedCount: Math.max(0, Number(tp?.casesFollowedCount) || 0),
            recentReportsSummary: safeList(tp?.recentReportsSummary, 6, 400),
          }))
        : [];

      const tone =
        typeof body.tone === 'string' && validTones.has(body.tone)
          ? body.tone
          : 'executive';
      const focusArea =
        typeof body.focusArea === 'string' && validFocus.has(body.focusArea)
          ? body.focusArea
          : 'all';

      const payload: DailyReportActivityPayload = {
        firmName,
        firmCity: typeof body.firmCity === 'string' ? body.firmCity.slice(0, 80) : undefined,
        ownerName: typeof body.ownerName === 'string' ? body.ownerName.slice(0, 150) : undefined,
        reportDate,
        tone,
        focusArea,
        includeFinancials: Boolean(body.includeFinancials),
        ownerDirectives:
          typeof body.ownerDirectives === 'string'
            ? body.ownerDirectives.slice(0, 4000)
            : undefined,
        previousReportContent:
          typeof body.previousReportContent === 'string'
            ? body.previousReportContent.slice(0, 6000)
            : undefined,
        previousOwnerReviewNotes:
          typeof body.previousOwnerReviewNotes === 'string'
            ? body.previousOwnerReviewNotes.slice(0, 4000)
            : undefined,
        metrics: body.metrics || {
          reportDate,
          activeCasesCount: 0,
          hearingsTodayCount: 0,
          upcoming48hHearingsCount: 0,
          urgentTasksCount: 0,
          overdueTasksCount: 0,
          completedTasksTodayCount: 0,
          draftsUpdatedTodayCount: 0,
          pendingDraftsCount: 0,
          appointmentsTodayCount: 0,
          auditActionsTodayCount: 0,
          traineesCount: safeTrainees.length,
          traineeTasksAssignedCount: 0,
          traineeTasksSubmittedCount: 0,
          traineeTasksApprovedCount: 0,
          traineeTasksOverdueCount: 0,
          traineeMessagesTodayCount: 0,
          paymentsTodayByCurrency: {},
        },
        activeCasesDigest: safeList(body.activeCasesDigest, 35, 500),
        todayHearingsDigest: safeList(body.todayHearingsDigest, 25, 500),
        upcoming48hHearingsDigest: safeList(body.upcoming48hHearingsDigest, 25, 500),
        todayAppointmentsDigest: safeList(body.todayAppointmentsDigest, 25, 500),
        tasksDigest: safeList(body.tasksDigest, 35, 500),
        draftsDigest: safeList(body.draftsDigest, 25, 500),
        traineeProfiles: safeTrainees,
        traineeMessagesDigest: safeList(body.traineeMessagesDigest, 20, 400),
        workRulesDigest: safeList(body.workRulesDigest, 12, 400),
        auditLogsDigest: safeList(body.auditLogsDigest, 25, 350),
        agentActivityDigest: safeList(body.agentActivityDigest, 15, 350),
        financialDigest: safeList(body.financialDigest, 20, 350),
      };

      const result = await generateSuperDailyReport(payload);
      res.json(result);
    } catch (err: unknown) {
      console.error('Daily report agent error:', err);
      const message =
        err instanceof Error
          ? err.message
          : 'حدث خطأ أثناء تشغيل وكيل التقرير اليومي الذكي.';
      res.status(500).json({ error: message });
    }
  });

  // Owner-Supervised Trainee Evaluation & Capacity Development Agent
  app.post('/api/agents/trainee-evaluate', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const body = (req.body || {}) as Partial<EvaluateTraineePayload>;
      const firmName = String(body.firmName || '').trim();
      const traineeUid = String(body.traineeUid || '').trim();
      const traineeName = String(body.traineeName || '').trim();
      if (!firmName || !traineeUid || !traineeName) {
        res.status(400).json({ error: 'بيانات المكتب والمتدرب مطلوبة لتشغيل وكيل التقييم.' });
        return;
      }

      const safeList = (arr: unknown, maxItems = 25, maxLen = 450): string[] =>
        Array.isArray(arr)
          ? arr
              .slice(0, maxItems)
              .map((item) => String(item ?? '').trim().slice(0, maxLen))
              .filter(Boolean)
          : [];

      const rawMetrics = (body.metrics || {}) as Partial<EvaluateTraineePayload['metrics']>;
      const numMetric = (val: unknown, fallback = 0): number => {
        const n = Number(val);
        return Number.isFinite(n) && n >= 0 ? Math.round(n) : fallback;
      };

      const payload: EvaluateTraineePayload = {
        firmName: firmName.slice(0, 200),
        ownerName: body.ownerName ? String(body.ownerName).trim().slice(0, 150) : undefined,
        periodLabel: String(body.periodLabel || 'الفترة الحالية').trim().slice(0, 120),
        traineeUid: traineeUid.slice(0, 128),
        traineeName: traineeName.slice(0, 150),
        roleLabel: String(body.roleLabel || 'محامٍ متدرب').trim().slice(0, 100),
        metrics: {
          completedTasks: numMetric(rawMetrics.completedTasks),
          inProgressTasks: numMetric(rawMetrics.inProgressTasks),
          submittedTasks: numMetric(rawMetrics.submittedTasks),
          revisionTasks: numMetric(rawMetrics.revisionTasks),
          overdueTasks: numMetric(rawMetrics.overdueTasks),
          casesFollowed: numMetric(rawMetrics.casesFollowed),
          draftsCreated: numMetric(rawMetrics.draftsCreated),
          approvedDrafts: numMetric(rawMetrics.approvedDrafts),
          messagesSent: numMetric(rawMetrics.messagesSent),
          examsCompleted: numMetric(rawMetrics.examsCompleted),
          averageExamPercent:
            typeof rawMetrics.averageExamPercent === 'number' &&
            Number.isFinite(rawMetrics.averageExamPercent)
              ? Math.max(0, Math.min(100, Math.round(rawMetrics.averageExamPercent)))
              : null,
        },
        recentWorkItemsDigest: safeList(body.recentWorkItemsDigest, 25, 450),
        followedCasesDigest: safeList(body.followedCasesDigest, 20, 450),
        draftsDigest: safeList(body.draftsDigest, 20, 450),
        messagesDigest: safeList(body.messagesDigest, 20, 400),
        examsDigest: safeList(body.examsDigest, 12, 450),
        workRulesDigest: safeList(body.workRulesDigest, 12, 400),
        ownerDirectives: body.ownerDirectives
          ? String(body.ownerDirectives).trim().slice(0, 4000)
          : undefined,
        previousOwnerReviewNotes: body.previousOwnerReviewNotes
          ? String(body.previousOwnerReviewNotes).trim().slice(0, 4000)
          : undefined,
        previousReportContent: body.previousReportContent
          ? String(body.previousReportContent).trim().slice(0, 3500)
          : undefined,
      };

      const result = await evaluateTraineeAndBuildPlan(payload);
      res.json(result);
    } catch (err: unknown) {
      console.error('Trainee evaluation agent error:', err);
      const message =
        err instanceof Error ? err.message : 'تعذر تشغيل وكيل تقييم وتأهيل المتدربين.';
      res.status(500).json({ error: message });
    }
  });

  // Owner-Supervised Trainee Legal Exam Generator
  app.post('/api/agents/trainee-exam-generate', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const body = (req.body || {}) as {
        firmName?: string;
        ownerName?: string;
        traineeName?: string;
        topic?: string;
        difficulty?: TraineeExamDifficulty;
        mcqCount?: number;
        scenarioCount?: number;
        ownerDirectives?: string;
        traineeWeaknessesContext?: string[];
        workRulesDigest?: string[];
      };

      const firmName = String(body.firmName || '').trim();
      const traineeName = String(body.traineeName || '').trim();
      const topic = String(body.topic || '').trim();
      if (!firmName || !traineeName || topic.length < 2) {
        res.status(400).json({ error: 'بيانات المكتب والمتدرب ومحور الاختبار مطلوبة.' });
        return;
      }

      const validDifficulties = new Set<TraineeExamDifficulty>([
        'foundational',
        'intermediate',
        'advanced',
      ]);
      const difficulty: TraineeExamDifficulty = validDifficulties.has(
        body.difficulty as TraineeExamDifficulty
      )
        ? (body.difficulty as TraineeExamDifficulty)
        : 'intermediate';

      const mcqCount = Math.max(0, Math.min(8, Math.round(Number(body.mcqCount ?? 4) || 0)));
      const scenarioCount = Math.max(0, Math.min(4, Math.round(Number(body.scenarioCount ?? 2) || 0)));
      if (mcqCount + scenarioCount < 1) {
        res.status(400).json({ error: 'يجب أن يحتوي الاختبار على سؤال واحد على الأقل.' });
        return;
      }

      const result = await generateTraineeExam({
        firmName: firmName.slice(0, 200),
        ownerName: body.ownerName ? String(body.ownerName).trim().slice(0, 150) : undefined,
        traineeName: traineeName.slice(0, 150),
        topic: topic.slice(0, 200),
        difficulty,
        mcqCount,
        scenarioCount,
        ownerDirectives: body.ownerDirectives
          ? String(body.ownerDirectives).trim().slice(0, 4000)
          : undefined,
        traineeWeaknessesContext: Array.isArray(body.traineeWeaknessesContext)
          ? body.traineeWeaknessesContext.slice(0, 10).map((s) => String(s).trim().slice(0, 400)).filter(Boolean)
          : undefined,
        workRulesDigest: Array.isArray(body.workRulesDigest)
          ? body.workRulesDigest.slice(0, 10).map((s) => String(s).trim().slice(0, 400)).filter(Boolean)
          : undefined,
      });

      res.json(result);
    } catch (err: unknown) {
      console.error('Trainee exam generation error:', err);
      const message =
        err instanceof Error ? err.message : 'تعذر إنشاء الاختبار القانوني للمتدرب.';
      res.status(500).json({ error: message });
    }
  });

  // Owner-Supervised Trainee Legal Exam Grader
  app.post('/api/agents/trainee-exam-grade', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const body = (req.body || {}) as {
        firmName?: string;
        traineeName?: string;
        examTitle?: string;
        topic?: string;
        questions?: TraineeExamQuestion[];
        answers?: TraineeExamAnswer[];
        ownerDirectives?: string;
      };

      const examTitle = String(body.examTitle || '').trim();
      const questions = Array.isArray(body.questions) ? body.questions.slice(0, 12) : [];
      const answers = Array.isArray(body.answers) ? body.answers.slice(0, 12) : [];
      if (!examTitle || questions.length === 0) {
        res.status(400).json({ error: 'بيانات الأسئلة وعنوان الاختبار مطلوبة للتصحيح.' });
        return;
      }

      const result = await gradeTraineeExam({
        firmName: String(body.firmName || 'المكتب').trim().slice(0, 200),
        traineeName: String(body.traineeName || 'المتدرب').trim().slice(0, 150),
        examTitle: examTitle.slice(0, 240),
        topic: String(body.topic || 'اختبار قانوني').trim().slice(0, 200),
        questions,
        answers,
        ownerDirectives: body.ownerDirectives
          ? String(body.ownerDirectives).trim().slice(0, 4000)
          : undefined,
      });

      res.json(result);
    } catch (err: unknown) {
      console.error('Trainee exam grading error:', err);
      const message =
        err instanceof Error ? err.message : 'تعذر تصحيح الاختبار عبر الوكيل الذكي.';
      res.status(500).json({ error: message });
    }
  });

  // Owner-Supervised Archive Entry Smart Indexer Agent
  app.post('/api/agents/archive-index', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const body = (req.body || {}) as Partial<IndexArchiveEntryPayload>;
      const firmName = String(body.firmName || '').trim();
      const title = String(body.title || '').trim();
      if (!firmName || title.length < 2) {
        res.status(400).json({ error: 'بيانات المكتب وعنوان العنصر مطلوبة للفهرسة الذكية.' });
        return;
      }

      const validSources = new Set<IndexArchiveEntryPayload['sourceType']>([
        'manual',
        'case',
        'draft',
        'poa',
        'consultation',
        'custom_law',
      ]);
      const sourceType: IndexArchiveEntryPayload['sourceType'] = validSources.has(
        body.sourceType as IndexArchiveEntryPayload['sourceType']
      )
        ? (body.sourceType as IndexArchiveEntryPayload['sourceType'])
        : 'manual';

      const safeList = (arr: unknown, maxItems = 30, maxLen = 200): string[] =>
        Array.isArray(arr)
          ? arr
              .slice(0, maxItems)
              .map((s) => String(s ?? '').trim().slice(0, maxLen))
              .filter(Boolean)
          : [];

      const result = await indexArchiveEntryWithAi({
        firmName: firmName.slice(0, 200),
        ownerName: body.ownerName ? String(body.ownerName).trim().slice(0, 150) : undefined,
        title: title.slice(0, 250),
        sourceType,
        rawTextSnippet: body.rawTextSnippet
          ? String(body.rawTextSnippet).trim().slice(0, 5000)
          : undefined,
        caseNumber: body.caseNumber ? String(body.caseNumber).trim().slice(0, 80) : undefined,
        clientName: body.clientName ? String(body.clientName).trim().slice(0, 200) : undefined,
        documentDate: body.documentDate ? String(body.documentDate).trim().slice(0, 40) : undefined,
        existingFolderPaths: safeList(body.existingFolderPaths, 25, 200),
        existingArchiveCodes: safeList(body.existingArchiveCodes, 40, 60),
        suggestedNextCode: String(body.suggestedNextCode || 'ARCH-2025-0001')
          .trim()
          .slice(0, 60),
        ownerDirectives: body.ownerDirectives
          ? String(body.ownerDirectives).trim().slice(0, 2000)
          : undefined,
      });

      res.json(result);
    } catch (err: unknown) {
      console.error('Archive indexing agent error:', err);
      const message =
        err instanceof Error ? err.message : 'تعذر تشغيل وكيل فهرسة الأرشيف.';
      res.status(500).json({ error: message });
    }
  });

  // Owner-Supervised Archive & Knowledge Section Curator Agent
  app.post('/api/agents/archive-organize', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const body = (req.body || {}) as Partial<AuditKnowledgePayload>;
      const firmName = String(body.firmName || '').trim();
      if (!firmName) {
        res.status(400).json({ error: 'اسم المكتب مطلوب لتشغيل وكيل الأرشيف والمعرفة.' });
        return;
      }

      const validScopes = new Set<ArchiveSupervisionScope>([
        'full_knowledge_and_archive',
        'archive_indexing',
        'laws_and_precedents',
        'consultations_and_drafts',
      ]);
      const scope: ArchiveSupervisionScope = validScopes.has(
        body.scope as ArchiveSupervisionScope
      )
        ? (body.scope as ArchiveSupervisionScope)
        : 'full_knowledge_and_archive';

      const numMetric = (v: unknown): number => {
        const n = Number(v);
        return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
      };
      const rawMetrics = (body.metrics || {}) as Partial<AuditKnowledgePayload['metrics']>;

      const result = await auditAndOrganizeKnowledgeAndArchive({
        firmName: firmName.slice(0, 200),
        ownerName: body.ownerName ? String(body.ownerName).trim().slice(0, 150) : undefined,
        scope,
        metrics: {
          totalArchiveItems: numMetric(rawMetrics.totalArchiveItems),
          approvedArchiveItems: numMetric(rawMetrics.approvedArchiveItems),
          needsReorgItems: numMetric(rawMetrics.needsReorgItems),
          unarchivedClosedCases: numMetric(rawMetrics.unarchivedClosedCases),
          unarchivedApprovedDrafts: numMetric(rawMetrics.unarchivedApprovedDrafts),
          customLawsCount: numMetric(rawMetrics.customLawsCount),
          builtInLawsCount: numMetric(rawMetrics.builtInLawsCount),
          precedentsCount: numMetric(rawMetrics.precedentsCount),
          consultationsCount: numMetric(rawMetrics.consultationsCount),
          poasCount: numMetric(rawMetrics.poasCount),
        },
        archiveItemsDigest: Array.isArray(body.archiveItemsDigest)
          ? body.archiveItemsDigest.slice(0, 30)
          : [],
        unarchivedClosedCasesDigest: Array.isArray(body.unarchivedClosedCasesDigest)
          ? body.unarchivedClosedCasesDigest.slice(0, 20)
          : [],
        unarchivedApprovedDraftsDigest: Array.isArray(body.unarchivedApprovedDraftsDigest)
          ? body.unarchivedApprovedDraftsDigest.slice(0, 20)
          : [],
        customLawsDigest: Array.isArray(body.customLawsDigest)
          ? body.customLawsDigest.slice(0, 20)
          : [],
        consultationsDigest: Array.isArray(body.consultationsDigest)
          ? body.consultationsDigest.slice(0, 20)
          : [],
        poasDigest: Array.isArray(body.poasDigest) ? body.poasDigest.slice(0, 15) : [],
        precedentsSummary: String(body.precedentsSummary || '').slice(0, 1000),
        ownerDirectives: body.ownerDirectives
          ? String(body.ownerDirectives).trim().slice(0, 4000)
          : undefined,
        previousOwnerReviewNotes: body.previousOwnerReviewNotes
          ? String(body.previousOwnerReviewNotes).trim().slice(0, 4000)
          : undefined,
        previousReportContent: body.previousReportContent
          ? String(body.previousReportContent).trim().slice(0, 3000)
          : undefined,
      });

      res.json(result);
    } catch (err: unknown) {
      console.error('Archive curator agent error:', err);
      const message =
        err instanceof Error ? err.message : 'تعذر تشغيل وكيل الأرشيف والمعرفة القانونية.';
      res.status(500).json({ error: message });
    }
  });

  // Extract & Distill Agent Training Material (Prompt, Image, PDF, Word .docx, or Audio)
  app.post('/api/agents/train', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body as {
        targetAgentId?: AgentId | 'all';
        title?: string;
        promptInstruction?: string;
        fileBase64?: string;
        fileMimeType?: string;
        fileName?: string;
      };

      const validTarget =
        body.targetAgentId === 'all' ||
        (body.targetAgentId && AGENT_CATALOG.some((a) => a.id === body.targetAgentId));
      if (!validTarget || !body.targetAgentId) {
        res.status(400).json({ error: 'الوكيل المستهدف للتدريب غير صالح.' });
        return;
      }

      if (!body.title || typeof body.title !== 'string' || body.title.trim().length < 2) {
        res.status(400).json({ error: 'يرجى إدخال عنوان واضح لمادة التدريب.' });
        return;
      }

      const hasPrompt =
        typeof body.promptInstruction === 'string' && body.promptInstruction.trim().length > 0;
      const hasFile = typeof body.fileBase64 === 'string' && body.fileBase64.trim().length > 0;
      if (!hasPrompt && !hasFile) {
        res.status(400).json({
          error: 'يرجى إدخال تعليمات البرومبت أو إرفاق ملف (صورة / PDF / Word / صوت).',
        });
        return;
      }

      const distilled = await distillAgentTrainingMaterial({
        targetAgentId: body.targetAgentId,
        title: body.title.trim().slice(0, 200),
        promptInstruction:
          typeof body.promptInstruction === 'string'
            ? body.promptInstruction.trim().slice(0, 8000)
            : '',
        fileBase64: hasFile ? body.fileBase64 : undefined,
        fileMimeType: typeof body.fileMimeType === 'string' ? body.fileMimeType : undefined,
        fileName: typeof body.fileName === 'string' ? body.fileName.slice(0, 250) : undefined,
      });

      res.json(distilled);
    } catch (err: unknown) {
      console.error('Agent training extraction error:', err);
      const message =
        err instanceof Error ? err.message : 'تعذر تحليل واستخلاص مادة تدريب الوكيل.';
      res.status(500).json({ error: message });
    }
  });

  // Multimodal Letterhead & Footer AI Parser (Prompt, Image, Word .docx, PDF, or Audio)
  app.post('/api/letterhead/parse', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body as {
        prompt?: string;
        fileBase64?: string;
        fileMimeType?: string;
        fileName?: string;
        currentSettings?: LetterheadCurrentSettings;
      };

      const hasPrompt = typeof body.prompt === 'string' && body.prompt.trim().length > 0;
      const hasFile = typeof body.fileBase64 === 'string' && body.fileBase64.trim().length > 0;
      if (!hasPrompt && !hasFile) {
        res.status(400).json({
          error: 'يرجى كتابة برومبت أو إرفاق ملف (صورة / Word / PDF / تسجيل صوتي).',
        });
        return;
      }

      const result = await parseLetterheadFromInput({
        prompt: typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 6000) : '',
        fileBase64: hasFile ? body.fileBase64 : undefined,
        fileMimeType: typeof body.fileMimeType === 'string' ? body.fileMimeType : undefined,
        fileName: typeof body.fileName === 'string' ? body.fileName.slice(0, 250) : undefined,
        currentSettings: body.currentSettings,
      });

      res.json(result);
    } catch (err: unknown) {
      console.error('Letterhead parse error:', err);
      const message =
        err instanceof Error ? err.message : 'تعذر استخراج أو تحديث بيانات الترويسة والتذييل.';
      res.status(500).json({ error: message });
    }
  });

  // Case Document Extractor (Word .docx, ZIP Archives, PDF, Images OCR, Text)
  app.post(
    '/api/cases/extract-document',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res) => {
      try {
        const body = req.body as {
          fileBase64?: string;
          fileMimeType?: string;
          fileName?: string;
          autoClassify?: boolean;
          title?: string;
          caseType?: string;
          court?: string;
        };

        if (!body.fileBase64 || typeof body.fileBase64 !== 'string' || !body.fileName) {
          res.status(400).json({ error: 'يرجى إرفاق ملف صالح واسم الملف للاستخراج.' });
          return;
        }

        const result = await extractCaseDocumentContent({
          fileBase64: body.fileBase64,
          fileMimeType: typeof body.fileMimeType === 'string' ? body.fileMimeType : undefined,
          fileName: String(body.fileName).slice(0, 250),
          autoClassify: body.autoClassify !== false,
          title: typeof body.title === 'string' ? body.title.slice(0, 200) : undefined,
          caseType: typeof body.caseType === 'string' ? body.caseType.slice(0, 80) : undefined,
          court: typeof body.court === 'string' ? body.court.slice(0, 150) : undefined,
        });

        res.json(result);
      } catch (err: unknown) {
        console.error('Case document extraction error:', err);
        const message =
          err instanceof Error ? err.message : 'تعذر قراءة أو استخراج النص من المستند المرفق.';
        res.status(500).json({ error: message });
      }
    }
  );

  // Word (.docx) Supplement Visual Preview Endpoint
  app.post(
    '/api/cases/preview-docx',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res) => {
      try {
        const body = req.body as {
          fileBase64?: string;
          fileName?: string;
        };

        if (!body.fileBase64 || typeof body.fileBase64 !== 'string') {
          res.status(400).json({ error: 'بيانات ملف Word غير صالحة.' });
          return;
        }

        const html = await renderDocxToPreviewHtml(body.fileBase64, body.fileName);
        res.json({ html });
      } catch (err: unknown) {
        console.error('Word preview error:', err);
        const message =
          err instanceof Error ? err.message : 'تعذر تجهيز المعاينة البصرية لملف Word.';
        res.status(500).json({ error: message });
      }
    }
  );

  // Case Document AI Classification & Legal Entity Extraction
  app.post(
    '/api/cases/classify-document',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res) => {
      try {
        const body = req.body as {
          text?: string;
          title?: string;
          fileName?: string;
          caseType?: string;
          court?: string;
        };

        const text = typeof body.text === 'string' ? body.text.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const fileName = typeof body.fileName === 'string' ? body.fileName.trim() : '';

        if (!text && !title && !fileName) {
          res.status(400).json({ error: 'يرجى إدخال نص المستند أو عنوانه للتصنيف الآلي.' });
          return;
        }

        const classification = await classifyCaseDocumentWithAi({
          text,
          title,
          fileName,
          caseType: typeof body.caseType === 'string' ? body.caseType.slice(0, 80) : undefined,
          court: typeof body.court === 'string' ? body.court.slice(0, 150) : undefined,
        });

        res.json({ classification });
      } catch (err: unknown) {
        console.error('Case document classification error:', err);
        const message =
          err instanceof Error ? err.message : 'تعذر تصنيف المستند بالذكاء الاصطناعي حالياً.';
        res.status(500).json({ error: message });
      }
    }
  );

  // Real DOCX Export Endpoint
  app.post('/api/export/docx', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body as {
        title?: string;
        docType?: string;
        firmName?: string;
        firmSubtitle?: string;
        footerNote?: string;
        stampText?: string;
        logoBase64?: string;
        fontFamily?: string;
        bodyFontSize?: string;
        lineSpacing?: string;
        logoPosition?: string;
        logoSize?: string;
        headerRightText?: string;
        headerLeftText?: string;
        headerDivider?: string;
        accentColor?: string;
        pageBorder?: string;
        pageBorderColor?: string;
        pageBorderWidth?: string;
        showBasmala?: boolean;
        basmalaText?: string;
        showRefDateBar?: boolean;
        refNumber?: string;
        attachmentsCount?: string;
        showPageNumbers?: boolean;
        showDateInHeader?: boolean;
        watermarkText?: string;
        showSignatureLines?: boolean;
        signatureRightLabel?: string;
        signatureLeftLabel?: string;
        status?: 'draft' | 'approved';
        statusLabel?: string;
        hideDraftBanner?: boolean;
        summaryRows?: Array<{ label?: string; value?: string }>;
        tableColumns?: string[];
        tableRows?: string[][];
        version?: number;
        content?: string;
        citations?: string[];
      };

      if (!body.title || !body.content) {
        res.status(400).json({ error: 'العنوان والمحتوى مطلوبان للتصدير.' });
        return;
      }

      const validFonts = ['amiri', 'cairo', 'tajawal', 'ibm_plex', 'traditional'] as const;
      const validSizes = ['compact', 'normal', 'large'] as const;
      const validSpacings = ['normal', 'relaxed', 'loose'] as const;
      const validLogoPos = ['right', 'center', 'left'] as const;
      const validLogoSizes = ['sm', 'md', 'lg'] as const;
      const validDividers = ['single', 'double', 'none'] as const;
      const validColors = ['amber', 'navy', 'emerald', 'burgundy', 'slate'] as const;
      const validBorders = ['none', 'single', 'double', 'ornate', 'thick_thin', 'dashed'] as const;
      const validBorderWidths = ['thin', 'medium', 'thick'] as const;

      const pick = <T extends string>(val: unknown, allowed: readonly T[]): T | undefined =>
        typeof val === 'string' && (allowed as readonly string[]).includes(val) ? (val as T) : undefined;

      const cleanSummaryRows = Array.isArray(body.summaryRows)
        ? body.summaryRows
            .filter((r) => r && typeof r.label === 'string')
            .slice(0, 30)
            .map((r) => ({
              label: String(r.label).slice(0, 120),
              value: String(r.value || '—').slice(0, 500),
            }))
        : undefined;

      const cleanTableColumns = Array.isArray(body.tableColumns)
        ? body.tableColumns.slice(0, 12).map((c) => String(c || '').slice(0, 120))
        : undefined;

      const cleanTableRows = Array.isArray(body.tableRows)
        ? body.tableRows
            .filter((r) => Array.isArray(r))
            .slice(0, 200)
            .map((r) => r.slice(0, 12).map((cell) => String(cell ?? '—').slice(0, 800)))
        : undefined;

      const buffer = await generateLegalDocxBuffer({
        title: String(body.title).slice(0, 200),
        docType: String(body.docType || 'محرر قانوني').slice(0, 80),
        firmName: String(body.firmName || 'مكتب محاماة').slice(0, 150),
        ...(body.firmSubtitle ? { firmSubtitle: String(body.firmSubtitle).slice(0, 200) } : {}),
        ...(body.footerNote ? { footerNote: String(body.footerNote).slice(0, 300) } : {}),
        ...(body.stampText ? { stampText: String(body.stampText).slice(0, 150) } : {}),
        ...(typeof body.logoBase64 === 'string' &&
        /^data:image\/(png|jpeg|jpg|webp|gif|bmp);base64,/i.test(body.logoBase64)
          ? { logoBase64: body.logoBase64.slice(0, 4_000_000) }
          : {}),
        fontFamily: pick(body.fontFamily, validFonts),
        bodyFontSize: pick(body.bodyFontSize, validSizes),
        lineSpacing: pick(body.lineSpacing, validSpacings),
        logoPosition: pick(body.logoPosition, validLogoPos),
        logoSize: pick(body.logoSize, validLogoSizes),
        ...(typeof body.headerRightText === 'string'
          ? { headerRightText: body.headerRightText.slice(0, 400) }
          : {}),
        ...(typeof body.headerLeftText === 'string'
          ? { headerLeftText: body.headerLeftText.slice(0, 400) }
          : {}),
        headerDivider: pick(body.headerDivider, validDividers),
        accentColor: pick(body.accentColor, validColors),
        pageBorder: pick(body.pageBorder, validBorders),
        pageBorderColor: pick(body.pageBorderColor, validColors),
        pageBorderWidth: pick(body.pageBorderWidth, validBorderWidths),
        showBasmala: Boolean(body.showBasmala),
        ...(typeof body.basmalaText === 'string'
          ? { basmalaText: body.basmalaText.slice(0, 120) }
          : {}),
        showRefDateBar: Boolean(body.showRefDateBar),
        ...(typeof body.refNumber === 'string' ? { refNumber: body.refNumber.slice(0, 80) } : {}),
        ...(typeof body.attachmentsCount === 'string'
          ? { attachmentsCount: body.attachmentsCount.slice(0, 80) }
          : {}),
        showPageNumbers: body.showPageNumbers !== false,
        showDateInHeader: body.showDateInHeader !== false,
        showSignatureLines: Boolean(body.showSignatureLines),
        ...(typeof body.signatureRightLabel === 'string'
          ? { signatureRightLabel: body.signatureRightLabel.slice(0, 100) }
          : {}),
        ...(typeof body.signatureLeftLabel === 'string'
          ? { signatureLeftLabel: body.signatureLeftLabel.slice(0, 100) }
          : {}),
        status: body.status === 'approved' ? 'approved' : 'draft',
        ...(body.statusLabel ? { statusLabel: String(body.statusLabel).slice(0, 200) } : {}),
        hideDraftBanner: Boolean(body.hideDraftBanner),
        ...(cleanSummaryRows && cleanSummaryRows.length > 0 ? { summaryRows: cleanSummaryRows } : {}),
        ...(cleanTableColumns && cleanTableColumns.length > 0 && cleanTableRows && cleanTableRows.length > 0
          ? { tableColumns: cleanTableColumns, tableRows: cleanTableRows }
          : {}),
        version: typeof body.version === 'number' ? body.version : 1,
        content: String(body.content).slice(0, 60000),
        citations: Array.isArray(body.citations) ? body.citations.map(String).slice(0, 20) : [],
      });

      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      );
      res.setHeader('Content-Disposition', 'attachment; filename="legal-document.docx"');
      res.send(buffer);
    } catch (err) {
      console.error('DOCX export error:', err);
      res.status(500).json({ error: 'تعذر إنشاء ملف Word.' });
    }
  });

  // Direct Developer Feedback / Support Messaging Endpoint
  app.post(
    '/api/support/developer-message',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res) => {
      try {
        const body = req.body as {
          messageType?: string;
          priority?: string;
          moduleArea?: string;
          subject?: string;
          message?: string;
          replyChannel?: string;
          replyContact?: string;
          firmId?: string;
          firmName?: string;
          diagnosticsSummary?: string;
        };

        const subject = typeof body.subject === 'string' ? body.subject.trim().slice(0, 200) : '';
        const message = typeof body.message === 'string' ? body.message.trim().slice(0, 4000) : '';

        if (subject.length < 3 || message.length < 5) {
          res.status(400).json({ error: 'يرجى إدخال عنوان ووصف واضحين للرسالة الموجهة للمطور.' });
          return;
        }

        const referenceId = `DEV-${Date.now().toString(36).toUpperCase().slice(-6)}`;
        const receivedAt = new Date().toISOString();
        const senderUid = req.user?.uid || 'unknown';
        const senderEmail = req.user?.email || '';

        console.info(
          `[DeveloperMessage] ref=${referenceId} type=${String(body.messageType || 'general').slice(0, 40)} priority=${String(body.priority || 'normal').slice(0, 20)} area=${String(body.moduleArea || 'general').slice(0, 60)} firm=${String(body.firmId || '').slice(0, 60)} uid=${senderUid}`
        );

        res.json({
          ok: true,
          referenceId,
          receivedAt,
          senderEmail,
          statusLabel: 'تم تسليم الرسالة إلى سجل مطور التطبيق بنجاح',
        });
      } catch (err) {
        console.error('Developer message endpoint error:', err);
        res.status(500).json({ error: 'تعذر إرسال الرسالة إلى المطور حالياً.' });
      }
    }
  );

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Yemeni Legal Assistant server running on port ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
