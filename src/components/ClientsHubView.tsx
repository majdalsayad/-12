import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  FileBadge,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { getPoaValidity } from '../lib/poaUtils.ts';
import { ClientsView } from './ClientsView.tsx';
import { PowersOfAttorneyView } from './PowersOfAttorneyView.tsx';
import { ClientPortalView } from './ClientPortalView.tsx';
import { ClientPortalAlertBanner } from './ClientPortalAlertBanner.tsx';
import type {
  ClientPortalAlertItem,
  DecryptedPortalSubmissionItem,
} from '../lib/clientPortalAlerts.ts';
import type {
  CaseHearing,
  ClientPortalLink,
  ClientPortalRequest,
  ClientRecord,
  FeeAgreement,
  FeePayment,
  Firm,
  FirmMember,
  LegalCase,
  PowerOfAttorney,
} from '../types/legal.ts';

export type ClientsHubSubTab = 'clients' | 'poa' | 'portal';

interface ClientsHubViewProps {
  initialSubTab?: ClientsHubSubTab;
  initialPortalInnerTab?: 'inbox' | 'requests' | 'share_links' | 'preview';
  firm: Firm;
  firmId: string;
  currentMember: FirmMember;
  clients: ClientRecord[];
  cases: LegalCase[];
  hearings: Array<CaseHearing & { caseNumber: string; caseTitle: string; clientName: string }>;
  portalLinks: ClientPortalLink[];
  portalRequests?: ClientPortalRequest[];
  portalSubmissions?: DecryptedPortalSubmissionItem[];
  portalAlerts?: ClientPortalAlertItem[];
  feeAgreements: FeeAgreement[];
  feePayments: FeePayment[];
  poas: PowerOfAttorney[];
  onRefresh: () => Promise<void>;
  onOpenCase: (caseId: string) => void;
}

export const ClientsHubView: React.FC<ClientsHubViewProps> = ({
  initialSubTab = 'clients',
  initialPortalInnerTab,
  firm,
  firmId,
  currentMember,
  clients,
  cases,
  hearings,
  portalLinks,
  portalRequests = [],
  portalSubmissions = [],
  portalAlerts = [],
  feeAgreements,
  feePayments,
  poas,
  onRefresh,
  onOpenCase,
}) => {
  const [subTab, setSubTab] = useState<ClientsHubSubTab>(initialSubTab);
  const [portalInnerTab, setPortalInnerTab] = useState<
    'inbox' | 'requests' | 'share_links' | 'preview' | undefined
  >(initialPortalInnerTab);

  // Sync subTab whenever parent navigates directly to a deep-linked sub-section
  React.useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  const stats = useMemo(() => {
    const activeClients = clients.filter((c) => c.status === 'active').length;
    const activePoas = poas.filter((p) => {
      const v = getPoaValidity(p);
      return v.state === 'active' || v.state === 'expiring_soon';
    }).length;
    const alertPoas = poas.filter((p) => {
      const v = getPoaValidity(p);
      return v.state === 'expiring_soon' || v.state === 'expired';
    }).length;
    const activeLinks = portalLinks.filter((l) => l.isActive).length;
    return { activeClients, activePoas, alertPoas, activeLinks };
  }, [clients, poas, portalLinks]);

  return (
    <div dir="rtl" className="space-y-6 animate-view-enter">
      {/* Unified Clients Hub Header & Underline Tabs */}
      <div className="bg-white dark:bg-[#111a26] border border-slate-200/90 dark:border-[#1f2b3d] rounded-2xl overflow-hidden">
        <div className="px-5 sm:px-6 pt-5 pb-4 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-lg sm:text-xl font-bold text-[#0f1d2e] dark:text-slate-100">
              الموكلون والوكالات
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              إدارة ملفات الموكلين، وتوثيق الوكالات الشرعية وصلاحياتها، ومشاركة روابط بوابة المتابعة المشفّرة.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs shrink-0">
            <div>
              <span className="text-slate-500 dark:text-slate-400 block text-[11px]">موكلون نشطون</span>
              <span className="text-lg font-bold font-mono-num text-[#0f1d2e] dark:text-slate-100">
                {stats.activeClients}
              </span>
            </div>
            <div className="h-7 w-px bg-slate-200 dark:bg-[#1f2b3d] hidden sm:block" />
            <div>
              <span className="text-slate-500 dark:text-slate-400 block text-[11px]">وكالات سارية</span>
              <span className="text-lg font-bold font-mono-num text-emerald-700 dark:text-emerald-400">
                {stats.activePoas}
              </span>
            </div>
            <div className="h-7 w-px bg-slate-200 dark:bg-[#1f2b3d] hidden sm:block" />
            <div>
              <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1 text-[11px]">
                {stats.alertPoas > 0 && <AlertTriangle className="w-3 h-3 text-[#9e6f21] dark:text-[#d4a14d]" />}
                <span>تحتاج تجديداً</span>
              </span>
              <span
                className={`text-lg font-bold font-mono-num ${
                  stats.alertPoas > 0
                    ? 'text-[#9e6f21] dark:text-[#d4a14d]'
                    : 'text-[#0f1d2e] dark:text-slate-100'
                }`}
              >
                {stats.alertPoas}
              </span>
            </div>
            <div className="h-7 w-px bg-slate-200 dark:bg-[#1f2b3d] hidden sm:block" />
            <div>
              <span className="text-slate-500 dark:text-slate-400 block text-[11px]">روابط البوابة</span>
              <span className="text-lg font-bold font-mono-num text-[#0f1d2e] dark:text-slate-100">
                {stats.activeLinks}
              </span>
            </div>
          </div>
        </div>

        {/* Underline Sub-Tab Navigation */}
        <div className="px-5 sm:px-6 border-t border-slate-100 dark:border-[#1f2b3d] flex items-center gap-1 overflow-x-auto">
          <button
            type="button"
            onClick={() => setSubTab('clients')}
            className={`px-4 py-3 text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
              subTab === 'clients'
                ? 'border-[#9e6f21] dark:border-[#d4a14d] text-[#0f1d2e] dark:text-white'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Users className="w-4 h-4 shrink-0" />
            <span>دليل الموكلين</span>
            <span className="font-mono-num text-[11px] opacity-70">{clients.length}</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('poa')}
            className={`px-4 py-3 text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
              subTab === 'poa'
                ? 'border-[#9e6f21] dark:border-[#d4a14d] text-[#0f1d2e] dark:text-white'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <FileBadge className="w-4 h-4 shrink-0" />
            <span>سجل الوكالات الشرعية</span>
            <span className="font-mono-num text-[11px] opacity-70">{poas.length}</span>
            {stats.alertPoas > 0 && (
              <span className="font-mono-num text-[11px] font-bold text-[#9e6f21] dark:text-[#d4a14d]">
                · {stats.alertPoas} للتجديد
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setSubTab('portal')}
            className={`px-4 py-3 text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
              subTab === 'portal'
                ? 'border-[#9e6f21] dark:border-[#d4a14d] text-[#0f1d2e] dark:text-white'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>بوابة الموكلين</span>
            <span className="font-mono-num text-[11px] opacity-70">{stats.activeLinks}</span>
            {portalAlerts.length > 0 && (
              <span className="font-mono-num text-[11px] font-bold text-rose-600 dark:text-rose-400">
                · {portalAlerts.length} تنبيه
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Inline Portal Alerts when browsing clients or POAs */}
      {subTab !== 'portal' && portalAlerts.length > 0 && (
        <ClientPortalAlertBanner
          alerts={portalAlerts}
          compact
          maxVisible={2}
          onOpenPortal={(tab) => {
            setPortalInnerTab(tab || 'inbox');
            setSubTab('portal');
          }}
          onOpenCase={onOpenCase}
        />
      )}

      {/* Active Sub-View */}
      {subTab === 'clients' && (
        <ClientsView
          firm={firm}
          firmId={firmId}
          currentMember={currentMember}
          clients={clients}
          cases={cases}
          onRefresh={onRefresh}
          onOpenCase={onOpenCase}
        />
      )}

      {subTab === 'poa' && (
        <PowersOfAttorneyView
          firm={firm}
          currentMember={currentMember}
          clients={clients}
          cases={cases}
          poas={poas}
          onRefresh={onRefresh}
        />
      )}

      {subTab === 'portal' && (
        <ClientPortalView
          firm={firm}
          currentMember={currentMember}
          clients={clients}
          cases={cases}
          hearings={hearings}
          portalLinks={portalLinks}
          portalRequests={portalRequests}
          portalSubmissions={portalSubmissions}
          portalAlerts={portalAlerts}
          feeAgreements={feeAgreements}
          feePayments={feePayments}
          poas={poas}
          initialInnerTab={portalInnerTab}
          onRefresh={onRefresh}
          onOpenCase={onOpenCase}
        />
      )}
    </div>
  );
};
