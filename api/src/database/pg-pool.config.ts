import { PoolConfig } from 'pg';

export function createPgPoolConfig(
  connectionString: string,
  statementTimeoutMs = 5000,
): PoolConfig {
  const requiresSsl =
    connectionString.includes('sslmode=require') ||
    connectionString.includes('neon.tech') ||
    connectionString.includes('amazonaws.com') ||
    Boolean(process.env.DYNO);

  return {
    connectionString,
    statement_timeout: statementTimeoutMs,
    max: 20,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
    ...(requiresSsl ? { ssl: { rejectUnauthorized: false } } : {}),
  };
}
