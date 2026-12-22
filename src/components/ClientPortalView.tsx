import React, { useMemo, useState } from 'react';
import {
  Ban,
  Bell,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FilePlus2,
  FileText,
  Inbox,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  MessageCircle,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
} from 'lucide-react';
import {
  CASE_STATUS_LABELS_AR,
  CLIENT_PORTAL_REQUEST_PRIORITY_LABELS_AR,
  CLIENT_PORTAL_REQUEST_STATUS_LABELS_AR,
  CLIENT_PORTAL_REQUEST_TYPE_LABELS_AR,
  CLIENT_PORTAL_SUBMISSION_STATUS_LABELS_AR,
  CLIENT_PORTAL_SUBMISSION_TYPE_LABELS_AR,
  FEE_AGREEMENT_STATUS_LABELS_AR,
  PAYMENT_METHOD_LABELS_AR,
  POA_TYPE_LABELS_AR,
  type CaseHearing,
  type ClientPortalLink,
  type ClientPortalRequest,
  type ClientPortalRequestPriority,
  type ClientPortalRequestType,
  type ClientPortalSubmissionStatus,
  type ClientRecord,
  type FeeAgreement,
  type FeeCurrency,
  type FeePayment,
  type Firm,
  type FirmMember,
  type LegalCase,
  type PowerOfAttorney,
  type PublicClientPortalPayload,
} from '../types/legal.ts';
import {
  encryptPortalPayload,
  generatePortalTokenId,
  generateRandomPin,
  portalBase64ToBlob,
} from '../lib/portalCrypto.ts';
import { formatCurrencyAmount } from '../lib/billingAnalytics.ts';
import { getPoaValidity } from '../lib/poaUtils.ts';
import {
  buildClientPortalAlerts,
  type ClientPortalAlertItem,
  type DecryptedPortalSubmissionItem,
} from '../lib/clientPortalAlerts.ts';
import {
  addCaseDocument,
  approveOrUpdateClientPortalRequest,
  decidePortalSubmissionByAdmin,
  deleteClientPortalRequest,
  reviewPortalSubmissionByTeam,
  revokeClientPortalLink,
  saveClientPortalLink,
  saveClientPortalRequest,
} from '../services/firmService.ts';
import { ClientPortalAlertBanner } from './ClientPortalAlertBanner.tsx';

export { PublicClientPortalPage } from './PublicClientPortalPage.tsx';

type PortalInnerTab = 'inbox' | 'requests' | 'share_links' | 'preview';

interface Props {
  firm?: Firm;
  currentMember?: FirmMember;
  clients: ClientRecord[];
  cases: LegalCase[];
  hearings: CaseHearing[];
  portalLinks?: ClientPortalLink[];
  portalRequests?: ClientPortalRequest[];
  portalSubmissions?: DecryptedPortalSubmissionItem[];
  portalAlerts?: ClientPortalAlertItem[];
  feeAgreements?: FeeAgreement[];
  feePayments?: FeePayment[];
  poas?: PowerOfAttorney[];
  initialInnerTab?: PortalInnerTab;
  onRefresh?: () => Promise<void>;
  onOpenCase?: (caseId: string) => void;
}

function toIsoDate(value: unknown): string {
  if (!value) return new Date().toISOString().slice(0, 10);
  if (typeof value === 'string') return value.slice(0, 10);
  if (typeof value === 'object' && value !== null) {
    const maybeTs = value as { toDate?: () => Date; seconds?: number };
    if (typeof maybeTs.toDate === 'function') {
      try {
        return maybeTs.toDate().toISOString().slice(0, 10);
      } catch {
        return new Date().toISOString().slice(0, 10);
      }
    }
    if (typeof maybeTs.seconds === 'number') {
      return new Date(maybeTs.seconds * 1000).toISOString().slice(0, 10);
    }
  }
  return new Date().toISOString().slice(0, 10);
}

function buildPortalPayload(params: {
  firm?: Firm;
  linkId?: string;
  client: ClientRecord;
  cases: LegalCase[];
  hearings: CaseHearing[];
  poas: PowerOfAttorney[];
  feeAgreements: FeeAgreement[];
  feePayments: FeePayment[];
  portalRequests: ClientPortalRequest[];
  portalSubmissions: DecryptedPortalSubmissionItem[];
  includePoa: boolean;
  includeFees: boolean;
  allowClientUploads: boolean;
  allowClientMessages: boolean;
  expiresAt: string;
}): PublicClientPortalPayload {
  const {
    firm,
    linkId,
    client,
    cases,
    hearings,
    poas,
    feeAgreements,
    feePayments,
    portalRequests,
    portalSubmissions,
    includePoa,
    includeFees,
    allowClientUploads,
    allowClientMessages,
    expiresAt,
  } = params;

  const clientCases = cases.filter((c) => c.clientId === client.id && c.status !== 'archived');
  const caseById = new Map(clientCases.map((c) => [c.id, c]));
  const clientHearings = hearings.filter((h) => caseById.has(h.caseId));

  const payload: PublicClientPortalPayload = {
    firmName: firm?.name || 'مكتب المحاماة والاستشارات القانونية',
    firmCity: firm?.city || 'الجمهورية اليمنية',
    firmPhone: firm?.phone || undefined,
    clientName: client.fullName,
    clientNumber: client.clientNumber,
    generatedAtIso: new Date().toISOString(),
    expiresAt,
    interactiveEnabled: true,
    allowClientUploads,
    allowClientMessages,
    cases: clientCases.map((c) => ({
      id: c.id,
      caseNumber: c.caseNumber,
      title: c.title,
      caseType: c.caseType,
      court: c.court,
      circuit: c.circuit,
      judgeName: c.judgeName,
      statusLabel: CASE_STATUS_LABELS_AR[c.status] || c.status,
      leadLawyerName: c.leadLawyerName,
      nextHearingDate: c.nextHearingDate,
      requiredLawyerAction: c.requiredLawyerAction,
    })),
    hearings: clientHearings.map((h) => ({
      caseId: h.caseId,
      caseNumber: caseById.get(h.caseId)?.caseNumber,
      hearingDate: h.hearingDate,
      court: h.court,
      notes: h.notes,
      nextAction: h.nextAction,
      status: h.status === 'scheduled' ? 'مجدولة' : h.status === 'completed' ? 'منعقدة' : 'مؤجلة',
    })),
  };

  if (includePoa) {
    payload.poas = poas
      .filter((p) => p.clientId === client.id)
      .map((p) => ({
        poaNumber: p.poaNumber,
        poaTypeLabel: POA_TYPE_LABELS_AR[p.poaType] || p.poaType,
        issuingAuthority: p.issuingAuthority,
        issueDate: p.issueDate,
        expiryDate: p.expiryDate,
        validityLabel: getPoaValidity(p).label,
      }));
  }

  if (includeFees) {
    const currencies: FeeCurrency[] = ['YER', 'USD', 'SAR'];
    const clientAgreements = feeAgreements.filter(
      (a) => a.clientId === client.id && a.status !== 'cancelled'
    );
    const clientPayments = feePayments.filter((p) => p.clientId === client.id);

    const byCurrency = currencies
      .map((currency) => {
        const agreed = clientAgreements
          .filter((a) => a.currency === currency)
          .reduce((s, a) => s + (Number(a.totalAmount) || 0), 0);
        const paid = clientPayments
          .filter((p) => p.currency === currency)
          .reduce((s, p) => s + (Number(p.amount) || 0), 0);
        return {
          currency,
          totalAgreed: agreed,
          totalPaid: paid,
          remaining: Math.max(0, agreed - paid),
        };
      })
      .filter((row) => row.totalAgreed > 0 || row.totalPaid > 0);

    payload.feeSummary = {
      byCurrency,
      agreements: clientAgreements.slice(0, 20).map((ag) => ({
        agreementNumber: ag.agreementNumber,
        title: ag.title,
        caseNumber: ag.caseNumber,
        totalAmount: ag.totalAmount,
        currency: ag.currency,
        statusLabel: FEE_AGREEMENT_STATUS_LABELS_AR[ag.status] || ag.status,
        signedDate: ag.signedDate,
      })),
      receipts: clientPayments.slice(0, 30).map((rc) => ({
        receiptNumber: rc.receiptNumber,
        caseNumber: rc.caseNumber,
        amount: rc.amount,
        currency: rc.currency,
        paymentMethodLabel: PAYMENT_METHOD_LABELS_AR[rc.paymentMethod] || rc.paymentMethod,
        paymentDate: rc.paymentDate,
        notes: rc.notes,
      })),
    };
  }

  if (linkId) {
    const matchingRequests = portalRequests.filter(
      (r) => r.linkId === linkId && (r.status === 'published' || r.status === 'fulfilled')
    );

    payload.documentRequests = matchingRequests
      .filter((r) => r.requestType === 'missing_document')
      .map((r) => ({
        id: r.id,
        caseId: r.caseId,
        caseNumber: r.caseNumber,
        title: r.title,
        description: r.description,
        priority: r.priority,
        dueDate: r.dueDate,
        status: r.status,
      }));

    payload.notifications = matchingRequests
      .filter((r) => r.requestType !== 'missing_document')
      .map((r) => ({
        id: r.id,
        caseId: r.caseId,
        caseNumber: r.caseNumber,
        title: r.title,
        message: r.description,
        requestType: r.requestType,
        priority: r.priority,
        requiresAcknowledgement: r.requiresAcknowledgement,
        sentAt: toIsoDate(r.updatedAt || r.createdAt),
        acknowledged: r.clientAcknowledged,
        acknowledgedAt: r.clientAcknowledgedAt,
      }));

    payload.submissionUpdates = portalSubmissions
      .filter((s) => s.link.id === linkId)
      .slice(0, 25)
      .map((s) => ({
        submissionId: s.record.id,
        title: s.payload?.title || CLIENT_PORTAL_SUBMISSION_TYPE_LABELS_AR[s.record.submissionType],
        submissionType: s.record.submissionType,
        status: s.record.status,
        adminReplyMessage: s.record.adminReplyMessage,
        adminDecisionNote: s.record.adminDecisionNote,
        updatedAt: toIsoDate(s.record.updatedAt || s.record.createdAt),
      }));
  }

  return payload;
}

export const ClientPortalView: React.FC<Props> = ({
  firm,
  currentMember,
  clients,
  cases,
  hearings,
  portalLinks = [],
  portalRequests = [],
  portalSubmissions = [],
  portalAlerts,
  feeAgreements = [],
  feePayments = [],
  poas = [],
  initialInnerTab,
  onRefresh,
  onOpenCase,
}) => {
  const isFirmAdmin = currentMember?.role === 'owner' || currentMember?.role === 'partner';

  const computedAlerts = useMemo(
    () =>
      portalAlerts ??
      buildClientPortalAlerts({
        submissions: portalSubmissions,
        requests: portalRequests,
        links: portalLinks,
      }),
    [portalAlerts, portalSubmissions, portalRequests, portalLinks]
  );

  const [subTab, setSubTab] = useState<PortalInnerTab>(
    initialInnerTab ||
      (firm && currentMember
        ? portalSubmissions.some((s) => s.record.status === 'pending_review' || s.record.status === 'team_reviewed')
          ? 'inbox'
          : 'share_links'
        : 'preview')
  );

  // Share Links Manager state
  const [linkClientId, setLinkClientId] = useState<string>(clients[0]?.id || '');
  const [linkLabel, setLinkLabel] = useState('');
  const [linkPin, setLinkPin] = useState(() => generateRandomPin(6));
  const [expiryDays, setExpiryDays] = useState<number>(30);
  const [includeFees, setIncludeFees] = useState(true);
  const [includePoa, setIncludePoa] = useState(true);
  const [allowClientUploads, setAllowClientUploads] = useState(true);
  const [allowClientMessages, setAllowClientMessages] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Inbox filters & inline notes
  const [inboxStatusFilter, setInboxStatusFilter] = useState<'all' | ClientPortalSubmissionStatus>('all');
  const [inboxTypeFilter, setInboxTypeFilter] = useState<'all' | 'document_upload' | 'notification_ack' | 'client_inquiry' | 'fee_receipt'>('all');
  const [teamNotesById, setTeamNotesById] = useState<Record<string, string>>({});
  const [adminReplyById, setAdminReplyById] = useState<Record<string, string>>({});
  const [adminNoteById, setAdminNoteById] = useState<Record<string, string>>({});

  // Requests & Notices Composer state
  const [reqLinkId, setReqLinkId] = useState<string>(portalLinks.find((l) => l.isActive)?.id || portalLinks[0]?.id || '');
  const [reqCaseId, setReqCaseId] = useState<string>('');
  const [reqType, setReqType] = useState<ClientPortalRequestType>('missing_document');
  const [reqTitle, setReqTitle] = useState('');
  const [reqDesc, setReqDesc] = useState('');
  const [reqPriority, setReqPriority] = useState<ClientPortalRequestPriority>('normal');
  const [reqDueDate, setReqDueDate] = useState('');
  const [reqRequiresAck, setReqRequiresAck] = useState(false);

  // Local Interactive Preview state
  const [selectedClientId, setSelectedClientId] = useState<string>(clients[0]?.id || '');
  const [pinInput, setPinInput] = useState('');
  const [authenticated, setAuthenticated] = useState(false);

  const currentClient = clients.find((c) => c.id === selectedClientId);
  const clientCases = cases.filter((c) => c.clientId === selectedClientId);
  const clientCaseIds = new Set(clientCases.map((c) => c.id));
  const clientHearings = hearings.filter((h) => clientCaseIds.has(h.caseId));

  const selectedReqLink = portalLinks.find((l) => l.id === reqLinkId) || portalLinks.find((l) => l.isActive);
  const reqLinkClientCases = selectedReqLink
    ? cases.filter((c) => c.clientId === selectedReqLink.clientId)
    : [];

  const filteredSubmissions = useMemo(
    () =>
      portalSubmissions.filter((item) => {
        if (inboxStatusFilter !== 'all' && item.record.status !== inboxStatusFilter) return false;
        if (inboxTypeFilter !== 'all' && item.record.submissionType !== inboxTypeFilter) return false;
        return true;
      }),
    [portalSubmissions, inboxStatusFilter, inboxTypeFilter]
  );

  const buildShareUrl = (tokenId: string) => {
    if (typeof window === 'undefined') return `?portalToken=${tokenId}`;
    return `${window.location.origin}/?portalToken=${tokenId}`;
  };

  const syncPortalLinkInternal = async (
    link: ClientPortalLink,
    overrides?: {
      requestsOverride?: ClientPortalRequest[];
      submissionsOverride?: DecryptedPortalSubmissionItem[];
    }
  ) => {
    if (!firm || !currentMember) return;
    const client = clients.find((c) => c.id === link.clientId);
    if (!client) return;

    const payload = buildPortalPayload({
      firm,
      linkId: link.id,
      client,
      cases,
      hearings,
      poas,
      feeAgreements,
      feePayments,
      portalRequests: overrides?.requestsOverride ?? portalRequests,
      portalSubmissions: overrides?.submissionsOverride ?? portalSubmissions,
      includePoa: link.includePoa,
      includeFees: link.includeFees,
      allowClientUploads: link.allowClientUploads ?? true,
      allowClientMessages: link.allowClientMessages ?? true,
      expiresAt: link.expiresAt,
    });
    const encrypted = await encryptPortalPayload(payload, link.pinCode, link.id);
    await saveClientPortalLink({
      firmId: firm.id,
      firmName: firm.name,
      link: { ...link, lastSyncedAt: new Date().toISOString() },
      encrypted,
      isNew: false,
      actorEmail: currentMember.email,
    });
  };

  const handleCreateLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firm || !currentMember) return;
    const client = clients.find((c) => c.id === linkClientId);
    if (!client) {
      setFeedback({ type: 'err', text: 'يرجى اختيار الموكل أولاً.' });
      return;
    }

    const cleanPin = linkPin.trim();
    if (cleanPin.length < 4) {
      setFeedback({ type: 'err', text: 'يجب أن يكون رمز الدخول (PIN) 4 أرقام أو أحرف على الأقل.' });
      return;
    }

    const tokenId = generatePortalTokenId();
    const expiresDate = new Date(Date.now() + expiryDays * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    const finalLabel = linkLabel.trim() || `بوابة متابعة تفاعلية — ${client.fullName}`;

    setBusyId('create');
    setFeedback(null);
    try {
      const payload = buildPortalPayload({
        firm,
        linkId: tokenId,
        client,
        cases,
        hearings,
        poas,
        feeAgreements,
        feePayments,
        portalRequests,
        portalSubmissions,
        includePoa,
        includeFees,
        allowClientUploads,
        allowClientMessages,
        expiresAt: expiresDate,
      });
      const encrypted = await encryptPortalPayload(payload, cleanPin, tokenId);

      await saveClientPortalLink({
        firmId: firm.id,
        firmName: firm.name,
        link: {
          id: tokenId,
          clientId: client.id,
          clientName: client.fullName,
          label: finalLabel,
          pinCode: cleanPin,
          includeFees,
          includePoa,
          allowClientUploads,
          allowClientMessages,
          expiresAt: expiresDate,
          isActive: true,
          lastSyncedAt: new Date().toISOString(),
          createdByUid: currentMember.uid,
          createdByName: currentMember.displayName,
        },
        encrypted,
        isNew: true,
        actorEmail: currentMember.email,
      });

      setLinkLabel('');
      setLinkPin(generateRandomPin(6));
      setReqLinkId(tokenId);
      if (onRefresh) await onRefresh();
      setFeedback({
        type: 'ok',
        text: `تم إنشاء الرابط التفاعلي المشفر للموكل ${client.fullName} بنجاح.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر إنشاء رابط البوابة.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleSyncLink = async (link: ClientPortalLink) => {
    setBusyId(link.id);
    setFeedback(null);
    try {
      await syncPortalLinkInternal(link);
      if (onRefresh) await onRefresh();
      setFeedback({
        type: 'ok',
        text: `تمت مزامنة أحدث القضايا والمستندات والإشعارات والردود في رابط (${link.label}).`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر تحديث بيانات الرابط.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRevokeLink = async (link: ClientPortalLink) => {
    if (!firm || !currentMember) return;
    setBusyId(link.id);
    setFeedback(null);
    try {
      await revokeClientPortalLink(firm.id, link.id, currentMember.uid, currentMember.email);
      if (onRefresh) await onRefresh();
      setFeedback({ type: 'ok', text: `تم إيقاف وتعطيل الرابط (${link.label}).` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر تعطيل الرابط.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleCopyCredentials = async (link: ClientPortalLink) => {
    const url = buildShareUrl(link.id);
    const message = `بوابة المتابعة التفاعلية الآمنة — ${firm?.name || 'مكتب المحاماة'}\nالموكل: ${link.clientName}\nرابط البوابة: ${url}\nرمز الدخول (PIN): ${link.pinCode}\nصالح حتى: ${link.expiresAt}`;
    try {
      await navigator.clipboard.writeText(message);
      setCopiedId(link.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const getWhatsAppShareUrl = (link: ClientPortalLink) => {
    const client = clients.find((c) => c.id === link.clientId);
    const url = buildShareUrl(link.id);
    const text = `السلام عليكم ${link.clientName}،\nيمكنكم متابعة مستجدات قضاياكم ورفع المستندات المطلوبة عبر الرابط المشفر التالي لدى ${firm?.name || 'مكتبنا'}:\n${url}\nرمز الدخول السري (PIN): ${link.pinCode}\n(يرجى عدم مشاركة الرمز مع أي طرف آخر).`;
    const phoneDigits = (client?.phone || '').replace(/[^\d]/g, '');
    return phoneDigits
      ? `https://wa.me/${phoneDigits}?text=${encodeURIComponent(text)}`
      : `https://wa.me/?text=${encodeURIComponent(text)}`;
  };

  const handleCreateRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firm || !currentMember || !selectedReqLink) {
      setFeedback({ type: 'err', text: 'يرجى إنشاء رابط بوابة نشط للموكل أولاً.' });
      return;
    }
    if (!reqTitle.trim()) {
      setFeedback({ type: 'err', text: 'يرجى إدخال عنوان الطلب أو الإشعار.' });
      return;
    }

    const linkedCase = reqLinkClientCases.find((c) => c.id === reqCaseId);
    setBusyId('create_req');
    setFeedback(null);
    try {
      const saved = await saveClientPortalRequest({
        firmId: firm.id,
        linkId: selectedReqLink.id,
        clientId: selectedReqLink.clientId,
        clientName: selectedReqLink.clientName,
        caseId: linkedCase?.id,
        caseNumber: linkedCase?.caseNumber,
        requestType: reqType,
        title: reqTitle,
        description: reqDesc,
        priority: reqPriority,
        dueDate: reqDueDate || undefined,
        requiresAcknowledgement: reqType === 'notice' ? true : reqRequiresAck,
        publishNow: isFirmAdmin,
        isFirmAdmin,
        actorUid: currentMember.uid,
        actorName: currentMember.displayName,
        actorEmail: currentMember.email,
      });

      if (isFirmAdmin && selectedReqLink.isActive) {
        await syncPortalLinkInternal(selectedReqLink, {
          requestsOverride: [saved, ...portalRequests],
        });
      }

      setReqTitle('');
      setReqDesc('');
      setReqDueDate('');
      setReqCaseId('');
      if (onRefresh) await onRefresh();
      setFeedback({
        type: 'ok',
        text: isFirmAdmin
          ? 'تم اعتماد الطلب/الإشعار ونشره ومزامنته مباشرة مع بوابة الموكل.'
          : 'تم رفع الطلب بانتظار اعتماد مالك المكتب أو الشريك قبل ظهوره للموكل.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر حفظ الطلب/الإشعار.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRequestStatus = async (req: ClientPortalRequest, status: ClientPortalRequest['status']) => {
    if (!firm || !currentMember || !isFirmAdmin) return;
    setBusyId(req.id);
    setFeedback(null);
    try {
      await approveOrUpdateClientPortalRequest({
        firmId: firm.id,
        requestId: req.id,
        status,
        actorUid: currentMember.uid,
        actorName: currentMember.displayName,
        actorEmail: currentMember.email,
      });

      const targetLink = portalLinks.find((l) => l.id === req.linkId);
      if (targetLink && targetLink.isActive) {
        const updatedList = portalRequests.map((r) => (r.id === req.id ? { ...r, status } : r));
        await syncPortalLinkInternal(targetLink, { requestsOverride: updatedList });
      }
      if (onRefresh) await onRefresh();
      setFeedback({
        type: 'ok',
        text: `تم تحديث حالة «${req.title}» إلى: ${CLIENT_PORTAL_REQUEST_STATUS_LABELS_AR[status]}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر تحديث حالة الطلب.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteRequest = async (req: ClientPortalRequest) => {
    if (!firm || !isFirmAdmin) return;
    setBusyId(req.id);
    try {
      await deleteClientPortalRequest(firm.id, req.id);
      if (onRefresh) await onRefresh();
      setFeedback({ type: 'ok', text: `تم حذف الطلب «${req.title}».` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر حذف الطلب.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleDownloadAttachment = (item: DecryptedPortalSubmissionItem) => {
    const att = item.payload?.attachment;
    if (!att) return;
    const blob = portalBase64ToBlob(att.base64Data, att.mimeType);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = att.fileName || 'client-document';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleTeamReview = async (item: DecryptedPortalSubmissionItem) => {
    if (!firm || !currentMember) return;
    const note = (teamNotesById[item.record.id] ?? item.record.teamReviewNote ?? '').trim();
    setBusyId(item.record.id);
    setFeedback(null);
    try {
      await reviewPortalSubmissionByTeam({
        firmId: firm.id,
        tokenId: item.record.tokenId,
        submissionId: item.record.id,
        teamReviewNote: note || 'تمت المراجعة الأولية من الفريق وجاهز لقرار المالك/الشريك.',
        reviewerUid: currentMember.uid,
        reviewerName: currentMember.displayName,
      });
      if (onRefresh) await onRefresh();
      setFeedback({
        type: 'ok',
        text: 'تم تسجيل مراجعة الفريق ورفع الوارد لقرار مالك المكتب أو الشريك.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر حفظ مراجعة الفريق.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleAdminDecision = async (
    item: DecryptedPortalSubmissionItem,
    decision: 'approved' | 'needs_info' | 'rejected',
    importToCase = false
  ) => {
    if (!firm || !currentMember || !isFirmAdmin) return;
    setBusyId(item.record.id);
    setFeedback(null);
    try {
      let importedDocId = item.record.importedDocId;
      const targetCaseId = item.record.caseId || item.payload?.caseId;
      if (
        importToCase &&
        !importedDocId &&
        targetCaseId &&
        item.payload?.attachment
      ) {
        const createdDoc = await addCaseDocument(firm.id, targetCaseId, {
          title: item.payload.title || item.payload.attachment.fileName,
          category: 'مستندات واردة من الموكل',
          fileName: item.payload.attachment.fileName,
          mimeType: item.payload.attachment.mimeType,
          fileSizeBytes: item.payload.attachment.sizeBytes,
          extractedText: item.payload.message || 'مستند مرفوع عبر بوابة الموكلين المشفرة.',
          hasStoredFile: true,
          chunkCount: 0,
          uploadedByUid: currentMember.uid,
          uploadedByName: currentMember.displayName,
          fileBase64: item.payload.attachment.base64Data,
        });
        importedDocId = createdDoc.id;
      }

      const replyMsg = (adminReplyById[item.record.id] ?? item.record.adminReplyMessage ?? '').trim();
      const noteMsg = (adminNoteById[item.record.id] ?? item.record.adminDecisionNote ?? '').trim();

      await decidePortalSubmissionByAdmin({
        firmId: firm.id,
        tokenId: item.record.tokenId,
        submissionId: item.record.id,
        status: decision,
        adminDecisionNote: noteMsg || undefined,
        adminReplyMessage: replyMsg || undefined,
        adminUid: currentMember.uid,
        adminName: currentMember.displayName,
        adminEmail: currentMember.email,
        importedDocId,
      });

      if (decision === 'approved' && item.record.requestId) {
        const linkedReq = portalRequests.find((r) => r.id === item.record.requestId);
        if (linkedReq) {
          await approveOrUpdateClientPortalRequest({
            firmId: firm.id,
            requestId: linkedReq.id,
            status: item.record.submissionType === 'notification_ack' ? linkedReq.status : 'fulfilled',
            clientAcknowledged:
              item.record.submissionType === 'notification_ack' ? true : linkedReq.clientAcknowledged,
            clientAcknowledgedAt:
              item.record.submissionType === 'notification_ack'
                ? new Date().toISOString().slice(0, 10)
                : linkedReq.clientAcknowledgedAt,
            actorUid: currentMember.uid,
            actorName: currentMember.displayName,
            actorEmail: currentMember.email,
          });
        }
      }

      // Auto-sync the encrypted portal link so the client sees the approved decision & reply
      if (item.link.isActive) {
        const updatedSubs = portalSubmissions.map((s) =>
          s.record.id === item.record.id
            ? {
                ...s,
                record: {
                  ...s.record,
                  status: decision,
                  adminDecisionNote: noteMsg || s.record.adminDecisionNote,
                  adminReplyMessage: replyMsg || s.record.adminReplyMessage,
                  importedDocId,
                },
              }
            : s
        );
        await syncPortalLinkInternal(item.link, { submissionsOverride: updatedSubs });
      }

      if (onRefresh) await onRefresh();
      setFeedback({
        type: 'ok',
        text: importedDocId && importToCase
          ? 'تم اعتماد المستند، وإدراجه تلقائياً داخل ملف القضية، ومزامنة بوابة الموكل.'
          : 'تم تسجيل القرار النهائي ومزامنة الرد مع بوابة الموكل.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر تنفيذ القرار النهائي.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const pendingInboxCount = portalSubmissions.filter(
    (s) => s.record.status === 'pending_review' || s.record.status === 'team_reviewed'
  ).length;
  const pendingReqCount = portalRequests.filter((r) => r.status === 'pending_admin_approval').length;

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Header Banner */}
      <div className="bg-[#0f2137] border border-[#9e6f21]/30 p-6 md:p-7 rounded-2xl text-white shadow-sm">
        <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-[#d4a14d] font-semibold text-xs">
              <Shield className="w-4 h-4" />
              <span>بوابة الموكلين التفاعلية المشفرة (ثنائية الاتجاه)</span>
            </div>
            <h2 className="text-xl md:text-2xl font-extrabold">
              إدارة الروابط، استقبال مستندات الموكلين، والاعتماد النهائي
            </h2>
            <p className="text-slate-300 text-xs max-w-2xl leading-relaxed">
              تتيح البوابة للموكل رفع المستندات المطلوبة وتأكيد استلام الإشعارات ومراجعة الأتعاب وإرسال الاستفسارات وإثباتات السداد بتشفير AES-GCM. الفريق يراجع ويدوّن الملاحظات، والقرار النهائي والنشر لمالك المكتب أو الشريك.
            </p>
          </div>
          {onRefresh && (
            <button
              type="button"
              onClick={() => void onRefresh()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>تحديث الوارد</span>
            </button>
          )}
        </div>
      </div>

      {/* Live Alerts Banner with Clear Reasons */}
      {firm && currentMember && computedAlerts.length > 0 && (
        <ClientPortalAlertBanner
          alerts={computedAlerts}
          onOpenPortal={(target) => setSubTab(target || 'inbox')}
          onOpenCase={onOpenCase}
        />
      )}

      {feedback && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs font-semibold ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Firm-Side Underline Navigation */}
      {firm && currentMember && (
        <div className="border-b border-slate-200 dark:border-slate-800 flex items-center gap-1 overflow-x-auto pb-0.5">
          {[
            { id: 'inbox' as const, label: 'الوارد والموافقات', icon: <Inbox className="w-4 h-4" />, count: pendingInboxCount },
            { id: 'requests' as const, label: 'طلبات المستندات والإشعارات', icon: <Bell className="w-4 h-4" />, count: pendingReqCount },
            { id: 'share_links' as const, label: 'روابط المشاركة', icon: <Link2 className="w-4 h-4" />, count: portalLinks.length },
            { id: 'preview' as const, label: 'معاينة داخل المكتب', icon: <Lock className="w-4 h-4" />, count: 0 },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-3 text-xs font-extrabold whitespace-nowrap border-b-2 transition-colors ${
                subTab === tab.id
                  ? 'border-[#9e6f21] text-[#0f2137] dark:text-[#d4a14d]'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-[#0f2137] dark:hover:text-slate-200'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
              {tab.count > 0 && (
                <span className="font-mono-num text-[11px] opacity-80">({tab.count})</span>
              )}
            </button>
          ))}
        </div>
      )}

      {/* TAB 1: INBOX & OWNER/PARTNER APPROVALS */}
      {subTab === 'inbox' && firm && currentMember && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={inboxStatusFilter}
              onChange={(e) => setInboxStatusFilter(e.target.value as 'all' | ClientPortalSubmissionStatus)}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="all">جميع الحالات</option>
              {(Object.keys(CLIENT_PORTAL_SUBMISSION_STATUS_LABELS_AR) as ClientPortalSubmissionStatus[]).map((st) => (
                <option key={st} value={st}>
                  {CLIENT_PORTAL_SUBMISSION_STATUS_LABELS_AR[st]}
                </option>
              ))}
            </select>

            <select
              value={inboxTypeFilter}
              onChange={(e) => setInboxTypeFilter(e.target.value as typeof inboxTypeFilter)}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="all">جميع الأنواع</option>
              <option value="document_upload">رفع مستند</option>
              <option value="fee_receipt">إثبات سداد</option>
              <option value="client_inquiry">استفسار موكل</option>
              <option value="notification_ack">تأكيد استلام</option>
            </select>

            <span className="text-slate-500 mr-auto">
              إجمالي السجلات المعروضة: <span className="font-mono-num font-bold">{filteredSubmissions.length}</span>
            </span>
          </div>

          {filteredSubmissions.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 text-center text-xs text-slate-500">
              لا توجد إرسالات واردة من الموكلين تطابق التصفية الحالية.
            </div>
          ) : (
            <div className="space-y-4">
              {filteredSubmissions.map((item) => {
                const { record, link, payload, decryptError } = item;
                const isBusy = busyId === record.id;
                const caseId = record.caseId || payload?.caseId;
                const isFinal = record.status === 'approved' || record.status === 'rejected';

                return (
                  <div
                    key={record.id}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-3 text-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="text-sm font-extrabold text-[#0f2137] dark:text-white">
                            {payload?.title || CLIENT_PORTAL_SUBMISSION_TYPE_LABELS_AR[record.submissionType]}
                          </span>
                          <span className="text-[11px] font-bold text-[#9e6f21] dark:text-[#d4a14d]">
                            · {CLIENT_PORTAL_SUBMISSION_TYPE_LABELS_AR[record.submissionType]}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          الموكل: <strong>{link.clientName}</strong>
                          {payload?.caseNumber ? ` · قضية ${payload.caseNumber}` : ''}
                          {payload?.submittedAtIso ? ` · ${payload.submittedAtIso.slice(0, 10)}` : ''}
                          {` · الحالة: ${CLIENT_PORTAL_SUBMISSION_STATUS_LABELS_AR[record.status]}`}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {caseId && onOpenCase && (
                          <button
                            type="button"
                            onClick={() => onOpenCase(caseId)}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 font-bold hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            فتح القضية
                          </button>
                        )}
                        {payload?.attachment && (
                          <button
                            type="button"
                            onClick={() => handleDownloadAttachment(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0f2137] text-white font-bold hover:opacity-90"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>تنزيل المرفق ({Math.round(payload.attachment.sizeBytes / 1024)} ك.ب)</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {decryptError ? (
                      <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300">
                        {decryptError}
                      </div>
                    ) : (
                      <>
                        {payload?.paymentAmount && payload.paymentCurrency && (
                          <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-800/60 text-emerald-900 dark:text-emerald-200 font-mono-num">
                            المبلغ المصرّح به: <strong>{formatCurrencyAmount(payload.paymentAmount, payload.paymentCurrency)}</strong>
                            {payload.paymentRef ? ` · مرجع الحوالة: ${payload.paymentRef}` : ''}
                          </div>
                        )}
                        {payload?.message && (
                          <p className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                            {payload.message}
                          </p>
                        )}
                      </>
                    )}

                    {record.teamReviewNote && (
                      <div className="text-[11px] text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/40 px-3 py-2 rounded-lg border border-slate-200/60 dark:border-slate-700">
                        <strong>مراجعة الفريق ({record.reviewedByName || 'عضو الفريق'}): </strong>
                        {record.teamReviewNote}
                      </div>
                    )}

                    {record.adminDecisionNote && (
                      <div className="text-[11px] text-[#0f2137] dark:text-[#d4a14d] bg-amber-50/50 dark:bg-amber-950/20 px-3 py-2 rounded-lg border border-[#9e6f21]/30">
                        <strong>قرار المالك/الشريك ({record.decidedByName || 'الإدارة'}): </strong>
                        {record.adminDecisionNote}
                        {record.adminReplyMessage ? ` · رد الموكل: ${record.adminReplyMessage}` : ''}
                      </div>
                    )}

                    {record.importedDocId && (
                      <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-bold flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>تم إدراج المستند تلقائياً في ملف القضية ({record.importedDocId})</span>
                      </div>
                    )}

                    {/* Actions Row */}
                    {!isFinal && (
                      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                        {!isFirmAdmin ? (
                          <div className="flex flex-col sm:flex-row gap-2">
                            <input
                              type="text"
                              value={teamNotesById[record.id] ?? record.teamReviewNote ?? ''}
                              onChange={(e) =>
                                setTeamNotesById((prev) => ({ ...prev, [record.id]: e.target.value }))
                              }
                              placeholder="دوّن ملاحظة مراجعة الفريق ورفعها لمالك المكتب أو الشريك..."
                              className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                            />
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleTeamReview(item)}
                              className="px-4 py-2 rounded-xl bg-[#0f2137] text-white font-bold whitespace-nowrap disabled:opacity-50"
                            >
                              {isBusy ? 'جاري الحفظ...' : 'رفع لقرار المالك/الشريك'}
                            </button>
                          </div>
                        ) : (
                          <div className="space-y-2">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                              <input
                                type="text"
                                value={adminNoteById[record.id] ?? record.adminDecisionNote ?? ''}
                                onChange={(e) =>
                                  setAdminNoteById((prev) => ({ ...prev, [record.id]: e.target.value }))
                                }
                                placeholder="ملاحظة قرار داخلية (للفريق)..."
                                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                              />
                              <input
                                type="text"
                                value={adminReplyById[record.id] ?? record.adminReplyMessage ?? ''}
                                onChange={(e) =>
                                  setAdminReplyById((prev) => ({ ...prev, [record.id]: e.target.value }))
                                }
                                placeholder="رد رسمي يظهر للموكل في البوابة بعد المزامنة..."
                                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                              />
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              {payload?.attachment && caseId && !record.importedDocId && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleAdminDecision(item, 'approved', true)}
                                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold disabled:opacity-50"
                                >
                                  <FilePlus2 className="w-3.5 h-3.5" />
                                  <span>اعتماد وإدراج المستند بالقضية</span>
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleAdminDecision(item, 'approved', false)}
                                className="px-3 py-2 rounded-xl bg-[#0f2137] hover:bg-[#17304f] text-white font-bold disabled:opacity-50"
                              >
                                اعتماد نهائي ومزامنة الرد
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleAdminDecision(item, 'needs_info', false)}
                                className="px-3 py-2 rounded-xl border border-[#9e6f21] text-[#9e6f21] dark:text-[#d4a14d] font-bold hover:bg-amber-50 dark:hover:bg-amber-950/30 disabled:opacity-50"
                              >
                                طلب استكمال من الموكل
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleAdminDecision(item, 'rejected', false)}
                                className="px-3 py-2 rounded-xl border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-400 font-bold hover:bg-rose-50 dark:hover:bg-rose-950/30 disabled:opacity-50"
                              >
                                رفض
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: REQUESTS & OFFICIAL NOTICES */}
      {subTab === 'requests' && firm && currentMember && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4 h-fit">
            <h3 className="text-sm font-extrabold text-[#0f2137] dark:text-white flex items-center gap-2">
              <Plus className="w-4 h-4 text-[#9e6f21]" />
              <span>إنشاء طلب مستند أو إشعار رسمي للموكل</span>
            </h3>

            {portalLinks.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                يرجى إصدار رابط بوابة لموكل واحد على الأقل من تبويب «روابط المشاركة».
              </p>
            ) : (
              <form onSubmit={handleCreateRequest} className="space-y-3 text-xs">
                <div>
                  <label className="block font-bold mb-1">رابط الموكل *</label>
                  <select
                    required
                    value={selectedReqLink?.id || ''}
                    onChange={(e) => {
                      setReqLinkId(e.target.value);
                      setReqCaseId('');
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    {portalLinks.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.clientName} — {l.label} {!l.isActive ? '(معطّل)' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-bold mb-1">النوع</label>
                    <select
                      value={reqType}
                      onChange={(e) => setReqType(e.target.value as ClientPortalRequestType)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    >
                      {(Object.keys(CLIENT_PORTAL_REQUEST_TYPE_LABELS_AR) as ClientPortalRequestType[]).map((t) => (
                        <option key={t} value={t}>
                          {CLIENT_PORTAL_REQUEST_TYPE_LABELS_AR[t]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-bold mb-1">الأولوية</label>
                    <select
                      value={reqPriority}
                      onChange={(e) => setReqPriority(e.target.value as ClientPortalRequestPriority)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    >
                      {(Object.keys(CLIENT_PORTAL_REQUEST_PRIORITY_LABELS_AR) as ClientPortalRequestPriority[]).map((p) => (
                        <option key={p} value={p}>
                          {CLIENT_PORTAL_REQUEST_PRIORITY_LABELS_AR[p]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {reqLinkClientCases.length > 0 && (
                  <div>
                    <label className="block font-bold mb-1">القضية المرتبطة (اختياري)</label>
                    <select
                      value={reqCaseId}
                      onChange={(e) => setReqCaseId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    >
                      <option value="">عام للموكل</option>
                      {reqLinkClientCases.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.caseNumber} — {c.title}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block font-bold mb-1">العنوان *</label>
                  <input
                    type="text"
                    required
                    value={reqTitle}
                    onChange={(e) => setReqTitle(e.target.value)}
                    placeholder="مثال: مطلوب صورة البطاقة الشخصية المجددة"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>

                <div>
                  <label className="block font-bold mb-1">التفاصيل والتعليمات *</label>
                  <textarea
                    rows={3}
                    required
                    value={reqDesc}
                    onChange={(e) => setReqDesc(e.target.value)}
                    placeholder="اشرح للموكل المطلوب بدقة..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5 items-end">
                  <div>
                    <label className="block font-bold mb-1">الموعد المستهدف</label>
                    <input
                      type="date"
                      value={reqDueDate}
                      onChange={(e) => setReqDueDate(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-num"
                    />
                  </div>
                  <label className="flex items-center gap-2 pb-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={reqType === 'notice' ? true : reqRequiresAck}
                      disabled={reqType === 'notice'}
                      onChange={(e) => setReqRequiresAck(e.target.checked)}
                      className="accent-[#9e6f21]"
                    />
                    <span>يتطلب تأكيد استلام</span>
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={busyId === 'create_req'}
                  className="w-full py-2.5 rounded-xl bg-[#0f2137] hover:bg-[#17304f] dark:bg-[#9e6f21] dark:hover:bg-[#875e1c] text-white font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {busyId === 'create_req' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Bell className="w-4 h-4" />}
                  <span>{isFirmAdmin ? 'اعتماد ونشر في بوابة الموكل' : 'رفع لاعتماد المالك / الشريك'}</span>
                </button>
              </form>
            )}
          </div>

          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
            <h3 className="text-sm font-extrabold text-[#0f2137] dark:text-white">
              سجل الطلبات والإشعارات ({portalRequests.length})
            </h3>
            {portalRequests.length === 0 ? (
              <p className="text-xs text-slate-500 py-10 text-center">لم يتم إنشاء أي طلبات أو إشعارات بعد.</p>
            ) : (
              <div className="space-y-3 text-xs">
                {portalRequests.map((req) => (
                  <div
                    key={req.id}
                    className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-2"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="font-extrabold text-[#0f2137] dark:text-white text-sm">{req.title}</div>
                        <div className="text-[11px] text-slate-500">
                          {req.clientName} · {CLIENT_PORTAL_REQUEST_TYPE_LABELS_AR[req.requestType]} ·{' '}
                          {CLIENT_PORTAL_REQUEST_PRIORITY_LABELS_AR[req.priority]}
                          {req.caseNumber ? ` · قضية ${req.caseNumber}` : ''}
                          {req.dueDate ? ` · مهلة ${req.dueDate}` : ''}
                        </div>
                      </div>
                      <span className="text-[11px] font-bold text-[#9e6f21] dark:text-[#d4a14d]">
                        {CLIENT_PORTAL_REQUEST_STATUS_LABELS_AR[req.status]}
                      </span>
                    </div>
                    <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{req.description}</p>
                    {req.clientAcknowledged && (
                      <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-bold">
                        ✓ أكد الموكل الاستلام {req.clientAcknowledgedAt ? `بتاريخ ${req.clientAcknowledgedAt}` : ''}
                      </div>
                    )}
                    {isFirmAdmin && (
                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-700/70">
                        {req.status === 'pending_admin_approval' && (
                          <button
                            type="button"
                            disabled={busyId === req.id}
                            onClick={() => handleRequestStatus(req, 'published')}
                            className="px-3 py-1.5 rounded-lg bg-[#0f2137] text-white font-bold disabled:opacity-50"
                          >
                            اعتماد ونشر ومزامنة
                          </button>
                        )}
                        {req.status === 'published' && (
                          <button
                            type="button"
                            disabled={busyId === req.id}
                            onClick={() => handleRequestStatus(req, 'fulfilled')}
                            className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white font-bold disabled:opacity-50"
                          >
                            تحديد كمكتمل
                          </button>
                        )}
                        {req.status !== 'closed' && (
                          <button
                            type="button"
                            disabled={busyId === req.id}
                            onClick={() => handleRequestStatus(req, 'closed')}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-bold disabled:opacity-50"
                          >
                            إغلاق
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyId === req.id}
                          onClick={() => handleDeleteRequest(req)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 font-bold mr-auto"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>حذف</span>
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: SHARE LINKS */}
      {subTab === 'share_links' && firm && currentMember && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4 h-fit">
            <h3 className="text-sm font-extrabold text-[#0f2137] dark:text-white flex items-center gap-2">
              <Plus className="w-4 h-4 text-[#9e6f21]" />
              إصدار رابط تفاعلي مؤمن لموكل
            </h3>

            <form onSubmit={handleCreateLink} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">الموكل *</label>
                <select
                  required
                  value={linkClientId}
                  onChange={(e) => setLinkClientId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.fullName} ({c.clientNumber})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">تسمية الرابط (اختياري)</label>
                <input
                  type="text"
                  value={linkLabel}
                  onChange={(e) => setLinkLabel(e.target.value)}
                  placeholder="مثال: متابعة قضايا الربع الأول..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">رمز الدخول السري (PIN)</label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      required
                      minLength={4}
                      maxLength={16}
                      value={linkPin}
                      onChange={(e) => setLinkPin(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-num font-bold"
                    />
                    <button
                      type="button"
                      onClick={() => setLinkPin(generateRandomPin(6))}
                      className="px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800"
                      title="توليد رمز عشوائي"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">مدة الصلاحية</label>
                  <select
                    value={expiryDays}
                    onChange={(e) => setExpiryDays(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    <option value={7}>7 أيام</option>
                    <option value={30}>30 يوماً</option>
                    <option value={90}>90 يوماً</option>
                  </select>
                </div>
              </div>

              <div className="space-y-2 pt-1">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={includePoa} onChange={(e) => setIncludePoa(e.target.checked)} className="accent-[#9e6f21]" />
                  <span>عرض حالة الوكالات الشرعية السارية</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={includeFees} onChange={(e) => setIncludeFees(e.target.checked)} className="accent-[#9e6f21]" />
                  <span>عرض كشف الأتعاب والإيصالات الكامل</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={allowClientUploads} onChange={(e) => setAllowClientUploads(e.target.checked)} className="accent-[#9e6f21]" />
                  <span>السماح للموكل برفع المستندات وإثباتات السداد</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={allowClientMessages} onChange={(e) => setAllowClientMessages(e.target.checked)} className="accent-[#9e6f21]" />
                  <span>السماح للموكل بإرسال الاستفسارات المشفرة</span>
                </label>
              </div>

              <button
                type="submit"
                disabled={busyId === 'create' || clients.length === 0}
                className="w-full py-2.5 rounded-xl bg-[#0f2137] hover:bg-[#17304f] dark:bg-[#9e6f21] dark:hover:bg-[#875e1c] text-white font-bold disabled:opacity-50 inline-flex items-center justify-center gap-2"
              >
                {busyId === 'create' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />}
                <span>توليد وتشفير رابط البوابة التفاعلية</span>
              </button>
            </form>
          </div>

          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
            <h3 className="text-sm font-extrabold text-[#0f2137] dark:text-white">
              الروابط المُصدرة للموكلين ({portalLinks.length})
            </h3>
            {portalLinks.length === 0 ? (
              <div className="text-center py-12 text-xs text-slate-500">لم يتم إصدار أي روابط مشاركة مشفرة بعد.</div>
            ) : (
              <div className="space-y-3">
                {portalLinks.map((link) => {
                  const isExpired = link.expiresAt < new Date().toISOString().slice(0, 10);
                  const active = link.isActive && !isExpired;
                  const shareUrl = buildShareUrl(link.id);

                  return (
                    <div
                      key={link.id}
                      className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 bg-slate-50/50 dark:bg-slate-800/30 space-y-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="font-extrabold text-[#0f2137] dark:text-white text-sm">{link.clientName}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {link.label} · ينتهي في <span className="font-mono-num">{link.expiresAt}</span>
                            {link.lastSyncedAt ? ` · آخر مزامنة: ${link.lastSyncedAt.slice(0, 10)}` : ''}
                          </div>
                        </div>
                        <span
                          className={`text-[11px] font-bold ${
                            active ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500'
                          }`}
                        >
                          {!link.isActive ? 'معطّل / ملغى' : isExpired ? 'منتهي الصلاحية' : 'نشط · تفاعلي مشفر'}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono-num text-[11px]">
                        <span className="truncate max-w-[280px] text-slate-600 dark:text-slate-300" dir="ltr">
                          {shareUrl}
                        </span>
                        <span className="font-bold text-[#9e6f21] dark:text-[#d4a14d]">PIN: {link.pinCode}</span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => handleCopyCredentials(link)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold hover:bg-slate-100"
                        >
                          {copiedId === link.id ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                          <span>{copiedId === link.id ? 'تم النسخ' : 'نسخ الرابط والرمز'}</span>
                        </button>

                        {active && (
                          <a
                            href={getWhatsAppShareUrl(link)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white font-bold hover:bg-emerald-700"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>واتساب</span>
                          </a>
                        )}

                        <button
                          type="button"
                          onClick={() => handleSyncLink(link)}
                          disabled={!link.isActive || busyId === link.id}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#9e6f21]/40 bg-amber-50/50 dark:bg-amber-950/20 text-[#9e6f21] dark:text-[#d4a14d] font-bold hover:bg-amber-50 disabled:opacity-40"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${busyId === link.id ? 'animate-spin' : ''}`} />
                          <span>مزامنة أحدث البيانات والردود</span>
                        </button>

                        <a
                          href={shareUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold hover:bg-slate-100"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>فتح</span>
                        </a>

                        {link.isActive && isFirmAdmin && (
                          <button
                            type="button"
                            onClick={() => handleRevokeLink(link)}
                            disabled={busyId === link.id}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-900/30 font-bold"
                          >
                            <Ban className="w-3.5 h-3.5" />
                            <span>إيقاف الرابط</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: PREVIEW */}
      {subTab === 'preview' &&
        (!authenticated ? (
          <div className="max-w-md mx-auto bg-white dark:bg-slate-900 p-8 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-6">
            <div className="text-center space-y-2">
              <div className="w-12 h-12 bg-amber-50 dark:bg-amber-950/50 text-[#9e6f21] dark:text-[#d4a14d] rounded-2xl flex items-center justify-center mx-auto">
                <Lock className="w-6 h-6" />
              </div>
              <h3 className="text-xl font-bold text-[#0f2137] dark:text-white">معاينة بوابة الموكل</h3>
              <p className="text-xs text-slate-500">اختر اسم الموكل لاستعراض البيانات الظاهرة له</p>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (selectedClientId) setAuthenticated(true);
              }}
              className="space-y-4"
            >
              <select
                value={selectedClientId}
                onChange={(e) => setSelectedClientId(e.target.value)}
                className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm"
              >
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.fullName} ({c.clientNumber})
                  </option>
                ))}
              </select>
              <input
                type="password"
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                placeholder="رمز المرور (للمعاينة)..."
                className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm"
              />
              <button
                type="submit"
                className="w-full py-3 bg-[#0f2137] dark:bg-[#9e6f21] text-white font-bold rounded-xl text-sm"
              >
                معاينة البوابة
              </button>
            </form>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="flex items-center justify-between bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
              <div>
                <h3 className="text-lg font-bold text-[#0f2137] dark:text-white">
                  معاينة حساب: {currentClient?.fullName}
                </h3>
                <p className="text-xs text-slate-500">
                  رقم الملف: {currentClient?.clientNumber} · هاتف: {currentClient?.phone || 'غير مسجل'}
                </p>
              </div>
              <button
                onClick={() => setAuthenticated(false)}
                className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-xs font-bold rounded-xl"
              >
                تبديل الموكل
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3">
                <h4 className="font-bold text-sm flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                  <FileText className="w-4 h-4 text-[#9e6f21]" />
                  <span>قضايا الموكل ({clientCases.length})</span>
                </h4>
                {clientCases.map((c) => (
                  <div key={c.id} className="p-3.5 bg-slate-50 dark:bg-slate-800/50 rounded-xl text-xs space-y-1">
                    <div className="flex justify-between">
                      <span className="font-bold">{c.title}</span>
                      <span className="font-mono-num text-[#9e6f21] font-bold">{c.caseNumber}</span>
                    </div>
                    <p className="text-slate-500">{c.court}</p>
                  </div>
                ))}
              </div>
              <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3">
                <h4 className="font-bold text-sm flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                  <Calendar className="w-4 h-4 text-[#9e6f21]" />
                  <span>الجلسات ({clientHearings.length})</span>
                </h4>
                {clientHearings.map((h) => (
                  <div key={h.id} className="p-3.5 bg-slate-50 dark:bg-slate-800/50 rounded-xl text-xs space-y-1">
                    <div className="flex justify-between">
                      <span className="font-mono-num font-bold text-emerald-700 dark:text-emerald-400">{h.hearingDate}</span>
                      <span className="text-slate-500">{h.court}</span>
                    </div>
                    {h.notes && <p className="text-slate-600 dark:text-slate-300">{h.notes}</p>}
                  </div>
                ))}
              </div>
            </div>
          </div>
        ))}
    </div>
  );
};
