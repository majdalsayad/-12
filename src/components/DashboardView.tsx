import React, { useEffect, useMemo, useState } from 'react';
import { ClientPortalAlertBanner } from './ClientPortalAlertBanner.tsx';
import type { ClientPortalAlertItem } from '../lib/clientPortalAlerts.ts';
import {
  Briefcase,
  Users,
  CalendarClock,
  CalendarDays,
  Plus,
  Search,
  FilePenLine,
  BrainCircuit,
  FileBarChart2,
  Library,
  ShieldAlert,
  AlertTriangle,
  CheckCircle2,
  BookMarked,
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Edit3,
  ExternalLink,
  RotateCcw,
  Save,
  Trash2,
  X,
  ArrowLeft,
  Calculator,
  BarChart3,
  Clock,
  Award,
  Archive,
  FolderTree,
} from 'lucide-react';
import { assessCaseHealth, type CaseHealthAssessment } from '../lib/caseAnalytics.ts';
import type { FirmCaseScheduleBundle } from '../services/firmService.ts';
import { CasesBreakdownChart } from './CasesBreakdownChart.tsx';
import { WeeklyActivityChart } from './WeeklyActivityChart.tsx';
import { UpcomingHearings48hSection } from './UpcomingHearings48hSection.tsx';
import { YemeniDeadlineCalculatorCard } from './YemeniDeadlineCalculatorCard.tsx';
import { computeFirmPulseMetrics } from '../lib/legalPulse.ts';
import { formatCurrencyAmount } from '../lib/billingAnalytics.ts';
import { toTimelineDate } from '../lib/caseTimeline.ts';
import {
  DEFAULT_INITIAL_BOOKMARKS,
  saveLegalBookmarks,
  useLegalBookmarks,
} from '../lib/legalBookmarks.ts';
import {
  APPOINTMENT_TYPE_LABELS_AR,
  CASE_STATUS_LABELS_AR,
  type AuditLog,
  type ClientRecord,
  type FeeAgreement,
  type FeePayment,
  type Firm,
  type FirmMember,
  type LegalAppointment,
  type LegalBookmark,
  type LegalCase,
  type LegalDraft,
  type PowerOfAttorney,
} from '../types/legal.ts';

export type NavTab =
  | 'dashboard'
  | 'clients'
  | 'cases'
  | 'calendar'
  | 'library'
  | 'consultations'
  | 'agents'
  | 'editor'
  | 'contracts'
  | 'firm'
  | 'settings'
  | 'support'
  | 'precedents'
  | 'expenses'
  | 'whatsapp'
  | 'court_fees'
  | 'client_portal'
  | 'wizard'
  | 'fee_management'
  | 'poa_registry'
  | 'diff_compare'
  | 'daily_report'
  | 'trainee_mentor'
  | 'archive'
  | 'archive_curator';

type DashboardTab = 'today' | 'analytics' | 'bookmarks';

interface DashboardViewProps {
  firm: Firm;
  clients: ClientRecord[];
  cases: LegalCase[];
  drafts: LegalDraft[];
  auditLogs: AuditLog[];
  appointments?: LegalAppointment[];
  caseSchedules?: FirmCaseScheduleBundle;
  feeAgreements?: FeeAgreement[];
  feePayments?: FeePayment[];
  powersOfAttorney?: PowerOfAttorney[];
  portalAlerts?: ClientPortalAlertItem[];
  currentMember?: FirmMember;
  onNavigate: (tab: NavTab) => void;
  onOpenCase: (caseId: string) => void;
  onOpenCasesByHealth?: (level: 'all' | 'red' | 'yellow' | 'green') => void;
  onOpenBookmarkInLibrary?: (bookmark: LegalBookmark) => void;
  onInsertCitationToEditor?: (citationText: string) => void;
}

function getArabicGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'صباح الخير';
  if (hour < 18) return 'طاب يومك';
  return 'مساء الخير';
}

function formatExecutiveDates(): { gregorian: string; hijri: string } {
  const now = new Date();
  let gregorian = '';
  let hijri = '';
  try {
    gregorian = new Intl.DateTimeFormat('ar-YE', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(now);
  } catch {
    gregorian = now.toISOString().slice(0, 10);
  }
  try {
    hijri = new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(now);
  } catch {
    hijri = '';
  }
  return { gregorian, hijri };
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  firm,
  clients,
  cases,
  drafts,
  auditLogs,
  appointments = [],
  caseSchedules = { hearings: [], tasks: [], timelineEvents: [] },
  feeAgreements = [],
  feePayments = [],
  powersOfAttorney = [],
  portalAlerts = [],
  currentMember,
  onNavigate,
  onOpenCase,
  onOpenCasesByHealth,
  onOpenBookmarkInLibrary,
  onInsertCitationToEditor,
}) => {
  const [activeDashboardTab, setActiveDashboardTab] = useState<DashboardTab>('today');
  const [showDeadlineDrawer, setShowDeadlineDrawer] = useState(false);

  // Close drawer on Escape
  useEffect(() => {
    if (!showDeadlineDrawer) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowDeadlineDrawer(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [showDeadlineDrawer]);

  // Legal Bookmarks Engine & State
  const { bookmarks, removeBookmark, updateBookmarkNote, refreshBookmarks } = useLegalBookmarks(firm.id);
  const [bookmarkSearch, setBookmarkSearch] = useState('');
  const [selectedLawFilter, setSelectedLawFilter] = useState<string>('all');
  const [expandedBookmarkIds, setExpandedBookmarkIds] = useState<Record<string, boolean>>({});
  const [editingNoteBookmarkId, setEditingNoteBookmarkId] = useState<string | null>(null);
  const [bookmarkNoteText, setBookmarkNoteText] = useState('');
  const [copiedBookmarkId, setCopiedBookmarkId] = useState<string | null>(null);

  const uniqueLawsInBookmarks = useMemo(() => {
    const map = new Map<string, { id: string; title: string; count: number }>();
    for (const b of bookmarks) {
      const existing = map.get(b.lawId);
      if (existing) {
        existing.count++;
      } else {
        map.set(b.lawId, { id: b.lawId, title: b.lawTitle, count: 1 });
      }
    }
    return Array.from(map.values());
  }, [bookmarks]);

  const filteredBookmarks = useMemo(() => {
    let list = bookmarks;
    if (selectedLawFilter !== 'all') {
      list = list.filter((b) => b.lawId === selectedLawFilter);
    }
    if (bookmarkSearch.trim()) {
      const q = bookmarkSearch.trim().toLowerCase();
      list = list.filter(
        (b) =>
          b.text.toLowerCase().includes(q) ||
          b.lawTitle.toLowerCase().includes(q) ||
          b.articleNumber.includes(q) ||
          (b.note && b.note.toLowerCase().includes(q)) ||
          (b.chapter && b.chapter.toLowerCase().includes(q))
      );
    }
    return list;
  }, [bookmarks, selectedLawFilter, bookmarkSearch]);

  const handleCopyBookmark = (b: LegalBookmark) => {
    const citation = `المادة (${b.articleNumber}) من ${b.lawTitle} رقم (${b.lawNumber}) لسنة ${b.year}م (آخر تحديث: ${b.lastUpdatedDate}): "${b.text}" [المصدر: ${b.source}]`;
    void navigator.clipboard.writeText(citation);
    setCopiedBookmarkId(b.id);
    setTimeout(() => setCopiedBookmarkId(null), 2500);
  };

  const handleInsertBookmarkToDraft = (b: LegalBookmark) => {
    const citation = `المادة (${b.articleNumber}) من ${b.lawTitle} رقم (${b.lawNumber}) لسنة ${b.year}م (آخر تحديث: ${b.lastUpdatedDate}): "${b.text}" [المصدر: ${b.source}]`;
    if (onInsertCitationToEditor) {
      onInsertCitationToEditor(citation);
    } else {
      onNavigate('editor');
    }
  };

  const handleRestoreDefaultBookmarks = () => {
    saveLegalBookmarks(DEFAULT_INITIAL_BOOKMARKS, firm.id);
    refreshBookmarks();
  };

  const activeCases = cases.filter((c) => c.status !== 'closed' && c.status !== 'archived');
  const activeClients = clients.filter((c) => c.status === 'active');
  const pendingDrafts = drafts.filter((d) => d.status === 'draft');
  const pulse = useMemo(
    () =>
      computeFirmPulseMetrics({
        cases,
        drafts,
        hearings: caseSchedules.hearings,
        tasks: caseSchedules.tasks,
        appointments,
        poas: powersOfAttorney,
        feeAgreements,
        feePayments,
      }),
    [cases, drafts, caseSchedules.hearings, caseSchedules.tasks, appointments, powersOfAttorney, feeAgreements, feePayments]
  );

  const dates = useMemo(() => formatExecutiveDates(), []);
  const greeting = getArabicGreeting();
  const displayFirstName = currentMember?.displayName?.trim().split(' ')[0] || '';
  const todayIso = new Date().toISOString().slice(0, 10);

  const upcomingItems = [
    ...appointments
      .filter((a) => a.status === 'scheduled' && a.date >= todayIso)
      .map((a) => ({
        id: a.id,
        date: a.date,
        title: a.title,
        sub: `${APPOINTMENT_TYPE_LABELS_AR[a.appointmentType]}${a.caseNumber ? ` · قضية ${a.caseNumber}` : ''}`,
        caseId: a.caseId,
      })),
    ...caseSchedules.hearings
      .filter((h) => h.status === 'scheduled' && h.hearingDate >= todayIso)
      .map((h) => ({
        id: `hr_${h.id}`,
        date: h.hearingDate,
        title: `جلسة: ${h.caseTitle}`,
        sub: `${h.court || ''} · قضية ${h.caseNumber}`,
        caseId: h.caseId,
      })),
  ]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 5);

  const healthAssessments = React.useMemo(() => {
    const map = new Map<string, CaseHealthAssessment>();
    for (const c of cases) {
      map.set(
        c.id,
        assessCaseHealth({
          legalCase: c,
          hearings: caseSchedules.hearings.filter((h) => h.caseId === c.id),
          tasks: caseSchedules.tasks.filter((t) => t.caseId === c.id),
          appointments: appointments.filter((a) => a.caseId === c.id),
        })
      );
    }
    return map;
  }, [cases, caseSchedules.hearings, caseSchedules.tasks, appointments]);

  const redCases = cases.filter((c) => healthAssessments.get(c.id)?.level === 'red');
  const yellowCases = cases.filter((c) => healthAssessments.get(c.id)?.level === 'yellow');
  const greenCases = cases.filter((c) => healthAssessments.get(c.id)?.level === 'green');
  const priorityAlertCases = [...redCases, ...yellowCases].slice(0, 4);

  const timelineAlerts = React.useMemo(() => {
    const rawEvents = caseSchedules.timelineEvents || [];
    const isManagement =
      currentMember?.role === 'owner' ||
      currentMember?.role === 'partner' ||
      currentMember?.role === 'admin_staff';
    const filtered = rawEvents.filter((ev) => {
      if (isManagement || !currentMember) return true;
      return ev.leadLawyerUid === currentMember.uid || ev.followUpByUid === currentMember.uid;
    });
    const eventsToUse = filtered.length > 0 ? filtered : rawEvents;
    return [...eventsToUse]
      .sort((a, b) => {
        const timeA = toTimelineDate(a.createdAt)?.getTime() || 0;
        const timeB = toTimelineDate(b.createdAt)?.getTime() || 0;
        return timeB - timeA;
      })
      .slice(0, 6);
  }, [caseSchedules.timelineEvents, currentMember]);

  const isOwnerOrPartner =
    currentMember?.role === 'owner' || currentMember?.role === 'partner';

  return (
    <div dir="rtl" className="space-y-6 animate-view-enter">
      {/* Executive Greeting & Actions Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-1">
        <div className="space-y-1.5">
          <p className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span>{dates.gregorian}</span>
            {dates.hijri && (
              <>
                <span aria-hidden="true">·</span>
                <span>{dates.hijri}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>{firm.city}</span>
          </p>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-[#0f1d2e] dark:text-slate-50">
            {greeting}
            {displayFirstName ? `، ${displayFirstName}` : ''}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowDeadlineDrawer(true)}
            className="px-3.5 py-2 text-xs font-medium bg-white dark:bg-[#111a26] border border-slate-200 dark:border-[#1f2b3d] text-[#0f1d2e] dark:text-slate-200 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Calculator className="w-3.5 h-3.5 text-[#9e6f21] dark:text-[#d4a14d] shrink-0" />
            <span>حاسبة المواعيد</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('archive')}
            className="px-3.5 py-2 text-xs font-medium bg-white dark:bg-[#111a26] border border-slate-200 dark:border-[#1f2b3d] text-[#0f1d2e] dark:text-slate-200 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Archive className="w-3.5 h-3.5 text-[#9e6f21] dark:text-[#d4a14d] shrink-0" />
            <span>الأرشيف</span>
          </button>

          {isOwnerOrPartner && (
            <>
              <button
                type="button"
                onClick={() => onNavigate('daily_report')}
                className="px-3.5 py-2 text-xs font-medium bg-white dark:bg-[#111a26] border border-slate-200 dark:border-[#1f2b3d] text-[#0f1d2e] dark:text-slate-200 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <FileBarChart2 className="w-3.5 h-3.5 text-[#9e6f21] dark:text-[#d4a14d] shrink-0" />
                <span>التقرير اليومي</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('trainee_mentor')}
                className="px-3.5 py-2 text-xs font-medium bg-white dark:bg-[#111a26] border border-slate-200 dark:border-[#1f2b3d] text-[#0f1d2e] dark:text-slate-200 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Award className="w-3.5 h-3.5 text-[#9e6f21] dark:text-[#d4a14d] shrink-0" />
                <span>تقييم المتدربين</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('archive_curator')}
                className="px-3.5 py-2 text-xs font-medium bg-white dark:bg-[#111a26] border border-slate-200 dark:border-[#1f2b3d] text-[#0f1d2e] dark:text-slate-200 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <FolderTree className="w-3.5 h-3.5 text-[#9e6f21] dark:text-[#d4a14d] shrink-0" />
                <span>وكيل الأرشيف</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => onNavigate('cases')}
            className="px-4 py-2 text-xs font-semibold bg-[#0f2137] dark:bg-[#b88635] text-white rounded-xl hover:bg-[#17304f] dark:hover:bg-[#a17329] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            <span>قضية جديدة</span>
          </button>
        </div>
      </div>

      {/* 4 Interactive Executive KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        <button
          type="button"
          onClick={() => onNavigate('cases')}
          className="text-right bg-white dark:bg-[#111a26] border border-slate-200/90 dark:border-[#1f2b3d] hover:border-[#9e6f21]/50 dark:hover:border-[#d4a14d]/50 rounded-2xl p-4 sm:p-5 transition-colors group space-y-2.5"
        >
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>القضايا النشطة</span>
            <Briefcase className="w-4 h-4 text-slate-400 dark:text-slate-500 group-hover:text-[#9e6f21] dark:group-hover:text-[#d4a14d] transition-colors" />
          </div>
          <p className="text-2xl sm:text-3xl font-bold font-mono-num text-[#0f1d2e] dark:text-slate-50">
            {activeCases.length}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between gap-1">
            <span>
              من إجمالي <span className="font-mono-num">{cases.length}</span> قضية
            </span>
            <ArrowLeft className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity text-[#9e6f21] dark:text-[#d4a14d]" />
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('clients')}
          className="text-right bg-white dark:bg-[#111a26] border border-slate-200/90 dark:border-[#1f2b3d] hover:border-[#9e6f21]/50 dark:hover:border-[#d4a14d]/50 rounded-2xl p-4 sm:p-5 transition-colors group space-y-2.5"
        >
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>الموكلون النشطون</span>
            <Users className="w-4 h-4 text-slate-400 dark:text-slate-500 group-hover:text-[#9e6f21] dark:group-hover:text-[#d4a14d] transition-colors" />
          </div>
          <p className="text-2xl sm:text-3xl font-bold font-mono-num text-[#0f1d2e] dark:text-slate-50">
            {activeClients.length}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between gap-1">
            <span>
              وكالات سارية <span className="font-mono-num">{pulse.activePoasCount}</span>
              {pulse.expiringSoonPoas.length + pulse.expiredPoas.length > 0 && (
                <span className="text-[#9e6f21] dark:text-[#d4a14d]">
                  {' '}· <span className="font-mono-num">{pulse.expiringSoonPoas.length + pulse.expiredPoas.length}</span> للتجديد
                </span>
              )}
            </span>
            <ArrowLeft className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity text-[#9e6f21] dark:text-[#d4a14d]" />
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('editor')}
          className="text-right bg-white dark:bg-[#111a26] border border-slate-200/90 dark:border-[#1f2b3d] hover:border-[#9e6f21]/50 dark:hover:border-[#d4a14d]/50 rounded-2xl p-4 sm:p-5 transition-colors group space-y-2.5"
        >
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>مسودات للمراجعة</span>
            <FilePenLine className="w-4 h-4 text-slate-400 dark:text-slate-500 group-hover:text-[#9e6f21] dark:group-hover:text-[#d4a14d] transition-colors" />
          </div>
          <p className="text-2xl sm:text-3xl font-bold font-mono-num text-[#0f1d2e] dark:text-slate-50">
            {pendingDrafts.length}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between gap-1">
            <span>
              نسبة الاعتماد <span className="font-mono-num">{pulse.draftApprovalRate}%</span>
            </span>
            <ArrowLeft className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity text-[#9e6f21] dark:text-[#d4a14d]" />
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('calendar')}
          className="text-right bg-white dark:bg-[#111a26] border border-slate-200/90 dark:border-[#1f2b3d] hover:border-[#9e6f21]/50 dark:hover:border-[#d4a14d]/50 rounded-2xl p-4 sm:p-5 transition-colors group space-y-2.5"
        >
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>جلسات اليوم / 7 أيام</span>
            <CalendarClock className="w-4 h-4 text-slate-400 dark:text-slate-500 group-hover:text-[#9e6f21] dark:group-hover:text-[#d4a14d] transition-colors" />
          </div>
          <p className="text-2xl sm:text-3xl font-bold font-mono-num text-[#0f1d2e] dark:text-slate-50">
            {pulse.todayHearingsCount}
            <span className="text-base font-normal text-slate-400 dark:text-slate-500 mx-1.5">/</span>
            <span className="text-xl font-semibold text-[#9e6f21] dark:text-[#d4a14d]">
              {pulse.next7DaysHearingsCount}
            </span>
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between gap-1">
            <span>
              محجوزة للحكم <span className="font-mono-num">{pulse.judgmentPendingCount}</span>
            </span>
            <ArrowLeft className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity text-[#9e6f21] dark:text-[#d4a14d]" />
          </p>
        </button>
      </div>

      {/* Focused Executive Tab Bar + Quick Launch Shortcuts */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-[#1f2b3d]">
        <div className="flex items-center gap-1 overflow-x-auto -mb-px">
          <button
            type="button"
            onClick={() => setActiveDashboardTab('today')}
            className={`px-4 py-3 text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
              activeDashboardTab === 'today'
                ? 'border-[#9e6f21] dark:border-[#d4a14d] text-[#0f1d2e] dark:text-white'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Clock className="w-4 h-4 shrink-0" />
            <span>اليوم والأولويات</span>
            {redCases.length > 0 && (
              <span className="font-mono-num text-[11px] font-bold text-red-700 dark:text-red-400">
                · {redCases.length} حرج
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveDashboardTab('analytics')}
            className={`px-4 py-3 text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
              activeDashboardTab === 'analytics'
                ? 'border-[#9e6f21] dark:border-[#d4a14d] text-[#0f1d2e] dark:text-white'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <BarChart3 className="w-4 h-4 shrink-0" />
            <span>التحليلات والنبض المالي</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveDashboardTab('bookmarks')}
            className={`px-4 py-3 text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
              activeDashboardTab === 'bookmarks'
                ? 'border-[#9e6f21] dark:border-[#d4a14d] text-[#0f1d2e] dark:text-white'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <BookMarked className="w-4 h-4 shrink-0" />
            <span>مكتبتي المرجعية</span>
            <span className="font-mono-num text-[11px] opacity-70">{bookmarks.length}</span>
          </button>
        </div>

        <div className="hidden md:flex items-center gap-4 text-xs pb-2 sm:pb-0 text-slate-600 dark:text-slate-400">
          <button
            type="button"
            onClick={() => onNavigate('editor')}
            className="hover:text-[#0f1d2e] dark:hover:text-white transition-colors inline-flex items-center gap-1 whitespace-nowrap"
          >
            <FilePenLine className="w-3.5 h-3.5" />
            <span>صياغة عريضة</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('library')}
            className="hover:text-[#0f1d2e] dark:hover:text-white transition-colors inline-flex items-center gap-1 whitespace-nowrap"
          >
            <Library className="w-3.5 h-3.5" />
            <span>المعرفة القانونية</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('agents')}
            className="hover:text-[#9e6f21] dark:hover:text-[#d4a14d] transition-colors inline-flex items-center gap-1 whitespace-nowrap font-medium text-[#0f1d2e] dark:text-slate-200"
          >
            <BrainCircuit className="w-3.5 h-3.5 text-[#9e6f21] dark:text-[#d4a14d]" />
            <span>الوكلاء الذكيون</span>
          </button>
        </div>
      </div>

      {/* TAB 1: Today & Priorities */}
      {activeDashboardTab === 'today' && (
        <div className="space-y-6 animate-view-enter">
          {portalAlerts.length > 0 && (
            <ClientPortalAlertBanner
              alerts={portalAlerts}
              onOpenPortal={() => onNavigate('client_portal')}
              onOpenCase={onOpenCase}
            />
          )}

          <UpcomingHearings48hSection
            caseSchedules={caseSchedules}
            appointments={appointments}
            onOpenCase={onOpenCase}
            onNavigateCalendar={() => onNavigate('calendar')}
          />

          {/* Case Health Radar */}
          <div className="bg-white dark:bg-[#111a26] border border-slate-200/90 dark:border-[#1f2b3d] rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <ShieldAlert className="w-4 h-4 text-[#9e6f21] dark:text-[#d4a14d] shrink-0" />
                <div>
                  <h2 className="text-sm font-bold text-[#0f1d2e] dark:text-slate-100">
                    صحة القضايا والتنبيهات المبكرة
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    القضايا التي تقترب جلساتها أو لديها مهام معلقة أو متأخرة
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-[#0d1520] rounded-lg text-xs">
                <button
                  type="button"
                  onClick={() => (onOpenCasesByHealth ? onOpenCasesByHealth('red') : onNavigate('cases'))}
                  className="px-2.5 py-1 rounded-md text-red-700 dark:text-red-400 font-semibold hover:bg-white dark:hover:bg-[#111a26] transition-colors whitespace-nowrap"
                >
                  حرج <span className="font-mono-num">{redCases.length}</span>
                </button>
                <button
                  type="button"
                  onClick={() => (onOpenCasesByHealth ? onOpenCasesByHealth('yellow') : onNavigate('cases'))}
                  className="px-2.5 py-1 rounded-md text-[#9e6f21] dark:text-[#d4a14d] font-semibold hover:bg-white dark:hover:bg-[#111a26] transition-colors whitespace-nowrap"
                >
                  متابعة <span className="font-mono-num">{yellowCases.length}</span>
                </button>
                <button
                  type="button"
                  onClick={() => (onOpenCasesByHealth ? onOpenCasesByHealth('green') : onNavigate('cases'))}
                  className="px-2.5 py-1 rounded-md text-emerald-700 dark:text-emerald-400 font-semibold hover:bg-white dark:hover:bg-[#111a26] transition-colors whitespace-nowrap"
                >
                  سليمة <span className="font-mono-num">{greenCases.length}</span>
                </button>
              </div>
            </div>

            {priorityAlertCases.length === 0 ? (
              <div className="py-5 flex items-center gap-2.5 text-xs text-emerald-800 dark:text-emerald-300 border-t border-slate-100 dark:border-[#1f2b3d]">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>جميع القضايا النشطة حالياً مستقرة ولا توجد مواعيد حرجة أو مهام متأخرة.</span>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-[#1f2b3d] border-t border-slate-100 dark:border-[#1f2b3d]">
                {priorityAlertCases.map((c) => {
                  const health = healthAssessments.get(c.id);
                  const isRed = health?.level === 'red';
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => onOpenCase(c.id)}
                      className="w-full text-right py-3.5 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors flex items-center justify-between gap-4 -mx-2 px-2 rounded-lg"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-2 text-xs font-semibold text-[#0f1d2e] dark:text-slate-100">
                          <AlertTriangle
                            className={`w-3.5 h-3.5 shrink-0 ${
                              isRed ? 'text-red-600 dark:text-red-400' : 'text-[#9e6f21] dark:text-[#d4a14d]'
                            }`}
                          />
                          <span className="truncate">{c.title}</span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          قضية <span className="font-mono-num">{c.caseNumber}</span> · {c.clientName} · {health?.summaryAr}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 text-[11px] font-semibold whitespace-nowrap ${
                          isRed ? 'text-red-700 dark:text-red-400' : 'text-[#9e6f21] dark:text-[#d4a14d]'
                        }`}
                      >
                        {health?.labelAr}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* 2-Column Split: Upcoming Agenda & Latest Cases */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white dark:bg-[#111a26] border border-slate-200/90 dark:border-[#1f2b3d] rounded-2xl p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-sm font-bold text-[#0f1d2e] dark:text-slate-100">
                  أجندة المواعيد القادمة
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('calendar')}
                  className="text-xs font-medium text-[#9e6f21] dark:text-[#d4a14d] hover:underline whitespace-nowrap"
                >
                  فتح التقويم ←
                </button>
              </div>
              {upcomingItems.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  لا توجد مواعيد أو جلسات قادمة مسجلة حالياً.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-[#1f2b3d]">
                  {upcomingItems.map((item) => (
                    <div
                      key={item.id}
                      className="py-3 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p className="font-semibold text-[#0f1d2e] dark:text-slate-100 truncate">
                          {item.title}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {item.sub}
                        </p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="font-mono-num text-[#9e6f21] dark:text-[#d4a14d] font-semibold">
                          {item.date}
                        </span>
                        {item.caseId && (
                          <button
                            type="button"
                            onClick={() => onOpenCase(item.caseId!)}
                            className="text-slate-600 dark:text-slate-300 hover:underline whitespace-nowrap"
                          >
                            فتح
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white dark:bg-[#111a26] border border-slate-200/90 dark:border-[#1f2b3d] rounded-2xl p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-sm font-bold text-[#0f1d2e] dark:text-slate-100">
                  آخر القضايا المضافة
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('cases')}
                  className="text-xs font-medium text-[#9e6f21] dark:text-[#d4a14d] hover:underline whitespace-nowrap"
                >
                  عرض الكل ←
                </button>
              </div>
              {cases.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  لا توجد قضايا مسجلة بعد. ابدأ بإنشاء أول قضية.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-[#1f2b3d]">
                  {cases.slice(0, 5).map((cs) => (
                    <button
                      key={cs.id}
                      type="button"
                      onClick={() => onOpenCase(cs.id)}
                      className="w-full text-right py-3 px-2 -mx-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/30 flex items-center justify-between gap-3 transition-colors"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <p className="text-xs font-semibold text-[#0f1d2e] dark:text-slate-100 truncate">
                          {cs.title}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {cs.clientName} · {cs.court}
                        </p>
                      </div>
                      <div className="text-left shrink-0 text-[11px]">
                        <p className="font-mono-num font-medium text-slate-700 dark:text-slate-300">
                          {cs.caseNumber}
                        </p>
                        <p className="text-slate-500 dark:text-slate-400">
                          {CASE_STATUS_LABELS_AR[cs.status]}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Recent Case Timeline Events */}
          {timelineAlerts.length > 0 && (
            <div className="bg-white dark:bg-[#111a26] border border-slate-200/90 dark:border-[#1f2b3d] rounded-2xl p-5 sm:p-6 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-sm font-bold text-[#0f1d2e] dark:text-slate-100">
                  آخر التحديثات والمستندات
                </h2>
                <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                  {timelineAlerts.length} أحداث حديثة
                </span>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-[#1f2b3d]">
                {timelineAlerts.map((ev) => {
                  const dt = toTimelineDate(ev.createdAt);
                  const dateStr = dt ? dt.toISOString().slice(0, 10) : '—';
                  const isDoc = ev.eventType.includes('document');
                  const isStatus = ev.eventType.includes('status');
                  return (
                    <button
                      key={ev.id || `${ev.caseId}_${ev.summary}`}
                      type="button"
                      onClick={() => onOpenCase(ev.caseId)}
                      className="w-full text-right py-3 px-2 -mx-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/30 transition-colors flex items-start justify-between gap-4"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <p className="text-xs font-semibold text-[#0f1d2e] dark:text-slate-100 truncate">
                          {ev.summary}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {isDoc ? 'مستند' : isStatus ? 'تحديث حالة' : 'حركة قضية'} · قضية{' '}
                          <span className="font-mono-num">{ev.caseNumber}</span> · {ev.clientName} · {ev.actorName}
                        </p>
                      </div>
                      <span className="font-mono-num text-[11px] text-slate-400 dark:text-slate-500 shrink-0">
                        {dateStr}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Analytics & Financial Pulse */}
      {activeDashboardTab === 'analytics' && (
        <div className="space-y-6 animate-view-enter">
          <div className="bg-white dark:bg-[#111a26] border border-slate-200/90 dark:border-[#1f2b3d] rounded-2xl p-5 sm:p-6 grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-3 lg:border-l lg:border-slate-100 lg:dark:border-[#1f2b3d] lg:pl-6">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-sm font-bold text-[#0f1d2e] dark:text-slate-100">
                  تحصيل الأتعاب والنفقات
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('fee_management')}
                  className="text-xs font-medium text-[#9e6f21] dark:text-[#d4a14d] hover:underline whitespace-nowrap shrink-0"
                >
                  المركز المالي ←
                </button>
              </div>
              {pulse.financialSummaries.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed py-3">
                  لم تُسجل اتفاقيات أتعاب بعد. أضف أول اتفاقية من المركز المالي لمتابعة التحصيل والمتبقي تلقائياً.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-[#1f2b3d]">
                  {pulse.financialSummaries.map((fin) => {
                    const pct =
                      fin.totalAgreed > 0
                        ? Math.min(100, Math.round((fin.totalPaid / fin.totalAgreed) * 100))
                        : 0;
                    return (
                      <div key={fin.currency} className="py-3 flex flex-wrap items-center justify-between gap-4 text-xs">
                        <div className="space-y-0.5">
                          <p className="font-semibold text-[#0f1d2e] dark:text-slate-100 font-mono-num">
                            {formatCurrencyAmount(fin.totalPaid, fin.currency)}
                            <span className="text-slate-400 font-normal mx-1.5">من</span>
                            {formatCurrencyAmount(fin.totalAgreed, fin.currency)}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {fin.agreementsCount} اتفاقية · {fin.paymentsCount} دفعة مسجلة
                          </p>
                        </div>
                        <div className="text-left space-y-1.5 min-w-[150px]">
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="text-slate-500 dark:text-slate-400">نسبة التحصيل</span>
                            <span className="font-mono-num font-semibold text-[#0f1d2e] dark:text-slate-100">
                              {pct}%
                            </span>
                          </div>
                          <div className="h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-[#9e6f21] dark:bg-[#d4a14d] rounded-full transition-all duration-300"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-sm font-bold text-[#0f1d2e] dark:text-slate-100">
                  الوكالات والمهام
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('poa_registry')}
                  className="text-xs font-medium text-[#9e6f21] dark:text-[#d4a14d] hover:underline whitespace-nowrap shrink-0"
                >
                  سجل الوكالات ←
                </button>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-[#1f2b3d] text-xs">
                <div className="flex items-center justify-between py-2.5">
                  <span className="text-slate-600 dark:text-slate-400">وكالات سارية</span>
                  <span className="font-mono-num font-semibold text-emerald-700 dark:text-emerald-400">
                    {pulse.activePoasCount}
                  </span>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <span className="text-slate-600 dark:text-slate-400">تنتهي خلال 30 يوماً</span>
                  <span
                    className={`font-mono-num font-semibold ${
                      pulse.expiringSoonPoas.length > 0
                        ? 'text-[#9e6f21] dark:text-[#d4a14d]'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {pulse.expiringSoonPoas.length}
                  </span>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <span className="text-slate-600 dark:text-slate-400">وكالات منتهية</span>
                  <span
                    className={`font-mono-num font-semibold ${
                      pulse.expiredPoas.length > 0
                        ? 'text-red-700 dark:text-red-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {pulse.expiredPoas.length}
                  </span>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <span className="text-slate-600 dark:text-slate-400">مهام متأخرة / عاجلة</span>
                  <span
                    className={`font-mono-num font-semibold ${
                      pulse.overdueTasksCount > 0 || pulse.urgentTasksCount > 0
                        ? 'text-red-700 dark:text-red-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {pulse.overdueTasksCount} / {pulse.urgentTasksCount}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            <CasesBreakdownChart cases={cases} onCreateCase={() => onNavigate('cases')} />
            <WeeklyActivityChart
              cases={cases}
              hearings={caseSchedules.hearings}
              appointments={appointments}
              onNavigateCases={() => onNavigate('cases')}
              onNavigateCalendar={() => onNavigate('calendar')}
            />
          </div>

          <div className="bg-white dark:bg-[#111a26] border border-slate-200/90 dark:border-[#1f2b3d] rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#0f1d2e] dark:text-slate-100">
                آخر المحررات ونشاط المكتب
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('editor')}
                className="text-xs font-medium text-[#9e6f21] dark:text-[#d4a14d] hover:underline"
              >
                فتح الاستوديو ←
              </button>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-[#1f2b3d]">
              {drafts.slice(0, 4).map((d) => (
                <div
                  key={d.id}
                  className="flex items-center justify-between py-2.5 text-xs gap-3"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-[#0f1d2e] dark:text-slate-100 truncate">
                      {d.title}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {d.docType} · الإصدار <span className="font-mono-num">{d.version}</span>
                    </p>
                  </div>
                  <span
                    className={`shrink-0 text-[11px] font-semibold ${
                      d.status === 'approved'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-[#9e6f21] dark:text-[#d4a14d]'
                    }`}
                  >
                    {d.status === 'approved' ? 'معتمد' : 'مسودة'}
                  </span>
                </div>
              ))}
              {auditLogs.slice(0, 4).map((log) => (
                <div
                  key={log.id}
                  className="flex items-center justify-between py-2.5 text-xs text-slate-600 dark:text-slate-300 gap-3"
                >
                  <span className="truncate">{log.details || log.action}</span>
                  <span className="text-[11px] text-slate-400 dark:text-slate-500 shrink-0">
                    {log.actorEmail}
                  </span>
                </div>
              ))}
              {drafts.length === 0 && auditLogs.length === 0 && (
                <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  سيظهر هنا نشاط المكتب وآخر المحررات بمجرد البدء.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Bookmarked Legal Articles */}
      {activeDashboardTab === 'bookmarks' && (
        <div className="bg-white dark:bg-[#111a26] border border-slate-200/90 dark:border-[#1f2b3d] rounded-2xl p-5 sm:p-6 space-y-5 animate-view-enter">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-[#1f2b3d]">
            <div className="space-y-0.5">
              <h2 className="text-sm font-bold text-[#0f1d2e] dark:text-slate-100">
                الإشارات المرجعية والنصوص المفضلة ·{' '}
                <span className="font-mono-num text-[#9e6f21] dark:text-[#d4a14d]">
                  {bookmarks.length}
                </span>
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                وصول فوري للمواد المحفوظة مع النسخ، الملاحظات الخاصة، والإدراج المباشر في العرائض
              </p>
            </div>

            <button
              type="button"
              onClick={() => onNavigate('library')}
              className="text-xs font-medium text-[#9e6f21] dark:text-[#d4a14d] hover:underline flex items-center gap-1.5 whitespace-nowrap"
            >
              <Search className="w-3.5 h-3.5" />
              <span>فتح المكتبة التشريعية ←</span>
            </button>
          </div>

          {bookmarks.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex-1 min-w-[220px] max-w-md relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={bookmarkSearch}
                  onChange={(e) => setBookmarkSearch(e.target.value)}
                  placeholder="ابحث برقم المادة أو القانون أو الملحوظة..."
                  className="w-full pr-8 pl-7 py-2 text-xs bg-slate-50 dark:bg-[#0d1520] text-[#0f1d2e] dark:text-slate-100 placeholder-slate-400 border border-slate-200 dark:border-[#1f2b3d] rounded-xl focus:outline-hidden"
                />
                {bookmarkSearch && (
                  <button
                    type="button"
                    onClick={() => setBookmarkSearch('')}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-[#0d1520] rounded-lg text-xs">
                <button
                  type="button"
                  onClick={() => setSelectedLawFilter('all')}
                  className={`px-2.5 py-1 rounded-md transition-colors text-xs font-medium whitespace-nowrap ${
                    selectedLawFilter === 'all'
                      ? 'bg-white dark:bg-[#111a26] text-[#0f1d2e] dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-[#0f1d2e] dark:hover:text-slate-200'
                  }`}
                >
                  الكل ({bookmarks.length})
                </button>
                {uniqueLawsInBookmarks.map((law) => (
                  <button
                    key={law.id}
                    type="button"
                    onClick={() => setSelectedLawFilter(law.id)}
                    className={`px-2.5 py-1 rounded-md transition-colors text-xs font-medium whitespace-nowrap ${
                      selectedLawFilter === law.id
                        ? 'bg-white dark:bg-[#111a26] text-[#0f1d2e] dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-[#0f1d2e] dark:hover:text-slate-200'
                    }`}
                  >
                    {law.title} ({law.count})
                  </button>
                ))}
              </div>
            </div>
          )}

          {bookmarks.length === 0 ? (
            <div className="py-12 text-center space-y-3 rounded-xl border border-dashed border-slate-200 dark:border-[#1f2b3d] p-6">
              <Bookmark className="w-8 h-8 text-slate-400 dark:text-slate-600 mx-auto" />
              <p className="text-sm font-semibold text-[#0f1d2e] dark:text-slate-200">
                لا توجد نصوص قانونية مفضلة محفوظة حالياً
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                ميّز أي مادة قانونية من المكتبة التشريعية لتظهر هنا مباشرة مع أزرار النسخ والإدراج.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => onNavigate('library')}
                  className="px-4 py-2 text-xs font-semibold bg-[#0f2137] dark:bg-[#b88635] text-white rounded-xl hover:bg-[#17304f] dark:hover:bg-[#a17329] inline-flex items-center gap-1.5"
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>فتح المكتبة</span>
                </button>
                <button
                  type="button"
                  onClick={handleRestoreDefaultBookmarks}
                  className="px-3.5 py-2 text-xs font-medium bg-white dark:bg-[#111a26] border border-slate-300 dark:border-[#1f2b3d] text-slate-700 dark:text-slate-300 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>استعادة النماذج الأساسية</span>
                </button>
              </div>
            </div>
          ) : filteredBookmarks.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              لا توجد مواد تطابق كلمة البحث "{bookmarkSearch}".
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredBookmarks.map((b) => {
                const isExpanded = Boolean(expandedBookmarkIds[b.id]);
                const isEditingNote = editingNoteBookmarkId === b.id;
                const isCopied = copiedBookmarkId === b.id;
                const isLongText = b.text.length > 170;

                return (
                  <div
                    key={b.id}
                    className="border border-slate-200 dark:border-[#1f2b3d] hover:border-[#9e6f21]/50 dark:hover:border-[#d4a14d]/50 rounded-xl p-4 flex flex-col justify-between transition-colors space-y-3"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <p className="font-bold text-[#0f1d2e] dark:text-slate-100 truncate">
                            {b.lawTitle}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            المادة <span className="font-mono-num font-semibold text-[#9e6f21] dark:text-[#d4a14d]">{b.articleNumber}</span>
                            {' · '}قانون <span className="font-mono-num">{b.lawNumber}</span> / <span className="font-mono-num">{b.year}</span>م
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeBookmark(b.id)}
                          className="text-slate-400 hover:text-red-600 dark:hover:text-red-400 p-1 rounded-md transition-colors shrink-0"
                          title="إزالة من المفضلة"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {isEditingNote ? (
                        <div className="space-y-2 pt-1">
                          <input
                            type="text"
                            value={bookmarkNoteText}
                            onChange={(e) => setBookmarkNoteText(e.target.value)}
                            placeholder="ملحوظة مخصصة..."
                            className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-[#0d1520] text-[#0f1d2e] dark:text-slate-100 rounded-lg border border-[#9e6f21]/60 focus:outline-hidden"
                          />
                          <div className="flex justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingNoteBookmarkId(null)}
                              className="px-2 py-1 text-[11px] text-slate-500 hover:text-slate-700"
                            >
                              إلغاء
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                updateBookmarkNote(b.id, bookmarkNoteText);
                                setEditingNoteBookmarkId(null);
                              }}
                              className="px-2.5 py-1 text-[11px] font-semibold bg-[#0f2137] dark:bg-[#b88635] text-white rounded-lg inline-flex items-center gap-1"
                            >
                              <Save className="w-3 h-3" />
                              <span>حفظ</span>
                            </button>
                          </div>
                        </div>
                      ) : b.note ? (
                        <div className="flex items-start justify-between gap-2 text-[11px] text-[#7a5517] dark:text-[#d4a14d] pt-0.5">
                          <span className="leading-relaxed">ملحوظة: {b.note}</span>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingNoteBookmarkId(b.id);
                              setBookmarkNoteText(b.note || '');
                            }}
                            className="shrink-0 p-0.5 opacity-70 hover:opacity-100"
                            title="تعديل الملحوظة"
                          >
                            <Edit3 className="w-3 h-3" />
                          </button>
                        </div>
                      ) : null}

                      <div className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed pt-1">
                        <p className={!isExpanded && isLongText ? 'line-clamp-3' : ''}>
                          {b.text}
                        </p>
                        {isLongText && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedBookmarkIds((prev) => ({ ...prev, [b.id]: !isExpanded }))
                            }
                            className="mt-1 text-[11px] text-[#9e6f21] dark:text-[#d4a14d] hover:underline inline-flex items-center gap-0.5"
                          >
                            <span>{isExpanded ? 'عرض أقل' : 'عرض النص كاملاً'}</span>
                            {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="pt-3 border-t border-slate-100 dark:border-[#1f2b3d] flex items-center justify-between gap-2 text-[11px]">
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() =>
                            onOpenBookmarkInLibrary ? onOpenBookmarkInLibrary(b) : onNavigate('library')
                          }
                          className="text-slate-600 dark:text-slate-300 hover:text-[#0f1d2e] dark:hover:text-white inline-flex items-center gap-1 font-medium"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>المكتبة</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleInsertBookmarkToDraft(b)}
                          className="text-slate-600 dark:text-slate-300 hover:text-[#0f1d2e] dark:hover:text-white inline-flex items-center gap-1 font-medium"
                        >
                          <FilePenLine className="w-3 h-3" />
                          <span>للمحرر</span>
                        </button>
                      </div>

                      <div className="flex items-center gap-2">
                        {!b.note && !isEditingNote && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingNoteBookmarkId(b.id);
                              setBookmarkNoteText('');
                            }}
                            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                            title="إضافة ملحوظة"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleCopyBookmark(b)}
                          className={`inline-flex items-center gap-1 font-medium ${
                            isCopied
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-600 dark:text-slate-300 hover:text-[#0f1d2e] dark:hover:text-white'
                          }`}
                        >
                          {isCopied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          <span>{isCopied ? 'تم النسخ' : 'نسخ'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Slide-over Statutory Deadline Calculator Drawer */}
      {showDeadlineDrawer && (
        <div className="fixed inset-0 z-50 flex justify-end no-print">
          <div
            className="absolute inset-0 bg-[#0b111b]/50 backdrop-blur-[2px]"
            onClick={() => setShowDeadlineDrawer(false)}
          />
          <div
            dir="rtl"
            className="relative w-full max-w-2xl bg-[#f4f5f7] dark:bg-[#0a1019] h-full overflow-y-auto p-5 sm:p-6 shadow-2xl border-r border-slate-200 dark:border-[#1f2b3d] space-y-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-[#1f2b3d]">
              <div className="flex items-center gap-2">
                <Calculator className="w-4 h-4 text-[#9e6f21] dark:text-[#d4a14d]" />
                <h2 className="text-sm font-bold text-[#0f1d2e] dark:text-slate-100">
                  حاسبة المواعيد والمدد القانونية اليمنية
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowDeadlineDrawer(false)}
                aria-label="إغلاق حاسبة المواعيد"
                className="p-1.5 rounded-lg text-slate-500 hover:text-[#0f1d2e] dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <YemeniDeadlineCalculatorCard
              onSendToEditor={(text) => {
                setShowDeadlineDrawer(false);
                if (onInsertCitationToEditor) {
                  onInsertCitationToEditor(text);
                } else {
                  onNavigate('editor');
                }
              }}
              onOpenCalendar={() => {
                setShowDeadlineDrawer(false);
                onNavigate('calendar');
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
};
