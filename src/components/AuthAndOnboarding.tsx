import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  KeyRound,
  Mail,
  MailCheck,
  RefreshCw,
  Scale,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import {
  browserPopupRedirectResolver,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import { auth, basicGoogleProvider } from '../lib/firebase.ts';
import {
  acceptFirmInvite,
  createLawFirm,
  sha256Hex,
} from '../services/firmService.ts';
import type { FirmInvite, UserProfile } from '../types/legal.ts';
import { ROLE_LABELS_AR } from '../types/legal.ts';
import { AppearanceControls } from './AppearanceControls.tsx';

function formatAuthErrorAr(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('popup-blocked')) {
    return 'تم حظر نافذة تسجيل الدخول المنبثقة من المتصفح. يرجى السماح بالنوافذ المنبثقة لهذا الموقع أو استخدام البريد وكلمة المرور.';
  }
  if (raw.includes('popup-closed-by-user') || raw.includes('cancelled-popup-request')) {
    return 'تم إغلاق نافذة تسجيل الدخول قبل إتمام المصادقة. يرجى المحاولة مرة أخرى.';
  }
  if (raw.includes('web-storage-unsupported')) {
    return 'المتصفح يمنع تخزين الجلسات داخل الإطار الحالي. يرجى تفعيل ملفات تعريف الارتباط أو فتح التطبيق في نافذة مستقلة.';
  }
  if (raw.includes('Pending promise was never set') || raw.includes('internal-error')) {
    return 'حدث تعارض مؤقت أثناء فتح نافذة المصادقة. يرجى الضغط على زر الدخول مرة أخرى.';
  }
  if (raw.includes('unauthorized-domain')) {
    return 'هذا النطاق غير مضاف في قائمة النطاقات المصرح بها في إعدادات Firebase Authentication.';
  }
  if (raw.includes('email-already-in-use')) {
    return 'هذا البريد الإلكتروني مسجل مسبقاً. انتقل إلى تبويب «تسجيل الدخول» أو استخدم «نسيت كلمة المرور؟».';
  }
  if (
    raw.includes('invalid-credential') ||
    raw.includes('wrong-password') ||
    raw.includes('user-not-found')
  ) {
    return 'البريد الإلكتروني أو كلمة المرور غير صحيحة. تأكد من البيانات أو أنشئ حساباً جديداً.';
  }
  if (raw.includes('weak-password')) {
    return 'كلمة المرور ضعيفة. يرجى استخدام 6 أحرف أو أرقام على الأقل.';
  }
  if (raw.includes('invalid-email')) {
    return 'صيغة البريد الإلكتروني غير صحيحة.';
  }
  if (raw.includes('too-many-requests')) {
    return 'تم تجاوز عدد المحاولات المسموح بها مؤقتاً. يرجى الانتظار بضع دقائق ثم المحاولة مجدداً.';
  }
  if (raw.includes('operation-not-allowed')) {
    return 'طريقة الدخول بالبريد الإلكتروني وكلمة المرور غير مفعّلة حالياً في إعدادات Firebase Authentication. يرجى تفعيلها من لوحة Firebase أو استخدام حساب Google.';
  }
  if (raw.includes('network-request-failed')) {
    return 'تعذر الاتصال بخادم المصادقة. تحقق من اتصال الإنترنت ثم أعد المحاولة.';
  }
  return `تعذر تسجيل الدخول: ${raw}`;
}

interface SignInScreenProps {
  externalError?: string;
  onError: (msg: string) => void;
}

export const SignInScreen: React.FC<SignInScreenProps> = ({ externalError = '', onError }) => {
  const [authTab, setAuthTab] = useState<'login' | 'signup' | 'reset'>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [localError, setLocalError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const inFlightRef = useRef(false);

  useEffect(() => {
    const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
      const msg =
        event.reason instanceof Error ? event.reason.message : String(event.reason ?? '');
      if (msg.includes('Pending promise was never set')) {
        event.preventDefault();
        inFlightRef.current = false;
        setLoading(false);
        if (!auth.currentUser) {
          const friendly = formatAuthErrorAr(event.reason);
          setLocalError(friendly);
          onError(friendly);
        }
      }
    };
    window.addEventListener('unhandledrejection', handleUnhandledRejection);
    return () => window.removeEventListener('unhandledrejection', handleUnhandledRejection);
  }, [onError]);

  const clearFeedback = () => {
    setLocalError('');
    setSuccessMsg('');
    onError('');
  };

  const handleGoogleSignIn = async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setLoading(true);
    clearFeedback();
    try {
      await signInWithPopup(auth, basicGoogleProvider, browserPopupRedirectResolver);
    } catch (err) {
      const msg = formatAuthErrorAr(err);
      setLocalError(msg);
      onError(msg);
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  };

  const handleEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inFlightRef.current) return;
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      setLocalError('يرجى إدخال البريد الإلكتروني وكلمة المرور.');
      return;
    }
    inFlightRef.current = true;
    setLoading(true);
    clearFeedback();
    try {
      await signInWithEmailAndPassword(auth, cleanEmail, password);
    } catch (err) {
      const msg = formatAuthErrorAr(err);
      setLocalError(msg);
      onError(msg);
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  };

  const handleEmailSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inFlightRef.current) return;
    const cleanName = fullName.trim();
    const cleanEmail = email.trim().toLowerCase();
    if (cleanName.length < 2) {
      setLocalError('يرجى إدخال الاسم الكامل (حرفين على الأقل).');
      return;
    }
    if (!cleanEmail || password.length < 6) {
      setLocalError('يرجى إدخال بريد إلكتروني صحيح وكلمة مرور من 6 أحرف على الأقل.');
      return;
    }
    if (password !== confirmPassword) {
      setLocalError('تأكيد كلمة المرور غير مطابق.');
      return;
    }

    inFlightRef.current = true;
    setLoading(true);
    clearFeedback();
    try {
      const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
      await updateProfile(cred.user, { displayName: cleanName });
      await sendEmailVerification(cred.user);
      setSuccessMsg('تم إنشاء حسابك وإرسال رابط تفعيل إلى بريدك الإلكتروني.');
    } catch (err) {
      const msg = formatAuthErrorAr(err);
      setLocalError(msg);
      onError(msg);
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inFlightRef.current) return;
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setLocalError('يرجى إدخال بريدك الإلكتروني أولاً.');
      return;
    }
    inFlightRef.current = true;
    setLoading(true);
    clearFeedback();
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
      setSuccessMsg('تم إرسال رابط إعادة تعيين كلمة المرور إلى بريدك الإلكتروني. تحقق من صندوق الوارد والرسائل غير المرغوب فيها.');
    } catch (err) {
      const msg = formatAuthErrorAr(err);
      setLocalError(msg);
      onError(msg);
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  };

  const displayError = localError || externalError;

  return (
    <div
      dir="rtl"
      className="min-h-screen bg-[#F8F7F4] dark:bg-slate-950 flex flex-col items-center justify-center p-6 text-slate-900 dark:text-slate-100 transition-colors"
    >
      <div className="max-w-4xl w-full flex justify-end mb-3">
        <AppearanceControls />
      </div>
      <div className="max-w-4xl w-full grid grid-cols-1 md:grid-cols-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm">
        <div className="p-8 md:p-10 flex flex-col justify-between bg-[#0f2137] dark:bg-slate-950 text-white border-b md:border-b-0 md:border-l border-[#9e6f21]/30">
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <Scale className="w-7 h-7 text-[#d4a14d]" />
              <span className="text-lg font-bold tracking-tight">المحامي الشاطر</span>
            </div>
            <h1 className="text-2xl md:text-3xl font-bold leading-snug text-balance">
              منصة العمل القانوني الذكية للمحامين ومكاتب المحاماة في الجمهورية اليمنية
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              مفتوحة لجميع المحامين ومكاتب المحاماة: أنشئ حسابك الخاص، أسّس مساحة عمل معزولة لمكتبك أو انضم عبر دعوة رسمية، واستفد من المكتبة القانونية والمحرر الذكي وبوابة الموكلين المشفرة.
            </p>
          </div>
          <div className="pt-8 border-t border-white/10 space-y-2 text-xs text-slate-300">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#d4a14d] shrink-0" />
              <span>عزل كامل لبيانات كل مكتب محاماة وصلاحيات دقيقة للأدوار</span>
            </div>
            <p className="text-slate-400">
              كافة المخرجات الذكية تظل مسودات استرشادية ولا تُعتمد إلا بقرار المحامي وتوقيعه.
            </p>
          </div>
        </div>

        <div className="p-7 md:p-9 flex flex-col justify-center space-y-5">
          <div className="space-y-1.5">
            <h2 className="text-xl font-bold text-[#0f2137] dark:text-slate-100">
              {authTab === 'login'
                ? 'تسجيل الدخول إلى المنصة'
                : authTab === 'signup'
                  ? 'إنشاء حساب مستخدم جديد'
                  : 'استعادة كلمة المرور'}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {authTab === 'login'
                ? 'متاح لأي مستخدم عبر حساب Google أو البريد الإلكتروني وكلمة المرور.'
                : authTab === 'signup'
                  ? 'سجّل حساباً خاصاً بك ثم أسّس مكتبك الجديد أو انضم بدعوة قائمة.'
                  : 'أدخل بريدك الإلكتروني المسجّل لإرسال رابط إعادة تعيين كلمة المرور.'}
            </p>
          </div>

          {/* Google Identity Sign-In */}
          <button
            type="button"
            disabled={loading}
            onClick={handleGoogleSignIn}
            className="w-full py-2.5 px-4 bg-[#0f2137] hover:bg-[#17304f] dark:bg-[#9e6f21] dark:hover:bg-[#875e1c] disabled:opacity-60 text-white text-sm font-bold rounded-xl transition-colors flex items-center justify-center gap-2.5 whitespace-nowrap"
          >
            <span>{loading ? 'جارٍ التحقق...' : 'المتابعة السريعة بحساب Google'}</span>
            <ArrowLeft className="w-4 h-4" />
          </button>

          <div className="relative flex items-center py-0.5">
            <div className="flex-1 border-t border-slate-200 dark:border-slate-800" />
            <span className="px-3 text-[11px] font-medium text-slate-400">أو عبر البريد الإلكتروني</span>
            <div className="flex-1 border-t border-slate-200 dark:border-slate-800" />
          </div>

          {/* Email Auth Mode Tabs */}
          <div className="flex items-center gap-1 border-b border-slate-200 dark:border-slate-800 text-xs">
            <button
              type="button"
              onClick={() => {
                setAuthTab('login');
                clearFeedback();
              }}
              className={`px-3 py-2 font-bold border-b-2 whitespace-nowrap transition-colors ${
                authTab === 'login'
                  ? 'border-[#9e6f21] text-[#0f2137] dark:text-[#d4a14d]'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              تسجيل الدخول
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthTab('signup');
                clearFeedback();
              }}
              className={`px-3 py-2 font-bold border-b-2 whitespace-nowrap transition-colors ${
                authTab === 'signup'
                  ? 'border-[#9e6f21] text-[#0f2137] dark:text-[#d4a14d]'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              حساب جديد
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthTab('reset');
                clearFeedback();
              }}
              className={`px-3 py-2 font-bold border-b-2 whitespace-nowrap transition-colors ${
                authTab === 'reset'
                  ? 'border-[#9e6f21] text-[#0f2137] dark:text-[#d4a14d]'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              نسيت كلمة المرور؟
            </button>
          </div>

          {displayError && (
            <div className="p-3 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 rounded-xl leading-relaxed">
              {displayError}
            </div>
          )}

          {successMsg && (
            <div className="p-3 text-xs text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl leading-relaxed flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}

          {authTab === 'login' && (
            <form onSubmit={handleEmailSignIn} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  البريد الإلكتروني
                </label>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  dir="ltr"
                  className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#9e6f21]"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  كلمة المرور
                </label>
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  dir="ltr"
                  className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#9e6f21]"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 border border-[#0f2137] dark:border-[#d4a14d] text-[#0f2137] dark:text-[#d4a14d] hover:bg-[#0f2137]/5 dark:hover:bg-[#d4a14d]/10 disabled:opacity-60 text-sm font-bold rounded-xl transition-colors flex items-center justify-center gap-2"
              >
                <Mail className="w-4 h-4" />
                <span>{loading ? 'جارٍ تسجيل الدخول...' : 'دخول بالبريد الإلكتروني'}</span>
              </button>
            </form>
          )}

          {authTab === 'signup' && (
            <form onSubmit={handleEmailSignUp} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  الاسم الكامل
                </label>
                <input
                  type="text"
                  required
                  autoComplete="name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="الأستاذ / المحامي..."
                  className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#9e6f21]"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  البريد الإلكتروني
                </label>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  dir="ltr"
                  className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#9e6f21]"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    كلمة المرور
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="6 أحرف فأكثر"
                    dir="ltr"
                    className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#9e6f21]"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    تأكيد كلمة المرور
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="أعد كتابتها"
                    dir="ltr"
                    className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#9e6f21]"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 border border-[#0f2137] dark:border-[#d4a14d] text-[#0f2137] dark:text-[#d4a14d] hover:bg-[#0f2137]/5 dark:hover:bg-[#d4a14d]/10 disabled:opacity-60 text-sm font-bold rounded-xl transition-colors flex items-center justify-center gap-2"
              >
                <UserPlus className="w-4 h-4" />
                <span>{loading ? 'جارٍ إنشاء الحساب...' : 'إنشاء حساب وإرسال رابط التفعيل'}</span>
              </button>
            </form>
          )}

          {authTab === 'reset' && (
            <form onSubmit={handleResetPassword} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  البريد الإلكتروني المسجّل
                </label>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  dir="ltr"
                  className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#9e6f21]"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 border border-[#0f2137] dark:border-[#d4a14d] text-[#0f2137] dark:text-[#d4a14d] hover:bg-[#0f2137]/5 dark:hover:bg-[#d4a14d]/10 disabled:opacity-60 text-sm font-bold rounded-xl transition-colors flex items-center justify-center gap-2"
              >
                <Mail className="w-4 h-4" />
                <span>{loading ? 'جارٍ الإرسال...' : 'إرسال رابط إعادة التعيين'}</span>
              </button>
            </form>
          )}

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
            الحماية المطبقة: تحقق من البريد الإلكتروني · عزل كامل لكل مكتب · سجل تدقيق أمني · MFA اختياري
          </div>
        </div>
      </div>
    </div>
  );
};

interface EmailVerificationGateProps {
  email: string;
  onRefreshVerification: () => Promise<boolean>;
  onSignOut: () => void;
}

export const EmailVerificationGate: React.FC<EmailVerificationGateProps> = ({
  email,
  onRefreshVerification,
  onSignOut,
}) => {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const handleResend = async () => {
    if (!auth.currentUser) return;
    setBusy(true);
    setMsg('');
    setErr('');
    try {
      await sendEmailVerification(auth.currentUser);
      setMsg('تم إعادة إرسال رابط التفعيل إلى بريدك الإلكتروني بنجاح.');
    } catch (e) {
      setErr(formatAuthErrorAr(e));
    } finally {
      setBusy(false);
    }
  };

  const handleCheck = async () => {
    setBusy(true);
    setMsg('');
    setErr('');
    try {
      const verified = await onRefreshVerification();
      if (!verified) {
        setErr('لم يتم تفعيل البريد الإلكتروني بعد. يرجى فتح رابط التفعيل في بريدك ثم الضغط مجدداً.');
      }
    } catch (e) {
      setErr(formatAuthErrorAr(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      dir="rtl"
      className="min-h-screen bg-[#F8F7F4] dark:bg-slate-950 flex flex-col items-center justify-center p-6 text-slate-900 dark:text-slate-100 transition-colors"
    >
      <div className="max-w-md w-full flex justify-end mb-3">
        <AppearanceControls />
      </div>
      <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 space-y-5 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-[#9e6f21]/10 text-[#9e6f21] dark:text-[#d4a14d] flex items-center justify-center shrink-0">
            <MailCheck className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-lg font-extrabold text-[#0f2137] dark:text-white">
              تفعيل البريد الإلكتروني
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              خطوة أمان سريعة لحماية حسابك ومكتبك
            </p>
          </div>
        </div>

        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
          أرسلنا رابط تفعيل إلى البريد الإلكتروني:{' '}
          <strong dir="ltr" className="font-mono-num text-[#0f2137] dark:text-[#d4a14d]">
            {email}
          </strong>
          . يرجى فتح الرسالة والضغط على رابط التفعيل (وتحقق من مجلد الرسائل غير المرغوب فيها إن لم تجدها)، ثم اضغط «تحققت من بريدي».
        </p>

        {err && (
          <div className="p-3 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-xl">
            {err}
          </div>
        )}
        {msg && (
          <div className="p-3 text-xs text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl">
            {msg}
          </div>
        )}

        <div className="space-y-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={handleCheck}
            className="w-full py-2.5 px-4 text-sm font-bold bg-[#0f2137] hover:bg-[#17304f] dark:bg-[#9e6f21] dark:hover:bg-[#875e1c] text-white rounded-xl inline-flex items-center justify-center gap-2 disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />
            <span>تحققت من بريدي — متابعة الدخول</span>
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleResend}
              className="flex-1 py-2 px-3 text-xs font-bold border border-slate-300 dark:border-slate-700 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60"
            >
              إعادة إرسال رابط التفعيل
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="py-2 px-4 text-xs font-bold text-slate-600 dark:text-slate-300 border border-slate-300 dark:border-slate-700 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              خروج
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};


interface FirmOnboardingProps {
  uid: string;
  email: string;
  displayName: string;
  pendingInvites: FirmInvite[];
  onFirmReady: (firmId: string) => void;
  onSignOut: () => void;
}

export const FirmOnboarding: React.FC<FirmOnboardingProps> = ({
  uid,
  email,
  displayName,
  pendingInvites,
  onFirmReady,
  onSignOut,
}) => {
  const [mode, setMode] = useState<'create' | 'join'>(
    pendingInvites.length > 0 ? 'join' : 'create'
  );
  const [firmName, setFirmName] = useState('');
  const [city, setCity] = useState('صنعاء');
  const [licenseNumber, setLicenseNumber] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [inviteCode, setInviteCode] = useState(pendingInvites[0]?.inviteCode ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleCreateFirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (firmName.trim().length < 2 || city.trim().length < 2) {
      setError('يرجى إدخال اسم مكتب محاماة والمدينة (حرفين على الأقل لكل حقل).');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const firm = await createLawFirm({
        ownerUid: uid,
        ownerEmail: email,
        ownerName: displayName,
        firmName,
        city,
        licenseNumber,
        phone,
        address,
      });
      onFirmReady(firm.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إنشاء المكتب.');
    } finally {
      setBusy(false);
    }
  };

  const handleJoinInvite = async (codeToUse: string) => {
    if (!codeToUse.trim()) {
      setError('يرجى إدخال رمز الدعوة.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const firmId = await acceptFirmInvite({
        inviteCode: codeToUse.trim(),
        uid,
        email,
        displayName,
      });
      onFirmReady(firmId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر قبول الدعوة.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div dir="rtl" className="min-h-screen bg-[#F8F7F4] dark:bg-slate-950 py-10 px-4 text-slate-900 dark:text-slate-100 transition-colors">
      <div className="max-w-2xl mx-auto flex justify-end mb-3">
        <AppearanceControls />
      </div>
      <div className="max-w-2xl mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 space-y-6">
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">تهيئة مساحة العمل القانونية</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              مرحباً {displayName} · {email}
            </p>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            تسجيل الخروج
          </button>
        </div>

        <div className="flex items-center gap-2 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit">
          <button
            type="button"
            onClick={() => setMode('create')}
            className={`px-4 py-2 text-xs font-medium rounded-md transition-colors flex items-center gap-2 whitespace-nowrap ${
              mode === 'create'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <Building2 className="w-4 h-4" />
            <span>تأسيس مكتب محاماة جديد</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('join')}
            className={`px-4 py-2 text-xs font-medium rounded-md transition-colors flex items-center gap-2 whitespace-nowrap ${
              mode === 'join'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <KeyRound className="w-4 h-4" />
            <span>الانضمام بدعوة مكتب</span>
          </button>
        </div>

        {error && (
          <div className="p-3 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 rounded-lg">
            {error}
          </div>
        )}

        {mode === 'create' ? (
          <form onSubmit={handleCreateFirm} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  اسم مكتب المحاماة *
                </label>
                <input
                  type="text"
                  required
                  value={firmName}
                  onChange={(e) => setFirmName(e.target.value)}
                  placeholder="مثال: مكتب العدالة للمحاماة والاستشارات"
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-amber-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">المدينة / المحافظة *</label>
                <input
                  type="text"
                  required
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="صنعاء / عدن / تعز / حضرموت..."
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-amber-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">رقم القيد النقابي</label>
                <input
                  type="text"
                  value={licenseNumber}
                  onChange={(e) => setLicenseNumber(e.target.value)}
                  placeholder="اختياري"
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-amber-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">رقم الهاتف</label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="77xxxxxxx"
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-amber-500"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">العنوان</label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="الشارع، المبنى، الدور..."
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-amber-500"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="px-5 py-2.5 text-sm font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600 disabled:opacity-60 transition-colors"
            >
              {busy ? 'جارٍ تأسيس المكتب...' : 'تأسيس المكتب والدخول بصلاحية مالك المكتب'}
            </button>
          </form>
        ) : (
          <div className="space-y-4">
            {pendingInvites.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300">دعوات معلقة لحسابك:</p>
                {pendingInvites.map((inv) => (
                  <div
                    key={inv.inviteCode}
                    className="flex items-center justify-between p-3 border border-slate-200 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-slate-800/70"
                  >
                    <div className="text-xs space-y-0.5">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">{inv.firmName}</p>
                      <p className="text-slate-600 dark:text-slate-400">
                        الدور المقترح: {ROLE_LABELS_AR[inv.role]} · الرمز:{' '}
                        <span className="font-mono-num">{inv.inviteCode}</span>
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleJoinInvite(inv.inviteCode)}
                      className="px-3 py-1.5 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600"
                    >
                      قبول وانضمام
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2 pt-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                أو أدخل رمز الدعوة يدوياً:
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  placeholder="INV_XXXXXXXX"
                  className="flex-1 px-3 py-2 text-sm font-mono-num bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-amber-500"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleJoinInvite(inviteCode)}
                  className="px-4 py-2 text-sm font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600 whitespace-nowrap"
                >
                  انضمام للمكتب
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

interface MfaGateProps {
  profile: UserProfile;
  onVerified: () => void;
  onSignOut: () => void;
}

export const MfaGate: React.FC<MfaGateProps> = ({ profile, onVerified, onSignOut }) => {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');

  const handleCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    const hashed = await sha256Hex(`${profile.uid}:${pin.trim()}`);
    if (hashed === profile.mfaPinHash) {
      onVerified();
    } else {
      setError('رمز التحقق الثنائي (MFA) غير صحيح.');
    }
  };

  return (
    <div dir="rtl" className="min-h-screen bg-[#F8F7F4] dark:bg-slate-950 flex flex-col items-center justify-center p-6 text-slate-900 dark:text-slate-100 transition-colors">
      <div className="max-w-md w-full flex justify-end mb-3">
        <AppearanceControls />
      </div>
      <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 space-y-5">
        <div className="flex items-center gap-3">
          <ShieldCheck className="w-6 h-6 text-amber-800 dark:text-amber-400" />
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">التحقق الثنائي لحماية المكتب (MFA)</h1>
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-400">
          تم تفعيل رمز الحماية الثنائي لحساب ({profile.email}). أدخل رمز PIN الخاص بك للمتابعة.
        </p>
        {error && (
          <div className="p-2.5 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 rounded-lg">
            {error}
          </div>
        )}
        <form onSubmit={handleCheck} className="space-y-4">
          <input
            type="password"
            inputMode="numeric"
            required
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            placeholder="أدخل رمز PIN المكون من 4 إلى 8 أرقام"
            className="w-full px-3 py-2 text-sm font-mono-num bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-amber-500"
          />
          <div className="flex items-center justify-between gap-3">
            <button
              type="submit"
              className="flex-1 py-2.5 px-4 text-sm font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600"
            >
              تأكيد الدخول
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="py-2.5 px-4 text-sm font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              خروج
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
