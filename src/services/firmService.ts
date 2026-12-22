import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import {
  detectAttachmentType,
  joinBase64Chunks,
  splitBase64IntoChunks,
} from '../lib/caseAttachments.ts';
import {
  decryptPortalJson,
  generatePortalSubmissionId,
} from '../lib/portalCrypto.ts';
import type { DecryptedPortalSubmissionItem } from '../lib/clientPortalAlerts.ts';
import {
  APPOINTMENT_TYPE_LABELS_AR,
  CASE_STATUS_LABELS_AR,
  type AgentLog,
  type AgentTrainingEntry,
  type ArchiveConfidentiality,
  type ArchiveRetentionLevel,
  type ArchiveSupervisionReport,
  type ArchiveSupervisionScope,
  type ArchiveSupervisionStatus,
  type AuditLog,
  type CaseDocument,
  type CaseDocumentAttachmentType,
  type CaseDocumentChunk,
  type CaseHearing,
  type CaseStatus,
  type CaseTask,
  type ClientPortalLink,
  type ClientPortalRequest,
  type ClientPortalRequestPriority,
  type ClientPortalRequestStatus,
  type ClientPortalRequestType,
  type ClientPortalSubmissionRecord,
  type ClientPortalSubmissionStatus,
  type ClientPortalSubmissionType,
  type ClientRecord,
  type DecryptedPortalSubmissionPayload,
  type CustomClause,
  type DailyReportFocusArea,
  type DailyReportRecord,
  type DailyReportStatus,
  type DailyReportTone,
  type DeviceSession,
  type DraftVersion,
  type FeeAgreement,
  type FeePayment,
  type Firm,
  type FirmInvite,
  type FirmMember,
  type FirmRole,
  type FirmWorkRule,
  type FirmWorkScheduleItem,
  type LegalAppointment,
  type LegalArchiveCategory,
  type LegalArchiveItem,
  type LegalArchiveStatus,
  type LegalCase,
  type LegalConsultation,
  type LegalDraft,
  type PowerOfAttorney,
  type PublicClientPortalRecord,
  type TimelineEvent,
  type TraineeAssessmentStatus,
  type TraineeEvaluationReport,
  type TraineeExamDifficulty,
  type TraineeExamRecord,
  type TraineeExamStatus,
  type TraineeMessage,
  type TraineeReadinessLevel,
  type TraineeWorkItem,
  type TraineeWorkStatus,
  type UserProfile,
  type WorkScheduleStatus,
  type YemeniLegislation,
} from '../types/legal.ts';

export function makeId(prefix = 'id'): string {
  const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 14);
  return `${prefix}_${rand}`;
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

// --- User Profile & MFA ---
export async function getOrCreateUserProfile(params: {
  uid: string;
  email: string;
  displayName: string;
}): Promise<UserProfile> {
  const path = `users/${params.uid}`;
  try {
    const ref = doc(db, 'users', params.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }
    const normalizedEmail = params.email.trim().toLowerCase().slice(0, 200);
    const safeDisplayName = (params.displayName.trim() || normalizedEmail.split('@')[0] || 'مستخدم').slice(0, 150);
    const profile: UserProfile = {
      uid: params.uid,
      email: normalizedEmail,
      displayName: safeDisplayName,
      mfaEnabled: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, profile);
    return profile;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateUserProfile(
  uid: string,
  updates: Partial<Pick<UserProfile, 'displayName' | 'phone' | 'activeFirmId' | 'mfaEnabled' | 'mfaPinHash'>>
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// --- Firms & Members (Multi-Tenant Isolation) ---
export async function createLawFirm(params: {
  ownerUid: string;
  ownerEmail: string;
  ownerName: string;
  firmName: string;
  city: string;
  licenseNumber?: string;
  address?: string;
  phone?: string;
}): Promise<Firm> {
  const firmId = makeId('firm');
  const path = `firms/${firmId}`;
  try {
    const batch = writeBatch(db);
    const firmRef = doc(db, 'firms', firmId);
    const memberRef = doc(db, 'firms', firmId, 'members', params.ownerUid);
    const userRef = doc(db, 'users', params.ownerUid);
    const auditRef = doc(db, 'firms', firmId, 'auditLogs', makeId('audit'));

    const firmDoc: Firm = {
      id: firmId,
      name: params.firmName.trim(),
      city: params.city.trim(),
      ownerUid: params.ownerUid,
      ...(params.licenseNumber ? { licenseNumber: params.licenseNumber.trim() } : {}),
      ...(params.address ? { address: params.address.trim() } : {}),
      ...(params.phone ? { phone: params.phone.trim() } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const normalizedOwnerEmail = params.ownerEmail.trim().toLowerCase().slice(0, 200);
    const safeOwnerName = (params.ownerName.trim() || normalizedOwnerEmail.split('@')[0] || 'مالك المكتب').slice(0, 150);
    const memberDoc: FirmMember = {
      uid: params.ownerUid,
      email: normalizedOwnerEmail,
      displayName: safeOwnerName,
      role: 'owner',
      status: 'active',
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    batch.set(firmRef, firmDoc);
    batch.set(memberRef, memberDoc);
    batch.update(userRef, { activeFirmId: firmId, updatedAt: serverTimestamp() });
    batch.set(auditRef, {
      id: auditRef.id,
      action: 'FIRM_CREATED',
      resourceType: 'firm',
      resourceId: firmId,
      actorUid: params.ownerUid,
      actorEmail: params.ownerEmail,
      details: `تأسيس مكتب المحاماة: ${firmDoc.name}`,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    return firmDoc;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function getFirmDetails(firmId: string): Promise<Firm | null> {
  const path = `firms/${firmId}`;
  try {
    const snap = await getDoc(doc(db, 'firms', firmId));
    return snap.exists() ? (snap.data() as Firm) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function updateFirmProfileAndLetterhead(
  firmId: string,
  updates: Partial<
    Pick<
      Firm,
      | 'name'
      | 'licenseNumber'
      | 'city'
      | 'address'
      | 'phone'
      | 'letterheadSubtitle'
      | 'letterheadFooterNote'
      | 'letterheadStampText'
      | 'letterheadLogoBase64'
    >
  >,
  actorUid: string,
  actorEmail: string
): Promise<void> {
  const path = `firms/${firmId}`;
  try {
    const payload: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (typeof updates.name === 'string') payload.name = updates.name.trim().slice(0, 200);
    if (typeof updates.licenseNumber === 'string') payload.licenseNumber = updates.licenseNumber.trim().slice(0, 80);
    if (typeof updates.city === 'string') payload.city = updates.city.trim().slice(0, 80);
    if (typeof updates.address === 'string') payload.address = updates.address.trim().slice(0, 300);
    if (typeof updates.phone === 'string') payload.phone = updates.phone.trim().slice(0, 40);
    if (typeof updates.letterheadSubtitle === 'string') {
      payload.letterheadSubtitle = updates.letterheadSubtitle.trim().slice(0, 250);
    }
    if (typeof updates.letterheadFooterNote === 'string') {
      payload.letterheadFooterNote = updates.letterheadFooterNote.trim().slice(0, 350);
    }
    if (typeof updates.letterheadStampText === 'string') {
      payload.letterheadStampText = updates.letterheadStampText.trim().slice(0, 180);
    }
    if (typeof updates.letterheadLogoBase64 === 'string') {
      payload.letterheadLogoBase64 = updates.letterheadLogoBase64.trim().slice(0, 250_000);
    }

    await updateDoc(doc(db, 'firms', firmId), payload);
    await logAudit(firmId, {
      action: 'FIRM_PROFILE_UPDATED',
      resourceType: 'firm',
      resourceId: firmId,
      actorUid,
      actorEmail,
      details: 'تحديث بيانات المكتب وإعدادات الترويسة والشعار السحابية',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function getOwnedFirms(ownerUid: string): Promise<Firm[]> {
  const path = 'firms';
  try {
    const q = query(collection(db, 'firms'), where('ownerUid', '==', ownerUid), limit(20));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Firm);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function listAppOwnerAccessibleFirms(): Promise<Firm[]> {
  const path = 'firms';
  try {
    const snap = await getDocs(query(collection(db, 'firms'), limit(20)));
    return snap.docs.map((d) => d.data() as Firm);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function ensureCoOwnerMembership(params: {
  firmId: string;
  uid: string;
  email: string;
  displayName: string;
}): Promise<FirmMember> {
  const normalizedEmail = params.email.trim().toLowerCase();
  const memberPath = `firms/${params.firmId}/members/${params.uid}`;
  try {
    const memberRef = doc(db, 'firms', params.firmId, 'members', params.uid);
    const snap = await getDoc(memberRef);
    if (snap.exists()) {
      const existing = snap.data() as FirmMember;
      if (existing.role === 'owner' && existing.status === 'active') {
        return existing;
      }
      if (existing.status === 'active' && existing.role !== 'owner') {
        await updateDoc(memberRef, {
          role: 'owner',
          status: 'active',
          displayName: existing.displayName || params.displayName,
          updatedAt: serverTimestamp(),
        });
        await logAudit(params.firmId, {
          action: 'CO_OWNER_PROMOTED',
          resourceType: 'member',
          resourceId: params.uid,
          actorUid: params.uid,
          actorEmail: normalizedEmail,
          details: `ترقية المالك المعتمد للتطبيق (${normalizedEmail}) إلى دور مالك مشارك`,
        });
        return { ...existing, role: 'owner', status: 'active' };
      }
      return existing;
    }

    const batch = writeBatch(db);
    const memberDoc: FirmMember = {
      uid: params.uid,
      email: normalizedEmail,
      displayName: params.displayName || normalizedEmail.split('@')[0],
      role: 'owner',
      status: 'active',
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    batch.set(memberRef, memberDoc);
    batch.update(doc(db, 'users', params.uid), {
      activeFirmId: params.firmId,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    await logAudit(params.firmId, {
      action: 'CO_OWNER_JOINED',
      resourceType: 'member',
      resourceId: params.uid,
      actorUid: params.uid,
      actorEmail: normalizedEmail,
      details: `انضمام المالك المشارك المعتمد للتطبيق (${normalizedEmail}) بصلاحيات المالك`,
    });
    return memberDoc;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, memberPath);
  }
}

export async function getPendingInvitesForEmail(email: string): Promise<FirmInvite[]> {
  const path = 'invitesByCode';
  try {
    const q = query(
      collection(db, 'invitesByCode'),
      where('email', '==', email.trim().toLowerCase()),
      where('status', '==', 'pending'),
      limit(20)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as FirmInvite);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function listFirmMembers(firmId: string): Promise<FirmMember[]> {
  const path = `firms/${firmId}/members`;
  try {
    const snap = await getDocs(query(collection(db, 'firms', firmId, 'members'), limit(50)));
    return snap.docs.map((d) => d.data() as FirmMember);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function listFirmInvites(firmId: string): Promise<FirmInvite[]> {
  const path = `firms/${firmId}/invites`;
  try {
    const snap = await getDocs(
      query(collection(db, 'firms', firmId, 'invites'), orderBy('createdAt', 'desc'), limit(50))
    );
    return snap.docs.map((d) => d.data() as FirmInvite);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createFirmInvite(params: {
  firmId: string;
  firmName: string;
  email: string;
  role: FirmRole;
  invitedByUid: string;
  invitedByEmail: string;
}): Promise<FirmInvite> {
  const inviteCode = makeId('inv').toUpperCase();
  const path = `firms/${params.firmId}/invites/${inviteCode}`;
  try {
    const batch = writeBatch(db);
    const inviteData: FirmInvite = {
      id: inviteCode,
      firmId: params.firmId,
      firmName: params.firmName,
      email: params.email.trim().toLowerCase(),
      role: params.role,
      inviteCode,
      invitedByUid: params.invitedByUid,
      status: 'pending',
      createdAt: serverTimestamp(),
    };
    const auditId = makeId('audit');
    batch.set(doc(db, 'firms', params.firmId, 'invites', inviteCode), inviteData);
    batch.set(doc(db, 'invitesByCode', inviteCode), inviteData);
    batch.set(doc(db, 'firms', params.firmId, 'auditLogs', auditId), {
      id: auditId,
      action: 'INVITE_SENT',
      resourceType: 'invite',
      resourceId: inviteCode,
      actorUid: params.invitedByUid,
      actorEmail: params.invitedByEmail,
      details: `دعوة عضو جديد (${inviteData.email}) بدور ${params.role}`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return inviteData;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function acceptFirmInvite(params: {
  inviteCode: string;
  uid: string;
  email: string;
  displayName: string;
}): Promise<string> {
  const cleanCode = params.inviteCode.trim().toUpperCase();
  const path = `invitesByCode/${cleanCode}`;
  try {
    const invSnap = await getDoc(doc(db, 'invitesByCode', cleanCode));
    if (!invSnap.exists()) {
      throw new Error('رمز الدعوة غير موجود.');
    }
    const invite = invSnap.data() as FirmInvite;
    if (invite.status !== 'pending') {
      throw new Error('هذه الدعوة لم تعد صالحة.');
    }

    const batch = writeBatch(db);
    const memberRef = doc(db, 'firms', invite.firmId, 'members', params.uid);
    const invIndexRef = doc(db, 'invitesByCode', cleanCode);
    const firmInvRef = doc(db, 'firms', invite.firmId, 'invites', cleanCode);
    const userRef = doc(db, 'users', params.uid);

    const normalizedEmail = params.email.trim().toLowerCase().slice(0, 200);
    const safeDisplayName = (params.displayName.trim() || normalizedEmail.split('@')[0] || 'عضو').slice(0, 150);
    batch.set(memberRef, {
      uid: params.uid,
      email: normalizedEmail,
      displayName: safeDisplayName,
      role: invite.role,
      status: 'active',
      inviteCode: cleanCode,
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(invIndexRef, { status: 'accepted' });
    batch.update(firmInvRef, { status: 'accepted' });
    batch.update(userRef, { activeFirmId: invite.firmId, updatedAt: serverTimestamp() });

    await batch.commit();
    return invite.firmId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateMemberRoleOrStatus(params: {
  firmId: string;
  memberUid: string;
  role: FirmRole;
  status: 'active' | 'suspended';
  displayName: string;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const path = `firms/${params.firmId}/members/${params.memberUid}`;
  try {
    await updateDoc(doc(db, 'firms', params.firmId, 'members', params.memberUid), {
      role: params.role,
      status: params.status,
      displayName: params.displayName,
      updatedAt: serverTimestamp(),
    });
    await logAudit(params.firmId, {
      action: 'MEMBER_UPDATED',
      resourceType: 'member',
      resourceId: params.memberUid,
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      details: `تعديل صلاحيات العضو إلى (${params.role}) والحالة (${params.status})`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateOwnMemberDisplayName(params: {
  firmId: string;
  memberUid: string;
  displayName: string;
}): Promise<string> {
  const cleanName = params.displayName.trim().slice(0, 150);
  if (cleanName.length < 2) {
    throw new Error('يجب أن لا يقل الاسم الظاهر عن حرفين.');
  }
  const path = `firms/${params.firmId}/members/${params.memberUid}`;
  try {
    await updateDoc(doc(db, 'firms', params.firmId, 'members', params.memberUid), {
      displayName: cleanName,
      updatedAt: serverTimestamp(),
    });
    return cleanName;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// --- Sessions & Revocation ---
export async function registerDeviceSession(
  firmId: string,
  uid: string,
  sessionId: string,
  deviceName: string
): Promise<void> {
  const path = `firms/${firmId}/sessions/${sessionId}`;
  try {
    const ref = doc(db, 'firms', firmId, 'sessions', sessionId);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const existing = snap.data() as DeviceSession;
      if (existing.status === 'revoked') {
        throw new Error('SESSION_REVOKED');
      }
      await updateDoc(ref, { lastSeenAt: serverTimestamp() });
      return;
    }
    await setDoc(ref, {
      id: sessionId,
      uid,
      deviceName: deviceName.slice(0, 180),
      status: 'active',
      lastSeenAt: serverTimestamp(),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'SESSION_REVOKED') throw err;
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function listDeviceSessions(firmId: string): Promise<DeviceSession[]> {
  const path = `firms/${firmId}/sessions`;
  try {
    const snap = await getDocs(
      query(collection(db, 'firms', firmId, 'sessions'), orderBy('lastSeenAt', 'desc'), limit(40))
    );
    return snap.docs.map((d) => d.data() as DeviceSession);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function revokeDeviceSession(
  firmId: string,
  sessionId: string,
  actorUid: string,
  actorEmail: string
): Promise<void> {
  const path = `firms/${firmId}/sessions/${sessionId}`;
  try {
    await updateDoc(doc(db, 'firms', firmId, 'sessions', sessionId), { status: 'revoked' });
    await logAudit(firmId, {
      action: 'SESSION_REVOKED',
      resourceType: 'session',
      resourceId: sessionId,
      actorUid,
      actorEmail,
      details: `إبطال جلسة الجهاز ${sessionId}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// --- Clients ---
export async function listClients(firmId: string): Promise<ClientRecord[]> {
  const path = `firms/${firmId}/clients`;
  try {
    const snap = await getDocs(
      query(collection(db, 'firms', firmId, 'clients'), orderBy('createdAt', 'desc'), limit(100))
    );
    return snap.docs.map((d) => d.data() as ClientRecord);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveClient(
  firmId: string,
  client: Omit<ClientRecord, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  actorEmail: string
): Promise<ClientRecord> {
  const isNew = !client.id;
  const id = client.id || makeId('cli');
  const path = `firms/${firmId}/clients/${id}`;
  try {
    if (isNew) {
      const docData: ClientRecord = {
        ...client,
        id,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'firms', firmId, 'clients', id), docData);
      await logAudit(firmId, {
        action: 'CLIENT_CREATED',
        resourceType: 'client',
        resourceId: id,
        actorUid: client.createdByUid,
        actorEmail,
        details: `إضافة الموكل: ${client.fullName}`,
      });
      return docData;
    } else {
      await updateDoc(doc(db, 'firms', firmId, 'clients', id), {
        clientNumber: client.clientNumber,
        fullName: client.fullName,
        clientType: client.clientType,
        phone: client.phone ?? '',
        email: client.email ?? '',
        address: client.address ?? '',
        notes: client.notes ?? '',
        status: client.status,
        updatedAt: serverTimestamp(),
      });
      return { ...client, id } as ClientRecord;
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

// --- Cases & Subcollections ---
export async function listCases(firmId: string): Promise<LegalCase[]> {
  const path = `firms/${firmId}/cases`;
  try {
    const snap = await getDocs(
      query(collection(db, 'firms', firmId, 'cases'), orderBy('createdAt', 'desc'), limit(100))
    );
    return snap.docs.map((d) => d.data() as LegalCase);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveCase(
  firmId: string,
  legalCase: Omit<LegalCase, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  actorName: string,
  actorEmail: string,
  previousStatus?: CaseStatus
): Promise<LegalCase> {
  const isNew = !legalCase.id;
  const id = legalCase.id || makeId('case');
  const path = `firms/${firmId}/cases/${id}`;
  const cleanFollowUpMode = legalCase.followUpMode === 'trainee' ? 'trainee' : 'lawyer';
  const cleanJudgeName = (legalCase.judgeName ?? '').trim().slice(0, 150);
  const cleanFollowUpByUid = (legalCase.followUpByUid ?? '').trim().slice(0, 128);
  const cleanFollowUpByName = (legalCase.followUpByName ?? legalCase.leadLawyerName).trim().slice(0, 150);
  const cleanRequiredAction = (legalCase.requiredLawyerAction ?? '').trim().slice(0, 500);
  const cleanNextHearingDate = (legalCase.nextHearingDate ?? '').trim().slice(0, 40);
  const cleanParties = (legalCase.parties || []).map((p) => p.trim()).filter(Boolean).slice(0, 10);
  const cleanTags = (legalCase.tags || []).map((t) => t.trim()).filter(Boolean).slice(0, 10);

  try {
    if (isNew) {
      const docData: LegalCase = {
        ...legalCase,
        id,
        circuit: (legalCase.circuit ?? '').trim().slice(0, 150),
        judgeName: cleanJudgeName,
        parties: cleanParties,
        tags: cleanTags,
        followUpMode: cleanFollowUpMode,
        followUpByUid: cleanFollowUpByUid,
        followUpByName: cleanFollowUpByName,
        requiredLawyerAction: cleanRequiredAction,
        nextHearingDate: cleanNextHearingDate,
        factsSummary: (legalCase.factsSummary ?? '').trim().slice(0, 20000),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      const batch = writeBatch(db);
      batch.set(doc(db, 'firms', firmId, 'cases', id), docData);
      const tlId = makeId('tl');
      batch.set(doc(db, 'firms', firmId, 'cases', id, 'timeline', tlId), {
        id: tlId,
        caseId: id,
        eventType: 'case_opened',
        summary: `فتح ملف القضية رقم ${legalCase.caseNumber}: ${legalCase.title}`,
        actorUid: legalCase.createdByUid,
        actorName,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      await logAudit(firmId, {
        action: 'CASE_CREATED',
        resourceType: 'case',
        resourceId: id,
        actorUid: legalCase.createdByUid,
        actorEmail,
        details: `تسجيل قضية: ${legalCase.caseNumber}`,
      });
      return docData;
    } else {
      await updateDoc(doc(db, 'firms', firmId, 'cases', id), {
        caseNumber: legalCase.caseNumber,
        title: legalCase.title,
        caseType: legalCase.caseType,
        court: legalCase.court,
        circuit: (legalCase.circuit ?? '').trim().slice(0, 150),
        judgeName: cleanJudgeName,
        parties: cleanParties,
        tags: cleanTags,
        clientId: legalCase.clientId,
        clientName: legalCase.clientName,
        leadLawyerUid: legalCase.leadLawyerUid,
        leadLawyerName: legalCase.leadLawyerName,
        followUpMode: cleanFollowUpMode,
        followUpByUid: cleanFollowUpByUid,
        followUpByName: cleanFollowUpByName,
        requiredLawyerAction: cleanRequiredAction,
        nextHearingDate: cleanNextHearingDate,
        registrationDate: legalCase.registrationDate,
        status: legalCase.status,
        factsSummary: (legalCase.factsSummary ?? '').trim().slice(0, 20000),
        updatedAt: serverTimestamp(),
      });
      await addTimelineEvent(firmId, id, {
        eventType: 'case_updated',
        summary: `تحديث بيانات القضية (${CASE_STATUS_LABELS_AR[legalCase.status]})`,
        actorUid: legalCase.createdByUid,
        actorName,
      });
      if (previousStatus && previousStatus !== legalCase.status) {
        await addTimelineEvent(firmId, id, {
          eventType: 'status_changed',
          summary: `تغيير حالة القضية من «${CASE_STATUS_LABELS_AR[previousStatus]}» إلى «${CASE_STATUS_LABELS_AR[legalCase.status]}»`,
          actorUid: legalCase.createdByUid,
          actorName,
        });
      }
      return {
        ...legalCase,
        id,
        judgeName: cleanJudgeName,
        parties: cleanParties,
        followUpMode: cleanFollowUpMode,
        followUpByUid: cleanFollowUpByUid,
        followUpByName: cleanFollowUpByName,
        requiredLawyerAction: cleanRequiredAction,
        nextHearingDate: cleanNextHearingDate,
      } as LegalCase;
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function updateCaseTracking(
  firmId: string,
  caseId: string,
  updates: {
    followUpMode: 'lawyer' | 'trainee';
    followUpByUid?: string;
    followUpByName: string;
    judgeName?: string;
    requiredLawyerAction?: string;
    nextHearingDate?: string;
    parties?: string[];
    status?: CaseStatus;
  },
  actorUid: string,
  actorName: string,
  previousStatus?: CaseStatus
): Promise<void> {
  const path = `firms/${firmId}/cases/${caseId}`;
  try {
    const payload: Record<string, unknown> = {
      followUpMode: updates.followUpMode === 'trainee' ? 'trainee' : 'lawyer',
      followUpByUid: (updates.followUpByUid ?? '').trim().slice(0, 128),
      followUpByName: updates.followUpByName.trim().slice(0, 150),
      judgeName: (updates.judgeName ?? '').trim().slice(0, 150),
      requiredLawyerAction: (updates.requiredLawyerAction ?? '').trim().slice(0, 500),
      nextHearingDate: (updates.nextHearingDate ?? '').trim().slice(0, 40),
      updatedAt: serverTimestamp(),
    };
    if (updates.parties !== undefined) {
      payload.parties = updates.parties.map((p) => p.trim()).filter(Boolean).slice(0, 10);
    }
    if (updates.status !== undefined) {
      payload.status = updates.status;
    }
    await updateDoc(doc(db, 'firms', firmId, 'cases', caseId), payload);
    await addTimelineEvent(firmId, caseId, {
      eventType: 'tracking_updated',
      summary: `تحديث متابعة القضية (${
        updates.followUpMode === 'trainee' ? 'متدرب' : 'المحامي'
      }: ${updates.followUpByName.trim() || '—'}${
        updates.requiredLawyerAction?.trim()
          ? ` · الإجراء: ${updates.requiredLawyerAction.trim().slice(0, 80)}`
          : ''
      })`,
      actorUid,
      actorName,
    });
    if (updates.status && previousStatus && updates.status !== previousStatus) {
      await addTimelineEvent(firmId, caseId, {
        eventType: 'status_changed',
        summary: `تغيير حالة القضية من «${CASE_STATUS_LABELS_AR[previousStatus]}» إلى «${CASE_STATUS_LABELS_AR[updates.status]}»`,
        actorUid,
        actorName,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateCaseStatus(
  firmId: string,
  caseId: string,
  status: CaseStatus,
  actorUid: string,
  actorName: string,
  previousStatus?: CaseStatus
): Promise<void> {
  const path = `firms/${firmId}/cases/${caseId}`;
  try {
    await updateDoc(doc(db, 'firms', firmId, 'cases', caseId), {
      status,
      updatedAt: serverTimestamp(),
    });
    const nextLabel = CASE_STATUS_LABELS_AR[status] || status;
    const summary =
      previousStatus && previousStatus !== status
        ? `تغيير حالة القضية من «${CASE_STATUS_LABELS_AR[previousStatus] || previousStatus}» إلى «${nextLabel}»`
        : `تغيير حالة القضية إلى: ${nextLabel}`;
    await addTimelineEvent(firmId, caseId, {
      eventType: 'status_changed',
      summary,
      actorUid,
      actorName,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function addTimelineEvent(
  firmId: string,
  caseId: string,
  event: Omit<TimelineEvent, 'id' | 'caseId' | 'createdAt'>
): Promise<void> {
  const id = makeId('tl');
  const path = `firms/${firmId}/cases/${caseId}/timeline/${id}`;
  try {
    await setDoc(doc(db, 'firms', firmId, 'cases', caseId, 'timeline', id), {
      id,
      caseId,
      ...event,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function loadCaseBundle(firmId: string, caseId: string): Promise<{
  hearings: CaseHearing[];
  tasks: CaseTask[];
  documents: CaseDocument[];
  timeline: TimelineEvent[];
}> {
  const base = `firms/${firmId}/cases/${caseId}`;
  try {
    const [hSnap, tSnap, dSnap, tlSnap] = await Promise.all([
      getDocs(query(collection(db, base, 'hearings'), orderBy('hearingDate', 'asc'), limit(50))),
      getDocs(query(collection(db, base, 'tasks'), orderBy('createdAt', 'desc'), limit(50))),
      getDocs(query(collection(db, base, 'documents'), orderBy('createdAt', 'desc'), limit(50))),
      getDocs(query(collection(db, base, 'timeline'), orderBy('createdAt', 'desc'), limit(50))),
    ]);
    return {
      hearings: hSnap.docs.map((d) => d.data() as CaseHearing),
      tasks: tSnap.docs.map((d) => d.data() as CaseTask),
      documents: dSnap.docs.map((d) => d.data() as CaseDocument),
      timeline: tlSnap.docs.map((d) => d.data() as TimelineEvent),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, base);
  }
}

export async function addCaseHearing(
  firmId: string,
  caseId: string,
  hearing: Omit<CaseHearing, 'id' | 'caseId' | 'createdAt'>,
  actorName: string
): Promise<CaseHearing> {
  const id = makeId('hr');
  const path = `firms/${firmId}/cases/${caseId}/hearings/${id}`;
  try {
    const data: CaseHearing = { id, caseId, ...hearing, createdAt: serverTimestamp() };
    await setDoc(doc(db, 'firms', firmId, 'cases', caseId, 'hearings', id), data);
    await addTimelineEvent(firmId, caseId, {
      eventType: 'hearing_added',
      summary: `جدولة جلسة بتاريخ ${hearing.hearingDate}`,
      actorUid: hearing.createdByUid,
      actorName,
    });
    return data;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateCaseHearingStatus(
  firmId: string,
  caseId: string,
  hearingId: string,
  status: CaseHearing['status'],
  hearingDate?: string,
  actorUid?: string,
  actorName?: string
): Promise<void> {
  const path = `firms/${firmId}/cases/${caseId}/hearings/${hearingId}`;
  try {
    await updateDoc(doc(db, 'firms', firmId, 'cases', caseId, 'hearings', hearingId), {
      status,
    });
    if (actorUid && actorName) {
      const statusAr =
        status === 'scheduled' ? 'مجدولة' : status === 'completed' ? 'منعقدة' : 'مؤجلة';
      await addTimelineEvent(firmId, caseId, {
        eventType: 'hearing_status_changed',
        summary: `تغيير حالة الجلسة${hearingDate ? ` (${hearingDate})` : ''} إلى: ${statusAr}`,
        actorUid,
        actorName,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateCaseHearing(
  firmId: string,
  caseId: string,
  hearingId: string,
  updates: {
    hearingDate: string;
    court?: string;
    circuit?: string;
    notes?: string;
    nextAction?: string;
    status: CaseHearing['status'];
  },
  actorUid: string,
  actorName: string
): Promise<void> {
  const path = `firms/${firmId}/cases/${caseId}/hearings/${hearingId}`;
  try {
    await updateDoc(doc(db, 'firms', firmId, 'cases', caseId, 'hearings', hearingId), {
      hearingDate: updates.hearingDate.trim().slice(0, 40),
      court: (updates.court ?? '').trim().slice(0, 150),
      circuit: (updates.circuit ?? '').trim().slice(0, 150),
      notes: (updates.notes ?? '').trim().slice(0, 4000),
      nextAction: (updates.nextAction ?? '').trim().slice(0, 500),
      status: updates.status,
    });
    await addTimelineEvent(firmId, caseId, {
      eventType: 'hearing_updated',
      summary: `تعديل حركة الجلسة (${updates.hearingDate}) — الحالة: ${
        updates.status === 'scheduled'
          ? 'مجدولة'
          : updates.status === 'completed'
          ? 'منعقدة'
          : 'مؤجلة'
      }`,
      actorUid,
      actorName,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function addCaseTask(
  firmId: string,
  caseId: string,
  task: Omit<CaseTask, 'id' | 'caseId' | 'createdAt' | 'updatedAt'>,
  actorName: string
): Promise<CaseTask> {
  const id = makeId('tsk');
  const path = `firms/${firmId}/cases/${caseId}/tasks/${id}`;
  try {
    const data: CaseTask = {
      id,
      caseId,
      ...task,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'firms', firmId, 'cases', caseId, 'tasks', id), data);
    await addTimelineEvent(firmId, caseId, {
      eventType: 'task_added',
      summary: `إضافة مهمة: ${task.title}`,
      actorUid: task.createdByUid,
      actorName,
    });
    return data;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateCaseTask(
  firmId: string,
  caseId: string,
  taskId: string,
  updates: {
    title: string;
    assigneeName?: string;
    dueDate?: string;
    priority: CaseTask['priority'];
    status: CaseTask['status'];
  },
  actorUid: string,
  actorName: string
): Promise<void> {
  const path = `firms/${firmId}/cases/${caseId}/tasks/${taskId}`;
  try {
    await updateDoc(doc(db, 'firms', firmId, 'cases', caseId, 'tasks', taskId), {
      title: updates.title.trim().slice(0, 250),
      assigneeName: (updates.assigneeName ?? '').trim().slice(0, 150),
      dueDate: (updates.dueDate ?? '').trim().slice(0, 40),
      priority: updates.priority,
      status: updates.status,
      updatedAt: serverTimestamp(),
    });
    await addTimelineEvent(firmId, caseId, {
      eventType: 'task_updated',
      summary: `تعديل المهمة: ${updates.title.trim().slice(0, 120)}`,
      actorUid,
      actorName,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function toggleCaseTaskStatus(
  firmId: string,
  caseId: string,
  taskId: string,
  status: CaseTask['status'],
  taskTitle?: string,
  actorUid?: string,
  actorName?: string
): Promise<void> {
  const path = `firms/${firmId}/cases/${caseId}/tasks/${taskId}`;
  try {
    await updateDoc(doc(db, 'firms', firmId, 'cases', caseId, 'tasks', taskId), {
      status,
      updatedAt: serverTimestamp(),
    });
    if (actorUid && actorName) {
      const taskStatusAr =
        status === 'completed'
          ? 'مكتملة'
          : status === 'in_progress'
          ? 'قيد التنفيذ'
          : 'قيد الانتظار';
      await addTimelineEvent(firmId, caseId, {
        eventType: 'task_status_changed',
        summary: `تحديث حالة المهمة${taskTitle ? ` (${taskTitle.slice(0, 80)})` : ''} إلى: ${taskStatusAr}`,
        actorUid,
        actorName,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function addCaseDocument(
  firmId: string,
  caseId: string,
  docInput: Omit<CaseDocument, 'id' | 'caseId' | 'createdAt'> & {
    fileBase64?: string;
  }
): Promise<CaseDocument> {
  const id = makeId('doc');
  const path = `firms/${firmId}/cases/${caseId}/documents/${id}`;
  try {
    const { fileBase64, ...docFields } = docInput;
    const attachmentType =
      docFields.attachmentType ??
      detectAttachmentType(docFields.fileName, docFields.mimeType);

    const chunks = fileBase64 ? splitBase64IntoChunks(fileBase64) : [];
    const hasStoredFile = chunks.length > 0;
    const cleanFileSize =
      typeof docFields.fileSizeBytes === 'number' && Number.isFinite(docFields.fileSizeBytes)
        ? Math.max(0, Math.min(10_485_760, Math.round(docFields.fileSizeBytes)))
        : undefined;

    const data: CaseDocument = {
      id,
      caseId,
      title: docFields.title.trim().slice(0, 250),
      category: docFields.category.trim().slice(0, 80) || 'مراسلات ومستندات أخرى',
      fileName: docFields.fileName.trim().slice(0, 250) || 'document.txt',
      mimeType: (docFields.mimeType ?? 'text/plain').trim().slice(0, 120),
      extractedText: (docFields.extractedText ?? '').trim().slice(0, 50000),
      attachmentType,
      ...(cleanFileSize !== undefined ? { fileSizeBytes: cleanFileSize } : {}),
      hasStoredFile,
      chunkCount: chunks.length,
      uploadedByUid: docFields.uploadedByUid,
      uploadedByName: docFields.uploadedByName,
      createdAt: serverTimestamp(),
    };

    const batch = writeBatch(db);
    batch.set(doc(db, 'firms', firmId, 'cases', caseId, 'documents', id), data);
    chunks.forEach((chunkData, index) => {
      const chunkId = `chunk_${index}`;
      batch.set(doc(db, 'firms', firmId, 'cases', caseId, 'documents', id, 'chunks', chunkId), {
        id: chunkId,
        docId: id,
        index,
        data: chunkData,
        createdByUid: docFields.uploadedByUid,
        createdAt: serverTimestamp(),
      });
    });
    await batch.commit();

    await addTimelineEvent(firmId, caseId, {
      eventType: 'document_uploaded',
      summary: `إرفاق ${hasStoredFile ? 'ملف مكمل' : 'مستند'}: ${data.title} (${data.fileName})`,
      actorUid: docFields.uploadedByUid,
      actorName: docFields.uploadedByName,
    });
    return data;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function loadCaseDocumentFile(
  firmId: string,
  caseId: string,
  docId: string
): Promise<string> {
  const path = `firms/${firmId}/cases/${caseId}/documents/${docId}/chunks`;
  try {
    const snap = await getDocs(
      query(
        collection(db, 'firms', firmId, 'cases', caseId, 'documents', docId, 'chunks'),
        orderBy('index', 'asc'),
        limit(25)
      )
    );
    if (snap.empty) {
      throw new Error('لم يتم العثور على نسخة الملف المرفقة لهذا المستند.');
    }
    const chunks = snap.docs.map((d) => d.data() as CaseDocumentChunk);
    return joinBase64Chunks(chunks);
  } catch (err) {
    if (err instanceof Error && err.message.includes('لم يتم العثور')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function updateCaseDocument(
  firmId: string,
  caseId: string,
  docId: string,
  updates: {
    title: string;
    category: string;
    fileName: string;
    mimeType?: string;
    extractedText?: string;
    fileBase64?: string;
    fileSizeBytes?: number;
    attachmentType?: CaseDocumentAttachmentType;
  },
  actorUid: string,
  actorName: string
): Promise<void> {
  const path = `firms/${firmId}/cases/${caseId}/documents/${docId}`;
  try {
    const attachmentType =
      updates.attachmentType ?? detectAttachmentType(updates.fileName, updates.mimeType);

    const updatePayload: Record<string, unknown> = {
      title: updates.title.trim().slice(0, 250),
      category: updates.category.trim().slice(0, 80) || 'مستند',
      fileName: updates.fileName.trim().slice(0, 250) || 'document.txt',
      mimeType: (updates.mimeType ?? 'text/plain').trim().slice(0, 120),
      extractedText: (updates.extractedText ?? '').trim().slice(0, 50000),
      attachmentType,
    };

    if (updates.fileBase64) {
      const newChunks = splitBase64IntoChunks(updates.fileBase64);
      const oldChunksSnap = await getDocs(
        collection(db, 'firms', firmId, 'cases', caseId, 'documents', docId, 'chunks')
      );
      const batch = writeBatch(db);
      oldChunksSnap.docs.forEach((oldDoc) => {
        batch.delete(oldDoc.ref);
      });
      newChunks.forEach((chunkData, index) => {
        const chunkId = `chunk_${index}`;
        batch.set(doc(db, 'firms', firmId, 'cases', caseId, 'documents', docId, 'chunks', chunkId), {
          id: chunkId,
          docId,
          index,
          data: chunkData,
          createdByUid: actorUid,
          createdAt: serverTimestamp(),
        });
      });
      updatePayload.hasStoredFile = newChunks.length > 0;
      updatePayload.chunkCount = newChunks.length;
      if (typeof updates.fileSizeBytes === 'number' && Number.isFinite(updates.fileSizeBytes)) {
        updatePayload.fileSizeBytes = Math.max(0, Math.min(10_485_760, Math.round(updates.fileSizeBytes)));
      }
      batch.update(doc(db, 'firms', firmId, 'cases', caseId, 'documents', docId), updatePayload);
      await batch.commit();
    } else {
      await updateDoc(doc(db, 'firms', firmId, 'cases', caseId, 'documents', docId), updatePayload);
    }

    await addTimelineEvent(firmId, caseId, {
      eventType: 'document_updated',
      summary: `تعديل ملف/مستند القضية: ${updates.title.trim().slice(0, 120)} (${updates.fileName.trim()})`,
      actorUid,
      actorName,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteCaseDocument(
  firmId: string,
  caseId: string,
  docId: string,
  docTitle: string,
  actorUid: string,
  actorName: string
): Promise<void> {
  const path = `firms/${firmId}/cases/${caseId}/documents/${docId}`;
  try {
    const chunksSnap = await getDocs(
      collection(db, 'firms', firmId, 'cases', caseId, 'documents', docId, 'chunks')
    );
    if (!chunksSnap.empty) {
      const batch = writeBatch(db);
      chunksSnap.docs.forEach((chunkDoc) => {
        batch.delete(chunkDoc.ref);
      });
      batch.delete(doc(db, 'firms', firmId, 'cases', caseId, 'documents', docId));
      await batch.commit();
    } else {
      await deleteDoc(doc(db, 'firms', firmId, 'cases', caseId, 'documents', docId));
    }
    await addTimelineEvent(firmId, caseId, {
      eventType: 'document_deleted',
      summary: `حذف مستند من القضية: ${docTitle}`,
      actorUid,
      actorName,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Legal Drafts & Versions ---
export async function listDrafts(firmId: string): Promise<LegalDraft[]> {
  const path = `firms/${firmId}/drafts`;
  try {
    const snap = await getDocs(
      query(collection(db, 'firms', firmId, 'drafts'), orderBy('updatedAt', 'desc'), limit(50))
    );
    return snap.docs.map((d) => d.data() as LegalDraft);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveLegalDraft(
  firmId: string,
  draftInput: {
    id?: string;
    caseId?: string;
    clientId?: string;
    docType: string;
    title: string;
    content: string;
    citations?: string[];
    version: number;
    changeId?: string;
    createdByUid: string;
  },
  actorName: string,
  changeNote?: string
): Promise<LegalDraft> {
  const isNew = !draftInput.id;
  const id = draftInput.id || makeId('drf');
  const path = `firms/${firmId}/drafts/${id}`;
  try {
    const citations = (draftInput.citations || []).slice(0, 20);
    if (isNew) {
      const data: LegalDraft = {
        id,
        ...(draftInput.caseId ? { caseId: draftInput.caseId } : {}),
        ...(draftInput.clientId ? { clientId: draftInput.clientId } : {}),
        docType: draftInput.docType,
        title: draftInput.title,
        content: draftInput.content,
        citations,
        status: 'draft',
        version: 1,
        ...(draftInput.changeId ? { changeId: draftInput.changeId } : {}),
        createdByUid: draftInput.createdByUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      const verId = makeId('ver');
      const batch = writeBatch(db);
      batch.set(doc(db, 'firms', firmId, 'drafts', id), data);
      batch.set(doc(db, 'firms', firmId, 'drafts', id, 'versions', verId), {
        id: verId,
        version: 1,
        content: draftInput.content,
        changeNote: changeNote || 'إنشاء المسودة الأولية',
        savedByUid: draftInput.createdByUid,
        savedByName: actorName,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      return data;
    } else {
      const nextVersion = draftInput.version + 1;
      const verId = makeId('ver');
      const batch = writeBatch(db);
      batch.update(doc(db, 'firms', firmId, 'drafts', id), {
        caseId: draftInput.caseId ?? '',
        clientId: draftInput.clientId ?? '',
        docType: draftInput.docType,
        title: draftInput.title,
        content: draftInput.content,
        citations,
        version: nextVersion,
        changeId: draftInput.changeId ?? makeId('chg'),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'firms', firmId, 'drafts', id, 'versions', verId), {
        id: verId,
        version: nextVersion,
        content: draftInput.content,
        changeNote: changeNote || `حفظ الإصدار ${nextVersion}`,
        savedByUid: draftInput.createdByUid,
        savedByName: actorName,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      return {
        ...draftInput,
        id,
        status: 'draft',
        version: nextVersion,
        citations,
      } as LegalDraft;
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function approveLegalDraft(
  firmId: string,
  draftId: string,
  lawyerUid: string,
  lawyerEmail: string
): Promise<void> {
  const path = `firms/${firmId}/drafts/${draftId}`;
  try {
    await updateDoc(doc(db, 'firms', firmId, 'drafts', draftId), {
      status: 'approved',
      approvedByUid: lawyerUid,
      updatedAt: serverTimestamp(),
    });
    await logAudit(firmId, {
      action: 'DRAFT_APPROVED',
      resourceType: 'draft',
      resourceId: draftId,
      actorUid: lawyerUid,
      actorEmail: lawyerEmail,
      details: 'اعتماد المحرر القانوني من المحامي',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function reopenApprovedDraft(
  firmId: string,
  draftId: string,
  currentVersion: number,
  actorUid: string,
  actorEmail: string
): Promise<void> {
  const path = `firms/${firmId}/drafts/${draftId}`;
  try {
    await updateDoc(doc(db, 'firms', firmId, 'drafts', draftId), {
      status: 'draft',
      version: currentVersion + 1,
      changeId: makeId('chg'),
      updatedAt: serverTimestamp(),
    });
    await logAudit(firmId, {
      action: 'DRAFT_REOPENED',
      resourceType: 'draft',
      resourceId: draftId,
      actorUid,
      actorEmail,
      details: `إعادة فتح المحرر المعتمد للتعديل (الإصدار ${currentVersion + 1})`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function listDraftVersions(firmId: string, draftId: string): Promise<DraftVersion[]> {
  const path = `firms/${firmId}/drafts/${draftId}/versions`;
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('version', 'desc'), limit(20))
    );
    return snap.docs.map((d) => d.data() as DraftVersion);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

// --- Custom Verified Laws ---
function formatFirestoreDateIso(ts: unknown): string | undefined {
  if (!ts) return undefined;
  if (typeof ts === 'string') {
    const trimmed = ts.trim();
    return /^\d{4}-\d{2}-\d{2}/.test(trimmed) ? trimmed.slice(0, 10) : undefined;
  }
  if (typeof ts === 'object') {
    const rec = ts as { toDate?: () => Date; seconds?: number };
    if (typeof rec.toDate === 'function') {
      return rec.toDate().toISOString().slice(0, 10);
    }
    if (typeof rec.seconds === 'number') {
      return new Date(rec.seconds * 1000).toISOString().slice(0, 10);
    }
  }
  return undefined;
}

export async function listCustomLaws(firmId: string): Promise<YemeniLegislation[]> {
  const path = `firms/${firmId}/customLaws`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('createdAt', 'desc'), limit(40)));
    return snap.docs.map((d) => {
      const raw = d.data() as {
        id: string;
        title: string;
        lawNumber?: string;
        year: number;
        legislationType: YemeniLegislation['legislationType'];
        source: string;
        publishedDate?: string;
        effectiveDate?: string;
        verificationStatus: 'verified' | 'needs_review';
        articlesText: string;
        fileName?: string;
        fileMimeType?: string;
        fileBase64?: string;
        fileSize?: number;
        createdAt?: unknown;
        updatedAt?: unknown;
      };
      const resolvedLastUpdated =
        formatFirestoreDateIso(raw.updatedAt) ||
        (raw.publishedDate && raw.publishedDate.trim()) ||
        formatFirestoreDateIso(raw.createdAt) ||
        String(raw.year);
      return {
        id: raw.id,
        title: raw.title,
        lawNumber: raw.lawNumber || 'مخصص',
        year: raw.year,
        legislationType: raw.legislationType,
        source: raw.source,
        publishedDate: raw.publishedDate || String(raw.year),
        effectiveDate: raw.effectiveDate,
        verificationStatus: raw.verificationStatus,
        versionDate: raw.publishedDate || String(raw.year),
        lastUpdatedDate: resolvedLastUpdated,
        fileName: raw.fileName,
        fileMimeType: raw.fileMimeType,
        fileBase64: raw.fileBase64,
        fileSize: raw.fileSize,
        articles: raw.articlesText
          .split(/\n(?=مادة\s*\()/g)
          .map((chunk, i) => {
            const match = chunk.match(/مادة\s*\((\d+)\)\s*:?\s*([\s\S]*)/);
            return {
              articleNumber: match ? match[1] : String(i + 1),
              text: match ? match[2].trim() : chunk.trim(),
            };
          })
          .filter((a) => a.text.length > 0),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function addCustomLaw(
  firmId: string,
  law: {
    title: string;
    lawNumber?: string;
    year: number;
    legislationType: YemeniLegislation['legislationType'];
    source: string;
    publishedDate?: string;
    effectiveDate?: string;
    verificationStatus: 'verified' | 'needs_review';
    articlesText: string;
    createdByUid: string;
    fileName?: string;
    fileMimeType?: string;
    fileBase64?: string;
    fileSize?: number;
  }
): Promise<void> {
  const id = makeId('law');
  const path = `firms/${firmId}/customLaws/${id}`;
  try {
    await setDoc(doc(db, 'firms', firmId, 'customLaws', id), {
      id,
      ...law,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

// --- Agent Logs & Audit Logs ---
export async function logAgentExecution(
  firmId: string,
  entry: Omit<AgentLog, 'id' | 'createdAt'>
): Promise<void> {
  const id = makeId('ag');
  const path = `firms/${firmId}/agentLogs/${id}`;
  try {
    await setDoc(doc(db, 'firms', firmId, 'agentLogs', id), {
      id,
      ...entry,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function listAgentLogs(firmId: string): Promise<AgentLog[]> {
  const path = `firms/${firmId}/agentLogs`;
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('createdAt', 'desc'), limit(30))
    );
    return snap.docs.map((d) => d.data() as AgentLog);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function logAudit(
  firmId: string,
  entry: Omit<AuditLog, 'id' | 'createdAt'>
): Promise<void> {
  const id = makeId('aud');
  const path = `firms/${firmId}/auditLogs/${id}`;
  try {
    await setDoc(doc(db, 'firms', firmId, 'auditLogs', id), {
      id,
      ...entry,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function listAuditLogs(firmId: string): Promise<AuditLog[]> {
  const path = `firms/${firmId}/auditLogs`;
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('createdAt', 'desc'), limit(40))
    );
    return snap.docs.map((d) => d.data() as AuditLog);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function deleteFirmClient(firmId: string, clientId: string): Promise<void> {
  const path = `firms/${firmId}/clients/${clientId}`;
  try {
    await deleteDoc(doc(db, 'firms', firmId, 'clients', clientId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Legal Calendar, Appointments & Legal Diary ---
export async function listAppointments(firmId: string): Promise<LegalAppointment[]> {
  const path = `firms/${firmId}/appointments`;
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('date', 'asc'), limit(200))
    );
    return snap.docs.map((d) => d.data() as LegalAppointment);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveAppointment(
  firmId: string,
  appointment: Omit<LegalAppointment, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  actorEmail: string,
  options?: { actorUid?: string; actorName?: string; skipCaseTimeline?: boolean }
): Promise<LegalAppointment> {
  const isNew = !appointment.id;
  const id = appointment.id || makeId('apt');
  const path = `firms/${firmId}/appointments/${id}`;
  const typeLabel = APPOINTMENT_TYPE_LABELS_AR[appointment.appointmentType] || 'موعد قانوني';
  try {
    if (isNew) {
      const data: LegalAppointment = {
        id,
        title: appointment.title.trim(),
        appointmentType: appointment.appointmentType,
        date: appointment.date,
        ...(appointment.startTime ? { startTime: appointment.startTime } : {}),
        ...(appointment.endTime ? { endTime: appointment.endTime } : {}),
        ...(appointment.location ? { location: appointment.location.trim() } : {}),
        ...(appointment.notes ? { notes: appointment.notes.trim() } : {}),
        ...(appointment.legalBasis ? { legalBasis: appointment.legalBasis.trim() } : {}),
        ...(appointment.caseId ? { caseId: appointment.caseId } : {}),
        ...(appointment.caseNumber ? { caseNumber: appointment.caseNumber } : {}),
        ...(appointment.caseTitle ? { caseTitle: appointment.caseTitle } : {}),
        ...(appointment.clientId ? { clientId: appointment.clientId } : {}),
        ...(appointment.clientName ? { clientName: appointment.clientName } : {}),
        assignedToUid: appointment.assignedToUid,
        assignedToName: appointment.assignedToName,
        isPersonal: appointment.isPersonal,
        reminderMinutes: appointment.reminderMinutes,
        status: appointment.status,
        ...(appointment.googleCalendarEventId
          ? { googleCalendarEventId: appointment.googleCalendarEventId }
          : {}),
        createdByUid: appointment.createdByUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'firms', firmId, 'appointments', id), data);
      await logAudit(firmId, {
        action: 'APPOINTMENT_CREATED',
        resourceType: 'appointment',
        resourceId: id,
        actorUid: appointment.createdByUid,
        actorEmail,
        details: `جدولة موعد قانوني: ${data.title} (${data.date})`,
      });
      if (data.caseId && !options?.skipCaseTimeline) {
        try {
          await addTimelineEvent(firmId, data.caseId, {
            eventType: 'appointment_added',
            summary: `إضافة موعد (${typeLabel}): ${data.title} بتاريخ ${data.date}${
              data.startTime ? ` (${data.startTime})` : ''
            }`,
            actorUid: options?.actorUid || appointment.createdByUid,
            actorName: options?.actorName || appointment.assignedToName || actorEmail,
          });
        } catch {
          // Appointment already saved; timeline sync is best-effort for linked case
        }
      }
      return data;
    } else {
      await updateDoc(doc(db, 'firms', firmId, 'appointments', id), {
        title: appointment.title.trim(),
        appointmentType: appointment.appointmentType,
        date: appointment.date,
        startTime: appointment.startTime ?? '',
        endTime: appointment.endTime ?? '',
        location: appointment.location ? appointment.location.trim() : '',
        notes: appointment.notes ? appointment.notes.trim() : '',
        legalBasis: appointment.legalBasis ? appointment.legalBasis.trim() : '',
        caseId: appointment.caseId ?? '',
        caseNumber: appointment.caseNumber ?? '',
        caseTitle: appointment.caseTitle ?? '',
        clientId: appointment.clientId ?? '',
        clientName: appointment.clientName ?? '',
        assignedToUid: appointment.assignedToUid,
        assignedToName: appointment.assignedToName,
        isPersonal: appointment.isPersonal,
        reminderMinutes: appointment.reminderMinutes,
        status: appointment.status,
        googleCalendarEventId: appointment.googleCalendarEventId ?? '',
        updatedAt: serverTimestamp(),
      });
      if (appointment.caseId && !options?.skipCaseTimeline) {
        try {
          await addTimelineEvent(firmId, appointment.caseId, {
            eventType: 'appointment_updated',
            summary: `تحديث موعد (${typeLabel}): ${appointment.title.trim()} (${appointment.date})`,
            actorUid: options?.actorUid || appointment.createdByUid,
            actorName: options?.actorName || appointment.assignedToName || actorEmail,
          });
        } catch {
          // Best-effort linked case timeline note
        }
      }
      return { ...appointment, id } as LegalAppointment;
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function updateAppointmentStatus(
  firmId: string,
  appointmentId: string,
  status: LegalAppointment['status']
): Promise<void> {
  const path = `firms/${firmId}/appointments/${appointmentId}`;
  try {
    await updateDoc(doc(db, 'firms', firmId, 'appointments', appointmentId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function linkAppointmentGoogleEvent(
  firmId: string,
  appointmentId: string,
  googleCalendarEventId: string
): Promise<void> {
  const path = `firms/${firmId}/appointments/${appointmentId}`;
  try {
    await updateDoc(doc(db, 'firms', firmId, 'appointments', appointmentId), {
      googleCalendarEventId,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteAppointment(firmId: string, appointmentId: string): Promise<void> {
  const path = `firms/${firmId}/appointments/${appointmentId}`;
  try {
    await deleteDoc(doc(db, 'firms', firmId, 'appointments', appointmentId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export interface FirmCaseScheduleBundle {
  hearings: Array<CaseHearing & { caseNumber: string; caseTitle: string; clientName: string }>;
  tasks: Array<CaseTask & { caseNumber: string; caseTitle: string; clientName: string }>;
  timelineEvents: Array<
    TimelineEvent & {
      caseNumber: string;
      caseTitle: string;
      clientName: string;
      leadLawyerUid?: string;
      followUpByUid?: string;
    }
  >;
}

export async function loadFirmCaseSchedules(
  firmId: string,
  cases: LegalCase[]
): Promise<FirmCaseScheduleBundle> {
  const prioritized = [...cases].sort((a, b) => {
    const aInactive = a.status === 'closed' || a.status === 'archived' ? 1 : 0;
    const bInactive = b.status === 'closed' || b.status === 'archived' ? 1 : 0;
    return aInactive - bInactive;
  });
  const activeSlice = prioritized.slice(0, 100);
  const results = await Promise.all(
    activeSlice.map(async (c) => {
      const base = `firms/${firmId}/cases/${c.id}`;
      const [hSnap, tSnap, tlSnap] = await Promise.all([
        getDocs(query(collection(db, base, 'hearings'), orderBy('hearingDate', 'asc'), limit(30))),
        getDocs(query(collection(db, base, 'tasks'), orderBy('createdAt', 'desc'), limit(30))),
        getDocs(query(collection(db, base, 'timeline'), orderBy('createdAt', 'desc'), limit(15))),
      ]);
      return {
        caseMeta: c,
        hearings: hSnap.docs.map((d) => d.data() as CaseHearing),
        tasks: tSnap.docs.map((d) => d.data() as CaseTask),
        timelineEvents: tlSnap.docs.map((d) => d.data() as TimelineEvent),
      };
    })
  );

  const hearings: FirmCaseScheduleBundle['hearings'] = [];
  const tasks: FirmCaseScheduleBundle['tasks'] = [];
  const timelineEvents: FirmCaseScheduleBundle['timelineEvents'] = [];
  for (const row of results) {
    for (const h of row.hearings) {
      hearings.push({
        ...h,
        caseNumber: row.caseMeta.caseNumber,
        caseTitle: row.caseMeta.title,
        clientName: row.caseMeta.clientName,
      });
    }
    for (const t of row.tasks) {
      tasks.push({
        ...t,
        caseNumber: row.caseMeta.caseNumber,
        caseTitle: row.caseMeta.title,
        clientName: row.caseMeta.clientName,
      });
    }
    for (const tl of row.timelineEvents) {
      timelineEvents.push({
        ...tl,
        caseNumber: row.caseMeta.caseNumber,
        caseTitle: row.caseMeta.title,
        clientName: row.caseMeta.clientName,
        leadLawyerUid: row.caseMeta.leadLawyerUid,
        followUpByUid: row.caseMeta.followUpByUid,
      });
    }
  }
  return { hearings, tasks, timelineEvents };
}

// --- Custom AI Agent Trainings ---
export async function listAgentTrainings(firmId: string): Promise<AgentTrainingEntry[]> {
  const path = `firms/${firmId}/agentTrainings`;
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('updatedAt', 'desc'), limit(60))
    );
    return snap.docs.map((d) => d.data() as AgentTrainingEntry);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveAgentTraining(
  firmId: string,
  training: Omit<AgentTrainingEntry, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  actorEmail: string
): Promise<AgentTrainingEntry> {
  const isNew = !training.id;
  const id = training.id || makeId('trn');
  const path = `firms/${firmId}/agentTrainings/${id}`;
  const cleanTitle = training.title.trim().slice(0, 200);
  const cleanPrompt = training.promptInstruction.trim().slice(0, 8000);
  const cleanKnowledge = training.extractedKnowledge.trim().slice(0, 30000);

  try {
    if (isNew) {
      const data: AgentTrainingEntry = {
        id,
        targetAgentId: training.targetAgentId,
        title: cleanTitle,
        sourceType: training.sourceType,
        ...(training.fileName ? { fileName: training.fileName.slice(0, 250) } : {}),
        ...(training.mimeType ? { mimeType: training.mimeType.slice(0, 150) } : {}),
        promptInstruction: cleanPrompt,
        extractedKnowledge: cleanKnowledge,
        isActive: training.isActive,
        createdByUid: training.createdByUid,
        createdByName: training.createdByName.slice(0, 150),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'firms', firmId, 'agentTrainings', id), data);
      await logAudit(firmId, {
        action: 'AGENT_TRAINING_CREATED',
        resourceType: 'agentTraining',
        resourceId: id,
        actorUid: training.createdByUid,
        actorEmail,
        details: `إضافة مادة تدريب للوكيل (${training.targetAgentId}): ${cleanTitle}`,
      });
      return data;
    } else {
      await updateDoc(doc(db, 'firms', firmId, 'agentTrainings', id), {
        targetAgentId: training.targetAgentId,
        title: cleanTitle,
        promptInstruction: cleanPrompt,
        extractedKnowledge: cleanKnowledge,
        isActive: training.isActive,
        updatedAt: serverTimestamp(),
      });
      return {
        ...training,
        id,
        title: cleanTitle,
        promptInstruction: cleanPrompt,
        extractedKnowledge: cleanKnowledge,
      } as AgentTrainingEntry;
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function toggleAgentTrainingActive(
  firmId: string,
  trainingId: string,
  isActive: boolean
): Promise<void> {
  const path = `firms/${firmId}/agentTrainings/${trainingId}`;
  try {
    await updateDoc(doc(db, 'firms', firmId, 'agentTrainings', trainingId), {
      isActive,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteAgentTraining(firmId: string, trainingId: string): Promise<void> {
  const path = `firms/${firmId}/agentTrainings/${trainingId}`;
  try {
    await deleteDoc(doc(db, 'firms', firmId, 'agentTrainings', trainingId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Custom Legal Clauses & Snippets Library ---
export async function listCustomClauses(firmId: string): Promise<CustomClause[]> {
  const path = `firms/${firmId}/customClauses`;
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('updatedAt', 'desc'), limit(80))
    );
    return snap.docs.map((d) => d.data() as CustomClause);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveCustomClause(
  firmId: string,
  clause: Omit<CustomClause, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  actorEmail: string
): Promise<CustomClause> {
  const isNew = !clause.id;
  const id = clause.id || makeId('cls');
  const path = `firms/${firmId}/customClauses/${id}`;
  const cleanTitle = clause.title.trim().slice(0, 200);
  const cleanContent = clause.content.trim().slice(0, 15000);
  const cleanAuthor = clause.createdByName.trim().slice(0, 150) || 'محامي المكتب';

  try {
    if (isNew) {
      const data: CustomClause = {
        id,
        title: cleanTitle,
        category: clause.category,
        content: cleanContent,
        createdByUid: clause.createdByUid,
        createdByName: cleanAuthor,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'firms', firmId, 'customClauses', id), data);
      await logAudit(firmId, {
        action: 'CUSTOM_CLAUSE_CREATED',
        resourceType: 'customClause',
        resourceId: id,
        actorUid: clause.createdByUid,
        actorEmail,
        details: `إضافة صياغة مخصصة لمكتبة المكتب: ${cleanTitle}`,
      });
      return data;
    } else {
      await updateDoc(doc(db, 'firms', firmId, 'customClauses', id), {
        title: cleanTitle,
        category: clause.category,
        content: cleanContent,
        updatedAt: serverTimestamp(),
      });
      return {
        ...clause,
        id,
        title: cleanTitle,
        content: cleanContent,
        createdByName: cleanAuthor,
      } as CustomClause;
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteCustomClause(firmId: string, clauseId: string): Promise<void> {
  const path = `firms/${firmId}/customClauses/${clauseId}`;
  try {
    await deleteDoc(doc(db, 'firms', firmId, 'customClauses', clauseId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Trainee Supervision Workspace & Owner Communication ---
function toSortableMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  if (typeof ts === 'object' && ts !== null && 'seconds' in ts && typeof (ts as { seconds: number }).seconds === 'number') {
    return (ts as { seconds: number }).seconds * 1000;
  }
  return 0;
}

export async function listTraineeWorkItems(
  firmId: string,
  currentMember: FirmMember
): Promise<TraineeWorkItem[]> {
  const path = `firms/${firmId}/traineeTasks`;
  try {
    const isAdmin = currentMember.role === 'owner' || currentMember.role === 'partner';
    const q = isAdmin
      ? query(collection(db, path), orderBy('updatedAt', 'desc'), limit(120))
      : query(collection(db, path), where('traineeUid', '==', currentMember.uid), limit(80));
    const snap = await getDocs(q);
    const rows = snap.docs.map((d) => d.data() as TraineeWorkItem);
    rows.sort((a, b) => toSortableMillis(b.updatedAt) - toSortableMillis(a.updatedAt));
    return rows;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createTraineeWorkItem(
  firmId: string,
  input: {
    traineeUid: string;
    traineeName: string;
    title: string;
    instructions: string;
    caseId?: string;
    caseNumber?: string;
    caseTitle?: string;
    priority: TraineeWorkItem['priority'];
    dueDate?: string;
    createdByUid: string;
    createdByName: string;
  },
  actorEmail: string
): Promise<TraineeWorkItem> {
  const id = makeId('trtsk');
  const path = `firms/${firmId}/traineeTasks/${id}`;
  const cleanTitle = input.title.trim().slice(0, 250);
  const cleanInstructions = input.instructions.trim().slice(0, 4000);
  const cleanTraineeName = input.traineeName.trim().slice(0, 150) || 'المتدرب';

  try {
    const data: TraineeWorkItem = {
      id,
      traineeUid: input.traineeUid.trim().slice(0, 128),
      traineeName: cleanTraineeName,
      title: cleanTitle,
      instructions: cleanInstructions,
      ...(input.caseId ? { caseId: input.caseId.trim().slice(0, 128) } : {}),
      ...(input.caseNumber ? { caseNumber: input.caseNumber.trim().slice(0, 80) } : {}),
      ...(input.caseTitle ? { caseTitle: input.caseTitle.trim().slice(0, 250) } : {}),
      priority: input.priority,
      ...(input.dueDate ? { dueDate: input.dueDate.trim().slice(0, 40) } : {}),
      status: 'assigned',
      traineeReport: '',
      ownerFeedback: '',
      createdByUid: input.createdByUid,
      createdByName: input.createdByName.trim().slice(0, 150) || 'مالك المكتب',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'firms', firmId, 'traineeTasks', id), data);
    await logAudit(firmId, {
      action: 'TRAINEE_TASK_ASSIGNED',
      resourceType: 'traineeTask',
      resourceId: id,
      actorUid: input.createdByUid,
      actorEmail,
      details: `تكليف المتدرب (${cleanTraineeName}) بمهمة: ${cleanTitle}`,
    });
    return data;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function reviewTraineeWorkItem(
  firmId: string,
  taskId: string,
  updates: {
    status: TraineeWorkStatus;
    ownerFeedback: string;
  }
): Promise<void> {
  const path = `firms/${firmId}/traineeTasks/${taskId}`;
  try {
    await updateDoc(doc(db, 'firms', firmId, 'traineeTasks', taskId), {
      status: updates.status,
      ownerFeedback: updates.ownerFeedback.trim().slice(0, 4000),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateTraineeWorkProgress(
  firmId: string,
  taskId: string,
  updates: {
    status: 'in_progress' | 'submitted';
    traineeReport: string;
  }
): Promise<void> {
  const path = `firms/${firmId}/traineeTasks/${taskId}`;
  try {
    await updateDoc(doc(db, 'firms', firmId, 'traineeTasks', taskId), {
      status: updates.status,
      traineeReport: updates.traineeReport.trim().slice(0, 8000),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteTraineeWorkItem(firmId: string, taskId: string): Promise<void> {
  const path = `firms/${firmId}/traineeTasks/${taskId}`;
  try {
    await deleteDoc(doc(db, 'firms', firmId, 'traineeTasks', taskId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function listTraineeMessages(
  firmId: string,
  currentMember: FirmMember
): Promise<TraineeMessage[]> {
  const path = `firms/${firmId}/traineeMessages`;
  try {
    const isAdmin = currentMember.role === 'owner' || currentMember.role === 'partner';
    const q = isAdmin
      ? query(collection(db, path), orderBy('createdAt', 'desc'), limit(200))
      : query(collection(db, path), where('traineeUid', 'in', [currentMember.uid, 'all']), limit(150));
    const snap = await getDocs(q);
    const rows = snap.docs.map((d) => d.data() as TraineeMessage);
    rows.sort((a, b) => toSortableMillis(a.createdAt) - toSortableMillis(b.createdAt));
    return rows;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function sendTraineeMessage(
  firmId: string,
  input: {
    traineeUid: string;
    traineeName: string;
    senderUid: string;
    senderName: string;
    senderRole: FirmRole;
    body: string;
    priority: 'normal' | 'urgent';
    caseId?: string;
    caseNumber?: string;
    workItemId?: string;
  }
): Promise<TraineeMessage> {
  const id = makeId('trmsg');
  const path = `firms/${firmId}/traineeMessages/${id}`;
  const isAdmin = input.senderRole === 'owner' || input.senderRole === 'partner';

  try {
    const data: TraineeMessage = {
      id,
      traineeUid: input.traineeUid.trim().slice(0, 128),
      traineeName: input.traineeName.trim().slice(0, 150) || 'المتدرب',
      senderUid: input.senderUid,
      senderName: input.senderName.trim().slice(0, 150) || 'عضو المكتب',
      senderRole: input.senderRole,
      body: input.body.trim().slice(0, 4000),
      priority: input.priority,
      ...(input.caseId ? { caseId: input.caseId.trim().slice(0, 128) } : {}),
      ...(input.caseNumber ? { caseNumber: input.caseNumber.trim().slice(0, 80) } : {}),
      ...(input.workItemId ? { workItemId: input.workItemId.trim().slice(0, 128) } : {}),
      readByOwner: isAdmin,
      readByTrainee: !isAdmin,
      createdAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'firms', firmId, 'traineeMessages', id), data);
    return data;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function markTraineeMessagesRead(
  firmId: string,
  messages: TraineeMessage[],
  readerIsAdmin: boolean
): Promise<void> {
  const field = readerIsAdmin ? 'readByOwner' : 'readByTrainee';
  const unread = messages.filter((m) => (readerIsAdmin ? !m.readByOwner : !m.readByTrainee));
  if (unread.length === 0) return;

  await Promise.all(
    unread.slice(0, 30).map(async (m) => {
      const path = `firms/${firmId}/traineeMessages/${m.id}`;
      try {
        await updateDoc(doc(db, 'firms', firmId, 'traineeMessages', m.id), {
          [field]: true,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    })
  );
}

// --- Firm Work Rules & Internal Directives ---
export async function listFirmWorkRules(firmId: string): Promise<FirmWorkRule[]> {
  const path = `firms/${firmId}/workRules`;
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('updatedAt', 'desc'), limit(100))
    );
    const rows = snap.docs.map((d) => d.data() as FirmWorkRule);
    rows.sort((a, b) => {
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
      return toSortableMillis(b.updatedAt) - toSortableMillis(a.updatedAt);
    });
    return rows;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveFirmWorkRule(
  firmId: string,
  ruleInput: Omit<FirmWorkRule, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  actorEmail: string
): Promise<FirmWorkRule> {
  const isNew = !ruleInput.id;
  const id = ruleInput.id || makeId('rule');
  const path = `firms/${firmId}/workRules/${id}`;
  const cleanTitle = ruleInput.title.trim().slice(0, 200);
  const cleanContent = ruleInput.content.trim().slice(0, 8000);
  const cleanEffectiveDate = (ruleInput.effectiveDate ?? '').trim().slice(0, 40);
  const cleanAuthor = ruleInput.createdByName.trim().slice(0, 150) || 'مالك المكتب';

  try {
    if (isNew) {
      const data: FirmWorkRule = {
        id,
        title: cleanTitle,
        category: ruleInput.category,
        audience: ruleInput.audience,
        enforcement: ruleInput.enforcement,
        content: cleanContent,
        ...(cleanEffectiveDate ? { effectiveDate: cleanEffectiveDate } : {}),
        isPinned: Boolean(ruleInput.isPinned),
        isActive: Boolean(ruleInput.isActive),
        createdByUid: ruleInput.createdByUid,
        createdByName: cleanAuthor,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'firms', firmId, 'workRules', id), data);
      await logAudit(firmId, {
        action: 'FIRM_WORK_RULE_CREATED',
        resourceType: 'workRule',
        resourceId: id,
        actorUid: ruleInput.createdByUid,
        actorEmail,
        details: `إضافة قاعدة/تعليمات عمل بالمكتب: ${cleanTitle}`,
      });
      return data;
    } else {
      await updateDoc(doc(db, 'firms', firmId, 'workRules', id), {
        title: cleanTitle,
        category: ruleInput.category,
        audience: ruleInput.audience,
        enforcement: ruleInput.enforcement,
        content: cleanContent,
        effectiveDate: cleanEffectiveDate,
        isPinned: Boolean(ruleInput.isPinned),
        isActive: Boolean(ruleInput.isActive),
        updatedAt: serverTimestamp(),
      });
      await logAudit(firmId, {
        action: 'FIRM_WORK_RULE_UPDATED',
        resourceType: 'workRule',
        resourceId: id,
        actorUid: ruleInput.createdByUid,
        actorEmail,
        details: `تحديث قاعدة/تعليمات عمل بالمكتب: ${cleanTitle}`,
      });
      return {
        ...ruleInput,
        id,
        title: cleanTitle,
        content: cleanContent,
        effectiveDate: cleanEffectiveDate || undefined,
        createdByName: cleanAuthor,
      } as FirmWorkRule;
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function toggleFirmWorkRuleFlag(
  firmId: string,
  ruleId: string,
  updates: { isActive?: boolean; isPinned?: boolean }
): Promise<void> {
  const path = `firms/${firmId}/workRules/${ruleId}`;
  try {
    const payload: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (typeof updates.isActive === 'boolean') payload.isActive = updates.isActive;
    if (typeof updates.isPinned === 'boolean') payload.isPinned = updates.isPinned;
    await updateDoc(doc(db, 'firms', firmId, 'workRules', ruleId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteFirmWorkRule(firmId: string, ruleId: string): Promise<void> {
  const path = `firms/${firmId}/workRules/${ruleId}`;
  try {
    await deleteDoc(doc(db, 'firms', firmId, 'workRules', ruleId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Structured Firm Work & Hearing Schedules ---
export async function listFirmWorkSchedules(firmId: string): Promise<FirmWorkScheduleItem[]> {
  const path = `firms/${firmId}/workSchedules`;
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('scheduledDate', 'asc'), limit(200))
    );
    const rows = snap.docs.map((d) => d.data() as FirmWorkScheduleItem);
    rows.sort((a, b) => {
      const dateCmp = String(a.scheduledDate || '').localeCompare(String(b.scheduledDate || ''));
      if (dateCmp !== 0) return dateCmp;
      return String(a.scheduledTime || '').localeCompare(String(b.scheduledTime || ''));
    });
    return rows;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveFirmWorkScheduleItem(
  firmId: string,
  itemInput: Omit<FirmWorkScheduleItem, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  actorEmail: string
): Promise<FirmWorkScheduleItem> {
  const isNew = !itemInput.id;
  const id = itemInput.id || makeId('sch');
  const path = `firms/${firmId}/workSchedules/${id}`;

  const cleanTitle = itemInput.title.trim().slice(0, 250);
  const cleanDate = itemInput.scheduledDate.trim().slice(0, 40);
  const cleanTime = (itemInput.scheduledTime ?? '').trim().slice(0, 20);
  const cleanCourt = itemInput.court.trim().slice(0, 200);
  const cleanCircuit = (itemInput.circuit ?? '').trim().slice(0, 150);
  const cleanLawyerUid = (itemInput.assignedLawyerUid ?? '').trim().slice(0, 128);
  const cleanLawyerName = itemInput.assignedLawyerName.trim().slice(0, 150) || 'محامي المكتب';
  const cleanAction = itemInput.requiredAction.trim().slice(0, 2000);
  const cleanCaseId = (itemInput.caseId ?? '').trim().slice(0, 128);
  const cleanCaseNumber = (itemInput.caseNumber ?? '').trim().slice(0, 80);
  const cleanCaseTitle = (itemInput.caseTitle ?? '').trim().slice(0, 250);
  const cleanSentNote = (itemInput.sentToTraineesNote ?? '').trim().slice(0, 150);
  const cleanAuthor = itemInput.createdByName.trim().slice(0, 150) || 'مالك المكتب';

  try {
    if (isNew) {
      const data: FirmWorkScheduleItem = {
        id,
        itemType: itemInput.itemType,
        title: cleanTitle,
        scheduledDate: cleanDate,
        ...(cleanTime ? { scheduledTime: cleanTime } : {}),
        court: cleanCourt,
        ...(cleanCircuit ? { circuit: cleanCircuit } : {}),
        ...(cleanLawyerUid ? { assignedLawyerUid: cleanLawyerUid } : {}),
        assignedLawyerName: cleanLawyerName,
        requiredAction: cleanAction,
        ...(cleanCaseId ? { caseId: cleanCaseId } : {}),
        ...(cleanCaseNumber ? { caseNumber: cleanCaseNumber } : {}),
        ...(cleanCaseTitle ? { caseTitle: cleanCaseTitle } : {}),
        status: itemInput.status,
        ...(cleanSentNote ? { sentToTraineesNote: cleanSentNote } : {}),
        createdByUid: itemInput.createdByUid,
        createdByName: cleanAuthor,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'firms', firmId, 'workSchedules', id), data);
      await logAudit(firmId, {
        action: 'WORK_SCHEDULE_CREATED',
        resourceType: 'workSchedule',
        resourceId: id,
        actorUid: itemInput.createdByUid,
        actorEmail,
        details: `إضافة ${cleanTitle} (${cleanDate}) · ${cleanCourt} · المتابع: ${cleanLawyerName}`,
      });
      return data;
    } else {
      await updateDoc(doc(db, 'firms', firmId, 'workSchedules', id), {
        itemType: itemInput.itemType,
        title: cleanTitle,
        scheduledDate: cleanDate,
        scheduledTime: cleanTime,
        court: cleanCourt,
        circuit: cleanCircuit,
        assignedLawyerUid: cleanLawyerUid,
        assignedLawyerName: cleanLawyerName,
        requiredAction: cleanAction,
        caseId: cleanCaseId,
        caseNumber: cleanCaseNumber,
        caseTitle: cleanCaseTitle,
        status: itemInput.status,
        sentToTraineesNote: cleanSentNote,
        updatedAt: serverTimestamp(),
      });
      return {
        ...itemInput,
        id,
        title: cleanTitle,
        scheduledDate: cleanDate,
        scheduledTime: cleanTime || undefined,
        court: cleanCourt,
        circuit: cleanCircuit || undefined,
        assignedLawyerUid: cleanLawyerUid || undefined,
        assignedLawyerName: cleanLawyerName,
        requiredAction: cleanAction,
        caseId: cleanCaseId || undefined,
        caseNumber: cleanCaseNumber || undefined,
        caseTitle: cleanCaseTitle || undefined,
        sentToTraineesNote: cleanSentNote || undefined,
        createdByName: cleanAuthor,
      } as FirmWorkScheduleItem;
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function updateFirmWorkScheduleStatus(
  firmId: string,
  scheduleId: string,
  status: WorkScheduleStatus
): Promise<void> {
  const path = `firms/${firmId}/workSchedules/${scheduleId}`;
  try {
    await updateDoc(doc(db, 'firms', firmId, 'workSchedules', scheduleId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function markFirmWorkSchedulesSentToTrainees(
  firmId: string,
  scheduleIds: string[],
  note: string
): Promise<void> {
  const cleanNote = note.trim().slice(0, 150);
  await Promise.all(
    scheduleIds.slice(0, 40).map(async (scheduleId) => {
      const path = `firms/${firmId}/workSchedules/${scheduleId}`;
      try {
        await updateDoc(doc(db, 'firms', firmId, 'workSchedules', scheduleId), {
          sentToTraineesNote: cleanNote,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    })
  );
}

export async function deleteFirmWorkScheduleItem(firmId: string, scheduleId: string): Promise<void> {
  const path = `firms/${firmId}/workSchedules/${scheduleId}`;
  try {
    await deleteDoc(doc(db, 'firms', firmId, 'workSchedules', scheduleId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Firm Legal Consultations ---
export async function listConsultations(firmId: string): Promise<LegalConsultation[]> {
  const path = `firms/${firmId}/consultations`;
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('updatedAt', 'desc'), limit(80))
    );
    return snap.docs.map((d) => d.data() as LegalConsultation);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveConsultation(
  firmId: string,
  item: Omit<LegalConsultation, 'id' | 'createdDate' | 'createdAt' | 'updatedAt'> & {
    id?: string;
    createdDate?: string;
  },
  actorEmail: string
): Promise<LegalConsultation> {
  const isNew = !item.id;
  const id = item.id || makeId('cons');
  const path = `firms/${firmId}/consultations/${id}`;

  const cleanTitle = item.title.trim().slice(0, 250);
  const cleanQuestion = item.question.trim().slice(0, 6000);
  const cleanAnswer = item.expertAnswer.trim().slice(0, 20000);
  const cleanBasis = item.yemeniLawBasis.trim().slice(0, 2000);
  const cleanAuthorName = item.authorName.trim().slice(0, 150) || 'محامي المكتب';
  const cleanTags = item.tags
    .map((t) => t.trim().slice(0, 50))
    .filter(Boolean)
    .slice(0, 12);
  const cleanDate = (item.createdDate || new Date().toISOString().slice(0, 10)).slice(0, 40);

  try {
    if (isNew) {
      const payload: LegalConsultation = {
        id,
        category: item.category,
        title: cleanTitle,
        question: cleanQuestion,
        expertAnswer: cleanAnswer,
        yemeniLawBasis: cleanBasis,
        authorUid: item.authorUid,
        authorName: cleanAuthorName,
        ...(item.clientId ? { clientId: item.clientId.slice(0, 128) } : {}),
        ...(item.clientName ? { clientName: item.clientName.trim().slice(0, 200) } : {}),
        ...(item.caseId ? { caseId: item.caseId.slice(0, 128) } : {}),
        ...(item.caseNumber ? { caseNumber: item.caseNumber.trim().slice(0, 80) } : {}),
        tags: cleanTags,
        status: item.status,
        createdDate: cleanDate,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'firms', firmId, 'consultations', id), payload);
      await logAudit(firmId, {
        action: 'CONSULTATION_CREATED',
        resourceType: 'consultation',
        resourceId: id,
        actorUid: item.authorUid,
        actorEmail,
        details: `حفظ استشارة قانونية: ${cleanTitle}`,
      });
      return payload;
    } else {
      await updateDoc(doc(db, 'firms', firmId, 'consultations', id), {
        category: item.category,
        title: cleanTitle,
        question: cleanQuestion,
        expertAnswer: cleanAnswer,
        yemeniLawBasis: cleanBasis,
        clientId: (item.clientId || '').slice(0, 128),
        clientName: (item.clientName || '').trim().slice(0, 200),
        caseId: (item.caseId || '').slice(0, 128),
        caseNumber: (item.caseNumber || '').trim().slice(0, 80),
        tags: cleanTags,
        status: item.status,
        updatedAt: serverTimestamp(),
      });
      return {
        ...item,
        id,
        title: cleanTitle,
        question: cleanQuestion,
        expertAnswer: cleanAnswer,
        yemeniLawBasis: cleanBasis,
        authorName: cleanAuthorName,
        tags: cleanTags,
        createdDate: cleanDate,
      };
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteConsultation(firmId: string, consultationId: string): Promise<void> {
  const path = `firms/${firmId}/consultations/${consultationId}`;
  try {
    await deleteDoc(doc(db, 'firms', firmId, 'consultations', consultationId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Client Billing, Fee Agreements & Receipts ---
export async function listFeeAgreements(firmId: string): Promise<FeeAgreement[]> {
  const path = `firms/${firmId}/feeAgreements`;
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('updatedAt', 'desc'), limit(120))
    );
    return snap.docs.map((d) => d.data() as FeeAgreement);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveFeeAgreement(
  firmId: string,
  input: Omit<FeeAgreement, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  actorEmail: string
): Promise<FeeAgreement> {
  const isNew = !input.id;
  const id = input.id || makeId('fee');
  const path = `firms/${firmId}/feeAgreements/${id}`;

  const cleanNumber = input.agreementNumber.trim().slice(0, 60) || `FEE-${Date.now().toString().slice(-5)}`;
  const cleanClientName = input.clientName.trim().slice(0, 200) || 'موكل المكتب';
  const cleanTitle = input.title.trim().slice(0, 250);
  const cleanCaseId = (input.caseId ?? '').trim().slice(0, 128);
  const cleanCaseNumber = (input.caseNumber ?? '').trim().slice(0, 80);
  const cleanDueDate = (input.dueDate ?? '').trim().slice(0, 40);
  const cleanNotes = (input.notes ?? '').trim().slice(0, 4000);
  const cleanAuthorName = input.createdByName.trim().slice(0, 150) || 'عضو المكتب';
  const safeTotal = Math.max(0, Math.min(10_000_000_000, Number(input.totalAmount) || 0));

  try {
    if (isNew) {
      const payload: FeeAgreement = {
        id,
        agreementNumber: cleanNumber,
        clientId: input.clientId.slice(0, 128),
        clientName: cleanClientName,
        ...(cleanCaseId ? { caseId: cleanCaseId } : {}),
        ...(cleanCaseNumber ? { caseNumber: cleanCaseNumber } : {}),
        title: cleanTitle,
        agreementType: input.agreementType,
        totalAmount: safeTotal,
        currency: input.currency,
        status: input.status,
        signedDate: input.signedDate.slice(0, 40),
        ...(cleanDueDate ? { dueDate: cleanDueDate } : {}),
        ...(cleanNotes ? { notes: cleanNotes } : {}),
        createdByUid: input.createdByUid,
        createdByName: cleanAuthorName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'firms', firmId, 'feeAgreements', id), payload);
      await logAudit(firmId, {
        action: 'FEE_AGREEMENT_CREATED',
        resourceType: 'feeAgreement',
        resourceId: id,
        actorUid: input.createdByUid,
        actorEmail,
        details: `إنشاء اتفاقية أتعاب (${cleanNumber}) للموكل ${cleanClientName}`,
      });
      return payload;
    } else {
      await updateDoc(doc(db, 'firms', firmId, 'feeAgreements', id), {
        agreementNumber: cleanNumber,
        clientId: input.clientId.slice(0, 128),
        clientName: cleanClientName,
        caseId: cleanCaseId,
        caseNumber: cleanCaseNumber,
        title: cleanTitle,
        agreementType: input.agreementType,
        totalAmount: safeTotal,
        currency: input.currency,
        status: input.status,
        signedDate: input.signedDate.slice(0, 40),
        dueDate: cleanDueDate,
        notes: cleanNotes,
        updatedAt: serverTimestamp(),
      });
      return {
        ...input,
        id,
        agreementNumber: cleanNumber,
        clientName: cleanClientName,
        title: cleanTitle,
        totalAmount: safeTotal,
        caseId: cleanCaseId || undefined,
        caseNumber: cleanCaseNumber || undefined,
        dueDate: cleanDueDate || undefined,
        notes: cleanNotes || undefined,
        createdByName: cleanAuthorName,
      };
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteFeeAgreement(firmId: string, agreementId: string): Promise<void> {
  const path = `firms/${firmId}/feeAgreements/${agreementId}`;
  try {
    await deleteDoc(doc(db, 'firms', firmId, 'feeAgreements', agreementId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function listFeePayments(firmId: string): Promise<FeePayment[]> {
  const path = `firms/${firmId}/feePayments`;
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('createdAt', 'desc'), limit(200))
    );
    return snap.docs.map((d) => d.data() as FeePayment);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function recordFeePayment(
  firmId: string,
  input: Omit<FeePayment, 'id' | 'createdAt'> & { nextAgreementStatus?: FeeAgreement['status'] },
  actorEmail: string
): Promise<FeePayment> {
  const id = makeId('rcpt');
  const path = `firms/${firmId}/feePayments/${id}`;

  const cleanReceiptNumber = input.receiptNumber.trim().slice(0, 60) || `RC-${Date.now().toString().slice(-6)}`;
  const cleanAgreementTitle = (input.agreementTitle ?? '').trim().slice(0, 250);
  const cleanClientName = input.clientName.trim().slice(0, 200) || 'موكل المكتب';
  const cleanCaseId = (input.caseId ?? '').trim().slice(0, 128);
  const cleanCaseNumber = (input.caseNumber ?? '').trim().slice(0, 80);
  const cleanReceivedBy = input.receivedByName.trim().slice(0, 150) || 'محصل المكتب';
  const cleanNotes = (input.notes ?? '').trim().slice(0, 2000);
  const safeAmount = Math.max(0.01, Math.min(10_000_000_000, Number(input.amount) || 0));

  const payload: FeePayment = {
    id,
    receiptNumber: cleanReceiptNumber,
    agreementId: input.agreementId.slice(0, 128),
    ...(cleanAgreementTitle ? { agreementTitle: cleanAgreementTitle } : {}),
    clientId: input.clientId.slice(0, 128),
    clientName: cleanClientName,
    ...(cleanCaseId ? { caseId: cleanCaseId } : {}),
    ...(cleanCaseNumber ? { caseNumber: cleanCaseNumber } : {}),
    amount: safeAmount,
    currency: input.currency,
    paymentMethod: input.paymentMethod,
    paymentDate: input.paymentDate.slice(0, 40),
    receivedByName: cleanReceivedBy,
    ...(cleanNotes ? { notes: cleanNotes } : {}),
    createdByUid: input.createdByUid,
    createdAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'firms', firmId, 'feePayments', id), payload);
    if (input.nextAgreementStatus) {
      batch.update(doc(db, 'firms', firmId, 'feeAgreements', input.agreementId), {
        status: input.nextAgreementStatus,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();

    await logAudit(firmId, {
      action: 'FEE_PAYMENT_RECORDED',
      resourceType: 'feePayment',
      resourceId: id,
      actorUid: input.createdByUid,
      actorEmail,
      details: `سند قبض (${cleanReceiptNumber}) بمبلغ ${safeAmount} ${input.currency} من ${cleanClientName}`,
    });
    return payload;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteFeePayment(firmId: string, paymentId: string): Promise<void> {
  const path = `firms/${firmId}/feePayments/${paymentId}`;
  try {
    await deleteDoc(doc(db, 'firms', firmId, 'feePayments', paymentId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Powers of Attorney Registry ---
export async function listPowersOfAttorney(firmId: string): Promise<PowerOfAttorney[]> {
  const path = `firms/${firmId}/powersOfAttorney`;
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('updatedAt', 'desc'), limit(120))
    );
    return snap.docs.map((d) => d.data() as PowerOfAttorney);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function savePowerOfAttorney(
  firmId: string,
  input: Omit<PowerOfAttorney, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  actorEmail: string
): Promise<PowerOfAttorney> {
  const isNew = !input.id;
  const id = input.id || makeId('poa');
  const path = `firms/${firmId}/powersOfAttorney/${id}`;

  const cleanNumber = input.poaNumber.trim().slice(0, 80);
  const cleanClientName = input.clientName.trim().slice(0, 200) || 'موكل المكتب';
  const cleanAttorneys = input.attorneyNames.trim().slice(0, 400);
  const cleanAuthority = input.issuingAuthority.trim().slice(0, 250);
  const cleanIssueDate = input.issueDate.trim().slice(0, 40);
  const cleanExpiryDate = (input.expiryDate ?? '').trim().slice(0, 40);
  const cleanAuthorities = input.authorities.slice(0, 12);
  const cleanCaseId = (input.caseId ?? '').trim().slice(0, 128);
  const cleanCaseNumber = (input.caseNumber ?? '').trim().slice(0, 80);
  const cleanNotes = (input.notes ?? '').trim().slice(0, 4000);
  const cleanCreatedByName = input.createdByName.trim().slice(0, 150) || 'محامي المكتب';

  try {
    if (isNew) {
      const payload: PowerOfAttorney = {
        id,
        poaNumber: cleanNumber,
        poaType: input.poaType,
        clientId: input.clientId.slice(0, 128),
        clientName: cleanClientName,
        attorneyNames: cleanAttorneys,
        issuingAuthority: cleanAuthority,
        issueDate: cleanIssueDate,
        ...(cleanExpiryDate ? { expiryDate: cleanExpiryDate } : {}),
        status: input.status,
        authorities: cleanAuthorities,
        ...(cleanCaseId ? { caseId: cleanCaseId } : {}),
        ...(cleanCaseNumber ? { caseNumber: cleanCaseNumber } : {}),
        ...(cleanNotes ? { notes: cleanNotes } : {}),
        createdByUid: input.createdByUid,
        createdByName: cleanCreatedByName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'firms', firmId, 'powersOfAttorney', id), payload);
      await logAudit(firmId, {
        action: 'POA_CREATED',
        resourceType: 'powerOfAttorney',
        resourceId: id,
        actorUid: input.createdByUid,
        actorEmail,
        details: `قيد وكالة شرعية رقم ${cleanNumber} للموكل ${cleanClientName}`,
      });
      return payload;
    } else {
      await updateDoc(doc(db, 'firms', firmId, 'powersOfAttorney', id), {
        poaNumber: cleanNumber,
        poaType: input.poaType,
        clientId: input.clientId.slice(0, 128),
        clientName: cleanClientName,
        attorneyNames: cleanAttorneys,
        issuingAuthority: cleanAuthority,
        issueDate: cleanIssueDate,
        expiryDate: cleanExpiryDate,
        status: input.status,
        authorities: cleanAuthorities,
        caseId: cleanCaseId,
        caseNumber: cleanCaseNumber,
        notes: cleanNotes,
        updatedAt: serverTimestamp(),
      });
      return {
        ...input,
        id,
        poaNumber: cleanNumber,
        clientName: cleanClientName,
        attorneyNames: cleanAttorneys,
        issuingAuthority: cleanAuthority,
        issueDate: cleanIssueDate,
        expiryDate: cleanExpiryDate || undefined,
        authorities: cleanAuthorities,
        caseId: cleanCaseId || undefined,
        caseNumber: cleanCaseNumber || undefined,
        notes: cleanNotes || undefined,
        createdByName: cleanCreatedByName,
      };
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deletePowerOfAttorney(firmId: string, poaId: string): Promise<void> {
  const path = `firms/${firmId}/powersOfAttorney/${poaId}`;
  try {
    await deleteDoc(doc(db, 'firms', firmId, 'powersOfAttorney', poaId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Shareable Encrypted Client Portal Links ---
export async function listClientPortalLinks(firmId: string): Promise<ClientPortalLink[]> {
  const path = `firms/${firmId}/clientPortalLinks`;
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('updatedAt', 'desc'), limit(80))
    );
    return snap.docs.map((d) => d.data() as ClientPortalLink);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveClientPortalLink(params: {
  firmId: string;
  firmName: string;
  link: Omit<ClientPortalLink, 'createdAt' | 'updatedAt'>;
  encrypted: {
    encryptedPayload: string;
    saltHex: string;
    ivHex: string;
  };
  isNew: boolean;
  actorEmail: string;
}): Promise<ClientPortalLink> {
  const { firmId, firmName, link, encrypted, isNew, actorEmail } = params;
  const linkId = link.id;
  const path = `firms/${firmId}/clientPortalLinks/${linkId}`;

  const cleanLabel = link.label.trim().slice(0, 200);
  const cleanPin = link.pinCode.trim().slice(0, 16);
  const cleanClientName = link.clientName.trim().slice(0, 200);
  const cleanAuthor = link.createdByName.trim().slice(0, 150) || 'محامي المكتب';
  const cleanFirmName = firmName.trim().slice(0, 200) || 'مكتب المحاماة';

  try {
    const batch = writeBatch(db);
    const firmLinkRef = doc(db, 'firms', firmId, 'clientPortalLinks', linkId);
    const publicRef = doc(db, 'clientPortalLinks', linkId);

    if (isNew) {
      const firmRecord: ClientPortalLink = {
        ...link,
        label: cleanLabel,
        pinCode: cleanPin,
        clientName: cleanClientName,
        createdByName: cleanAuthor,
        allowClientUploads: link.allowClientUploads ?? true,
        allowClientMessages: link.allowClientMessages ?? true,
        lastSyncedAt: link.lastSyncedAt ?? new Date().toISOString(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      const publicRecord: PublicClientPortalRecord = {
        id: linkId,
        firmId,
        firmName: cleanFirmName,
        expiresAt: link.expiresAt,
        isActive: link.isActive,
        encryptedPayload: encrypted.encryptedPayload,
        saltHex: encrypted.saltHex,
        ivHex: encrypted.ivHex,
        createdByUid: link.createdByUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      batch.set(firmLinkRef, firmRecord);
      batch.set(publicRef, publicRecord);
      await batch.commit();

      await logAudit(firmId, {
        action: 'CLIENT_PORTAL_LINK_CREATED',
        resourceType: 'clientPortalLink',
        resourceId: linkId,
        actorUid: link.createdByUid,
        actorEmail,
        details: `إنشاء رابط متابعة تفاعلي مؤمن للموكل ${cleanClientName} (${cleanLabel})`,
      });
      return firmRecord;
    } else {
      const syncIso = link.lastSyncedAt ?? new Date().toISOString();
      const firmUpdates: Record<string, unknown> = {
        label: cleanLabel,
        pinCode: cleanPin,
        includeFees: link.includeFees,
        includePoa: link.includePoa,
        allowClientUploads: link.allowClientUploads ?? true,
        allowClientMessages: link.allowClientMessages ?? true,
        expiresAt: link.expiresAt,
        isActive: link.isActive,
        lastSyncedAt: syncIso,
        updatedAt: serverTimestamp(),
      };
      batch.update(firmLinkRef, firmUpdates);
      batch.update(publicRef, {
        firmName: cleanFirmName,
        expiresAt: link.expiresAt,
        isActive: link.isActive,
        encryptedPayload: encrypted.encryptedPayload,
        saltHex: encrypted.saltHex,
        ivHex: encrypted.ivHex,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      return {
        ...link,
        label: cleanLabel,
        pinCode: cleanPin,
        clientName: cleanClientName,
        createdByName: cleanAuthor,
        allowClientUploads: link.allowClientUploads ?? true,
        allowClientMessages: link.allowClientMessages ?? true,
        lastSyncedAt: syncIso,
      };
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function revokeClientPortalLink(
  firmId: string,
  linkId: string,
  actorUid: string,
  actorEmail: string
): Promise<void> {
  const path = `firms/${firmId}/clientPortalLinks/${linkId}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'firms', firmId, 'clientPortalLinks', linkId), {
      isActive: false,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'clientPortalLinks', linkId), {
      isActive: false,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    await logAudit(firmId, {
      action: 'CLIENT_PORTAL_LINK_REVOKED',
      resourceType: 'clientPortalLink',
      resourceId: linkId,
      actorUid,
      actorEmail,
      details: 'إلغاء صلاحية رابط متابعة الموكل',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function fetchPublicClientPortalRecord(
  tokenId: string
): Promise<PublicClientPortalRecord | null> {
  const cleanId = tokenId.trim();
  if (!cleanId || cleanId.length < 20) return null;
  const path = `clientPortalLinks/${cleanId}`;
  try {
    const snap = await getDoc(doc(db, 'clientPortalLinks', cleanId));
    if (!snap.exists()) return null;
    return snap.data() as PublicClientPortalRecord;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

// --- Two-Way Client Portal Requests & Notices (Owner/Partner Approval Gate) ---
export async function listClientPortalRequests(firmId: string): Promise<ClientPortalRequest[]> {
  const path = `firms/${firmId}/clientPortalRequests`;
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('updatedAt', 'desc'), limit(100))
    );
    return snap.docs.map((d) => d.data() as ClientPortalRequest);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveClientPortalRequest(params: {
  firmId: string;
  requestId?: string;
  linkId: string;
  clientId: string;
  clientName: string;
  caseId?: string;
  caseNumber?: string;
  requestType: ClientPortalRequestType;
  title: string;
  description: string;
  priority: ClientPortalRequestPriority;
  dueDate?: string;
  requiresAcknowledgement: boolean;
  publishNow: boolean;
  isFirmAdmin: boolean;
  actorUid: string;
  actorName: string;
  actorEmail: string;
}): Promise<ClientPortalRequest> {
  const {
    firmId,
    linkId,
    clientId,
    clientName,
    caseId,
    caseNumber,
    requestType,
    title,
    description,
    priority,
    dueDate,
    requiresAcknowledgement,
    publishNow,
    isFirmAdmin,
    actorUid,
    actorName,
    actorEmail,
  } = params;

  const isNew = !params.requestId;
  const id = params.requestId || makeId('cpreq');
  const path = `firms/${firmId}/clientPortalRequests/${id}`;

  const cleanTitle = title.trim().slice(0, 220);
  const cleanDescription = description.trim().slice(0, 4000);
  const cleanClientName = clientName.trim().slice(0, 200);
  const cleanAuthor = actorName.trim().slice(0, 150) || 'فريق المكتب';
  const targetStatus: ClientPortalRequestStatus =
    isFirmAdmin && publishNow ? 'published' : 'pending_admin_approval';

  try {
    if (isNew) {
      const record: ClientPortalRequest = {
        id,
        linkId,
        clientId,
        clientName: cleanClientName,
        ...(caseId ? { caseId: caseId.trim().slice(0, 128) } : {}),
        ...(caseNumber ? { caseNumber: caseNumber.trim().slice(0, 80) } : {}),
        requestType,
        title: cleanTitle,
        description: cleanDescription,
        priority,
        ...(dueDate ? { dueDate: dueDate.trim().slice(0, 40) } : {}),
        requiresAcknowledgement,
        status: targetStatus,
        createdByUid: actorUid,
        createdByName: cleanAuthor,
        ...(targetStatus === 'published'
          ? { approvedByUid: actorUid, approvedByName: cleanAuthor }
          : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'firms', firmId, 'clientPortalRequests', id), record);
      await logAudit(firmId, {
        action:
          targetStatus === 'published'
            ? 'CLIENT_PORTAL_REQUEST_PUBLISHED'
            : 'CLIENT_PORTAL_REQUEST_SUBMITTED',
        resourceType: 'clientPortalRequest',
        resourceId: id,
        actorUid,
        actorEmail,
        details: `${targetStatus === 'published' ? 'اعتماد ونشر' : 'رفع طلب للموافقة'}: ${cleanTitle} للموكل ${cleanClientName}`,
      });
      return record;
    }

    const updates: Record<string, unknown> = {
      ...(caseId ? { caseId: caseId.trim().slice(0, 128) } : {}),
      ...(caseNumber ? { caseNumber: caseNumber.trim().slice(0, 80) } : {}),
      requestType,
      title: cleanTitle,
      description: cleanDescription,
      priority,
      ...(dueDate ? { dueDate: dueDate.trim().slice(0, 40) } : {}),
      requiresAcknowledgement,
      status: targetStatus,
      ...(targetStatus === 'published'
        ? { approvedByUid: actorUid, approvedByName: cleanAuthor }
        : {}),
      updatedAt: serverTimestamp(),
    };
    await updateDoc(doc(db, 'firms', firmId, 'clientPortalRequests', id), updates);
    const snap = await getDoc(doc(db, 'firms', firmId, 'clientPortalRequests', id));
    return snap.data() as ClientPortalRequest;
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function approveOrUpdateClientPortalRequest(params: {
  firmId: string;
  requestId: string;
  status: ClientPortalRequestStatus;
  clientAcknowledged?: boolean;
  clientAcknowledgedAt?: string;
  actorUid: string;
  actorName: string;
  actorEmail: string;
}): Promise<void> {
  const {
    firmId,
    requestId,
    status,
    clientAcknowledged,
    clientAcknowledgedAt,
    actorUid,
    actorName,
    actorEmail,
  } = params;
  const path = `firms/${firmId}/clientPortalRequests/${requestId}`;
  try {
    const cleanActor = actorName.trim().slice(0, 150) || 'مالك المكتب / الشريك';
    const updates: Record<string, unknown> = {
      status,
      updatedAt: serverTimestamp(),
    };
    if (status === 'published') {
      updates.approvedByUid = actorUid;
      updates.approvedByName = cleanActor;
    }
    if (typeof clientAcknowledged === 'boolean') {
      updates.clientAcknowledged = clientAcknowledged;
    }
    if (clientAcknowledgedAt) {
      updates.clientAcknowledgedAt = clientAcknowledgedAt.trim().slice(0, 40);
    }
    await updateDoc(doc(db, 'firms', firmId, 'clientPortalRequests', requestId), updates);
    await logAudit(firmId, {
      action: 'CLIENT_PORTAL_REQUEST_STATUS_UPDATED',
      resourceType: 'clientPortalRequest',
      resourceId: requestId,
      actorUid,
      actorEmail,
      details: `تحديث حالة طلب/إشعار بوابة الموكل إلى: ${status}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteClientPortalRequest(
  firmId: string,
  requestId: string
): Promise<void> {
  const path = `firms/${firmId}/clientPortalRequests/${requestId}`;
  try {
    await deleteDoc(doc(db, 'firms', firmId, 'clientPortalRequests', requestId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Two-Way Encrypted Client Portal Submissions ---
export async function submitPublicClientPortalResponse(params: {
  tokenId: string;
  firmId: string;
  submissionType: ClientPortalSubmissionType;
  encrypted: {
    encryptedPayload: string;
    saltHex: string;
    ivHex: string;
  };
  hasAttachment: boolean;
  attachmentSizeBytes?: number;
  caseId?: string;
  requestId?: string;
}): Promise<ClientPortalSubmissionRecord> {
  const {
    tokenId,
    firmId,
    submissionType,
    encrypted,
    hasAttachment,
    attachmentSizeBytes,
    caseId,
    requestId,
  } = params;

  const submissionId = generatePortalSubmissionId();
  const path = `clientPortalLinks/${tokenId}/submissions/${submissionId}`;

  const cleanSize =
    typeof attachmentSizeBytes === 'number' && Number.isFinite(attachmentSizeBytes)
      ? Math.max(0, Math.min(500_000, Math.round(attachmentSizeBytes)))
      : undefined;

  const record: ClientPortalSubmissionRecord = {
    id: submissionId,
    tokenId,
    firmId,
    submissionType,
    status: 'pending_review',
    encryptedPayload: encrypted.encryptedPayload,
    saltHex: encrypted.saltHex,
    ivHex: encrypted.ivHex,
    hasAttachment,
    ...(cleanSize !== undefined ? { attachmentSizeBytes: cleanSize } : {}),
    ...(caseId ? { caseId: caseId.trim().slice(0, 128) } : {}),
    ...(requestId ? { requestId: requestId.trim().slice(0, 128) } : {}),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'clientPortalLinks', tokenId, 'submissions', submissionId), record);
    return record;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function listPortalSubmissionsForLinks(
  firmId: string,
  links: ClientPortalLink[]
): Promise<DecryptedPortalSubmissionItem[]> {
  if (!links.length) return [];

  const allItems: DecryptedPortalSubmissionItem[] = [];
  const results = await Promise.allSettled(
    links.slice(0, 25).map(async (link) => {
      const subCol = collection(db, 'clientPortalLinks', link.id, 'submissions');
      const snap = await getDocs(
        query(subCol, where('firmId', '==', firmId), limit(40))
      );
      const decryptedBatch: DecryptedPortalSubmissionItem[] = [];
      for (const docSnap of snap.docs) {
        const record = docSnap.data() as ClientPortalSubmissionRecord;
        try {
          const payload = await decryptPortalJson<DecryptedPortalSubmissionPayload>({
            encryptedPayload: record.encryptedPayload,
            saltHex: record.saltHex,
            ivHex: record.ivHex,
            pinCode: link.pinCode,
            tokenId: link.id,
          });
          decryptedBatch.push({ record, link, payload });
        } catch (decErr) {
          decryptedBatch.push({
            record,
            link,
            payload: null,
            decryptError:
              decErr instanceof Error
                ? decErr.message
                : 'تعذّر فك تشفير محتوى هذا الإرسال برمز PIN الحالي.',
          });
        }
      }
      return decryptedBatch;
    })
  );

  for (const res of results) {
    if (res.status === 'fulfilled') {
      allItems.push(...res.value);
    } else {
      console.warn('Failed to fetch portal submissions for a link:', res.reason);
    }
  }

  return allItems.sort((a, b) => {
    const aTime =
      a.payload?.submittedAtIso ||
      (a.record.createdAt as { toDate?: () => Date })?.toDate?.().toISOString() ||
      '';
    const bTime =
      b.payload?.submittedAtIso ||
      (b.record.createdAt as { toDate?: () => Date })?.toDate?.().toISOString() ||
      '';
    return bTime.localeCompare(aTime);
  });
}

export async function reviewPortalSubmissionByTeam(params: {
  firmId: string;
  tokenId: string;
  submissionId: string;
  teamReviewNote: string;
  reviewerUid: string;
  reviewerName: string;
}): Promise<void> {
  const { firmId, tokenId, submissionId, teamReviewNote, reviewerUid, reviewerName } = params;
  const path = `clientPortalLinks/${tokenId}/submissions/${submissionId}`;
  try {
    await updateDoc(doc(db, 'clientPortalLinks', tokenId, 'submissions', submissionId), {
      status: 'team_reviewed',
      teamReviewNote: teamReviewNote.trim().slice(0, 2000),
      reviewedByUid: reviewerUid,
      reviewedByName: reviewerName.trim().slice(0, 150) || 'عضو الفريق',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function decidePortalSubmissionByAdmin(params: {
  firmId: string;
  tokenId: string;
  submissionId: string;
  status: ClientPortalSubmissionStatus;
  adminDecisionNote?: string;
  adminReplyMessage?: string;
  adminUid: string;
  adminName: string;
  adminEmail: string;
  importedDocId?: string;
}): Promise<void> {
  const {
    firmId,
    tokenId,
    submissionId,
    status,
    adminDecisionNote,
    adminReplyMessage,
    adminUid,
    adminName,
    adminEmail,
    importedDocId,
  } = params;
  const path = `clientPortalLinks/${tokenId}/submissions/${submissionId}`;
  try {
    const updates: Record<string, unknown> = {
      status,
      decidedByUid: adminUid,
      decidedByName: adminName.trim().slice(0, 150) || 'مالك المكتب / الشريك',
      updatedAt: serverTimestamp(),
    };
    if (typeof adminDecisionNote === 'string') {
      updates.adminDecisionNote = adminDecisionNote.trim().slice(0, 2000);
    }
    if (typeof adminReplyMessage === 'string') {
      updates.adminReplyMessage = adminReplyMessage.trim().slice(0, 3000);
    }
    if (importedDocId) {
      updates.importedDocId = importedDocId.trim().slice(0, 128);
    }
    await updateDoc(doc(db, 'clientPortalLinks', tokenId, 'submissions', submissionId), updates);
    await logAudit(firmId, {
      action: 'CLIENT_PORTAL_SUBMISSION_DECIDED',
      resourceType: 'clientPortalSubmission',
      resourceId: submissionId,
      actorUid: adminUid,
      actorEmail: adminEmail,
      details: `قرار المالك/الشريك على وارد بوابة الموكل (${submissionId}): ${status}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// --- Owner-Supervised AI Daily Firm & Trainee Reports ---
function clampReportStringList(items: string[], maxItems = 20, maxLen = 500): string[] {
  return items
    .map((s) => String(s ?? '').trim().slice(0, maxLen))
    .filter((s) => s.length > 0)
    .slice(0, maxItems);
}

export async function listDailyReports(firmId: string): Promise<DailyReportRecord[]> {
  const path = `firms/${firmId}/dailyReports`;
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('updatedAt', 'desc'), limit(40))
    );
    return snap.docs.map((d) => d.data() as DailyReportRecord);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export interface SaveDailyReportInput {
  reportDate: string;
  title: string;
  tone: DailyReportTone;
  focusArea: DailyReportFocusArea;
  executiveSummary: string;
  fullContent: string;
  highlights: string[];
  risksAndAlerts: string[];
  tomorrowPriorities: string[];
  traineeSummary: string;
  traineeBreakdownJson: string;
  metricsJson: string;
  status: DailyReportStatus;
  ownerDirectives?: string;
  generatedByMode: 'gemini' | 'local';
  createdByUid: string;
  createdByName: string;
  isOwnerActor: boolean;
}

export async function createDailyReport(
  firmId: string,
  input: SaveDailyReportInput,
  actorEmail: string
): Promise<DailyReportRecord> {
  const id = makeId('drpt');
  const path = `firms/${firmId}/dailyReports/${id}`;
  const effectiveStatus: DailyReportStatus = input.isOwnerActor
    ? input.status
    : input.status === 'approved'
    ? 'pending_owner_review'
    : input.status;

  const data: Record<string, unknown> = {
    id,
    reportDate: input.reportDate.trim().slice(0, 20),
    title: input.title.trim().slice(0, 250) || `التقرير اليومي — ${input.reportDate}`,
    tone: input.tone,
    focusArea: input.focusArea,
    executiveSummary: input.executiveSummary.trim().slice(0, 4000),
    fullContent: input.fullContent.trim().slice(0, 60000),
    highlights: clampReportStringList(input.highlights, 20, 500),
    risksAndAlerts: clampReportStringList(input.risksAndAlerts, 20, 500),
    tomorrowPriorities: clampReportStringList(input.tomorrowPriorities, 20, 500),
    traineeSummary: input.traineeSummary.trim().slice(0, 12000),
    traineeBreakdownJson: input.traineeBreakdownJson.slice(0, 30000),
    metricsJson: input.metricsJson.slice(0, 6000),
    status: effectiveStatus,
    generatedByMode: input.generatedByMode,
    version: 1,
    createdByUid: input.createdByUid,
    createdByName: input.createdByName.trim().slice(0, 150),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (input.ownerDirectives && input.ownerDirectives.trim()) {
    data.ownerDirectives = input.ownerDirectives.trim().slice(0, 4000);
  }
  if (input.isOwnerActor && effectiveStatus === 'approved') {
    data.approvedByUid = input.createdByUid;
    data.approvedByName = input.createdByName.trim().slice(0, 150);
  }

  try {
    await setDoc(doc(db, 'firms', firmId, 'dailyReports', id), data);
    await logAudit(firmId, {
      action:
        effectiveStatus === 'approved' ? 'DAILY_REPORT_APPROVED' : 'DAILY_REPORT_CREATED',
      resourceType: 'dailyReport',
      resourceId: id,
      actorUid: input.createdByUid,
      actorEmail,
      details: `صياغة تقرير يومي ذكي بتاريخ ${input.reportDate} (${effectiveStatus})`,
    });
    return {
      ...(data as unknown as DailyReportRecord),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateDailyReportContent(
  firmId: string,
  reportId: string,
  updates: {
    title: string;
    tone: DailyReportTone;
    focusArea: DailyReportFocusArea;
    executiveSummary: string;
    fullContent: string;
    highlights: string[];
    risksAndAlerts: string[];
    tomorrowPriorities: string[];
    traineeSummary: string;
    traineeBreakdownJson: string;
    metricsJson: string;
    status: 'draft' | 'pending_owner_review';
    generatedByMode: 'gemini' | 'local';
    version: number;
    ownerDirectives?: string;
    ownerReviewNotes?: string;
  },
  isOwnerActor: boolean
): Promise<void> {
  const path = `firms/${firmId}/dailyReports/${reportId}`;
  const payload: Record<string, unknown> = {
    title: updates.title.trim().slice(0, 250),
    tone: updates.tone,
    focusArea: updates.focusArea,
    executiveSummary: updates.executiveSummary.trim().slice(0, 4000),
    fullContent: updates.fullContent.trim().slice(0, 60000),
    highlights: clampReportStringList(updates.highlights, 20, 500),
    risksAndAlerts: clampReportStringList(updates.risksAndAlerts, 20, 500),
    tomorrowPriorities: clampReportStringList(updates.tomorrowPriorities, 20, 500),
    traineeSummary: updates.traineeSummary.trim().slice(0, 12000),
    traineeBreakdownJson: updates.traineeBreakdownJson.slice(0, 30000),
    metricsJson: updates.metricsJson.slice(0, 6000),
    status: updates.status,
    generatedByMode: updates.generatedByMode,
    version: Math.max(1, Math.floor(updates.version)),
    updatedAt: serverTimestamp(),
  };

  if (isOwnerActor && updates.ownerDirectives !== undefined) {
    payload.ownerDirectives = updates.ownerDirectives.trim().slice(0, 4000);
  }
  if (isOwnerActor && updates.ownerReviewNotes !== undefined) {
    payload.ownerReviewNotes = updates.ownerReviewNotes.trim().slice(0, 4000);
  }

  try {
    await updateDoc(doc(db, 'firms', firmId, 'dailyReports', reportId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function reviewDailyReportByOwner(
  firmId: string,
  reportId: string,
  decision: {
    status: 'approved' | 'revision_requested';
    ownerReviewNotes?: string;
    ownerDirectives?: string;
    ownerUid: string;
    ownerName: string;
    ownerEmail: string;
  }
): Promise<void> {
  const path = `firms/${firmId}/dailyReports/${reportId}`;
  const payload: Record<string, unknown> = {
    status: decision.status,
    updatedAt: serverTimestamp(),
  };
  if (decision.ownerReviewNotes !== undefined) {
    payload.ownerReviewNotes = decision.ownerReviewNotes.trim().slice(0, 4000);
  }
  if (decision.ownerDirectives !== undefined) {
    payload.ownerDirectives = decision.ownerDirectives.trim().slice(0, 4000);
  }
  if (decision.status === 'approved') {
    payload.approvedByUid = decision.ownerUid;
    payload.approvedByName = decision.ownerName.trim().slice(0, 150);
  }

  try {
    await updateDoc(doc(db, 'firms', firmId, 'dailyReports', reportId), payload);
    await logAudit(firmId, {
      action:
        decision.status === 'approved'
          ? 'DAILY_REPORT_APPROVED'
          : 'DAILY_REPORT_REVISION_REQUESTED',
      resourceType: 'dailyReport',
      resourceId: reportId,
      actorUid: decision.ownerUid,
      actorEmail: decision.ownerEmail,
      details:
        decision.status === 'approved'
          ? 'اعتماد التقرير اليومي من مالك المكتب'
          : `طلب تعديل التقرير اليومي بتوجيه المالك: ${(decision.ownerReviewNotes || '').slice(0, 180)}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteDailyReport(
  firmId: string,
  reportId: string
): Promise<void> {
  const path = `firms/${firmId}/dailyReports/${reportId}`;
  try {
    await deleteDoc(doc(db, 'firms', firmId, 'dailyReports', reportId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Owner-Supervised Trainee Evaluation Reports & Capacity Development Plans ---
function toMillisValue(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'string') {
    const t = Date.parse(val);
    return Number.isNaN(t) ? 0 : t;
  }
  if (typeof val === 'object' && val !== null && 'toMillis' in val && typeof (val as { toMillis: unknown }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  return 0;
}

export async function listTraineeEvaluations(
  firmId: string,
  currentMember: Pick<FirmMember, 'uid' | 'role'>
): Promise<TraineeEvaluationReport[]> {
  const path = `firms/${firmId}/traineeEvaluations`;
  const isAdmin = currentMember.role === 'owner' || currentMember.role === 'partner';
  try {
    const q = isAdmin
      ? query(collection(db, path), orderBy('updatedAt', 'desc'), limit(60))
      : query(
          collection(db, path),
          where('traineeUid', '==', currentMember.uid),
          where('status', '==', 'approved'),
          where('sharedWithTrainee', '==', true),
          limit(40)
        );
    const snap = await getDocs(q);
    const rows = snap.docs.map((d) => d.data() as TraineeEvaluationReport);
    rows.sort((a, b) => toMillisValue(b.updatedAt) - toMillisValue(a.updatedAt));
    return rows;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export interface SaveTraineeEvaluationInput {
  traineeUid: string;
  traineeName: string;
  periodLabel: string;
  title: string;
  executiveSummary: string;
  fullReportContent: string;
  competencyScoresJson: string;
  strengths: string[];
  weaknesses: string[];
  developmentPlanJson: string;
  ownerRecommendation: string;
  readinessLevel: TraineeReadinessLevel;
  status: TraineeAssessmentStatus;
  ownerDirectives?: string;
  sharedWithTrainee: boolean;
  generatedByMode: 'gemini' | 'local';
  metricsSnapshotJson: string;
  createdByUid: string;
  createdByName: string;
  isOwnerActor: boolean;
}

export async function createTraineeEvaluation(
  firmId: string,
  input: SaveTraineeEvaluationInput,
  actorEmail: string
): Promise<TraineeEvaluationReport> {
  const id = makeId('teval');
  const path = `firms/${firmId}/traineeEvaluations/${id}`;

  const effectiveStatus: TraineeAssessmentStatus = input.isOwnerActor
    ? input.status
    : input.status === 'approved'
    ? 'pending_owner_review'
    : input.status;
  const effectiveShared = input.isOwnerActor ? Boolean(input.sharedWithTrainee) : false;

  const data: Record<string, unknown> = {
    id,
    traineeUid: input.traineeUid.trim().slice(0, 128),
    traineeName: input.traineeName.trim().slice(0, 150),
    periodLabel: input.periodLabel.trim().slice(0, 120) || 'الفترة الحالية',
    title: input.title.trim().slice(0, 250) || `تقييم المتدرب ${input.traineeName}`,
    executiveSummary: input.executiveSummary.trim().slice(0, 4000),
    fullReportContent: input.fullReportContent.trim().slice(0, 60000),
    competencyScoresJson: input.competencyScoresJson.slice(0, 2000),
    strengths: clampReportStringList(input.strengths, 15, 500),
    weaknesses: clampReportStringList(input.weaknesses, 15, 500),
    developmentPlanJson: input.developmentPlanJson.slice(0, 30000),
    ownerRecommendation: input.ownerRecommendation.trim().slice(0, 4000),
    readinessLevel: input.readinessLevel,
    status: effectiveStatus,
    sharedWithTrainee: effectiveShared,
    generatedByMode: input.generatedByMode,
    metricsSnapshotJson: input.metricsSnapshotJson.slice(0, 4000),
    createdByUid: input.createdByUid,
    createdByName: input.createdByName.trim().slice(0, 150),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (input.ownerDirectives && input.ownerDirectives.trim()) {
    data.ownerDirectives = input.ownerDirectives.trim().slice(0, 4000);
  }
  if (input.isOwnerActor && effectiveStatus === 'approved') {
    data.approvedByUid = input.createdByUid;
    data.approvedByName = input.createdByName.trim().slice(0, 150);
  }

  try {
    await setDoc(doc(db, 'firms', firmId, 'traineeEvaluations', id), data);
    await logAudit(firmId, {
      action:
        effectiveStatus === 'approved'
          ? 'TRAINEE_EVALUATION_APPROVED'
          : 'TRAINEE_EVALUATION_CREATED',
      resourceType: 'traineeEvaluation',
      resourceId: id,
      actorUid: input.createdByUid,
      actorEmail,
      details: `تقييم المتدرب ${input.traineeName} (${input.periodLabel}) · ${effectiveStatus}`,
    });
    return {
      ...(data as unknown as TraineeEvaluationReport),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateTraineeEvaluationContent(
  firmId: string,
  evaluationId: string,
  updates: {
    periodLabel: string;
    title: string;
    executiveSummary: string;
    fullReportContent: string;
    competencyScoresJson: string;
    strengths: string[];
    weaknesses: string[];
    developmentPlanJson: string;
    ownerRecommendation: string;
    readinessLevel: TraineeReadinessLevel;
    status: 'draft' | 'pending_owner_review';
    generatedByMode: 'gemini' | 'local';
    metricsSnapshotJson: string;
    ownerDirectives?: string;
    ownerReviewNotes?: string;
    sharedWithTrainee?: boolean;
  },
  isOwnerActor: boolean
): Promise<void> {
  const path = `firms/${firmId}/traineeEvaluations/${evaluationId}`;
  const payload: Record<string, unknown> = {
    periodLabel: updates.periodLabel.trim().slice(0, 120),
    title: updates.title.trim().slice(0, 250),
    executiveSummary: updates.executiveSummary.trim().slice(0, 4000),
    fullReportContent: updates.fullReportContent.trim().slice(0, 60000),
    competencyScoresJson: updates.competencyScoresJson.slice(0, 2000),
    strengths: clampReportStringList(updates.strengths, 15, 500),
    weaknesses: clampReportStringList(updates.weaknesses, 15, 500),
    developmentPlanJson: updates.developmentPlanJson.slice(0, 30000),
    ownerRecommendation: updates.ownerRecommendation.trim().slice(0, 4000),
    readinessLevel: updates.readinessLevel,
    status: updates.status,
    generatedByMode: updates.generatedByMode,
    metricsSnapshotJson: updates.metricsSnapshotJson.slice(0, 4000),
    updatedAt: serverTimestamp(),
  };

  if (isOwnerActor) {
    if (updates.ownerDirectives !== undefined) {
      payload.ownerDirectives = updates.ownerDirectives.trim().slice(0, 4000);
    }
    if (updates.ownerReviewNotes !== undefined) {
      payload.ownerReviewNotes = updates.ownerReviewNotes.trim().slice(0, 4000);
    }
    if (typeof updates.sharedWithTrainee === 'boolean') {
      payload.sharedWithTrainee = updates.sharedWithTrainee;
    }
  }

  try {
    await updateDoc(doc(db, 'firms', firmId, 'traineeEvaluations', evaluationId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function reviewTraineeEvaluationByOwner(
  firmId: string,
  evaluationId: string,
  decision: {
    status: 'approved' | 'revision_requested';
    sharedWithTrainee: boolean;
    ownerReviewNotes?: string;
    ownerDirectives?: string;
    ownerUid: string;
    ownerName: string;
    ownerEmail: string;
  }
): Promise<void> {
  const path = `firms/${firmId}/traineeEvaluations/${evaluationId}`;
  const payload: Record<string, unknown> = {
    status: decision.status,
    sharedWithTrainee: decision.status === 'approved' ? Boolean(decision.sharedWithTrainee) : false,
    updatedAt: serverTimestamp(),
  };

  if (decision.ownerReviewNotes !== undefined) {
    payload.ownerReviewNotes = decision.ownerReviewNotes.trim().slice(0, 4000);
  }
  if (decision.ownerDirectives !== undefined) {
    payload.ownerDirectives = decision.ownerDirectives.trim().slice(0, 4000);
  }
  if (decision.status === 'approved') {
    payload.approvedByUid = decision.ownerUid;
    payload.approvedByName = decision.ownerName.trim().slice(0, 150);
  }

  try {
    await updateDoc(doc(db, 'firms', firmId, 'traineeEvaluations', evaluationId), payload);
    await logAudit(firmId, {
      action:
        decision.status === 'approved'
          ? 'TRAINEE_EVALUATION_APPROVED'
          : 'TRAINEE_EVALUATION_REVISION_REQUESTED',
      resourceType: 'traineeEvaluation',
      resourceId: evaluationId,
      actorUid: decision.ownerUid,
      actorEmail: decision.ownerEmail,
      details:
        decision.status === 'approved'
          ? `اعتماد تقييم المتدرب من مالك المكتب (مشاركة مع المتدرب: ${decision.sharedWithTrainee ? 'نعم' : 'لا'})`
          : `طلب إعادة صياغة تقييم المتدرب بتوجيه المالك: ${(decision.ownerReviewNotes || '').slice(0, 160)}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteTraineeEvaluation(
  firmId: string,
  evaluationId: string
): Promise<void> {
  const path = `firms/${firmId}/traineeEvaluations/${evaluationId}`;
  try {
    await deleteDoc(doc(db, 'firms', firmId, 'traineeEvaluations', evaluationId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Owner-Supervised Trainee Legal Exams ---
export async function listTraineeExams(
  firmId: string,
  currentMember: Pick<FirmMember, 'uid' | 'role'>
): Promise<TraineeExamRecord[]> {
  const path = `firms/${firmId}/traineeExams`;
  const isAdmin = currentMember.role === 'owner' || currentMember.role === 'partner';
  try {
    const q = isAdmin
      ? query(collection(db, path), orderBy('updatedAt', 'desc'), limit(60))
      : query(
          collection(db, path),
          where('traineeUid', '==', currentMember.uid),
          where('status', 'in', ['assigned', 'submitted', 'graded', 'owner_approved']),
          limit(50)
        );
    const snap = await getDocs(q);
    const rows = snap.docs.map((d) => d.data() as TraineeExamRecord);
    rows.sort((a, b) => toMillisValue(b.updatedAt) - toMillisValue(a.updatedAt));
    return rows;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export interface CreateTraineeExamInput {
  traineeUid: string;
  traineeName: string;
  title: string;
  topic: string;
  difficulty: TraineeExamDifficulty;
  instructions: string;
  questionsJson: string;
  maxTotalScore: number;
  status: 'draft' | 'assigned';
  dueDate?: string;
  ownerDirectives?: string;
  assignedByUid: string;
  assignedByName: string;
}

export async function createTraineeExam(
  firmId: string,
  input: CreateTraineeExamInput,
  actorEmail: string
): Promise<TraineeExamRecord> {
  const id = makeId('texm');
  const path = `firms/${firmId}/traineeExams/${id}`;
  const cleanDueDate = (input.dueDate || '').trim().slice(0, 40);
  const cleanDirectives = (input.ownerDirectives || '').trim().slice(0, 4000);

  const data: Record<string, unknown> = {
    id,
    traineeUid: input.traineeUid.trim().slice(0, 128),
    traineeName: input.traineeName.trim().slice(0, 150),
    title: input.title.trim().slice(0, 250),
    topic: input.topic.trim().slice(0, 200),
    difficulty: input.difficulty,
    instructions: input.instructions.trim().slice(0, 4000),
    questionsJson: input.questionsJson.slice(0, 40000),
    answersJson: '[]',
    maxTotalScore: Math.max(1, Math.min(1000, Number(input.maxTotalScore) || 100)),
    status: input.status,
    ...(cleanDueDate ? { dueDate: cleanDueDate } : {}),
    ...(cleanDirectives ? { ownerDirectives: cleanDirectives } : {}),
    assignedByUid: input.assignedByUid,
    assignedByName: input.assignedByName.trim().slice(0, 150) || 'مالك المكتب',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'firms', firmId, 'traineeExams', id), data);
    await logAudit(firmId, {
      action: input.status === 'assigned' ? 'TRAINEE_EXAM_ASSIGNED' : 'TRAINEE_EXAM_DRAFTED',
      resourceType: 'traineeExam',
      resourceId: id,
      actorUid: input.assignedByUid,
      actorEmail,
      details: `${input.status === 'assigned' ? 'إسناد اختبار قانوني' : 'حفظ مسودة اختبار'} للمتدرب ${input.traineeName}: ${input.title}`,
    });
    return {
      ...(data as unknown as TraineeExamRecord),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function publishTraineeExam(
  firmId: string,
  examId: string
): Promise<void> {
  const path = `firms/${firmId}/traineeExams/${examId}`;
  try {
    await updateDoc(doc(db, 'firms', firmId, 'traineeExams', examId), {
      status: 'assigned' satisfies TraineeExamStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function submitTraineeExamAnswers(
  firmId: string,
  examId: string,
  traineeUid: string,
  answersJson: string,
  actorEmail: string
): Promise<void> {
  const path = `firms/${firmId}/traineeExams/${examId}`;
  const submittedAt = new Date().toISOString();
  try {
    await updateDoc(doc(db, 'firms', firmId, 'traineeExams', examId), {
      answersJson: answersJson.slice(0, 40000),
      status: 'submitted' satisfies TraineeExamStatus,
      submittedAt,
      updatedAt: serverTimestamp(),
    });
    await logAudit(firmId, {
      action: 'TRAINEE_EXAM_SUBMITTED',
      resourceType: 'traineeExam',
      resourceId: examId,
      actorUid: traineeUid,
      actorEmail,
      details: 'تسليم إجابات الاختبار القانوني من المتدرب للمراجعة والتصحيح.',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function gradeTraineeExamRecord(
  firmId: string,
  examId: string,
  grading: {
    answersJson: string;
    totalScore: number;
    aiOverallFeedback: string;
  }
): Promise<void> {
  const path = `firms/${firmId}/traineeExams/${examId}`;
  try {
    await updateDoc(doc(db, 'firms', firmId, 'traineeExams', examId), {
      answersJson: grading.answersJson.slice(0, 40000),
      totalScore: Math.max(0, Math.min(1000, Number(grading.totalScore) || 0)),
      aiOverallFeedback: grading.aiOverallFeedback.trim().slice(0, 8000),
      status: 'graded' satisfies TraineeExamStatus,
      gradedAt: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function approveTraineeExamByOwner(
  firmId: string,
  examId: string,
  decision: {
    totalScore?: number;
    ownerFinalNotes?: string;
    ownerDirectives?: string;
    ownerUid: string;
    ownerName: string;
    ownerEmail: string;
  }
): Promise<void> {
  const path = `firms/${firmId}/traineeExams/${examId}`;
  const payload: Record<string, unknown> = {
    status: 'owner_approved' satisfies TraineeExamStatus,
    approvedByUid: decision.ownerUid,
    approvedByName: decision.ownerName.trim().slice(0, 150),
    updatedAt: serverTimestamp(),
  };
  if (typeof decision.totalScore === 'number' && Number.isFinite(decision.totalScore)) {
    payload.totalScore = Math.max(0, Math.min(1000, Math.round(decision.totalScore * 10) / 10));
  }
  if (decision.ownerFinalNotes !== undefined) {
    payload.ownerFinalNotes = decision.ownerFinalNotes.trim().slice(0, 4000);
  }
  if (decision.ownerDirectives !== undefined) {
    payload.ownerDirectives = decision.ownerDirectives.trim().slice(0, 4000);
  }

  try {
    await updateDoc(doc(db, 'firms', firmId, 'traineeExams', examId), payload);
    await logAudit(firmId, {
      action: 'TRAINEE_EXAM_APPROVED',
      resourceType: 'traineeExam',
      resourceId: examId,
      actorUid: decision.ownerUid,
      actorEmail: decision.ownerEmail,
      details: `اعتماد نتيجة اختبار المتدرب نهائياً من مالك المكتب (${decision.totalScore ?? '-'})`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteTraineeExam(
  firmId: string,
  examId: string
): Promise<void> {
  const path = `firms/${firmId}/traineeExams/${examId}`;
  try {
    await deleteDoc(doc(db, 'firms', firmId, 'traineeExams', examId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Legal Archive & Owner-Supervised Archive/Knowledge Curator Agent ---
export async function listArchiveItems(
  firmId: string,
  currentMember: Pick<FirmMember, 'uid' | 'role'>
): Promise<LegalArchiveItem[]> {
  const path = `firms/${firmId}/archiveItems`;
  const isOwner = currentMember.role === 'owner';
  const canWriteLegal = ['owner', 'partner', 'lawyer', 'paralegal', 'trainee'].includes(
    currentMember.role
  );

  try {
    const q = isOwner
      ? query(collection(db, path), orderBy('updatedAt', 'desc'), limit(120))
      : canWriteLegal
        ? query(
            collection(db, path),
            where('confidentiality', 'in', ['internal_team', 'lawyers_only']),
            limit(120)
          )
        : query(
            collection(db, path),
            where('confidentiality', '==', 'internal_team'),
            limit(80)
          );
    const snap = await getDocs(q);
    const rows = snap.docs.map((d) => d.data() as LegalArchiveItem);
    rows.sort((a, b) => toMillisValue(b.updatedAt) - toMillisValue(a.updatedAt));
    return rows;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export interface CreateArchiveItemInput {
  archiveCode: string;
  title: string;
  category: LegalArchiveCategory;
  folderPath: string;
  physicalLocation?: string;
  summary: string;
  yemeniLawRefs?: string;
  tags: string[];
  retentionLevel: ArchiveRetentionLevel;
  confidentiality: ArchiveConfidentiality;
  status: LegalArchiveStatus;
  sourceType: LegalArchiveItem['sourceType'];
  linkedCaseId?: string;
  linkedCaseNumber?: string;
  linkedClientName?: string;
  linkedDraftId?: string;
  documentDate: string;
  aiIndexedByAgent: boolean;
  aiNotes?: string;
  ownerDirectives?: string;
  createdByUid: string;
  createdByName: string;
  isOwnerActor?: boolean;
}

export async function createArchiveItem(
  firmId: string,
  input: CreateArchiveItemInput,
  actorEmail: string
): Promise<LegalArchiveItem> {
  const id = makeId('arch');
  const path = `firms/${firmId}/archiveItems/${id}`;
  const isOwner = Boolean(input.isOwnerActor);

  const safeConfidentiality: ArchiveConfidentiality =
    !isOwner && input.confidentiality === 'owner_restricted'
      ? 'lawyers_only'
      : input.confidentiality;
  const safeStatus: LegalArchiveStatus =
    !isOwner && input.status === 'approved_archived' ? 'pending_owner_review' : input.status;

  const cleanTags = clampReportStringList(input.tags, 15, 80);
  const cleanDirectives = (input.ownerDirectives || '').trim().slice(0, 2000);

  const data: Record<string, unknown> = {
    id,
    archiveCode: input.archiveCode.trim().slice(0, 60) || `ARCH-${Date.now().toString().slice(-5)}`,
    title: input.title.trim().slice(0, 250),
    category: input.category,
    folderPath: input.folderPath.trim().slice(0, 200) || 'الأرشيف القانوني / عام',
    ...(input.physicalLocation?.trim()
      ? { physicalLocation: input.physicalLocation.trim().slice(0, 200) }
      : {}),
    summary: input.summary.trim().slice(0, 6000),
    ...(input.yemeniLawRefs?.trim()
      ? { yemeniLawRefs: input.yemeniLawRefs.trim().slice(0, 1000) }
      : {}),
    tags: cleanTags,
    retentionLevel: input.retentionLevel,
    confidentiality: safeConfidentiality,
    status: safeStatus,
    sourceType: input.sourceType,
    ...(input.linkedCaseId?.trim() ? { linkedCaseId: input.linkedCaseId.trim().slice(0, 128) } : {}),
    ...(input.linkedCaseNumber?.trim()
      ? { linkedCaseNumber: input.linkedCaseNumber.trim().slice(0, 80) }
      : {}),
    ...(input.linkedClientName?.trim()
      ? { linkedClientName: input.linkedClientName.trim().slice(0, 200) }
      : {}),
    ...(input.linkedDraftId?.trim() ? { linkedDraftId: input.linkedDraftId.trim().slice(0, 128) } : {}),
    documentDate: input.documentDate.trim().slice(0, 40) || new Date().toISOString().slice(0, 10),
    aiIndexedByAgent: Boolean(input.aiIndexedByAgent),
    ...(input.aiNotes?.trim() ? { aiNotes: input.aiNotes.trim().slice(0, 2000) } : {}),
    createdByUid: input.createdByUid,
    createdByName: input.createdByName.trim().slice(0, 150) || 'محامي المكتب',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (isOwner && cleanDirectives) {
    data.ownerDirectives = cleanDirectives;
  }
  if (isOwner && safeStatus === 'approved_archived') {
    data.approvedByUid = input.createdByUid;
    data.approvedByName = input.createdByName.trim().slice(0, 150) || 'مالك المكتب';
  }

  try {
    await setDoc(doc(db, 'firms', firmId, 'archiveItems', id), data);
    await logAudit(firmId, {
      action: 'ARCHIVE_ITEM_CREATED',
      resourceType: 'archiveItem',
      resourceId: id,
      actorUid: input.createdByUid,
      actorEmail,
      details: `أرشفة وفهرسة السجل (${data.archiveCode}): ${data.title}`,
    });
    return {
      ...(data as unknown as LegalArchiveItem),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateArchiveItemOrganization(
  firmId: string,
  itemId: string,
  updates: {
    archiveCode?: string;
    title?: string;
    category?: LegalArchiveCategory;
    folderPath?: string;
    physicalLocation?: string;
    summary?: string;
    yemeniLawRefs?: string;
    tags?: string[];
    retentionLevel?: ArchiveRetentionLevel;
    confidentiality?: ArchiveConfidentiality;
    status?: LegalArchiveStatus;
    aiIndexedByAgent?: boolean;
    aiNotes?: string;
    ownerDirectives?: string;
  },
  isOwnerActor: boolean
): Promise<void> {
  const path = `firms/${firmId}/archiveItems/${itemId}`;
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (updates.archiveCode !== undefined) {
    payload.archiveCode = updates.archiveCode.trim().slice(0, 60);
  }
  if (updates.title !== undefined) {
    payload.title = updates.title.trim().slice(0, 250);
  }
  if (updates.category !== undefined) {
    payload.category = updates.category;
  }
  if (updates.folderPath !== undefined) {
    payload.folderPath = updates.folderPath.trim().slice(0, 200);
  }
  if (updates.physicalLocation !== undefined) {
    payload.physicalLocation = updates.physicalLocation.trim().slice(0, 200);
  }
  if (updates.summary !== undefined) {
    payload.summary = updates.summary.trim().slice(0, 6000);
  }
  if (updates.yemeniLawRefs !== undefined) {
    payload.yemeniLawRefs = updates.yemeniLawRefs.trim().slice(0, 1000);
  }
  if (updates.tags !== undefined) {
    payload.tags = clampReportStringList(updates.tags, 15, 80);
  }
  if (updates.retentionLevel !== undefined) {
    payload.retentionLevel = updates.retentionLevel;
  }
  if (updates.confidentiality !== undefined) {
    payload.confidentiality =
      !isOwnerActor && updates.confidentiality === 'owner_restricted'
        ? 'lawyers_only'
        : updates.confidentiality;
  }
  if (updates.status !== undefined) {
    payload.status =
      !isOwnerActor && updates.status === 'approved_archived'
        ? 'pending_owner_review'
        : updates.status;
  }
  if (updates.aiIndexedByAgent !== undefined) {
    payload.aiIndexedByAgent = Boolean(updates.aiIndexedByAgent);
  }
  if (updates.aiNotes !== undefined) {
    payload.aiNotes = updates.aiNotes.trim().slice(0, 2000);
  }
  if (isOwnerActor && updates.ownerDirectives !== undefined) {
    payload.ownerDirectives = updates.ownerDirectives.trim().slice(0, 2000);
  }

  try {
    await updateDoc(doc(db, 'firms', firmId, 'archiveItems', itemId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function approveArchiveItemByOwner(
  firmId: string,
  itemId: string,
  decision: {
    status: 'approved_archived' | 'needs_reorganization';
    ownerDirectives?: string;
    ownerUid: string;
    ownerName: string;
    ownerEmail: string;
  }
): Promise<void> {
  const path = `firms/${firmId}/archiveItems/${itemId}`;
  const payload: Record<string, unknown> = {
    status: decision.status,
    updatedAt: serverTimestamp(),
  };
  if (decision.ownerDirectives !== undefined) {
    payload.ownerDirectives = decision.ownerDirectives.trim().slice(0, 2000);
  }
  if (decision.status === 'approved_archived') {
    payload.approvedByUid = decision.ownerUid;
    payload.approvedByName = decision.ownerName.trim().slice(0, 150) || 'مالك المكتب';
  }

  try {
    await updateDoc(doc(db, 'firms', firmId, 'archiveItems', itemId), payload);
    await logAudit(firmId, {
      action:
        decision.status === 'approved_archived'
          ? 'ARCHIVE_ITEM_APPROVED'
          : 'ARCHIVE_ITEM_NEEDS_REORG',
      resourceType: 'archiveItem',
      resourceId: itemId,
      actorUid: decision.ownerUid,
      actorEmail: decision.ownerEmail,
      details:
        decision.status === 'approved_archived'
          ? 'اعتماد سجل الأرشيف رسمياً من مالك المكتب'
          : 'إعادة سجل الأرشيف للترتيب والتصنيف بتوجيه مالك المكتب',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteArchiveItem(firmId: string, itemId: string): Promise<void> {
  const path = `firms/${firmId}/archiveItems/${itemId}`;
  try {
    await deleteDoc(doc(db, 'firms', firmId, 'archiveItems', itemId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function listArchiveSupervisionReports(
  firmId: string
): Promise<ArchiveSupervisionReport[]> {
  const path = `firms/${firmId}/archiveSupervisionReports`;
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('updatedAt', 'desc'), limit(40))
    );
    return snap.docs.map((d) => d.data() as ArchiveSupervisionReport);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export interface CreateArchiveSupervisionReportInput {
  scope: ArchiveSupervisionScope;
  title: string;
  executiveSummary: string;
  fullReportContent: string;
  taxonomyRecommendationJson: string;
  findings: string[];
  organizationActionsJson: string;
  ownerRecommendation: string;
  metricsJson: string;
  status: ArchiveSupervisionStatus;
  ownerDirectives?: string;
  generatedByMode: 'gemini' | 'local';
  createdByUid: string;
  createdByName: string;
  isOwnerActor?: boolean;
}

export async function createArchiveSupervisionReport(
  firmId: string,
  input: CreateArchiveSupervisionReportInput,
  actorEmail: string
): Promise<ArchiveSupervisionReport> {
  const id = makeId('archrep');
  const path = `firms/${firmId}/archiveSupervisionReports/${id}`;
  const isOwner = Boolean(input.isOwnerActor);

  const effectiveStatus: ArchiveSupervisionStatus =
    !isOwner && (input.status === 'approved' || input.status === 'applied')
      ? 'pending_owner_review'
      : input.status;

  const cleanDirectives = (input.ownerDirectives || '').trim().slice(0, 4000);

  const data: Record<string, unknown> = {
    id,
    scope: input.scope,
    title: input.title.trim().slice(0, 250),
    executiveSummary: input.executiveSummary.trim().slice(0, 4000),
    fullReportContent: input.fullReportContent.trim().slice(0, 60000),
    taxonomyRecommendationJson: input.taxonomyRecommendationJson.slice(0, 20000),
    findings: clampReportStringList(input.findings, 20, 500),
    organizationActionsJson: input.organizationActionsJson.slice(0, 35000),
    ownerRecommendation: input.ownerRecommendation.trim().slice(0, 4000),
    metricsJson: input.metricsJson.slice(0, 4000),
    status: effectiveStatus,
    ...(cleanDirectives ? { ownerDirectives: cleanDirectives } : {}),
    generatedByMode: input.generatedByMode,
    createdByUid: input.createdByUid,
    createdByName: input.createdByName.trim().slice(0, 150) || 'عضو المكتب',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (isOwner && (effectiveStatus === 'approved' || effectiveStatus === 'applied')) {
    data.approvedByUid = input.createdByUid;
    data.approvedByName = input.createdByName.trim().slice(0, 150) || 'مالك المكتب';
  }

  try {
    await setDoc(doc(db, 'firms', firmId, 'archiveSupervisionReports', id), data);
    await logAudit(firmId, {
      action: 'ARCHIVE_CURATOR_REPORT_CREATED',
      resourceType: 'archiveSupervisionReport',
      resourceId: id,
      actorUid: input.createdByUid,
      actorEmail,
      details: `إنشاء تقرير فحص وترتيب الأرشيف والمعرفة (${input.scope}): ${data.title}`,
    });
    return {
      ...(data as unknown as ArchiveSupervisionReport),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateArchiveSupervisionReportContent(
  firmId: string,
  reportId: string,
  updates: {
    scope: ArchiveSupervisionScope;
    title: string;
    executiveSummary: string;
    fullReportContent: string;
    taxonomyRecommendationJson: string;
    findings: string[];
    organizationActionsJson: string;
    ownerRecommendation: string;
    metricsJson: string;
    status: 'draft' | 'pending_owner_review';
    generatedByMode: 'gemini' | 'local';
    ownerDirectives?: string;
    ownerReviewNotes?: string;
  },
  isOwnerActor: boolean
): Promise<void> {
  const path = `firms/${firmId}/archiveSupervisionReports/${reportId}`;
  const payload: Record<string, unknown> = {
    scope: updates.scope,
    title: updates.title.trim().slice(0, 250),
    executiveSummary: updates.executiveSummary.trim().slice(0, 4000),
    fullReportContent: updates.fullReportContent.trim().slice(0, 60000),
    taxonomyRecommendationJson: updates.taxonomyRecommendationJson.slice(0, 20000),
    findings: clampReportStringList(updates.findings, 20, 500),
    organizationActionsJson: updates.organizationActionsJson.slice(0, 35000),
    ownerRecommendation: updates.ownerRecommendation.trim().slice(0, 4000),
    metricsJson: updates.metricsJson.slice(0, 4000),
    status: updates.status,
    generatedByMode: updates.generatedByMode,
    updatedAt: serverTimestamp(),
  };
  if (isOwnerActor) {
    if (updates.ownerDirectives !== undefined) {
      payload.ownerDirectives = updates.ownerDirectives.trim().slice(0, 4000);
    }
    if (updates.ownerReviewNotes !== undefined) {
      payload.ownerReviewNotes = updates.ownerReviewNotes.trim().slice(0, 4000);
    }
  }

  try {
    await updateDoc(doc(db, 'firms', firmId, 'archiveSupervisionReports', reportId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function reviewArchiveSupervisionReportByOwner(
  firmId: string,
  reportId: string,
  decision: {
    status: 'approved' | 'revision_requested' | 'applied';
    ownerReviewNotes?: string;
    ownerDirectives?: string;
    organizationActionsJson?: string;
    ownerUid: string;
    ownerName: string;
    ownerEmail: string;
  }
): Promise<void> {
  const path = `firms/${firmId}/archiveSupervisionReports/${reportId}`;
  const payload: Record<string, unknown> = {
    status: decision.status,
    updatedAt: serverTimestamp(),
  };
  if (decision.ownerReviewNotes !== undefined) {
    payload.ownerReviewNotes = decision.ownerReviewNotes.trim().slice(0, 4000);
  }
  if (decision.ownerDirectives !== undefined) {
    payload.ownerDirectives = decision.ownerDirectives.trim().slice(0, 4000);
  }
  if (decision.organizationActionsJson !== undefined) {
    payload.organizationActionsJson = decision.organizationActionsJson.slice(0, 35000);
  }
  if (decision.status === 'approved' || decision.status === 'applied') {
    payload.approvedByUid = decision.ownerUid;
    payload.approvedByName = decision.ownerName.trim().slice(0, 150) || 'مالك المكتب';
  }

  try {
    await updateDoc(doc(db, 'firms', firmId, 'archiveSupervisionReports', reportId), payload);
    await logAudit(firmId, {
      action:
        decision.status === 'applied'
          ? 'ARCHIVE_CURATOR_REPORT_APPLIED'
          : decision.status === 'approved'
            ? 'ARCHIVE_CURATOR_REPORT_APPROVED'
            : 'ARCHIVE_CURATOR_REPORT_REVISION',
      resourceType: 'archiveSupervisionReport',
      resourceId: reportId,
      actorUid: decision.ownerUid,
      actorEmail: decision.ownerEmail,
      details:
        decision.status === 'applied'
          ? 'اعتماد وتنفيذ مقترحات ترتيب الأرشيف والمعرفة من مالك المكتب'
          : decision.status === 'approved'
            ? 'اعتماد تقرير وكيل الأرشيف والمعرفة من مالك المكتب'
            : `طلب إعادة تنظيم تقرير الأرشيف بتوجيه المالك: ${(decision.ownerReviewNotes || '').slice(0, 160)}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteArchiveSupervisionReport(
  firmId: string,
  reportId: string
): Promise<void> {
  const path = `firms/${firmId}/archiveSupervisionReports/${reportId}`;
  try {
    await deleteDoc(doc(db, 'firms', firmId, 'archiveSupervisionReports', reportId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
