import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  LayoutDashboard,
  Users,
  UserPlus,
  Briefcase,
  Library,
  BrainCircuit,
  FilePenLine,
  FileSignature,
  Building2,
  Scale,
  LogOut,
  Menu,
  X,
  WifiOff,
  CalendarDays,
  CalendarPlus,
  Settings,
  LifeBuoy,
  Zap,
  Landmark,
  Search,
  Plus,
  ChevronDown,
  PanelRightClose,
  PanelRightOpen,
} from 'lucide-react';
import { getUpcoming48HourHearings, type CaseHealthLevel } from './lib/caseAnalytics.ts';
import {
  CriticalAlertBanner,
  CriticalAlertBellMenu,
  useCritical24hAlerts,
} from './components/CriticalAlertsCenter.tsx';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  auth,
  firebaseClientConfig,
  setGoogleCalendarAccessToken,
} from './lib/firebase.ts';
import { isFirebaseConfigComplete } from './config/firebaseConfig.ts';
import { isAppOwnerEmail } from './config/appOwners.ts';
import {
  ensureCoOwnerMembership,
  getFirmDetails,
  getOrCreateUserProfile,
  getOwnedFirms,
  getPendingInvitesForEmail,
  listAgentTrainings,
  listAppOwnerAccessibleFirms,
  listAppointments,
  listAuditLogs,
  listCases,
  listClientPortalLinks,
  listClientPortalRequests,
  listClients,
  listCustomClauses,
  listCustomLaws,
  listDrafts,
  listFeeAgreements,
  listFeePayments,
  listFirmMembers,
  listPortalSubmissionsForLinks,
  listPowersOfAttorney,
  loadFirmCaseSchedules,
  makeId,
  registerDeviceSession,
  updateUserProfile,
  type FirmCaseScheduleBundle,
} from './services/firmService.ts';
import {
  buildClientPortalAlerts,
  type DecryptedPortalSubmissionItem,
} from './lib/clientPortalAlerts.ts';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { AppearanceControls } from './components/AppearanceControls.tsx';
import { UiPreferencesProvider } from './lib/uiPreferences.tsx';
import {
  EmailVerificationGate,
  FirmOnboarding,
  MfaGate,
  SignInScreen,
} from './components/AuthAndOnboarding.tsx';
import { DashboardView, type NavTab } from './components/DashboardView.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import {
  QuickProfilePinModal,
  getMemberInitials,
  type QuickProfileModalTab,
} from './components/QuickProfilePinModal.tsx';

import type { DraftingEditorSeed } from './components/DraftingStudioHub.tsx';

const ClientsHubView = lazy(() =>
  import('./components/ClientsHubView.tsx').then((m) => ({ default: m.ClientsHubView }))
);
const CasesView = lazy(() =>
  import('./components/CasesView.tsx').then((m) => ({ default: m.CasesView }))
);
const CalendarHubView = lazy(() =>
  import('./components/CalendarHubView.tsx').then((m) => ({ default: m.CalendarHubView }))
);
const KnowledgeHubView = lazy(() =>
  import('./components/KnowledgeHubView.tsx').then((m) => ({ default: m.KnowledgeHubView }))
);
const AiStudioHubView = lazy(() =>
  import('./components/AiStudioHubView.tsx').then((m) => ({ default: m.AiStudioHubView }))
);
const DraftingStudioHub = lazy(() =>
  import('./components/DraftingStudioHub.tsx').then((m) => ({ default: m.DraftingStudioHub }))
);
const FirmAdminPanel = lazy(() =>
  import('./components/FirmAdminPanel.tsx').then((m) => ({ default: m.FirmAdminPanel }))
);
const SettingsView = lazy(() =>
  import('./components/SettingsView.tsx').then((m) => ({ default: m.SettingsView }))
);
const HelpSupportView = lazy(() =>
  import('./components/HelpSupportView.tsx').then((m) => ({ default: m.HelpSupportView }))
);
const PublicClientPortalPage = lazy(() =>
  import('./components/ClientPortalView.tsx').then((m) => ({ default: m.PublicClientPortalPage }))
);
const FinanceHubView = lazy(() =>
  import('./components/FinanceHubView.tsx').then((m) => ({ default: m.FinanceHubView }))
);
const GlobalSearchModal = lazy(() =>
  import('./components/GlobalSearchModal.tsx').then((m) => ({ default: m.GlobalSearchModal }))
);
import {
  ROLE_LABELS_AR,
  ROLE_PERMISSIONS,
  type AgentTrainingEntry,
  type AuditLog,
  type ClientPortalLink,
  type ClientPortalRequest,
  type ClientRecord,
  type CustomClause,
  type FeeAgreement,
  type FeePayment,
  type Firm,
  type FirmInvite,
  type FirmMember,
  type LegalAppointment,
  type LegalBookmark,
  type LegalCase,
  type LegalDraft,
  type LegalSearchResult,
  type PowerOfAttorney,
  type UserProfile,
  type YemeniLegislation,
} from './types/legal.ts';

function getOrCreateDeviceSessionId(): string {
  const key = 'yla_device_session_id';
  let id = sessionStorage.getItem(key);
  if (!id) {
    id = makeId('sess');
    sessionStorage.setItem(key, id);
  }
  return id;
}

function getInitialPortalToken(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const t = params.get('portalToken');
  return t && t.trim().length >= 20 ? t.trim() : null;
}

function AppWorkspace() {
  const [portalToken, setPortalToken] = useState<string | null>(getInitialPortalToken);
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [mfaVerified, setMfaVerified] = useState(false);

  const [pendingInvites, setPendingInvites] = useState<FirmInvite[]>([]);
  const [activeFirm, setActiveFirm] = useState<Firm | null>(null);
  const [currentMember, setCurrentMember] = useState<FirmMember | null>(null);

  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [sidebarQuery, setSidebarQuery] = useState('');
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('yla_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const quickCreateRef = useRef<HTMLDivElement | null>(null);
  const [quickProfileOpen, setQuickProfileOpen] = useState(false);
  const [quickProfileTab, setQuickProfileTab] = useState<QuickProfileModalTab>('profile');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showMobileQuickMenu, setShowMobileQuickMenu] = useState(false);
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  const [selectedCaseForJump, setSelectedCaseForJump] = useState<string | null>(null);
  const [caseHealthFilterJump, setCaseHealthFilterJump] = useState<'all' | CaseHealthLevel>('all');
  const [editorSeed, setEditorSeed] = useState<DraftingEditorSeed | null>(null);
  const [libraryFocusCitation, setLibraryFocusCitation] = useState<LegalSearchResult | null>(null);

  // Live Firm Data
  const [members, setMembers] = useState<FirmMember[]>([]);
  const [clients, setClients] = useState<ClientRecord[]>([]);
  const [cases, setCases] = useState<LegalCase[]>([]);
  const [drafts, setDrafts] = useState<LegalDraft[]>([]);
  const [customLaws, setCustomLaws] = useState<YemeniLegislation[]>([]);
  const [customClauses, setCustomClauses] = useState<CustomClause[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [appointments, setAppointments] = useState<LegalAppointment[]>([]);
  const [agentTrainings, setAgentTrainings] = useState<AgentTrainingEntry[]>([]);
  const [feeAgreements, setFeeAgreements] = useState<FeeAgreement[]>([]);
  const [feePayments, setFeePayments] = useState<FeePayment[]>([]);
  const [powersOfAttorney, setPowersOfAttorney] = useState<PowerOfAttorney[]>([]);
  const [clientPortalLinks, setClientPortalLinks] = useState<ClientPortalLink[]>([]);
  const [clientPortalRequests, setClientPortalRequests] = useState<ClientPortalRequest[]>([]);
  const [clientPortalSubmissions, setClientPortalSubmissions] = useState<DecryptedPortalSubmissionItem[]>([]);
  const portalAlerts = useMemo(
    () =>
      buildClientPortalAlerts({
        submissions: clientPortalSubmissions,
        requests: clientPortalRequests,
        links: clientPortalLinks,
      }),
    [clientPortalSubmissions, clientPortalRequests, clientPortalLinks]
  );
  const [caseSchedules, setCaseSchedules] = useState<FirmCaseScheduleBundle>({
    hearings: [],
    tasks: [],
    timelineEvents: [],
  });
  const [calendarTokenVersion, setCalendarTokenVersion] = useState(0);
  const [isOnline, setIsOnline] = useState(navigator.onLine);

  const [loadingFirm, setLoadingFirm] = useState(false);
  const [globalError, setGlobalError] = useState('');
  const [sessionId] = useState(getOrCreateDeviceSessionId);
  const [showNotifications, setShowNotifications] = useState(false);
  const [alertMenuTab, setAlertMenuTab] = useState<'critical24h' | 'upcoming48h' | 'settings'>(
    'critical24h'
  );

  const toggleSidebarCollapsed = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('yla_sidebar_collapsed', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const openQuickProfile = useCallback((tab: QuickProfileModalTab = 'profile') => {
    setQuickProfileTab(tab);
    setQuickProfileOpen(true);
  }, []);

  const handleMemberUpdated = useCallback((updated: FirmMember) => {
    setMembers((prev) => prev.map((m) => (m.uid === updated.uid ? updated : m)));
    setCurrentMember((prev) => (prev && prev.uid === updated.uid ? updated : prev));
  }, []);

  useEffect(() => {
    if (!quickCreateOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (quickCreateRef.current && !quickCreateRef.current.contains(e.target as Node)) {
        setQuickCreateOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setQuickCreateOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onEsc);
    };
  }, [quickCreateOpen]);

  const upcoming48h = React.useMemo(() => {
    return getUpcoming48HourHearings({
      hearings: caseSchedules.hearings,
      appointments,
    });
  }, [caseSchedules.hearings, appointments]);

  const criticalAlertsController = useCritical24hAlerts({
    hearings: caseSchedules.hearings,
    tasks: caseSchedules.tasks,
    appointments,
    cases,
  });

  useEffect(() => {
    const up = () => setIsOnline(true);
    const down = () => setIsOnline(false);
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setGlobalSearchOpen((prev) => !prev);
        return;
      }
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (e.altKey && !e.ctrlKey && !e.metaKey && !isEditable) {
        const keyMap: Record<string, NavTab> = {
          d: 'dashboard',
          c: 'cases',
          e: 'editor',
          l: 'library',
          a: 'agents',
          t: 'calendar',
        };
        const nextTab = keyMap[e.key.toLowerCase()];
        if (nextTab) {
          e.preventDefault();
          setActiveTab(nextTab);
        }
      }
    };
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const loadFirmWorkspace = useCallback(
    async (firmId: string, uid: string) => {
      setLoadingFirm(true);
      setGlobalError('');
      try {
        await registerDeviceSession(
          firmId,
          uid,
          sessionId,
          navigator.userAgent.slice(0, 120) || 'متصفح ويب'
        );

        const [
          firmDoc,
          firmMembers,
          firmClients,
          firmCases,
          firmDrafts,
          firmLaws,
          firmClauses,
          firmAppointments,
          firmTrainings,
          firmAgreements,
          firmPayments,
          firmPoas,
          firmPortalLinks,
          firmPortalRequests,
        ] = await Promise.all([
          getFirmDetails(firmId),
          listFirmMembers(firmId),
          listClients(firmId),
          listCases(firmId),
          listDrafts(firmId),
          listCustomLaws(firmId),
          listCustomClauses(firmId),
          listAppointments(firmId),
          listAgentTrainings(firmId),
          listFeeAgreements(firmId).catch(() => [] as FeeAgreement[]),
          listFeePayments(firmId).catch(() => [] as FeePayment[]),
          listPowersOfAttorney(firmId).catch(() => [] as PowerOfAttorney[]),
          listClientPortalLinks(firmId).catch(() => [] as ClientPortalLink[]),
          listClientPortalRequests(firmId).catch(() => [] as ClientPortalRequest[]),
        ]);

        if (!firmDoc) {
          setActiveFirm(null);
          return;
        }
        const me = firmMembers.find((m) => m.uid === uid) || null;
        if (!me || me.status !== 'active') {
          setActiveFirm(null);
          setCurrentMember(null);
          return;
        }

        setActiveFirm(firmDoc);
        setCurrentMember(me);
        setMembers(firmMembers);
        setClients(firmClients);
        setCases(firmCases);
        setDrafts(firmDrafts);
        setCustomLaws(firmLaws);
        setCustomClauses(firmClauses);
        setAppointments(firmAppointments);
        setAgentTrainings(firmTrainings);
        setFeeAgreements(firmAgreements);
        setFeePayments(firmPayments);
        setPowersOfAttorney(firmPoas);
        setClientPortalLinks(firmPortalLinks);
        setClientPortalRequests(firmPortalRequests);

        const [schedules, portalSubs] = await Promise.all([
          loadFirmCaseSchedules(firmId, firmCases),
          listPortalSubmissionsForLinks(firmId, firmPortalLinks).catch(
            () => [] as DecryptedPortalSubmissionItem[]
          ),
        ]);
        setCaseSchedules(schedules);
        setClientPortalSubmissions(portalSubs);

        if (me.role === 'owner' || me.role === 'partner') {
          const logs = await listAuditLogs(firmId);
          setAuditLogs(logs);
        } else {
          setAuditLogs([]);
        }
      } catch (err) {
        if (err instanceof Error && err.message === 'SESSION_REVOKED') {
          setGlobalError('تم إبطال هذه الجلسة عن بُعد من إدارة المكتب. يرجى تسجيل الدخول مجدداً.');
          await signOut(auth);
          return;
        }
        setGlobalError(err instanceof Error ? err.message : 'تعذر تحميل بيانات المكتب.');
      } finally {
        setLoadingFirm(false);
      }
    },
    [sessionId]
  );

  const hydrateSignedInUser = useCallback(
    async (user: User) => {
      if (!user.email) return;
      const profile = await getOrCreateUserProfile({
        uid: user.uid,
        email: user.email,
        displayName: user.displayName || user.email.split('@')[0],
      });
      setUserProfile(profile);
      setMfaVerified(!profile.mfaEnabled);

      const invites = await getPendingInvitesForEmail(user.email).catch(() => [] as FirmInvite[]);
      setPendingInvites(invites);

      let firmId = profile.activeFirmId;
      const userIsAppOwner = isAppOwnerEmail(user.email);
      if (!firmId) {
        const owned = await getOwnedFirms(user.uid).catch(() => [] as Firm[]);
        if (owned.length > 0) {
          firmId = owned[0].id;
          await updateUserProfile(user.uid, { activeFirmId: firmId });
        } else if (userIsAppOwner) {
          const accessibleFirms = await listAppOwnerAccessibleFirms().catch(() => [] as Firm[]);
          if (accessibleFirms.length > 0) {
            firmId = accessibleFirms[0].id;
            await ensureCoOwnerMembership({
              firmId,
              uid: user.uid,
              email: user.email,
              displayName: profile.displayName || user.displayName || user.email.split('@')[0],
            }).catch(() => undefined);
          }
        }
      } else if (userIsAppOwner) {
        await ensureCoOwnerMembership({
          firmId,
          uid: user.uid,
          email: user.email,
          displayName: profile.displayName || user.displayName || user.email.split('@')[0],
        }).catch(() => undefined);
      }
      if (firmId) {
        await loadFirmWorkspace(firmId, user.uid);
      }
    },
    [loadFirmWorkspace]
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user || !user.email) {
        setGoogleCalendarAccessToken(null);
        setCalendarTokenVersion((v) => v + 1);
        setUserProfile(null);
        setActiveFirm(null);
        setCurrentMember(null);
        setAuthReady(true);
        return;
      }

      if (!user.emailVerified) {
        setUserProfile(null);
        setActiveFirm(null);
        setCurrentMember(null);
        setGlobalError('');
        setAuthReady(true);
        return;
      }

      try {
        await hydrateSignedInUser(user);
      } catch (err) {
        setGlobalError(err instanceof Error ? err.message : 'تعذر تحميل ملف المستخدم.');
      } finally {
        setAuthReady(true);
      }
    });
    return () => unsub();
  }, [hydrateSignedInUser]);

  const handleRefreshEmailVerification = useCallback(async (): Promise<boolean> => {
    if (!auth.currentUser) return false;
    await auth.currentUser.reload();
    await auth.currentUser.getIdToken(true);
    const refreshed = auth.currentUser;
    if (!refreshed.emailVerified) {
      return false;
    }
    setFirebaseUser(refreshed);
    setGlobalError('');
    setLoadingFirm(true);
    try {
      await hydrateSignedInUser(refreshed);
    } finally {
      setLoadingFirm(false);
    }
    return true;
  }, [hydrateSignedInUser]);

  const handleSignOut = async () => {
    setGoogleCalendarAccessToken(null);
    setCalendarTokenVersion((v) => v + 1);
    sessionStorage.removeItem('yla_device_session_id');
    await signOut(auth);
  };

  const firebaseReady = isFirebaseConfigComplete(firebaseClientConfig);

  if (!firebaseReady) {
    return (
      <div
        dir="rtl"
        className="min-h-screen bg-[#F8F7F4] dark:bg-slate-950 flex items-center justify-center p-6 text-slate-900 dark:text-slate-100"
      >
        <div className="max-w-xl w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 space-y-4 shadow-sm">
          <div className="flex items-center gap-3">
            <Scale className="w-7 h-7 text-amber-700" />
            <h1 className="text-lg font-bold">تهيئة إعدادات Firebase Spark</h1>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            لم يتم ربط بيانات مشروع Firebase العامة بعد. انسخ ملف{' '}
            <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-xs">
              firebase-config.example.json
            </code>{' '}
            إلى{' '}
            <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-xs">
              firebase-applet-config.json
            </code>{' '}
            أو اضبط متغيرات{' '}
            <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-xs">
              VITE_FIREBASE_*
            </code>{' '}
            ثم أعد البناء والنشر على الخطة المجانية.
          </p>
        </div>
      </div>
    );
  }

  if (portalToken) {
    return (
      <Suspense
        fallback={
          <div
            dir="rtl"
            className="min-h-screen bg-[#F8F7F4] dark:bg-slate-950 flex items-center justify-center text-sm text-slate-600 dark:text-slate-300"
          >
            جارٍ تحميل بوابة الموكل...
          </div>
        }
      >
        <PublicClientPortalPage
          token={portalToken}
          onExitPortal={() => {
            const nextUrl = new URL(window.location.href);
            nextUrl.searchParams.delete('portalToken');
            window.history.replaceState({}, '', nextUrl.toString());
            setPortalToken(null);
          }}
        />
      </Suspense>
    );
  }

  if (!authReady) {
    return (
      <div
        dir="rtl"
        className="min-h-screen bg-[#F8F7F4] dark:bg-slate-950 flex items-center justify-center text-sm text-slate-600 dark:text-slate-300"
      >
        جارٍ تهيئة منصة المحامي الشاطر...
      </div>
    );
  }

  if (!firebaseUser) {
    return <SignInScreen externalError={globalError} onError={setGlobalError} />;
  }

  if (!firebaseUser.emailVerified) {
    return (
      <EmailVerificationGate
        email={firebaseUser.email || ''}
        onRefreshVerification={handleRefreshEmailVerification}
        onSignOut={handleSignOut}
      />
    );
  }

  if (!userProfile) {
    if (globalError) {
      return (
        <div
          dir="rtl"
          className="min-h-screen bg-[#F8F7F4] dark:bg-slate-950 flex items-center justify-center p-6 text-slate-900 dark:text-slate-100"
        >
          <div className="max-w-md w-full bg-white dark:bg-[#111a26] border border-slate-200 dark:border-[#1f2b3d] rounded-2xl p-6 space-y-4 shadow-sm">
            <h1 className="text-base font-bold text-[#0f2137] dark:text-white">
              تعذر استكمال إعداد الحساب
            </h1>
            <p className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 rounded-xl p-3 break-words leading-relaxed">
              {globalError}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (!auth.currentUser) return;
                  setGlobalError('');
                  void hydrateSignedInUser(auth.currentUser).catch((err) => {
                    setGlobalError(
                      err instanceof Error ? err.message : 'تعذر تحميل ملف المستخدم.'
                    );
                  });
                }}
                className="flex-1 py-2 px-4 text-xs font-bold bg-[#0f2137] hover:bg-[#17304f] dark:bg-[#b88635] dark:hover:bg-[#a17329] text-white rounded-xl transition-colors"
              >
                إعادة المحاولة
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="py-2 px-4 text-xs font-bold border border-slate-300 dark:border-[#1f2b3d] text-slate-700 dark:text-slate-200 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors"
              >
                تسجيل الخروج
              </button>
            </div>
          </div>
        </div>
      );
    }
    return (
      <div
        dir="rtl"
        className="min-h-screen bg-[#F8F7F4] dark:bg-slate-950 flex items-center justify-center text-sm text-slate-600 dark:text-slate-300"
      >
        جارٍ إعداد حسابك ومساحة العمل...
      </div>
    );
  }

  if (userProfile.mfaEnabled && !mfaVerified) {
    return (
      <MfaGate
        profile={userProfile}
        onVerified={() => setMfaVerified(true)}
        onSignOut={handleSignOut}
      />
    );
  }

  if (!activeFirm || !currentMember) {
    if (loadingFirm) {
      return (
        <div
          dir="rtl"
          className="min-h-screen bg-[#F8F7F4] dark:bg-slate-950 flex items-center justify-center text-sm text-slate-600 dark:text-slate-300"
        >
          جارٍ تحميل مكتب المحاماة...
        </div>
      );
    }
    return (
      <FirmOnboarding
        uid={firebaseUser.uid}
        email={userProfile.email}
        displayName={userProfile.displayName}
        pendingInvites={pendingInvites}
        onFirmReady={(fid) => void loadFirmWorkspace(fid, firebaseUser.uid)}
        onSignOut={handleSignOut}
      />
    );
  }

  const perms = ROLE_PERMISSIONS[currentMember.role];
  const activeCasesCount = cases.filter((c) => c.status !== 'closed' && c.status !== 'archived').length;
  const activeClientsCount = clients.filter((c) => c.status === 'active').length;
  const pendingDraftsCount = drafts.filter((d) => d.status === 'draft').length;
  const activePoasCount = powersOfAttorney.filter((p) => p.status !== 'revoked').length;

  const resolveHubParentTab = (tab: NavTab): NavTab => {
    if (tab === 'poa_registry' || tab === 'client_portal') return 'clients';
    if (tab === 'whatsapp') return 'calendar';
    if (tab === 'wizard' || tab === 'contracts' || tab === 'diff_compare') return 'editor';
    if (tab === 'daily_report' || tab === 'trainee_mentor' || tab === 'archive_curator') return 'agents';
    if (tab === 'precedents' || tab === 'consultations' || tab === 'archive') return 'library';
    if (tab === 'expenses' || tab === 'court_fees') return 'fee_management';
    return tab;
  };
  const activeHubParentTab = resolveHubParentTab(activeTab);

  const legacySubLabelMap: Partial<Record<NavTab, string>> = {
    poa_registry: 'سجل الوكالات',
    client_portal: 'بوابة الموكلين',
    whatsapp: 'تنبيهات الواتساب',
    wizard: 'المعالج الذكي',
    contracts: 'مولد العقود',
    diff_compare: 'المقارنة الذكية',
    daily_report: 'وكيل التقرير اليومي',
    trainee_mentor: 'وكيل تقييم المتدربين',
    archive_curator: 'وكيل الأرشيف والمعرفة',
    precedents: 'السوابق القضائية',
    consultations: 'الاستشارات القانونية',
    archive: 'الأرشيف',
    expenses: 'المصروفات القضائية',
    court_fees: 'حاسبة الرسوم',
    support: 'المساعدة والدعم',
  };

  type NavItem = { id: NavTab; label: string; icon: React.ReactNode; count?: number };
  const navGroups: Array<{ title: string; items: NavItem[] }> = [
    {
      title: 'العمل اليومي',
      items: [
        { id: 'dashboard', label: 'الرئيسية', icon: <LayoutDashboard className="w-4 h-4 shrink-0" /> },
        { id: 'cases', label: 'القضايا', icon: <Briefcase className="w-4 h-4 shrink-0" />, count: activeCasesCount },
        {
          id: 'clients',
          label: 'الموكلون والوكالات',
          icon: <Users className="w-4 h-4 shrink-0" />,
          count: activeClientsCount + activePoasCount,
        },
        {
          id: 'calendar',
          label: 'التقويم والتنبيهات',
          icon: <CalendarDays className="w-4 h-4 shrink-0" />,
          count: upcoming48h.length,
        },
      ],
    },
    {
      title: 'الصياغة والبحث والذكاء',
      items: [
        {
          id: 'editor',
          label: 'استوديو الصياغة',
          icon: <FilePenLine className="w-4 h-4 shrink-0" />,
          count: pendingDraftsCount,
        },
        { id: 'agents', label: 'مركز الذكاء', icon: <BrainCircuit className="w-4 h-4 shrink-0" /> },
        { id: 'library', label: 'المعرفة القانونية', icon: <Library className="w-4 h-4 shrink-0" /> },
      ],
    },
    {
      title: 'المالية والإدارة',
      items: [
        {
          id: 'fee_management',
          label: 'المركز المالي',
          icon: <Landmark className="w-4 h-4 shrink-0" />,
          count: feeAgreements.length,
        },
        { id: 'firm', label: 'إدارة المكتب', icon: <Building2 className="w-4 h-4 shrink-0" /> },
        { id: 'settings', label: 'الإعدادات', icon: <Settings className="w-4 h-4 shrink-0" /> },
      ],
    },
  ];

  const navItems: NavItem[] = navGroups.flatMap((g) => g.items);
  const normalizedSidebarQuery = sidebarQuery.trim().toLowerCase();
  const filteredNavGroups = normalizedSidebarQuery
    ? navGroups
        .map((group) => ({
          ...group,
          items: group.items.filter((item) =>
            item.label.toLowerCase().includes(normalizedSidebarQuery)
          ),
        }))
        .filter((group) => group.items.length > 0)
    : navGroups;

  const activeParentLabel = navItems.find((n) => n.id === activeHubParentTab)?.label || '';
  const activeSubLabel = legacySubLabelMap[activeTab];
  const activeNavLabel = activeSubLabel
    ? activeParentLabel
      ? `${activeParentLabel} / ${activeSubLabel}`
      : activeSubLabel
    : activeParentLabel;

  return (
    <div dir="rtl" className="min-h-screen bg-[#f4f5f7] dark:bg-[#0a1019] text-[#0f1d2e] dark:text-slate-100 flex transition-colors duration-150">
      {/* Desktop Sidebar (Collapsible) */}
      <aside
        className={`hidden lg:flex lg:flex-col bg-white dark:bg-[#111a26] border-l border-slate-200/90 dark:border-[#1f2b3d] shrink-0 no-print transition-[width] duration-200 ease-out sticky top-0 h-screen ${
          sidebarCollapsed ? 'w-[72px]' : 'w-60'
        }`}
      >
        <div
          className={`h-16 border-b border-slate-100 dark:border-[#1f2b3d] flex items-center ${
            sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          <button
            type="button"
            onClick={() => setActiveTab('dashboard')}
            className="flex items-center gap-2.5 min-w-0 text-right"
            title="المحامي الشاطر"
          >
            <span className="w-8 h-8 rounded-lg bg-[#0f2137] dark:bg-[#b88635] text-white flex items-center justify-center shrink-0">
              <Scale className="w-4 h-4" />
            </span>
            {!sidebarCollapsed && (
              <span className="text-[15px] font-bold text-[#0f1d2e] dark:text-slate-50 whitespace-nowrap truncate">
                المحامي الشاطر
              </span>
            )}
          </button>
          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={toggleSidebarCollapsed}
              title="طي القائمة الجانبية"
              aria-label="طي القائمة الجانبية"
              className="p-1.5 rounded-lg text-slate-400 hover:text-[#0f1d2e] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60 transition-colors shrink-0"
            >
              <PanelRightClose className="w-4 h-4" />
            </button>
          )}
        </div>

        {sidebarCollapsed ? (
          <div className="pt-3 flex justify-center">
            <button
              type="button"
              onClick={toggleSidebarCollapsed}
              title="توسيع القائمة الجانبية"
              aria-label="توسيع القائمة الجانبية"
              className="p-2 rounded-lg text-slate-400 hover:text-[#0f1d2e] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60 transition-colors"
            >
              <PanelRightOpen className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div className="px-4 py-3.5 border-b border-slate-100 dark:border-[#1f2b3d] space-y-2.5 text-xs">
            <button
              type="button"
              onClick={() => openQuickProfile('profile')}
              title="تعديل بيانات المبتدئ أو المحامي والرمز الشخصي السريع"
              className="w-full text-right space-y-0.5 rounded-lg p-1.5 -m-1.5 hover:bg-slate-100/90 dark:hover:bg-slate-800/60 transition-colors group"
            >
              <p className="font-semibold text-[#0f1d2e] dark:text-slate-100 truncate">
                {activeFirm.name}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 group-hover:text-[#9e6f21] dark:group-hover:text-[#d4a14d] truncate transition-colors">
                {currentMember.displayName} · {ROLE_LABELS_AR[currentMember.role]}
              </p>
            </button>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={sidebarQuery}
                onChange={(e) => setSidebarQuery(e.target.value)}
                placeholder="تصفية الأقسام..."
                aria-label="تصفية أقسام القائمة الجانبية"
                className="w-full pr-8 pl-7 py-1.5 text-[11px] bg-[#f4f5f7] dark:bg-[#0d1520] text-[#0f1d2e] dark:text-slate-100 placeholder-slate-400 border border-slate-200/80 dark:border-[#1f2b3d] rounded-lg focus:outline-hidden"
              />
              {sidebarQuery && (
                <button
                  type="button"
                  onClick={() => setSidebarQuery('')}
                  aria-label="مسح التصفية"
                  className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
        )}

        <nav className={`flex-1 overflow-y-auto ${sidebarCollapsed ? 'p-2 space-y-3' : 'p-3 space-y-5'}`}>
          {filteredNavGroups.map((group) => (
            <div key={group.title} className="space-y-1">
              {!sidebarCollapsed && (
                <p className="px-3 pb-1 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                  {group.title}
                </p>
              )}
              {group.items.map((item) => {
                const isActive = activeHubParentTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    title={sidebarCollapsed ? item.label : undefined}
                    onClick={() => setActiveTab(item.id)}
                    className={`w-full flex items-center ${
                      sidebarCollapsed ? 'justify-center px-2 py-2.5' : 'justify-between gap-2 px-3 py-2'
                    } text-xs font-medium rounded-xl transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-[#0f2137] text-white dark:bg-[#b88635]/20 dark:text-[#f0c77c]'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-slate-800/60 hover:text-[#0f1d2e] dark:hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span className={isActive ? 'text-[#d4a14d]' : ''}>{item.icon}</span>
                      {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                    </span>
                    {!sidebarCollapsed && typeof item.count === 'number' && item.count > 0 && (
                      <span
                        className={`font-mono-num text-[11px] shrink-0 ${
                          isActive
                            ? 'text-slate-300 dark:text-[#e2be79]'
                            : 'text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        {item.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
          {filteredNavGroups.length === 0 && !sidebarCollapsed && (
            <p className="px-3 py-4 text-center text-[11px] text-slate-400 dark:text-slate-500">
              لا توجد أقسام مطابقة.
            </p>
          )}
        </nav>

        <div className={`border-t border-slate-100 dark:border-[#1f2b3d] ${sidebarCollapsed ? 'p-2 space-y-1' : 'p-3 space-y-1'}`}>
          <button
            type="button"
            title={sidebarCollapsed ? 'المساعدة والدعم' : undefined}
            onClick={() => setActiveTab('support')}
            className={`w-full flex items-center ${
              sidebarCollapsed ? 'justify-center px-2 py-2' : 'gap-2.5 px-3 py-2'
            } text-xs font-medium rounded-xl transition-colors ${
              activeTab === 'support'
                ? 'bg-[#0f2137] text-white dark:bg-[#b88635]/20 dark:text-[#f0c77c]'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100/80 dark:hover:bg-slate-800/60'
            }`}
          >
            <LifeBuoy className="w-4 h-4 shrink-0" />
            {!sidebarCollapsed && <span>المساعدة والدعم</span>}
          </button>
          <button
            type="button"
            title={sidebarCollapsed ? 'تسجيل الخروج' : undefined}
            onClick={handleSignOut}
            className={`w-full flex items-center ${
              sidebarCollapsed ? 'justify-center px-2 py-2' : 'gap-2.5 px-3 py-2'
            } text-xs font-medium text-slate-600 dark:text-slate-400 rounded-xl hover:bg-red-50/70 dark:hover:bg-red-950/30 hover:text-red-700 dark:hover:text-red-400 transition-colors`}
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {!sidebarCollapsed && <span>تسجيل الخروج</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div className="w-72 bg-white dark:bg-[#111a26] h-full border-l border-slate-200 dark:border-[#1f2b3d] p-4 flex flex-col justify-between">
            <div className="space-y-4 overflow-y-auto flex-1">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-[#1f2b3d]">
                <div className="flex items-center gap-2">
                  <span className="w-7 h-7 rounded-lg bg-[#0f2137] dark:bg-[#b88635] text-white flex items-center justify-center">
                    <Scale className="w-4 h-4" />
                  </span>
                  <span className="text-sm font-bold text-[#0f1d2e] dark:text-slate-50">
                    المحامي الشاطر
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="text-slate-500 dark:text-slate-300 p-1"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="space-y-4">
                {navGroups.map((group) => (
                  <div key={group.title} className="space-y-1">
                    <p className="px-3 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                      {group.title}
                    </p>
                    {group.items.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setActiveTab(item.id);
                          setMobileMenuOpen(false);
                        }}
                        className={`w-full flex items-center justify-between px-3 py-2.5 text-xs font-medium rounded-xl ${
                          activeHubParentTab === item.id
                            ? 'bg-[#0f2137] text-white dark:bg-[#b88635]/20 dark:text-[#f0c77c]'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <span className="flex items-center gap-3">
                          {item.icon}
                          <span>{item.label}</span>
                        </span>
                        {typeof item.count === 'number' && item.count > 0 && (
                          <span className="font-mono-num text-[11px] opacity-70">{item.count}</span>
                        )}
                      </button>
                    ))}
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('support');
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 text-xs font-medium rounded-xl ${
                    activeTab === 'support'
                      ? 'bg-[#0f2137] text-white dark:bg-[#b88635]/20 dark:text-[#f0c77c]'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <LifeBuoy className="w-4 h-4 shrink-0" />
                  <span>المساعدة والدعم</span>
                </button>
              </nav>
            </div>
            <div className="space-y-2.5 pt-3 border-t border-slate-100 dark:border-[#1f2b3d]">
              <PWAInstallButton />
              <AppearanceControls compact />
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full py-2.5 text-xs border border-slate-200 dark:border-[#1f2b3d] text-slate-700 dark:text-slate-200 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                تسجيل الخروج
              </button>
            </div>
          </div>
          <div
            className="flex-1 bg-black/45"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-16 bg-white/90 dark:bg-[#111a26]/90 backdrop-blur-md border-b border-slate-200/80 dark:border-[#1f2b3d] px-3 sm:px-6 flex items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="فتح القائمة الجانبية"
              className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center text-[#0f1d2e] dark:text-slate-200 border border-slate-200 dark:border-[#1f2b3d] rounded-xl shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 truncate">
              <span className="font-semibold text-[#0f1d2e] dark:text-slate-100 truncate">
                {activeFirm.name}
              </span>
              {activeNavLabel && (
                <>
                  <span className="hidden sm:inline text-slate-300 dark:text-slate-600">/</span>
                  <span className="hidden sm:inline truncate text-slate-600 dark:text-slate-300">
                    {activeNavLabel}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setGlobalSearchOpen(true)}
              title="بحث شامل فوري (Ctrl + K)"
              className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs border border-slate-200 dark:border-[#1f2b3d] bg-[#f4f5f7] dark:bg-[#0d1520] text-slate-700 dark:text-slate-200 rounded-xl hover:bg-slate-200/60 dark:hover:bg-slate-800 whitespace-nowrap transition-colors"
            >
              <Search className="w-3.5 h-3.5 text-[#9e6f21] dark:text-[#d4a14d]" />
              <span className="hidden md:inline">بحث شامل</span>
              <span className="hidden xl:inline font-mono-num text-[10px] text-slate-400 px-1 py-0.5 rounded bg-white dark:bg-[#111a26] border border-slate-200 dark:border-[#1f2b3d]">
                Ctrl+K
              </span>
            </button>
            <div className="hidden xl:block">
              <PWAInstallButton compact />
            </div>
            <CriticalAlertBellMenu
              controller={criticalAlertsController}
              upcoming48h={upcoming48h}
              isOpen={showNotifications}
              setIsOpen={(open) => {
                if (open && criticalAlertsController.activeAlerts.length === 0 && upcoming48h.length > 0) {
                  setAlertMenuTab('upcoming48h');
                }
                setShowNotifications(open);
              }}
              activeMenuTab={alertMenuTab}
              setActiveMenuTab={setAlertMenuTab}
              onOpenCase={(caseId) => {
                setSelectedCaseForJump(caseId);
                setActiveTab('cases');
              }}
              onOpenCalendar={() => setActiveTab('calendar')}
            />

            <AppearanceControls />

            {/* Quick Profile & Personal PIN Trigger */}
            <button
              type="button"
              onClick={() => openQuickProfile('profile')}
              title="تعديل بيانات المبتدئ أو المحامي والرمز الشخصي السريع"
              aria-label="تعديل الملف الشخصي والرمز الشخصي"
              className="inline-flex items-center gap-2 pl-2.5 pr-1 py-1 text-xs border border-slate-200 dark:border-[#1f2b3d] bg-[#f4f5f7] dark:bg-[#0d1520] text-[#0f1d2e] dark:text-slate-100 rounded-xl hover:border-[#b88635]/70 hover:bg-slate-200/50 dark:hover:bg-slate-800/70 transition-colors shrink-0 max-w-[200px]"
            >
              <span className="relative w-7 h-7 rounded-lg bg-[#0f2137] dark:bg-[#b88635] text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                {getMemberInitials(currentMember.displayName)}
                <span
                  className={`absolute -bottom-0.5 -left-0.5 w-2.5 h-2.5 rounded-full border-2 border-white dark:border-[#0d1520] ${
                    userProfile.mfaEnabled ? 'bg-emerald-500' : 'bg-amber-400'
                  }`}
                />
              </span>
              <span className="hidden md:flex flex-col items-start min-w-0 leading-tight text-right">
                <span className="font-semibold truncate max-w-[115px] text-[11px]">
                  {currentMember.displayName}
                </span>
                <span className="text-[10px] text-slate-500 dark:text-slate-400 truncate max-w-[115px]">
                  {ROLE_LABELS_AR[currentMember.role]}
                </span>
              </span>
            </button>

            {/* Unified Quick Create Dropdown */}
            <div ref={quickCreateRef} className="relative">
              <button
                type="button"
                onClick={() => setQuickCreateOpen((v) => !v)}
                aria-expanded={quickCreateOpen}
                className="px-3.5 py-2 text-xs font-semibold bg-[#0f2137] text-white hover:bg-[#17304f] dark:bg-[#b88635] dark:hover:bg-[#a17329] rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">جديد</span>
                <ChevronDown className="w-3 h-3 opacity-80 shrink-0 hidden sm:inline" />
              </button>

              {quickCreateOpen && (
                <div
                  dir="rtl"
                  className="absolute left-0 top-full mt-2 w-56 bg-white dark:bg-[#111a26] border border-slate-200 dark:border-[#1f2b3d] rounded-xl shadow-xl p-1.5 z-50"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setQuickCreateOpen(false);
                      setCaseHealthFilterJump('all');
                      setSelectedCaseForJump(null);
                      setActiveTab('cases');
                    }}
                    className="w-full text-right px-3 py-2.5 text-xs font-medium text-[#0f1d2e] dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/70 rounded-lg flex items-center gap-2.5 transition-colors"
                  >
                    <Briefcase className="w-4 h-4 text-[#9e6f21] dark:text-[#d4a14d] shrink-0" />
                    <span>قضية جديدة</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setQuickCreateOpen(false);
                      setActiveTab('clients');
                    }}
                    className="w-full text-right px-3 py-2.5 text-xs font-medium text-[#0f1d2e] dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/70 rounded-lg flex items-center gap-2.5 transition-colors"
                  >
                    <UserPlus className="w-4 h-4 text-[#9e6f21] dark:text-[#d4a14d] shrink-0" />
                    <span>موكل / وكالة</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setQuickCreateOpen(false);
                      setEditorSeed(null);
                      setActiveTab('editor');
                    }}
                    className="w-full text-right px-3 py-2.5 text-xs font-medium text-[#0f1d2e] dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/70 rounded-lg flex items-center gap-2.5 transition-colors"
                  >
                    <FilePenLine className="w-4 h-4 text-[#9e6f21] dark:text-[#d4a14d] shrink-0" />
                    <span>عريضة / مذكرة</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setQuickCreateOpen(false);
                      setActiveTab('contracts');
                    }}
                    className="w-full text-right px-3 py-2.5 text-xs font-medium text-[#0f1d2e] dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/70 rounded-lg flex items-center gap-2.5 transition-colors"
                  >
                    <FileSignature className="w-4 h-4 text-[#9e6f21] dark:text-[#d4a14d] shrink-0" />
                    <span>عقد جديد</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setQuickCreateOpen(false);
                      setActiveTab('calendar');
                    }}
                    className="w-full text-right px-3 py-2.5 text-xs font-medium text-[#0f1d2e] dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/70 rounded-lg flex items-center gap-2.5 transition-colors"
                  >
                    <CalendarPlus className="w-4 h-4 text-[#9e6f21] dark:text-[#d4a14d] shrink-0" />
                    <span>جلسة / موعد</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 pb-24 lg:pb-10 max-w-7xl w-full mx-auto">
          {!isOnline && (
            <div className="mb-4 p-3 text-xs text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 rounded-lg flex items-center gap-2 no-print">
              <WifiOff className="w-4 h-4 shrink-0" />
              <span>
                وضع عدم الاتصال نشط: يمكنك متابعة تحرير المسودات وحفظها محلياً بتشفير AES-GCM
                وستتم المزامنة مع حل التعارضات عند عودة الإنترنت.
              </span>
            </div>
          )}

          {globalError && (
            <div className="mb-4 p-3 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 rounded-lg no-print">
              {globalError}
            </div>
          )}

          <CriticalAlertBanner
            controller={criticalAlertsController}
            onOpenCase={(cid) => {
              setCaseHealthFilterJump('all');
              setSelectedCaseForJump(cid);
              setActiveTab('cases');
            }}
            onOpenCalendar={() => setActiveTab('calendar')}
            onOpenAlertSettings={() => {
              setAlertMenuTab('settings');
              setShowNotifications(true);
            }}
          />

          <Suspense
            fallback={
              <div className="space-y-5 animate-view-enter" aria-label="جارٍ تحميل القسم">
                <div className="bg-white dark:bg-[#111a26] border border-slate-200/90 dark:border-[#1f2b3d] rounded-2xl p-6 space-y-4">
                  <div className="h-5 w-48 rounded-lg skeleton-bar" />
                  <div className="h-3.5 w-80 max-w-full rounded-lg skeleton-bar" />
                  <div className="pt-3 flex gap-6 border-t border-slate-100 dark:border-[#1f2b3d]">
                    <div className="h-4 w-24 rounded skeleton-bar" />
                    <div className="h-4 w-24 rounded skeleton-bar" />
                    <div className="h-4 w-24 rounded skeleton-bar" />
                  </div>
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  <div className="h-56 bg-white dark:bg-[#111a26] border border-slate-200/90 dark:border-[#1f2b3d] rounded-2xl p-5 space-y-3">
                    <div className="h-4 w-36 rounded skeleton-bar" />
                    <div className="h-3 w-full rounded skeleton-bar" />
                    <div className="h-3 w-5/6 rounded skeleton-bar" />
                    <div className="h-3 w-2/3 rounded skeleton-bar" />
                  </div>
                  <div className="h-56 bg-white dark:bg-[#111a26] border border-slate-200/90 dark:border-[#1f2b3d] rounded-2xl p-5 space-y-3">
                    <div className="h-4 w-36 rounded skeleton-bar" />
                    <div className="h-3 w-full rounded skeleton-bar" />
                    <div className="h-3 w-4/5 rounded skeleton-bar" />
                    <div className="h-3 w-3/4 rounded skeleton-bar" />
                  </div>
                </div>
              </div>
            }
          >
          {activeTab === 'dashboard' && (
            <DashboardView
              firm={activeFirm}
              clients={clients}
              cases={cases}
              drafts={drafts}
              auditLogs={auditLogs}
              appointments={appointments}
              caseSchedules={caseSchedules}
              feeAgreements={feeAgreements}
              feePayments={feePayments}
              powersOfAttorney={powersOfAttorney}
              portalAlerts={portalAlerts}
              currentMember={currentMember}
              onNavigate={setActiveTab}
              onOpenCase={(cid) => {
                setCaseHealthFilterJump('all');
                setSelectedCaseForJump(cid);
                setActiveTab('cases');
              }}
              onOpenCasesByHealth={(level) => {
                setSelectedCaseForJump(null);
                setCaseHealthFilterJump(level);
                setActiveTab('cases');
              }}
              onOpenBookmarkInLibrary={() => setActiveTab('library')}
              onInsertCitationToEditor={(citationText) => {
                setEditorSeed({
                  title: 'مسودة مستندة إلى مرجع أو ميعاد قانوني',
                  content: `${citationText}\n\n`,
                  citation: citationText,
                  citations: [citationText],
                });
                setActiveTab('editor');
              }}
            />
          )}

          {(activeTab === 'clients' ||
            activeTab === 'poa_registry' ||
            activeTab === 'client_portal') && (
            <ClientsHubView
              initialSubTab={
                activeTab === 'poa_registry'
                  ? 'poa'
                  : activeTab === 'client_portal'
                  ? 'portal'
                  : 'clients'
              }
              firm={activeFirm}
              firmId={activeFirm.id}
              currentMember={currentMember}
              clients={clients}
              cases={cases}
              hearings={caseSchedules.hearings}
              portalLinks={clientPortalLinks}
              portalRequests={clientPortalRequests}
              portalSubmissions={clientPortalSubmissions}
              portalAlerts={portalAlerts}
              feeAgreements={feeAgreements}
              feePayments={feePayments}
              poas={powersOfAttorney}
              onRefresh={() => loadFirmWorkspace(activeFirm.id, firebaseUser.uid)}
              onOpenCase={(cid) => {
                setCaseHealthFilterJump('all');
                setSelectedCaseForJump(cid);
                setActiveTab('cases');
              }}
            />
          )}

          {activeTab === 'cases' && (
            <CasesView
              firm={activeFirm}
              firmId={activeFirm.id}
              currentMember={currentMember}
              clients={clients}
              cases={cases}
              members={members}
              poas={powersOfAttorney}
              portalAlerts={portalAlerts}
              caseSchedules={caseSchedules}
              appointments={appointments}
              initialSelectedCaseId={selectedCaseForJump}
              initialHealthFilter={caseHealthFilterJump}
              onRefresh={() => loadFirmWorkspace(activeFirm.id, firebaseUser.uid)}
              onOpenClientPortal={() => setActiveTab('client_portal')}
              onSendToDraftEditor={(c, bundle) => {
                const partiesBlock =
                  c.parties && c.parties.length > 0 ? `\nالأطراف: ${c.parties.join(' · ')}` : '';
                const scheduledHearings = (bundle?.hearings || []).filter(
                  (h) => h.status === 'scheduled'
                );
                const hearingsBlock =
                  scheduledHearings.length > 0
                    ? `\n\nالجلسات المجدولة:\n${scheduledHearings
                        .slice(0, 4)
                        .map(
                          (h) =>
                            `- ${h.hearingDate}${h.nextAction ? `: ${h.nextAction}` : ''}`
                        )
                        .join('\n')}`
                    : '';
                const docsWithText = (bundle?.documents || []).filter(
                  (d) => d.extractedText && d.extractedText.trim()
                );
                const docsBlock =
                  docsWithText.length > 0
                    ? `\n\nمقتطفات من مستندات القضية المرفقة:\n${docsWithText
                        .slice(0, 3)
                        .map(
                          (d) =>
                            `• ${d.title} (${d.fileName}):\n${(d.extractedText || '').trim().slice(0, 1200)}`
                        )
                        .join('\n\n')}`
                    : '';

                const trackingDetails = [
                  c.judgeName ? `القاضي ناظر القضية: ${c.judgeName}` : '',
                  c.followUpByName
                    ? `المتابعة من قبل (${c.followUpMode === 'trainee' ? 'متدرب' : 'المحامي'}): ${c.followUpByName}`
                    : '',
                  c.nextHearingDate ? `موعد الجلسة القادمة: ${c.nextHearingDate}` : '',
                  c.requiredLawyerAction ? `الإجراء المطلوب من المحامي: ${c.requiredLawyerAction}` : '',
                ]
                  .filter(Boolean)
                  .join('\n');

                setEditorSeed({
                  title: `مذكرة في القضية رقم ${c.caseNumber}`,
                  content: `الموضوع: مذكرة بشأن القضية رقم (${c.caseNumber}) - ${c.title}\nالمحكمة: ${
                    c.court
                  }${c.circuit ? ` (${c.circuit})` : ''}\nالموكل: ${
                    c.clientName
                  }${partiesBlock}${trackingDetails ? `\n${trackingDetails}` : ''}\n\nالوقائع:\n${
                    c.factsSummary || ''
                  }${hearingsBlock}${docsBlock}\n\nالطلبات:\n`,
                  caseId: c.id,
                });
                setActiveTab('editor');
              }}
              onOpenArchive={() => setActiveTab('archive')}
            />
          )}

          {(activeTab === 'calendar' || activeTab === 'whatsapp') && (
            <CalendarHubView
              initialSubTab={activeTab === 'whatsapp' ? 'whatsapp' : 'calendar'}
              firm={activeFirm}
              currentMember={currentMember}
              members={members}
              clients={clients}
              cases={cases}
              appointments={appointments}
              caseSchedules={caseSchedules}
              calendarTokenVersion={calendarTokenVersion}
              onCalendarTokenChanged={() => setCalendarTokenVersion((v) => v + 1)}
              onRefresh={() => loadFirmWorkspace(activeFirm.id, firebaseUser.uid)}
              onOpenCase={(cid) => {
                setSelectedCaseForJump(cid);
                setActiveTab('cases');
              }}
            />
          )}

          {(activeTab === 'library' ||
            activeTab === 'precedents' ||
            activeTab === 'consultations' ||
            activeTab === 'archive') && (
            <KnowledgeHubView
              initialSubTab={
                activeTab === 'precedents'
                  ? 'precedents'
                  : activeTab === 'consultations'
                  ? 'consultations'
                  : activeTab === 'archive'
                  ? 'archive'
                  : 'library'
              }
              firm={activeFirm}
              currentMember={currentMember}
              clients={clients}
              cases={cases}
              customLaws={customLaws}
              drafts={drafts}
              powersOfAttorney={powersOfAttorney}
              userEmail={userProfile.email}
              initialCitation={libraryFocusCitation}
              onClearInitialCitation={() => setLibraryFocusCitation(null)}
              onRefreshCustomLaws={() => loadFirmWorkspace(activeFirm.id, firebaseUser.uid)}
              onSendToEditor={(seed) => {
                setEditorSeed(seed);
                setActiveTab('editor');
              }}
              onOpenCase={(cid) => {
                setCaseHealthFilterJump('all');
                setSelectedCaseForJump(cid);
                setActiveTab('cases');
              }}
              onOpenDraftInEditor={(draft) => {
                setEditorSeed({
                  title: draft.title,
                  content: draft.content,
                  caseId: draft.caseId,
                  citations: draft.citations,
                });
                setActiveTab('editor');
              }}
              onOpenArchiveCuratorAgent={() => setActiveTab('archive_curator')}
            />
          )}

          {(activeTab === 'agents' ||
            activeTab === 'daily_report' ||
            activeTab === 'trainee_mentor' ||
            activeTab === 'archive_curator') && (
            <AiStudioHubView
              initialSubTab={
                activeTab === 'daily_report'
                  ? 'daily_report'
                  : activeTab === 'trainee_mentor'
                  ? 'trainee_mentor'
                  : activeTab === 'archive_curator'
                  ? 'archive_curator'
                  : 'agents'
              }
              firm={activeFirm}
              currentMember={currentMember}
              userEmail={userProfile.email}
              cases={cases}
              drafts={drafts}
              appointments={appointments}
              caseSchedules={caseSchedules}
              feePayments={feePayments}
              customLaws={customLaws}
              agentTrainings={agentTrainings}
              onRefreshTrainings={() => loadFirmWorkspace(activeFirm.id, firebaseUser.uid)}
              onSendOutputToEditor={(seed) => {
                setEditorSeed(seed);
                setActiveTab('editor');
              }}
              onOpenArchiveRegistry={() => setActiveTab('archive')}
            />
          )}

          {(activeTab === 'editor' ||
            activeTab === 'wizard' ||
            activeTab === 'contracts' ||
            activeTab === 'diff_compare') && (
            <DraftingStudioHub
              initialSubTab={
                activeTab === 'wizard'
                  ? 'wizard'
                  : activeTab === 'contracts'
                  ? 'contracts'
                  : activeTab === 'diff_compare'
                  ? 'diff'
                  : 'editor'
              }
              firm={activeFirm}
              currentMember={currentMember}
              clients={clients}
              cases={cases}
              drafts={drafts}
              customLaws={customLaws}
              customClauses={customClauses}
              agentTrainings={agentTrainings}
              editorSeed={editorSeed}
              onUpdateEditorSeed={setEditorSeed}
              onNavigateToAgents={() => setActiveTab('agents')}
              onRefresh={() => loadFirmWorkspace(activeFirm.id, firebaseUser.uid)}
              isFocusMode={sidebarCollapsed}
              onToggleFocusMode={toggleSidebarCollapsed}
            />
          )}

          {activeTab === 'firm' && (
            <FirmAdminPanel
              firm={activeFirm}
              currentMember={currentMember}
              userProfile={userProfile}
              currentSessionId={sessionId}
              cases={cases}
              drafts={drafts}
              appointments={appointments}
              clients={clients}
              customLaws={customLaws}
              caseSchedules={caseSchedules}
              powersOfAttorney={powersOfAttorney}
              feeAgreements={feeAgreements}
              feePayments={feePayments}
              onProfileUpdated={setUserProfile}
              onFirmUpdated={() => loadFirmWorkspace(activeFirm.id, firebaseUser.uid)}
              onOpenDraftInEditor={(draftId) => {
                const found = drafts.find((d) => d.id === draftId);
                if (found) {
                  setEditorSeed({
                    title: found.title,
                    content: found.content,
                    caseId: found.caseId,
                    citations: found.citations,
                  });
                }
                setActiveTab('editor');
              }}
              onOpenArchiveRegistry={() => setActiveTab('archive')}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              firm={activeFirm}
              currentMember={currentMember}
              userProfile={userProfile}
              clients={clients}
              cases={cases}
              drafts={drafts}
              appointments={appointments}
              customLaws={customLaws}
              customClauses={customClauses}
              agentTrainings={agentTrainings}
              powersOfAttorney={powersOfAttorney}
              feeAgreements={feeAgreements}
              feePayments={feePayments}
              onProfileUpdated={setUserProfile}
              onNavigate={setActiveTab}
              onRefreshWorkspace={() => loadFirmWorkspace(activeFirm.id, firebaseUser.uid)}
            />
          )}

          {activeTab === 'support' && (
            <HelpSupportView
              firm={activeFirm}
              currentMember={currentMember}
              userProfile={userProfile}
              clients={clients}
              cases={cases}
              drafts={drafts}
              agentTrainings={agentTrainings}
              onNavigate={setActiveTab}
              onRefresh={() => loadFirmWorkspace(activeFirm.id, firebaseUser.uid)}
              onSendToEditor={(seed) => {
                setEditorSeed(seed);
                setActiveTab('editor');
              }}
            />
          )}

          {(activeTab === 'fee_management' ||
            activeTab === 'expenses' ||
            activeTab === 'court_fees') && (
            <FinanceHubView
              initialSubTab={
                activeTab === 'expenses'
                  ? 'expenses'
                  : activeTab === 'court_fees'
                  ? 'court_fees'
                  : 'fees'
              }
              firm={activeFirm}
              currentMember={currentMember}
              clients={clients}
              cases={cases}
              agreements={feeAgreements}
              payments={feePayments}
              portalAlerts={portalAlerts}
              onRefresh={() => loadFirmWorkspace(activeFirm.id, firebaseUser.uid)}
              onOpenClientPortal={() => setActiveTab('client_portal')}
            />
          )}
          </Suspense>
        </main>

        {globalSearchOpen && (
          <Suspense fallback={null}>
            <GlobalSearchModal
              isOpen={globalSearchOpen}
              onClose={() => setGlobalSearchOpen(false)}
              cases={cases}
              clients={clients}
              drafts={drafts}
              poas={powersOfAttorney}
              feeAgreements={feeAgreements}
              appointments={appointments}
              hearings={caseSchedules.hearings}
              customLaws={customLaws}
              onNavigateTab={(tab) => setActiveTab(tab)}
              onSelectResult={(item) => {
                if (item.caseId) {
                  setCaseHealthFilterJump('all');
                  setSelectedCaseForJump(item.caseId);
                }
                if (item.draftId) {
                  const found = drafts.find((d) => d.id === item.draftId);
                  if (found) {
                    setEditorSeed({
                      title: found.title,
                      content: found.content,
                      caseId: found.caseId,
                      citations: found.citations,
                    });
                  }
                }
                setActiveTab(item.targetTab);
              }}
            />
          </Suspense>
        )}

        <QuickProfilePinModal
          isOpen={quickProfileOpen}
          initialTab={quickProfileTab}
          onClose={() => setQuickProfileOpen(false)}
          firm={activeFirm}
          currentMember={currentMember}
          userProfile={userProfile}
          members={members}
          onProfileUpdated={setUserProfile}
          onMemberUpdated={handleMemberUpdated}
          onMfaVerified={() => setMfaVerified(true)}
        />

        {/* Mobile Quick Actions Popup Menu */}
        {showMobileQuickMenu && (
          <div className="fixed inset-0 z-50 lg:hidden flex flex-col justify-end no-print">
            <div
              className="absolute inset-0 bg-[#0b111b]/55 backdrop-blur-xs"
              onClick={() => setShowMobileQuickMenu(false)}
            />
            <div className="relative bg-white dark:bg-[#111a26] border-t border-slate-200 dark:border-[#1f2b3d] rounded-t-2xl p-5 space-y-4 shadow-2xl">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-[#1f2b3d]">
                <div className="flex items-center gap-2">
                  <Zap className="w-4 h-4 text-[#9e6f21] dark:text-[#d4a14d]" />
                  <h3 className="text-sm font-bold text-[#0f1d2e] dark:text-slate-100">
                    إجراءات سريعة
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowMobileQuickMenu(false)}
                  className="p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setCaseHealthFilterJump('all');
                    setSelectedCaseForJump(null);
                    setActiveTab('cases');
                    setShowMobileQuickMenu(false);
                  }}
                  className="p-3.5 bg-[#f4f5f7] dark:bg-[#0d1520] border border-slate-200 dark:border-[#1f2b3d] rounded-xl flex flex-col items-center text-center gap-2 text-[#0f1d2e] dark:text-slate-100 hover:border-[#9e6f21]/60 transition-colors"
                >
                  <Briefcase className="w-5 h-5 text-[#9e6f21] dark:text-[#d4a14d]" />
                  <span className="font-bold">قضية جديدة</span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    تسجيل ملف ومتابعة جلساته
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setEditorSeed(null);
                    setActiveTab('editor');
                    setShowMobileQuickMenu(false);
                  }}
                  className="p-3.5 bg-[#f4f5f7] dark:bg-[#0d1520] border border-slate-200 dark:border-[#1f2b3d] rounded-xl flex flex-col items-center text-center gap-2 text-[#0f1d2e] dark:text-slate-100 hover:border-[#9e6f21]/60 transition-colors"
                >
                  <FilePenLine className="w-5 h-5 text-[#9e6f21] dark:text-[#d4a14d]" />
                  <span className="font-bold">مذكرة أو عريضة</span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    صياغة رسمية في الاستوديو
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('calendar');
                    setShowMobileQuickMenu(false);
                  }}
                  className="p-3.5 bg-[#f4f5f7] dark:bg-[#0d1520] border border-slate-200 dark:border-[#1f2b3d] rounded-xl flex flex-col items-center text-center gap-2 text-[#0f1d2e] dark:text-slate-100 hover:border-[#9e6f21]/60 transition-colors"
                >
                  <CalendarDays className="w-5 h-5 text-[#9e6f21] dark:text-[#d4a14d]" />
                  <span className="font-bold">جلسة / موعد</span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    جدولة وتنبيه واتساب
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('consultations');
                    setShowMobileQuickMenu(false);
                  }}
                  className="p-3.5 bg-[#f4f5f7] dark:bg-[#0d1520] border border-slate-200 dark:border-[#1f2b3d] rounded-xl flex flex-col items-center text-center gap-2 text-[#0f1d2e] dark:text-slate-100 hover:border-[#9e6f21]/60 transition-colors"
                >
                  <Library className="w-5 h-5 text-[#9e6f21] dark:text-[#d4a14d]" />
                  <span className="font-bold">استشارة وبحث</span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    المعرفة القانونية والسوابق
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Mobile Thumb-Zone Bottom Tab Bar */}
        <nav
          aria-label="التنقل السريع للهاتف واختصارات الإجراءات"
          className="fixed bottom-0 left-0 right-0 z-40 lg:hidden bg-white/95 dark:bg-[#111a26]/95 backdrop-blur-md border-t border-slate-200 dark:border-[#1f2b3d] pb-safe no-print"
        >
          <div className="grid grid-cols-5 h-14 relative">
            <button
              type="button"
              title="الرئيسية ومؤشرات المكتب"
              onClick={() => setActiveTab('dashboard')}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
                activeTab === 'dashboard'
                  ? 'text-[#0f2137] dark:text-[#d4a14d] font-bold'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <LayoutDashboard className="w-5 h-5" />
              <span>الرئيسية</span>
            </button>
            <button
              type="button"
              title="إدارة القضايا ومتابعة الجلسات"
              onClick={() => {
                setCaseHealthFilterJump('all');
                setSelectedCaseForJump(null);
                setActiveTab('cases');
              }}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
                activeTab === 'cases'
                  ? 'text-[#0f2137] dark:text-[#d4a14d] font-bold'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Briefcase className="w-5 h-5" />
              <span>القضايا</span>
            </button>
            {/* Central Quick Actions Button */}
            <div className="flex items-center justify-center -mt-3">
              <button
                type="button"
                title="إجراءات سريعة"
                onClick={() => setShowMobileQuickMenu((prev) => !prev)}
                className="w-12 h-12 bg-[#0f2137] hover:bg-[#17304f] dark:bg-[#b88635] dark:hover:bg-[#a17329] text-white rounded-full shadow-lg flex items-center justify-center transition-transform active:scale-95 ring-4 ring-[#f4f5f7] dark:ring-[#0a1019]"
              >
                <Zap className="w-5 h-5" />
              </button>
            </div>
            <button
              type="button"
              title="استوديو الصياغة والعرائض والعقود"
              onClick={() => setActiveTab('editor')}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
                activeHubParentTab === 'editor'
                  ? 'text-[#0f2137] dark:text-[#d4a14d] font-bold'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <FilePenLine className="w-5 h-5" />
              <span>الصياغة</span>
            </button>
            <button
              type="button"
              title="القائمة والإعدادات والمزيد"
              onClick={() => setMobileMenuOpen(true)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
                mobileMenuOpen
                  ? 'text-[#0f2137] dark:text-[#d4a14d] font-bold'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Menu className="w-5 h-5" />
              <span>المزيد</span>
            </button>
          </div>
        </nav>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <UiPreferencesProvider>
      <ErrorBoundary>
        <AppWorkspace />
      </ErrorBoundary>
    </UiPreferencesProvider>
  );
}
