import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  AlertTriangle,
  BadgeCheck,
  CheckCircle2,
  ClipboardList,
  Clock,
  CloudOff,
  Copy,
  Edit3,
  Link2,
  LogOut,
  PlusCircle,
  RefreshCw,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { Modal } from '../components/Modal';
import {
  PlateScopeBadge,
  SettlementModeBadge,
  VerdictBadge,
  ViolationStatusBadge,
} from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { ApiError, api } from '../lib/api';
import {
  formatArabicDateTime,
  formatCountdown,
  formatDurationFromMinutes,
  formatSdg,
  plateTypeLabel,
} from '../lib/format';
import { normalizePlate } from '../lib/normalizePlate';
import {
  enqueueViolation,
  getCachedTariffs,
  getQueue,
  setCachedTariffs,
  syncQueue,
  type OfflineQueuedViolation,
} from '../lib/offlineQueue';
import type {
  CreateViolationResponse,
  OfficerShiftItem,
  OfficerShiftResponse,
  PlateType,
  ReceiptVerifyResponse,
  TariffItem,
} from '../types/api';

type OfficerTab = 'create' | 'shift' | 'verify';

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

export const OfficerPage: React.FC = () => {
  const { user, logout } = useAuth();
  const toast = useToast();

  const [tab, setTab] = useState<OfficerTab>('create');

  // Network & Offline Queue State
  const [browserOnline, setBrowserOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [simOffline, setSimOffline] = useState(false);
  const [queue, setQueue] = useState<OfflineQueuedViolation[]>(() => getQueue());
  const [syncing, setSyncing] = useState(false);

  const isOffline = simOffline || !browserOnline;

  // Cached Tariffs
  const [tariffs, setTariffs] = useState<TariffItem[]>(
    () => getCachedTariffs()?.items ?? [],
  );
  const [tariffsLoading, setTariffsLoading] = useState(false);

  // Tab 1: 3-Step Fast POS Form
  const [driverName, setDriverName] = useState('');
  const [plateNumber, setPlateNumber] = useState('');
  const [plateType, setPlateType] = useState<PlateType>('PRIVATE_WHITE');
  const [selectedTariffCode, setSelectedTariffCode] = useState<string>('');
  const [issuing, setIssuing] = useState(false);
  const [issuedTicket, setIssuedTicket] =
    useState<CreateViolationResponse | null>(null);

  // Tab 2: Shift Violations + Plate Amendment
  const [shiftData, setShiftData] = useState<OfficerShiftResponse | null>(null);
  const [shiftLoading, setShiftLoading] = useState(false);
  const [amendTarget, setAmendTarget] = useState<OfficerShiftItem | null>(null);
  const [newPlateNumber, setNewPlateNumber] = useState('');
  const [amendReason, setAmendReason] = useState('');
  const [amending, setAmending] = useState(false);

  // Tab 3: Embedded QR Verifier
  const [verifyPasteUrl, setVerifyPasteUrl] = useState('');
  const [verifyRcp, setVerifyRcp] = useState('');
  const [verifySig, setVerifySig] = useState('');
  const [verifyingQr, setVerifyingQr] = useState(false);
  const [verifyResult, setVerifyResult] =
    useState<ReceiptVerifyResponse | null>(null);

  // Live ticker for 15-min amendment countdown
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 15000);
    return () => window.clearInterval(t);
  }, []);

  // Browser online/offline listeners
  useEffect(() => {
    const handleOnline = () => setBrowserOnline(true);
    const handleOffline = () => setBrowserOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Load and cache tariffs
  const loadTariffs = useCallback(async () => {
    setTariffsLoading(true);
    try {
      const res = await api.public.getTariffs();
      setTariffs(res.items);
      setCachedTariffs(res);
    } catch {
      const cached = getCachedTariffs();
      if (cached) {
        setTariffs(cached.items);
      }
    } finally {
      setTariffsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTariffs();
  }, [loadTariffs]);

  const loadShift = useCallback(async () => {
    setShiftLoading(true);
    try {
      const res = await api.officer.getShiftViolations();
      setShiftData(res);
    } catch (err) {
      if (err instanceof ApiError) {
        toast.error(err.message);
      }
    } finally {
      setShiftLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    if (tab === 'shift' && !isOffline) {
      void loadShift();
    }
  }, [tab, isOffline, loadShift]);

  // Sync offline queue
  const handleSyncQueue = useCallback(async () => {
    if (getQueue().length === 0) return;
    if (simOffline || !navigator.onLine) {
      toast.warning('لا يمكن المزامنة أثناء وضع انقطاع الاتصال.');
      return;
    }

    setSyncing(true);
    try {
      const result = await syncQueue();
      setQueue(result.remaining);
      if (result.syncedCount > 0) {
        toast.success(`تمت مزامنة ${result.syncedCount} مخالفة مع الخادم بنجاح`);
        void loadShift();
      }
      if (result.failedCount > 0) {
        toast.error(result.errors[0] || 'تعذرت مزامنة بعض المخالفات');
      }
    } finally {
      setSyncing(false);
    }
  }, [simOffline, toast, loadShift]);

  // Auto-sync when connectivity returns or simulated offline turns off
  useEffect(() => {
    if (!isOffline && queue.length > 0 && !syncing) {
      void handleSyncQueue();
    }
  }, [isOffline, queue.length, syncing, handleSyncQueue]);

  // Filtered tariffs for Step 3
  const applicableTariffs = useMemo(() => {
    return tariffs.filter(
      (t) => t.plateScope === 'ALL' || t.plateScope === plateType,
    );
  }, [tariffs, plateType]);

  const handleSelectPlateType = (nextType: PlateType) => {
    setPlateType(nextType);
    const currentTariff = tariffs.find((t) => t.code === selectedTariffCode);
    if (
      currentTariff &&
      currentTariff.plateScope !== 'ALL' &&
      currentTariff.plateScope !== nextType
    ) {
      setSelectedTariffCode('');
    }
  };

  const handleIssueViolation = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanDriver = driverName.trim();
    const cleanPlate = normalizePlate(plateNumber);
    const chosenTariff = applicableTariffs.find(
      (t) => t.code === selectedTariffCode,
    );

    if (!cleanDriver) {
      toast.error('يرجى إدخال اسم السائق.');
      return;
    }
    if (cleanPlate.length < 2) {
      toast.error('يرجى إدخال رقم لوحة صحيح.');
      return;
    }
    if (!chosenTariff) {
      toast.error('يرجى اختيار نوع المخالفة من التعريفة الرسمية.');
      return;
    }

    const clientRequestId = generateUuid();

    const queueLocally = () => {
      const updated = enqueueViolation({
        clientRequestId,
        driverName: cleanDriver,
        plateNumber: cleanPlate,
        plateType,
        tariffCode: chosenTariff.code,
        tariffTitleAr: chosenTariff.titleAr,
        amountSdg: chosenTariff.amountSdg,
        settlementMode: chosenTariff.settlementMode,
        createdAt: new Date().toISOString(),
      });
      setQueue(updated);
      setDriverName('');
      setPlateNumber('');
      setSelectedTariffCode('');
      toast.warning(
        'تم حفظ المخالفة في قائمة الانتظار المحلية وستتم مزامنتها تلقائياً عند عودة الشبكة.',
      );
    };

    if (isOffline) {
      queueLocally();
      return;
    }

    setIssuing(true);
    try {
      const res = await api.officer.createViolation({
        clientRequestId,
        driverName: cleanDriver,
        plateNumber: cleanPlate,
        plateType,
        tariffCode: chosenTariff.code,
      });
      setIssuedTicket(res);
      setDriverName('');
      setPlateNumber('');
      setSelectedTariffCode('');
      toast.success(`تم إصدار المخالفة ${res.referenceCode}`);
    } catch (err) {
      if (err instanceof ApiError && err.statusCode === 0) {
        queueLocally();
      } else if (err instanceof ApiError) {
        toast.error(err.message);
      } else {
        toast.error('تعذر إصدار المخالفة.');
      }
    } finally {
      setIssuing(false);
    }
  };

  const handleCopyCitizenUrl = async (citizenPayPath: string) => {
    const fullUrl = `${window.location.origin}${citizenPayPath}`;
    try {
      await navigator.clipboard.writeText(fullUrl);
      toast.success('تم نسخ رابط الدفع للمواطن');
    } catch {
      toast.info(fullUrl);
    }
  };

  const openAmendModal = (item: OfficerShiftItem) => {
    setAmendTarget(item);
    setNewPlateNumber('');
    setAmendReason('');
  };

  const handleAmendSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!amendTarget) return;

    const cleanNew = normalizePlate(newPlateNumber);
    if (cleanNew.length < 2 || !amendReason.trim()) {
      toast.error('يرجى إدخال رقم اللوحة الجديد وسبب التصحيح.');
      return;
    }

    setAmending(true);
    try {
      const res = await api.officer.amendPlate(amendTarget.id, {
        newPlateNumber: cleanNew,
        reason: amendReason.trim(),
      });
      toast.success(
        `تم تعديل اللوحة من ${res.oldPlateNumber} إلى ${res.newPlateNumber}`,
      );
      setAmendTarget(null);
      await loadShift();
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'تعذر تعديل رقم اللوحة.',
      );
    } finally {
      setAmending(false);
    }
  };

  const handleVerifyPaste = (raw: string) => {
    setVerifyPasteUrl(raw);
    try {
      const u = new URL(raw.startsWith('http') ? raw : `http://localhost${raw}`);
      const r = u.searchParams.get('rcp');
      const s = u.searchParams.get('sig');
      if (r) setVerifyRcp(r);
      if (s) setVerifySig(s);
    } catch {
      // Ignore partial URL input
    }
  };

  const handleVerifyQr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifyRcp.trim() || !verifySig.trim()) {
      toast.error('يرجى إدخال رقم الإيصال والتوقيع الرقمي.');
      return;
    }

    setVerifyingQr(true);
    try {
      const res = await api.public.verifyReceipt(
        verifyRcp.trim().toUpperCase(),
        verifySig.trim(),
      );
      setVerifyResult(res);
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'تعذر التحقق من الإيصال.',
      );
    } finally {
      setVerifyingQr(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top POS Status Bar */}
      <div className="rounded-2xl border border-slate-200 bg-[#0F172A] p-4 text-white shadow-md sm:p-5">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-extrabold">{user?.fullName}</h1>
              <span
                dir="ltr"
                className="rounded-lg bg-slate-800 px-2.5 py-0.5 font-mono text-xs font-bold text-emerald-300 border border-slate-700"
              >
                {user?.badgeNumber}
              </span>
            </div>
            <div className="text-xs font-semibold text-slate-300">
              {user?.departmentNameAr} • نظام التحرير الميداني السريع
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Online/Offline Pill */}
            <span
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 text-xs font-extrabold ${
                isOffline
                  ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                  : 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
              }`}
            >
              {isOffline ? (
                <>
                  <WifiOff className="h-4 w-4" />
                  <span>غير متصل (تخزين محلي)</span>
                </>
              ) : (
                <>
                  <Wifi className="h-4 w-4" />
                  <span>متصل بالخادم</span>
                </>
              )}
            </span>

            {/* Simulate Offline Toggle */}
            <button
              type="button"
              onClick={() => setSimOffline((prev) => !prev)}
              className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl border px-3.5 text-xs font-extrabold transition ${
                simOffline
                  ? 'border-amber-400 bg-amber-600 text-white'
                  : 'border-slate-600 bg-slate-800 text-slate-200 hover:bg-slate-700'
              }`}
            >
              <CloudOff className="h-4 w-4" />
              <span>محاكاة قطع النت: {simOffline ? 'مفعّل' : 'متوقف'}</span>
            </button>

            {/* Offline Queue Counter + Sync Now */}
            <div className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1">
              <span className="text-xs font-bold text-slate-200">
                انتظار المزامنة:
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-extrabold ${
                  queue.length > 0
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-slate-700 text-slate-300'
                }`}
              >
                {queue.length}
              </span>
              {queue.length > 0 && (
                <button
                  type="button"
                  disabled={syncing || isOffline}
                  onClick={() => void handleSyncQueue()}
                  className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-extrabold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {syncing ? 'جاري...' : 'مزامنة الآن'}
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => void logout()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-red-700/80 bg-red-900/40 px-3 text-xs font-extrabold text-red-200 hover:bg-red-700 hover:text-white"
            >
              <LogOut className="h-4 w-4" />
              <span>خروج</span>
            </button>
          </div>
        </div>
      </div>

      {/* 3 Large Touch Tabs */}
      <div className="grid grid-cols-1 gap-2 rounded-2xl border border-slate-200 bg-white p-2 shadow-sm sm:grid-cols-3">
        <button
          type="button"
          onClick={() => setTab('create')}
          className={`flex min-h-[52px] items-center justify-center gap-2 rounded-xl px-4 text-sm font-extrabold transition ${
            tab === 'create'
              ? 'bg-emerald-600 text-white shadow'
              : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          <PlusCircle className="h-5 w-5" />
          <span>+ تسجيل مخالفة</span>
        </button>

        <button
          type="button"
          onClick={() => setTab('shift')}
          className={`flex min-h-[52px] items-center justify-center gap-2 rounded-xl px-4 text-sm font-extrabold transition ${
            tab === 'shift'
              ? 'bg-slate-900 text-white shadow'
              : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          <ClipboardList className="h-5 w-5" />
          <span>مخالفات الوردية</span>
        </button>

        <button
          type="button"
          onClick={() => setTab('verify')}
          className={`flex min-h-[52px] items-center justify-center gap-2 rounded-xl px-4 text-sm font-extrabold transition ${
            tab === 'verify'
              ? 'bg-slate-900 text-white shadow'
              : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          <BadgeCheck className="h-5 w-5" />
          <span>فحص إيصال QR</span>
        </button>
      </div>

      {/* TAB 1: 3-Step Fast POS */}
      {tab === 'create' && (
        <div className="space-y-6">
          <form
            onSubmit={handleIssueViolation}
            className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
          >
            {/* Step 1 */}
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-900 text-xs font-extrabold text-white">
                  1
                </span>
                <label
                  htmlFor="pos-driver"
                  className="text-base font-extrabold text-slate-900"
                >
                  اسم السائق
                </label>
              </div>
              <input
                id="pos-driver"
                type="text"
                value={driverName}
                onChange={(e) => setDriverName(e.target.value)}
                placeholder="الاسم الثلاثي للسائق"
                className="min-h-[52px] w-full rounded-xl border border-slate-300 bg-slate-50 px-4 text-base font-bold text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
                required
              />
            </div>

            {/* Step 2 */}
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-900 text-xs font-extrabold text-white">
                  2
                </span>
                <span className="text-base font-extrabold text-slate-900">
                  رقم اللوحة وفئة المركبة
                </span>
              </div>

              <div className="grid gap-3 md:grid-cols-12">
                <div className="md:col-span-5">
                  <input
                    id="pos-plate"
                    type="text"
                    value={plateNumber}
                    onChange={(e) => setPlateNumber(e.target.value)}
                    placeholder="مثال: خ4-11220"
                    className="min-h-[52px] w-full rounded-xl border border-slate-300 bg-slate-50 px-4 text-base font-extrabold text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
                    required
                  />
                </div>

                <div className="grid grid-cols-2 gap-3 md:col-span-7">
                  <button
                    type="button"
                    onClick={() => handleSelectPlateType('PRIVATE_WHITE')}
                    className={`min-h-[52px] rounded-xl border-2 px-4 text-sm font-extrabold transition ${
                      plateType === 'PRIVATE_WHITE'
                        ? 'border-slate-900 bg-slate-900 text-white shadow'
                        : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    ⚪ ملاكي أبيض
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectPlateType('COMMERCIAL_GREEN')}
                    className={`min-h-[52px] rounded-xl border-2 px-4 text-sm font-extrabold transition ${
                      plateType === 'COMMERCIAL_GREEN'
                        ? 'border-emerald-700 bg-emerald-700 text-white shadow'
                        : 'border-slate-300 bg-white text-slate-800 hover:bg-emerald-50'
                    }`}
                  >
                    🟢 تجاري أخضر
                  </button>
                </div>
              </div>
            </div>

            {/* Step 3 */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-900 text-xs font-extrabold text-white">
                    3
                  </span>
                  <span className="text-base font-extrabold text-slate-900">
                    اختر المخالفة من التعريفة الرسمية ({plateTypeLabel(plateType)})
                  </span>
                </div>
                {tariffsLoading && (
                  <span className="text-xs font-bold text-slate-500">جاري التحديث...</span>
                )}
              </div>

              {applicableTariffs.length === 0 ? (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm font-bold text-amber-900">
                  لا توجد بنود تعريفة محملة حالياً. تأكد من الاتصال أولاً لحفظ اللائحة محلياً.
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {applicableTariffs.map((t) => {
                    const selected = selectedTariffCode === t.code;
                    const isCourt = t.settlementMode === 'COURT_OR_IMPOUND';

                    return (
                      <button
                        key={t.code}
                        type="button"
                        onClick={() => setSelectedTariffCode(t.code)}
                        className={`flex min-h-[96px] flex-col justify-between rounded-2xl border-2 p-4 text-right transition ${
                          selected
                            ? isCourt
                              ? 'border-red-700 bg-red-50 shadow-md'
                              : 'border-emerald-600 bg-emerald-50 shadow-md'
                            : 'border-slate-200 bg-white hover:border-slate-400'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-sm font-extrabold text-slate-900">
                            {t.titleAr}
                          </span>
                          {selected && (
                            <CheckCircle2
                              className={`h-5 w-5 shrink-0 ${
                                isCourt ? 'text-red-700' : 'text-emerald-700'
                              }`}
                            />
                          )}
                        </div>

                        <div className="mt-3 flex items-center justify-between gap-2">
                          <PlateScopeBadge scope={t.plateScope} />
                          {isCourt ? (
                            <span className="inline-flex items-center gap-1 rounded-lg bg-red-100 px-2.5 py-1 text-xs font-extrabold text-red-900 border border-red-300">
                              <Scale className="h-3.5 w-3.5" />
                              <span>بلاغ / محكمة</span>
                            </span>
                          ) : (
                            <span className="tabular-nums text-base font-extrabold text-emerald-800">
                              {formatSdg(t.amountSdg)}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={issuing}
              className={`flex min-h-[56px] w-full items-center justify-center gap-2 rounded-2xl px-6 text-lg font-extrabold text-white shadow-lg transition disabled:opacity-60 ${
                isOffline
                  ? 'bg-amber-600 hover:bg-amber-700'
                  : 'bg-emerald-600 hover:bg-emerald-700'
              }`}
            >
              <PlusCircle className="h-6 w-6" />
              <span>
                {issuing
                  ? 'جاري الإصدار...'
                  : isOffline
                    ? 'حفظ المخالفة محلياً (وضع عدم الاتصال)'
                    : 'إصدار المخالفة'}
              </span>
            </button>
          </form>

          {/* Queued Offline Drafts List */}
          {queue.length > 0 && (
            <div className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-amber-950">
                  <AlertTriangle className="h-5 w-5 text-amber-700" />
                  <h2 className="text-base font-extrabold">
                    مخالفات محفوظة محلياً بانتظار المزامنة ({queue.length})
                  </h2>
                </div>
                <button
                  type="button"
                  disabled={syncing || isOffline}
                  onClick={() => void handleSyncQueue()}
                  className="min-h-[40px] rounded-xl bg-amber-800 px-4 text-xs font-extrabold text-white hover:bg-amber-900 disabled:opacity-50"
                >
                  {syncing ? 'جاري المزامنة...' : 'مزامنة الآن'}
                </button>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                {queue.map((q) => (
                  <div
                    key={q.clientRequestId}
                    className="rounded-xl border border-amber-200 bg-white p-3.5 text-sm"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-extrabold text-slate-900">
                        {q.plateNumber}
                      </span>
                      <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-extrabold text-amber-900 border border-amber-300">
                        بانتظار المزامنة
                      </span>
                    </div>
                    <div className="mt-1 text-xs font-bold text-slate-700">
                      {q.driverName} • {q.tariffTitleAr}
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500">
                      {formatArabicDateTime(q.createdAt)} •{' '}
                      {q.settlementMode === 'COURT_OR_IMPOUND'
                        ? 'إحالة للمحكمة'
                        : formatSdg(q.amountSdg)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Shift Violations */}
      {tab === 'shift' && (
        <div className="space-y-5">
          {shiftData && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="text-xs font-bold text-slate-500">الإجمالي (24 ساعة)</div>
                <div className="mt-1 tabular-nums text-2xl font-extrabold text-slate-900">
                  {shiftData.summary.total}
                </div>
              </div>
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 shadow-sm">
                <div className="text-xs font-bold text-emerald-800">المسددة</div>
                <div className="mt-1 tabular-nums text-2xl font-extrabold text-emerald-900">
                  {shiftData.summary.paid}
                </div>
              </div>
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 shadow-sm">
                <div className="text-xs font-bold text-amber-800">غير المسددة</div>
                <div className="mt-1 tabular-nums text-2xl font-extrabold text-amber-900">
                  {shiftData.summary.unpaid}
                </div>
              </div>
              <div className="rounded-2xl border border-red-200 bg-red-50 p-4 shadow-sm">
                <div className="text-xs font-bold text-red-800">محكمة / حجز</div>
                <div className="mt-1 tabular-nums text-2xl font-extrabold text-red-900">
                  {shiftData.summary.courtOrImpound}
                </div>
              </div>
              <div className="col-span-2 rounded-2xl border border-slate-200 bg-[#0F172A] p-4 text-white shadow-sm sm:col-span-1">
                <div className="text-xs font-bold text-slate-300">التحصيل المؤكد</div>
                <div className="mt-1 tabular-nums text-lg font-extrabold text-emerald-400">
                  {formatSdg(shiftData.summary.collectedSdg)}
                </div>
              </div>
            </div>
          )}

          <div className="flex items-center justify-between">
            <h2 className="text-lg font-extrabold text-slate-900">
              سجل مخالفات الوردية الحالية
            </h2>
            <button
              type="button"
              disabled={shiftLoading || isOffline}
              onClick={() => void loadShift()}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-xs font-extrabold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-4 w-4 ${shiftLoading ? 'animate-spin' : ''}`}
              />
              <span>تحديث القائمة</span>
            </button>
          </div>

          {!shiftData || shiftData.items.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm font-bold text-slate-500">
              {shiftLoading
                ? 'جاري تحميل مخالفات الوردية...'
                : 'لم يتم تسجيل مخالفات خلال آخر 24 ساعة.'}
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {shiftData.items.map((item) => {
                const amendCountdown = formatCountdown(item.amendExpiresAt, nowMs);
                return (
                  <div
                    key={item.id}
                    className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                  >
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span
                          dir="ltr"
                          className="font-mono text-base font-extrabold text-slate-900"
                        >
                          {item.referenceCode}
                        </span>
                        <ViolationStatusBadge status={item.status} />
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-base font-extrabold text-slate-900">
                          {item.plateNumber}
                        </span>
                        <PlateScopeBadge scope={item.plateType} />
                        {item.amendmentCount > 0 && (
                          <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900 border border-amber-300">
                            معدّلة ({item.amendmentCount})
                          </span>
                        )}
                      </div>

                      <div className="text-sm font-bold text-slate-700">
                        {item.driverName} — {item.tariffTitleAr}
                      </div>

                      <div className="flex items-center justify-between text-xs text-slate-500">
                        <span>{formatArabicDateTime(item.issuedAt)}</span>
                        <span className="tabular-nums text-sm font-extrabold text-slate-900">
                          {item.settlementMode === 'COURT_OR_IMPOUND'
                            ? 'إحالة للمحكمة'
                            : formatSdg(item.amountSdg)}
                        </span>
                      </div>
                    </div>

                    {item.canAmend && (
                      <div className="mt-4 border-t border-slate-100 pt-3">
                        <button
                          type="button"
                          onClick={() => openAmendModal(item)}
                          className="flex min-h-[44px] w-full items-center justify-between rounded-xl border border-amber-400 bg-amber-50 px-4 py-2 text-xs font-extrabold text-amber-950 hover:bg-amber-100"
                        >
                          <span className="inline-flex items-center gap-1.5">
                            <Edit3 className="h-4 w-4" />
                            <span>تصحيح رقم اللوحة</span>
                          </span>
                          <span className="inline-flex items-center gap-1 text-amber-800">
                            <Clock className="h-3.5 w-3.5" />
                            <span>متبقي {amendCountdown.label}</span>
                          </span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: Embedded QR Receipt Verifier */}
      {tab === 'verify' && (
        <div className="mx-auto max-w-2xl space-y-5">
          <form
            onSubmit={handleVerifyQr}
            className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
          >
            <div>
              <label
                htmlFor="pos-verify-url"
                className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-600"
              >
                <Link2 className="h-3.5 w-3.5" />
                <span>الصق رابط التحقق من QR لاستخراج البيانات تلقائياً</span>
              </label>
              <input
                id="pos-verify-url"
                type="text"
                dir="ltr"
                value={verifyPasteUrl}
                onChange={(e) => handleVerifyPaste(e.target.value)}
                placeholder="http://localhost:5173/verify?rcp=RCP-2026-500001&sig=..."
                className="min-h-[46px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-left font-mono text-xs text-slate-700"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="pos-verify-rcp"
                  className="mb-1 block text-xs font-extrabold text-slate-700"
                >
                  رقم الإيصال (rcp)
                </label>
                <input
                  id="pos-verify-rcp"
                  type="text"
                  dir="ltr"
                  value={verifyRcp}
                  onChange={(e) => setVerifyRcp(e.target.value)}
                  placeholder="RCP-2026-500001"
                  className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-left font-mono text-sm font-bold text-slate-900"
                  required
                />
              </div>

              <div>
                <label
                  htmlFor="pos-verify-sig"
                  className="mb-1 block text-xs font-extrabold text-slate-700"
                >
                  التوقيع الرقمي (sig)
                </label>
                <input
                  id="pos-verify-sig"
                  type="text"
                  dir="ltr"
                  value={verifySig}
                  onChange={(e) => setVerifySig(e.target.value)}
                  placeholder="HMAC-SHA256 hex"
                  className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-left font-mono text-xs font-bold text-slate-900"
                  required
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={verifyingQr}
              className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-6 text-base font-extrabold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              <BadgeCheck className="h-5 w-5" />
              <span>{verifyingQr ? 'جاري الفحص...' : 'فحص الإيصال الآن'}</span>
            </button>
          </form>

          {verifyResult && (
            <div
              className={`rounded-2xl border-2 p-5 shadow-sm ${
                verifyResult.verdict === 'VALID_ACTIVE'
                  ? 'border-emerald-500 bg-emerald-50'
                  : verifyResult.verdict === 'VALID_EXPIRED_GRACE'
                    ? 'border-amber-400 bg-amber-50'
                    : 'border-red-500 bg-red-50'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {verifyResult.verdict === 'VALID_ACTIVE' ? (
                    <ShieldCheck className="h-6 w-6 text-emerald-700" />
                  ) : verifyResult.verdict === 'VALID_EXPIRED_GRACE' ? (
                    <AlertTriangle className="h-6 w-6 text-amber-700" />
                  ) : (
                    <ShieldAlert className="h-6 w-6 text-red-700" />
                  )}
                  <span className="text-base font-extrabold text-slate-900">
                    {verifyResult.verdict === 'VALID_ACTIVE'
                      ? 'إيصال أصلي وساري الحماية الميدانية'
                      : verifyResult.verdict === 'VALID_EXPIRED_GRACE'
                        ? 'إيصال أصلي — انتهت مهلة 24 ساعة'
                        : 'إيصال مزوّر أو غير صالح'}
                  </span>
                </div>
                <VerdictBadge verdict={verifyResult.verdict} />
              </div>

              {verifyResult.verdict !== 'TAMPERED_OR_NOT_FOUND' && (
                <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-white p-4 text-sm">
                  <div>
                    <div className="text-xs text-slate-500">رقم اللوحة</div>
                    <div className="font-extrabold text-slate-900">
                      {verifyResult.plateNumber}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">المبلغ المدفوع</div>
                    <div className="tabular-nums font-extrabold text-emerald-700">
                      {formatSdg(verifyResult.amountSdg)}
                    </div>
                  </div>
                  <div className="col-span-2">
                    <div className="text-xs text-slate-500">المخالفة</div>
                    <div className="font-bold text-slate-800">
                      {verifyResult.tariffTitleAr}
                    </div>
                  </div>
                  {typeof verifyResult.remainingMinutes === 'number' &&
                    verifyResult.verdict === 'VALID_ACTIVE' && (
                      <div className="col-span-2 text-xs font-extrabold text-emerald-800">
                        المتبقي للحماية الميدانية:{' '}
                        {formatDurationFromMinutes(verifyResult.remainingMinutes)}
                      </div>
                    )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Instant Ticket Confirmation Modal */}
      <Modal
        open={Boolean(issuedTicket)}
        onClose={() => setIssuedTicket(null)}
        title="تم إصدار المخالفة وتوثيقها في السجل"
      >
        {issuedTicket && (
          <div className="space-y-4 text-center">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="text-xs font-bold text-slate-500">الرقم المرجعي للمخالفة</div>
              <div
                dir="ltr"
                className="mt-1 font-mono text-2xl font-extrabold text-slate-900"
              >
                {issuedTicket.referenceCode}
              </div>
              <div className="mt-2 flex items-center justify-center gap-2">
                <ViolationStatusBadge status={issuedTicket.status} />
                <SettlementModeBadge mode={issuedTicket.settlementMode} />
              </div>
            </div>

            <div className="flex flex-col items-center rounded-xl border border-slate-200 bg-white p-4">
              <QRCodeSVG
                value={`${window.location.origin}${issuedTicket.citizenPayPath}`}
                size={170}
                includeMargin
              />
              <span className="mt-2 text-xs font-bold text-slate-600">
                امسح الرمز لفتح صفحة المواطن مباشرة
              </span>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-sm">
              <div className="font-bold text-slate-800">
                {issuedTicket.driverName} — {issuedTicket.plateNumber}
              </div>
              <div className="mt-1 text-xs font-semibold text-slate-600">
                {issuedTicket.tariffTitleAr}
              </div>
              <div className="mt-2 tabular-nums text-lg font-extrabold text-emerald-700">
                {issuedTicket.settlementMode === 'COURT_OR_IMPOUND'
                  ? 'إحالة للقسم / المحكمة — لا تُسدَّد فورياً'
                  : formatSdg(issuedTicket.amountSdg)}
              </div>
            </div>

            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => void handleCopyCitizenUrl(issuedTicket.citizenPayPath)}
                className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-xs font-extrabold text-slate-900 hover:bg-slate-50"
              >
                <Copy className="h-4 w-4" />
                <span>نسخ رابط السداد للمواطن</span>
              </button>
              <button
                type="button"
                onClick={() => setIssuedTicket(null)}
                className="min-h-[48px] rounded-xl bg-slate-900 px-6 text-xs font-extrabold text-white hover:bg-slate-800"
              >
                مخالفة جديدة
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Controlled Plate Amendment Modal */}
      <Modal
        open={Boolean(amendTarget)}
        onClose={() => setAmendTarget(null)}
        title="تصحيح رقم اللوحة (تعديل مقيّد موثق)"
      >
        {amendTarget && (
          <form onSubmit={handleAmendSubmit} className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-sm">
              <div className="text-xs font-bold text-slate-500">رقم اللوحة الحالي</div>
              <div className="mt-0.5 text-lg font-extrabold text-slate-900">
                {amendTarget.plateNumber}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                يُسمح للضابط بتعديل واحد فقط خلال 15 دقيقة من الإصدار، ويُحفظ التعديل في سجل التدقيق.
              </div>
            </div>

            <div>
              <label
                htmlFor="amend-new-plate"
                className="mb-1.5 block text-sm font-bold text-slate-800"
              >
                رقم اللوحة الجديد الصحيح
              </label>
              <input
                id="amend-new-plate"
                type="text"
                value={newPlateNumber}
                onChange={(e) => setNewPlateNumber(e.target.value)}
                placeholder="أدخل رقم اللوحة الصحيح"
                className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-base font-bold text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
                required
              />
            </div>

            <div>
              <label
                htmlFor="amend-reason"
                className="mb-1.5 block text-sm font-bold text-slate-800"
              >
                سبب التعديل (إلزامي للتدقيق)
              </label>
              <input
                id="amend-reason"
                type="text"
                value={amendReason}
                onChange={(e) => setAmendReason(e.target.value)}
                placeholder="مثال: تصحيح خطأ إدخال في الرقم الأخير"
                className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-sm font-semibold text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
                required
              />
            </div>

            <div className="flex gap-2.5 pt-2">
              <button
                type="submit"
                disabled={amending}
                className="min-h-[48px] flex-1 rounded-xl bg-amber-600 px-4 text-sm font-extrabold text-white hover:bg-amber-700 disabled:opacity-60"
              >
                {amending ? 'جاري التعديل...' : 'تأكيد تصحيح اللوحة'}
              </button>
              <button
                type="button"
                onClick={() => setAmendTarget(null)}
                className="min-h-[48px] rounded-xl border border-slate-300 bg-white px-5 text-sm font-extrabold text-slate-700 hover:bg-slate-50"
              >
                إلغاء
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
