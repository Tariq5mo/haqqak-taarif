import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import Redis from 'ioredis';
import { ENV_CONFIG } from '../config/config.module';
import { EnvConfig } from '../config/env';

const INCREMENT_WINDOW_LUA = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
end
return current
`;

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private client: Redis | null = null;
  private isEnabled = false;

  constructor(@Inject(ENV_CONFIG) private readonly env: EnvConfig) {
    if (this.env.redisUrl && this.env.redisUrl.trim().length > 0) {
      this.isEnabled = true;
      this.client = new Redis(this.env.redisUrl, {
        commandTimeout: 1500,
        enableOfflineQueue: false,
        maxRetriesPerRequest: 1,
        lazyConnect: true,
        retryStrategy: (times: number) => Math.min(times * 500, 5000),
        ...(this.env.redisUrl.startsWith('rediss://')
          ? { tls: { rejectUnauthorized: false } }
          : {}),
      });

      this.client.on('error', (err: Error) => {
        this.logger.warn(`Redis unavailable (failing open): ${err.message}`);
      });
    }
  }

  async onModuleInit(): Promise<void> {
    if (!this.client) return;
    try {
      await this.client.connect();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Initial Redis connection failed (failing open): ${msg}`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (!this.client) return;
    try {
      await this.client.quit();
    } catch {
      this.client.disconnect();
    }
  }

  async ping(): Promise<boolean> {
    if (!this.isEnabled || !this.client || this.client.status !== 'ready') {
      return false;
    }
    try {
      const res = await this.client.ping();
      return res === 'PONG';
    } catch {
      return false;
    }
  }

  async getJson<T>(key: string): Promise<T | null> {
    if (!this.client || this.client.status !== 'ready') {
      return null;
    }
    try {
      const raw = await this.client.get(key);
      if (!raw) return null;
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  async setJson(key: string, value: unknown, ttlSeconds: number): Promise<boolean> {
    if (!this.client || this.client.status !== 'ready') {
      return false;
    }
    try {
      await this.client.set(key, JSON.stringify(value), 'EX', ttlSeconds);
      return true;
    } catch {
      return false;
    }
  }

  async del(key: string): Promise<boolean> {
    if (!this.client || this.client.status !== 'ready') {
      return false;
    }
    try {
      await this.client.del(key);
      return true;
    } catch {
      return false;
    }
  }

  async incrementWindow(
    key: string,
    windowSeconds: number,
  ): Promise<{ count: number; available: boolean }> {
    if (!this.client || this.client.status !== 'ready') {
      return { count: 0, available: false };
    }
    try {
      const count = await this.client.eval(INCREMENT_WINDOW_LUA, 1, key, String(windowSeconds));
      return { count: Number(count), available: true };
    } catch {
      return { count: 0, available: false };
    }
  }
}
