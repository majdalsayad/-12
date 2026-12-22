import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  X,
  Briefcase,
  Users,
  FilePenLine,
  FileBadge,
  Wallet,
  Calendar,
  Library,
  Gavel,
  CornerDownLeft,
  ArrowLeft,
  BrainCircuit,
  Calculator,
  GitCompareArrows,
  ListChecks,
  FileSignature,
  ShieldCheck,
  Building2,
  Award,
  Archive,
  FolderTree,
} from 'lucide-react';
import {
  GLOBAL_SEARCH_CATEGORY_LABELS,
  runGlobalSearch,
  type GlobalSearchCategory,
  type GlobalSearchItem,
} from '../lib/globalSearch.ts';
import type { NavTab } from './DashboardView.tsx';
import type {
  CaseHearing,
  ClientRecord,
  FeeAgreement,
  LegalAppointment,
  LegalCase,
  LegalDraft,
  PowerOfAttorney,
  YemeniLegislation,
} from '../types/legal.ts';

interface QuickCommand {
  id: string;
  label: string;
  description: string;
  shortcut?: string;
  keywords: string;
  targetTab: NavTab;
  icon: React.ReactNode;
}

const QUICK_COMMANDS: QuickCommand[] = [
  {
    id: 'cmd_cases',
    label: 'فتح القضايا / قضية جديدة',
    description: 'إدارة ملفات القضايا ومتابعة الجلسات والمستندات',
    shortcut: 'Alt+C',
    keywords: 'قضايا قضية جديدة ملف جلسة cases',
    targetTab: 'cases',
    icon: <Briefcase className="w-4 h-4 text-amber-700 dark:text-amber-400" />,
  },
  {
    id: 'cmd_editor',
    label: 'محرر العرائض والمذكرات',
    description: 'كتابة واعتماد العرائض والمذكرات بترويسة المكتب',
    shortcut: 'Alt+E',
    keywords: 'محرر عريضة مذكرة صياغة مسودة editor draft',
    targetTab: 'editor',
    icon: <FilePenLine className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />,
  },
  {
    id: 'cmd_wizard',
    label: 'معالج العرائض الذكي',
    description: 'إنشاء عريضة دعوى خطوة بخطوة',
    keywords: 'معالج عريضة دعوى wizard',
    targetTab: 'wizard',
    icon: <ListChecks className="w-4 h-4 text-[#9e6f21] dark:text-[#d4a14d]" />,
  },
  {
    id: 'cmd_contracts',
    label: 'مولد العقود الذكي',
    description: 'صياغة ومراجعة العقود والاتفاقيات',
    keywords: 'عقد عقود اتفاقية مولد contracts',
    targetTab: 'contracts',
    icon: <FileSignature className="w-4 h-4 text-sky-700 dark:text-sky-400" />,
  },
  {
    id: 'cmd_diff',
    label: 'المقارنة الذكية للمستندات',
    description: 'رصد الفروقات الجوهرية بين نسختين من عقد أو مذكرة',
    keywords: 'مقارنة فروقات diff نسخ',
    targetTab: 'diff_compare',
    icon: <GitCompareArrows className="w-4 h-4 text-slate-700 dark:text-slate-300" />,
  },
  {
    id: 'cmd_agents',
    label: 'استوديو الوكلاء الذكيين',
    description: 'تحليل الدفوع، تقييم العرائض، وحساب المواعيد',
    shortcut: 'Alt+A',
    keywords: 'وكلاء ذكاء مساعد دفوع تحليل agents',
    targetTab: 'agents',
    icon: <BrainCircuit className="w-4 h-4 text-[#9e6f21] dark:text-[#d4a14d]" />,
  },
  {
    id: 'cmd_trainee_mentor',
    label: 'وكيل تقييم وتأهيل المتدربين والاختبارات',
    description: 'تقييم المتدربين، تصميم وتصحيح الاختبارات، ورفع التقارير للمالك',
    keywords: 'متدربين تقييم اختبار قدرات وكيل اشراف trainee mentor exam',
    targetTab: 'trainee_mentor',
    icon: <Award className="w-4 h-4 text-[#9e6f21] dark:text-[#d4a14d]" />,
  },
  {
    id: 'cmd_library',
    label: 'المكتبة والبحث التشريعي',
    description: 'البحث في القوانين والتشريعات اليمنية',
    shortcut: 'Alt+L',
    keywords: 'مكتبة بحث قانون تشريع مادة library',
    targetTab: 'library',
    icon: <Library className="w-4 h-4 text-slate-700 dark:text-slate-300" />,
  },
  {
    id: 'cmd_archive',
    label: 'الأرشيف القانوني المنظم',
    description: 'تصفح وفهرسة الملفات والسوابق والقضايا المنتهية والمسودات المعتمدة',
    keywords: 'أرشيف فهرسة ملفات محفوظات قضايا منتهية archive',
    targetTab: 'archive',
    icon: <Archive className="w-4 h-4 text-[#9e6f21] dark:text-[#d4a14d]" />,
  },
  {
    id: 'cmd_archive_curator',
    label: 'وكيل الأرشيف والمعرفة القانونية',
    description: 'إشراف ذكي على فهرسة الأرشيف وترتيب قسم المعرفة تحت توجيه المالك',
    keywords: 'وكيل أرشيف معرفة فهرسة ترتيب إشراف curator archive',
    targetTab: 'archive_curator',
    icon: <FolderTree className="w-4 h-4 text-[#9e6f21] dark:text-[#d4a14d]" />,
  },
  {
    id: 'cmd_calendar',
    label: 'التقويم والمفكرة القانونية',
    description: 'متابعة مواعيد الجلسات والمهام',
    shortcut: 'Alt+T',
    keywords: 'تقويم مفكرة جلسات مواعيد calendar',
    targetTab: 'calendar',
    icon: <Calendar className="w-4 h-4 text-blue-700 dark:text-blue-400" />,
  },
  {
    id: 'cmd_fees',
    label: 'حاسبة الرسوم القضائية',
    description: 'تقدير الرسوم القضائية وفق القواعد المعمول بها',
    keywords: 'حاسبة رسوم قضائية fees calculator',
    targetTab: 'court_fees',
    icon: <Calculator className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />,
  },
  {
    id: 'cmd_poa',
    label: 'سجل الوكالات الشرعية',
    description: 'مراقبة صلاحيات الوكالات وتواريخ انتهائها',
    keywords: 'وكالات وكالة شرعية poa',
    targetTab: 'poa_registry',
    icon: <FileBadge className="w-4 h-4 text-amber-700 dark:text-amber-400" />,
  },
  {
    id: 'cmd_billing',
    label: 'أتعاب المحاماة والفواتير',
    description: 'متابعة الاتفاقيات والدفعات والمتبقي',
    keywords: 'أتعاب فواتير مدفوعات مالية billing',
    targetTab: 'fee_management',
    icon: <Wallet className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />,
  },
  {
    id: 'cmd_portal',
    label: 'بوابة الموكلين الآمنة',
    description: 'إدارة روابط المتابعة الخاصة بالموكلين',
    keywords: 'بوابة موكلين رابط portal',
    targetTab: 'client_portal',
    icon: <ShieldCheck className="w-4 h-4 text-slate-700 dark:text-slate-300" />,
  },
  {
    id: 'cmd_firm',
    label: 'إدارة المكتب والصلاحيات',
    description: 'الأعضاء، الترويسة، الجلسات، وسجل التدقيق',
    keywords: 'إدارة مكتب أعضاء صلاحيات مالك أمان firm admin',
    targetTab: 'firm',
    icon: <Building2 className="w-4 h-4 text-slate-700 dark:text-slate-300" />,
  },
];

interface GlobalSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  cases: LegalCase[];
  clients: ClientRecord[];
  drafts: LegalDraft[];
  poas: PowerOfAttorney[];
  feeAgreements: FeeAgreement[];
  appointments: LegalAppointment[];
  hearings: CaseHearing[];
  customLaws: YemeniLegislation[];
  onSelectResult: (item: GlobalSearchItem) => void;
  onNavigateTab?: (tab: NavTab) => void;
}

const CATEGORY_ICON: Record<Exclude<GlobalSearchCategory, 'all'>, React.ReactNode> = {
  case: <Briefcase className="w-4 h-4 text-amber-600" />,
  client: <Users className="w-4 h-4 text-sky-600" />,
  draft: <FilePenLine className="w-4 h-4 text-emerald-600" />,
  poa: <FileBadge className="w-4 h-4 text-amber-700" />,
  fee: <Wallet className="w-4 h-4 text-emerald-700" />,
  schedule: <Calendar className="w-4 h-4 text-blue-600" />,
  law: <Library className="w-4 h-4 text-slate-600 dark:text-slate-300" />,
  precedent: <Gavel className="w-4 h-4 text-[#9e6f21] dark:text-[#d4a14d]" />,
};

type PaletteRow =
  | { kind: 'command'; command: QuickCommand }
  | { kind: 'result'; item: GlobalSearchItem };

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({
  isOpen,
  onClose,
  cases,
  clients,
  drafts,
  poas,
  feeAgreements,
  appointments,
  hearings,
  customLaws,
  onSelectResult,
  onNavigateTab,
}) => {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<GlobalSearchCategory>('all');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 40);
    } else {
      setQuery('');
      setCategory('all');
    }
  }, [isOpen]);

  const results = useMemo(
    () =>
      runGlobalSearch({
        query,
        category,
        cases,
        clients,
        drafts,
        poas,
        feeAgreements,
        appointments,
        hearings,
        customLaws,
        limit: 24,
      }),
    [query, category, cases, clients, drafts, poas, feeAgreements, appointments, hearings, customLaws]
  );

  const matchedCommands = useMemo(() => {
    if (category !== 'all' || !onNavigateTab) return [];
    const q = query.trim().toLowerCase();
    if (!q) return QUICK_COMMANDS.slice(0, 6);
    return QUICK_COMMANDS.filter(
      (c) =>
        c.label.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q) ||
        c.keywords.toLowerCase().includes(q)
    ).slice(0, 5);
  }, [category, query, onNavigateTab]);

  const combinedRows = useMemo<PaletteRow[]>(() => {
    const cmdRows: PaletteRow[] = matchedCommands.map((command) => ({ kind: 'command', command }));
    const resultRows: PaletteRow[] = results.map((item) => ({ kind: 'result', item }));
    return query.trim() ? [...resultRows, ...cmdRows] : [...cmdRows, ...resultRows];
  }, [matchedCommands, results, query]);

  useEffect(() => {
    if (activeIndex >= combinedRows.length) {
      setActiveIndex(0);
    }
  }, [combinedRows.length, activeIndex]);

  if (!isOpen) return null;

  const triggerRow = (row: PaletteRow) => {
    if (row.kind === 'command') {
      onNavigateTab?.(row.command.targetTab);
    } else {
      onSelectResult(row.item);
    }
    onClose();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (combinedRows.length > 0) setActiveIndex((i) => (i + 1) % combinedRows.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (combinedRows.length > 0) {
        setActiveIndex((i) => (i - 1 + combinedRows.length) % combinedRows.length);
      }
    } else if (e.key === 'Enter' && combinedRows[activeIndex]) {
      e.preventDefault();
      triggerRow(combinedRows[activeIndex]);
    }
  };

  return (
    <div
      dir="rtl"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-start justify-center p-4 pt-14 md:pt-20"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden"
      >
        {/* Search Input */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <Search className="w-5 h-5 text-amber-600 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ابحث في القضايا، الموكلين، القوانين، أو اكتب اسم أمر للتنقل السريع..."
            className="flex-1 bg-transparent text-sm text-slate-900 dark:text-slate-100 outline-none placeholder-slate-400"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق البحث"
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Category Filter Strip */}
        <div className="flex items-center gap-1.5 px-4 py-2 border-b border-slate-100 dark:border-slate-800 overflow-x-auto bg-slate-50/60 dark:bg-slate-950/40">
          {(Object.keys(GLOBAL_SEARCH_CATEGORY_LABELS) as GlobalSearchCategory[]).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap transition ${
                category === cat
                  ? 'bg-slate-900 dark:bg-amber-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              {GLOBAL_SEARCH_CATEGORY_LABELS[cat]}
            </button>
          ))}
        </div>

        {/* Combined Results & Quick Commands */}
        <div className="max-h-[58vh] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
          {combinedRows.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              لا توجد نتائج مطابقة لـ "{query}". جرّب البحث برقم القضية أو اسم الموكل أو رقم المادة.
            </div>
          ) : (
            combinedRows.map((row, idx) => {
              const selected = idx === activeIndex;
              if (row.kind === 'command') {
                return (
                  <button
                    key={row.command.id}
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => triggerRow(row)}
                    className={`w-full text-right px-4 py-3 flex items-center justify-between gap-3 transition ${
                      selected
                        ? 'bg-amber-50/90 dark:bg-amber-950/30'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                        {row.command.icon}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {row.command.label}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {row.command.description}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 text-[11px] text-slate-500 dark:text-slate-400">
                      {row.command.shortcut && (
                        <span className="font-mono-num" dir="ltr">
                          {row.command.shortcut}
                        </span>
                      )}
                      {selected ? (
                        <CornerDownLeft className="w-3.5 h-3.5 text-amber-600" />
                      ) : (
                        <ArrowLeft className="w-3.5 h-3.5 opacity-50" />
                      )}
                    </div>
                  </button>
                );
              }

              const { item } = row;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => triggerRow(row)}
                  className={`w-full text-right px-4 py-3 flex items-center justify-between gap-3 transition ${
                    selected
                      ? 'bg-amber-50/90 dark:bg-amber-950/30'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                      {CATEGORY_ICON[item.category]}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {item.title}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {item.subtitle}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {item.badge && (
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {item.badge}
                      </span>
                    )}
                    {selected && <CornerDownLeft className="w-3.5 h-3.5 text-amber-600" />}
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Footer Hints */}
        <div className="px-4 py-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <span>↑↓ للتنقل · Enter للفتح · Esc للإغلاق</span>
          <span className="font-mono-num" dir="ltr">
            Ctrl+K · Alt+D · Alt+C · Alt+E · Alt+L · Alt+A
          </span>
        </div>
      </div>
    </div>
  );
};
