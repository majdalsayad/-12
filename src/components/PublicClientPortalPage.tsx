import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Calendar,
  CheckCircle2,
  FileBadge,
  FileText,
  FileUp,
  Loader2,
  Lock,
  MessageSquare,
  Send,
  Shield,
  Upload,
  Wallet,
} from 'lucide-react';
import {
  CLIENT_PORTAL_REQUEST_PRIORITY_LABELS_AR,
  CLIENT_PORTAL_REQUEST_TYPE_LABELS_AR,
  CLIENT_PORTAL_SUBMISSION_STATUS_LABELS_AR,
  CLIENT_PORTAL_SUBMISSION_TYPE_LABELS_AR,
  type ClientPortalSubmissionType,
  type DecryptedPortalSubmissionPayload,
  type FeeCurrency,
  type PublicClientPortalPayload,
  type PublicClientPortalRecord,
} from '../types/legal.ts';
import {
  decryptPortalPayload,
  encryptPortalJson,
  readPortalFileAsBase64,
} from '../lib/portalCrypto.ts';
import { formatCurrencyAmount } from '../lib/billingAnalytics.ts';
import {
  fetchPublicClientPortalRecord,
  submitPublicClientPortalResponse,
} from '../services/firmService.ts';

type PortalTab = 'cases' | 'documents' | 'notices' | 'fees' | 'poas_chat';

interface LocalSentEntry {
  id: string;
  submissionType: ClientPortalSubmissionType;
  title: string;
  requestId?: string;
  submittedAtIso: string;
  hasAttachment?: boolean;
}

function readLocalSent(tokenId: string): LocalSentEntry[] {
  try {
    const raw = localStorage.getItem(`cp_sent_${tokenId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLocalSent(tokenId: string, entries: LocalSentEntry[]) {
  try {
    localStorage.setItem(`cp_sent_${tokenId}`, JSON.stringify(entries.slice(0, 40)));
  } catch {
    // ignore storage quota errors
  }
}

export const PublicClientPortalPage: React.FC<{
  token: string;
  onExitPortal: () => void;
}> = ({ token, onExitPortal }) => {
  const [record, setRecord] = useState<PublicClientPortalRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pin, setPin] = useState('');
  const [unlocking, setUnlocking] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [payload, setPayload] = useState<PublicClientPortalPayload | null>(null);
  const [activeTab, setActiveTab] = useState<PortalTab>('cases');
  const [sentEntries, setSentEntries] = useState<LocalSentEntry[]>([]);
  const [statusBanner, setStatusBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Document Upload state
  const [docRequestId, setDocRequestId] = useState('');
  const [docCaseId, setDocCaseId] = useState('');
  const [docTitle, setDocTitle] = useState('');
  const [docNotes, setDocNotes] = useState('');
  const [docFile, setDocFile] = useState<File | null>(null);
  const [docBusy, setDocBusy] = useState(false);

  // Notice acknowledgement busy id
  const [ackBusyId, setAckBusyId] = useState<string | null>(null);

  // Fee receipt state
  const [feeAmount, setFeeAmount] = useState('');
  const [feeCurrency, setFeeCurrency] = useState<FeeCurrency>('YER');
  const [feeRef, setFeeRef] = useState('');
  const [feeCaseId, setFeeCaseId] = useState('');
  const [feeNotes, setFeeNotes] = useState('');
  const [feeFile, setFeeFile] = useState<File | null>(null);
  const [feeBusy, setFeeBusy] = useState(false);

  // Inquiry state
  const [inqCaseId, setInqCaseId] = useState('');
  const [inqTitle, setInqTitle] = useState('');
  const [inqMessage, setInqMessage] = useState('');
  const [inqBusy, setInqBusy] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);

    fetchPublicClientPortalRecord(token)
      .then((res) => {
        if (!active) return;
        if (!res) {
          setLoadError('رابط المتابعة غير موجود أو تم إيقاف صلاحيته.');
          return;
        }
        const today = new Date().toISOString().slice(0, 10);
        if (!res.isActive || res.expiresAt < today) {
          setLoadError('انتهت صلاحية هذا الرابط أو تم إلغاؤه من قبل مكتب المحاماة.');
          return;
        }
        setRecord(res);
      })
      .catch(() => {
        if (active) setLoadError('تعذر الوصول إلى رابط المتابعة أو انتهت صلاحيته.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [token]);

  useEffect(() => {
    if (record?.id) {
      setSentEntries(readLocalSent(record.id));
    }
  }, [record?.id]);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!record) return;
    setUnlocking(true);
    setUnlockError(null);
    try {
      const decrypted = await decryptPortalPayload({
        encryptedPayload: record.encryptedPayload,
        saltHex: record.saltHex,
        ivHex: record.ivHex,
        pinCode: pin,
        tokenId: record.id,
      });
      setPayload(decrypted);
      if (decrypted.documentRequests && decrypted.documentRequests.length > 0) {
        setActiveTab('documents');
      } else if (
        decrypted.notifications &&
        decrypted.notifications.some((n) => n.requiresAcknowledgement && !n.acknowledged)
      ) {
        setActiveTab('notices');
      } else {
        setActiveTab('cases');
      }
    } catch (err) {
      setUnlockError(err instanceof Error ? err.message : 'رمز الدخول غير صحيح.');
    } finally {
      setUnlocking(false);
    }
  };

  const allowUploads = payload?.allowClientUploads !== false;
  const allowMessages = payload?.allowClientMessages !== false;

  const acknowledgedNoticeIds = useMemo(() => {
    const set = new Set<string>();
    for (const n of payload?.notifications || []) {
      if (n.acknowledged) set.add(n.id);
    }
    for (const s of sentEntries) {
      if (s.submissionType === 'notification_ack' && s.requestId) {
        set.add(s.requestId);
      }
    }
    return set;
  }, [payload?.notifications, sentEntries]);

  const submittedDocRequestIds = useMemo(() => {
    const set = new Set<string>();
    for (const s of sentEntries) {
      if (s.submissionType === 'document_upload' && s.requestId) {
        set.add(s.requestId);
      }
    }
    return set;
  }, [sentEntries]);

  const openDocRequestsCount = (payload?.documentRequests || []).filter(
    (r) => r.status === 'published' && !submittedDocRequestIds.has(r.id)
  ).length;

  const unackNoticesCount = (payload?.notifications || []).filter(
    (n) => n.requiresAcknowledgement && !acknowledgedNoticeIds.has(n.id)
  ).length;

  const recordLocalSent = (entry: LocalSentEntry) => {
    if (!record) return;
    const next = [entry, ...sentEntries].slice(0, 40);
    setSentEntries(next);
    saveLocalSent(record.id, next);
  };

  const handleSubmitDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!record || !payload) return;
    if (!docTitle.trim()) {
      setStatusBanner({ type: 'err', text: 'يرجى كتابة عنوان واضح للمستند المرفوع.' });
      return;
    }
    if (!docFile) {
      setStatusBanner({ type: 'err', text: 'يرجى اختيار الملف المطلوب رفعه.' });
      return;
    }

    setDocBusy(true);
    setStatusBanner(null);
    try {
      const attachment = await readPortalFileAsBase64(docFile);
      const selectedReq = payload.documentRequests?.find((r) => r.id === docRequestId);
      const selectedCase =
        payload.cases.find((c) => c.id && c.id === (docCaseId || selectedReq?.caseId)) || undefined;

      const submissionPayload: DecryptedPortalSubmissionPayload = {
        submissionType: 'document_upload',
        submittedAtIso: new Date().toISOString(),
        clientName: payload.clientName,
        ...(selectedReq ? { requestId: selectedReq.id, requestTitle: selectedReq.title } : {}),
        ...(selectedCase?.id ? { caseId: selectedCase.id } : {}),
        ...(selectedCase?.caseNumber || selectedReq?.caseNumber
          ? { caseNumber: selectedCase?.caseNumber || selectedReq?.caseNumber }
          : {}),
        title: docTitle.trim().slice(0, 200),
        message: docNotes.trim().slice(0, 2000) || undefined,
        attachment,
      };

      const encrypted = await encryptPortalJson(submissionPayload, pin, record.id);
      const saved = await submitPublicClientPortalResponse({
        tokenId: record.id,
        firmId: record.firmId,
        submissionType: 'document_upload',
        encrypted,
        hasAttachment: true,
        attachmentSizeBytes: attachment.sizeBytes,
        caseId: selectedCase?.id,
        requestId: selectedReq?.id,
      });

      recordLocalSent({
        id: saved.id,
        submissionType: 'document_upload',
        title: submissionPayload.title,
        requestId: selectedReq?.id,
        submittedAtIso: submissionPayload.submittedAtIso,
        hasAttachment: true,
      });

      setDocRequestId('');
      setDocCaseId('');
      setDocTitle('');
      setDocNotes('');
      setDocFile(null);
      setStatusBanner({
        type: 'ok',
        text: 'تم تشفير المستند ورفعه بنجاح إلى مكتب المحاماة. سيصلكم رد بعد مراجعة الفريق واعتماد المالك/الشريك.',
      });
    } catch (err) {
      setStatusBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر رفع المستند المشفر.',
      });
    } finally {
      setDocBusy(false);
    }
  };

  const handleAcknowledgeNotice = async (noticeId: string, noticeTitle: string, caseId?: string, caseNumber?: string) => {
    if (!record || !payload) return;
    setAckBusyId(noticeId);
    setStatusBanner(null);
    try {
      const submissionPayload: DecryptedPortalSubmissionPayload = {
        submissionType: 'notification_ack',
        submittedAtIso: new Date().toISOString(),
        clientName: payload.clientName,
        requestId: noticeId,
        requestTitle: noticeTitle,
        acknowledgedNoticeId: noticeId,
        caseId,
        caseNumber,
        title: `تأكيد استلام: ${noticeTitle}`,
        message: 'أؤكد اطلاعي واستلامي لهذا الإشعار الرسمي عبر البوابة الآمنة.',
      };

      const encrypted = await encryptPortalJson(submissionPayload, pin, record.id);
      const saved = await submitPublicClientPortalResponse({
        tokenId: record.id,
        firmId: record.firmId,
        submissionType: 'notification_ack',
        encrypted,
        hasAttachment: false,
        caseId,
        requestId: noticeId,
      });

      recordLocalSent({
        id: saved.id,
        submissionType: 'notification_ack',
        title: submissionPayload.title,
        requestId: noticeId,
        submittedAtIso: submissionPayload.submittedAtIso,
      });

      setStatusBanner({
        type: 'ok',
        text: `تم إرسال تأكيد استلام الإشعار «${noticeTitle}» بنجاح.`,
      });
    } catch (err) {
      setStatusBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر إرسال تأكيد الاستلام.',
      });
    } finally {
      setAckBusyId(null);
    }
  };

  const handleSubmitFeeReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!record || !payload) return;
    const numericAmount = Number(feeAmount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setStatusBanner({ type: 'err', text: 'يرجى إدخال مبلغ صحيح أكبر من صفر.' });
      return;
    }

    setFeeBusy(true);
    setStatusBanner(null);
    try {
      const attachment = feeFile ? await readPortalFileAsBase64(feeFile) : undefined;
      const selectedCase = payload.cases.find((c) => c.id && c.id === feeCaseId);

      const submissionPayload: DecryptedPortalSubmissionPayload = {
        submissionType: 'fee_receipt',
        submittedAtIso: new Date().toISOString(),
        clientName: payload.clientName,
        caseId: selectedCase?.id,
        caseNumber: selectedCase?.caseNumber,
        title: `إثبات سداد أتعاب (${formatCurrencyAmount(numericAmount, feeCurrency)})`,
        paymentAmount: numericAmount,
        paymentCurrency: feeCurrency,
        paymentRef: feeRef.trim().slice(0, 120) || undefined,
        message: feeNotes.trim().slice(0, 2000) || undefined,
        ...(attachment ? { attachment } : {}),
      };

      const encrypted = await encryptPortalJson(submissionPayload, pin, record.id);
      const saved = await submitPublicClientPortalResponse({
        tokenId: record.id,
        firmId: record.firmId,
        submissionType: 'fee_receipt',
        encrypted,
        hasAttachment: Boolean(attachment),
        attachmentSizeBytes: attachment?.sizeBytes,
        caseId: selectedCase?.id,
      });

      recordLocalSent({
        id: saved.id,
        submissionType: 'fee_receipt',
        title: submissionPayload.title,
        submittedAtIso: submissionPayload.submittedAtIso,
        hasAttachment: Boolean(attachment),
      });

      setFeeAmount('');
      setFeeRef('');
      setFeeCaseId('');
      setFeeNotes('');
      setFeeFile(null);
      setStatusBanner({
        type: 'ok',
        text: 'تم إرسال إثبات السداد المشفر للمطابقة المالية واعتماد المكتب.',
      });
    } catch (err) {
      setStatusBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر إرسال إثبات السداد.',
      });
    } finally {
      setFeeBusy(false);
    }
  };

  const handleSubmitInquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!record || !payload) return;
    if (!inqTitle.trim() || !inqMessage.trim()) {
      setStatusBanner({ type: 'err', text: 'يرجى كتابة موضوع الاستفسار وتفاصيله.' });
      return;
    }

    setInqBusy(true);
    setStatusBanner(null);
    try {
      const selectedCase = payload.cases.find((c) => c.id && c.id === inqCaseId);
      const submissionPayload: DecryptedPortalSubmissionPayload = {
        submissionType: 'client_inquiry',
        submittedAtIso: new Date().toISOString(),
        clientName: payload.clientName,
        caseId: selectedCase?.id,
        caseNumber: selectedCase?.caseNumber,
        title: inqTitle.trim().slice(0, 200),
        message: inqMessage.trim().slice(0, 3000),
      };

      const encrypted = await encryptPortalJson(submissionPayload, pin, record.id);
      const saved = await submitPublicClientPortalResponse({
        tokenId: record.id,
        firmId: record.firmId,
        submissionType: 'client_inquiry',
        encrypted,
        hasAttachment: false,
        caseId: selectedCase?.id,
      });

      recordLocalSent({
        id: saved.id,
        submissionType: 'client_inquiry',
        title: submissionPayload.title,
        submittedAtIso: submissionPayload.submittedAtIso,
      });

      setInqCaseId('');
      setInqTitle('');
      setInqMessage('');
      setStatusBanner({
        type: 'ok',
        text: 'تم إرسال استفساركم المشفر بنجاح، وسيظهر الرد المعتمد هنا بعد مراجعة المكتب.',
      });
    } catch (err) {
      setStatusBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر إرسال الاستفسار.',
      });
    } finally {
      setInqBusy(false);
    }
  };

  const navTabs: Array<{ id: PortalTab; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: 'cases', label: 'القضايا والجلسات', icon: <FileText className="w-4 h-4" /> },
    {
      id: 'documents',
      label: 'المستندات والرفع',
      icon: <FileUp className="w-4 h-4" />,
      badge: openDocRequestsCount || undefined,
    },
    {
      id: 'notices',
      label: 'الإشعارات',
      icon: <Bell className="w-4 h-4" />,
      badge: unackNoticesCount || undefined,
    },
    ...(payload?.feeSummary
      ? [{ id: 'fees' as const, label: 'الأتعاب والإيصالات', icon: <Wallet className="w-4 h-4" /> }]
      : []),
    { id: 'poas_chat', label: 'الوكالات والاستفسارات', icon: <MessageSquare className="w-4 h-4" /> },
  ];

  return (
    <div dir="rtl" className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 p-4 md:p-8">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Top Navy & Gold Brand Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-[#0f2137] text-white p-5 rounded-2xl border border-[#9e6f21]/40 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-[#9e6f21]/25 border border-[#d4a14d]/50 flex items-center justify-center text-[#d4a14d]">
              <Shield className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base md:text-lg font-extrabold">
                {payload?.firmName || record?.firmName || 'بوابة الموكل التفاعلية الآمنة'}
              </h1>
              <p className="text-[11px] text-slate-300">
                اتصال مشفر من طرف إلى طرف (AES-GCM) لمتابعة القضايا ورفع المستندات وتبادل الإشعارات
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onExitPortal}
            className="text-xs px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-slate-100 font-bold whitespace-nowrap transition-colors"
          >
            بوابة المحامين
          </button>
        </div>

        {loading ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 text-center space-y-3">
            <Loader2 className="w-7 h-7 animate-spin text-[#9e6f21] mx-auto" />
            <p className="text-xs text-slate-500 dark:text-slate-400">جاري التحقق من رابط المتابعة...</p>
          </div>
        ) : loadError ? (
          <div className="max-w-md mx-auto bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 rounded-2xl p-8 text-center space-y-3">
            <AlertTriangle className="w-10 h-10 text-rose-500 mx-auto" />
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">تعذر فتح الرابط</h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">{loadError}</p>
          </div>
        ) : !payload ? (
          <div className="max-w-md mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-7 shadow-sm space-y-5">
            <div className="text-center space-y-1.5">
              <div className="w-12 h-12 rounded-2xl bg-[#9e6f21]/10 dark:bg-[#9e6f21]/20 text-[#9e6f21] dark:text-[#d4a14d] flex items-center justify-center mx-auto">
                <Lock className="w-6 h-6" />
              </div>
              <h2 className="text-lg font-extrabold text-[#0f2137] dark:text-white">أدخل رمز الدخول السري (PIN)</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                البيانات مشفرة بالكامل؛ أدخل الرمز المرسل إليك من مكتب المحاماة لفك التشفير والتفاعل الآمن.
              </p>
            </div>

            {unlockError && (
              <div className="px-3 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-900/20 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                {unlockError}
              </div>
            )}

            <form onSubmit={handleUnlock} className="space-y-4">
              <input
                type="password"
                required
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="رمز الدخول (PIN)..."
                className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-center text-base font-mono-num tracking-widest focus:outline-none focus:ring-2 focus:ring-[#9e6f21]"
              />
              <button
                type="submit"
                disabled={unlocking}
                className="w-full py-3 rounded-xl bg-[#0f2137] hover:bg-[#17304f] dark:bg-[#9e6f21] dark:hover:bg-[#875e1c] text-white text-sm font-bold disabled:opacity-50 transition-colors"
              >
                {unlocking ? 'جاري فك التشفير...' : 'فتح ملف المتابعة التفاعلي'}
              </button>
            </form>
          </div>
        ) : (
          <div className="space-y-5">
            {/* Client Summary Strip */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4 shadow-sm">
              <div>
                <h2 className="text-lg font-extrabold text-[#0f2137] dark:text-white">
                  مرحباً بكم، {payload.clientName}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  رقم الملف: <span className="font-mono-num">{payload.clientNumber}</span> · آخر تحديث:{' '}
                  <span className="font-mono-num">{payload.generatedAtIso.slice(0, 10)}</span> · صلاحية الرابط:{' '}
                  <span className="font-mono-num">{payload.expiresAt}</span>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-300">
                {payload.firmCity && <span>{payload.firmCity}</span>}
                {payload.firmPhone && <span className="font-mono-num">· هاتف المكتب: {payload.firmPhone}</span>}
              </div>
            </div>

            {statusBanner && (
              <div
                className={`px-4 py-3 rounded-xl border text-xs font-bold flex items-center gap-2 ${
                  statusBanner.type === 'ok'
                    ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                    : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300'
                }`}
              >
                {statusBanner.type === 'ok' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                )}
                <span>{statusBanner.text}</span>
              </div>
            )}

            {/* Underline Tab Navigation */}
            <div className="border-b border-slate-200 dark:border-slate-800 flex items-center gap-1 overflow-x-auto pb-0.5">
              {navTabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(t.id);
                    setStatusBanner(null);
                  }}
                  className={`inline-flex items-center gap-2 px-4 py-3 text-xs font-extrabold whitespace-nowrap border-b-2 transition-colors ${
                    activeTab === t.id
                      ? 'border-[#9e6f21] text-[#0f2137] dark:text-[#d4a14d]'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-[#0f2137] dark:hover:text-slate-200'
                  }`}
                >
                  {t.icon}
                  <span>{t.label}</span>
                  {t.badge ? (
                    <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-mono-num leading-none">
                      {t.badge}
                    </span>
                  ) : null}
                </button>
              ))}
            </div>

            {/* TAB 1: Cases & Hearings */}
            {activeTab === 'cases' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3 shadow-sm">
                  <h3 className="text-sm font-extrabold text-[#0f2137] dark:text-white flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                    <FileText className="w-4 h-4 text-[#9e6f21] dark:text-[#d4a14d]" />
                    <span>القضايا الجارية ({payload.cases.length})</span>
                  </h3>
                  {payload.cases.length === 0 ? (
                    <p className="text-xs text-slate-500 py-6 text-center">لا توجد قضايا نشطة حالياً.</p>
                  ) : (
                    payload.cases.map((c, idx) => (
                      <div
                        key={c.id || idx}
                        className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70 space-y-1.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-extrabold text-[#0f2137] dark:text-slate-100 text-sm">{c.title}</span>
                          <span className="font-mono-num font-bold text-[#9e6f21] dark:text-[#d4a14d]">
                            {c.caseNumber}
                          </span>
                        </div>
                        <p className="text-slate-600 dark:text-slate-300">
                          {c.court}
                          {c.circuit ? ` — ${c.circuit}` : ''}
                          {c.judgeName ? ` · القاضي: ${c.judgeName}` : ''}
                        </p>
                        <p className="text-slate-500 dark:text-slate-400">
                          الحالة: <strong className="text-[#0f2137] dark:text-slate-200">{c.statusLabel}</strong> · المحامي: {c.leadLawyerName}
                        </p>
                        {c.nextHearingDate && (
                          <p className="text-emerald-700 dark:text-emerald-400 font-mono-num font-bold">
                            الجلسة القادمة: {c.nextHearingDate}
                          </p>
                        )}
                        {c.requiredLawyerAction && (
                          <p className="text-slate-600 dark:text-slate-300 pt-1 border-t border-slate-200/60 dark:border-slate-700/60">
                            الإجراء القادم: {c.requiredLawyerAction}
                          </p>
                        )}
                      </div>
                    ))
                  )}
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3 shadow-sm">
                  <h3 className="text-sm font-extrabold text-[#0f2137] dark:text-white flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                    <Calendar className="w-4 h-4 text-[#9e6f21] dark:text-[#d4a14d]" />
                    <span>سجل ومواعيد الجلسات ({payload.hearings.length})</span>
                  </h3>
                  {payload.hearings.length === 0 ? (
                    <p className="text-xs text-slate-500 py-6 text-center">لا توجد جلسات مسجلة.</p>
                  ) : (
                    payload.hearings.map((h, idx) => (
                      <div
                        key={idx}
                        className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70 space-y-1 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono-num font-extrabold text-emerald-700 dark:text-emerald-400">
                            {h.hearingDate}
                          </span>
                          <span className="text-slate-500 dark:text-slate-400">
                            {h.status}
                            {h.caseNumber ? ` · ${h.caseNumber}` : ''}
                          </span>
                        </div>
                        {h.court && <p className="text-slate-600 dark:text-slate-300">{h.court}</p>}
                        {h.notes && <p className="text-slate-700 dark:text-slate-200">{h.notes}</p>}
                        {h.nextAction && (
                          <p className="text-[#9e6f21] dark:text-[#d4a14d] font-semibold">
                            المطلوب للجلسة القادمة: {h.nextAction}
                          </p>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* TAB 2: Document Requests & Encrypted Upload */}
            {activeTab === 'documents' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3 shadow-sm">
                  <h3 className="text-sm font-extrabold text-[#0f2137] dark:text-white flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                    <FileText className="w-4 h-4 text-[#9e6f21] dark:text-[#d4a14d]" />
                    <span>المستندات المطلوبة منكم ({payload.documentRequests?.length || 0})</span>
                  </h3>
                  {!payload.documentRequests || payload.documentRequests.length === 0 ? (
                    <p className="text-xs text-slate-500 py-6 text-center">
                      لا توجد طلبات مستندات ناقصة حالياً. يمكنكم رفع أي مستند داعم عبر النموذج المجاور.
                    </p>
                  ) : (
                    payload.documentRequests.map((req) => {
                      const alreadySent = submittedDocRequestIds.has(req.id) || req.status === 'fulfilled';
                      return (
                        <div
                          key={req.id}
                          className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70 space-y-2 text-xs"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <span className="font-extrabold text-[#0f2137] dark:text-white">{req.title}</span>
                            <span className="text-[11px] font-bold text-[#9e6f21] dark:text-[#d4a14d]">
                              {alreadySent
                                ? 'تم الرفع — قيد المراجعة'
                                : CLIENT_PORTAL_REQUEST_PRIORITY_LABELS_AR[req.priority]}
                            </span>
                          </div>
                          <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{req.description}</p>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                            <span>
                              {req.caseNumber ? `قضية: ${req.caseNumber}` : 'عام'}
                              {req.dueDate ? ` · الموعد المستهدف: ${req.dueDate}` : ''}
                            </span>
                            {!alreadySent && allowUploads && (
                              <button
                                type="button"
                                onClick={() => {
                                  setDocRequestId(req.id);
                                  setDocCaseId(req.caseId || '');
                                  setDocTitle(req.title);
                                }}
                                className="font-bold text-[#9e6f21] dark:text-[#d4a14d] hover:underline"
                              >
                                رفع هذا المستند الآن
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4 shadow-sm">
                  <h3 className="text-sm font-extrabold text-[#0f2137] dark:text-white flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                    <Upload className="w-4 h-4 text-[#9e6f21] dark:text-[#d4a14d]" />
                    <span>رفع مستند مشفر للمكتب</span>
                  </h3>

                  {!allowUploads ? (
                    <p className="text-xs text-slate-500 py-8 text-center">
                      خاصية رفع الملفات غير مفعلة لهذا الرابط حالياً. يرجى التواصل مع مكتب المحاماة.
                    </p>
                  ) : (
                    <form onSubmit={handleSubmitDocument} className="space-y-3.5 text-xs">
                      {payload.documentRequests && payload.documentRequests.length > 0 && (
                        <div>
                          <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                            مرتبط بطلب مستند (اختياري)
                          </label>
                          <select
                            value={docRequestId}
                            onChange={(e) => {
                              const id = e.target.value;
                              setDocRequestId(id);
                              const found = payload.documentRequests?.find((r) => r.id === id);
                              if (found) {
                                if (!docTitle.trim()) setDocTitle(found.title);
                                if (found.caseId) setDocCaseId(found.caseId);
                              }
                            }}
                            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                          >
                            <option value="">مستند إضافي عام</option>
                            {payload.documentRequests.map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.title}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {payload.cases.some((c) => c.id) && (
                        <div>
                          <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                            القضية المرتبطة (اختياري)
                          </label>
                          <select
                            value={docCaseId}
                            onChange={(e) => setDocCaseId(e.target.value)}
                            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                          >
                            <option value="">غير محدد</option>
                            {payload.cases
                              .filter((c) => c.id)
                              .map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.caseNumber} — {c.title}
                                </option>
                              ))}
                          </select>
                        </div>
                      )}

                      <div>
                        <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                          عنوان المستند *
                        </label>
                        <input
                          type="text"
                          required
                          value={docTitle}
                          onChange={(e) => setDocTitle(e.target.value)}
                          placeholder="مثال: صورة الهوية أو عقد الإيجار الموثق..."
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                        />
                      </div>

                      <div>
                        <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                          اختر الملف (PDF / صورة / Word / TXT — بحد أقصى 380 ك.ب بعد الضغط التلقائي للصور) *
                        </label>
                        <input
                          type="file"
                          required
                          accept=".pdf,.png,.jpg,.jpeg,.webp,.docx,.txt"
                          onChange={(e) => setDocFile(e.target.files?.[0] || null)}
                          className="w-full px-3 py-2 rounded-xl border border-dashed border-[#9e6f21]/60 bg-amber-50/30 dark:bg-slate-800 text-xs"
                        />
                        {docFile && (
                          <p className="text-[11px] text-emerald-700 dark:text-emerald-400 mt-1 font-mono-num">
                            الملف المختار: {docFile.name} ({Math.round(docFile.size / 1024)} ك.ب)
                          </p>
                        )}
                      </div>

                      <div>
                        <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                          ملاحظات للمحامي (اختياري)
                        </label>
                        <textarea
                          rows={2}
                          value={docNotes}
                          onChange={(e) => setDocNotes(e.target.value)}
                          placeholder="أي توضيح مهم حول المستند..."
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={docBusy}
                        className="w-full py-2.5 rounded-xl bg-[#0f2137] hover:bg-[#17304f] dark:bg-[#9e6f21] dark:hover:bg-[#875e1c] text-white font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50"
                      >
                        {docBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileUp className="w-4 h-4" />}
                        <span>تشفير ورفع المستند الآن</span>
                      </button>
                    </form>
                  )}
                </div>
              </div>
            )}

            {/* TAB 3: Official Notices & Acknowledgement */}
            {activeTab === 'notices' && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3 shadow-sm">
                <h3 className="text-sm font-extrabold text-[#0f2137] dark:text-white flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                  <Bell className="w-4 h-4 text-[#9e6f21] dark:text-[#d4a14d]" />
                  <span>الإشعارات الرسمية والتنبيهات ({payload.notifications?.length || 0})</span>
                </h3>
                {!payload.notifications || payload.notifications.length === 0 ? (
                  <p className="text-xs text-slate-500 py-8 text-center">لا توجد إشعارات رسمية منشورة حالياً.</p>
                ) : (
                  payload.notifications.map((n) => {
                    const acked = acknowledgedNoticeIds.has(n.id);
                    return (
                      <div
                        key={n.id}
                        className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70 space-y-2 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="font-extrabold text-[#0f2137] dark:text-white text-sm">{n.title}</div>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            {CLIENT_PORTAL_REQUEST_TYPE_LABELS_AR[n.requestType]} · {n.sentAt}
                          </span>
                        </div>
                        <p className="text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                          {n.message}
                        </p>
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/60 dark:border-slate-700/60">
                          <span className="text-[11px] text-slate-500">
                            {n.caseNumber ? `قضية رقم: ${n.caseNumber}` : 'إشعار عام للموكل'}
                          </span>
                          {n.requiresAcknowledgement && (
                            acked ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-bold">
                                <CheckCircle2 className="w-4 h-4" />
                                <span>تم تأكيد الاستلام</span>
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={ackBusyId === n.id}
                                onClick={() => handleAcknowledgeNotice(n.id, n.title, n.caseId, n.caseNumber)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0f2137] dark:bg-[#9e6f21] text-white font-bold hover:opacity-90 disabled:opacity-50"
                              >
                                {ackBusyId === n.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                )}
                                <span>تأكيد الاستلام والاطلاع</span>
                              </button>
                            )
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {/* TAB 4: Fees Statement, Receipts & Payment Proof */}
            {activeTab === 'fees' && payload.feeSummary && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {payload.feeSummary.byCurrency.length === 0 ? (
                    <div className="md:col-span-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 text-center text-xs text-slate-500">
                      لا توجد عقود أتعاب مسجلة حالياً.
                    </div>
                  ) : (
                    payload.feeSummary.byCurrency.map((row) => (
                      <div
                        key={row.currency}
                        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2 shadow-sm text-xs"
                      >
                        <div className="font-extrabold text-[#0f2137] dark:text-[#d4a14d]">{row.currency}</div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">إجمالي المتفق عليه:</span>
                          <span className="font-mono-num font-bold">{formatCurrencyAmount(row.totalAgreed, row.currency)}</span>
                        </div>
                        <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                          <span>المدفوع حتى الآن:</span>
                          <span className="font-mono-num font-bold">{formatCurrencyAmount(row.totalPaid, row.currency)}</span>
                        </div>
                        <div className="flex justify-between text-[#9e6f21] dark:text-[#d4a14d] pt-1 border-t border-slate-100 dark:border-slate-800">
                          <span>المتبقي:</span>
                          <span className="font-mono-num font-extrabold">{formatCurrencyAmount(row.remaining, row.currency)}</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  <div className="lg:col-span-7 space-y-5">
                    {payload.feeSummary.agreements && payload.feeSummary.agreements.length > 0 && (
                      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3 shadow-sm">
                        <h3 className="text-sm font-extrabold text-[#0f2137] dark:text-white">عقود الأتعاب</h3>
                        <div className="space-y-2 text-xs">
                          {payload.feeSummary.agreements.map((ag, idx) => (
                            <div
                              key={idx}
                              className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70 flex flex-wrap justify-between gap-2"
                            >
                              <div>
                                <div className="font-bold text-[#0f2137] dark:text-white">{ag.title}</div>
                                <div className="text-[11px] text-slate-500 font-mono-num">
                                  {ag.agreementNumber} · {ag.signedDate}
                                  {ag.caseNumber ? ` · قضية ${ag.caseNumber}` : ''}
                                </div>
                              </div>
                              <div className="text-left">
                                <div className="font-mono-num font-bold text-[#0f2137] dark:text-slate-100">
                                  {formatCurrencyAmount(ag.totalAmount, ag.currency)}
                                </div>
                                <div className="text-[11px] text-[#9e6f21] dark:text-[#d4a14d]">{ag.statusLabel}</div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3 shadow-sm">
                      <h3 className="text-sm font-extrabold text-[#0f2137] dark:text-white">إيصالات السداد المعتمدة</h3>
                      {!payload.feeSummary.receipts || payload.feeSummary.receipts.length === 0 ? (
                        <p className="text-xs text-slate-500 py-4 text-center">لا توجد إيصالات سداد مسجلة بعد.</p>
                      ) : (
                        <div className="space-y-2 text-xs">
                          {payload.feeSummary.receipts.map((rc, idx) => (
                            <div
                              key={idx}
                              className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70 flex flex-wrap justify-between gap-2"
                            >
                              <div>
                                <div className="font-bold font-mono-num text-[#0f2137] dark:text-white">
                                  إيصال #{rc.receiptNumber}
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  {rc.paymentMethodLabel} · <span className="font-mono-num">{rc.paymentDate}</span>
                                </div>
                                {rc.notes && <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">{rc.notes}</p>}
                              </div>
                              <div className="font-mono-num font-extrabold text-emerald-700 dark:text-emerald-400">
                                {formatCurrencyAmount(rc.amount, rc.currency)}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4 shadow-sm h-fit">
                    <h3 className="text-sm font-extrabold text-[#0f2137] dark:text-white flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                      <Wallet className="w-4 h-4 text-[#9e6f21] dark:text-[#d4a14d]" />
                      <span>إرسال إثبات سداد / حوالة</span>
                    </h3>
                    {!allowUploads ? (
                      <p className="text-xs text-slate-500 py-4 text-center">إرسال إثباتات السداد غير مفعل لهذا الرابط.</p>
                    ) : (
                      <form onSubmit={handleSubmitFeeReceipt} className="space-y-3 text-xs">
                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <label className="block font-bold mb-1">المبلغ *</label>
                            <input
                              type="number"
                              required
                              min="1"
                              step="any"
                              value={feeAmount}
                              onChange={(e) => setFeeAmount(e.target.value)}
                              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-num"
                            />
                          </div>
                          <div>
                            <label className="block font-bold mb-1">العملة</label>
                            <select
                              value={feeCurrency}
                              onChange={(e) => setFeeCurrency(e.target.value as FeeCurrency)}
                              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                            >
                              <option value="YER">ريال يمني (YER)</option>
                              <option value="USD">دولار (USD)</option>
                              <option value="SAR">ريال سعودي (SAR)</option>
                            </select>
                          </div>
                        </div>

                        <div>
                          <label className="block font-bold mb-1">رقم الحوالة / المرجع البنكي</label>
                          <input
                            type="text"
                            value={feeRef}
                            onChange={(e) => setFeeRef(e.target.value)}
                            placeholder="اختياري..."
                            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-num"
                          />
                        </div>

                        {payload.cases.some((c) => c.id) && (
                          <div>
                            <label className="block font-bold mb-1">القضية المرتبطة</label>
                            <select
                              value={feeCaseId}
                              onChange={(e) => setFeeCaseId(e.target.value)}
                              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                            >
                              <option value="">دفعة عامة على الحساب</option>
                              {payload.cases
                                .filter((c) => c.id)
                                .map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.caseNumber} — {c.title}
                                  </option>
                                ))}
                            </select>
                          </div>
                        )}

                        <div>
                          <label className="block font-bold mb-1">صورة السند أو الحوالة (اختياري)</label>
                          <input
                            type="file"
                            accept=".pdf,.png,.jpg,.jpeg,.webp"
                            onChange={(e) => setFeeFile(e.target.files?.[0] || null)}
                            className="w-full px-3 py-2 rounded-xl border border-dashed border-[#9e6f21]/60 bg-amber-50/30 dark:bg-slate-800"
                          />
                        </div>

                        <div>
                          <label className="block font-bold mb-1">ملاحظات</label>
                          <textarea
                            rows={2}
                            value={feeNotes}
                            onChange={(e) => setFeeNotes(e.target.value)}
                            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                          />
                        </div>

                        <button
                          type="submit"
                          disabled={feeBusy}
                          className="w-full py-2.5 rounded-xl bg-[#0f2137] hover:bg-[#17304f] dark:bg-[#9e6f21] dark:hover:bg-[#875e1c] text-white font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50"
                        >
                          {feeBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                          <span>إرسال إثبات السداد للمطابقة</span>
                        </button>
                      </form>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 5: POAs, Inquiries & Firm Replies */}
            {activeTab === 'poas_chat' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-5 space-y-5">
                  {payload.poas && (
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3 shadow-sm">
                      <h3 className="text-sm font-extrabold text-[#0f2137] dark:text-white flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                        <FileBadge className="w-4 h-4 text-[#9e6f21] dark:text-[#d4a14d]" />
                        <span>الوكالات الشرعية ({payload.poas.length})</span>
                      </h3>
                      {payload.poas.length === 0 ? (
                        <p className="text-xs text-slate-500 py-4 text-center">لا توجد وكالات مسجلة.</p>
                      ) : (
                        payload.poas.map((p, idx) => (
                          <div
                            key={idx}
                            className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70 space-y-1 text-xs"
                          >
                            <div className="flex justify-between gap-2">
                              <span className="font-bold">{p.poaTypeLabel}</span>
                              <span className="font-mono-num text-[#9e6f21] dark:text-[#d4a14d] font-bold">
                                #{p.poaNumber}
                              </span>
                            </div>
                            <p className="text-slate-500">{p.issuingAuthority}</p>
                            <p className="text-slate-600 dark:text-slate-300 font-mono-num">
                              الحالة: <strong>{p.validityLabel}</strong>
                              {p.expiryDate ? ` · تنتهي: ${p.expiryDate}` : ''}
                            </p>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4 shadow-sm">
                    <h3 className="text-sm font-extrabold text-[#0f2137] dark:text-white flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                      <Send className="w-4 h-4 text-[#9e6f21] dark:text-[#d4a14d]" />
                      <span>إرسال استفسار أو طلب متابعة</span>
                    </h3>
                    {!allowMessages ? (
                      <p className="text-xs text-slate-500 py-4 text-center">خاصية المراسلة غير مفعلة لهذا الرابط.</p>
                    ) : (
                      <form onSubmit={handleSubmitInquiry} className="space-y-3 text-xs">
                        {payload.cases.some((c) => c.id) && (
                          <div>
                            <label className="block font-bold mb-1">القضية (اختياري)</label>
                            <select
                              value={inqCaseId}
                              onChange={(e) => setInqCaseId(e.target.value)}
                              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                            >
                              <option value="">استفسار عام</option>
                              {payload.cases
                                .filter((c) => c.id)
                                .map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.caseNumber} — {c.title}
                                  </option>
                                ))}
                            </select>
                          </div>
                        )}
                        <div>
                          <label className="block font-bold mb-1">موضوع الاستفسار *</label>
                          <input
                            type="text"
                            required
                            value={inqTitle}
                            onChange={(e) => setInqTitle(e.target.value)}
                            placeholder="مثال: الاستفسار عن موعد الجلسة القادمة..."
                            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                          />
                        </div>
                        <div>
                          <label className="block font-bold mb-1">التفاصيل *</label>
                          <textarea
                            rows={4}
                            required
                            value={inqMessage}
                            onChange={(e) => setInqMessage(e.target.value)}
                            placeholder="اكتب رسالتك أو استفسارك بكل وضوح..."
                            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={inqBusy}
                          className="w-full py-2.5 rounded-xl bg-[#0f2137] hover:bg-[#17304f] dark:bg-[#9e6f21] dark:hover:bg-[#875e1c] text-white font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50"
                        >
                          {inqBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                          <span>إرسال الاستفسار المشفر</span>
                        </button>
                      </form>
                    )}
                  </div>
                </div>

                <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4 shadow-sm">
                  <h3 className="text-sm font-extrabold text-[#0f2137] dark:text-white flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                    <MessageSquare className="w-4 h-4 text-[#9e6f21] dark:text-[#d4a14d]" />
                    <span>ردود المكتب المعتمدة وسجل إرسالاتكم</span>
                  </h3>

                  {payload.submissionUpdates && payload.submissionUpdates.length > 0 && (
                    <div className="space-y-2.5 text-xs">
                      {payload.submissionUpdates.map((upd) => (
                        <div
                          key={upd.submissionId}
                          className="p-4 rounded-xl bg-[#0f2137]/[0.03] dark:bg-slate-800/70 border border-[#9e6f21]/30 space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-extrabold text-[#0f2137] dark:text-white">{upd.title}</span>
                            <span className="text-[11px] font-bold text-[#9e6f21] dark:text-[#d4a14d]">
                              {CLIENT_PORTAL_SUBMISSION_STATUS_LABELS_AR[upd.status]}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {CLIENT_PORTAL_SUBMISSION_TYPE_LABELS_AR[upd.submissionType]} ·{' '}
                            <span className="font-mono-num">{upd.updatedAt.slice(0, 10)}</span>
                          </div>
                          {upd.adminReplyMessage && (
                            <p className="text-slate-800 dark:text-slate-200 leading-relaxed pt-1 border-t border-slate-200/70 dark:border-slate-700">
                              <strong className="text-[#0f2137] dark:text-[#d4a14d]">رد المكتب المعتمد: </strong>
                              {upd.adminReplyMessage}
                            </p>
                          )}
                          {upd.adminDecisionNote && (
                            <p className="text-[11px] text-slate-600 dark:text-slate-400">
                              ملاحظة القرار: {upd.adminDecisionNote}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {sentEntries.length > 0 && (
                    <div className="space-y-2 text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
                      <div className="text-[11px] font-bold text-slate-500">
                        إرسالات حديثة من هذا الجهاز:
                      </div>
                      {sentEntries.map((entry) => (
                        <div
                          key={entry.id}
                          className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-700/70 flex flex-wrap justify-between gap-2"
                        >
                          <div>
                            <div className="font-bold text-[#0f2137] dark:text-slate-200">{entry.title}</div>
                            <div className="text-[11px] text-slate-500">
                              {CLIENT_PORTAL_SUBMISSION_TYPE_LABELS_AR[entry.submissionType]}
                              {entry.hasAttachment ? ' · يتضمن مرفق مشفر' : ''}
                            </div>
                          </div>
                          <span className="text-[11px] text-emerald-700 dark:text-emerald-400 font-mono-num">
                            تم الإرسال · {entry.submittedAtIso.slice(0, 10)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {(!payload.submissionUpdates || payload.submissionUpdates.length === 0) &&
                    sentEntries.length === 0 && (
                      <p className="text-xs text-slate-500 py-8 text-center">
                        لا توجد رسائل أو ردود مسجلة حتى الآن.
                      </p>
                    )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
