import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  HeadingLevel,
  ImageRun,
  Packer,
  PageBorderDisplay,
  PageBorderOffsetFrom,
  PageNumber,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
  type IBorderOptions,
} from 'docx';

export interface ClientDocxSummaryRow {
  label: string;
  value: string;
}

export interface ClientDocxExportInput {
  title: string;
  docType: string;
  firmName: string;
  firmSubtitle?: string;
  footerNote?: string;
  stampText?: string;
  logoBase64?: string;
  fontFamily?: 'amiri' | 'cairo' | 'tajawal' | 'ibm_plex' | 'traditional';
  bodyFontSize?: 'compact' | 'normal' | 'large';
  lineSpacing?: 'normal' | 'relaxed' | 'loose';
  logoPosition?: 'right' | 'center' | 'left';
  logoSize?: 'sm' | 'md' | 'lg';
  headerRightText?: string;
  headerLeftText?: string;
  headerDivider?: 'single' | 'double' | 'none';
  accentColor?: 'amber' | 'navy' | 'emerald' | 'burgundy' | 'slate';
  pageBorder?: 'none' | 'single' | 'double' | 'ornate' | 'thick_thin' | 'dashed';
  pageBorderColor?: 'amber' | 'navy' | 'emerald' | 'burgundy' | 'slate';
  pageBorderWidth?: 'thin' | 'medium' | 'thick';
  showBasmala?: boolean;
  basmalaText?: string;
  showRefDateBar?: boolean;
  refNumber?: string;
  attachmentsCount?: string;
  showPageNumbers?: boolean;
  showDateInHeader?: boolean;
  watermarkText?: string;
  showSignatureLines?: boolean;
  signatureRightLabel?: string;
  signatureLeftLabel?: string;
  status: 'draft' | 'approved';
  statusLabel?: string;
  hideDraftBanner?: boolean;
  summaryRows?: ClientDocxSummaryRow[];
  tableColumns?: string[];
  tableRows?: string[][];
  version: number;
  content: string;
  citations?: string[];
}

const DOCX_FONT_MAP: Record<NonNullable<ClientDocxExportInput['fontFamily']>, string> = {
  amiri: 'Amiri',
  traditional: 'Traditional Arabic',
  cairo: 'Cairo',
  ibm_plex: 'IBM Plex Sans Arabic',
  tajawal: 'Tajawal',
};

const DOCX_HEX_MAP: Record<NonNullable<ClientDocxExportInput['accentColor']>, string> = {
  amber: 'B45309',
  navy: '0F172A',
  emerald: '065F46',
  burgundy: '7F1D1D',
  slate: '334155',
};

const NO_BORDER: IBorderOptions = {
  style: BorderStyle.NONE,
  size: 0,
  color: 'FFFFFF',
};

const NO_CELL_BORDERS = {
  top: NO_BORDER,
  bottom: NO_BORDER,
  left: NO_BORDER,
  right: NO_BORDER,
};

function buildPageBorderOptions(input: ClientDocxExportInput) {
  if (!input.pageBorder || input.pageBorder === 'none') return undefined;
  const color = DOCX_HEX_MAP[input.pageBorderColor || input.accentColor || 'amber'] || 'B45309';
  const size = input.pageBorderWidth === 'thick' ? 18 : input.pageBorderWidth === 'thin' ? 6 : 12;

  let style: (typeof BorderStyle)[keyof typeof BorderStyle] = BorderStyle.SINGLE;
  switch (input.pageBorder) {
    case 'double':
      style = BorderStyle.DOUBLE;
      break;
    case 'ornate':
      style = BorderStyle.THREE_D_EMBOSS;
      break;
    case 'thick_thin':
      style = BorderStyle.THICK_THIN_MEDIUM_GAP;
      break;
    case 'dashed':
      style = BorderStyle.DASHED;
      break;
    default:
      style = BorderStyle.SINGLE;
  }

  const edge: IBorderOptions = { style, size, space: 20, color };
  return {
    pageBorders: {
      display: PageBorderDisplay.ALL_PAGES,
      offsetFrom: PageBorderOffsetFrom.PAGE,
    },
    pageBorderTop: edge,
    pageBorderBottom: edge,
    pageBorderLeft: edge,
    pageBorderRight: edge,
  };
}

function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function parseLogoImageClient(
  logoBase64?: string
): { type: 'png' | 'jpg' | 'gif' | 'bmp'; data: Uint8Array } | null {
  if (!logoBase64 || typeof logoBase64 !== 'string') return null;
  const trimmed = logoBase64.trim();
  const match = /^data:image\/(png|jpeg|jpg|gif|bmp);base64,([A-Za-z0-9+/=\s]+)$/i.exec(trimmed);
  if (!match) return null;
  const rawExt = match[1].toLowerCase();
  const type: 'png' | 'jpg' | 'gif' | 'bmp' =
    rawExt === 'jpeg' ? 'jpg' : (rawExt as 'png' | 'jpg' | 'gif' | 'bmp');
  const b64 = match[2].replace(/\s+/g, '');
  if (!b64 || b64.length > 4_000_000) return null;
  const data = base64ToUint8Array(b64);
  if (data.byteLength === 0) return null;
  return { type, data };
}

function makeMultilineSideParagraphs(
  text: string,
  font: string,
  alignment: (typeof AlignmentType)[keyof typeof AlignmentType]
): Paragraph[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) {
    return [new Paragraph({ children: [] })];
  }
  return lines.map(
    (line) =>
      new Paragraph({
        bidirectional: true,
        alignment,
        spacing: { after: 30 },
        children: [
          new TextRun({
            text: line,
            font,
            size: 18,
            color: '334155',
            rightToLeft: true,
          }),
        ],
      })
  );
}

/**
 * Generates an official RTL Word (.docx) Blob directly inside the browser
 * so Word export works 100% offline and on static Firebase Hosting (Spark)
 * without requiring a Node.js backend.
 */
export async function generateLegalDocxBlobClient(input: ClientDocxExportInput): Promise<Blob> {
  const font = (input.fontFamily && DOCX_FONT_MAP[input.fontFamily]) || 'Arial';
  const accentHex = (input.accentColor && DOCX_HEX_MAP[input.accentColor]) || 'B45309';
  const bodySize =
    input.bodyFontSize === 'compact' ? 22 : input.bodyFontSize === 'large' ? 30 : 26;
  const lineSpacing =
    input.lineSpacing === 'normal' ? 290 : input.lineSpacing === 'loose' ? 430 : 350;

  const statusBanner =
    input.statusLabel ||
    (input.status === 'approved'
      ? `مستند قانوني معتمد — الإصدار رقم ${input.version}`
      : `مسودة أولية غير معتمدة — الإصدار رقم ${input.version} (تخضع لمراجعة واعتماد المحامي)`);

  const subtitleText =
    input.firmSubtitle || 'مكتب المحاماة والاستشارات القانونية والتوثيق';
  const footerText =
    input.footerNote || 'جميع الحقوق محفوظة · صادر عبر منصة المحامي الشاطر';
  const stampTitle = input.stampText || 'ختم المكتب / توقيع المحامي';
  const parsedLogo = parseLogoImageClient(input.logoBase64);
  const logoPos = input.logoPosition || 'right';
  const logoDim =
    input.logoSize === 'sm'
      ? { width: 68, height: 52 }
      : input.logoSize === 'lg'
      ? { width: 118, height: 88 }
      : { width: 92, height: 68 };

  const todayStr = new Date().toLocaleDateString('ar-YE');
  const rightText = (input.headerRightText || '').trim();
  const leftText = (
    input.headerLeftText ||
    (input.showDateInHeader !== false ? `التاريخ: ${todayStr}` : '')
  ).trim();

  const logoParagraph = parsedLogo
    ? new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 60 },
        children: [
          new ImageRun({
            type: parsedLogo.type,
            data: parsedLogo.data,
            transformation: logoDim,
          }),
        ],
      })
    : null;

  const firmTitleParagraphs = [
    new Paragraph({
      bidirectional: true,
      alignment: AlignmentType.CENTER,
      spacing: { after: 50 },
      children: [
        new TextRun({
          text: input.firmName || 'مكتب المحاماة والاستشارات القانونية',
          bold: true,
          font,
          size: 28,
          color: accentHex,
          rightToLeft: true,
        }),
      ],
    }),
    new Paragraph({
      bidirectional: true,
      alignment: AlignmentType.CENTER,
      spacing: { after: 60 },
      children: [
        new TextRun({
          text: subtitleText,
          font,
          size: 20,
          color: '334155',
          rightToLeft: true,
        }),
      ],
    }),
  ];

  const dividerBorder =
    input.headerDivider === 'none'
      ? NO_BORDER
      : {
          color: accentHex,
          space: 6,
          style: input.headerDivider === 'double' ? BorderStyle.DOUBLE : BorderStyle.SINGLE,
          size: input.headerDivider === 'double' ? 12 : 10,
        };

  const basmalaParagraphs = input.showBasmala
    ? [
        new Paragraph({
          bidirectional: true,
          alignment: AlignmentType.CENTER,
          spacing: { after: 120 },
          children: [
            new TextRun({
              text: input.basmalaText || 'بسم الله الرحمن الرحيم',
              bold: true,
              font,
              size: 26,
              color: accentHex,
              rightToLeft: true,
            }),
          ],
        }),
      ]
    : [];

  let headerBlocks: Array<Paragraph | Table> = [];
  if (logoPos === 'center') {
    if (logoParagraph) headerBlocks.push(logoParagraph);
    headerBlocks.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        visuallyRightToLeft: true,
        borders: {
          top: NO_BORDER,
          bottom: dividerBorder,
          left: NO_BORDER,
          right: NO_BORDER,
          insideHorizontal: NO_BORDER,
          insideVertical: NO_BORDER,
        },
        rows: [
          new TableRow({
            children: [
              new TableCell({
                width: { size: 28, type: WidthType.PERCENTAGE },
                borders: NO_CELL_BORDERS,
                children: makeMultilineSideParagraphs(rightText, font, AlignmentType.RIGHT),
              }),
              new TableCell({
                width: { size: 44, type: WidthType.PERCENTAGE },
                borders: NO_CELL_BORDERS,
                children: firmTitleParagraphs,
              }),
              new TableCell({
                width: { size: 28, type: WidthType.PERCENTAGE },
                borders: NO_CELL_BORDERS,
                children: makeMultilineSideParagraphs(leftText, font, AlignmentType.LEFT),
              }),
            ],
          }),
        ],
      })
    );
  } else {
    const rightCellChildren: Paragraph[] =
      logoPos === 'right'
        ? [
            ...(logoParagraph ? [logoParagraph] : []),
            ...makeMultilineSideParagraphs(rightText, font, AlignmentType.RIGHT),
          ]
        : makeMultilineSideParagraphs(rightText, font, AlignmentType.RIGHT);

    const leftCellChildren: Paragraph[] =
      logoPos === 'left'
        ? [
            ...(logoParagraph ? [logoParagraph] : []),
            ...makeMultilineSideParagraphs(leftText, font, AlignmentType.LEFT),
          ]
        : makeMultilineSideParagraphs(leftText, font, AlignmentType.LEFT);

    headerBlocks.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        visuallyRightToLeft: true,
        borders: {
          top: NO_BORDER,
          bottom: dividerBorder,
          left: NO_BORDER,
          right: NO_BORDER,
          insideHorizontal: NO_BORDER,
          insideVertical: NO_BORDER,
        },
        rows: [
          new TableRow({
            children: [
              new TableCell({
                width: { size: 28, type: WidthType.PERCENTAGE },
                borders: NO_CELL_BORDERS,
                children: rightCellChildren,
              }),
              new TableCell({
                width: { size: 44, type: WidthType.PERCENTAGE },
                borders: NO_CELL_BORDERS,
                children: firmTitleParagraphs,
              }),
              new TableCell({
                width: { size: 28, type: WidthType.PERCENTAGE },
                borders: NO_CELL_BORDERS,
                children: leftCellChildren,
              }),
            ],
          }),
        ],
      })
    );
  }

  const refBarBlocks = input.showRefDateBar
    ? [
        new Paragraph({ spacing: { after: 80 }, children: [] }),
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          visuallyRightToLeft: true,
          rows: [
            new TableRow({
              children: [
                new TableCell({
                  width: { size: 34, type: WidthType.PERCENTAGE },
                  shading: { fill: 'F8FAFC' },
                  children: [
                    new Paragraph({
                      bidirectional: true,
                      alignment: AlignmentType.RIGHT,
                      children: [
                        new TextRun({
                          text: `الرقم المرجعي: ${input.refNumber || '—'}`,
                          font,
                          size: 18,
                          color: '334155',
                          rightToLeft: true,
                        }),
                      ],
                    }),
                  ],
                }),
                new TableCell({
                  width: { size: 33, type: WidthType.PERCENTAGE },
                  shading: { fill: 'F8FAFC' },
                  children: [
                    new Paragraph({
                      bidirectional: true,
                      alignment: AlignmentType.CENTER,
                      children: [
                        new TextRun({
                          text: `التاريخ: ${todayStr}`,
                          font,
                          size: 18,
                          color: '334155',
                          rightToLeft: true,
                        }),
                      ],
                    }),
                  ],
                }),
                new TableCell({
                  width: { size: 33, type: WidthType.PERCENTAGE },
                  shading: { fill: 'F8FAFC' },
                  children: [
                    new Paragraph({
                      bidirectional: true,
                      alignment: AlignmentType.LEFT,
                      children: [
                        new TextRun({
                          text: `المرفقات: ${input.attachmentsCount || '—'}`,
                          font,
                          size: 18,
                          color: '334155',
                          rightToLeft: true,
                        }),
                      ],
                    }),
                  ],
                }),
              ],
            }),
          ],
        }),
      ]
    : [];

  const summaryTable =
    Array.isArray(input.summaryRows) && input.summaryRows.length > 0
      ? [
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            visuallyRightToLeft: true,
            rows: input.summaryRows.slice(0, 30).map(
              (row) =>
                new TableRow({
                  children: [
                    new TableCell({
                      width: { size: 32, type: WidthType.PERCENTAGE },
                      shading: { fill: 'F8FAFC' },
                      children: [
                        new Paragraph({
                          bidirectional: true,
                          alignment: AlignmentType.RIGHT,
                          spacing: { before: 60, after: 60 },
                          children: [
                            new TextRun({
                              text: row.label,
                              bold: true,
                              font,
                              size: 22,
                              color: '334155',
                              rightToLeft: true,
                            }),
                          ],
                        }),
                      ],
                    }),
                    new TableCell({
                      width: { size: 68, type: WidthType.PERCENTAGE },
                      children: [
                        new Paragraph({
                          bidirectional: true,
                          alignment: AlignmentType.RIGHT,
                          spacing: { before: 60, after: 60 },
                          children: [
                            new TextRun({
                              text: row.value || '—',
                              font,
                              size: 22,
                              color: '0F172A',
                              rightToLeft: true,
                            }),
                          ],
                        }),
                      ],
                    }),
                  ],
                })
            ),
          }),
          new Paragraph({ spacing: { after: 180 }, children: [] }),
        ]
      : [];

  const structuredDataTable =
    Array.isArray(input.tableColumns) &&
    input.tableColumns.length > 0 &&
    Array.isArray(input.tableRows) &&
    input.tableRows.length > 0
      ? [
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            visuallyRightToLeft: true,
            rows: [
              new TableRow({
                tableHeader: true,
                children: input.tableColumns.slice(0, 12).map(
                  (col) =>
                    new TableCell({
                      shading: { fill: 'FEF3C7' },
                      children: [
                        new Paragraph({
                          bidirectional: true,
                          alignment: AlignmentType.RIGHT,
                          spacing: { before: 70, after: 70 },
                          children: [
                            new TextRun({
                              text: String(col || ''),
                              bold: true,
                              font,
                              size: 20,
                              color: '78350F',
                              rightToLeft: true,
                            }),
                          ],
                        }),
                      ],
                    })
                ),
              }),
              ...input.tableRows.slice(0, 200).map(
                (row, rowIdx) =>
                  new TableRow({
                    children: input.tableColumns!.slice(0, 12).map(
                      (_, colIdx) =>
                        new TableCell({
                          shading: rowIdx % 2 === 1 ? { fill: 'F8FAFC' } : undefined,
                          children: [
                            new Paragraph({
                              bidirectional: true,
                              alignment: AlignmentType.RIGHT,
                              spacing: { before: 60, after: 60 },
                              children: [
                                new TextRun({
                                  text: String(row[colIdx] ?? '—'),
                                  font,
                                  size: 19,
                                  color: '0F172A',
                                  rightToLeft: true,
                                }),
                              ],
                            }),
                          ],
                        })
                    ),
                  })
              ),
            ],
          }),
          new Paragraph({ spacing: { after: 200 }, children: [] }),
        ]
      : [];

  const contentParagraphs = input.content
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .map(
      (line) =>
        new Paragraph({
          bidirectional: true,
          alignment: AlignmentType.BOTH,
          spacing: { after: 120, line: lineSpacing },
          children: [
            new TextRun({
              text: line || ' ',
              font,
              size: bodySize,
              rightToLeft: true,
            }),
          ],
        })
    );

  const citationParagraphs =
    Array.isArray(input.citations) && input.citations.length > 0
      ? [
          new Paragraph({
            bidirectional: true,
            alignment: AlignmentType.RIGHT,
            spacing: { before: 260, after: 100 },
            children: [
              new TextRun({
                text: 'الأسانيد والمراجع القانونية:',
                bold: true,
                font,
                size: 24,
                color: accentHex,
                rightToLeft: true,
              }),
            ],
          }),
          ...input.citations.map(
            (cit) =>
              new Paragraph({
                bidirectional: true,
                alignment: AlignmentType.RIGHT,
                spacing: { after: 70 },
                children: [
                  new TextRun({
                    text: `• ${cit}`,
                    font,
                    size: 21,
                    rightToLeft: true,
                  }),
                ],
              })
          ),
        ]
      : [];

  const signatureLinesTable = input.showSignatureLines
    ? [
        new Paragraph({ spacing: { before: 240 }, children: [] }),
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          visuallyRightToLeft: true,
          borders: {
            top: NO_BORDER,
            bottom: NO_BORDER,
            left: NO_BORDER,
            right: NO_BORDER,
            insideHorizontal: NO_BORDER,
            insideVertical: NO_BORDER,
          },
          rows: [
            new TableRow({
              children: [
                new TableCell({
                  width: { size: 50, type: WidthType.PERCENTAGE },
                  borders: NO_CELL_BORDERS,
                  children: [
                    new Paragraph({
                      bidirectional: true,
                      alignment: AlignmentType.CENTER,
                      spacing: { after: 300 },
                      children: [
                        new TextRun({
                          text: input.signatureRightLabel || 'مقدمه / وكيل الموكل',
                          bold: true,
                          font,
                          size: 22,
                          rightToLeft: true,
                        }),
                      ],
                    }),
                    new Paragraph({
                      bidirectional: true,
                      alignment: AlignmentType.CENTER,
                      children: [
                        new TextRun({
                          text: 'الاسم والتوقيع: ......................',
                          font,
                          size: 20,
                          color: '64748B',
                          rightToLeft: true,
                        }),
                      ],
                    }),
                  ],
                }),
                new TableCell({
                  width: { size: 50, type: WidthType.PERCENTAGE },
                  borders: NO_CELL_BORDERS,
                  children: [
                    new Paragraph({
                      bidirectional: true,
                      alignment: AlignmentType.CENTER,
                      spacing: { after: 300 },
                      children: [
                        new TextRun({
                          text: input.signatureLeftLabel || 'اعتماد وختم المكتب',
                          bold: true,
                          font,
                          size: 22,
                          rightToLeft: true,
                        }),
                      ],
                    }),
                    new Paragraph({
                      bidirectional: true,
                      alignment: AlignmentType.CENTER,
                      children: [
                        new TextRun({
                          text: 'الختم الرسمي: ......................',
                          font,
                          size: 20,
                          color: '64748B',
                          rightToLeft: true,
                        }),
                      ],
                    }),
                  ],
                }),
              ],
            }),
          ],
        }),
      ]
    : [];

  const signatureParagraphs = [
    ...signatureLinesTable,
    new Paragraph({
      bidirectional: true,
      alignment: AlignmentType.RIGHT,
      spacing: { before: 320, after: 60 },
      children: [
        new TextRun({
          text: `التاريخ: ${todayStr}`,
          font,
          size: 21,
          rightToLeft: true,
        }),
      ],
    }),
    new Paragraph({
      bidirectional: true,
      alignment: AlignmentType.LEFT,
      spacing: { after: 180 },
      children: [
        new TextRun({
          text: `الاعتماد: ${stampTitle}`,
          bold: true,
          font,
          size: 23,
          color: accentHex,
          rightToLeft: true,
        }),
      ],
    }),
  ];

  const pageBorders = buildPageBorderOptions(input);

  const footerChildren: Paragraph[] = [
    new Paragraph({
      bidirectional: true,
      alignment: AlignmentType.CENTER,
      border: {
        top: {
          color: 'CBD5E1',
          space: 6,
          style: BorderStyle.DASHED,
          size: 4,
        },
      },
      spacing: { before: 80, after: 40 },
      children: [
        new TextRun({
          text: footerText,
          italics: true,
          font,
          size: 18,
          color: '64748B',
          rightToLeft: true,
        }),
      ],
    }),
  ];

  if (input.showPageNumbers !== false) {
    footerChildren.push(
      new Paragraph({
        bidirectional: true,
        alignment: AlignmentType.CENTER,
        children: [
          new TextRun({ text: 'صفحة ', font, size: 17, color: '64748B', rightToLeft: true }),
          new TextRun({ children: [PageNumber.CURRENT], font, size: 17, color: '64748B' }),
          new TextRun({ text: ' من ', font, size: 17, color: '64748B', rightToLeft: true }),
          new TextRun({ children: [PageNumber.TOTAL_PAGES], font, size: 17, color: '64748B' }),
        ],
      })
    );
  }

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: pageBorders ? 920 : 1080,
              bottom: pageBorders ? 920 : 1080,
              left: pageBorders ? 920 : 1080,
              right: pageBorders ? 920 : 1080,
            },
            ...(pageBorders ? { borders: pageBorders } : {}),
          },
        },
        footers: {
          default: new Footer({
            children: footerChildren,
          }),
        },
        children: [
          ...basmalaParagraphs,
          ...headerBlocks,
          ...refBarBlocks,
          ...(input.hideDraftBanner
            ? []
            : [
                new Paragraph({
                  bidirectional: true,
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 120, after: 140 },
                  children: [
                    new TextRun({
                      text: statusBanner,
                      italics: true,
                      font,
                      size: 18,
                      color: input.status === 'approved' ? '15803D' : accentHex,
                      rightToLeft: true,
                    }),
                  ],
                }),
              ]),
          new Paragraph({
            heading: HeadingLevel.HEADING_1,
            bidirectional: true,
            alignment: AlignmentType.CENTER,
            spacing: { before: 120, after: 220 },
            children: [
              new TextRun({
                text: `${input.docType} — ${input.title}`,
                bold: true,
                font,
                size: 32,
                color: '0F172A',
                rightToLeft: true,
              }),
            ],
          }),
          ...summaryTable,
          ...structuredDataTable,
          ...contentParagraphs,
          ...citationParagraphs,
          ...signatureParagraphs,
        ],
      },
    ],
  });

  return Packer.toBlob(doc);
}
