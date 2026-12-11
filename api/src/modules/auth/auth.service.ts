import { Injectable } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { createHash, randomBytes } from 'crypto';
import { AppException } from '../../common/errors/app-error';
import { normalizeBadgeNumber } from '../../common/utils/plate.util';
import { DbService } from '../../database/db.service';
import { AuthenticatedUser, SESSION_DURATION_MS } from './auth.constants';

interface UserAuthRow {
  id: string;
  badge_number: string;
  full_name: string;
  role: 'OFFICER' | 'ADMIN' | 'AUDITOR';
  department_id: string;
  department_code: string;
  department_name_ar: string;
  password_hash: string;
  is_active: boolean;
}

interface SessionLookupRow {
  session_id: string;
  user_id: string;
  badge_number: string;
  full_name: string;
  role: 'OFFICER' | 'ADMIN' | 'AUDITOR';
  department_id: string;
  department_code: string;
  department_name_ar: string;
  user_active: boolean;
}

// Dummy bcrypt hash used to keep timing consistent when badge is not found
const DUMMY_PASSWORD_HASH =
  '$2b$10$CwTycUXWue0Thq9StjUM0uJ8u9p7/V0J5sF2G5x/bG1U0cK1S4yG6';

@Injectable()
export class AuthService {
  constructor(private readonly db: DbService) {}

  hashToken(rawToken: string): string {
    return createHash('sha256').update(rawToken).digest('hex');
  }

  async login(
    rawBadgeNumber: string,
    password: string,
    userAgent: string | undefined,
    ipAddress: string | undefined,
  ): Promise<{
    rawToken: string;
    expiresAt: Date;
    user: Omit<AuthenticatedUser, 'sessionId'>;
  }> {
    const canonicalBadge = normalizeBadgeNumber(rawBadgeNumber);
    if (!canonicalBadge) {
      throw new AppException(401, 'INVALID_CREDENTIALS', 'بيانات الدخول غير صحيحة');
    }

    const userRes = await this.db.query<UserAuthRow>(
      `SELECT
        u.id,
        u.badge_number,
        u.full_name,
        u.role,
        u.department_id,
        d.code AS department_code,
        d.name_ar AS department_name_ar,
        u.password_hash,
        u.is_active
      FROM users u
      JOIN departments d ON d.id = u.department_id
      WHERE u.badge_number = $1
      LIMIT 1`,
      [canonicalBadge],
    );

    const userRow = userRes.rows[0];
    const hashToCompare = userRow ? userRow.password_hash : DUMMY_PASSWORD_HASH;
    const passwordMatches = await bcrypt.compare(password, hashToCompare);

    if (!userRow || !userRow.is_active || !passwordMatches) {
      throw new AppException(401, 'INVALID_CREDENTIALS', 'بيانات الدخول غير صحيحة');
    }

    const rawToken = randomBytes(32).toString('hex');
    const tokenHash = this.hashToken(rawToken);
    const createdAt = new Date();
    const expiresAt = new Date(createdAt.getTime() + SESSION_DURATION_MS);

    await this.db.query(
      `INSERT INTO sessions (token_hash, user_id, user_agent, ip_address, expires_at, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        tokenHash,
        userRow.id,
        userAgent ? userAgent.slice(0, 500) : null,
        ipAddress ? ipAddress.slice(0, 64) : null,
        expiresAt,
        createdAt,
      ],
    );

    return {
      rawToken,
      expiresAt,
      user: {
        id: userRow.id,
        badgeNumber: userRow.badge_number,
        fullName: userRow.full_name,
        role: userRow.role,
        departmentId: userRow.department_id,
        departmentCode: userRow.department_code,
        departmentNameAr: userRow.department_name_ar,
      },
    };
  }

  async resolveSession(rawToken: string): Promise<AuthenticatedUser | null> {
    if (!rawToken || rawToken.length < 16) {
      return null;
    }

    const tokenHash = this.hashToken(rawToken);
    const res = await this.db.query<SessionLookupRow>(
      `SELECT
        s.id AS session_id,
        u.id AS user_id,
        u.badge_number,
        u.full_name,
        u.role,
        u.department_id,
        d.code AS department_code,
        d.name_ar AS department_name_ar,
        u.is_active AS user_active
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      JOIN departments d ON d.id = u.department_id
      WHERE s.token_hash = $1
        AND s.revoked_at IS NULL
        AND s.expires_at > NOW()
      LIMIT 1`,
      [tokenHash],
    );

    const row = res.rows[0];
    if (!row || !row.user_active) {
      return null;
    }

    return {
      id: row.user_id,
      badgeNumber: row.badge_number,
      fullName: row.full_name,
      role: row.role,
      departmentId: row.department_id,
      departmentCode: row.department_code,
      departmentNameAr: row.department_name_ar,
      sessionId: row.session_id,
    };
  }

  async revokeSessionByToken(rawToken: string): Promise<void> {
    if (!rawToken) return;
    const tokenHash = this.hashToken(rawToken);
    await this.db.query(
      'UPDATE sessions SET revoked_at = NOW() WHERE token_hash = $1 AND revoked_at IS NULL',
      [tokenHash],
    );
  }
}
