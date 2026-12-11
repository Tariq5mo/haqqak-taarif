import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  BadgeCheck,
  History,
  Link2,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { VerdictBadge } from '../components/StatusBadge';
import { ApiError, api } from '../lib/api';
import {
  formatArabicDateTime,
  formatDurationFromMinutes,
  formatSdg,
} from '../lib/format';
import type { ReceiptVerifyResponse } from '../types/api';

export const VerifyPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialRcp = searchParams.get('rcp') || '';
  const initialSig = searchParams.get('sig') || '';

  const [rcp, setRcp] = useState(initialRcp);
  const [sig, setSig] = useState(initialSig);
  const [pasteUrl, setPasteUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ReceiptVerifyResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runVerify = useCallback(async (rcpCode: string, sigHex: string) => {
    const cleanRcp = rcpCode.trim().toUpperCase();
    const cleanSig = sigHex.trim();
    if (!cleanRcp || !cleanSig) {
      setError('يرجى إدخال رقم الإيصال والتوقيع الرقمي للتحقق.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await api.public.verifyReceipt(cleanRcp, cleanSig);
      setResult(res);
    } catch (err) {
      setResult(null);
      setError(
        err instanceof ApiError
          ? err.message
          : 'تعذر التحقق من الإيصال حالياً.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialRcp && initialSig) {
      setRcp(initialRcp);
      setSig(initialSig);
      void runVerify(initialRcp, initialSig);
    }
  }, [initialRcp, initialSig, runVerify]);

  const handlePasteUrl = (rawUrl: string) => {
    setPasteUrl(rawUrl);
    try {
      const parsed = new URL(
        rawUrl.startsWith('http') ? rawUrl : `http://localhost${rawUrl}`,
      );
      const parsedRcp = parsed.searchParams.get('rcp');
      const parsedSig = parsed.searchParams.get('sig');
      if (parsedRcp) setRcp(parsedRcp);
      if (parsedSig) setSig(parsedSig);
    } catch {
      // Allow manual typing without breaking
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanRcp = rcp.trim().toUpperCase();
    const cleanSig = sig.trim();
    if (cleanRcp && cleanSig) {
      setSearchParams({ rcp: cleanRcp, sig: cleanSig });
    }
    void runVerify(cleanRcp, cleanSig);
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-[#0F172A] p-6 text-white shadow-md">
        <div className="inline-flex items-center gap-2 text-xs font-bold text-emerald-300">
          <BadgeCheck className="h-4 w-4" />
          <span>التحقق الرقمي من صحة الإيصالات</span>
        </div>
        <h1 className="mt-1 text-2xl font-extrabold sm:text-3xl">
          فحص إيصال QR والتوقيع الرقمي (HMAC)
        </h1>
        <p className="mt-1 text-sm text-slate-300">
          عدّل أي حرف في التوقيع الرقمي وجرّب التحقق لإثبات كشف التزوير الفوري.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <div>
          <label
            htmlFor="verify-paste-url"
            className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-600"
          >
            <Link2 className="h-3.5 w-3.5" />
            <span>أو الصق رابط التحقق الكامل لاستخراج الحقول تلقائياً (اختياري)</span>
          </label>
          <input
            id="verify-paste-url"
            type="text"
            dir="ltr"
            value={pasteUrl}
            onChange={(e) => handlePasteUrl(e.target.value)}
            placeholder="http://localhost:5173/verify?rcp=RCP-2026-500001&sig=..."
            className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-left font-mono text-xs text-slate-700 focus:border-slate-900 focus:bg-white focus:outline-none"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-12">
          <div className="sm:col-span-5">
            <label
              htmlFor="verify-rcp"
              className="mb-1.5 block text-sm font-bold text-slate-800"
            >
              رقم الإيصال (rcp)
            </label>
            <input
              id="verify-rcp"
              type="text"
              dir="ltr"
              value={rcp}
              onChange={(e) => setRcp(e.target.value)}
              placeholder="RCP-2026-500001"
              className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-left font-mono text-sm font-bold text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
              required
            />
          </div>

          <div className="sm:col-span-7">
            <label
              htmlFor="verify-sig"
              className="mb-1.5 block text-sm font-bold text-slate-800"
            >
              التوقيع الرقمي (sig)
            </label>
            <input
              id="verify-sig"
              type="text"
              dir="ltr"
              value={sig}
              onChange={(e) => setSig(e.target.value)}
              placeholder="64-character HMAC-SHA256 hex signature"
              className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-left font-mono text-xs font-bold text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
              required
            />
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm font-bold text-red-900">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-6 py-3 text-base font-extrabold text-white hover:bg-slate-800 disabled:opacity-60"
        >
          <BadgeCheck className="h-5 w-5" />
          <span>{loading ? 'جاري التحقق من التوقيع...' : 'تحقق الآن'}</span>
        </button>
      </form>

      {/* Verdict Card */}
      {result && (
        <div
          className={`rounded-2xl border-2 p-6 shadow-md ${
            result.verdict === 'VALID_ACTIVE'
              ? 'border-emerald-500 bg-emerald-50'
              : result.verdict === 'VALID_EXPIRED_GRACE'
                ? 'border-amber-400 bg-amber-50'
                : 'border-red-500 bg-red-50'
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              {result.verdict === 'VALID_ACTIVE' ? (
                <ShieldCheck className="h-8 w-8 shrink-0 text-emerald-700" />
              ) : result.verdict === 'VALID_EXPIRED_GRACE' ? (
                <AlertTriangle className="h-8 w-8 shrink-0 text-amber-700" />
              ) : (
                <ShieldAlert className="h-8 w-8 shrink-0 text-red-700" />
              )}
              <div>
                <h2
                  className={`text-xl font-extrabold ${
                    result.verdict === 'VALID_ACTIVE'
                      ? 'text-emerald-950'
                      : result.verdict === 'VALID_EXPIRED_GRACE'
                        ? 'text-amber-950'
                        : 'text-red-950'
                  }`}
                >
                  {result.verdict === 'VALID_ACTIVE'
                    ? 'إيصال أصلي وموقّع — ساري الحماية الميدانية'
                    : result.verdict === 'VALID_EXPIRED_GRACE'
                      ? 'إيصال أصلي ومدفوع — انتهت مهلة الحماية الميدانية (24 ساعة)'
                      : 'تحذير: إيصال مزوّر أو غير صالح أو تم العبث بتوقيعه'}
                </h2>
                {result.verdict === 'VALID_ACTIVE' &&
                  typeof result.remainingMinutes === 'number' && (
                    <p className="mt-1 text-sm font-bold text-emerald-900">
                      المدة المتبقية للحماية الميدانية:{' '}
                      {formatDurationFromMinutes(result.remainingMinutes)}
                    </p>
                  )}
              </div>
            </div>
            <VerdictBadge verdict={result.verdict} />
          </div>

          {result.verdict !== 'TAMPERED_OR_NOT_FOUND' && (
            <div className="mt-5 rounded-xl border border-white/80 bg-white p-5">
              <dl className="grid gap-4 sm:grid-cols-2">
                <div>
                  <dt className="text-xs font-bold text-slate-500">رقم الإيصال</dt>
                  <dd dir="ltr" className="font-mono text-sm font-extrabold text-slate-900 text-right">
                    {result.receiptCode}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-bold text-slate-500">المرجع</dt>
                  <dd dir="ltr" className="font-mono text-sm font-extrabold text-slate-900 text-right">
                    {result.violationRef}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-bold text-slate-500">رقم اللوحة</dt>
                  <dd className="text-base font-extrabold text-slate-900">
                    {result.plateNumber}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-bold text-slate-500">المبلغ المدفوع</dt>
                  <dd className="tabular-nums text-base font-extrabold text-emerald-700">
                    {formatSdg(result.amountSdg)}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-xs font-bold text-slate-500">المخالفة</dt>
                  <dd className="text-sm font-bold text-slate-800">
                    {result.tariffTitleAr}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-bold text-slate-500">تاريخ السداد</dt>
                  <dd className="text-xs font-bold text-slate-700">
                    {result.paidAt ? formatArabicDateTime(result.paidAt) : '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-bold text-slate-500">ساري حتى</dt>
                  <dd className="text-xs font-bold text-slate-700">
                    {result.validUntil ? formatArabicDateTime(result.validUntil) : '—'}
                  </dd>
                </div>
              </dl>

              {result.amendmentHistory && result.amendmentHistory.length > 0 && (
                <div className="mt-4 border-t border-slate-100 pt-4">
                  <div className="mb-2 flex items-center gap-1.5 text-xs font-extrabold text-amber-900">
                    <History className="h-4 w-4" />
                    <span>سجل تعديل اللوحة قبل السداد</span>
                  </div>
                  <ul className="space-y-2">
                    {result.amendmentHistory.map((item, idx) => (
                      <li
                        key={`${item.createdAt}-${idx}`}
                        className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs"
                      >
                        <span className="font-bold">
                          {item.oldPlateNumber} ← {item.newPlateNumber}
                        </span>
                        <span className="mx-2 text-slate-500">|</span>
                        <span className="text-slate-700">{item.reason}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
