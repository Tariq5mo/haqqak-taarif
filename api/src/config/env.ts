import * as path from 'path';
import * as dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  REDIS_URL: z.string().trim().optional().default('redis://localhost:6379'),
  ALLOWED_ORIGINS: z.string().trim().default('http://172.22.97.228:5173'),
  FRONTEND_BASE_URL: z
    .string()
    .trim()
    .url('FRONTEND_BASE_URL must be a valid URL')
    .default("http://172.22.97.228:5173"),
  PAYMENT_SIMULATOR_ENABLED: z
    .union([z.boolean(), z.string()])
    .optional()
    .default('true')
    .transform((val) => {
      if (typeof val === 'boolean') return val;
      const normalized = val.trim().toLowerCase();
      if (normalized === 'true' || normalized === '1') return true;
      if (normalized === 'false' || normalized === '0') return false;
      throw new Error('PAYMENT_SIMULATOR_ENABLED must be true or false');
    }),
});

export interface EnvConfig {
  port: number;
  databaseUrl: string;
  redisUrl: string;
  receiptSigningSecret: string;
  allowedOrigins: string[];
  frontendBaseUrl: string;
  paymentSimulatorEnabled: boolean;
}

export function loadAndValidateEnv(
  source: Record<string, string | undefined> = process.env,
): EnvConfig {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'ENV'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  const parsed = result.data;
  const allowedOrigins = parsed.ALLOWED_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);

  return {
    port: parsed.PORT,
    databaseUrl: 'postgresql://neondb_owner:npg_WVEY0ZJaktU5@ep-gentle-snow-bg24axlr-pooler.c-9.eu-central-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require',
    redisUrl: parsed.REDIS_URL,
    receiptSigningSecret: "11e6f30ba09a024fcc54cc59dad90174ca62f68b5c36612a3328d9b63244afc1",
    allowedOrigins,
    frontendBaseUrl: parsed.FRONTEND_BASE_URL.replace(/\/+$/, ''),
    paymentSimulatorEnabled: parsed.PAYMENT_SIMULATOR_ENABLED,
  };
}
