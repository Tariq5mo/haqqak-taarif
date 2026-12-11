import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, BookOpen, RefreshCw, Scale } from 'lucide-react';
import { PlateScopeBadge, SettlementModeBadge } from '../components/StatusBadge';
import { ApiError, api } from '../lib/api';
import { formatArabicDateTime, formatSdg } from '../lib/format';
import type { PlateScope, SettlementMode, TariffItem } from '../types/api';

type PlateFilter = 'ALL' | 'PRIVATE_WHITE' | 'COMMERCIAL_GREEN';
type ModeFilter = 'ALL' | SettlementMode;

export const TariffsPage: React.FC = () => {
  const [items, setItems] = useState<TariffItem[]>([]);
  const [catalogVersion, setCatalogVersion] = useState<number | null>(null);
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [plateFilter, setPlateFilter] = useState<PlateFilter>('ALL');
  const [modeFilter, setModeFilter] = useState<ModeFilter>('ALL');

  const loadTariffs = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.public.getTariffs();
      setItems(res.items);
      setCatalogVersion(res.catalogVersion);
      setFetchedAt(res.fetchedAt);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'تعذر تحميل دليل الرسوم الرسمي.',
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadTariffs();
  }, []);

  const filtered = useMemo(() => {
    return items.filter((item) => {
      const matchesPlate =
        plateFilter === 'ALL'
          ? true
          : item.plateScope === ('ALL' as PlateScope) ||
            item.plateScope === plateFilter;

      const matchesMode =
        modeFilter === 'ALL' ? true : item.settlementMode === modeFilter;

      return matchesPlate && matchesMode;
    });
  }, [items, plateFilter, modeFilter]);

  return (
    <div className="space-y-6">
      {/* Official Header */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-[#0F172A] p-6 text-white shadow-md sm:flex-row sm:items-center">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 text-xs font-bold text-emerald-300">
            <BookOpen className="h-4 w-4" />
            <span>اللائحة الرسمية المعلنة للعموم</span>
          </div>
          <h1 className="text-2xl font-extrabold sm:text-3xl">دليل الرسوم والمخالفات المرورية</h1>
          <p className="text-sm text-slate-300">
            جميع القيم التالية مسترجعة مباشرة من الخادم ولا يجوز تحصيل أي مبلغ خارجها.
          </p>
        </div>

        <div className="flex flex-col items-start gap-2 sm:items-end">
          {catalogVersion !== null && (
            <span className="rounded-xl border border-emerald-500/40 bg-emerald-500/20 px-4 py-1.5 text-sm font-extrabold text-emerald-200">
              إصدار اللائحة #{catalogVersion}
            </span>
          )}
          {fetchedAt && (
            <span className="text-xs font-semibold text-slate-300">
              آخر تحديث: {formatArabicDateTime(fetchedAt)}
            </span>
          )}
          <button
            type="button"
            onClick={() => void loadTariffs()}
            disabled={loading}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-slate-700"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>تحديث اللائحة</span>
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-extrabold text-slate-500 ml-1">فئة اللوحة:</span>
          {(
            [
              { value: 'ALL', label: 'الكل' },
              { value: 'PRIVATE_WHITE', label: 'ملاكي أبيض' },
              { value: 'COMMERCIAL_GREEN', label: 'تجاري أخضر' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setPlateFilter(opt.value)}
              className={`min-h-[40px] rounded-xl px-4 py-1.5 text-sm font-bold transition ${
                plateFilter === opt.value
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-extrabold text-slate-500 ml-1">آلية المعالجة:</span>
          {(
            [
              { value: 'ALL', label: 'الكل' },
              { value: 'INSTANT_SETTLEMENT', label: 'سداد فوري' },
              { value: 'COURT_OR_IMPOUND', label: 'بلاغ / محكمة' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setModeFilter(opt.value)}
              className={`min-h-[40px] rounded-xl px-4 py-1.5 text-sm font-bold transition ${
                modeFilter === opt.value
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-red-300 bg-red-50 p-4 text-sm font-bold text-red-900">
          <AlertCircle className="h-5 w-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((idx) => (
            <div
              key={idx}
              className="h-44 animate-pulse rounded-2xl border border-slate-200 bg-white p-5"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm font-bold text-slate-500">
          لا توجد بنود تعريفة مطابقة للخيارات المحددة.
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((item) => {
            const isCourt = item.settlementMode === 'COURT_OR_IMPOUND';
            return (
              <div
                key={item.id}
                className={`flex flex-col justify-between rounded-2xl border bg-white p-5 shadow-sm transition ${
                  isCourt ? 'border-red-200' : 'border-slate-200'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <span
                      dir="ltr"
                      className="rounded-lg bg-slate-100 px-2.5 py-1 font-mono text-xs font-bold text-slate-700"
                    >
                      {item.code}
                    </span>
                    <span className="text-xs font-bold text-slate-500">
                      إصدار v{item.version}
                    </span>
                  </div>

                  <h2 className="text-lg font-extrabold text-slate-900">{item.titleAr}</h2>

                  <div className="flex flex-wrap gap-2">
                    <PlateScopeBadge scope={item.plateScope} />
                    <SettlementModeBadge mode={item.settlementMode} />
                  </div>
                </div>

                <div className="mt-5 border-t border-slate-100 pt-4">
                  {isCourt ? (
                    <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-extrabold text-red-900">
                      <Scale className="h-4 w-4 shrink-0 text-red-700" />
                      <span>إحالة للقسم / المحكمة — لا يُسدَّد فورياً</span>
                    </div>
                  ) : (
                    <div className="flex items-baseline justify-between">
                      <span className="text-xs font-bold text-slate-500">
                        الرسم المعتمد
                      </span>
                      <span className="tabular-nums text-2xl font-extrabold text-emerald-700">
                        {formatSdg(item.amountSdg)}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
