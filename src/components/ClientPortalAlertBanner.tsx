import React from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  FileUp,
  MessageSquare,
  Wallet,
  ShieldAlert,
} from 'lucide-react';
import {
  summarizePortalAlerts,
  type ClientPortalAlertItem,
} from '../lib/clientPortalAlerts.ts';

interface Props {
  alerts: ClientPortalAlertItem[];
  title?: string;
  compact?: boolean;
  maxVisible?: number;
  onOpenPortal?: (tab?: 'inbox' | 'requests' | 'share_links') => void;
  onOpenCase?: (caseId: string) => void;
}

export const ClientPortalAlertBanner: React.FC<Props> = ({
  alerts,
  title = 'تنبيهات بوابة الموكلين التفاعلية',
  compact = false,
  maxVisible = 3,
  onOpenPortal,
  onOpenCase,
}) => {
  if (!alerts.length) return null;

  const summary = summarizePortalAlerts(alerts);
  const visible = alerts.slice(0, maxVisible);
  const remaining = Math.max(0, alerts.length - visible.length);
  const hasUrgent = summary.urgentCount > 0;

  const getItemIcon = (item: ClientPortalAlertItem) => {
    if (item.submissionType === 'document_upload') return <FileUp className="w-4 h-4 shrink-0" />;
    if (item.submissionType === 'fee_receipt') return <Wallet className="w-4 h-4 shrink-0" />;
    if (item.submissionType === 'client_inquiry') return <MessageSquare className="w-4 h-4 shrink-0" />;
    if (item.severity === 'urgent') return <AlertTriangle className="w-4 h-4 shrink-0" />;
    return <Bell className="w-4 h-4 shrink-0" />;
  };

  return (
    <div
      className={`rounded-2xl border overflow-hidden shadow-sm ${
        hasUrgent
          ? 'bg-amber-50/80 dark:bg-amber-950/20 border-amber-300 dark:border-amber-700/70'
          : 'bg-[#0f2137]/[0.03] dark:bg-slate-900 border-[#9e6f21]/30 dark:border-[#d4a14d]/30'
      }`}
    >
      <div
        className={`flex flex-wrap items-center justify-between gap-3 ${
          compact ? 'px-4 py-3' : 'px-5 py-3.5'
        } bg-[#0f2137] text-white`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-[#9e6f21]/25 border border-[#d4a14d]/40 flex items-center justify-center text-[#d4a14d] shrink-0">
            <ShieldAlert className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-xs sm:text-sm font-extrabold truncate">{title}</h3>
            <p className="text-[11px] text-slate-300 truncate">
              {summary.total} تنبيه نشط
              {summary.urgentCount > 0 ? ` · ${summary.urgentCount} عاجل` : ''}
              {summary.awaitingAdminDecisionCount > 0
                ? ` · ${summary.awaitingAdminDecisionCount} بانتظار قرار المالك/الشريك`
                : ''}
            </p>
          </div>
        </div>

        {onOpenPortal && (
          <button
            type="button"
            onClick={() =>
              onOpenPortal(summary.pendingSubmissionsCount > 0 ? 'inbox' : 'requests')
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#9e6f21] hover:bg-[#875e1c] text-white text-xs font-bold whitespace-nowrap transition-colors shrink-0"
          >
            <span>فتح الوارد والموافقات</span>
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div className={`divide-y divide-slate-200/70 dark:divide-slate-800 ${compact ? 'px-4' : 'px-5'}`}>
        {visible.map((item) => {
          const iconTone =
            item.severity === 'urgent'
              ? 'text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/60'
              : item.severity === 'action'
                ? 'text-[#9e6f21] dark:text-[#d4a14d] bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/60'
                : 'text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800/60';

          return (
            <div
              key={item.id}
              className={`${compact ? 'py-2.5' : 'py-3'} flex flex-col sm:flex-row sm:items-start justify-between gap-2.5`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <div className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 mt-0.5 ${iconTone}`}>
                  {getItemIcon(item)}
                </div>
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                    <span className="font-extrabold text-[#0f2137] dark:text-slate-100">
                      {item.title}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      · {item.statusLabel}
                    </span>
                  </div>
                  <p className="text-[11px] sm:text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                    <span className="font-bold text-[#9e6f21] dark:text-[#d4a14d]">السبب: </span>
                    {item.reason}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0 sm:mt-0.5">
                {item.caseId && onOpenCase && (
                  <button
                    type="button"
                    onClick={() => onOpenCase(item.caseId!)}
                    className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] font-bold text-[#0f2137] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap"
                  >
                    فتح القضية
                  </button>
                )}
                {onOpenPortal && (
                  <button
                    type="button"
                    onClick={() => onOpenPortal(item.kind === 'submission' ? 'inbox' : 'requests')}
                    className="px-2.5 py-1 rounded-lg bg-[#0f2137]/10 dark:bg-slate-800 text-[11px] font-bold text-[#0f2137] dark:text-[#d4a14d] hover:bg-[#0f2137]/20 dark:hover:bg-slate-700 whitespace-nowrap"
                  >
                    معالجة
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {remaining > 0 && onOpenPortal && (
        <div className="px-5 py-2 bg-white/60 dark:bg-slate-900/80 border-t border-slate-200/70 dark:border-slate-800 flex items-center justify-between text-[11px]">
          <span className="text-slate-600 dark:text-slate-400">
            يوجد {remaining} تنبيه إضافي بحاجة للمراجعة.
          </span>
          <button
            type="button"
            onClick={() => onOpenPortal('inbox')}
            className="font-bold text-[#9e6f21] dark:text-[#d4a14d] hover:underline whitespace-nowrap"
          >
            عرض جميع التنبيهات ({alerts.length})
          </button>
        </div>
      )}
    </div>
  );
};
