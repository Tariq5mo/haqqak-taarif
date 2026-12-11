import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, KeyRound, Lock, ShieldCheck, UserCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { ApiError } from '../lib/api';

const QUICK_DEMO_USERS = [
  { badge: 'TRF-1042', role: 'ضابط ميداني (أمدرمان)', color: 'bg-emerald-50 border-emerald-300 text-emerald-950' },
  { badge: 'ADM-0001', role: 'مدير النظام (العمليات)', color: 'bg-slate-100 border-slate-300 text-slate-900' },
  { badge: 'AUD-0001', role: 'مراقب تدقيق (قراءة فقط)', color: 'bg-amber-50 border-amber-300 text-amber-950' },
];

export const StaffLoginPage: React.FC = () => {
  const { user, login } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [badgeNumber, setBadgeNumber] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      navigate(user.role === 'OFFICER' ? '/officer' : '/admin', { replace: true });
    }
  }, [user, navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const loggedIn = await login(badgeNumber, password);
      toast.success(`مرحباً ${loggedIn.fullName}`);
      navigate(loggedIn.role === 'OFFICER' ? '/officer' : '/admin', {
        replace: true,
      });
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'تعذر تسجيل الدخول. يرجى التحقق من البيانات.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const fillDemoAccount = (badge: string) => {
    setBadgeNumber(badge);
    setPassword('Pass@1234');
    setError(null);
  };

  return (
    <div className="mx-auto max-w-md space-y-6 py-4">
      <div className="rounded-3xl border border-slate-200 bg-white p-7 shadow-lg">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#0F172A] text-white shadow">
            <Lock className="h-7 w-7 text-emerald-400" />
          </div>
          <h1 className="text-2xl font-extrabold text-slate-900">بوابة دخول الموظفين</h1>
          <p className="mt-1 text-xs font-semibold text-slate-500">
            خاصة بضباط المرور الميدانيين والإدارة وهيئة الرقابة والتدقيق
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="staff-badge"
              className="mb-1.5 block text-sm font-bold text-slate-800"
            >
              الرقم الوظيفي (Badge Number)
            </label>
            <input
              id="staff-badge"
              type="text"
              dir="ltr"
              value={badgeNumber}
              onChange={(e) => setBadgeNumber(e.target.value)}
              placeholder="TRF-1042"
              className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-4 text-left font-mono text-base font-bold text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
              required
            />
          </div>

          <div>
            <label
              htmlFor="staff-password"
              className="mb-1.5 block text-sm font-bold text-slate-800"
            >
              كلمة المرور
            </label>
            <input
              id="staff-password"
              type="password"
              dir="ltr"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-4 text-left text-base font-bold text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
              required
            />
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-red-300 bg-red-50 p-3.5 text-sm font-bold text-red-900"
            >
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-700" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-[#0F172A] px-6 py-3 text-base font-extrabold text-white shadow hover:bg-slate-800 disabled:opacity-60 transition"
          >
            <ShieldCheck className="h-5 w-5 text-emerald-400" />
            <span>{submitting ? 'جاري التحقق...' : 'تسجيل الدخول'}</span>
          </button>
        </form>
      </div>

      {/* Demo Quick-Login Helper */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-3 flex items-center gap-2 text-xs font-extrabold text-slate-700">
          <KeyRound className="h-4 w-4 text-amber-600" />
          <span>حسابات العرض التجريبية (كلمة المرور للجميع: Pass@1234)</span>
        </div>

        <div className="space-y-2">
          {QUICK_DEMO_USERS.map((acct) => (
            <button
              key={acct.badge}
              type="button"
              onClick={() => fillDemoAccount(acct.badge)}
              className={`flex min-h-[44px] w-full items-center justify-between rounded-xl border px-3.5 py-2 text-right transition hover:opacity-90 ${acct.color}`}
            >
              <div className="flex items-center gap-2">
                <UserCheck className="h-4 w-4 shrink-0" />
                <span className="text-xs font-extrabold">{acct.role}</span>
              </div>
              <span dir="ltr" className="font-mono text-xs font-extrabold">
                {acct.badge}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
