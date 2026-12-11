import * as fs from 'fs';
import * as path from 'path';
import * as dotenv from 'dotenv';
import { Pool } from 'pg';
import { createPgPoolConfig } from './pg-pool.config';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../.env') });

export async function runMigrations(databaseUrl?: string): Promise<void> {
  const connStr = databaseUrl || process.env.DATABASE_URL;
  if (
    !connStr ||
    (!connStr.startsWith('postgres://') && !connStr.startsWith('postgresql://'))
  ) {
    throw new Error('DATABASE_URL is missing or invalid for database migration');
  }

  const schemaPath = path.resolve(__dirname, '../../sql/001_schema.sql');
  const sql = fs.readFileSync(schemaPath, 'utf8');

  const pool = new Pool(createPgPoolConfig(connStr, 15000));

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(sql);
    await client.query('COMMIT');
    console.log('Migration 001_schema.sql applied successfully.');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

if (require.main === module) {
  runMigrations().catch((err) => {
    console.error('Migration failed:', err);
    process.exit(1);
  });
}
