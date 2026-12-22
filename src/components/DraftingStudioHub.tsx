import React, { useEffect, useMemo, useState } from 'react';
import {
  FilePenLine,
  FileSignature,
  GitCompareArrows,
  ListChecks,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import { DraftEditorView } from './DraftEditorView.tsx';
import { InteractiveDraftWizardView } from './InteractiveDraftWizardView.tsx';
import { ContractBuilderView } from './ContractBuilderView.tsx';
import { DocumentDiffView } from './DocumentDiffView.tsx';
import type {
  AgentTrainingEntry,
  ClientRecord,
  CustomClause,
  Firm,
  FirmMember,
  LegalCase,
  LegalDraft,
  YemeniLegislation,
} from '../types/legal.ts';

export type DraftingStudioSubTab = 'editor' | 'wizard' | 'contracts' | 'diff';

export interface DraftingEditorSeed {
  title: string;
  content: string;
  caseId?: string;
  citation?: string;
  citations?: string[];
}

interface DraftingStudioHubProps {
  initialSubTab?: DraftingStudioSubTab;
  firm: Firm;
  currentMember: FirmMember;
  clients: ClientRecord[];
  cases: LegalCase[];
  drafts: LegalDraft[];
  customLaws: YemeniLegislation[];
  customClauses: CustomClause[];
  agentTrainings: AgentTrainingEntry[];
  editorSeed: DraftingEditorSeed | null;
  onUpdateEditorSeed: (seed: DraftingEditorSeed | null) => void;
  onNavigateToAgents: () => void;
  onRefresh: () => Promise<void>;
  isFocusMode?: boolean;
  onToggleFocusMode?: () => void;
}

export const DraftingStudioHub: React.FC<DraftingStudioHubProps> = ({
  initialSubTab = 'editor',
  firm,
  currentMember,
  clients,
  cases,
  drafts,
  customLaws,
  customClauses,
  agentTrainings,
  editorSeed,
  onUpdateEditorSeed,
  onNavigateToAgents,
  onRefresh,
  isFocusMode = false,
  onToggleFocusMode,
}) => {
  const [subTab, setSubTab] = useState<DraftingStudioSubTab>(initialSubTab);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  const stats = useMemo(() => {
    const pending = drafts.filter((d) => d.status === 'draft').length;
    const approved = drafts.filter((d) => d.status === 'approved').length;
    return {
      totalDrafts: drafts.length,
      pending,
      approved,
      clauses: customClauses.length,
    };
  }, [drafts, customClauses.length]);

  const openSeedInEditor = (seed: DraftingEditorSeed) => {
    onUpdateEditorSeed(seed);
    setSubTab('editor');
  };

  return (
    <div dir="rtl" className="space-y-6 animate-view-enter">
      {/* Unified Drafting Studio Header & Underline Tabs */}
      <div className="bg-white dark:bg-[#111a26] border border-slate-200/90 dark:border-[#1f2b3d] rounded-2xl overflow-hidden">
        <div className="px-5 sm:px-6 pt-5 pb-4 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-lg sm:text-xl font-bold text-[#0f1d2e] dark:text-slate-100">
              استوديو الصياغة والعقود
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              محرر العرائض الرسمي، المعالج التفاعلي، مولد العقود، والمقارنة القانونية للإصدارات في مساحة واحدة.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs shrink-0">
            <div>
              <span className="text-slate-500 dark:text-slate-400 block text-[11px]">إجمالي المحررات</span>
              <span className="text-lg font-bold font-mono-num text-[#0f1d2e] dark:text-slate-100">
                {stats.totalDrafts}
              </span>
            </div>
            <div className="h-7 w-px bg-slate-200 dark:bg-[#1f2b3d] hidden sm:block" />
            <div>
              <span className="text-slate-500 dark:text-slate-400 block text-[11px]">بانتظار الاعتماد</span>
              <span
                className={`text-lg font-bold font-mono-num ${
                  stats.pending > 0
                    ? 'text-[#9e6f21] dark:text-[#d4a14d]'
                    : 'text-[#0f1d2e] dark:text-slate-100'
                }`}
              >
                {stats.pending}
              </span>
            </div>
            <div className="h-7 w-px bg-slate-200 dark:bg-[#1f2b3d] hidden sm:block" />
            <div>
              <span className="text-slate-500 dark:text-slate-400 block text-[11px]">محررات معتمدة</span>
              <span className="text-lg font-bold font-mono-num text-emerald-700 dark:text-emerald-400">
                {stats.approved}
              </span>
            </div>
            <div className="h-7 w-px bg-slate-200 dark:bg-[#1f2b3d] hidden sm:block" />
            <div>
              <span className="text-slate-500 dark:text-slate-400 block text-[11px]">بنود محفوظة</span>
              <span className="text-lg font-bold font-mono-num text-[#0f1d2e] dark:text-slate-100">
                {stats.clauses}
              </span>
            </div>
          </div>
        </div>

        {/* Underline Sub-Tab Navigation + Focus Mode Toggle */}
        <div className="px-5 sm:px-6 border-t border-slate-100 dark:border-[#1f2b3d] flex items-center justify-between gap-3">
          <div className="flex items-center gap-1 overflow-x-auto">
            <button
              type="button"
              onClick={() => setSubTab('editor')}
              className={`px-4 py-3 text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                subTab === 'editor'
                  ? 'border-[#9e6f21] dark:border-[#d4a14d] text-[#0f1d2e] dark:text-white'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <FilePenLine className="w-4 h-4 shrink-0" />
              <span>محرر العرائض</span>
              {stats.pending > 0 && (
                <span className="font-mono-num text-[11px] opacity-75">{stats.pending}</span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setSubTab('wizard')}
              className={`px-4 py-3 text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                subTab === 'wizard'
                  ? 'border-[#9e6f21] dark:border-[#d4a14d] text-[#0f1d2e] dark:text-white'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <ListChecks className="w-4 h-4 shrink-0" />
              <span>المعالج الذكي</span>
            </button>

            <button
              type="button"
              onClick={() => setSubTab('contracts')}
              className={`px-4 py-3 text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                subTab === 'contracts'
                  ? 'border-[#9e6f21] dark:border-[#d4a14d] text-[#0f1d2e] dark:text-white'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <FileSignature className="w-4 h-4 shrink-0" />
              <span>مولد العقود</span>
            </button>

            <button
              type="button"
              onClick={() => setSubTab('diff')}
              className={`px-4 py-3 text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                subTab === 'diff'
                  ? 'border-[#9e6f21] dark:border-[#d4a14d] text-[#0f1d2e] dark:text-white'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <GitCompareArrows className="w-4 h-4 shrink-0" />
              <span>المقارنة الذكية</span>
            </button>
          </div>

          {onToggleFocusMode && (
            <button
              type="button"
              onClick={onToggleFocusMode}
              title={isFocusMode ? 'إنهاء وضع التركيز وإظهار القائمة' : 'وضع التركيز الكامل للصياغة'}
              className="hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 my-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-[#1f2b3d] rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors whitespace-nowrap shrink-0"
            >
              {isFocusMode ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5 text-[#9e6f21] dark:text-[#d4a14d]" />
                  <span>إظهار القائمة</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-3.5 h-3.5 text-[#9e6f21] dark:text-[#d4a14d]" />
                  <span>وضع التركيز</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Active Sub-View */}
      {subTab === 'editor' && (
        <DraftEditorView
          firm={firm}
          currentMember={currentMember}
          clients={clients}
          cases={cases}
          drafts={drafts}
          customLaws={customLaws}
          customClauses={customClauses}
          initialDraftSeed={editorSeed}
          agentTrainings={agentTrainings}
          onNavigateToAgents={onNavigateToAgents}
          onRefresh={onRefresh}
        />
      )}

      {subTab === 'wizard' && (
        <InteractiveDraftWizardView
          firm={firm}
          clients={clients}
          onSendToDrafts={(title, content) => openSeedInEditor({ title, content })}
        />
      )}

      {subTab === 'contracts' && (
        <ContractBuilderView
          firm={firm}
          currentMember={currentMember}
          clients={clients}
          cases={cases}
          customLaws={customLaws}
          agentTrainings={agentTrainings}
          onNavigateToAgents={onNavigateToAgents}
          onRefresh={onRefresh}
          onSendToEditor={(seed) => openSeedInEditor(seed)}
        />
      )}

      {subTab === 'diff' && (
        <DocumentDiffView
          firm={firm}
          drafts={drafts}
          agentTrainings={agentTrainings}
          onSendToDraftEditor={(seed) => openSeedInEditor(seed)}
        />
      )}
    </div>
  );
};
