import React, { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import {
  AlertTriangle,
  BadgeCheck,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  FileWarning,
  History,
  RefreshCw,
  Scale,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
import {
  PlateScopeBadge,
  SettlementModeBadge,
  ViolationStatusBadge,
} from '../components/StatusBadge';
import { ApiError, api } from '../lib/api';
import {
  formatArabicDateTime,
  formatCountdown,
  formatSdg,
} from '../lib/format';
import { normalizePlate, normalizeReferenceCode } from '../lib/normalizePlate';
import type {
  PaymentResponse,
  SimulateMode,
  ViolationLookupResponse,
} from '../types/api';

function generateUuid(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export const PayPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const toast = useToast();

  const preloaded = (
    location.state as { preloadedViolation?: ViolationLookupResponse } | null
  )?.preloadedViolation;

  const urlRef = searchParams.get('ref') || '';
  const urlPlate = searchParams.get('plate') || '';

  const [inputRef, setInputRef] = useState(urlRef);
  const [inputPlate, setInputPlate] = useState(urlPlate);

  const [violation, setViolation] = useState<ViolationLookupResponse | null>(
    preloaded ?? null,
  );
  const [loadingLookup, setLoadingLookup] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);

  // Payment Simulator State
  const [simulateMode, setSimulateMode] = useState<SimulateMode>('SUCCESS');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => generateUuid());
  const [paying, setPaying] = useState(false);
  const [paymentFailure, setPaymentFailure] = useState<{
    code: string;
    message: string;
    statusCode: number;
  } | null>(null);
  const [lastPaymentResult, setLastPaymentResult] = useState<PaymentResponse | null>(
    null,
  );
  const [lastPaymentKey, setLastPaymentKey] = useState<string | null>(null);

  // Live ticker for 24h countdown
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, []);

  const fetchViolation = useCallback(async (ref: string, plate: string) => {
    const cleanRef = normalizeReferenceCode(ref);
    const cleanPlate = normalizePlate(plate);
    if (!cleanRef || !cleanPlate) return;

    setLoadingLookup(true);
    setLookupError(null);
    try {
      const data = await api.public.lookupViolation(cleanRef, cleanPlate);
      setViolation(data);
      setInputRef(data.referenceCode);
      setInputPlate(data.plateNumber);
    } catch (err) {
      setViolation(null);
      setLookupError(
        err instanceof ApiError
          ? err.message
          : 'لم يتم العثور على مخالفة مطابقة.',
      );
    } finally {
      setLoadingLookup(false);
    }
  }, []);

  useEffect(() => {
    if (!urlRef || !urlPlate) return;
    if (
      preloaded &&
      preloaded.referenceCode === normalizeReferenceCode(urlRef) &&
      preloaded.plateNumber === normalizePlate(urlPlate)
    ) {
      return;
    }
    void fetchViolation(urlRef, urlPlate);
  }, [urlRef, urlPlate, preloaded, fetchViolation]);

  const handleManualLookup = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanRef = normalizeReferenceCode(inputRef);
    const cleanPlate = normalizePlate(inputPlate);
    if (!cleanRef || !cleanPlate) {
      setLookupError('يرجى إدخال الرقم المرجعي ورقم اللوحة معاً.');
      return;
    }
    setLastPaymentResult(null);
    setLastPaymentKey(null);
    setPaymentFailure(null);
    setIdempotencyKey(generateUuid());
    setSearchParams({ ref: cleanRef, plate: cleanPlate });
    void fetchViolation(cleanRef, cleanPlate);
  };

  const handleCopyProxyPayLink = async () => {
    if (!violation) return;
    const shareUrl = `${window.location.origin}/pay?ref=${encodeURIComponent(violation.referenceCode)}&plate=${encodeURIComponent(violation.plateNumber)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast.success('تم نسخ رابط السداد بالإنابة بنجاح');
    } catch {
      toast.warning(`انسخ الرابط يدوياً: ${shareUrl}`);
    }
  };

  const submitPayment = async (keyToUse: string, modeToUse: SimulateMode) => {
    if (!violation) return;
    setPaying(true);
    setPaymentFailure(null);

    try {
      const res = await api.public.createPayment(keyToUse, {
        referenceCode: violation.referenceCode,
        plateNumber: violation.plateNumber,
        providerChannel: 'BANKAK_SIM',
        simulateMode: modeToUse,
      });
      setLastPaymentResult(res);
      setLastPaymentKey(keyToUse);

      if (res.replayed) {
        toast.info('تم استرجاع نفس الإيصال بدون خصم مزدوج (Idempotent Replay)');
      } else {
        toast.success('تم السداد وإصدار الإيصال الرقمي الموقّع بنجاح');
      }

      // Refresh full violation details so status & receipt stay synced
      await fetchViolation(violation.referenceCode, violation.plateNumber);
    } catch (err) {
      if (err instanceof ApiError) {
        setPaymentFailure({
          code: err.code,
          message: err.message,
          statusCode: err.statusCode,
        });
        toast.warning(err.message);
      } else {
        setPaymentFailure({
          code: 'PAYMENT_ERROR',
          message: 'تعذرت معالجة طلب الدفع.',
          statusCode: 500,
        });
      }
    } finally {
      setPaying(false);
    }
  };

  const handleStartFreshAttempt = () => {
    const nextKey = generateUuid();
    setIdempotencyKey(nextKey);
    setSimulateMode('SUCCESS');
    setPaymentFailure(null);
    toast.info('تم توليد مفتاح عدم تكرار جديد وتفعيل وضع النجاح');
  };

  const activeReceipt = lastPaymentResult?.receipt
    ? {
        receiptCode: lastPaymentResult.receipt.receiptCode,
        providerTxRef: lastPaymentResult.providerTxRef,
        amountSdg: lastPaymentResult.amountSdg,
        paidAt: lastPaymentResult.receipt.paidAt,
        validUntil: lastPaymentResult.receipt.validUntil,
        signature: lastPaymentResult.receipt.signature,
        verifyUrl: lastPaymentResult.receipt.verifyUrl,
      }
    : violation?.receipt ?? null;

  const countdown = activeReceipt
    ? formatCountdown(activeReceipt.validUntil, nowMs)
    : null;

  const protectionProgressPct = activeReceipt
    ? Math.max(
        0,
        Math.min(
          100,
          Math.round(
            ((new Date(activeReceipt.validUntil).getTime() - nowMs) /
              (24 * 60 * 60 * 1000)) *
              100,
          ),
        ),
      )
    : 0;

  return (
    <div className="space-y-6">
      {/* Inline Lookup Card when missing or switching violation */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <form
          onSubmit={handleManualLookup}
          className="grid gap-3 md:grid-cols-12 md:items-end"
        >
          <div className="md:col-span-4">
            <label
              htmlFor="pay-ref"
              className="mb-1 block text-xs font-extrabold text-slate-700"
            >
              الرقم المرجعي للمخالفة
            </label>
            <input
              id="pay-ref"
              type="text"
              dir="ltr"
              value={inputRef}
              onChange={(e) => setInputRef(e.target.value)}
              placeholder="HT-2026-100002"
              className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-left font-mono text-sm font-bold text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="md:col-span-5">
            <label
              htmlFor="pay-plate"
              className="mb-1 block text-xs font-extrabold text-slate-700"
            >
              رقم اللوحة
            </label>
            <input
              id="pay-plate"
              type="text"
              value={inputPlate}
              onChange={(e) => setInputPlate(e.target.value)}
              placeholder="مثال: خ4-11220"
              className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-sm font-bold text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="md:col-span-3">
            <button
              type="submit"
              disabled={loadingLookup}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-extrabold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              <Search className="h-4 w-4" />
              <span>{loadingLookup ? 'جاري البحث...' : 'عرض المخالفة'}</span>
            </button>
          </div>
        </form>
      </div>

      {lookupError && (
        <div
          role="alert"
          className="flex items-center gap-3 rounded-2xl border border-red-300 bg-red-50 p-4 text-sm font-bold text-red-900"
        >
          <ShieldAlert className="h-5 w-5 shrink-0 text-red-700" />
          <span>{lookupError}</span>
        </div>
      )}

      {!violation && !loadingLookup && !lookupError && (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm font-semibold text-slate-500">
          أدخل الرقم المرجعي ورقم اللوحة أعلاه لعرض تفاصيل المخالفة والسداد أو استخراج الإيصال الرقمي.
        </div>
      )}

      {violation && (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Violation Official Details Card */}
          <div className="space-y-5 lg:col-span-6">
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <span className="text-xs font-bold text-slate-500">الرقم المرجعي</span>
                  <h1
                    dir="ltr"
                    className="mt-0.5 font-mono text-2xl font-extrabold text-slate-900"
                  >
                    {violation.referenceCode}
                  </h1>
                </div>
                <ViolationStatusBadge status={violation.status} />
              </div>

              <dl className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <dt className="text-xs font-bold text-slate-500">اسم السائق</dt>
                  <dd className="mt-1 text-base font-extrabold text-slate-900">
                    {violation.driverName}
                  </dd>
                </div>

                <div>
                  <dt className="text-xs font-bold text-slate-500">رقم وفئة اللوحة</dt>
                  <dd className="mt-1 flex flex-wrap items-center gap-2">
                    <span className="text-base font-extrabold text-slate-900">
                      {violation.plateNumber}
                    </span>
                    <PlateScopeBadge scope={violation.plateType} />
                  </dd>
                </div>

                <div>
                  <dt className="text-xs font-bold text-slate-500">القسم المختص</dt>
                  <dd className="mt-1 text-sm font-bold text-slate-800">
                    {violation.departmentNameAr}
                  </dd>
                </div>

                <div>
                  <dt className="text-xs font-bold text-slate-500">تاريخ التحرير</dt>
                  <dd className="mt-1 text-sm font-bold text-slate-800">
                    {formatArabicDateTime(violation.issuedAt)}
                  </dd>
                </div>

                <div className="sm:col-span-2 rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-slate-500">نوع المخالفة</div>
                      <div className="mt-0.5 text-base font-extrabold text-slate-900">
                        {violation.tariffTitleAr}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-700">
                        تعريفة #{violation.tariffVersion}
                      </span>
                      <SettlementModeBadge mode={violation.settlementMode} />
                    </div>
                  </div>

                  {violation.settlementMode === 'INSTANT_SETTLEMENT' && (
                    <div className="mt-3 flex items-baseline justify-between border-t border-slate-200 pt-3">
                      <span className="text-xs font-bold text-slate-600">
                        المبلغ الرسمي المثبّت من الخادم
                      </span>
                      <span className="tabular-nums text-2xl font-extrabold text-emerald-700">
                        {formatSdg(violation.amountSdg)}
                      </span>
                    </div>
                  )}
                </div>
              </dl>

              {/* Amendment History */}
              {violation.amendmentHistory.length > 0 && (
                <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4">
                  <div className="mb-2 flex items-center gap-2 text-xs font-extrabold text-amber-900">
                    <History className="h-4 w-4" />
                    <span>سجل تصحيح رقم اللوحة (موثق في التدقيق)</span>
                  </div>
                  <ul className="space-y-2">
                    {violation.amendmentHistory.map((item, idx) => (
                      <li
                        key={`${item.createdAt}-${idx}`}
                        className="rounded-lg border border-amber-200 bg-white p-2.5 text-xs"
                      >
                        <div className="font-bold text-slate-900">
                          من <span className="text-red-700">{item.oldPlateNumber}</span> إلى{' '}
                          <span className="text-emerald-700">{item.newPlateNumber}</span>
                        </div>
                        <div className="mt-0.5 text-slate-600">السبب: {item.reason}</div>
                        <div className="mt-0.5 text-[11px] text-slate-400">
                          {formatArabicDateTime(item.createdAt)}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Active Dispute Notice */}
              {violation.activeDispute && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs font-bold text-amber-950">
                  <div>
                    يوجد اعتراض مسجل برمز التتبع:{' '}
                    <span dir="ltr" className="font-mono font-extrabold">
                      {violation.activeDispute.trackingCode}
                    </span>
                  </div>
                  <Link
                    to={`/disputes?tab=track&track=${encodeURIComponent(violation.activeDispute.trackingCode)}&plate=${encodeURIComponent(violation.plateNumber)}`}
                    className="rounded-lg bg-amber-700 px-3 py-1.5 text-white hover:bg-amber-800"
                  >
                    متابعة الاعتراض
                  </Link>
                </div>
              )}

              <div className="mt-5 flex flex-wrap gap-2.5 border-t border-slate-100 pt-4">
                <Link
                  to={`/disputes?ref=${encodeURIComponent(violation.referenceCode)}&plate=${encodeURIComponent(violation.plateNumber)}`}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-extrabold text-slate-800 hover:bg-slate-50"
                >
                  <FileWarning className="h-4 w-4 text-amber-600" />
                  <span>تقديم اعتراض على المخالفة</span>
                </Link>
              </div>
            </div>
          </div>

          {/* Right Column: Court Banner OR Payment Simulator OR Signed Receipt */}
          <div className="space-y-5 lg:col-span-6">
            {violation.settlementMode === 'COURT_OR_IMPOUND' ? (
              <div className="rounded-2xl border-2 border-red-300 bg-red-50 p-6 shadow-sm">
                <div className="flex items-start gap-3">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-red-700 text-white">
                    <Scale className="h-6 w-6" />
                  </div>
                  <div className="space-y-2">
                    <h2 className="text-xl font-extrabold text-red-950">
                      مخالفة جسيمة — إحالة للقسم / المحكمة المختصة
                    </h2>
                    <p className="text-sm font-semibold leading-relaxed text-red-900">
                      هذه المخالفة لا تقبل التسوية الفورية ولا يجوز سدادها في الشارع أو عبر
                      الدفع الإلكتروني الفوري. يتوجب مراجعة القسم المروري أو المحكمة المختصة
                      لاستكمال الإجراءات القانونية.
                    </p>
                  </div>
                </div>
              </div>
            ) : violation.status === 'PAID' && activeReceipt ? (
              <div className="rounded-2xl border-2 border-emerald-500 bg-white p-6 shadow-md">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-100 pb-4">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600 text-white">
                      <CheckCircle2 className="h-6 w-6" />
                    </div>
                    <div>
                      <h2 className="text-lg font-extrabold text-emerald-950">
                        إيصال سداد رسمي موقّع رقمياً
                      </h2>
                      <p className="text-xs font-bold text-emerald-700">
                        موقّع بخوارزمية HMAC-SHA256
                      </p>
                    </div>
                  </div>

                  {lastPaymentResult?.replayed && (
                    <span className="rounded-full border border-emerald-400 bg-emerald-100 px-3 py-1 text-xs font-extrabold text-emerald-950">
                      تم استرجاع نفس الإيصال بدون خصم مزدوج
                    </span>
                  )}
                </div>

                {/* Live 24h Protection Countdown */}
                {countdown && (
                  <div
                    className={`mt-4 rounded-xl border p-4 ${
                      countdown.expired
                        ? 'border-amber-300 bg-amber-50'
                        : 'border-emerald-200 bg-emerald-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-sm font-extrabold text-slate-900">
                        <Clock className="h-4 w-4 text-emerald-700" />
                        <span>
                          {countdown.expired
                            ? 'انتهت مهلة الحماية الميدانية (24 ساعة)'
                            : `ساري الحماية الميدانية لمدة ${countdown.label}`}
                        </span>
                      </span>
                      <span className="tabular-nums text-xs font-bold text-slate-600">
                        {countdown.expired ? '0%' : `${protectionProgressPct}%`}
                      </span>
                    </div>
                    <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-white/90">
                      <div
                        className={`h-full transition-all ${
                          countdown.expired ? 'bg-amber-500' : 'bg-emerald-600'
                        }`}
                        style={{ width: `${protectionProgressPct}%` }}
                      />
                    </div>
                  </div>
                )}

                <div className="mt-5 grid gap-5 sm:grid-cols-12 sm:items-center">
                  <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:col-span-5">
                    <QRCodeSVG
                      value={activeReceipt.verifyUrl}
                      size={180}
                      includeMargin
                    />
                    <span className="mt-2 text-[11px] font-bold text-slate-500">
                      امسح الرمز للتحقق الفوري
                    </span>
                  </div>

                  <dl className="space-y-3 sm:col-span-7">
                    <div>
                      <dt className="text-xs font-bold text-slate-500">رقم الإيصال</dt>
                      <dd
                        dir="ltr"
                        className="font-mono text-base font-extrabold text-slate-900 text-right"
                      >
                        {activeReceipt.receiptCode}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-bold text-slate-500">مرجع بنكك</dt>
                      <dd
                        dir="ltr"
                        className="font-mono text-sm font-bold text-slate-800 text-right"
                      >
                        {activeReceipt.providerTxRef}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-bold text-slate-500">المبلغ المدفوع</dt>
                      <dd className="tabular-nums text-lg font-extrabold text-emerald-700">
                        {formatSdg(activeReceipt.amountSdg)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-bold text-slate-500">وقت السداد</dt>
                      <dd className="text-xs font-bold text-slate-700">
                        {formatArabicDateTime(activeReceipt.paidAt)}
                      </dd>
                    </div>
                  </dl>
                </div>

                {/* Live Idempotency Replay Proof Button */}
                {lastPaymentKey && (
                  <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                    <button
                      type="button"
                      disabled={paying}
                      onClick={() => void submitPayment(lastPaymentKey, 'SUCCESS')}
                      className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-slate-900 bg-white px-4 py-2 text-xs font-extrabold text-slate-900 hover:bg-slate-900 hover:text-white disabled:opacity-60 transition"
                    >
                      <RefreshCw className={`h-4 w-4 ${paying ? 'animate-spin' : ''}`} />
                      <span>
                        اختبار إعادة إرسال نفس طلب السداد (إثبات عدم الخصم المزدوج)
                      </span>
                    </button>
                  </div>
                )}

                <div className="mt-5 flex flex-wrap gap-3">
                  <Link
                    to={`/verify?rcp=${encodeURIComponent(activeReceipt.receiptCode)}&sig=${encodeURIComponent(activeReceipt.signature)}`}
                    className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-extrabold text-white hover:bg-emerald-700"
                  >
                    <BadgeCheck className="h-5 w-5" />
                    <span>فتح صفحة التحقق من الإيصال</span>
                  </Link>

                  <Link
                    to={`/disputes?ref=${encodeURIComponent(violation.referenceCode)}&plate=${encodeURIComponent(violation.plateNumber)}`}
                    className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-extrabold text-slate-800 hover:bg-slate-50"
                  >
                    <FileWarning className="h-4 w-4 text-amber-600" />
                    <span>تقديم اعتراض</span>
                  </Link>
                </div>

                <p className="mt-3 text-[11px] font-semibold text-slate-500">
                  ملاحظة: تقديم الاعتراض لا يحذف المخالفة أو الإيصال الأصلي، بل يوثق طلب مراجعة رسمي.
                </p>
              </div>
            ) : (
              <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white">
                      <CreditCard className="h-5 w-5" />
                    </div>
                    <div>
                      <h2 className="text-lg font-extrabold text-slate-900">
                        محاكي السداد المؤسسي — بنكك
                      </h2>
                      <p className="text-xs font-semibold text-slate-500">
                        معاملة ACID محمية بمفتاح عدم التكرار (Idempotency)
                      </p>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void handleCopyProxyPayLink()}
                  className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-4 py-2 text-xs font-extrabold text-slate-800 hover:bg-slate-100"
                >
                  <Copy className="h-4 w-4" />
                  <span>نسخ رابط السداد لشخص آخر (الدفع بالإنابة)</span>
                </button>

                {/* Simulation Mode Selector */}
                <div className="space-y-2">
                  <div className="text-xs font-extrabold text-slate-700">
                    وضع المحاكاة التجريبي (Demo Simulation Mode):
                  </div>
                  <div className="grid gap-2">
                    {(
                      [
                        {
                          value: 'SUCCESS',
                          label: 'نجاح السداد (SUCCESS)',
                          hint: 'إتمام الدفع وإصدار إيصال QR موقّع فوراً',
                        },
                        {
                          value: 'NETWORK_TIMEOUT',
                          label: 'محاكاة انقطاع الشبكة (NETWORK_TIMEOUT)',
                          hint: 'اختبار التراجع الآمن (502) دون خصم أو ضياع للمعاملة',
                        },
                        {
                          value: 'PROVIDER_DECLINED',
                          label: 'رفض من البنك (PROVIDER_DECLINED)',
                          hint: 'اختبار رفض المزود (402) وإبقاء المخالفة قابلة لإعادة المحاولة',
                        },
                      ] as const
                    ).map((opt) => (
                      <label
                        key={opt.value}
                        className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition ${
                          simulateMode === opt.value
                            ? 'border-slate-900 bg-slate-50'
                            : 'border-slate-200 bg-white hover:bg-slate-50/70'
                        }`}
                      >
                        <input
                          type="radio"
                          name="simulateMode"
                          value={opt.value}
                          checked={simulateMode === opt.value}
                          onChange={() => setSimulateMode(opt.value)}
                          className="mt-1 h-4 w-4 accent-slate-900"
                        />
                        <div>
                          <div className="text-sm font-extrabold text-slate-900">
                            {opt.label}
                          </div>
                          <div className="text-xs text-slate-500">{opt.hint}</div>
                        </div>
                      </label>
                    ))}
                  </div>
                </div>

                {/* Locked Idempotency-Key */}
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[11px] font-bold text-slate-500">
                    مفتاح عدم التكرار المقفل (Idempotency-Key):
                  </div>
                  <div
                    dir="ltr"
                    className="mt-1 break-all font-mono text-xs font-bold text-slate-800"
                  >
                    {idempotencyKey}
                  </div>
                </div>

                {paymentFailure && (
                  <div className="space-y-3 rounded-xl border-2 border-amber-400 bg-amber-50 p-4">
                    <div className="flex items-start gap-2.5 text-amber-950">
                      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
                      <div>
                        <div className="text-sm font-extrabold">
                          {paymentFailure.message}
                        </div>
                        <div className="mt-1 text-xs font-semibold text-amber-800">
                          تمت إعادة حالة المخالفة بأمان إلى (غير مسددة) بدون خصم أي مبلغ ({paymentFailure.code} / HTTP {paymentFailure.statusCode}).
                        </div>
                      </div>
                    </div>

                    <div className="grid gap-2 sm:grid-cols-2">
                      <button
                        type="button"
                        disabled={paying}
                        onClick={() => void submitPayment(idempotencyKey, simulateMode)}
                        className="min-h-[44px] rounded-xl border border-amber-700 bg-white px-3 py-2 text-xs font-extrabold text-amber-900 hover:bg-amber-100"
                      >
                        إعادة الإرسال بنفس المفتاح
                      </button>
                      <button
                        type="button"
                        disabled={paying}
                        onClick={handleStartFreshAttempt}
                        className="min-h-[44px] rounded-xl bg-slate-900 px-3 py-2 text-xs font-extrabold text-white hover:bg-slate-800"
                      >
                        بدء محاولة جديدة بمفتاح جديد
                      </button>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  disabled={paying}
                  onClick={() => void submitPayment(idempotencyKey, simulateMode)}
                  className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-6 py-3 text-base font-extrabold text-white shadow-md hover:bg-emerald-700 disabled:opacity-60 transition"
                >
                  <CreditCard className="h-5 w-5" />
                  <span>
                    {paying
                      ? 'جاري تنفيذ السداد...'
                      : `سداد فوري الآن (${formatSdg(violation.amountSdg)})`}
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
