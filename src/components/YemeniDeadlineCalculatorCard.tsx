import React, { useMemo, useState } from 'react';
import { CalendarDays, Check, Copy, FilePenLine, Timer } from 'lucide-react';
import {
  YEMENI_DEADLINE_RULES,
  calculateYemeniDeadline,
} from '../lib/yemeniDeadlines.ts';

interface YemeniDeadlineCalculatorCardProps {
  onSendToEditor?: (citationText: string) => void;
  onOpenCalendar?: () => void;
}

const URGENCY_LABELS_AR: Record<
  'expired' | 'urgent' | 'upcoming' | 'safe',
  { text: string; className: string }
> = {
  expired: {
    text: 'منتهي الميعاد',
    className: 'text-red-700 dark:text-red-400',
  },
  urgent: {
    text: 'عاجل (5 أيام أو أقل)',
    className: 'text-red-700 dark:text-red-400',
  },
  upcoming: {
    text: 'قريب (خلال 15 يوماً)',
    className: 'text-amber-700 dark:text-amber-400',
  },
  safe: {
    text: 'ضمن المهلة القانونية',
    className: 'text-emerald-700 dark:text-emerald-400',
  },
};

export const YemeniDeadlineCalculatorCard: React.FC<YemeniDeadlineCalculatorCardProps> = ({
  onSendToEditor,
  onOpenCalendar,
}) => {
  const [ruleId, setRuleId] = useState<string>(YEMENI_DEADLINE_RULES[0].id);
  const [startDate, setStartDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [copied, setCopied] = useState(false);

  const calculation = useMemo(() => {
    try {
      return calculateYemeniDeadline(ruleId, startDate);
    } catch {
      return null;
    }
  }, [ruleId, startDate]);

  const buildSummaryText = () => {
    if (!calculation) return '';
    const remainingText =
      calculation.remainingDays < 0
        ? `مضى على الميعاد ${Math.abs(calculation.remainingDays)} يوماً`
        : calculation.remainingDays === 0
        ? 'آخر يوم للمهلة هو اليوم'
        : `متبقٍ ${calculation.remainingDays} يوماً`;
    return [
      `حساب ميعاد إجرائي يمني: ${calculation.rule.title}`,
      `تاريخ البدء (الحكم / الإعلان): ${calculation.startDate}`,
      `المدة القانونية: ${calculation.rule.days} يوماً (${calculation.rule.legalBasis})`,
      `آخر يوم للمهلة: ${calculation.dueDate} (${remainingText})`,
      `المرجع: ${calculation.rule.lawTitle}`,
      `ملاحظة: ${calculation.rule.notes}`,
    ].join('\n');
  };

  const handleCopy = () => {
    const text = buildSummaryText();
    if (!text) return;
    void navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSendToEditor = () => {
    const text = buildSummaryText();
    if (!text || !onSendToEditor) return;
    onSendToEditor(text);
  };

  const urgencyMeta = calculation ? URGENCY_LABELS_AR[calculation.urgency] : null;

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Timer className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0" />
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              حاسبة مواعيد الطعن والإجراءات اليمنية
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              حساب فوري لآخر يوم للمهلة النظامية وفق قانون المرافعات والإجراءات الجزائية والتحكيم
            </p>
          </div>
        </div>
        {onOpenCalendar && (
          <button
            type="button"
            onClick={onOpenCalendar}
            className="text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <CalendarDays className="w-3.5 h-3.5" />
            <span>تثبيت في التقويم</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
        <div className="md:col-span-5 space-y-1.5">
          <label
            htmlFor="deadline-rule-select"
            className="block text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            نوع الميعاد القانوني
          </label>
          <select
            id="deadline-rule-select"
            value={ruleId}
            onChange={(e) => setRuleId(e.target.value)}
            className="w-full px-3 py-2.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-amber-600/40"
          >
            {YEMENI_DEADLINE_RULES.map((rule) => (
              <option key={rule.id} value={rule.id}>
                {rule.title} ({rule.days} يوماً)
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-3 space-y-1.5">
          <label
            htmlFor="deadline-start-date"
            className="block text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            تاريخ الحكم أو الإعلان
          </label>
          <input
            id="deadline-start-date"
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="w-full px-3 py-2 text-xs font-mono-num border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-amber-600/40"
          />
        </div>

        <div className="md:col-span-4 flex flex-wrap items-center gap-2 md:justify-end">
          <button
            type="button"
            onClick={handleCopy}
            className="px-3.5 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600" />
                <span>تم النسخ</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>نسخ النتيجة</span>
              </>
            )}
          </button>
          {onSendToEditor && (
            <button
              type="button"
              onClick={handleSendToEditor}
              className="px-3.5 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <FilePenLine className="w-3.5 h-3.5" />
              <span>إدراج بالمحرر</span>
            </button>
          )}
        </div>
      </div>

      {calculation && urgencyMeta && (
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div>
            <p className="text-slate-500 dark:text-slate-400">آخر يوم للمهلة النظامية</p>
            <p className="text-xl font-bold font-mono-num text-slate-900 dark:text-slate-100 mt-1">
              {calculation.dueDate}
            </p>
          </div>

          <div>
            <p className="text-slate-500 dark:text-slate-400">المدة المتبقية والحالة</p>
            <p className={`text-sm font-semibold mt-1.5 ${urgencyMeta.className}`}>
              {calculation.remainingDays < 0 ? (
                <span>
                  انتهى منذ <span className="font-mono-num">{Math.abs(calculation.remainingDays)}</span> يوم
                </span>
              ) : calculation.remainingDays === 0 ? (
                <span>ينتهي اليوم</span>
              ) : (
                <span>
                  متبقٍ <span className="font-mono-num">{calculation.remainingDays}</span> يوم
                </span>
              )}
              {' · '}
              {urgencyMeta.text}
            </p>
          </div>

          <div>
            <p className="text-slate-500 dark:text-slate-400">السند القانوني</p>
            <p className="font-medium text-slate-900 dark:text-slate-100 mt-1.5">
              {calculation.rule.legalBasis}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
              {calculation.rule.notes}
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
