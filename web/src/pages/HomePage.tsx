import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  BadgeCheck,
  BookOpen,
  ChevronDown,
  ChevronUp,
  FileWarning,
  Lock,
  Search,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { ApiError, api } from '../lib/api';
import { normalizePlate, normalizeReferenceCode } from '../lib/normalizePlate';

const DEMO_CASES = [
  {
    ref: 'HT-2026-100001',
    plate: 'خ3-48291',
    label: 'مخالفة مدفوعة (مع إيصال QR واعتراض مفتوح)',
    badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  },
  {
    ref: 'HT-2026-100002',
    plate: 'خ4-11220',
    label: 'مخالفة غير مدفوعة (جاهزة لمحاكي الدفع)',
    badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
  },
  {
    ref: 'HT-2026-100003',
    plate: 'خ2-77890',
    label: 'مخالفة محالة للمحكمة (لا تُسدَّد فورياً)',
    badgeClass: 'bg-red-100 text-red-900 border-red-300',
  },
];

export const HomePage: React.FC = () => {
  const navigate = useNavigate();
  const [referenceCode, setReferenceCode] = useState('');
  const [plateNumber, setPlateNumber] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [demoOpen, setDemoOpen] = useState(false);

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const cleanRef = normalizeReferenceCode(referenceCode);
    const cleanPlate = normalizePlate(plateNumber);
    if (!cleanRef || !cleanPlate) {
      setErrorMessage('يرجى إدخال الرقم المرجعي للمخالفة ورقم اللوحة معاً.');
      return;
    }

    setLoading(true);
    try {
      const data = await api.public.lookupViolation(cleanRef, cleanPlate);
      navigate(
        `/pay?ref=${encodeURIComponent(data.referenceCode)}&plate=${encodeURIComponent(data.plateNumber)}`,
        { state: { preloadedViolation: data } },
      );
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage('تعذر الاستعلام عن المخالفة. يرجى المحاولة مرة أخرى.');
      }
    } finally {
      setLoading(false);
    }
  };

  const fillDemo = (ref: string, plate: string) => {
    setReferenceCode(ref);
    setPlateNumber(plate);
    setErrorMessage(null);
  };

  return (
    <div className="space-y-8">
      {/* Hero + Dual-Key Lookup */}
      <section className="overflow-hidden rounded-3xl border border-slate-200 bg-gradient-to-bl from-[#0F172A] via-slate-900 to-slate-800 text-white shadow-xl">
        <div className="grid gap-8 p-6 sm:p-10 lg:grid-cols-12 lg:items-center">
          <div className="space-y-5 lg:col-span-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-1 text-xs font-bold text-emerald-300">
              <ShieldCheck className="h-4 w-4" />
              <span>منصة الشفافية المرورية الرسمية</span>
            </div>

            <h1 className="text-3xl font-extrabold leading-tight sm:text-4xl">
              «حقك تعرف» — الرسوم الواضحة، السداد الآمن، والتحقق الفوري
            </h1>

            <p className="text-base leading-relaxed text-slate-300">
              تحقق من قيمة أي مخالفة مرورية مباشرة من التعريفة الرسمية المعتمدة من الخادم،
              وسدّد إلكترونياً برقم مرجعي موثق يمنع أي تلاعب أو خصم مزدوج، مع إيصال QR موقّع
              رقمياً ساري الحماية الميدانية لمدة 24 ساعة.
            </p>

            <div className="grid grid-cols-3 gap-3 pt-2 text-center sm:text-right">
              <div className="rounded-2xl border border-slate-700/80 bg-slate-800/60 p-3">
                <div className="text-sm font-extrabold text-emerald-400">تعريفة موحدة</div>
                <div className="mt-1 text-xs text-slate-300">محددة من الخادم فقط</div>
              </div>
              <div className="rounded-2xl border border-slate-700/80 bg-slate-800/60 p-3">
                <div className="text-sm font-extrabold text-emerald-400">سداد آمن</div>
                <div className="mt-1 text-xs text-slate-300">حماية ضد الخصم المزدوج</div>
              </div>
              <div className="rounded-2xl border border-slate-700/80 bg-slate-800/60 p-3">
                <div className="text-sm font-extrabold text-emerald-400">إيصال QR موقّع</div>
                <div className="mt-1 text-xs text-slate-300">تحقق فوري HMAC</div>
              </div>
            </div>
          </div>

          {/* Dual-Key Lookup Card */}
          <div className="lg:col-span-6">
            <div className="rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl">
              <div className="mb-4 flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white">
                  <Search className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-lg font-extrabold text-slate-900">
                    الاستعلام عن مخالفة وسدادها
                  </h2>
                  <p className="text-xs font-semibold text-slate-500">
                    لا يتطلب تسجيل دخول — أدخل الرقم المرجعي ورقم اللوحة معاً
                  </p>
                </div>
              </div>

              <form onSubmit={handleLookup} className="space-y-4">
                <div>
                  <label
                    htmlFor="lookup-ref"
                    className="mb-1.5 block text-sm font-bold text-slate-800"
                  >
                    الرقم المرجعي للمخالفة
                  </label>
                  <input
                    id="lookup-ref"
                    type="text"
                    dir="ltr"
                    value={referenceCode}
                    onChange={(e) => setReferenceCode(e.target.value)}
                    placeholder="HT-2026-100002"
                    className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-4 text-left font-mono text-base font-bold text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                    required
                  />
                </div>

                <div>
                  <label
                    htmlFor="lookup-plate"
                    className="mb-1.5 block text-sm font-bold text-slate-800"
                  >
                    رقم اللوحة
                  </label>
                  <input
                    id="lookup-plate"
                    type="text"
                    value={plateNumber}
                    onChange={(e) => setPlateNumber(e.target.value)}
                    placeholder="مثال: خ4-11220 أو خ٤-١١٢٢٠"
                    className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-4 text-base font-bold text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                    required
                  />
                </div>

                {errorMessage && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-xl border border-red-300 bg-red-50 p-3.5 text-sm font-bold text-red-900"
                  >
                    <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-700" />
                    <span>{errorMessage}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-6 py-3 text-base font-extrabold text-white shadow-md hover:bg-emerald-700 disabled:opacity-60 transition"
                >
                  <Search className="h-5 w-5" />
                  <span>{loading ? 'جاري البحث والتحقق...' : 'عرض تفاصيل المخالفة'}</span>
                </button>
              </form>
            </div>
          </div>
        </div>
      </section>

      {/* Quick Action Cards */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Link
          to="/tariffs"
          className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-slate-900 hover:shadow-md"
        >
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-slate-900 text-white group-hover:bg-emerald-600 transition">
            <BookOpen className="h-5 w-5" />
          </div>
          <h3 className="text-base font-extrabold text-slate-900">دليل الرسوم الرسمي</h3>
          <p className="mt-1 text-sm text-slate-600">
            استعرض اللائحة المعتمدة للملاكي والتجاري والمخالفات المحالة للمحكمة.
          </p>
        </Link>

        <Link
          to="/verify"
          className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-emerald-700 hover:shadow-md"
        >
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-600 text-white">
            <BadgeCheck className="h-5 w-5" />
          </div>
          <h3 className="text-base font-extrabold text-slate-900">التحقق من إيصال QR</h3>
          <p className="mt-1 text-sm text-slate-600">
            تحقق من صحة التوقيع الرقمي للإيصال ومدة الحماية الميدانية المتبقية.
          </p>
        </Link>

        <Link
          to="/disputes"
          className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-amber-600 hover:shadow-md"
        >
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-amber-600 text-white">
            <FileWarning className="h-5 w-5" />
          </div>
          <h3 className="text-base font-extrabold text-slate-900">الاعتراضات والمتابعة</h3>
          <p className="mt-1 text-sm text-slate-600">
            قدّم اعتراضاً رسمياً أو تابع حالة اعتراضك برمز التتبع واللوحة.
          </p>
        </Link>

        <Link
          to="/staff/login"
          className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-slate-900 hover:shadow-md"
        >
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-slate-800 text-white">
            <Lock className="h-5 w-5" />
          </div>
          <h3 className="text-base font-extrabold text-slate-900">بوابة الموظفين</h3>
          <p className="mt-1 text-sm text-slate-600">
            دخول ضباط المرور الميدانيين والإدارة ولجنة التدقيق والمراقبة.
          </p>
        </Link>
      </section>

      {/* Collapsible Demo Helper Footer */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <button
          type="button"
          onClick={() => setDemoOpen((prev) => !prev)}
          className="flex w-full items-center justify-between px-5 py-3.5 text-right text-sm font-bold text-slate-700 hover:bg-slate-50 rounded-2xl"
        >
          <span className="inline-flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-amber-600" />
            <span>بيانات تجريبية سريعة للعرض</span>
          </span>
          {demoOpen ? (
            <ChevronUp className="h-4 w-4 text-slate-500" />
          ) : (
            <ChevronDown className="h-4 w-4 text-slate-500" />
          )}
        </button>

        {demoOpen && (
          <div className="border-t border-slate-200 px-5 py-4">
            <div className="grid gap-3 md:grid-cols-3">
              {DEMO_CASES.map((item) => (
                <div
                  key={item.ref}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span dir="ltr" className="font-mono text-sm font-extrabold text-slate-900">
                        {item.ref}
                      </span>
                      <span className="rounded-md bg-white px-2 py-0.5 text-xs font-bold text-slate-800 border border-slate-200">
                        {item.plate}
                      </span>
                    </div>
                    <p
                      className={`inline-block rounded-lg border px-2.5 py-0.5 text-xs font-bold ${item.badgeClass}`}
                    >
                      {item.label}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => fillDemo(item.ref, item.plate)}
                    className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-extrabold text-slate-900 hover:bg-slate-900 hover:text-white transition"
                  >
                    تعبئة البيانات في النموذج
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
