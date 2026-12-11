export type StaffRole = 'OFFICER' | 'ADMIN' | 'AUDITOR';
export type PlateType = 'PRIVATE_WHITE' | 'COMMERCIAL_GREEN';
export type PlateScope = 'ALL' | PlateType;
export type SettlementMode = 'INSTANT_SETTLEMENT' | 'COURT_OR_IMPOUND';
export type ViolationStatus =
  | 'UNPAID'
  | 'PAYMENT_PENDING'
  | 'PAID'
  | 'REFERRED_TO_COURT';
export type DisputeStatus = 'OPEN' | 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED';
export type SimulateMode = 'SUCCESS' | 'NETWORK_TIMEOUT' | 'PROVIDER_DECLINED';
export type ReceiptVerdict =
  | 'VALID_ACTIVE'
  | 'VALID_EXPIRED_GRACE'
  | 'TAMPERED_OR_NOT_FOUND';

export interface StaffUser {
  id: string;
  badgeNumber: string;
  fullName: string;
  role: StaffRole;
  departmentId: string;
  departmentCode: string;
  departmentNameAr: string;
}

export interface DepartmentItem {
  id: string;
  code: string;
  nameAr: string;
}

export interface TariffItem {
  id: string;
  code: string;
  titleAr: string;
  plateScope: PlateScope;
  settlementMode: SettlementMode;
  amountSdg: number | null;
  version: number;
}

export interface TariffsResponse {
  catalogVersion: number;
  fetchedAt: string;
  items: TariffItem[];
}

export interface PlateAmendmentItem {
  oldPlateNumber: string;
  newPlateNumber: string;
  reason: string;
  createdAt: string;
}

export interface ViolationReceiptSummary {
  receiptCode: string;
  providerTxRef: string;
  amountSdg: number;
  paidAt: string;
  validUntil: string;
  signature: string;
  verifyUrl: string;
}

export interface ViolationLookupResponse {
  id: string;
  referenceCode: string;
  driverName: string;
  plateNumber: string;
  plateType: PlateType;
  tariffCode: string;
  tariffTitleAr: string;
  tariffVersion: number;
  settlementMode: SettlementMode;
  amountSdg: number | null;
  status: ViolationStatus;
  departmentNameAr: string;
  issuedAt: string;
  amendmentHistory: PlateAmendmentItem[];
  receipt: ViolationReceiptSummary | null;
  activeDispute: {
    trackingCode: string;
    status: DisputeStatus;
    createdAt: string;
  } | null;
}

export interface PaymentResponse {
  paymentId: string;
  status: 'SUCCEEDED';
  providerTxRef: string;
  amountSdg: number;
  replayed: boolean;
  receipt: {
    receiptCode: string;
    paidAt: string;
    validUntil: string;
    signature: string;
    verifyUrl: string;
  };
}

export interface ReceiptVerifyResponse {
  verdict: ReceiptVerdict;
  receiptCode?: string;
  violationRef?: string;
  plateNumber?: string;
  tariffTitleAr?: string;
  amountSdg?: number;
  paidAt?: string;
  validUntil?: string;
  remainingMinutes?: number;
  amendmentHistory?: PlateAmendmentItem[];
}

export interface CreateDisputeResponse {
  id: string;
  trackingCode: string;
  violationRef: string;
  status: DisputeStatus;
  reason: string;
  createdAt: string;
}

export interface DisputeTrackResponse {
  trackingCode: string;
  violationRef: string;
  plateNumber: string;
  tariffTitleAr: string;
  amountSdg: number | null;
  violationStatus: ViolationStatus;
  status: DisputeStatus;
  reason: string;
  adminResponse: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface CreateViolationResponse {
  id: string;
  referenceCode: string;
  status: ViolationStatus;
  settlementMode: SettlementMode;
  amountSdg: number | null;
  tariffCode: string;
  tariffTitleAr: string;
  tariffVersion: number;
  driverName: string;
  plateNumber: string;
  plateType: PlateType;
  departmentNameAr: string;
  issuedAt: string;
  amendmentCount: number;
  citizenPayPath: string;
  replayed: boolean;
}

export interface OfficerShiftItem {
  id: string;
  referenceCode: string;
  driverName: string;
  plateNumber: string;
  plateType: PlateType;
  tariffTitleAr: string;
  settlementMode: SettlementMode;
  amountSdg: number | null;
  status: ViolationStatus;
  amendmentCount: number;
  issuedAt: string;
  canAmend: boolean;
  amendExpiresAt: string;
}

export interface OfficerShiftResponse {
  summary: {
    total: number;
    paid: number;
    unpaid: number;
    courtOrImpound: number;
    collectedSdg: number;
  };
  items: OfficerShiftItem[];
}

export interface AmendPlateResponse {
  id: string;
  referenceCode: string;
  oldPlateNumber: string;
  newPlateNumber: string;
  amendmentCount: number;
  amendedAt: string;
}

export interface AdminDashboardSummary {
  totals: {
    totalViolations: number;
    paidCount: number;
    unpaidCount: number;
    courtCount: number;
    collectedSdg: number;
    openDisputesCount: number;
    anomalyCount: number;
  };
  byDepartment: Array<{
    departmentId: string;
    code: string;
    nameAr: string;
    totalViolations: number;
    paidCount: number;
    unpaidCount: number;
    courtCount: number;
    collectedSdg: number;
  }>;
}

export interface AdminViolationItem {
  id: string;
  referenceCode: string;
  driverName: string;
  plateNumber: string;
  plateType: PlateType;
  tariffTitleAr: string;
  settlementMode: SettlementMode;
  amountSdg: number | null;
  status: ViolationStatus;
  departmentNameAr: string;
  officerName: string;
  officerBadge: string;
  providerTxRef: string | null;
  amendmentCount: number;
  issuedAt: string;
}

export interface AdminDisputeItem {
  id: string;
  trackingCode: string;
  violationRef: string;
  plateNumber: string;
  driverName: string;
  tariffTitleAr: string;
  amountSdg: number | null;
  violationStatus: ViolationStatus;
  reason: string;
  citizenPhone: string | null;
  status: DisputeStatus;
  adminResponse: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface AnomalyItem {
  type:
    | 'EXCESSIVE_PLATE_AMENDMENTS'
    | 'DUPLICATE_VIOLATION_24H'
    | 'REPEATED_PAYMENT_FAILURES'
    | 'HIGH_UNPAID_RATIO';
  severity: 'HIGH' | 'MEDIUM';
  titleAr: string;
  descriptionAr: string;
  metadata: Record<string, unknown>;
}

export interface AuditEventItem {
  seq: number;
  eventType: string;
  actorType: string;
  actorId: string | null;
  entityType: string;
  entityId: string;
  payload: Record<string, unknown>;
  prevHash: string;
  currentHash: string;
  createdAt: string;
}

export interface VerifyAuditChainResponse {
  intact: boolean;
  checkedCount: number;
  brokenAtSeq: number | null;
}

export interface PaginatedResponse<T> {
  page: number;
  limit: number;
  total: number;
  items: T[];
}

export interface BackendErrorEnvelope {
  statusCode: number;
  code: string;
  message: string;
  requestId: string;
  timestamp: string;
}
