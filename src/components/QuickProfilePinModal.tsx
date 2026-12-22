import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Save,
  ShieldCheck,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import {
  sha256Hex,
  updateMemberRoleOrStatus,
  updateOwnMemberDisplayName,
  updateUserProfile,
} from '../services/firmService.ts';
import {
  ROLE_LABELS_AR,
  ROLE_PERMISSIONS,
  type Firm,
  type FirmMember,
  type FirmRole,
  type UserProfile,
} from '../types/legal.ts';

export type QuickProfileModalTab = 'profile' | 'pin' | 'team';

interface QuickProfilePinModalProps {
  isOpen: boolean;
  initialTab?: QuickProfileModalTab;
  onClose: () => void;
  firm: Firm;
  currentMember: FirmMember;
  userProfile: UserProfile;
  members: FirmMember[];
  onProfileUpdated: (profile: UserProfile) => void;
  onMemberUpdated: (member: FirmMember) => void;
  onMfaVerified?: () => void;
}

export function getMemberInitials(name: string): string {
  const cleaned = (name || '').trim();
  if (!cleaned) return 'م';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

export const QuickProfilePinModal: React.FC<QuickProfilePinModalProps> = ({
  isOpen,
  initialTab = 'profile',
  onClose,
  firm,
  currentMember,
  userProfile,
  members,
  onProfileUpdated,
  onMemberUpdated,
  onMfaVerified,
}) => {
  const perms = ROLE_PERMISSIONS[currentMember.role];
  const editableTeamMembers = useMemo(
    () =>
      members.filter(
        (m) =>
          m.uid !== firm.ownerUid &&
          m.uid !== currentMember.uid &&
          (m.role !== 'owner' || currentMember.role === 'owner')
      ),
    [members, firm.ownerUid, currentMember.uid, currentMember.role]
  );
  const canEditTeamQuick = perms.canManageMembers && editableTeamMembers.length > 0;

  const [activeTab, setActiveTab] = useState<QuickProfileModalTab>(initialTab);

  // Own profile form state
  const [displayName, setDisplayName] = useState(
    currentMember.displayName || userProfile.displayName || ''
  );
  const [phone, setPhone] = useState(userProfile.phone || '');
  const [savingProfile, setSavingProfile] = useState(false);

  // Personal PIN form state
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [showPins, setShowPins] = useState(false);
  const [savingPin, setSavingPin] = useState(false);

  // Admin quick team edit state
  const [selectedMemberUid, setSelectedMemberUid] = useState<string>('');
  const [memberDisplayName, setMemberDisplayName] = useState('');
  const [memberRole, setMemberRole] = useState<FirmRole>('trainee');
  const [memberStatus, setMemberStatus] = useState<'active' | 'suspended'>('active');
  const [savingMember, setSavingMember] = useState(false);

  // Shared feedback
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(initialTab === 'team' && !canEditTeamQuick ? 'profile' : initialTab);
    setDisplayName(currentMember.displayName || userProfile.displayName || '');
    setPhone(userProfile.phone || '');
    setCurrentPin('');
    setNewPin('');
    setConfirmPin('');
    setShowPins(false);
    setStatusMsg('');
    setErrorMsg('');

    const preferred =
      editableTeamMembers.find((m) => m.role === 'trainee' || m.role === 'paralegal') ||
      editableTeamMembers[0];
    if (preferred) {
      setSelectedMemberUid(preferred.uid);
      setMemberDisplayName(preferred.displayName);
      setMemberRole(preferred.role);
      setMemberStatus(preferred.status);
    } else {
      setSelectedMemberUid('');
    }
  }, [isOpen, initialTab, currentMember.displayName, userProfile.displayName, userProfile.phone, canEditTeamQuick, editableTeamMembers]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const handleSelectMember = (uid: string) => {
    setSelectedMemberUid(uid);
    setStatusMsg('');
    setErrorMsg('');
    const found = editableTeamMembers.find((m) => m.uid === uid);
    if (found) {
      setMemberDisplayName(found.displayName);
      setMemberRole(found.role);
      setMemberStatus(found.status);
    }
  };

  if (!isOpen) return null;

  const clearFeedback = () => {
    setStatusMsg('');
    setErrorMsg('');
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    const cleanName = displayName.trim();
    const cleanPhone = phone.trim().slice(0, 40);
    if (cleanName.length < 2) {
      setErrorMsg('يجب أن لا يقل الاسم الظاهر عن حرفين.');
      return;
    }

    setSavingProfile(true);
    try {
      await Promise.all([
        updateUserProfile(userProfile.uid, {
          displayName: cleanName,
          phone: cleanPhone,
        }),
        updateOwnMemberDisplayName({
          firmId: firm.id,
          memberUid: currentMember.uid,
          displayName: cleanName,
        }),
      ]);

      onProfileUpdated({
        ...userProfile,
        displayName: cleanName,
        phone: cleanPhone,
      });
      onMemberUpdated({
        ...currentMember,
        displayName: cleanName,
      });
      setStatusMsg('تم تحديث بياناتك في ترويسة المكتب والملف الشخصي فوراً.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر حفظ التعديلات.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleUpdatePin = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    const cleanNew = newPin.trim();
    const cleanConfirm = confirmPin.trim();
    const cleanCurrent = currentPin.trim();

    if (userProfile.mfaEnabled && userProfile.mfaPinHash) {
      if (!cleanCurrent) {
        setErrorMsg('يرجى إدخال الرمز الشخصي الحالي للتحقق قبل التعديل.');
        return;
      }
      const currentHash = await sha256Hex(`${userProfile.uid}:${cleanCurrent}`);
      if (currentHash !== userProfile.mfaPinHash) {
        setErrorMsg('الرمز الشخصي الحالي غير صحيح.');
        return;
      }
    }

    if (cleanNew.length < 4 || cleanNew.length > 12) {
      setErrorMsg('يجب أن يتكون الرمز الشخصي الجديد من 4 إلى 12 رقماً أو حرفاً.');
      return;
    }
    if (cleanNew !== cleanConfirm) {
      setErrorMsg('الرمز الشخصي الجديد وتأكيده غير متطابقين.');
      return;
    }

    setSavingPin(true);
    try {
      const mfaPinHash = await sha256Hex(`${userProfile.uid}:${cleanNew}`);
      await updateUserProfile(userProfile.uid, {
        mfaEnabled: true,
        mfaPinHash,
      });
      onProfileUpdated({
        ...userProfile,
        mfaEnabled: true,
        mfaPinHash,
      });
      onMfaVerified?.();
      setCurrentPin('');
      setNewPin('');
      setConfirmPin('');
      setStatusMsg(
        userProfile.mfaEnabled
          ? 'تم تحديث الرمز الشخصي (PIN) بنجاح.'
          : 'تم تفعيل الرمز الشخصي (PIN) لحماية حسابك.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تحديث الرمز الشخصي.');
    } finally {
      setSavingPin(false);
    }
  };

  const handleDisablePin = async () => {
    clearFeedback();
    const cleanCurrent = currentPin.trim();
    if (userProfile.mfaEnabled && userProfile.mfaPinHash) {
      if (!cleanCurrent) {
        setErrorMsg('يرجى إدخال الرمز الشخصي الحالي لتعطيل القفل.');
        return;
      }
      const currentHash = await sha256Hex(`${userProfile.uid}:${cleanCurrent}`);
      if (currentHash !== userProfile.mfaPinHash) {
        setErrorMsg('الرمز الشخصي الحالي غير صحيح.');
        return;
      }
    }

    setSavingPin(true);
    try {
      await updateUserProfile(userProfile.uid, {
        mfaEnabled: false,
        mfaPinHash: '',
      });
      onProfileUpdated({
        ...userProfile,
        mfaEnabled: false,
        mfaPinHash: '',
      });
      onMfaVerified?.();
      setCurrentPin('');
      setNewPin('');
      setConfirmPin('');
      setStatusMsg('تم تعطيل قفل الرمز الشخصي (PIN).');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تعطيل الرمز الشخصي.');
    } finally {
      setSavingPin(false);
    }
  };

  const handleSaveTeamMember = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    const target = editableTeamMembers.find((m) => m.uid === selectedMemberUid);
    if (!target) {
      setErrorMsg('يرجى اختيار محامٍ أو متدرب من القائمة.');
      return;
    }
    const cleanName = memberDisplayName.trim();
    if (cleanName.length < 2) {
      setErrorMsg('يجب أن لا يقل اسم العضو عن حرفين.');
      return;
    }

    setSavingMember(true);
    try {
      await updateMemberRoleOrStatus({
        firmId: firm.id,
        memberUid: target.uid,
        role: memberRole,
        status: memberStatus,
        displayName: cleanName,
        actorUid: currentMember.uid,
        actorEmail: currentMember.email,
      });
      onMemberUpdated({
        ...target,
        displayName: cleanName,
        role: memberRole,
        status: memberStatus,
      });
      setStatusMsg(`تم تحديث بيانات «${cleanName}» بنجاح.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تحديث بيانات العضو.');
    } finally {
      setSavingMember(false);
    }
  };

  const previewName = displayName.trim() || currentMember.displayName;
  const initials = getMemberInitials(previewName);

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#07111c]/65 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-profile-modal-title"
    >
      <div className="w-full max-w-lg bg-white dark:bg-[#111a26] border border-slate-200 dark:border-[#1f2b3d] rounded-2xl shadow-2xl overflow-hidden text-[#0f1d2e] dark:text-slate-100">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 bg-[#0f2137] text-white border-b border-[#b88635]/35">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-[#b88635] text-white font-bold text-sm flex items-center justify-center shrink-0 shadow-xs">
              {initials}
            </span>
            <div className="min-w-0">
              <h2 id="quick-profile-modal-title" className="text-sm font-bold truncate">
                تعديل البيانات والرمز الشخصي السريع
              </h2>
              <p className="text-[11px] text-slate-300 truncate">
                {firm.name} · {ROLE_LABELS_AR[currentMember.role]}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق النافذة"
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-5 pt-4 flex items-center gap-2 border-b border-slate-100 dark:border-[#1f2b3d] pb-3">
          <button
            type="button"
            onClick={() => {
              setActiveTab('profile');
              clearFeedback();
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
              activeTab === 'profile'
                ? 'bg-[#0f2137] text-white dark:bg-[#b88635] dark:text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
            }`}
          >
            <UserCog className="w-3.5 h-3.5 shrink-0" />
            <span>بياناتي</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('pin');
              clearFeedback();
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
              activeTab === 'pin'
                ? 'bg-[#0f2137] text-white dark:bg-[#b88635] dark:text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5 shrink-0" />
            <span>الرمز الشخصي</span>
          </button>
          {canEditTeamQuick && (
            <button
              type="button"
              onClick={() => {
                setActiveTab('team');
                clearFeedback();
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                activeTab === 'team'
                  ? 'bg-[#0f2137] text-white dark:bg-[#b88635] dark:text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
              }`}
            >
              <Users className="w-3.5 h-3.5 shrink-0" />
              <span>محامٍ / متدرب</span>
            </button>
          )}
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {statusMsg && (
            <div className="flex items-start gap-2 p-3 text-xs text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 rounded-xl">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{statusMsg}</span>
            </div>
          )}

          {errorMsg && (
            <div className="flex items-start gap-2 p-3 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/70 rounded-xl">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {activeTab === 'profile' && (
            <form onSubmit={handleSaveProfile} className="space-y-4">
              {/* Live Preview */}
              <div className="p-3.5 rounded-xl bg-[#f4f5f7] dark:bg-[#0d1520] border border-slate-200/80 dark:border-[#1f2b3d] flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-10 h-10 rounded-full bg-[#0f2137] dark:bg-[#b88635]/25 border border-[#b88635]/60 text-white dark:text-[#f0c77c] text-xs font-bold flex items-center justify-center shrink-0">
                    {initials}
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#0f1d2e] dark:text-slate-100 truncate">
                      {previewName}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {ROLE_LABELS_AR[currentMember.role]} · {userProfile.email}
                    </p>
                  </div>
                </div>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-semibold shrink-0 border ${
                    userProfile.mfaEnabled
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                      : 'bg-amber-50 dark:bg-amber-950/40 text-[#9e6f21] dark:text-[#f0c77c] border-amber-200 dark:border-amber-800'
                  }`}
                >
                  <ShieldCheck className="w-3 h-3" />
                  {userProfile.mfaEnabled ? 'PIN مفعّل' : 'بدون PIN'}
                </span>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#0f1d2e] dark:text-slate-200">
                  الاسم الكامل الظاهر في ترويسة المكتب
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={150}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="مثال: أ. أحمد علي اليماني"
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-[#0d1520] text-[#0f1d2e] dark:text-slate-100 border border-slate-300 dark:border-[#1f2b3d] rounded-xl focus:outline-hidden focus:border-[#b88635]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#0f1d2e] dark:text-slate-200">
                  رقم الهاتف للتواصل (اختياري)
                </label>
                <input
                  type="tel"
                  maxLength={40}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="77XXXXXXX"
                  className="w-full px-3 py-2 text-xs font-mono-num bg-white dark:bg-[#0d1520] text-[#0f1d2e] dark:text-slate-100 border border-slate-300 dark:border-[#1f2b3d] rounded-xl focus:outline-hidden focus:border-[#b88635]"
                />
              </div>

              <div className="flex items-center justify-between gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('pin');
                    clearFeedback();
                  }}
                  className="text-[11px] font-semibold text-[#9e6f21] dark:text-[#d4a14d] hover:underline inline-flex items-center gap-1"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>تحديث الرمز الشخصي الآن</span>
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-3.5 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-[#1f2b3d] rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/70"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#0f2137] hover:bg-[#17304f] dark:bg-[#b88635] dark:hover:bg-[#a17329] text-white rounded-xl disabled:opacity-60 transition-colors"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{savingProfile ? 'جارٍ الحفظ...' : 'حفظ التعديلات'}</span>
                  </button>
                </div>
              </div>
            </form>
          )}

          {activeTab === 'pin' && (
            <form onSubmit={handleUpdatePin} className="space-y-4">
              <div className="p-3 rounded-xl bg-[#f4f5f7] dark:bg-[#0d1520] border border-slate-200/80 dark:border-[#1f2b3d] flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <Lock className="w-4 h-4 text-[#9e6f21] dark:text-[#d4a14d] shrink-0" />
                  <span className="truncate">
                    حالة الرمز الشخصي (PIN):{' '}
                    <strong
                      className={
                        userProfile.mfaEnabled
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-slate-600 dark:text-slate-300'
                      }
                    >
                      {userProfile.mfaEnabled ? 'مفعّل لحماية حسابك' : 'غير مفعّل حالياً'}
                    </strong>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPins((v) => !v)}
                  className="text-[11px] font-medium text-slate-500 hover:text-[#0f1d2e] dark:hover:text-white inline-flex items-center gap-1 shrink-0"
                >
                  {showPins ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  <span>{showPins ? 'إخفاء' : 'إظهار'}</span>
                </button>
              </div>

              {userProfile.mfaEnabled && (
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#0f1d2e] dark:text-slate-200">
                    الرمز الشخصي الحالي (للتحقق قبل التعديل)
                  </label>
                  <input
                    type={showPins ? 'text' : 'password'}
                    inputMode="numeric"
                    maxLength={12}
                    value={currentPin}
                    onChange={(e) => setCurrentPin(e.target.value)}
                    placeholder="أدخل الرمز الحالي"
                    className="w-full px-3 py-2 text-xs font-mono-num bg-white dark:bg-[#0d1520] text-[#0f1d2e] dark:text-slate-100 border border-slate-300 dark:border-[#1f2b3d] rounded-xl focus:outline-hidden focus:border-[#b88635]"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#0f1d2e] dark:text-slate-200">
                    الرمز الشخصي الجديد
                  </label>
                  <input
                    type={showPins ? 'text' : 'password'}
                    inputMode="numeric"
                    required
                    minLength={4}
                    maxLength={12}
                    value={newPin}
                    onChange={(e) => setNewPin(e.target.value)}
                    placeholder="4 إلى 12 رقماً"
                    className="w-full px-3 py-2 text-xs font-mono-num bg-white dark:bg-[#0d1520] text-[#0f1d2e] dark:text-slate-100 border border-slate-300 dark:border-[#1f2b3d] rounded-xl focus:outline-hidden focus:border-[#b88635]"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#0f1d2e] dark:text-slate-200">
                    تأكيد الرمز الجديد
                  </label>
                  <input
                    type={showPins ? 'text' : 'password'}
                    inputMode="numeric"
                    required
                    minLength={4}
                    maxLength={12}
                    value={confirmPin}
                    onChange={(e) => setConfirmPin(e.target.value)}
                    placeholder="أعد إدخال الرمز"
                    className="w-full px-3 py-2 text-xs font-mono-num bg-white dark:bg-[#0d1520] text-[#0f1d2e] dark:text-slate-100 border border-slate-300 dark:border-[#1f2b3d] rounded-xl focus:outline-hidden focus:border-[#b88635]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                {userProfile.mfaEnabled ? (
                  <button
                    type="button"
                    disabled={savingPin}
                    onClick={() => void handleDisablePin()}
                    className="px-3 py-2 text-xs font-medium text-red-700 dark:text-red-400 border border-red-200 dark:border-red-900/60 rounded-xl hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-60"
                  >
                    تعطيل الرمز الشخصي
                  </button>
                ) : (
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    يُحفظ مشفراً بـ SHA-256 ويُطلب عند تسجيل الدخول.
                  </span>
                )}
                <div className="flex items-center gap-2 mr-auto">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-3.5 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-[#1f2b3d] rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/70"
                  >
                    إغلاق
                  </button>
                  <button
                    type="submit"
                    disabled={savingPin}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#0f2137] hover:bg-[#17304f] dark:bg-[#b88635] dark:hover:bg-[#a17329] text-white rounded-xl disabled:opacity-60 transition-colors"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>
                      {savingPin
                        ? 'جارٍ التحديث...'
                        : userProfile.mfaEnabled
                        ? 'تحديث الرمز'
                        : 'تفعيل الرمز'}
                    </span>
                  </button>
                </div>
              </div>
            </form>
          )}

          {activeTab === 'team' && canEditTeamQuick && (
            <form onSubmit={handleSaveTeamMember} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#0f1d2e] dark:text-slate-200">
                  اختر المحامي أو المتدرب المبتدئ
                </label>
                <select
                  value={selectedMemberUid}
                  onChange={(e) => handleSelectMember(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-[#0d1520] text-[#0f1d2e] dark:text-slate-100 border border-slate-300 dark:border-[#1f2b3d] rounded-xl focus:outline-hidden focus:border-[#b88635]"
                >
                  {editableTeamMembers.map((m) => (
                    <option key={m.uid} value={m.uid}>
                      {m.displayName} — {ROLE_LABELS_AR[m.role]}
                      {m.status === 'suspended' ? ' (موقوف)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#0f1d2e] dark:text-slate-200">
                  الاسم الظاهر في المكتب
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={150}
                  value={memberDisplayName}
                  onChange={(e) => setMemberDisplayName(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-[#0d1520] text-[#0f1d2e] dark:text-slate-100 border border-slate-300 dark:border-[#1f2b3d] rounded-xl focus:outline-hidden focus:border-[#b88635]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#0f1d2e] dark:text-slate-200">
                    الصفة / الدور الوظيفي
                  </label>
                  <select
                    value={memberRole}
                    onChange={(e) => setMemberRole(e.target.value as FirmRole)}
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-[#0d1520] text-[#0f1d2e] dark:text-slate-100 border border-slate-300 dark:border-[#1f2b3d] rounded-xl focus:outline-hidden focus:border-[#b88635]"
                  >
                    {currentMember.role === 'owner' && (
                      <option value="owner">{ROLE_LABELS_AR.owner}</option>
                    )}
                    <option value="partner">{ROLE_LABELS_AR.partner}</option>
                    <option value="lawyer">{ROLE_LABELS_AR.lawyer}</option>
                    <option value="paralegal">{ROLE_LABELS_AR.paralegal}</option>
                    <option value="trainee">{ROLE_LABELS_AR.trainee}</option>
                    <option value="admin_staff">{ROLE_LABELS_AR.admin_staff}</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#0f1d2e] dark:text-slate-200">
                    حالة العضوية
                  </label>
                  <select
                    value={memberStatus}
                    onChange={(e) =>
                      setMemberStatus(e.target.value as 'active' | 'suspended')
                    }
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-[#0d1520] text-[#0f1d2e] dark:text-slate-100 border border-slate-300 dark:border-[#1f2b3d] rounded-xl focus:outline-hidden focus:border-[#b88635]"
                  >
                    <option value="active">نشط</option>
                    <option value="suspended">موقوف مؤقتاً</option>
                  </select>
                </div>
              </div>

              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                لحماية خصوصية المستخدم، يقوم كل محامٍ أو متدرب بتحديث رمزه الشخصي (PIN) من حسابه الخاص فقط.
              </p>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-[#1f2b3d] rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/70"
                >
                  إغلاق
                </button>
                <button
                  type="submit"
                  disabled={savingMember || !selectedMemberUid}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#0f2137] hover:bg-[#17304f] dark:bg-[#b88635] dark:hover:bg-[#a17329] text-white rounded-xl disabled:opacity-60 transition-colors"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{savingMember ? 'جارٍ الحفظ...' : 'حفظ بيانات العضو'}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
