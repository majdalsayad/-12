import React from 'react';
import { CheckCircle2, Clock } from 'lucide-react';
import {
  getLetterheadAccentMeta,
  getLetterheadBorderCss,
  getLetterheadFontMeta,
  type FirmLetterheadConfig,
} from '../lib/letterhead.ts';

export type A4ZoomPreset = '75' | '90' | '100' | '115';

export const A4_SHEET_WIDTH_CLASSES: Record<A4ZoomPreset, string> = {
  '75': 'max-w-[596px]',
  '90': 'max-w-[715px]',
  '100': 'max-w-[794px]',
  '115': 'max-w-[913px]',
};

export const A4_SHEET_MIN_HEIGHT_CLASSES: Record<A4ZoomPreset, string> = {
  '75': 'min-h-[842px]',
  '90': 'min-h-[1011px]',
  '100': 'min-h-[1123px]',
  '115': 'min-h-[1291px]',
};

export const A4_SHEET_HEIGHT_CLASSES: Record<A4ZoomPreset, string> = {
  '75': 'h-[842px]',
  '90': 'h-[1011px]',
  '100': 'h-[1123px]',
  '115': 'h-[1291px]',
};

interface DocumentLetterheadPreviewProps {
  letterhead: FirmLetterheadConfig;
  docType: string;
  title: string;
  content: string;
  citations?: string[];
  statusBadge?: {
    text: string;
    tone: 'approved' | 'draft';
  };
  showLetterhead?: boolean;
  compact?: boolean;
  a4Sheet?: boolean;
  zoomPreset?: A4ZoomPreset;
  estimatedPages?: number;
  className?: string;
}

export const DocumentLetterheadPreview: React.FC<DocumentLetterheadPreviewProps> = ({
  letterhead,
  docType,
  title,
  content,
  citations = [],
  statusBadge,
  showLetterhead = true,
  compact = false,
  a4Sheet = false,
  zoomPreset = '100',
  estimatedPages,
  className = '',
}) => {
  const formattedDate = new Date().toLocaleDateString('ar-YE');
  const fontMeta = getLetterheadFontMeta(letterhead.fontFamily);
  const accent = getLetterheadAccentMeta(letterhead.accentColor);
  const borderCss = getLetterheadBorderCss({
    pageBorder: letterhead.pageBorder,
    pageBorderColor: letterhead.pageBorderColor || letterhead.accentColor,
    pageBorderWidth: letterhead.pageBorderWidth,
  });

  const hasBorder = Boolean(letterhead.pageBorder && letterhead.pageBorder !== 'none');
  const logoPos = letterhead.logoPosition || 'right';
  const logoSizeClass =
    letterhead.logoSize === 'sm'
      ? compact
        ? 'h-9 max-w-[72px]'
        : 'h-12 max-w-[96px]'
      : letterhead.logoSize === 'lg'
      ? compact
        ? 'h-14 max-w-[120px]'
        : 'h-20 max-w-[160px]'
      : compact
      ? 'h-11 max-w-[95px]'
      : 'h-16 max-w-[130px]';

  const headerDividerStyle: React.CSSProperties =
    letterhead.headerDivider === 'none'
      ? { borderBottom: 'none' }
      : letterhead.headerDivider === 'double'
      ? { borderBottom: `4px double ${accent.hex}` }
      : { borderBottom: `2px solid ${accent.hex}` };

  const bodySizeClass =
    letterhead.bodyFontSize === 'compact'
      ? compact
        ? 'text-[11px]'
        : 'text-xs'
      : letterhead.bodyFontSize === 'large'
      ? compact
        ? 'text-sm'
        : 'text-base sm:text-lg'
      : compact
      ? 'text-xs'
      : 'text-xs sm:text-sm';

  const lineSpacingClass =
    letterhead.lineSpacing === 'normal'
      ? 'leading-relaxed'
      : letterhead.lineSpacing === 'loose'
      ? 'leading-[2.15]'
      : 'leading-loose';

  const rightText = (letterhead.headerRightText || '').trim();
  const leftText = (letterhead.headerLeftText || '').trim();
  const showDateInHeader = letterhead.showDateInHeader !== false;
  const watermarkText = (letterhead.watermarkText || '').trim();

  const sheetContainerClasses = a4Sheet
    ? `mx-auto w-full ${A4_SHEET_WIDTH_CLASSES[zoomPreset]} ${A4_SHEET_MIN_HEIGHT_CLASSES[zoomPreset]} bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-sm shadow-2xl ${
        hasBorder ? 'p-4 sm:p-6' : 'p-8 sm:p-14'
      }`
    : `bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl shadow-sm ${
        hasBorder ? 'p-2 sm:p-3' : compact ? 'p-4 sm:p-5' : 'p-6 sm:p-8'
      }`;

  const frameStyle: React.CSSProperties = hasBorder
    ? {
        border: borderCss.border,
        ...(borderCss.outline ? { outline: borderCss.outline, outlineOffset: borderCss.outlineOffset } : {}),
      }
    : {};

  const logoEl = letterhead.logoBase64 ? (
    <div className="shrink-0">
      <img
        src={letterhead.logoBase64}
        alt="شعار المكتب"
        className={`${logoSizeClass} object-contain rounded`}
      />
    </div>
  ) : null;

  const titleBlockEl = (
    <div className="flex-1 text-center space-y-1 min-w-0">
      <p
        style={{ color: accent.hex }}
        className={`${compact ? 'text-sm sm:text-base' : 'text-lg sm:text-xl'} font-extrabold leading-snug`}
      >
        {letterhead.firmName}
      </p>
      {letterhead.subtitle && (
        <p className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-400 whitespace-pre-wrap">
          {letterhead.subtitle}
        </p>
      )}
    </div>
  );

  return (
    <div
      dir="rtl"
      style={{ fontFamily: fontMeta.cssFamily }}
      className={`text-slate-900 dark:text-slate-100 flex flex-col ${sheetContainerClasses} ${className}`}
    >
      <div
        style={frameStyle}
        className={`relative flex-1 flex flex-col justify-between ${
          hasBorder ? (compact ? 'p-3 sm:p-4' : 'p-5 sm:p-8') : ''
        } space-y-4`}
      >
        {/* Ornate corner accents */}
        {hasBorder && borderCss.hasCornerOrnament && (
          <>
            <span
              aria-hidden="true"
              style={{ borderColor: borderCss.hex }}
              className="pointer-events-none absolute top-1 right-1 w-3.5 h-3.5 border-t-2 border-r-2"
            />
            <span
              aria-hidden="true"
              style={{ borderColor: borderCss.hex }}
              className="pointer-events-none absolute top-1 left-1 w-3.5 h-3.5 border-t-2 border-l-2"
            />
            <span
              aria-hidden="true"
              style={{ borderColor: borderCss.hex }}
              className="pointer-events-none absolute bottom-1 right-1 w-3.5 h-3.5 border-b-2 border-r-2"
            />
            <span
              aria-hidden="true"
              style={{ borderColor: borderCss.hex }}
              className="pointer-events-none absolute bottom-1 left-1 w-3.5 h-3.5 border-b-2 border-l-2"
            />
          </>
        )}

        {/* Watermark */}
        {watermarkText && (
          <div
            aria-hidden="true"
            style={{ color: accent.hex }}
            className="pointer-events-none select-none absolute inset-0 flex items-center justify-center overflow-hidden opacity-[0.07] z-0"
          >
            <span className="-rotate-30 text-3xl sm:text-5xl font-extrabold whitespace-nowrap">
              {watermarkText}
            </span>
          </div>
        )}

        {/* Official Letterhead Header */}
        <div className="relative z-10 space-y-4">
          {a4Sheet && (
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-dashed border-slate-200 dark:border-slate-800 text-[10px] text-slate-400 dark:text-slate-500 font-mono-num">
              <span>معاينة ورقة رسمية A4 (210 × 297 مم) · خط: {fontMeta.labelAr}</span>
              {typeof estimatedPages === 'number' && (
                <span>التقدير التقريبي: {estimatedPages} صفحة</span>
              )}
            </div>
          )}

          {showLetterhead && (
            <div className="space-y-2">
              {letterhead.showBasmala && (
                <p
                  style={{ color: accent.hex }}
                  className={`${compact ? 'text-xs sm:text-sm' : 'text-sm sm:text-base'} font-bold text-center`}
                >
                  {letterhead.basmalaText || 'بسم الله الرحمن الرحيم'}
                </p>
              )}

              <header style={headerDividerStyle} className="pb-3.5">
                {logoPos === 'center' ? (
                  <div className="flex flex-col items-center gap-2">
                    {logoEl}
                    <div className="w-full flex flex-col sm:flex-row items-center justify-between gap-2">
                      <div className="w-full sm:w-1/4 text-right text-[10px] sm:text-[11px] text-slate-600 dark:text-slate-400 whitespace-pre-wrap leading-snug">
                        {rightText}
                      </div>
                      {titleBlockEl}
                      <div className="w-full sm:w-1/4 text-left text-[10px] sm:text-[11px] text-slate-600 dark:text-slate-400 whitespace-pre-wrap leading-snug">
                        {leftText || (showDateInHeader ? `التاريخ: ${formattedDate}` : '')}
                      </div>
                    </div>
                  </div>
                ) : logoPos === 'left' ? (
                  <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
                    <div className="w-full sm:flex-1 text-right text-[10px] sm:text-[11px] text-slate-600 dark:text-slate-400 whitespace-pre-wrap leading-snug">
                      {rightText || (
                        <div>
                          <p
                            style={{ color: accent.hex }}
                            className={`${compact ? 'text-sm sm:text-base' : 'text-lg sm:text-xl'} font-extrabold leading-snug`}
                          >
                            {letterhead.firmName}
                          </p>
                          {letterhead.subtitle && (
                            <p className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-400 whitespace-pre-wrap">
                              {letterhead.subtitle}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                    {rightText && titleBlockEl}
                    <div className="flex items-center gap-2.5 shrink-0">
                      <div className="text-left text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 whitespace-pre-wrap leading-snug">
                        {leftText || (showDateInHeader ? `التاريخ: ${formattedDate}` : '')}
                      </div>
                      {logoEl}
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 shrink-0">
                      {logoEl}
                      {rightText && (
                        <div className="text-right text-[10px] sm:text-[11px] text-slate-600 dark:text-slate-400 whitespace-pre-wrap leading-snug max-w-[160px]">
                          {rightText}
                        </div>
                      )}
                    </div>
                    {titleBlockEl}
                    <div className="w-full sm:w-auto sm:min-w-[88px] text-left text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 whitespace-pre-wrap leading-snug">
                      {leftText || (showDateInHeader ? `التاريخ: ${formattedDate}` : '')}
                    </div>
                  </div>
                )}
              </header>

              {letterhead.showRefDateBar && (
                <div
                  style={{ backgroundColor: accent.softBg }}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-[10px] sm:text-[11px] text-slate-700 dark:text-slate-800"
                >
                  <span>
                    الرقم المرجعي: <strong>{letterhead.refNumber || '—'}</strong>
                  </span>
                  <span>
                    التاريخ: <strong>{formattedDate}</strong>
                  </span>
                  <span>
                    المرفقات: <strong>{letterhead.attachmentsCount || '—'}</strong>
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Document Status Banner */}
          {statusBadge && (
            <div
              className={`flex items-center justify-center gap-1.5 text-[11px] font-bold px-3 py-1.5 rounded-lg border ${
                statusBadge.tone === 'approved'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                  : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
              }`}
            >
              {statusBadge.tone === 'approved' ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <Clock className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{statusBadge.text}</span>
            </div>
          )}

          {/* Document Main Heading */}
          <div className="text-center pt-1">
            <h3
              className={`${compact ? 'text-sm' : 'text-base sm:text-lg'} font-bold text-slate-900 dark:text-slate-100`}
            >
              {docType} — {title}
            </h3>
          </div>

          {/* Document Body */}
          <div
            className={`whitespace-pre-wrap text-justify text-slate-800 dark:text-slate-200 ${bodySizeClass} ${lineSpacingClass}`}
          >
            {content || 'لا يوجد نص في المستند حالياً.'}
          </div>

          {/* Legal Citations */}
          {citations.length > 0 && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
              <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                الأسانيد والمراجع القانونية:
              </p>
              <ul className="list-disc pr-5 space-y-1 text-xs text-slate-700 dark:text-slate-300">
                {citations.map((c, idx) => (
                  <li key={idx}>{c}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Official Letterhead Footer */}
        {showLetterhead && (
          <footer className="relative z-10 pt-5 mt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
            {letterhead.showSignatureLines && (
              <div className="grid grid-cols-2 gap-6 text-center text-[11px] text-slate-700 dark:text-slate-300 pb-1">
                <div>
                  <p className="font-bold">{letterhead.signatureRightLabel || 'مقدمه / وكيل الموكل'}</p>
                  <div className="mt-6 pt-1 border-t border-dotted border-slate-400 text-[10px] text-slate-500">
                    الاسم والتوقيع
                  </div>
                </div>
                <div>
                  <p className="font-bold">{letterhead.signatureLeftLabel || 'اعتماد وختم المكتب'}</p>
                  <div className="mt-6 pt-1 border-t border-dotted border-slate-400 text-[10px] text-slate-500">
                    الختم الرسمي
                  </div>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-end justify-between gap-3 text-[11px] sm:text-xs text-slate-700 dark:text-slate-300">
              <div className="font-mono-num">التاريخ: {formattedDate}</div>
              {letterhead.stampText && (
                <div
                  style={{ borderColor: accent.hex, color: accent.hex }}
                  className="px-4 py-2 border border-dashed rounded-lg text-center font-bold"
                >
                  {letterhead.stampText}
                </div>
              )}
            </div>
            {letterhead.footerNote && (
              <div className="pt-2 border-t border-dashed border-slate-200 dark:border-slate-800 text-center text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400">
                {letterhead.footerNote}
              </div>
            )}
            {letterhead.showPageNumbers !== false && (
              <div className="text-center text-[10px] text-slate-400 font-mono-num">
                صفحة 1 من {estimatedPages || 1}
              </div>
            )}
          </footer>
        )}
      </div>
    </div>
  );
};
