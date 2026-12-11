import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  FileWarning,
  Info,
  Search,
  Send,
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { DisputeStatusBadge, ViolationStatusBadge } from '../components/StatusBadge';
import { ApiError, api } from '../lib/api';
import { formatArabicDateTime, formatSdg } from '../lib/format';
import { normalizePlate, normalizeReferenceCode } from '../lib/normalizePlate';
import type { CreateDisputeResponse, DisputeTrackResponse } from '../types/api';

type TabMode = 'create' | 'track';

export const DisputesPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const toast = useToast();

  const initialTab: TabMode =
    searchParams.get('tab') === 'track' || searchParams.get('track')
      ? 'track'
      : 'create';

  const [tab, setTab] = useState<TabMode>(initialTab);

  // Create Dispute Form
  const [referenceCode, setReferenceCode] = useState(searchParams.get('ref') || '');
  const [plateNumber, setPlateNumber] = useState(searchParams.get('plate') || '');
  const [reason, setReason] = useState('');
  const [citizenPhone, setCitizenPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createdDispute, setCreatedDispute] =
    useState<CreateDisputeResponse | null>(null);

  // Track Dispute Form
  const [trackingCode, setTrackingCode] = useState(searchParams.get('track') || '');
  const [trackPlate, setTrackPlate] = useState(searchParams.get('plate') || '');
  const [tracking, setTracking] = useState(false);
  const [trackError, setTrackError] = useState<string | null>(null);
  const [tracked, setTracked] = useState<DisputeTrackResponse | null>(null);

  const runTrack = useCallback(async (code: string, plate: string) => {
    const cleanCode = normalizeReferenceCode(code);
    const cleanPlate = normalizePlate(plate);
    if (!cleanCode || !cleanPlate) {
      setTrackError('يرجى إدخال رمز التتبع ورقم اللوحة.');
      return;
    }

    setTracking(true);
    setTrackError(null);
    try {
      const res = await api.public.trackDispute(cleanCode, cleanPlate);
      setTracked(res);
    } catch (err) {
      setTracked(null);
      setTrackError(
        err instanceof ApiError
          ? err.message
          : 'تعذر العثور على الاعتراض.',
      );
    } finally {
      setTracking(false);
    }
  }, []);

  useEffect(() => {
    const t = searchParams.get('track');
    const p = searchParams.get('plate');
    if (t && p) {
      setTab('track');
      setTrackingCode(t);
      setTrackPlate(p);
      void runTrack(t, p);
    }
  }, [searchParams, runTrack]);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    setCreatedDispute(null);

    const cleanRef = normalizeReferenceCode(referenceCode);
    const cleanPlate = normalizePlate(plateNumber);
    if (!cleanRef || !cleanPlate || !reason.trim()) {
      setCreateError('يرجى تعبئة الرقم المرجعي ورقم اللوحة وسبب الاعتراض.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.public.createDispute({
        referenceCode: cleanRef,
        plateNumber: cleanPlate,
        reason: reason.trim(),
        citizenPhone: citizenPhone.trim() || undefined,
      });
      setCreatedDispute(res);
      toast.success(`تم تسجيل الاعتراض برمز التتبع ${res.trackingCode}`);
    } catch (err) {
      setCreateError(
        err instanceof ApiError
          ? err.message
          : 'تعذر إرسال الاعتراض.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleTrackSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runTrack(trackingCode, trackPlate);
  };

  const copyTrackingCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      toast.success('تم نسخ رمز التتبع');
    } catch {
      toast.info(`رمز التتبع: ${code}`);
    }
  };

  const jumpToTrack = (code: string, plate: string) => {
    setTrackingCode(code);
    setTrackPlate(plate);
    setTab('track');
    void runTrack(code, plate);
  };

  const step1Done = true;
  const step2Done =
    tracked?.status === 'UNDER_REVIEW' ||
    tracked?.status === 'APPROVED' ||
    tracked?.status === 'REJECTED';
  const step3Done =
    tracked?.status === 'APPROVED' || tracked?.status === 'REJECTED';

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-[#0F172A] p-6 text-white shadow-md">
        <div className="inline-flex items-center gap-2 text-xs font-bold text-amber-300">
          <FileWarning className="h-4 w-4" />
          <span>بوابة الشكاوى والمراجعة الرسمية</span>
        </div>
        <h1 className="mt-1 text-2xl font-extrabold sm:text-3xl">
          الاعتراضات ومتابعة القرار الإداري
        </h1>
        <p className="mt-1 text-sm text-slate-300">
          تقديم اعتراض موثق ومتابعة مسار المراجعة خطوة بخطوة.
        </p>
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-2 gap-2 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-sm">
        <button
          type="button"
          onClick={() => setTab('create')}
          className={`min-h-[48px] rounded-xl px-4 text-sm font-extrabold transition ${
            tab === 'create'
              ? 'bg-slate-900 text-white shadow'
              : 'text-slate-700 hover:bg-slate-50'
          }`}
        >
          تقديم اعتراض جديد
        </button>
        <button
          type="button"
          onClick={() => setTab('track')}
          className={`min-h-[48px] rounded-xl px-4 text-sm font-extrabold transition ${
            tab === 'track'
              ? 'bg-slate-900 text-white shadow'
              : 'text-slate-700 hover:bg-slate-50'
          }`}
        >
          متابعة اعتراض قائم
        </button>
      </div>

      {tab === 'create' ? (
        <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs font-bold text-slate-700">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-900" />
            <span>
              تقديم الاعتراض لا يحذف المخالفة الأصلية بل يربطها بسجل مراجعة رسمي قابل للتتبع.
            </span>
          </div>

          <form onSubmit={handleCreateSubmit} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="disp-ref"
                  className="mb-1.5 block text-sm font-bold text-slate-800"
                >
                  الرقم المرجعي للمخالفة
                </label>
                <input
                  id="disp-ref"
                  type="text"
                  dir="ltr"
                  value={referenceCode}
                  onChange={(e) => setReferenceCode(e.target.value)}
                  placeholder="HT-2026-100002"
                  className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-left font-mono text-sm font-bold text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
                  required
                />
              </div>

              <div>
                <label
                  htmlFor="disp-plate"
                  className="mb-1.5 block text-sm font-bold text-slate-800"
                >
                  رقم اللوحة
                </label>
                <input
                  id="disp-plate"
                  type="text"
                  value={plateNumber}
                  onChange={(e) => setPlateNumber(e.target.value)}
                  placeholder="مثال: خ4-11220"
                  className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-sm font-bold text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
                  required
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="disp-reason"
                className="mb-1.5 block text-sm font-bold text-slate-800"
              >
                سبب الاعتراض وتفاصيله
              </label>
              <textarea
                id="disp-reason"
                rows={4}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="اشرح مبررات الاعتراض بوضوح..."
                className="w-full rounded-xl border border-slate-300 bg-slate-50 p-3.5 text-sm font-semibold text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
                required
              />
            </div>

            <div>
              <label
                htmlFor="disp-phone"
                className="mb-1.5 block text-sm font-bold text-slate-800"
              >
                رقم الهاتف للتواصل (اختياري)
              </label>
              <input
                id="disp-phone"
                type="tel"
                dir="ltr"
                value={citizenPhone}
                onChange={(e) => setCitizenPhone(e.target.value)}
                placeholder="0912345678"
                className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-left font-mono text-sm font-bold text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
              />
            </div>

            {createError && (
              <div className="flex items-center gap-2.5 rounded-xl border border-red-300 bg-red-50 p-3.5 text-sm font-bold text-red-900">
                <AlertCircle className="h-5 w-5 shrink-0" />
                <span>{createError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-6 py-3 text-base font-extrabold text-white shadow hover:bg-emerald-700 disabled:opacity-60"
            >
              <Send className="h-5 w-5" />
              <span>{submitting ? 'جاري تسجيل الاعتراض...' : 'إرسال الاعتراض الرسمي'}</span>
            </button>
          </form>

          {createdDispute && (
            <div className="space-y-4 rounded-2xl border-2 border-emerald-500 bg-emerald-50 p-5">
              <div className="flex items-center gap-2 text-emerald-950">
                <CheckCircle2 className="h-6 w-6 text-emerald-700" />
                <h2 className="text-lg font-extrabold">
                  تم استلام وتسجيل اعتراضك بنجاح
                </h2>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-white p-4">
                <div>
                  <div className="text-xs font-bold text-slate-500">رمز التتبع الخاص بك</div>
                  <div
                    dir="ltr"
                    className="mt-0.5 font-mono text-2xl font-extrabold text-slate-900"
                  >
                    {createdDispute.trackingCode}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void copyTrackingCode(createdDispute.trackingCode)}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-extrabold text-slate-800 hover:bg-slate-50"
                  >
                    <Copy className="h-4 w-4" />
                    <span>نسخ الرمز</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      jumpToTrack(
                        createdDispute.trackingCode,
                        normalizePlate(plateNumber),
                      )
                    }
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-slate-900 px-4 text-xs font-extrabold text-white hover:bg-slate-800"
                  >
                    <span>متابعة حالة الاعتراض</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          <form
            onSubmit={handleTrackSubmit}
            className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:grid-cols-12 md:items-end"
          >
            <div className="md:col-span-5">
              <label
                htmlFor="track-code"
                className="mb-1.5 block text-xs font-extrabold text-slate-700"
              >
                رمز تتبع الاعتراض
              </label>
              <input
                id="track-code"
                type="text"
                dir="ltr"
                value={trackingCode}
                onChange={(e) => setTrackingCode(e.target.value)}
                placeholder="DSP-2026-3001"
                className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-left font-mono text-sm font-bold text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
                required
              />
            </div>

            <div className="md:col-span-4">
              <label
                htmlFor="track-plate"
                className="mb-1.5 block text-xs font-extrabold text-slate-700"
              >
                رقم اللوحة
              </label>
              <input
                id="track-plate"
                type="text"
                value={trackPlate}
                onChange={(e) => setTrackPlate(e.target.value)}
                placeholder="مثال: خ3-48291"
                className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-sm font-bold text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
                required
              />
            </div>

            <div className="md:col-span-3">
              <button
                type="submit"
                disabled={tracking}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-extrabold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                <Search className="h-4 w-4" />
                <span>{tracking ? 'جاري البحث...' : 'بحث'}</span>
              </button>
            </div>
          </form>

          {trackError && (
            <div className="flex items-center gap-2.5 rounded-2xl border border-red-300 bg-red-50 p-4 text-sm font-bold text-red-900">
              <AlertCircle className="h-5 w-5 shrink-0" />
              <span>{trackError}</span>
            </div>
          )}

          {tracked && (
            <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <span className="text-xs font-bold text-slate-500">رمز التتبع</span>
                  <h2
                    dir="ltr"
                    className="font-mono text-2xl font-extrabold text-slate-900"
                  >
                    {tracked.trackingCode}
                  </h2>
                </div>
                <DisputeStatusBadge status={tracked.status} />
              </div>

              {/* 3-Step Visual Progress Tracker */}
              <div className="grid gap-3 sm:grid-cols-3">
                <div
                  className={`rounded-xl border p-3.5 ${
                    step1Done
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                      : 'border-slate-200 bg-slate-50 text-slate-500'
                  }`}
                >
                  <div className="text-xs font-bold">الخطوة 1</div>
                  <div className="mt-0.5 text-sm font-extrabold">تم الاستلام (OPEN)</div>
                </div>

                <div
                  className={`rounded-xl border p-3.5 ${
                    step2Done
                      ? 'border-amber-300 bg-amber-50 text-amber-950'
                      : 'border-slate-200 bg-slate-50 text-slate-400'
                  }`}
                >
                  <div className="text-xs font-bold">الخطوة 2</div>
                  <div className="mt-0.5 text-sm font-extrabold">
                    قيد المراجعة (UNDER_REVIEW)
                  </div>
                </div>

                <div
                  className={`rounded-xl border p-3.5 ${
                    tracked.status === 'APPROVED'
                      ? 'border-emerald-400 bg-emerald-50 text-emerald-950'
                      : tracked.status === 'REJECTED'
                        ? 'border-red-300 bg-red-50 text-red-950'
                        : 'border-slate-200 bg-slate-50 text-slate-400'
                  }`}
                >
                  <div className="text-xs font-bold">الخطوة 3</div>
                  <div className="mt-0.5 text-sm font-extrabold">
                    {step3Done
                      ? tracked.status === 'APPROVED'
                        ? 'القرار النهائي: مقبول'
                        : 'القرار النهائي: مرفوض'
                      : 'القرار النهائي (قيد الانتظار)'}
                  </div>
                </div>
              </div>

              {/* Admin Response */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2">
                <div className="text-xs font-extrabold text-slate-500">نص الاعتراض</div>
                <p className="text-sm font-semibold text-slate-900">{tracked.reason}</p>

                {tracked.adminResponse && (
                  <div className="mt-3 border-t border-slate-200 pt-3">
                    <div className="text-xs font-extrabold text-slate-700">
                      رد وقرار الإدارة
                    </div>
                    <p className="mt-1 text-sm font-bold text-slate-900">
                      {tracked.adminResponse}
                    </p>
                    <div className="mt-1.5 text-xs text-slate-500">
                      {tracked.reviewedByName ? `المراجع: ${tracked.reviewedByName}` : ''}{' '}
                      {tracked.reviewedAt
                        ? `• ${formatArabicDateTime(tracked.reviewedAt)}`
                        : ''}
                    </div>
                  </div>
                )}
              </div>

              {/* Linked Violation Summary */}
              <div className="rounded-xl border border-slate-200 p-4">
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-xs font-extrabold text-slate-500">
                    بيانات المخالفة المرتبطة
                  </span>
                  <ViolationStatusBadge status={tracked.violationStatus} />
                </div>
                <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-sm">
                  <div>
                    <dt className="text-xs font-bold text-slate-500">المرجع</dt>
                    <dd dir="ltr" className="font-mono font-extrabold text-slate-900 text-right">
                      {tracked.violationRef}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-bold text-slate-500">اللوحة</dt>
                    <dd className="font-extrabold text-slate-900">{tracked.plateNumber}</dd>
                  </div>
                  <div>
                    <dt className="text-xs font-bold text-slate-500">المخالفة</dt>
                    <dd className="font-bold text-slate-800">{tracked.tariffTitleAr}</dd>
                  </div>
                  <div>
                    <dt className="text-xs font-bold text-slate-500">القيمة</dt>
                    <dd className="tabular-nums font-extrabold text-slate-900">
                      {tracked.amountSdg !== null
                        ? formatSdg(tracked.amountSdg)
                        : 'إحالة للمحكمة'}
                    </dd>
                  </div>
                </dl>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
