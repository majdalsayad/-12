import React, { useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Frame,
  LayoutGrid,
  LayoutTemplate,
  Stamp,
  Type,
} from 'lucide-react';
import {
  LETTERHEAD_ACCENT_OPTIONS,
  LETTERHEAD_BORDER_OPTIONS,
  LETTERHEAD_FONT_OPTIONS,
  LETTERHEAD_STYLE_PRESETS,
  type FirmLetterheadConfig,
  type LetterheadAccentColor,
  type LetterheadBodyFontSize,
  type LetterheadBorderWidth,
  type LetterheadDividerStyle,
  type LetterheadFontFamily,
  type LetterheadLineSpacing,
  type LetterheadLogoPosition,
  type LetterheadLogoSize,
  type LetterheadPageBorderStyle,
} from '../lib/letterhead.ts';

interface LetterheadDesignControlsProps {
  config: FirmLetterheadConfig;
  onChange: (patch: Partial<FirmLetterheadConfig>) => void;
  compact?: boolean;
}

function getBorderThumbClass(style: LetterheadPageBorderStyle): string {
  switch (style) {
    case 'single':
      return 'border border-amber-700 dark:border-amber-400';
    case 'double':
      return 'border-4 border-double border-amber-700 dark:border-amber-400';
    case 'ornate':
      return 'border-4 border-double border-amber-700 dark:border-amber-400 outline outline-1 outline-offset-[-4px] outline-amber-700/70 dark:outline-amber-400/70';
    case 'thick_thin':
      return 'border-[3px] border-amber-700 dark:border-amber-400 outline outline-1 outline-offset-[-4px] outline-amber-700/60';
    case 'dashed':
      return 'border border-dashed border-amber-700 dark:border-amber-400';
    default:
      return 'border border-dotted border-slate-300 dark:border-slate-700';
  }
}

export const LetterheadDesignControls: React.FC<LetterheadDesignControlsProps> = ({
  config,
  onChange,
  compact = false,
}) => {
  const [section, setSection] = useState<'layout' | 'typography' | 'border' | 'extras'>('layout');

  const activeFont: LetterheadFontFamily = config.fontFamily || 'cairo';
  const activeAccent: LetterheadAccentColor = config.accentColor || 'amber';
  const activeLogoPos: LetterheadLogoPosition = config.logoPosition || 'right';
  const activeLogoSize: LetterheadLogoSize = config.logoSize || 'md';
  const activeDivider: LetterheadDividerStyle = config.headerDivider || 'single';
  const activeBorder: LetterheadPageBorderStyle = config.pageBorder || 'none';
  const activeBorderColor: LetterheadAccentColor = config.pageBorderColor || activeAccent;
  const activeBorderWidth: LetterheadBorderWidth = config.pageBorderWidth || 'medium';
  const activeBodySize: LetterheadBodyFontSize = config.bodyFontSize || 'normal';
  const activeLineSpacing: LetterheadLineSpacing = config.lineSpacing || 'relaxed';

  return (
    <div className="space-y-4 text-xs" dir="rtl">
      {/* One-Click Judicial Design Presets */}
      <div className="space-y-2">
        <div className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-100">
          <LayoutGrid className="w-3.5 h-3.5 text-[#9e6f21] dark:text-[#d4a14d]" />
          <span>قوالب تنسيق قضائية جاهزة بضغطة واحدة</span>
        </div>
        <div className={`grid grid-cols-1 ${compact ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-4'} gap-2`}>
          {LETTERHEAD_STYLE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => onChange(preset.style)}
              className="text-right p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-amber-500 dark:hover:border-amber-500 transition-colors space-y-0.5"
            >
              <p className="font-bold text-slate-900 dark:text-slate-100 text-[11px]">
                {preset.labelAr}
              </p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
                {preset.descriptionAr}
              </p>
            </button>
          ))}
        </div>
      </div>

      {/* Category Switcher */}
      <div className="flex flex-wrap gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700">
        {[
          { id: 'layout', label: 'الشعار ويمين/يسار الترويسة', icon: LayoutTemplate },
          { id: 'typography', label: 'الخط واللون والتباعد', icon: Type },
          { id: 'border', label: 'إطار الصفحة (Word/PDF)', icon: Frame },
          { id: 'extras', label: 'البسملة والمرجع والإضافات', icon: Stamp },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id as typeof section)}
              className={`flex-1 min-w-[125px] flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-medium transition-colors ${
                active
                  ? 'bg-white dark:bg-slate-900 text-amber-800 dark:text-amber-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Section 1: Logo Placement & Right / Left Columns */}
      {section === 'layout' && (
        <div className="p-3.5 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200 dark:border-slate-700 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block font-semibold text-slate-700 dark:text-slate-200">
                مكان وضع الشعار في الترويسة
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { id: 'right', label: 'يمين', icon: AlignRight },
                  { id: 'center', label: 'وسط', icon: AlignCenter },
                  { id: 'left', label: 'يسار', icon: AlignLeft },
                ].map((opt) => {
                  const Icon = opt.icon;
                  const selected = activeLogoPos === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onChange({ logoPosition: opt.id as LetterheadLogoPosition })}
                      className={`flex items-center justify-center gap-1 py-2 px-2 rounded-lg border text-[11px] font-semibold transition-colors ${
                        selected
                          ? 'bg-amber-800 text-white border-amber-800 dark:bg-amber-600 dark:border-amber-600'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:border-amber-500'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block font-semibold text-slate-700 dark:text-slate-200">
                حجم الشعار وشكل الفاصل أسفل الترويسة
              </label>
              <div className="flex flex-wrap gap-1.5">
                {(['sm', 'md', 'lg'] as LetterheadLogoSize[]).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => onChange({ logoSize: sz })}
                    className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium ${
                      activeLogoSize === sz
                        ? 'bg-slate-900 text-white border-slate-900 dark:bg-amber-600 dark:border-amber-600'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    {sz === 'sm' ? 'صغير' : sz === 'md' ? 'متوسط' : 'كبير'}
                  </button>
                ))}
                <div className="w-px bg-slate-300 dark:bg-slate-700 mx-0.5" />
                {(
                  [
                    { id: 'single', label: 'خط مفرد' },
                    { id: 'double', label: 'خط مزدوج' },
                    { id: 'none', label: 'بدون خط' },
                  ] as const
                ).map((div) => (
                  <button
                    key={div.id}
                    type="button"
                    onClick={() => onChange({ headerDivider: div.id })}
                    className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium ${
                      activeDivider === div.id
                        ? 'bg-amber-50 text-amber-900 border-amber-500 dark:bg-amber-950/60 dark:text-amber-300'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    {div.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                محتوى يمين الترويسة (أسطر مخصصة)
              </label>
              <textarea
                rows={3}
                value={config.headerRightText || ''}
                onChange={(e) => onChange({ headerRightText: e.target.value })}
                placeholder={'مثال:\nالجمهورية اليمنية\nمكتب المحامي د. أحمد\nترخيص رقم: 441'}
                className="w-full p-2.5 text-[11px] bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg leading-relaxed"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                محتوى يسار الترويسة (أسطر مخصصة أو إنجليزي)
              </label>
              <textarea
                rows={3}
                value={config.headerLeftText || ''}
                onChange={(e) => onChange({ headerLeftText: e.target.value })}
                placeholder={'مثال:\nAdvocate & Legal Counsel\nصنعاء - شارع حدة\nهاتف: 777000111'}
                className="w-full p-2.5 text-[11px] bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg leading-relaxed"
              />
            </div>
          </div>
          <label className="inline-flex items-center gap-2 cursor-pointer text-[11px] text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={config.showDateInHeader !== false}
              onChange={(e) => onChange({ showDateInHeader: e.target.checked })}
              className="rounded border-slate-300 text-amber-700"
            />
            <span>إظهار التاريخ تلقائياً في يسار الترويسة عند ترك حقل اليسار فارغاً</span>
          </label>
        </div>
      )}

      {/* Section 2: Font Family, Size, Line Spacing & Accent Color */}
      {section === 'typography' && (
        <div className="p-3.5 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200 dark:border-slate-700 space-y-4">
          <div className="space-y-1.5">
            <label className="block font-semibold text-slate-700 dark:text-slate-200">
              نوع الخط العربي (يطبق في المعاينة والطباعة وWord)
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {LETTERHEAD_FONT_OPTIONS.map((opt) => {
                const selected = activeFont === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChange({ fontFamily: opt.id })}
                    className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-right transition-colors ${
                      selected
                        ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-500 text-amber-950 dark:text-amber-200'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-amber-400'
                    }`}
                  >
                    <span className="text-[11px] font-semibold">{opt.labelAr}</span>
                    <span
                      style={{ fontFamily: opt.cssFamily }}
                      className="text-sm text-amber-800 dark:text-amber-400 shrink-0"
                    >
                      {opt.sample}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label className="block font-semibold text-slate-700 dark:text-slate-200">
                حجم خط المتن
              </label>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    { id: 'compact', label: 'مدمج' },
                    { id: 'normal', label: 'قياسي' },
                    { id: 'large', label: 'كبير' },
                  ] as const
                ).map((sz) => (
                  <button
                    key={sz.id}
                    type="button"
                    onClick={() => onChange({ bodyFontSize: sz.id })}
                    className={`py-1.5 rounded-lg border text-[11px] font-medium ${
                      activeBodySize === sz.id
                        ? 'bg-amber-800 text-white border-amber-800 dark:bg-amber-600'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    {sz.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block font-semibold text-slate-700 dark:text-slate-200">
                تباعد الأسطر
              </label>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    { id: 'normal', label: 'متقارب' },
                    { id: 'relaxed', label: 'مريح' },
                    { id: 'loose', label: 'واسع' },
                  ] as const
                ).map((sp) => (
                  <button
                    key={sp.id}
                    type="button"
                    onClick={() => onChange({ lineSpacing: sp.id })}
                    className={`py-1.5 rounded-lg border text-[11px] font-medium ${
                      activeLineSpacing === sp.id
                        ? 'bg-amber-800 text-white border-amber-800 dark:bg-amber-600'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    {sp.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block font-semibold text-slate-700 dark:text-slate-200">
                لون الترويسة والختم
              </label>
              <div className="flex items-center gap-2 pt-0.5">
                {LETTERHEAD_ACCENT_OPTIONS.map((c) => {
                  const selected = activeAccent === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      title={c.labelAr}
                      onClick={() => onChange({ accentColor: c.id })}
                      style={{ backgroundColor: c.hex }}
                      className={`w-7 h-7 rounded-full border-2 transition-transform ${
                        selected
                          ? 'scale-110 border-slate-900 dark:border-white ring-2 ring-amber-400'
                          : 'border-white dark:border-slate-800 opacity-85 hover:opacity-100'
                      }`}
                    />
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Section 3: Page Borders for Word & Print */}
      {section === 'border' && (
        <div className="p-3.5 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200 dark:border-slate-700 space-y-4">
          <div className="space-y-1.5">
            <label className="block font-semibold text-slate-700 dark:text-slate-200">
              اختر شكل إطار الصفحة (يظهر في معاينة A4 والطباعة وملف Word)
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {LETTERHEAD_BORDER_OPTIONS.map((opt) => {
                const selected = activeBorder === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChange({ pageBorder: opt.id })}
                    className={`flex items-center gap-2.5 p-2.5 rounded-lg border text-right transition-colors ${
                      selected
                        ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-500 text-amber-950 dark:text-amber-200'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:border-amber-400'
                    }`}
                  >
                    <div
                      className={`w-7 h-9 bg-white dark:bg-slate-950 shrink-0 rounded-[2px] ${getBorderThumbClass(opt.id)}`}
                    />
                    <div className="min-w-0">
                      <p className="font-bold text-[11px] text-slate-900 dark:text-slate-100 truncate">
                        {opt.labelAr}
                      </p>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
                        {opt.descriptionAr}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {activeBorder !== 'none' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200 dark:border-slate-700">
              <div className="space-y-1.5">
                <label className="block font-semibold text-slate-700 dark:text-slate-200">
                  سُمك الإطار
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'thin', label: 'رفيع' },
                      { id: 'medium', label: 'متوسط' },
                      { id: 'thick', label: 'سميك' },
                    ] as const
                  ).map((bw) => (
                    <button
                      key={bw.id}
                      type="button"
                      onClick={() => onChange({ pageBorderWidth: bw.id })}
                      className={`py-1.5 rounded-lg border text-[11px] font-medium ${
                        activeBorderWidth === bw.id
                          ? 'bg-amber-800 text-white border-amber-800 dark:bg-amber-600'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      {bw.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block font-semibold text-slate-700 dark:text-slate-200">
                  لون الإطار
                </label>
                <div className="flex items-center gap-2 pt-0.5">
                  {LETTERHEAD_ACCENT_OPTIONS.map((c) => {
                    const selected = activeBorderColor === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        title={c.labelAr}
                        onClick={() => onChange({ pageBorderColor: c.id })}
                        style={{ backgroundColor: c.hex }}
                        className={`w-7 h-7 rounded-full border-2 transition-transform ${
                          selected
                            ? 'scale-110 border-slate-900 dark:border-white ring-2 ring-amber-400'
                            : 'border-white dark:border-slate-800 opacity-85 hover:opacity-100'
                        }`}
                      />
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Section 4: Creative Judicial Extras */}
      {section === 'extras' && (
        <div className="p-3.5 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200 dark:border-slate-700 space-y-3.5">
          {/* Basmala */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <label className="inline-flex items-center gap-2 cursor-pointer font-semibold text-slate-700 dark:text-slate-200 shrink-0 min-w-[165px]">
              <input
                type="checkbox"
                checked={Boolean(config.showBasmala)}
                onChange={(e) => onChange({ showBasmala: e.target.checked })}
                className="rounded border-slate-300 text-amber-700"
              />
              <span>إظهار البسملة أعلى الترويسة</span>
            </label>
            <input
              type="text"
              value={config.basmalaText || 'بسم الله الرحمن الرحيم'}
              disabled={!config.showBasmala}
              onChange={(e) => onChange({ basmalaText: e.target.value })}
              className="flex-1 px-2.5 py-1.5 text-[11px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg disabled:opacity-50"
            />
          </div>

          {/* Reference / Date / Attachments Bar */}
          <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-700">
            <label className="inline-flex items-center gap-2 cursor-pointer font-semibold text-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                checked={Boolean(config.showRefDateBar)}
                onChange={(e) => onChange({ showRefDateBar: e.target.checked })}
                className="rounded border-slate-300 text-amber-700"
              />
              <span>إضافة شريط (الرقم المرجعي · التاريخ · المرفقات) أسفل الترويسة</span>
            </label>
            {config.showRefDateBar && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={config.refNumber || ''}
                  onChange={(e) => onChange({ refNumber: e.target.value })}
                  placeholder="الرقم المرجعي (مثال: 2026/م-14)"
                  className="px-2.5 py-1.5 text-[11px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
                <input
                  type="text"
                  value={config.attachmentsCount || ''}
                  onChange={(e) => onChange({ attachmentsCount: e.target.value })}
                  placeholder="عدد المرفقات (مثال: حافظة من 5 مستندات)"
                  className="px-2.5 py-1.5 text-[11px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            )}
          </div>

          {/* Dual Signature Lines */}
          <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-700">
            <label className="inline-flex items-center gap-2 cursor-pointer font-semibold text-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                checked={Boolean(config.showSignatureLines)}
                onChange={(e) => onChange({ showSignatureLines: e.target.checked })}
                className="rounded border-slate-300 text-amber-700"
              />
              <span>إضافة خانات توقيع مزدوجة في نهاية المحرر</span>
            </label>
            {config.showSignatureLines && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={config.signatureRightLabel || ''}
                  onChange={(e) => onChange({ signatureRightLabel: e.target.value })}
                  placeholder="عنوان التوقيع الأيمن (مثال: مقدمه / وكيل الموكل)"
                  className="px-2.5 py-1.5 text-[11px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
                <input
                  type="text"
                  value={config.signatureLeftLabel || ''}
                  onChange={(e) => onChange({ signatureLeftLabel: e.target.value })}
                  placeholder="عنوان التوقيع الأيسر (مثال: اعتماد وختم المكتب)"
                  className="px-2.5 py-1.5 text-[11px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            )}
          </div>

          {/* Watermark + Page Numbers */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200 dark:border-slate-700 items-center">
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                علامة مائية اختيارية بالخلفية (في المعاينة وPDF)
              </label>
              <input
                type="text"
                value={config.watermarkText || ''}
                onChange={(e) => onChange({ watermarkText: e.target.value })}
                placeholder="مثال: سري · نسخة للمراجعة · مسودة"
                className="w-full px-2.5 py-1.5 text-[11px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <label className="inline-flex items-center gap-2 cursor-pointer font-semibold text-slate-700 dark:text-slate-200 pt-4">
              <input
                type="checkbox"
                checked={config.showPageNumbers !== false}
                onChange={(e) => onChange({ showPageNumbers: e.target.checked })}
                className="rounded border-slate-300 text-amber-700"
              />
              <span>إظهار ترقيم الصفحات تلقائياً (صفحة 1 من X)</span>
            </label>
          </div>
        </div>
      )}
    </div>
  );
};
