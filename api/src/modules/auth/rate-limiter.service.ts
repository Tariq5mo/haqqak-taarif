import { Injectable } from '@nestjs/common';
import { AppException } from '../../common/errors/app-error';
import { normalizeBadgeNumber } from '../../common/utils/plate.util';
import { RedisService } from '../../redis/redis.service';

interface MemoryBucket {
  count: number;
  expiresAt: number;
}

@Injectable()
export class RateLimiterService {
  private readonly memoryBuckets = new Map<string, MemoryBucket>();

  constructor(private readonly redis: RedisService) {}

  private incrementMemoryWindow(key: string, windowSeconds: number): number {
    const now = Date.now();
    if (this.memoryBuckets.size > 10000) {
      for (const [k, v] of this.memoryBuckets.entries()) {
        if (v.expiresAt <= now) {
          this.memoryBuckets.delete(k);
        }
      }
    }

    const existing = this.memoryBuckets.get(key);
    if (!existing || existing.expiresAt <= now) {
      this.memoryBuckets.set(key, {
        count: 1,
        expiresAt: now + windowSeconds * 1000,
      });
      return 1;
    }

    existing.count += 1;
    return existing.count;
  }

  clearMemoryBuckets(): void {
    this.memoryBuckets.clear();
  }

  private async incrementWithLoginFallback(
    key: string,
    windowSeconds: number,
  ): Promise<number> {
    const redisRes = await this.redis.incrementWindow(key, windowSeconds);
    if (redisRes.available) {
      return redisRes.count;
    }
    return this.incrementMemoryWindow(key, windowSeconds);
  }

  async enforceLoginLimits(ip: string, rawBadgeNumber?: unknown): Promise<void> {
    const windowSeconds = 15 * 60;

    const ipCount = await this.incrementWithLoginFallback(
      `rl:login:ip:${ip}`,
      windowSeconds,
    );
    if (ipCount > 20) {
      throw new AppException(
        429,
        'RATE_LIMIT_EXCEEDED',
        'تم تجاوز عدد محاولات تسجيل الدخول المسموح بها من هذا العنوان. يرجى المحاولة بعد 15 دقيقة.',
      );
    }

    if (typeof rawBadgeNumber === 'string' && rawBadgeNumber.trim().length > 0) {
      const canonicalBadge = normalizeBadgeNumber(rawBadgeNumber);
      const badgeCount = await this.incrementWithLoginFallback(
        `rl:login:badge:${canonicalBadge}`,
        windowSeconds,
      );
      if (badgeCount > 5) {
        throw new AppException(
          429,
          'RATE_LIMIT_EXCEEDED',
          'تم تجاوز عدد محاولات تسجيل الدخول لهذا الرقم الوظيفي. يرجى المحاولة بعد 15 دقيقة.',
        );
      }
    }
  }

  async enforceFailOpenLimit(
    key: string,
    limit: number,
    windowSeconds: number,
  ): Promise<void> {
    const redisRes = await this.redis.incrementWindow(key, windowSeconds);
    if (!redisRes.available) {
      return;
    }

    if (redisRes.count > limit) {
      throw new AppException(
        429,
        'RATE_LIMIT_EXCEEDED',
        'تم تجاوز الحد المسموح من الطلبات. يرجى المحاولة لاحقاً.',
      );
    }
  }
}
