import type { DisputeStatus, PlateType, SettlementMode, ViolationStatus } from '../types/api';

export function formatSdg(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) {
    return '—';
  }
  return `${new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 0,
  }).format(amount)} ج.س`;
}

export function formatArabicDateTime(iso: string | Date): string {
  const date = typeof iso === 'string' ? new Date(iso) : iso;
  if (Number.isNaN(date.getTime())) {
    return '—';
  }
  return new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatDurationFromMinutes(totalMinutes: number): string {
  if (totalMinutes <= 0) {
    return '0 دقيقة';
  }
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0 && minutes > 0) {
    return `${hours} ساعة و ${minutes} دقيقة`;
  }
  if (hours > 0) {
    return `${hours} ساعة`;
  }
  return `${minutes} دقيقة`;
}

export function formatCountdown(
  targetIso: string | Date,
  nowMs: number = Date.now(),
): {
  expired: boolean;
  totalMinutes: number;
  hours: number;
  minutes: number;
  label: string;
} {
  const targetMs =
    typeof targetIso === 'string' ? new Date(targetIso).getTime() : targetIso.getTime();
  const diffMs = targetMs - nowMs;

  if (Number.isNaN(targetMs) || diffMs <= 0) {
    return {
      expired: true,
      totalMinutes: 0,
      hours: 0,
      minutes: 0,
      label: 'منتهية',
    };
  }

  const totalMinutes = Math.ceil(diffMs / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  return {
    expired: false,
    totalMinutes,
    hours,
    minutes,
    label: formatDurationFromMinutes(totalMinutes),
  };
}

export function plateTypeLabel(plateType: PlateType): string {
  return plateType === 'PRIVATE_WHITE' ? 'ملاكي أبيض' : 'تجاري أخضر';
}

export function plateScopeLabel(scope: 'ALL' | PlateType): string {
  if (scope === 'ALL') return 'جميع الفئات';
  return plateTypeLabel(scope);
}

export function settlementModeLabel(mode: SettlementMode): string {
  return mode === 'INSTANT_SETTLEMENT' ? 'سداد فوري' : 'بلاغ / محكمة';
}

export function violationStatusLabel(status: ViolationStatus): string {
  switch (status) {
    case 'PAID':
      return 'تم السداد';
    case 'UNPAID':
      return 'غير مسددة';
    case 'PAYMENT_PENDING':
      return 'قيد المعالجة';
    case 'REFERRED_TO_COURT':
      return 'محالة للمحكمة';
  }
}

export function disputeStatusLabel(status: DisputeStatus): string {
  switch (status) {
    case 'OPEN':
      return 'مفتوح';
    case 'UNDER_REVIEW':
      return 'قيد المراجعة';
    case 'APPROVED':
      return 'مقبول';
    case 'REJECTED':
      return 'مرفوض';
  }
}
