import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiFetch } from '../api';
import { formatCountdown, formatDurationFromMinutes, formatSdg } from '../format';
import { normalizeBadgeNumber, normalizePlate, normalizeReferenceCode } from '../normalizePlate';
import {
  enqueueViolation,
  getCachedTariffs,
  getQueue,
  setCachedTariffs,
  syncQueue,
} from '../offlineQueue';

function installLocalStorageMock() {
  const store = new Map<string, string>();
  const mockStorage: Storage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: mockStorage,
    configurable: true,
    writable: true,
  });
}

describe('Haqqak Taarif Frontend Core Modules', () => {
  beforeEach(() => {
    installLocalStorageMock();
    vi.restoreAllMocks();
  });

  it('normalizes Arabic-Indic digits, whitespace, and Latin case consistently', () => {
    expect(normalizePlate(' خ٣-٤٨٢٩١ ')).toBe('خ3-48291');
    expect(normalizePlate('  ab  12--34!!  ')).toBe('AB 12-34');
    expect(normalizeReferenceCode(' ht-2026-100001 ')).toBe('HT-2026-100001');
    expect(normalizeBadgeNumber(' trf-1042 ')).toBe('TRF-1042');
  });

  it('formats SDG currency and live countdown timers accurately', () => {
    expect(formatSdg(35000)).toBe('35,000 ج.س');
    expect(formatSdg(null)).toBe('—');
    expect(formatDurationFromMinutes(125)).toBe('2 ساعة و 5 دقيقة');

    const now = new Date('2026-12-11T10:00:00.000Z').getTime();
    const target = '2026-12-11T11:30:00.000Z';
    expect(formatCountdown(target, now)).toEqual({
      expired: false,
      totalMinutes: 90,
      hours: 1,
      minutes: 30,
      label: '1 ساعة و 30 دقيقة',
    });

    expect(formatCountdown('2026-12-11T09:59:00.000Z', now).expired).toBe(true);
  });

  it('sends credentials, X-Requested-With, custom headers, and parses unified ApiError', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            statusCode: 409,
            code: 'IDEMPOTENCY_KEY_MISMATCH',
            message: 'مفتاح عدم التكرار مستخدم لمخالفة أخرى.',
            requestId: 'req-123',
            timestamp: '2026-12-11T12:00:00.000Z',
          }),
          {
            status: 409,
            headers: { 'content-type': 'application/json' },
          },
        ),
      );

    vi.stubGlobal('fetch', fetchMock);

    const ok = await apiFetch<{ ok: boolean }>('/api/v1/public/payments', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'key-123' },
      body: { referenceCode: 'HT-2026-100002' },
    });
    expect(ok.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/public/payments',
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
        headers: expect.objectContaining({
          'X-Requested-With': 'haqqak-taarif',
          'Idempotency-Key': 'key-123',
          'Content-Type': 'application/json',
        }),
      }),
    );

    await expect(apiFetch('/api/v1/public/payments', { method: 'POST' })).rejects.toThrow(
      ApiError,
    );
  });

  it('manages cached tariffs and idempotent offline violation queue synchronization', async () => {
    const sampleTariffs = {
      catalogVersion: 2,
      fetchedAt: '2026-12-11T12:00:00.000Z',
      items: [
        {
          id: 't1',
          code: 'TINT_NO_PERMIT',
          titleAr: 'تظليل بدون تصديق',
          plateScope: 'ALL' as const,
          settlementMode: 'INSTANT_SETTLEMENT' as const,
          amountSdg: 35000,
          version: 1,
        },
      ],
    };

    setCachedTariffs(sampleTariffs);
    expect(getCachedTariffs()?.catalogVersion).toBe(2);

    const draft = {
      clientRequestId: '11111111-1111-4111-8111-111111111111',
      driverName: 'سائق تجريبي',
      plateNumber: 'خ4-11220',
      plateType: 'PRIVATE_WHITE' as const,
      tariffCode: 'TINT_NO_PERMIT',
      tariffTitleAr: 'تظليل بدون تصديق',
      amountSdg: 35000,
      settlementMode: 'INSTANT_SETTLEMENT' as const,
      createdAt: '2026-12-11T12:05:00.000Z',
    };

    enqueueViolation(draft);
    enqueueViolation(draft); // deduplicate same clientRequestId
    expect(getQueue()).toHaveLength(1);

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: 'v1', replayed: false }), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const syncRes = await syncQueue();
    expect(syncRes.syncedCount).toBe(1);
    expect(syncRes.failedCount).toBe(0);
    expect(getQueue()).toHaveLength(0);
  });
});
