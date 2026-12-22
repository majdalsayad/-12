import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, MessageCircle } from 'lucide-react';
import { CalendarDiaryView } from './CalendarDiaryView.tsx';
import { WhatsAppRemindersPanel } from './WhatsAppRemindersPanel.tsx';
import type { FirmCaseScheduleBundle } from '../services/firmService.ts';
import type {
  ClientRecord,
  Firm,
  FirmMember,
  LegalAppointment,
  LegalCase,
} from '../types/legal.ts';

export type CalendarHubSubTab = 'calendar' | 'whatsapp';

interface CalendarHubViewProps {
  initialSubTab?: CalendarHubSubTab;
  firm: Firm;
  currentMember: FirmMember;
  members: FirmMember[];
  clients: ClientRecord[];
  cases: LegalCase[];
  appointments: LegalAppointment[];
  caseSchedules: FirmCaseScheduleBundle;
  calendarTokenVersion: number;
  onCalendarTokenChanged: () => void;
  onRefresh: () => Promise<void>;
  onOpenCase: (caseId: string) => void;
}

export const CalendarHubView: React.FC<CalendarHubViewProps> = ({
  initialSubTab = 'calendar',
  firm,
  currentMember,
  members,
  clients,
  cases,
  appointments,
  caseSchedules,
  calendarTokenVersion,
  onCalendarTokenChanged,
  onRefresh,
  onOpenCase,
}) => {
  const [subTab, setSubTab] = useState<CalendarHubSubTab>(initialSubTab);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  const metrics = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const upcomingHearings = caseSchedules.hearings.filter(
      (h) => h.status === 'scheduled' && h.hearingDate >= today
    ).length;
    const upcomingAppointments = appointments.filter(
      (a) => a.status === 'scheduled' && a.date >= today
    ).length;
    const reachableClients = clients.filter((c) => Boolean(c.phone && c.phone.trim())).length;
    return { upcomingHearings, upcomingAppointments, reachableClients };
  }, [caseSchedules.hearings, appointments, clients]);

  return (
    <div dir="rtl" className="space-y-6 animate-view-enter">
      {/* Unified Executive Header with Underline Tabs */}
      <div className="bg-white dark:bg-[#111a26] border border-slate-200/90 dark:border-[#1f2b3d] rounded-2xl overflow-hidden">
        <div className="px-5 sm:px-6 pt-5 pb-4 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-lg sm:text-xl font-bold text-[#0f1d2e] dark:text-slate-100">
              التقويم والتنبيهات
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              متابعة الجلسات القضائية والمواعيد وإرسال رسائل التذكير للعملاء عبر واتساب من مكان واحد.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs shrink-0">
            <div>
              <span className="text-slate-500 dark:text-slate-400 block text-[11px]">جلسات قادمة</span>
              <span className="text-lg font-bold font-mono-num text-[#0f1d2e] dark:text-slate-100">
                {metrics.upcomingHearings}
              </span>
            </div>
            <div className="h-7 w-px bg-slate-200 dark:bg-[#1f2b3d] hidden sm:block" />
            <div>
              <span className="text-slate-500 dark:text-slate-400 block text-[11px]">مواعيد مجدولة</span>
              <span className="text-lg font-bold font-mono-num text-[#0f1d2e] dark:text-slate-100">
                {metrics.upcomingAppointments}
              </span>
            </div>
            <div className="h-7 w-px bg-slate-200 dark:bg-[#1f2b3d] hidden sm:block" />
            <div>
              <span className="text-slate-500 dark:text-slate-400 block text-[11px]">جهات اتصال واتساب</span>
              <span className="text-lg font-bold font-mono-num text-[#9e6f21] dark:text-[#d4a14d]">
                {metrics.reachableClients}
              </span>
            </div>
          </div>
        </div>

        <div className="px-5 sm:px-6 border-t border-slate-100 dark:border-[#1f2b3d] flex items-center gap-1 overflow-x-auto">
          <button
            type="button"
            onClick={() => setSubTab('calendar')}
            className={`relative px-4 py-3 text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
              subTab === 'calendar'
                ? 'border-[#9e6f21] dark:border-[#d4a14d] text-[#0f1d2e] dark:text-white'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <CalendarDays className="w-4 h-4 shrink-0" />
            <span>التقويم والمفكرة</span>
            <span className="font-mono-num text-[11px] opacity-70">
              {metrics.upcomingHearings + metrics.upcomingAppointments}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('whatsapp')}
            className={`relative px-4 py-3 text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
              subTab === 'whatsapp'
                ? 'border-[#9e6f21] dark:border-[#d4a14d] text-[#0f1d2e] dark:text-white'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <MessageCircle className="w-4 h-4 shrink-0" />
            <span>تنبيهات الواتساب</span>
            <span className="font-mono-num text-[11px] opacity-70">
              {metrics.reachableClients}
            </span>
          </button>
        </div>
      </div>

      {subTab === 'calendar' && (
        <CalendarDiaryView
          firm={firm}
          currentMember={currentMember}
          members={members}
          clients={clients}
          cases={cases}
          appointments={appointments}
          caseSchedules={caseSchedules}
          calendarTokenVersion={calendarTokenVersion}
          onCalendarTokenChanged={onCalendarTokenChanged}
          onRefresh={onRefresh}
          onOpenCase={onOpenCase}
        />
      )}

      {subTab === 'whatsapp' && (
        <WhatsAppRemindersPanel
          firmName={firm.name}
          clients={clients}
          cases={cases}
          appointments={appointments}
        />
      )}
    </div>
  );
};
