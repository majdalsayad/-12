import {
  summarizeBillingByCurrency,
  type CurrencyFinancialSummary,
} from './billingAnalytics.ts';
import { getPoaValidity } from './poaUtils.ts';
import type {
  CaseHearing,
  CaseTask,
  FeeAgreement,
  FeePayment,
  LegalAppointment,
  LegalCase,
  LegalDraft,
  PowerOfAttorney,
} from '../types/legal.ts';

export interface FirmPulseMetrics {
  activeCasesCount: number;
  judgmentPendingCount: number;
  pendingDraftsCount: number;
  approvedDraftsCount: number;
  draftApprovalRate: number;
  todayHearingsCount: number;
  next7DaysHearingsCount: number;
  urgentTasksCount: number;
  overdueTasksCount: number;
  activePoasCount: number;
  expiringSoonPoas: PowerOfAttorney[];
  expiredPoas: PowerOfAttorney[];
  financialSummaries: CurrencyFinancialSummary[];
  primaryCollectionPercent: number | null;
}

export function computeFirmPulseMetrics(params: {
  cases: LegalCase[];
  drafts: LegalDraft[];
  hearings: CaseHearing[];
  tasks: CaseTask[];
  appointments: LegalAppointment[];
  poas?: PowerOfAttorney[];
  feeAgreements?: FeeAgreement[];
  feePayments?: FeePayment[];
  referenceDateIso?: string;
}): FirmPulseMetrics {
  const todayIso = (params.referenceDateIso ?? new Date().toISOString()).slice(0, 10);
  const todayMs = new Date(`${todayIso}T00:00:00Z`).getTime();
  const next7Iso = new Date(todayMs + 7 * 86_400_000).toISOString().slice(0, 10);

  const activeCasesCount = params.cases.filter(
    (c) => c.status !== 'closed' && c.status !== 'archived'
  ).length;
  const judgmentPendingCount = params.cases.filter(
    (c) => c.status === 'judgment_pending'
  ).length;

  const pendingDraftsCount = params.drafts.filter((d) => d.status === 'draft').length;
  const approvedDraftsCount = params.drafts.filter((d) => d.status === 'approved').length;
  const draftApprovalRate =
    params.drafts.length > 0
      ? Math.round((approvedDraftsCount / params.drafts.length) * 100)
      : 0;

  const scheduledHearings = params.hearings.filter((h) => h.status === 'scheduled');
  const scheduledAppointments = params.appointments.filter((a) => a.status === 'scheduled');

  const todayHearingsCount =
    scheduledHearings.filter((h) => h.hearingDate.slice(0, 10) === todayIso).length +
    scheduledAppointments.filter(
      (a) => a.appointmentType === 'hearing' && a.date.slice(0, 10) === todayIso
    ).length;

  const next7DaysHearingsCount =
    scheduledHearings.filter((h) => {
      const d = h.hearingDate.slice(0, 10);
      return d >= todayIso && d <= next7Iso;
    }).length +
    scheduledAppointments.filter((a) => {
      const d = a.date.slice(0, 10);
      return a.appointmentType === 'hearing' && d >= todayIso && d <= next7Iso;
    }).length;

  const openTasks = params.tasks.filter((t) => t.status !== 'completed');
  const urgentTasksCount = openTasks.filter(
    (t) => t.priority === 'urgent' || t.priority === 'high'
  ).length;
  const overdueTasksCount = openTasks.filter(
    (t) => Boolean(t.dueDate && t.dueDate.slice(0, 10) < todayIso)
  ).length;

  const poas = params.poas ?? [];
  let activePoasCount = 0;
  const expiringSoonPoas: PowerOfAttorney[] = [];
  const expiredPoas: PowerOfAttorney[] = [];

  for (const poa of poas) {
    const validity = getPoaValidity(poa, todayIso);
    if (validity.state === 'active') {
      activePoasCount += 1;
    } else if (validity.state === 'expiring_soon') {
      activePoasCount += 1;
      expiringSoonPoas.push(poa);
    } else if (validity.state === 'expired') {
      expiredPoas.push(poa);
    }
  }

  const financialSummaries = summarizeBillingByCurrency({
    agreements: params.feeAgreements ?? [],
    payments: params.feePayments ?? [],
    expenses: [],
  }).filter((s) => s.totalAgreed > 0 || s.totalPaid > 0);

  const primary = financialSummaries[0];
  const primaryCollectionPercent =
    primary && primary.totalAgreed > 0
      ? Math.min(100, Math.round((primary.totalPaid / primary.totalAgreed) * 100))
      : null;

  return {
    activeCasesCount,
    judgmentPendingCount,
    pendingDraftsCount,
    approvedDraftsCount,
    draftApprovalRate,
    todayHearingsCount,
    next7DaysHearingsCount,
    urgentTasksCount,
    overdueTasksCount,
    activePoasCount,
    expiringSoonPoas,
    expiredPoas,
    financialSummaries,
    primaryCollectionPercent,
  };
}
