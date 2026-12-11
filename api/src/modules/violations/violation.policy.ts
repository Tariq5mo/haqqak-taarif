export type UserRole = 'OFFICER' | 'ADMIN' | 'AUDITOR';

export interface PolicyActor {
  id: string;
  role: UserRole;
}

export interface PolicyViolation {
  status: string;
  officerId: string;
  amendmentCount: number;
  issuedAt: Date | string;
}

export const OFFICER_AMENDMENT_WINDOW_MS = 15 * 60 * 1000;

export class ViolationPolicy {
  static canAmendPlate(
    actor: PolicyActor,
    violation: PolicyViolation,
    now: Date = new Date(),
  ): boolean {
    if (violation.status !== 'UNPAID') {
      return false;
    }

    if (actor.role === 'ADMIN') {
      return true;
    }

    if (actor.role === 'OFFICER') {
      if (violation.officerId !== actor.id) {
        return false;
      }
      if (violation.amendmentCount >= 1) {
        return false;
      }
      const issuedAtMs = new Date(violation.issuedAt).getTime();
      const elapsedMs = now.getTime() - issuedAtMs;
      return elapsedMs >= 0 && elapsedMs <= OFFICER_AMENDMENT_WINDOW_MS;
    }

    return false;
  }

  static getAmendExpiresAt(issuedAt: Date | string): string {
    return new Date(new Date(issuedAt).getTime() + OFFICER_AMENDMENT_WINDOW_MS).toISOString();
  }
}
