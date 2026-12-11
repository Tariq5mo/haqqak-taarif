import type {
  AdminDashboardSummary,
  AdminDisputeItem,
  AdminViolationItem,
  AmendPlateResponse,
  AnomalyItem,
  AuditEventItem,
  BackendErrorEnvelope,
  CreateDisputeResponse,
  CreateViolationResponse,
  DepartmentItem,
  DisputeStatus,
  DisputeTrackResponse,
  OfficerShiftResponse,
  PaginatedResponse,
  PaymentResponse,
  PlateType,
  ReceiptVerifyResponse,
  SimulateMode,
  StaffUser,
  TariffItem,
  TariffsResponse,
  VerifyAuditChainResponse,
  ViolationLookupResponse,
  ViolationStatus,
} from '../types/api';

export class ApiError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly requestId: string;
  public readonly timestamp: string;

  constructor(envelope: BackendErrorEnvelope) {
    super(envelope.message);
    this.name = 'ApiError';
    this.statusCode = envelope.statusCode;
    this.code = envelope.code;
    this.requestId = envelope.requestId;
    this.timestamp = envelope.timestamp;
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

export async function apiFetch<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'haqqak-taarif',
    ...options.headers,
  };

  let serializedBody: string | undefined;
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    serializedBody = JSON.stringify(options.body);
  }

  let response: Response;
  try {
    response = await fetch(path, {
      method: options.method ?? 'GET',
      credentials: 'include',
      headers,
      body: serializedBody,
      signal: options.signal,
    });
  } catch {
    throw new ApiError({
      statusCode: 0,
      code: 'NETWORK_ERROR',
      message: 'تعذر الاتصال بالخادم المحلي. تحقق من اتصال الشبكة وحاول مرة أخرى.',
      requestId: 'client-network',
      timestamp: new Date().toISOString(),
    });
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const contentType = response.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');
  const parsed = isJson ? await response.json().catch(() => null) : null;

  if (!response.ok) {
    if (
      parsed &&
      typeof parsed === 'object' &&
      'message' in parsed &&
      'code' in parsed
    ) {
      const env = parsed as BackendErrorEnvelope;
      throw new ApiError({
        statusCode: env.statusCode ?? response.status,
        code: env.code || `HTTP_${response.status}`,
        message: env.message || 'حدث خطأ أثناء تنفيذ الطلب.',
        requestId: env.requestId || 'unknown',
        timestamp: env.timestamp || new Date().toISOString(),
      });
    }

    throw new ApiError({
      statusCode: response.status,
      code: `HTTP_${response.status}`,
      message:
        response.status >= 500
          ? 'حدث خطأ في الخادم. يرجى المحاولة لاحقاً.'
          : 'تعذر إتمام الطلب.',
      requestId: response.headers.get('x-request-id') || 'unknown',
      timestamp: new Date().toISOString(),
    });
  }

  return parsed as T;
}

function buildQuery(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') {
      search.set(k, String(v));
    }
  }
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

export const api = {
  auth: {
    login: (badgeNumber: string, password: string) =>
      apiFetch<{ user: StaffUser }>('/api/v1/auth/login', {
        method: 'POST',
        body: { badgeNumber, password },
      }),
    logout: () =>
      apiFetch<void>('/api/v1/auth/logout', {
        method: 'POST',
      }),
    me: () => apiFetch<{ user: StaffUser }>('/api/v1/auth/me'),
  },

  public: {
    getDepartments: () =>
      apiFetch<{ items: DepartmentItem[] }>('/api/v1/public/departments'),
    getTariffs: () => apiFetch<TariffsResponse>('/api/v1/public/tariffs'),
    lookupViolation: (referenceCode: string, plateNumber: string) =>
      apiFetch<ViolationLookupResponse>('/api/v1/public/violations/lookup', {
        method: 'POST',
        body: { referenceCode, plateNumber },
      }),
    createPayment: (
      idempotencyKey: string,
      payload: {
        referenceCode: string;
        plateNumber: string;
        providerChannel?: 'BANKAK_SIM';
        simulateMode?: SimulateMode;
      },
    ) =>
      apiFetch<PaymentResponse>('/api/v1/public/payments', {
        method: 'POST',
        headers: { 'Idempotency-Key': idempotencyKey },
        body: {
          providerChannel: 'BANKAK_SIM',
          ...payload,
        },
      }),
    verifyReceipt: (rcp: string, sig: string) =>
      apiFetch<ReceiptVerifyResponse>(
        `/api/v1/public/receipts/verify${buildQuery({ rcp, sig })}`,
      ),
    createDispute: (payload: {
      referenceCode: string;
      plateNumber: string;
      reason: string;
      citizenPhone?: string;
    }) =>
      apiFetch<CreateDisputeResponse>('/api/v1/public/disputes', {
        method: 'POST',
        body: payload,
      }),
    trackDispute: (trackingCode: string, plate: string) =>
      apiFetch<DisputeTrackResponse>(
        `/api/v1/public/disputes/${encodeURIComponent(trackingCode)}${buildQuery({ plate })}`,
      ),
  },

  officer: {
    createViolation: (payload: {
      clientRequestId?: string;
      driverName: string;
      plateNumber: string;
      plateType: PlateType;
      tariffCode: string;
    }) =>
      apiFetch<CreateViolationResponse>('/api/v1/officer/violations', {
        method: 'POST',
        body: payload,
      }),
    getShiftViolations: () =>
      apiFetch<OfficerShiftResponse>('/api/v1/officer/violations/shift'),
    amendPlate: (id: string, payload: { newPlateNumber: string; reason: string }) =>
      apiFetch<AmendPlateResponse>(
        `/api/v1/officer/violations/${encodeURIComponent(id)}/amend-plate`,
        {
          method: 'PATCH',
          body: payload,
        },
      ),
  },

  admin: {
    getSummary: () =>
      apiFetch<AdminDashboardSummary>('/api/v1/admin/dashboard/summary'),
    getViolations: (params: {
      departmentId?: string;
      status?: ViolationStatus | '';
      search?: string;
      page?: number;
      limit?: number;
    }) =>
      apiFetch<PaginatedResponse<AdminViolationItem>>(
        `/api/v1/admin/violations${buildQuery(params)}`,
      ),
    updateTariff: (
      id: string,
      payload: { amountSdg: number; currentPassword: string },
    ) =>
      apiFetch<{
        id: string;
        code: string;
        titleAr: string;
        amountSdg: number;
        version: number;
        updatedAt: string;
        cacheInvalidated: boolean;
      }>(`/api/v1/admin/tariffs/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: payload,
      }),
    getDisputes: (params: {
      status?: DisputeStatus | '';
      page?: number;
      limit?: number;
    }) =>
      apiFetch<PaginatedResponse<AdminDisputeItem>>(
        `/api/v1/admin/disputes${buildQuery(params)}`,
      ),
    reviewDispute: (
      id: string,
      payload: {
        status: 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED';
        adminResponse?: string;
      },
    ) =>
      apiFetch<{
        id: string;
        trackingCode: string;
        violationId: string;
        status: DisputeStatus;
        adminResponse: string | null;
        reviewedByName: string | null;
        reviewedAt: string | null;
      }>(`/api/v1/admin/disputes/${encodeURIComponent(id)}/review`, {
        method: 'PATCH',
        body: payload,
      }),
    getAnomalies: () =>
      apiFetch<{ generatedAt: string; items: AnomalyItem[] }>(
        '/api/v1/admin/anomalies',
      ),
    getAuditEvents: (params: {
      page?: number;
      limit?: number;
      entityType?: string;
    }) =>
      apiFetch<PaginatedResponse<AuditEventItem>>(
        `/api/v1/admin/audit-events${buildQuery(params)}`,
      ),
    verifyAuditChain: () =>
      apiFetch<VerifyAuditChainResponse>('/api/v1/admin/audit-events/verify-chain', {
        method: 'POST',
      }),
    getTariffsCatalog: () =>
      apiFetch<TariffsResponse & { items: TariffItem[] }>('/api/v1/public/tariffs'),
  },
};
