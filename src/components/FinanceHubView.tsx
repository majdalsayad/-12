import React, { useEffect, useMemo, useState } from 'react';
import {
  Calculator,
  Receipt,
  Wallet,
} from 'lucide-react';
import { summarizeBillingByCurrency } from '../lib/billingAnalytics.ts';
import { BillingAndFeesView } from './BillingAndFeesView.tsx';
import { FirmExpensesPanel, loadFirmExpenses } from './FirmExpensesPanel.tsx';
import { CourtFeesCalculatorView } from './CourtFeesCalculatorView.tsx';
import { ClientPortalAlertBanner } from './ClientPortalAlertBanner.tsx';
import type { ClientPortalAlertItem } from '../lib/clientPortalAlerts.ts';
import {
  FEE_CURRENCY_LABELS_AR,
  type ClientRecord,
  type FeeAgreement,
  type FeePayment,
  type Firm,
  type FirmMember,
  type LegalCase,
} from '../types/legal.ts';

export type FinanceHubSubTab = 'fees' | 'expenses' | 'court_fees';

interface FinanceHubViewProps {
  initialSubTab?: FinanceHubSubTab;
  firm: Firm;
  currentMember: FirmMember;
  clients: ClientRecord[];
  cases: LegalCase[];
  agreements: FeeAgreement[];
  payments: FeePayment[];
  portalAlerts?: ClientPortalAlertItem[];
  onRefresh: () => Promise<void>;
  onOpenClientPortal?: () => void;
}

export const FinanceHubView: React.FC<FinanceHubViewProps> = ({
  initialSubTab = 'fees',
  firm,
  currentMember,
  clients,
  cases,
  agreements,
  payments,
  portalAlerts = [],
  onRefresh,
  onOpenClientPortal,
}) => {
  const [subTab, setSubTab] = useState<FinanceHubSubTab>(initialSubTab);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  const expenses = useMemo(() => loadFirmExpenses(firm.id), [firm.id, subTab]);

  const summaries = useMemo(
    () =>
      summarizeBillingByCurrency({
        agreements,
        payments,
        expenses,
      }),
    [agreements, payments, expenses]
  );

  return (
    <div dir="rtl" className="space-y-6 animate-view-enter">
      {/* Unified Finance Hub Header & Underline Tabs */}
      <div className="bg-white dark:bg-[#111a26] border border-slate-200/90 dark:border-[#1f2b3d] rounded-2xl overflow-hidden">
        <div className="px-5 sm:px-6 pt-5 pb-4 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-lg sm:text-xl font-bold text-[#0f1d2e] dark:text-slate-100">
              المركز المالي والأتعاب
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              عقود الأتعاب وسندات القبض، المصروفات القضائية التشغيلية، وحاسبة الرسوم القضائية في لوحة واحدة.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs shrink-0">
            {summaries.length === 0 ? (
              <span className="text-xs text-slate-500 dark:text-slate-400">
                لا توجد قيود مالية مسجلة بعد
              </span>
            ) : (
              summaries.map((s, idx) => (
                <React.Fragment key={s.currency}>
                  {idx > 0 && <div className="h-7 w-px bg-slate-200 dark:bg-[#1f2b3d] hidden sm:block" />}
                  <div className="space-y-0.5">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                      {FEE_CURRENCY_LABELS_AR[s.currency]}
                    </span>
                    <div className="flex flex-wrap items-center gap-2 font-mono-num text-xs font-semibold">
                      <span className="text-emerald-700 dark:text-emerald-400">
                        تحصيل {s.totalPaid.toLocaleString('en-US')}
                      </span>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <span className="text-[#9e6f21] dark:text-[#d4a14d]">
                        متبقي {s.totalRemaining.toLocaleString('en-US')}
                      </span>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <span className="text-rose-700 dark:text-rose-400">
                        مصروف {s.totalExpenses.toLocaleString('en-US')}
                      </span>
                    </div>
                  </div>
                </React.Fragment>
              ))
            )}
          </div>
        </div>

        {/* Underline Sub-Tab Navigation */}
        <div className="px-5 sm:px-6 border-t border-slate-100 dark:border-[#1f2b3d] flex items-center gap-1 overflow-x-auto">
          <button
            type="button"
            onClick={() => setSubTab('fees')}
            className={`px-4 py-3 text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
              subTab === 'fees'
                ? 'border-[#9e6f21] dark:border-[#d4a14d] text-[#0f1d2e] dark:text-white'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Wallet className="w-4 h-4 shrink-0" />
            <span>الأتعاب والفواتير</span>
            <span className="font-mono-num text-[11px] opacity-70">{agreements.length}</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('expenses')}
            className={`px-4 py-3 text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
              subTab === 'expenses'
                ? 'border-[#9e6f21] dark:border-[#d4a14d] text-[#0f1d2e] dark:text-white'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Receipt className="w-4 h-4 shrink-0" />
            <span>المصروفات القضائية</span>
            <span className="font-mono-num text-[11px] opacity-70">{expenses.length}</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('court_fees')}
            className={`px-4 py-3 text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
              subTab === 'court_fees'
                ? 'border-[#9e6f21] dark:border-[#d4a14d] text-[#0f1d2e] dark:text-white'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Calculator className="w-4 h-4 shrink-0" />
            <span>حاسبة الرسوم</span>
          </button>
        </div>
      </div>

      {/* Fee Receipt Alerts from Client Portal */}
      {portalAlerts.some((a) => a.submissionType === 'fee_receipt') && (
        <ClientPortalAlertBanner
          alerts={portalAlerts.filter((a) => a.submissionType === 'fee_receipt')}
          title="إثباتات سداد واردة من بوابة الموكلين"
          compact
          maxVisible={3}
          onOpenPortal={onOpenClientPortal ? () => onOpenClientPortal() : undefined}
        />
      )}

      {/* Active Sub-View */}
      {subTab === 'fees' && (
        <BillingAndFeesView
          firm={firm}
          currentMember={currentMember}
          clients={clients}
          cases={cases}
          agreements={agreements}
          payments={payments}
          onRefresh={onRefresh}
        />
      )}

      {subTab === 'expenses' && (
        <FirmExpensesPanel
          firmId={firm.id}
          firm={firm}
          currentMember={currentMember}
          cases={cases}
        />
      )}

      {subTab === 'court_fees' && (
        <CourtFeesCalculatorView
          clients={clients}
          cases={cases}
          firmId={firm.id}
          firm={firm}
        />
      )}
    </div>
  );
};
