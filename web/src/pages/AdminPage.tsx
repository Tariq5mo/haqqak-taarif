import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Coins,
  Eye,
  FileWarning,
  Lock,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { Modal } from '../components/Modal';
import {
  DisputeStatusBadge,
  PlateScopeBadge,
  SettlementModeBadge,
  ViolationStatusBadge,
} from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { ApiError, api } from '../lib/api';
import { formatArabicDateTime, formatSdg } from '../lib/format';
import type {
  AdminDashboardSummary,
  AdminDisputeItem,
  AdminViolationItem,
  AnomalyItem,
  AuditEventItem,
  DepartmentItem,
  DisputeStatus,
  TariffItem,
  VerifyAuditChainResponse,
  ViolationStatus,
} from '../types/api';

type AdminTab = 'summary' | 'disputes' | 'tariffs' | 'integrity';

export const AdminPage: React.FC = () => {
  const { user } = useAuth();
  const toast = useToast();
  const isAdmin = user?.role === 'ADMIN';
  const isAuditor = user?.role === 'AUDITOR';

  const [tab, setTab] = useState<AdminTab>('summary');

  // Tab 1: Summary & Violations Reconciliation
  const [summary, setSummary] = useState<AdminDashboardSummary | null>(null);
  const [departments, setDepartments] = useState<DepartmentItem[]>([]);
  const [violations, setViolations] = useState<AdminViolationItem[]>([]);
  const [violationsTotal, setViolationsTotal] = useState(0);
  const [vPage, setVPage] = useState(1);
  const [vDeptFilter, setVDeptFilter] = useState('');
  const [vStatusFilter, setVStatusFilter] = useState<ViolationStatus | ''>('');
  const [vSearch, setVSearch] = useState('');
  const [loadingSummary, setLoadingSummary] = useState(false);

  // Tab 2: Disputes
  const [disputes, setDisputes] = useState<AdminDisputeItem[]>([]);
  const [disputesTotal, setDisputesTotal] = useState(0);
  const [dPage, setDPage] = useState(1);
  const [dStatusFilter, setDStatusFilter] = useState<DisputeStatus | ''>('');
  const [loadingDisputes, setLoadingDisputes] = useState(false);

  const [reviewTarget, setReviewTarget] = useState<AdminDisputeItem | null>(null);
  const [reviewStatus, setReviewStatus] = useState<'UNDER_REVIEW' | 'APPROVED' | 'REJECTED'>('APPROVED');
  const [reviewResponse, setReviewResponse] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  // Tab 3: Tariffs
  const [tariffs, setTariffs] = useState<TariffItem[]>([]);
  const [catalogVersion, setCatalogVersion] = useState<number | null>(null);
  const [loadingTariffs, setLoadingTariffs] = useState(false);
  const [editTariffTarget, setEditTariffTarget] = useState<TariffItem | null>(null);
  const [newAmountSdg, setNewAmountSdg] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [updatingTariff, setUpdatingTariff] = useState(false);

  // Tab 4: Anomalies & Audit Chain
  const [anomalies, setAnomalies] = useState<AnomalyItem[]>([]);
  const [anomaliesGeneratedAt, setAnomaliesGeneratedAt] = useState<string | null>(null);
  const [auditEvents, setAuditEvents] = useState<AuditEventItem[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [aPage, setAPage] = useState(1);
  const [aEntityType, setAEntityType] = useState('');
  const [loadingIntegrity, setLoadingIntegrity] = useState(false);
  const [verifyingChain, setVerifyingChain] = useState(false);
  const [chainResult, setChainResult] = useState<VerifyAuditChainResponse | null>(null);

  const loadSummaryAndViolations = useCallback(async () => {
    setLoadingSummary(true);
    try {
      const [sumRes, deptRes, violRes] = await Promise.all([
        api.admin.getSummary(),
        api.public.getDepartments(),
        api.admin.getViolations({
          departmentId: vDeptFilter || undefined,
          status: vStatusFilter || undefined,
          search: vSearch.trim() || undefined,
          page: vPage,
          limit: 20,
        }),
      ]);
      setSummary(sumRes);
      setDepartments(deptRes.items);
      setViolations(violRes.items);
      setViolationsTotal(violRes.total);
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'تعذر تحميل ملخص الإدارة.',
      );
    } finally {
      setLoadingSummary(false);
    }
  }, [vDeptFilter, vStatusFilter, vSearch, vPage, toast]);

  const loadDisputes = useCallback(async () => {
    setLoadingDisputes(true);
    try {
      const res = await api.admin.getDisputes({
        status: dStatusFilter || undefined,
        page: dPage,
        limit: 20,
      });
      setDisputes(res.items);
      setDisputesTotal(res.total);
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'تعذر تحميل قائمة الاعتراضات.',
      );
    } finally {
      setLoadingDisputes(false);
    }
  }, [dStatusFilter, dPage, toast]);

  const loadTariffs = useCallback(async () => {
    setLoadingTariffs(true);
    try {
      const res = await api.admin.getTariffsCatalog();
      setTariffs(res.items);
      setCatalogVersion(res.catalogVersion);
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'تعذر تحميل لائحة الرسوم.',
      );
    } finally {
      setLoadingTariffs(false);
    }
  }, [toast]);

  const loadIntegrity = useCallback(async () => {
    setLoadingIntegrity(true);
    try {
      const [anomRes, auditRes] = await Promise.all([
        api.admin.getAnomalies(),
        api.admin.getAuditEvents({
          page: aPage,
          limit: 20,
          entityType: aEntityType || undefined,
        }),
      ]);
      setAnomalies(anomRes.items);
      setAnomaliesGeneratedAt(anomRes.generatedAt);
      setAuditEvents(auditRes.items);
      setAuditTotal(auditRes.total);
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'تعذر تحميل بيانات النزاهة والتدقيق.',
      );
    } finally {
      setLoadingIntegrity(false);
    }
  }, [aPage, aEntityType, toast]);

  useEffect(() => {
    if (tab === 'summary') void loadSummaryAndViolations();
  }, [tab, loadSummaryAndViolations]);

  useEffect(() => {
    if (tab === 'disputes') void loadDisputes();
  }, [tab, loadDisputes]);

  useEffect(() => {
    if (tab === 'tariffs') void loadTariffs();
  }, [tab, loadTariffs]);

  useEffect(() => {
    if (tab === 'integrity') void loadIntegrity();
  }, [tab, loadIntegrity]);

  const handleSearchViolations = (e: React.FormEvent) => {
    e.preventDefault();
    setVPage(1);
    void loadSummaryAndViolations();
  };

  const openReviewModal = (item: AdminDisputeItem) => {
    setReviewTarget(item);
    setReviewStatus(item.status === 'OPEN' ? 'UNDER_REVIEW' : 'APPROVED');
    setReviewResponse(item.adminResponse || '');
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewTarget) return;

    if (
      (reviewStatus === 'APPROVED' || reviewStatus === 'REJECTED') &&
      !reviewResponse.trim()
    ) {
      toast.error('يجب كتابة رد الإدارة عند اعتماد أو رفض الاعتراض.');
      return;
    }

    setSubmittingReview(true);
    try {
      await api.admin.reviewDispute(reviewTarget.id, {
        status: reviewStatus,
        adminResponse: reviewResponse.trim() || undefined,
      });
      toast.success('تم تحديث حالة الاعتراض وتسجيلها في سجل التدقيق');
      setReviewTarget(null);
      await loadDisputes();
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'تعذر مراجعة الاعتراض.',
      );
    } finally {
      setSubmittingReview(false);
    }
  };

  const openEditTariffModal = (t: TariffItem) => {
    setEditTariffTarget(t);
    setNewAmountSdg(t.amountSdg !== null ? String(t.amountSdg) : '');
    setCurrentPassword('');
  };

  const handleTariffUpdateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTariffTarget) return;

    const amountNum = Number(newAmountSdg);
    if (!Number.isInteger(amountNum) || amountNum < 1) {
      toast.error('يرجى إدخال مبلغ صحيح أكبر من صفر.');
      return;
    }
    if (!currentPassword) {
      toast.error('يرجى إدخال كلمة المرور الحالية لإعادة التحقق.');
      return;
    }

    setUpdatingTariff(true);
    try {
      const res = await api.admin.updateTariff(editTariffTarget.id, {
        amountSdg: amountNum,
        currentPassword,
      });
      toast.success(
        `تم تحديث ${res.titleAr} إلى الإصدار v${res.version} (${res.cacheInvalidated ? 'تم تحديث الكاش' : 'بدون كاش'})`,
      );
      setEditTariffTarget(null);
      await loadTariffs();
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'تعذر تحديث التعريفة.',
      );
    } finally {
      setUpdatingTariff(false);
    }
  };

  const handleVerifyAuditChain = async () => {
    setVerifyingChain(true);
    try {
      const res = await api.admin.verifyAuditChain();
      setChainResult(res);
      if (res.intact) {
        toast.success(`السلسلة سليمة — تم التحقق من ${res.checkedCount} حدثاً`);
      } else {
        toast.error(`تم رصد عبث في سجل التدقيق عند السجل #${res.brokenAtSeq}`);
      }
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'تعذر التحقق من سلسلة التدقيق.',
      );
    } finally {
      setVerifyingChain(false);
    }
  };

  const vTotalPages = Math.max(1, Math.ceil(violationsTotal / 20));
  const dTotalPages = Math.max(1, Math.ceil(disputesTotal / 20));
  const aTotalPages = Math.max(1, Math.ceil(auditTotal / 20));

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-[#0F172A] p-6 text-white shadow-md sm:flex-row sm:items-center">
        <div>
          <div className="text-xs font-bold text-emerald-300">
            الرقابة المركزية والمطابقة المالية
          </div>
          <h1 className="mt-1 text-2xl font-extrabold sm:text-3xl">
            لوحة الإدارة والتدقيق والشفافية
          </h1>
          <p className="mt-1 text-xs font-semibold text-slate-300">
            {user?.fullName} ({user?.badgeNumber}) • {user?.departmentNameAr}
          </p>
        </div>

        {isAuditor && (
          <div className="inline-flex items-center gap-2 rounded-xl border border-amber-400 bg-amber-500/20 px-4 py-2 text-sm font-extrabold text-amber-200">
            <Eye className="h-5 w-5" />
            <span>وضع المراقبة — قراءة فقط</span>
          </div>
        )}
      </div>

      {/* 4 Clean Tabs */}
      <div className="grid grid-cols-2 gap-2 rounded-2xl border border-slate-200 bg-white p-2 shadow-sm lg:grid-cols-4">
        {(
          [
            { id: 'summary', label: 'الملخص والمطابقة المالية', icon: BarChart3 },
            { id: 'disputes', label: 'الاعتراضات', icon: FileWarning },
            { id: 'tariffs', label: 'لائحة الرسوم', icon: Coins },
            { id: 'integrity', label: 'النزاهة وكشف الشذوذ', icon: ShieldCheck },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-3 text-xs font-extrabold sm:text-sm transition ${
                active
                  ? 'bg-slate-900 text-white shadow'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: SUMMARY & RECONCILIATION */}
      {tab === 'summary' && (
        <div className="space-y-6">
          {summary && (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="text-xs font-bold text-slate-500">إجمالي المخالفات</div>
                  <div className="mt-1 tabular-nums text-2xl font-extrabold text-slate-900">
                    {summary.totals.totalViolations}
                  </div>
                </div>

                <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 shadow-sm">
                  <div className="text-xs font-bold text-emerald-800">المحصّلة بالجنيه</div>
                  <div className="mt-1 tabular-nums text-lg font-extrabold text-emerald-950">
                    {formatSdg(summary.totals.collectedSdg)}
                  </div>
                  <div className="text-[11px] font-bold text-emerald-700">
                    {summary.totals.paidCount} مخالفة مدفوعة
                  </div>
                </div>

                <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 shadow-sm">
                  <div className="text-xs font-bold text-amber-800">غير المدفوعة</div>
                  <div className="mt-1 tabular-nums text-2xl font-extrabold text-amber-950">
                    {summary.totals.unpaidCount}
                  </div>
                </div>

                <div className="rounded-2xl border border-red-200 bg-red-50 p-4 shadow-sm">
                  <div className="text-xs font-bold text-red-800">المحوّلة للمحكمة</div>
                  <div className="mt-1 tabular-nums text-2xl font-extrabold text-red-950">
                    {summary.totals.courtCount}
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="text-xs font-bold text-slate-500">الاعتراضات المفتوحة</div>
                  <div className="mt-1 tabular-nums text-2xl font-extrabold text-amber-700">
                    {summary.totals.openDisputesCount}
                  </div>
                </div>

                <div className="rounded-2xl border border-red-200 bg-white p-4 shadow-sm">
                  <div className="text-xs font-bold text-slate-500">تنبيهات الشذوذ</div>
                  <div className="mt-1 tabular-nums text-2xl font-extrabold text-red-700">
                    {summary.totals.anomalyCount}
                  </div>
                </div>
              </div>

              {/* Department Breakdown Table */}
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="border-b border-slate-200 bg-slate-50 px-5 py-3.5 text-sm font-extrabold text-slate-900">
                  التوزيع حسب الإدارات والأقسام
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-right text-sm">
                    <thead className="bg-slate-50 text-xs font-extrabold text-slate-600">
                      <tr>
                        <th className="px-4 py-3">القسم</th>
                        <th className="px-4 py-3">الإجمالي</th>
                        <th className="px-4 py-3">مدفوعة</th>
                        <th className="px-4 py-3">غير مدفوعة</th>
                        <th className="px-4 py-3">محكمة</th>
                        <th className="px-4 py-3">المحصّل</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {summary.byDepartment.map((dept) => (
                        <tr key={dept.departmentId} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3 font-extrabold text-slate-900">
                            {dept.nameAr}
                            <span
                              dir="ltr"
                              className="mr-2 font-mono text-[11px] font-semibold text-slate-500"
                            >
                              ({dept.code})
                            </span>
                          </td>
                          <td className="px-4 py-3 tabular-nums font-bold">
                            {dept.totalViolations}
                          </td>
                          <td className="px-4 py-3 tabular-nums font-bold text-emerald-700">
                            {dept.paidCount}
                          </td>
                          <td className="px-4 py-3 tabular-nums font-bold text-amber-700">
                            {dept.unpaidCount}
                          </td>
                          <td className="px-4 py-3 tabular-nums font-bold text-red-700">
                            {dept.courtCount}
                          </td>
                          <td className="px-4 py-3 tabular-nums font-extrabold text-slate-900">
                            {formatSdg(dept.collectedSdg)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {/* Filterable Violations Reconciliation Table */}
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-extrabold text-slate-900">
                جدول مطابقة المخالفات والمعاملات البنكية
              </h2>
              <button
                type="button"
                onClick={() => void loadSummaryAndViolations()}
                disabled={loadingSummary}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-extrabold text-slate-800 hover:bg-slate-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loadingSummary ? 'animate-spin' : ''}`}
                />
                <span>تحديث</span>
              </button>
            </div>

            <form
              onSubmit={handleSearchViolations}
              className="grid gap-3 md:grid-cols-12"
            >
              <div className="md:col-span-3">
                <select
                  value={vDeptFilter}
                  onChange={(e) => {
                    setVDeptFilter(e.target.value);
                    setVPage(1);
                  }}
                  aria-label="تصفية حسب القسم"
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm font-bold text-slate-800"
                >
                  <option value="">كل الأقسام</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.nameAr}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-3">
                <select
                  value={vStatusFilter}
                  onChange={(e) => {
                    setVStatusFilter(e.target.value as ViolationStatus | '');
                    setVPage(1);
                  }}
                  aria-label="تصفية حسب الحالة"
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm font-bold text-slate-800"
                >
                  <option value="">كل الحالات</option>
                  <option value="UNPAID">غير مسددة</option>
                  <option value="PAID">تم السداد</option>
                  <option value="REFERRED_TO_COURT">محالة للمحكمة</option>
                  <option value="PAYMENT_PENDING">قيد المعالجة</option>
                </select>
              </div>

              <div className="md:col-span-4">
                <input
                  type="text"
                  value={vSearch}
                  onChange={(e) => setVSearch(e.target.value)}
                  placeholder="بحث بالمرجع أو اللوحة أو اسم السائق..."
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-sm font-semibold text-slate-900"
                />
              </div>

              <div className="md:col-span-2">
                <button
                  type="submit"
                  className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 text-sm font-extrabold text-white hover:bg-slate-800"
                >
                  <Search className="h-4 w-4" />
                  <span>بحث</span>
                </button>
              </div>
            </form>

            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs sm:text-sm">
                <thead className="bg-slate-50 text-xs font-extrabold text-slate-600">
                  <tr>
                    <th className="px-3 py-3">المرجع</th>
                    <th className="px-3 py-3">اللوحة / السائق</th>
                    <th className="px-3 py-3">المخالفة</th>
                    <th className="px-3 py-3">القسم / الضابط</th>
                    <th className="px-3 py-3">المبلغ</th>
                    <th className="px-3 py-3">الحالة</th>
                    <th className="px-3 py-3">مرجع بنكك / التعديلات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {violations.map((v) => (
                    <tr key={v.id} className="hover:bg-slate-50/70">
                      <td className="px-3 py-3">
                        <div dir="ltr" className="font-mono font-extrabold text-slate-900 text-right">
                          {v.referenceCode}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {formatArabicDateTime(v.issuedAt)}
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <div className="font-extrabold text-slate-900">{v.plateNumber}</div>
                        <div className="text-xs text-slate-600">{v.driverName}</div>
                      </td>
                      <td className="px-3 py-3 font-semibold text-slate-800">
                        <div>{v.tariffTitleAr}</div>
                        <div className="mt-1">
                          <PlateScopeBadge scope={v.plateType} />
                        </div>
                      </td>
                      <td className="px-3 py-3 text-xs">
                        <div className="font-bold text-slate-800">{v.departmentNameAr}</div>
                        <div className="text-slate-500">
                          {v.officerName} ({v.officerBadge})
                        </div>
                      </td>
                      <td className="px-3 py-3 tabular-nums font-extrabold text-slate-900">
                        {v.amountSdg !== null ? formatSdg(v.amountSdg) : 'محكمة'}
                      </td>
                      <td className="px-3 py-3">
                        <ViolationStatusBadge status={v.status} />
                      </td>
                      <td className="px-3 py-3 text-xs">
                        {v.providerTxRef ? (
                          <div dir="ltr" className="font-mono font-bold text-emerald-800 text-right">
                            {v.providerTxRef}
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                        {v.amendmentCount > 0 && (
                          <span className="mt-1 inline-block rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                            تعديلات: {v.amendmentCount}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {violations.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-sm text-slate-500">
                        لا توجد مخالفات مطابقة لمرشحات البحث.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {vTotalPages > 1 && (
              <div className="flex items-center justify-between pt-2 text-xs font-bold">
                <span>
                  صفحة {vPage} من {vTotalPages} (الإجمالي: {violationsTotal})
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={vPage <= 1}
                    onClick={() => setVPage((p) => Math.max(1, p - 1))}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 disabled:opacity-40"
                  >
                    السابق
                  </button>
                  <button
                    type="button"
                    disabled={vPage >= vTotalPages}
                    onClick={() => setVPage((p) => p + 1)}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 disabled:opacity-40"
                  >
                    التالي
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: DISPUTES */}
      {tab === 'disputes' && (
        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-slate-500" />
              {(
                [
                  { value: '', label: 'الكل' },
                  { value: 'OPEN', label: 'مفتوحة (OPEN)' },
                  { value: 'UNDER_REVIEW', label: 'قيد المراجعة' },
                  { value: 'APPROVED', label: 'مقبولة' },
                  { value: 'REJECTED', label: 'مرفوضة' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => {
                    setDStatusFilter(opt.value);
                    setDPage(1);
                  }}
                  className={`min-h-[38px] rounded-xl px-3.5 text-xs font-extrabold transition ${
                    dStatusFilter === opt.value
                      ? 'bg-slate-900 text-white'
                      : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => void loadDisputes()}
              disabled={loadingDisputes}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-300 px-3 text-xs font-extrabold text-slate-800 hover:bg-slate-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loadingDisputes ? 'animate-spin' : ''}`}
              />
              <span>تحديث</span>
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs sm:text-sm">
              <thead className="bg-slate-50 text-xs font-extrabold text-slate-600">
                <tr>
                  <th className="px-3 py-3">التتبع / المرجع</th>
                  <th className="px-3 py-3">اللوحة / السائق</th>
                  <th className="px-3 py-3">سبب الاعتراض</th>
                  <th className="px-3 py-3">الحالة</th>
                  <th className="px-3 py-3">رد الإدارة</th>
                  {isAdmin && <th className="px-3 py-3">الإجراء</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {disputes.map((d) => {
                  const canReview =
                    isAdmin &&
                    (d.status === 'OPEN' || d.status === 'UNDER_REVIEW');

                  return (
                    <tr key={d.id} className="hover:bg-slate-50/70">
                      <td className="px-3 py-3">
                        <div dir="ltr" className="font-mono font-extrabold text-slate-900 text-right">
                          {d.trackingCode}
                        </div>
                        <div dir="ltr" className="font-mono text-xs text-slate-500 text-right">
                          {d.violationRef}
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <div className="font-extrabold text-slate-900">{d.plateNumber}</div>
                        <div className="text-xs text-slate-600">{d.driverName}</div>
                        {d.citizenPhone && (
                          <div dir="ltr" className="font-mono text-[11px] text-slate-500 text-right">
                            {d.citizenPhone}
                          </div>
                        )}
                      </td>
                      <td className="max-w-xs px-3 py-3">
                        <div className="font-bold text-slate-800">{d.tariffTitleAr}</div>
                        <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                          {d.reason}
                        </p>
                      </td>
                      <td className="px-3 py-3">
                        <DisputeStatusBadge status={d.status} />
                        <div className="mt-1 text-[11px] text-slate-400">
                          {formatArabicDateTime(d.createdAt)}
                        </div>
                      </td>
                      <td className="max-w-xs px-3 py-3 text-xs">
                        {d.adminResponse ? (
                          <div>
                            <p className="font-bold text-slate-800">{d.adminResponse}</p>
                            {d.reviewedByName && (
                              <span className="text-[11px] text-slate-500">
                                {d.reviewedByName}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      {isAdmin && (
                        <td className="px-3 py-3">
                          {canReview ? (
                            <button
                              type="button"
                              onClick={() => openReviewModal(d)}
                              className="min-h-[38px] rounded-xl bg-slate-900 px-3.5 text-xs font-extrabold text-white hover:bg-slate-800"
                            >
                              مراجعة والرد
                            </button>
                          ) : (
                            <span className="text-xs font-bold text-slate-400">
                              منتهٍ
                            </span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
                {disputes.length === 0 && (
                  <tr>
                    <td
                      colSpan={isAdmin ? 6 : 5}
                      className="py-8 text-center text-sm text-slate-500"
                    >
                      لا توجد اعتراضات مسجلة.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {dTotalPages > 1 && (
            <div className="flex items-center justify-between pt-2 text-xs font-bold">
              <span>
                صفحة {dPage} من {dTotalPages} (الإجمالي: {disputesTotal})
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={dPage <= 1}
                  onClick={() => setDPage((p) => Math.max(1, p - 1))}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 disabled:opacity-40"
                >
                  السابق
                </button>
                <button
                  type="button"
                  disabled={dPage >= dTotalPages}
                  onClick={() => setDPage((p) => p + 1)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 disabled:opacity-40"
                >
                  التالي
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: TARIFF MANAGER */}
      {tab === 'tariffs' && (
        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">
                إدارة لائحة الرسوم المعتمدة
              </h2>
              {catalogVersion !== null && (
                <p className="text-xs font-bold text-slate-500">
                  الإصدار العام الحالي للائحة: #{catalogVersion}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => void loadTariffs()}
              disabled={loadingTariffs}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-300 px-3 text-xs font-extrabold text-slate-800 hover:bg-slate-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loadingTariffs ? 'animate-spin' : ''}`}
              />
              <span>تحديث</span>
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm">
              <thead className="bg-slate-50 text-xs font-extrabold text-slate-600">
                <tr>
                  <th className="px-4 py-3">الرمز</th>
                  <th className="px-4 py-3">المخالفة</th>
                  <th className="px-4 py-3">الفئة</th>
                  <th className="px-4 py-3">آلية المعالجة</th>
                  <th className="px-4 py-3">الإصدار</th>
                  <th className="px-4 py-3">الرسم</th>
                  {isAdmin && <th className="px-4 py-3">تعديل</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {tariffs.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50/70">
                    <td dir="ltr" className="px-4 py-3 font-mono text-xs font-bold text-slate-700 text-right">
                      {t.code}
                    </td>
                    <td className="px-4 py-3 font-extrabold text-slate-900">{t.titleAr}</td>
                    <td className="px-4 py-3">
                      <PlateScopeBadge scope={t.plateScope} />
                    </td>
                    <td className="px-4 py-3">
                      <SettlementModeBadge mode={t.settlementMode} />
                    </td>
                    <td className="px-4 py-3 font-mono text-xs font-bold">v{t.version}</td>
                    <td className="px-4 py-3 tabular-nums font-extrabold text-emerald-700">
                      {t.settlementMode === 'COURT_OR_IMPOUND'
                        ? 'إحالة للمحكمة'
                        : formatSdg(t.amountSdg)}
                    </td>
                    {isAdmin && (
                      <td className="px-4 py-3">
                        {t.settlementMode === 'INSTANT_SETTLEMENT' ? (
                          <button
                            type="button"
                            onClick={() => openEditTariffModal(t)}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 text-xs font-extrabold text-white hover:bg-slate-800"
                          >
                            <Lock className="h-3.5 w-3.5" />
                            <span>تعديل الرسم</span>
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400">غير قابل للتسعير</span>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: INTEGRITY & ANOMALIES */}
      {tab === 'integrity' && (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Right Column (RTL first): Anomalies Engine */}
          <div className="space-y-4 lg:col-span-5">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900">
                    محرك تنبيهات الشذوذ
                  </h2>
                  {anomaliesGeneratedAt && (
                    <p className="text-[11px] font-semibold text-slate-500">
                      فحص حي: {formatArabicDateTime(anomaliesGeneratedAt)}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => void loadIntegrity()}
                  disabled={loadingIntegrity}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-slate-300 px-3 text-xs font-extrabold text-slate-800 hover:bg-slate-50"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${loadingIntegrity ? 'animate-spin' : ''}`}
                  />
                  <span>فحص</span>
                </button>
              </div>

              <div className="mt-4 space-y-3">
                {anomalies.length === 0 ? (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-bold text-emerald-900">
                    لم يتم رصد أي مؤشرات شذوذ حالياً.
                  </div>
                ) : (
                  anomalies.map((anom, idx) => {
                    const isHigh = anom.severity === 'HIGH';
                    return (
                      <div
                        key={`${anom.type}-${idx}`}
                        className={`rounded-xl border-2 p-4 ${
                          isHigh
                            ? 'border-red-300 bg-red-50'
                            : 'border-amber-300 bg-amber-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`inline-flex items-center gap-1 text-xs font-extrabold ${
                              isHigh ? 'text-red-900' : 'text-amber-950'
                            }`}
                          >
                            <AlertTriangle className="h-4 w-4 shrink-0" />
                            <span>{anom.titleAr}</span>
                          </span>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${
                              isHigh
                                ? 'bg-red-700 text-white'
                                : 'bg-amber-700 text-white'
                            }`}
                          >
                            {anom.severity}
                          </span>
                        </div>

                        <p className="mt-2 text-xs font-semibold leading-relaxed text-slate-800">
                          {anom.descriptionAr}
                        </p>

                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          <span
                            dir="ltr"
                            className="rounded-md bg-white/90 px-2 py-0.5 font-mono text-[11px] font-bold text-slate-700 border border-slate-200"
                          >
                            {anom.type}
                          </span>
                          {Object.entries(anom.metadata)
                            .slice(0, 4)
                            .map(([k, val]) => (
                              <span
                                key={k}
                                className="rounded-md bg-white/90 px-2 py-0.5 text-[11px] font-bold text-slate-700 border border-slate-200"
                              >
                                {k}: {Array.isArray(val) ? val.join(', ') : String(val)}
                              </span>
                            ))}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* Left Column (RTL second): Hash-Chained Audit Log */}
          <div className="space-y-4 lg:col-span-7">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900">
                    سجل التدقيق المتسلسل (Append-Only Hash Chain)
                  </h2>
                  <p className="text-xs font-semibold text-slate-500">
                    كل حدث مرتبط ببصمة SHA-256 بالحدث السابق ومحمي ضد التعديل والحذف.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => void handleVerifyAuditChain()}
                  disabled={verifyingChain}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-extrabold text-white shadow hover:bg-emerald-700 disabled:opacity-60"
                >
                  <ShieldCheck className="h-4 w-4" />
                  <span>
                    {verifyingChain
                      ? 'جاري الفحص...'
                      : 'فحص سلامة سجل التدقيق (Verify Audit Chain)'}
                  </span>
                </button>
              </div>

              {chainResult && (
                <div
                  className={`flex items-center gap-3 rounded-xl border-2 p-4 ${
                    chainResult.intact
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-950'
                      : 'border-red-500 bg-red-50 text-red-950'
                  }`}
                >
                  {chainResult.intact ? (
                    <CheckCircle2 className="h-6 w-6 shrink-0 text-emerald-700" />
                  ) : (
                    <ShieldAlert className="h-6 w-6 shrink-0 text-red-700" />
                  )}
                  <div className="text-sm font-extrabold">
                    {chainResult.intact
                      ? `السلسلة سليمة — تم التحقق من ${chainResult.checkedCount} حدثاً دون أي كسر في الترابط.`
                      : `تم رصد عبث عند السجل #${chainResult.brokenAtSeq} (من أصل ${chainResult.checkedCount} حدثاً)!`}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <select
                  value={aEntityType}
                  onChange={(e) => {
                    setAEntityType(e.target.value);
                    setAPage(1);
                  }}
                  aria-label="تصفية سجل التدقيق"
                  className="min-h-[40px] rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-bold text-slate-800"
                >
                  <option value="">كل الكيانات</option>
                  <option value="VIOLATION">VIOLATION</option>
                  <option value="PAYMENT">PAYMENT</option>
                  <option value="DISPUTE">DISPUTE</option>
                  <option value="TARIFF">TARIFF</option>
                </select>
                <span className="text-xs font-bold text-slate-500">
                  إجمالي الأحداث: {auditTotal}
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-50 font-extrabold text-slate-600">
                    <tr>
                      <th className="px-2.5 py-2.5">#</th>
                      <th className="px-2.5 py-2.5">الحدث / الفاعل</th>
                      <th className="px-2.5 py-2.5">الكيان</th>
                      <th className="px-2.5 py-2.5">سلسلة البصمة (prev ← current)</th>
                      <th className="px-2.5 py-2.5">التاريخ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {auditEvents.map((ev) => (
                      <tr key={ev.seq} className="hover:bg-slate-50/70">
                        <td className="px-2.5 py-2.5 font-mono font-extrabold text-slate-900">
                          {ev.seq}
                        </td>
                        <td className="px-2.5 py-2.5">
                          <div dir="ltr" className="font-mono font-bold text-slate-900 text-right">
                            {ev.eventType}
                          </div>
                          <div className="text-[11px] text-slate-500">{ev.actorType}</div>
                        </td>
                        <td className="px-2.5 py-2.5 font-mono text-[11px] text-slate-700">
                          {ev.entityType}
                        </td>
                        <td dir="ltr" className="px-2.5 py-2.5 font-mono text-[11px] text-slate-700">
                          <span className="text-slate-400">
                            {ev.prevHash.slice(0, 10)}…
                          </span>
                          <span className="mx-1 text-emerald-700 font-bold">→</span>
                          <span className="font-bold text-slate-900">
                            {ev.currentHash.slice(0, 10)}…
                          </span>
                        </td>
                        <td className="px-2.5 py-2.5 text-[11px] text-slate-500">
                          {formatArabicDateTime(ev.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {aTotalPages > 1 && (
                <div className="flex items-center justify-between pt-2 text-xs font-bold">
                  <span>
                    صفحة {aPage} من {aTotalPages}
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={aPage <= 1}
                      onClick={() => setAPage((p) => Math.max(1, p - 1))}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 disabled:opacity-40"
                    >
                      السابق
                    </button>
                    <button
                      type="button"
                      disabled={aPage >= aTotalPages}
                      onClick={() => setAPage((p) => p + 1)}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 disabled:opacity-40"
                    >
                      التالي
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Dispute Review Modal (ADMIN only) */}
      <Modal
        open={Boolean(reviewTarget)}
        onClose={() => setReviewTarget(null)}
        title="مراجعة الاعتراض واتخاذ القرار"
      >
        {reviewTarget && (
          <form onSubmit={handleReviewSubmit} className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-sm">
              <div className="flex items-center justify-between">
                <span dir="ltr" className="font-mono font-extrabold text-slate-900">
                  {reviewTarget.trackingCode}
                </span>
                <DisputeStatusBadge status={reviewTarget.status} />
              </div>
              <p className="mt-2 text-xs font-semibold text-slate-700">
                {reviewTarget.reason}
              </p>
            </div>

            <div>
              <label
                htmlFor="rev-status"
                className="mb-1.5 block text-sm font-bold text-slate-800"
              >
                القرار الجديد
              </label>
              <select
                id="rev-status"
                value={reviewStatus}
                onChange={(e) =>
                  setReviewStatus(
                    e.target.value as 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED',
                  )
                }
                className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-sm font-bold text-slate-900"
              >
                {reviewTarget.status === 'OPEN' && (
                  <option value="UNDER_REVIEW">قيد المراجعة (UNDER_REVIEW)</option>
                )}
                <option value="APPROVED">اعتماد وقبول الاعتراض (APPROVED)</option>
                <option value="REJECTED">رفض الاعتراض (REJECTED)</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="rev-response"
                className="mb-1.5 block text-sm font-bold text-slate-800"
              >
                رد الإدارة الموثق{' '}
                {(reviewStatus === 'APPROVED' || reviewStatus === 'REJECTED') &&
                  '(إلزامي)'}
              </label>
              <textarea
                id="rev-response"
                rows={3}
                value={reviewResponse}
                onChange={(e) => setReviewResponse(e.target.value)}
                placeholder="اكتب مسوغات القرار الإداري للمواطن..."
                className="w-full rounded-xl border border-slate-300 bg-slate-50 p-3 text-sm font-semibold text-slate-900"
                required={reviewStatus === 'APPROVED' || reviewStatus === 'REJECTED'}
              />
            </div>

            <div className="flex gap-2.5 pt-2">
              <button
                type="submit"
                disabled={submittingReview}
                className="min-h-[48px] flex-1 rounded-xl bg-emerald-600 px-4 text-sm font-extrabold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {submittingReview ? 'جاري الحفظ...' : 'اعتماد القرار'}
              </button>
              <button
                type="button"
                onClick={() => setReviewTarget(null)}
                className="min-h-[48px] rounded-xl border border-slate-300 px-5 text-sm font-extrabold text-slate-700"
              >
                إلغاء
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Tariff Reauthentication Modal (ADMIN only) */}
      <Modal
        open={Boolean(editTariffTarget)}
        onClose={() => setEditTariffTarget(null)}
        title="تعديل التعريفة الرسمية (يتطلب إعادة التحقق)"
      >
        {editTariffTarget && (
          <form onSubmit={handleTariffUpdateSubmit} className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-sm">
              <div className="font-extrabold text-slate-900">
                {editTariffTarget.titleAr}
              </div>
              <div className="mt-1 text-xs font-bold text-slate-500">
                الإصدار الحالي v{editTariffTarget.version} • القيمة الحالية:{' '}
                {formatSdg(editTariffTarget.amountSdg)}
              </div>
              <div className="mt-1 text-[11px] font-semibold text-amber-800">
                لن يؤثر التعديل على المخالفات المسجلة سابقاً (تم حفظ نسخة السعر وقت التحرير).
              </div>
            </div>

            <div>
              <label
                htmlFor="tariff-new-amount"
                className="mb-1.5 block text-sm font-bold text-slate-800"
              >
                المبلغ الجديد (بالجنيه السوداني)
              </label>
              <input
                id="tariff-new-amount"
                type="number"
                min={1}
                step={1}
                dir="ltr"
                value={newAmountSdg}
                onChange={(e) => setNewAmountSdg(e.target.value)}
                className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-left font-mono text-base font-bold text-slate-900"
                required
              />
            </div>

            <div>
              <label
                htmlFor="tariff-reauth-pass"
                className="mb-1.5 block text-sm font-bold text-slate-800"
              >
                كلمة المرور الحالية للمصادقة الأمنية
              </label>
              <input
                id="tariff-reauth-pass"
                type="password"
                dir="ltr"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="••••••••"
                className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-left text-base font-bold text-slate-900"
                required
              />
            </div>

            <div className="flex gap-2.5 pt-2">
              <button
                type="submit"
                disabled={updatingTariff}
                className="min-h-[48px] flex-1 rounded-xl bg-slate-900 px-4 text-sm font-extrabold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {updatingTariff ? 'جاري التحديث...' : 'حفظ الإصدار الجديد'}
              </button>
              <button
                type="button"
                onClick={() => setEditTariffTarget(null)}
                className="min-h-[48px] rounded-xl border border-slate-300 px-5 text-sm font-extrabold text-slate-700"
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
