import React, { useEffect, useState } from 'react';
import { Archive, Gavel, Library, MessageSquareQuote, Sparkles } from 'lucide-react';
import { YEMENI_LEGISLATION_LIBRARY } from '../data/yemeniLaws.ts';
import { SUPREME_COURT_PRECEDENTS } from '../data/judicialPrecedents.ts';
import { LegalLibraryView } from './LegalLibraryView.tsx';
import { JudicialPrecedentsView } from './JudicialPrecedentsView.tsx';
import { ConsultationsLibraryView } from './ConsultationsLibraryView.tsx';
import { LegalArchiveView } from './LegalArchiveView.tsx';
import type { DraftingEditorSeed } from './DraftingStudioHub.tsx';
import type {
  ClientRecord,
  Firm,
  FirmMember,
  LegalCase,
  LegalDraft,
  LegalSearchResult,
  PowerOfAttorney,
  YemeniLegislation,
} from '../types/legal.ts';

export type KnowledgeHubSubTab = 'library' | 'precedents' | 'consultations' | 'archive';

interface KnowledgeHubViewProps {
  initialSubTab?: KnowledgeHubSubTab;
  firm: Firm;
  currentMember: FirmMember;
  clients: ClientRecord[];
  cases: LegalCase[];
  customLaws: YemeniLegislation[];
  drafts?: LegalDraft[];
  powersOfAttorney?: PowerOfAttorney[];
  userEmail?: string;
  initialCitation?: LegalSearchResult | null;
  onClearInitialCitation?: () => void;
  onRefreshCustomLaws: () => Promise<void>;
  onSendToEditor: (seed: DraftingEditorSeed) => void;
  onOpenCase?: (caseId: string) => void;
  onOpenDraftInEditor?: (draft: LegalDraft) => void;
  onOpenArchiveCuratorAgent?: () => void;
}

export const KnowledgeHubView: React.FC<KnowledgeHubViewProps> = ({
  initialSubTab = 'library',
  firm,
  currentMember,
  clients,
  cases,
  customLaws,
  drafts = [],
  powersOfAttorney,
  userEmail,
  initialCitation,
  onClearInitialCitation,
  onRefreshCustomLaws,
  onSendToEditor,
  onOpenCase,
  onOpenDraftInEditor,
  onOpenArchiveCuratorAgent,
}) => {
  const [subTab, setSubTab] = useState<KnowledgeHubSubTab>(initialSubTab);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  const totalLaws = YEMENI_LEGISLATION_LIBRARY.length + customLaws.length;
  const totalPrecedents = SUPREME_COURT_PRECEDENTS.length;
  const closedCasesCount = cases.filter((c) => c.status === 'closed' || c.status === 'archived').length;

  return (
    <div dir="rtl" className="space-y-6 animate-view-enter">
      {/* Unified Legal Knowledge Header with Underline Tabs */}
      <div className="bg-white dark:bg-[#111a26] border border-slate-200/90 dark:border-[#1f2b3d] rounded-2xl overflow-hidden">
        <div className="px-5 sm:px-6 pt-5 pb-4 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-lg sm:text-xl font-bold text-[#0f1d2e] dark:text-slate-100">
              المعرفة القانونية والبحث والأرشيف
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              التشريعات اليمنية، ومبادئ المحكمة العليا، ومكتبة الاستشارات، والأرشيف المنظم بإشراف وكيل الأرشيف والمعرفة.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs shrink-0">
            <div>
              <span className="text-slate-500 dark:text-slate-400 block text-[11px]">تشريعات ولائحة</span>
              <span className="text-lg font-bold font-mono-num text-[#0f1d2e] dark:text-slate-100">
                {totalLaws}
              </span>
            </div>
            <div className="h-7 w-px bg-slate-200 dark:bg-[#1f2b3d] hidden sm:block" />
            <div>
              <span className="text-slate-500 dark:text-slate-400 block text-[11px]">تشريعات المكتب</span>
              <span className="text-lg font-bold font-mono-num text-[#9e6f21] dark:text-[#d4a14d]">
                {customLaws.length}
              </span>
            </div>
            <div className="h-7 w-px bg-slate-200 dark:bg-[#1f2b3d] hidden sm:block" />
            <div>
              <span className="text-slate-500 dark:text-slate-400 block text-[11px]">مبادئ قضائية</span>
              <span className="text-lg font-bold font-mono-num text-[#0f1d2e] dark:text-slate-100">
                {totalPrecedents}
              </span>
            </div>
            {onOpenArchiveCuratorAgent && (
              <>
                <div className="h-7 w-px bg-slate-200 dark:bg-[#1f2b3d] hidden sm:block" />
                <button
                  type="button"
                  onClick={onOpenArchiveCuratorAgent}
                  className="px-3 py-2 rounded-xl bg-[#0f2137] hover:bg-[#173252] text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#d4a14d]" />
                  <span>وكيل الأرشيف والمعرفة</span>
                </button>
              </>
            )}
          </div>
        </div>

        <div className="px-5 sm:px-6 border-t border-slate-100 dark:border-[#1f2b3d] flex items-center gap-1 overflow-x-auto">
          <button
            type="button"
            onClick={() => setSubTab('library')}
            className={`px-4 py-3 text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
              subTab === 'library'
                ? 'border-[#9e6f21] dark:border-[#d4a14d] text-[#0f1d2e] dark:text-white'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Library className="w-4 h-4 shrink-0" />
            <span>المكتبة التشريعية</span>
            <span className="font-mono-num text-[11px] opacity-70">{totalLaws}</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('precedents')}
            className={`px-4 py-3 text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
              subTab === 'precedents'
                ? 'border-[#9e6f21] dark:border-[#d4a14d] text-[#0f1d2e] dark:text-white'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Gavel className="w-4 h-4 shrink-0" />
            <span>السوابق القضائية</span>
            <span className="font-mono-num text-[11px] opacity-70">{totalPrecedents}</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('consultations')}
            className={`px-4 py-3 text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
              subTab === 'consultations'
                ? 'border-[#9e6f21] dark:border-[#d4a14d] text-[#0f1d2e] dark:text-white'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <MessageSquareQuote className="w-4 h-4 shrink-0" />
            <span>الاستشارات القانونية</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('archive')}
            className={`px-4 py-3 text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
              subTab === 'archive'
                ? 'border-[#9e6f21] dark:border-[#d4a14d] text-[#0f1d2e] dark:text-white'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Archive className="w-4 h-4 shrink-0" />
            <span>الأرشيف</span>
            {closedCasesCount > 0 && (
              <span className="font-mono-num text-[11px] opacity-70">{closedCasesCount}</span>
            )}
          </button>
        </div>
      </div>

      {subTab === 'library' && (
        <LegalLibraryView
          firmId={firm.id}
          currentMember={currentMember}
          customLaws={customLaws}
          initialCitation={initialCitation}
          onClearInitialCitation={onClearInitialCitation}
          onRefreshCustomLaws={onRefreshCustomLaws}
          onInsertCitationToEditor={(cit) =>
            onSendToEditor({
              title: 'مسودة مستندة لمراجع قانونية',
              content: `الاستناد القانوني المرجعي:\n${cit}\n\n`,
              citation: cit,
            })
          }
        />
      )}

      {subTab === 'precedents' && (
        <JudicialPrecedentsView
          currentMember={currentMember}
          onInsertCitationToEditor={(citation) =>
            onSendToEditor({
              title: 'مذكرة مستندة إلى مبدأ المحكمة العليا',
              content: `الاستناد إلى مبدأ المحكمة العليا:\n${citation}\n\n`,
              citation,
              citations: [citation],
            })
          }
        />
      )}

      {subTab === 'consultations' && (
        <ConsultationsLibraryView
          firm={firm}
          currentMember={currentMember}
          clients={clients}
          cases={cases}
          customLaws={customLaws}
          onSendToEditor={onSendToEditor}
        />
      )}

      {subTab === 'archive' && (
        <LegalArchiveView
          firm={firm}
          currentMember={currentMember}
          userEmail={userEmail || currentMember.email}
          cases={cases}
          drafts={drafts}
          customLaws={customLaws}
          powersOfAttorney={powersOfAttorney}
          onOpenCase={onOpenCase}
          onOpenDraftInEditor={onOpenDraftInEditor}
          onSendOutputToEditor={onSendToEditor}
        />
      )}
    </div>
  );
};
