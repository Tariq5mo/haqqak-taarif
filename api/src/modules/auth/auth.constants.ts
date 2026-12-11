export const SESSION_COOKIE_NAME = 'ht_session';

export const SESSION_DURATION_MS = 12 * 60 * 60 * 1000;

export const BASE_SESSION_COOKIE_OPTIONS = Object.freeze({
  httpOnly: true,
  path: '/',
  sameSite: 'lax' as const,
  secure: false,
});

export interface AuthenticatedUser {
  id: string;
  badgeNumber: string;
  fullName: string;
  role: 'OFFICER' | 'ADMIN' | 'AUDITOR';
  departmentId: string;
  departmentCode: string;
  departmentNameAr: string;
  sessionId: string;
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthenticatedUser;
  }
}
