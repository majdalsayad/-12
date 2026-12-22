import {
  CLIENT_PORTAL_REQUEST_TYPE_LABELS_AR,
  CLIENT_PORTAL_SUBMISSION_STATUS_LABELS_AR,
  CLIENT_PORTAL_SUBMISSION_TYPE_LABELS_AR,
  type ClientPortalLink,
  type ClientPortalRequest,
  type ClientPortalSubmissionRecord,
  type DecryptedPortalSubmissionPayload,
} from '../types/legal.ts';

export type ClientPortalAlertSeverity = 'urgent' | 'action' | 'info';

export interface ClientPortalAlertItem {
  id: string;
  severity: ClientPortalAlertSeverity;
  kind: 'submission' | 'request';
  submissionType?: ClientPortalSubmissionRecord['submissionType'];
  title: string;
  reason: string;
  clientId: string;
  clientName: string;
  caseId?: string;
  caseNumber?: string;
  linkId: string;
  submissionId?: string;
  requestId?: string;
  statusLabel: string;
  createdAtIso: string;
}

export interface DecryptedPortalSubmissionItem {
  record: ClientPortalSubmissionRecord;
  link: ClientPortalLink;
  payload: DecryptedPortalSubmissionPayload | null;
  decryptError?: string;
}

function toIsoStringSafe(value: unknown): string {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && value !== null) {
    const maybeTs = value as { toDate?: () => Date; seconds?: number };
    if (typeof maybeTs.toDate === 'function') {
      try {
        return maybeTs.toDate().toISOString();
      } catch {
        return '';
      }
    }
    if (typeof maybeTs.seconds === 'number') {
      return new Date(maybeTs.seconds * 1000).toISOString();
    }
  }
  return '';
}

export function buildClientPortalAlerts(params: {
  submissions: DecryptedPortalSubmissionItem[];
  requests: ClientPortalRequest[];
  links: ClientPortalLink[];
  todayIso?: string;
}): ClientPortalAlertItem[] {
  const { submissions, requests, links, todayIso = new Date().toISOString().slice(0, 10) } = params;
  const alerts: ClientPortalAlertItem[] = [];
  const linkById = new Map(links.map((l) => [l.id, l]));

  for (const item of submissions) {
    const { record, link, payload } = item;
    if (record.status === 'approved' || record.status === 'rejected') {
      continue;
    }

    const typeLabel = CLIENT_PORTAL_SUBMISSION_TYPE_LABELS_AR[record.submissionType];
    const displayTitle = payload?.title || typeLabel;
    const caseId = record.caseId || payload?.caseId;
    const caseNumber = payload?.caseNumber;
    const casePart = caseNumber ? ` (قضية ${caseNumber})` : '';

    if (record.status === 'pending_review') {
      const severity: ClientPortalAlertSeverity =
        record.submissionType === 'document_upload' || record.submissionType === 'fee_receipt'
          ? 'urgent'
          : record.submissionType === 'client_inquiry'
            ? 'action'
            : 'info';

      const reason =
        record.submissionType === 'document_upload'
          ? `رفع الموكل مستنداً جديداً (${displayTitle})${casePart} عبر البوابة المشفرة — يحتاج مراجعة الفريق واعتماد المالك/الشريك لإدراجه في ملف القضية.`
          : record.submissionType === 'fee_receipt'
            ? `أرسل الموكل إثبات سداد أو ملاحظة مالية (${displayTitle})${casePart} — يرجى المطابقة المالية والاعتماد النهائي من المالك أو الشريك.`
            : record.submissionType === 'client_inquiry'
              ? `أرسل الموكل استفساراً جديداً (${displayTitle})${casePart} — بانتظار صياغة رد الفريق واعتماد المالك/الشريك.`
              : `أكد الموكل استلام واطلاع الإشعار الرسمي (${displayTitle})${casePart} — يرجى مراجعة التأكيد وإغلاق التنبيه.`;

      alerts.push({
        id: `sub_${record.id}`,
        severity,
        kind: 'submission',
        submissionType: record.submissionType,
        title: `${typeLabel}: ${link.clientName}`,
        reason,
        clientId: link.clientId,
        clientName: link.clientName,
        caseId,
        caseNumber,
        linkId: link.id,
        submissionId: record.id,
        statusLabel: CLIENT_PORTAL_SUBMISSION_STATUS_LABELS_AR[record.status],
        createdAtIso: payload?.submittedAtIso || toIsoStringSafe(record.createdAt),
      });
    } else if (record.status === 'team_reviewed') {
      alerts.push({
        id: `sub_${record.id}`,
        severity: 'urgent',
        kind: 'submission',
        submissionType: record.submissionType,
        title: `بانتظار القرار النهائي: ${link.clientName}`,
        reason: `أتم الفريق المراجعة الأولية لـ«${displayTitle}»${casePart}${record.reviewedByName ? ` (${record.reviewedByName})` : ''}، وبانتظار قرار مالك المكتب أو الشريك بالاعتماد أو الرد.`,
        clientId: link.clientId,
        clientName: link.clientName,
        caseId,
        caseNumber,
        linkId: link.id,
        submissionId: record.id,
        statusLabel: CLIENT_PORTAL_SUBMISSION_STATUS_LABELS_AR[record.status],
        createdAtIso: toIsoStringSafe(record.updatedAt) || payload?.submittedAtIso || '',
      });
    } else if (record.status === 'needs_info') {
      alerts.push({
        id: `sub_${record.id}`,
        severity: 'info',
        kind: 'submission',
        submissionType: record.submissionType,
        title: `بانتظار استكمال الموكل: ${link.clientName}`,
        reason: `طُلب من الموكل استكمال بيانات أو رفع نسخة أوضح بخصوص «${displayTitle}»${casePart} — تأكد من مزامنة رابط البوابة لإشعاره.`,
        clientId: link.clientId,
        clientName: link.clientName,
        caseId,
        caseNumber,
        linkId: link.id,
        submissionId: record.id,
        statusLabel: CLIENT_PORTAL_SUBMISSION_STATUS_LABELS_AR[record.status],
        createdAtIso: toIsoStringSafe(record.updatedAt) || payload?.submittedAtIso || '',
      });
    }
  }

  for (const req of requests) {
    if (req.status === 'closed' || req.status === 'fulfilled') continue;
    const link = linkById.get(req.linkId);
    if (!link) continue;

    if (req.status === 'pending_admin_approval') {
      alerts.push({
        id: `req_${req.id}`,
        severity: 'action',
        kind: 'request',
        title: `طلب نشر بانتظار اعتماد المالك/الشريك: ${req.clientName}`,
        reason: `أعدّ ${req.createdByName} ${CLIENT_PORTAL_REQUEST_TYPE_LABELS_AR[req.requestType]} بعنوان «${req.title}» — لا يظهر للموكل إلا بعد اعتماد مالك المكتب أو الشريك ومزامنة الرابط.`,
        clientId: req.clientId,
        clientName: req.clientName,
        caseId: req.caseId,
        caseNumber: req.caseNumber,
        linkId: req.linkId,
        requestId: req.id,
        statusLabel: 'بانتظار الاعتماد',
        createdAtIso: toIsoStringSafe(req.updatedAt) || toIsoStringSafe(req.createdAt),
      });
    } else if (req.status === 'published' && req.requestType === 'missing_document') {
      const isOverdue = Boolean(req.dueDate && req.dueDate < todayIso);
      if (isOverdue || req.priority === 'urgent') {
        alerts.push({
          id: `req_${req.id}`,
          severity: isOverdue ? 'urgent' : 'action',
          kind: 'request',
          title: `${isOverdue ? 'مستند ناقص متأخر' : 'مستند ناقص عاجل'}: ${req.clientName}`,
          reason: isOverdue
            ? `لم يرفع الموكل المستند المطلوب «${req.title}»${req.caseNumber ? ` (قضية ${req.caseNumber})` : ''} وتجاوز الموعد المحدد (${req.dueDate}).`
            : `طلب مستند عاجل «${req.title}»${req.caseNumber ? ` (قضية ${req.caseNumber})` : ''} لا يزال بانتظار رفع الموكل عبر البوابة.`,
          clientId: req.clientId,
          clientName: req.clientName,
          caseId: req.caseId,
          caseNumber: req.caseNumber,
          linkId: req.linkId,
          requestId: req.id,
          statusLabel: isOverdue ? 'متأخر' : 'عاجل',
          createdAtIso: req.dueDate || toIsoStringSafe(req.updatedAt),
        });
      }
    } else if (req.status === 'published' && req.requiresAcknowledgement && !req.clientAcknowledged) {
      if (req.priority === 'urgent' || req.priority === 'high') {
        alerts.push({
          id: `req_${req.id}`,
          severity: 'info',
          kind: 'request',
          title: `إشعار بانتظار تأكيد الاستلام: ${req.clientName}`,
          reason: `تم نشر الإشعار «${req.title}»${req.caseNumber ? ` (قضية ${req.caseNumber})` : ''} ولم يؤكد الموكل استلامه بعد.`,
          clientId: req.clientId,
          clientName: req.clientName,
          caseId: req.caseId,
          caseNumber: req.caseNumber,
          linkId: req.linkId,
          requestId: req.id,
          statusLabel: 'بانتظار تأكيد',
          createdAtIso: toIsoStringSafe(req.updatedAt),
        });
      }
    }
  }

  const severityOrder: Record<ClientPortalAlertSeverity, number> = {
    urgent: 0,
    action: 1,
    info: 2,
  };

  return alerts.sort((a, b) => {
    const sevDiff = severityOrder[a.severity] - severityOrder[b.severity];
    if (sevDiff !== 0) return sevDiff;
    return (b.createdAtIso || '').localeCompare(a.createdAtIso || '');
  });
}

export function summarizePortalAlerts(alerts: ClientPortalAlertItem[]) {
  let urgentCount = 0;
  let actionCount = 0;
  let infoCount = 0;
  let pendingSubmissionsCount = 0;
  let awaitingAdminDecisionCount = 0;

  for (const a of alerts) {
    if (a.severity === 'urgent') urgentCount += 1;
    else if (a.severity === 'action') actionCount += 1;
    else infoCount += 1;

    if (a.kind === 'submission') pendingSubmissionsCount += 1;
    if (
      (a.kind === 'submission' && a.statusLabel.includes('المالك/الشريك')) ||
      (a.kind === 'request' && a.statusLabel === 'بانتظار الاعتماد')
    ) {
      awaitingAdminDecisionCount += 1;
    }
  }

  return {
    total: alerts.length,
    urgentCount,
    actionCount,
    infoCount,
    pendingSubmissionsCount,
    awaitingAdminDecisionCount,
  };
}
