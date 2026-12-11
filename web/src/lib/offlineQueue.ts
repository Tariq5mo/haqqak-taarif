import type { PlateType, SettlementMode, TariffsResponse } from '../types/api';
import { ApiError, api } from './api';

export const CACHED_TARIFFS_KEY = 'ht_cached_tariffs';
export const OFFLINE_QUEUE_KEY = 'ht_offline_violations_queue';

export interface OfflineQueuedViolation {
  clientRequestId: string;
  driverName: string;
  plateNumber: string;
  plateType: PlateType;
  tariffCode: string;
  tariffTitleAr: string;
  amountSdg: number | null;
  settlementMode: SettlementMode;
  createdAt: string;
}

export function getCachedTariffs(): TariffsResponse | null {
  try {
    const raw = localStorage.getItem(CACHED_TARIFFS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TariffsResponse;
    if (!parsed || !Array.isArray(parsed.items)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function setCachedTariffs(data: TariffsResponse): void {
  try {
    localStorage.setItem(CACHED_TARIFFS_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
}

export function getQueue(): OfflineQueuedViolation[] {
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OfflineQueuedViolation[]) : [];
  } catch {
    return [];
  }
}

function saveQueue(items: OfflineQueuedViolation[]): void {
  try {
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

export function enqueueViolation(item: OfflineQueuedViolation): OfflineQueuedViolation[] {
  const current = getQueue();
  if (current.some((q) => q.clientRequestId === item.clientRequestId)) {
    return current;
  }
  const updated = [...current, item];
  saveQueue(updated);
  return updated;
}

export function removeFromQueue(clientRequestId: string): OfflineQueuedViolation[] {
  const updated = getQueue().filter((q) => q.clientRequestId !== clientRequestId);
  saveQueue(updated);
  return updated;
}

export interface SyncQueueResult {
  syncedCount: number;
  failedCount: number;
  remaining: OfflineQueuedViolation[];
  errors: string[];
}

export async function syncQueue(): Promise<SyncQueueResult> {
  const queue = getQueue();
  if (queue.length === 0) {
    return { syncedCount: 0, failedCount: 0, remaining: [], errors: [] };
  }

  let syncedCount = 0;
  let failedCount = 0;
  const errors: string[] = [];

  for (const item of queue) {
    try {
      await api.officer.createViolation({
        clientRequestId: item.clientRequestId,
        driverName: item.driverName,
        plateNumber: item.plateNumber,
        plateType: item.plateType,
        tariffCode: item.tariffCode,
      });
      removeFromQueue(item.clientRequestId);
      syncedCount += 1;
    } catch (err) {
      failedCount += 1;
      if (err instanceof ApiError) {
        errors.push(`${item.plateNumber}: ${err.message}`);
        if (err.statusCode === 0 || err.statusCode >= 500) {
          // Stop attempting further items if network/server is still down
          break;
        }
      } else {
        errors.push(`${item.plateNumber}: تعذرت المزامنة`);
        break;
      }
    }
  }

  return {
    syncedCount,
    failedCount,
    remaining: getQueue(),
    errors,
  };
}
