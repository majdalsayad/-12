import React, { useEffect, useState } from 'react';
import { Archive, Award, BrainCircuit, FileBarChart2, MessagesSquare } from 'lucide-react';
import { MultiAgentStudio } from './MultiAgentStudio.tsx';
import { AgentChatStudio } from './AgentChatStudio.tsx';
import { DailyReportAgentView } from './DailyReportAgentView.tsx';
import { TraineeMentorAgentView } from './TraineeMentorAgentView.tsx';
import { ArchiveCuratorAgentView } from './ArchiveCuratorAgentView.tsx';
import type { DraftingEditorSeed } from './DraftingStudioHub.tsx';
import type { FirmCaseScheduleBundle } from '../services/firmService.ts';
import type {
  AgentId,
  AgentTrainingEntry,
  FeePayment,
  Firm,
  FirmMember,
  LegalAppointment,
  LegalCase,
  LegalDraft,
  YemeniLegislation,
} from '../types/legal.ts';

export type AiStudioHubSubTab =
  | 'agents'
  | 'chat'
  | 'daily_report'
  | 'trainee_mentor'
  | 'archive_curator';

interface AiStudioHubViewProps {
  initialSubTab?: AiStudioHubSubTab;
  firm: Firm;
  currentMember: FirmMember;
  userEmail: string;
  cases: LegalCase[];
  drafts: LegalDraft[];
  appointments: LegalAppointment[];
  caseSchedules: FirmCaseScheduleBundle;
  feePayments: FeePayment[];
  customLaws: YemeniLegislation[];
  agentTrainings: AgentTrainingEntry[];
  onRefreshTrainings: () => Promise<void>;
  onSendOutputToEditor: (seed: DraftingEditorSeed) => void;
  onOpenArchiveRegistry?: () => void;
}

export const AiStudioHubView: React.FC<AiStudioHubViewProps> = ({
  initialSubTab = 'agents',
  firm,
  currentMember,
  userEmail,
  cases,
  drafts,
  appointments,
  caseSchedules,
  feePayments,
  customLaws,
  agentTrainings,
  onRefreshTrainings,
  onSendOutputToEditor,
  onOpenArchiveRegistry,
}) => {
  const [subTab, setSubTab] = useState<AiStudioHubSubTab>(initialSubTab);
  const [chatFocusRequest, setChatFocusRequest] = useState<{
    agentId: AgentId;
    nonce: number;
  } | null>(null);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  const handleOpenAgentChat = (agentId: AgentId) => {
    setChatFocusRequest({ agentId, nonce: Date.now() });
    setSubTab('chat');
  };

  return (
    <div dir="rtl" className="space-y-6 animate-view-enter">
      {/* Unified AI Legal Studio Header with Underline Tabs */}
      <div className="bg-white dark:bg-[#111a26] border border-slate-200/90 dark:border-[#1f2b3d] rounded-2xl overflow-hidden">
        <div className="px-5 sm:px-6 pt-5 pb-4 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-lg sm:text-xl font-bold text-[#0f1d2e] dark:text-slate-100">
              مركز الذكاء القانوني
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              عشرة وكلاء قانونيين متخصصين وتدريبهم على نهج مكتبك، مع الوكلاء الإشرافيين للتقرير اليومي وتقييم المتدربين والأرشيف والمعرفة تحت إشراف مالك المكتب.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs shrink-0">
            <div>
              <span className="text-slate-500 dark:text-slate-400 block text-[11px]">وكلاء متخصصون</span>
              <span className="text-lg font-bold font-mono-num text-[#0f1d2e] dark:text-slate-100">
                10
              </span>
            </div>
            <div className="h-7 w-px bg-slate-200 dark:bg-[#1f2b3d] hidden sm:block" />
            <div>
              <span className="text-slate-500 dark:text-slate-400 block text-[11px]">إرشادات تدريب</span>
              <span className="text-lg font-bold font-mono-num text-[#9e6f21] dark:text-[#d4a14d]">
                {agentTrainings.length}
              </span>
            </div>
            <div className="h-7 w-px bg-slate-200 dark:bg-[#1f2b3d] hidden sm:block" />
            <div>
              <span className="text-slate-500 dark:text-slate-400 block text-[11px]">قضايا متاحة</span>
              <span className="text-lg font-bold font-mono-num text-[#0f1d2e] dark:text-slate-100">
                {cases.length}
              </span>
            </div>
          </div>
        </div>

        <div className="px-5 sm:px-6 border-t border-slate-100 dark:border-[#1f2b3d] flex items-center gap-1 overflow-x-auto">
          <button
            type="button"
            onClick={() => setSubTab('agents')}
            className={`px-4 py-3 text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
              subTab === 'agents'
                ? 'border-[#9e6f21] dark:border-[#d4a14d] text-[#0f1d2e] dark:text-white'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <BrainCircuit className="w-4 h-4 shrink-0" />
            <span>الوكلاء الذكيون والتدريب</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('chat')}
            className={`px-4 py-3 text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
              subTab === 'chat'
                ? 'border-[#9e6f21] dark:border-[#d4a14d] text-[#0f1d2e] dark:text-white'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <MessagesSquare className="w-4 h-4 shrink-0" />
            <span>الدردشة وتطوير الوكلاء</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('daily_report')}
            className={`px-4 py-3 text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
              subTab === 'daily_report'
                ? 'border-[#9e6f21] dark:border-[#d4a14d] text-[#0f1d2e] dark:text-white'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <FileBarChart2 className="w-4 h-4 shrink-0" />
            <span>وكيل التقرير اليومي</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('trainee_mentor')}
            className={`px-4 py-3 text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
              subTab === 'trainee_mentor'
                ? 'border-[#9e6f21] dark:border-[#d4a14d] text-[#0f1d2e] dark:text-white'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Award className="w-4 h-4 shrink-0" />
            <span>وكيل تقييم المتدربين</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('archive_curator')}
            className={`px-4 py-3 text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
              subTab === 'archive_curator'
                ? 'border-[#9e6f21] dark:border-[#d4a14d] text-[#0f1d2e] dark:text-white'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Archive className="w-4 h-4 shrink-0" />
            <span>وكيل الأرشيف والمعرفة</span>
          </button>
        </div>
      </div>

      {subTab === 'agents' && (
        <MultiAgentStudio
          firmId={firm.id}
          firm={firm}
          currentMember={currentMember}
          cases={cases}
          customLaws={customLaws}
          agentTrainings={agentTrainings}
          onRefreshTrainings={onRefreshTrainings}
          onSendOutputToEditor={onSendOutputToEditor}
          onOpenDailyReportAgent={() => setSubTab('daily_report')}
          onOpenTraineeMentorAgent={() => setSubTab('trainee_mentor')}
          onOpenArchiveCuratorAgent={() => setSubTab('archive_curator')}
          onOpenAgentChat={handleOpenAgentChat}
        />
      )}

      {subTab === 'chat' && (
        <AgentChatStudio
          firm={firm}
          currentMember={currentMember}
          userEmail={userEmail}
          cases={cases}
          agentTrainings={agentTrainings}
          onRefreshTrainings={onRefreshTrainings}
          onSendOutputToEditor={onSendOutputToEditor}
          initialAgentId={chatFocusRequest?.agentId}
          focusNonce={chatFocusRequest?.nonce}
        />
      )}

      {subTab === 'daily_report' && (
        <DailyReportAgentView
          firm={firm}
          currentMember={currentMember}
          userEmail={userEmail}
          cases={cases}
          drafts={drafts}
          appointments={appointments}
          caseSchedules={caseSchedules}
          feePayments={feePayments}
          onSendOutputToEditor={onSendOutputToEditor}
        />
      )}

      {subTab === 'trainee_mentor' && (
        <TraineeMentorAgentView
          firm={firm}
          currentMember={currentMember}
          userEmail={userEmail}
          cases={cases}
          drafts={drafts}
          appointments={appointments}
          onSendOutputToEditor={onSendOutputToEditor}
        />
      )}

      {subTab === 'archive_curator' && (
        <ArchiveCuratorAgentView
          firm={firm}
          currentMember={currentMember}
          userEmail={userEmail}
          cases={cases}
          drafts={drafts}
          customLaws={customLaws}
          onOpenArchiveRegistry={onOpenArchiveRegistry}
          onSendOutputToEditor={onSendOutputToEditor}
        />
      )}
    </div>
  );
};
