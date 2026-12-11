import React from 'react';
import type {
  DisputeStatus,
  PlateScope,
  PlateType,
  ReceiptVerdict,
  SettlementMode,
  ViolationStatus,
} from '../types/api';
import {
  disputeStatusLabel,
  plateScopeLabel,
  plateTypeLabel,
  settlementModeLabel,
  violationStatusLabel,
} from '../lib/format';

export const ViolationStatusBadge: React.FC<{ status: ViolationStatus }> = ({ status }) => {
  const styles: Record<ViolationStatus, string> = {
    PAID: 'bg-emerald-100 text-emerald-900 border-emerald-300',
    UNPAID: 'bg-amber-100 text-amber-900 border-amber-300',
    PAYMENT_PENDING: 'bg-amber-100 text-amber-900 border-amber-300',
    REFERRED_TO_COURT: 'bg-red-100 text-red-900 border-red-300',
  };

  return (
    <span
      className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-bold ${styles[status]}`}
    >
      {violationStatusLabel(status)}
    </span>
  );
};

export const DisputeStatusBadge: React.FC<{ status: DisputeStatus }> = ({ status }) => {
  const styles: Record<DisputeStatus, string> = {
    OPEN: 'bg-amber-100 text-amber-900 border-amber-300',
    UNDER_REVIEW: 'bg-amber-100 text-amber-900 border-amber-300',
    APPROVED: 'bg-emerald-100 text-emerald-900 border-emerald-300',
    REJECTED: 'bg-red-100 text-red-900 border-red-300',
  };

  return (
    <span
      className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-bold ${styles[status]}`}
    >
      {disputeStatusLabel(status)}
    </span>
  );
};

export const SettlementModeBadge: React.FC<{ mode: SettlementMode }> = ({ mode }) => {
  const style =
    mode === 'INSTANT_SETTLEMENT'
      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
      : 'bg-red-50 text-red-800 border-red-200';

  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${style}`}
    >
      {settlementModeLabel(mode)}
    </span>
  );
};

export const PlateScopeBadge: React.FC<{ scope: PlateScope | PlateType }> = ({ scope }) => {
  const style =
    scope === 'COMMERCIAL_GREEN'
      ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
      : scope === 'PRIVATE_WHITE'
        ? 'bg-slate-100 text-slate-900 border-slate-300'
        : 'bg-slate-900 text-white border-slate-900';

  const label =
    scope === 'ALL'
      ? plateScopeLabel('ALL')
      : plateTypeLabel(scope as PlateType);

  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${style}`}
    >
      {label}
    </span>
  );
};

export const VerdictBadge: React.FC<{ verdict: ReceiptVerdict }> = ({ verdict }) => {
  const map: Record<ReceiptVerdict, { label: string; cls: string }> = {
    VALID_ACTIVE: {
      label: 'صالح وساري المفعول',
      cls: 'bg-emerald-100 text-emerald-900 border-emerald-300',
    },
    VALID_EXPIRED_GRACE: {
      label: 'مدفوع — انتهت مهلة 24 ساعة',
      cls: 'bg-amber-100 text-amber-900 border-amber-300',
    },
    TAMPERED_OR_NOT_FOUND: {
      label: 'غير صالح أو تم العبث به',
      cls: 'bg-red-100 text-red-900 border-red-300',
    },
  };

  return (
    <span
      className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-bold ${map[verdict].cls}`}
    >
      {map[verdict].label}
    </span>
  );
};
